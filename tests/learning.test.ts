// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import {
  answerQuestion,
  createManualCard,
  dashboard,
  dueCards,
  gradeAnswer,
  knowledgePoints,
  learningPath,
  markLessonStudied,
  quizSession,
  reviewCard,
} from '../src/domain/learning.js';
import { scheduleSm2, SM2_INITIAL } from '../src/domain/sm2.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'lutao', password: 'password-1', role: 'admin' });
  const member = createUser(db, { username: 'colleague', password: 'password-2', role: 'member' });
  return { db, admin, member };
}

describe('SM-2 纯函数', () => {
  it('评分推进间隔 1→6→倍增，封顶 180 天', () => {
    let s = scheduleSm2(SM2_INITIAL, 4);
    expect(s.intervalDays).toBe(1);
    s = scheduleSm2(s, 4);
    expect(s.intervalDays).toBe(6);
    s = scheduleSm2(s, 4);
    expect(s.intervalDays).toBeGreaterThan(6);
    let big = { ease: 2.5, intervalDays: 100, repetitions: 5, lapses: 0 };
    big = scheduleSm2(big, 5);
    expect(big.intervalDays).toBe(180);
  });

  it('遗忘重置重复次数并记 lapse，ease 不低于 1.3', () => {
    let s = scheduleSm2({ ease: 1.35, intervalDays: 30, repetitions: 4, lapses: 0 }, 0);
    expect(s.repetitions).toBe(0);
    expect(s.intervalDays).toBe(1);
    expect(s.lapses).toBe(1);
    for (let i = 0; i < 10; i++) s = scheduleSm2(s, 0);
    expect(s.ease).toBeGreaterThanOrEqual(1.3);
  });
});

describe('判分', () => {
  it('集合完全一致才算对，大小写不敏感', () => {
    expect(gradeAnswer(['b'], ['B'])).toBe(true);
    expect(gradeAnswer(['A', 'C'], ['C', 'A'])).toBe(true);
    expect(gradeAnswer(['A'], ['A', 'C'])).toBe(false);
    expect(gradeAnswer(['A', 'B'], ['A'])).toBe(false);
  });
});

describe('内容包种子导入', () => {
  it('规模正确且幂等', () => {
    const db = openDatabase(':memory:');
    const first = seedContent(db);
    expect(first).toEqual({
      domains: 12,
      points: 65,
      lessons: 65,
      prerequisites: 59,
      questions: 880, // 354 变式（343 approved+8 pending）+ 526 真题
      pastExamQuestions: 526,
      cases: 8, // #141: 原6案+2进阶案
    });
    const second = seedContent(db);
    expect(second).toEqual(first);
    const dup = db
      .prepare(
        'SELECT content_key, COUNT(*) AS n FROM questions GROUP BY content_key HAVING n > 1',
      )
      .all();
    expect(dup).toHaveLength(0);
  });
});

describe('刷题闭环', () => {
  it('组卷只出已审核题，徽标含来源与考点', () => {
    const { db, admin } = setup();
    db.prepare(
      "INSERT INTO questions (stem, review_status, provenance) VALUES ('待审核题', 'pending', 'ai')",
    ).run();
    const session = quizSession(db, admin.id, { mode: 'mixed', count: 10 });
    expect(session).toHaveLength(10);
    for (const q of session) {
      expect(q.stem).not.toBe('待审核题');
      expect(q.badge.text).toMatch(/自编变式|真题·20\d\d[上下]/);
      expect(q.badge.unverified).toBe(false);
    }
    const kpSession = quizSession(db, admin.id, { mode: 'kp', kpSlug: 'kp-302', count: 10 });
    expect(kpSession.length).toBeGreaterThan(0);
    expect(kpSession.every((q) => q.kpSlug === 'kp-302')).toBe(true);
    expect(kpSession[0].badge.text).toContain('ATAM');
  });

  it('答错进 SM-2 队列且同题唯一，答对更新掌握度', () => {
    const { db, admin } = setup();
    const [q] = quizSession(db, admin.id, { mode: 'kp', kpSlug: 'kp-302', count: 1 });
    const row = db.prepare('SELECT answer_json FROM questions WHERE id = ?').get(q.id) as {
      answer_json: string;
    };
    const answer = JSON.parse(row.answer_json) as string[];
    const wrong = ['A', 'B', 'C', 'D'].find((x) => !answer.includes(x))!;

    const r1 = answerQuestion(db, admin.id, { questionId: q.id, selected: [wrong] });
    expect(r1?.correct).toBe(false);
    expect(r1?.queuedForReview).toBe(true);
    answerQuestion(db, admin.id, { questionId: q.id, selected: [wrong] });
    const cards = db
      .prepare("SELECT COUNT(*) AS n FROM review_cards WHERE user_id = ? AND source = 'wrong'")
      .get(admin.id) as { n: number };
    expect(cards.n).toBe(1);

    const r2 = answerQuestion(db, admin.id, { questionId: q.id, selected: answer });
    expect(r2?.correct).toBe(true);
    const mastery = db
      .prepare('SELECT attempts, correct FROM kp_mastery WHERE user_id = ?')
      .get(admin.id) as { attempts: number; correct: number };
    expect(mastery).toEqual({ attempts: 3, correct: 1 });

    // 错题模式：最近一次已答对，不再出现
    const wrongSession = quizSession(db, admin.id, { mode: 'wrong', count: 10 });
    expect(wrongSession.map((x) => x.id)).not.toContain(q.id);
  });

  it('数据隔离：同事看不到管理员的答题与记忆卡', () => {
    const { db, admin, member } = setup();
    const [q] = quizSession(db, admin.id, { mode: 'mixed', count: 1 });
    answerQuestion(db, admin.id, { questionId: q.id, selected: ['A'] });
    createManualCard(db, admin.id, { front: '管理员的卡', back: '答案' });

    expect(dashboard(db, member.id).attemptsTotal).toBe(0);
    expect(dueCards(db, member.id)).toHaveLength(0);
    expect(dashboard(db, admin.id).attemptsTotal).toBe(1);

    const adminCard = dueCards(db, admin.id)[0];
    expect(reviewCard(db, member.id, adminCard.id, 5)).toBeNull();
    expect(reviewCard(db, admin.id, adminCard.id, 5)?.intervalDays).toBe(1);
  });
});

describe('知识精讲与学习路径', () => {
  it('五阶段齐全，推荐下一步前置已满足', () => {
    const { db, admin } = setup();
    const { stages, recommended } = learningPath(db, admin.id);
    expect(stages).toHaveLength(5);
    expect(stages[0].points.length).toBeGreaterThan(0);
    expect(stages[4].points.every((p) => p.examFrequency >= 5)).toBe(true);
    expect(recommended.length).toBeGreaterThan(0);
    expect(recommended.every((p) => p.ready && !p.studied)).toBe(true);
    expect(knowledgePoints(db, admin.id)).toHaveLength(65);
  });

  it('学懂了推进排期，同日连点不重复推进', () => {
    const { db, admin } = setup();
    const first = markLessonStudied(db, admin.id, 'kp-101');
    expect(first?.advanced).toBe(true);
    const cardAfterFirst = db
      .prepare("SELECT interval_days, repetitions FROM review_cards WHERE user_id = ? AND source = 'lesson'")
      .get(admin.id) as { interval_days: number; repetitions: number };
    const second = markLessonStudied(db, admin.id, 'kp-101');
    expect(second?.advanced).toBe(false);
    expect(second?.studyCount).toBe(2);
    const cardAfterSecond = db
      .prepare("SELECT interval_days, repetitions FROM review_cards WHERE user_id = ? AND source = 'lesson'")
      .get(admin.id) as { interval_days: number; repetitions: number };
    expect(cardAfterSecond).toEqual(cardAfterFirst);
  });
});

describe('API 冒烟', () => {
  it('注册登录→刷题→精讲→复习全流程', async () => {
    const config: AppConfig = {
      mode: 'local',
      host: '127.0.0.1',
      port: 8080,
      dbPath: ':memory:',
      cookieSecure: false,
    };
    const db = openDatabase(':memory:');
    const app = createApp({ db, config });
    const call = (path: string, body?: unknown, cookie?: string) =>
      app.request(path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const bootstrap = await call('/api/auth/bootstrap', {
      username: 'lutao',
      password: 'password-1',
    });
    expect(bootstrap.status).toBe(201);
    const cookie = (bootstrap.headers.get('set-cookie') ?? '').match(/archlab_session=[^;]+/)![0];

    const session = (await (await call('/api/quiz/session?mode=mixed&count=5', undefined, cookie)).json()) as {
      questions: { id: number; badge: { text: string } }[];
    };
    expect(session.questions).toHaveLength(5);

    const answered = await call(
      '/api/quiz/answer',
      { questionId: session.questions[0].id, selected: ['A'] },
      cookie,
    );
    expect(answered.status).toBe(200);

    const lesson = await call('/api/lessons/kp-302', undefined, cookie);
    expect(lesson.status).toBe(200);
    const studied = await call('/api/lessons/kp-302/studied', {}, cookie);
    expect(studied.status).toBe(200);

    const dash = (await (await call('/api/dashboard', undefined, cookie)).json()) as {
      attemptsTotal: number;
      approvedQuestions: number;
      totalLessons: number;
    };
    expect(dash.attemptsTotal).toBe(1);
    expect(dash.approvedQuestions).toBe(824); // 343 变式 + 481 已审核真题（526-45 存疑/隔离）
    expect(dash.totalLessons).toBe(65);

    const diagram = await call('/api/diagrams/atam-utility-tree.svg', undefined, cookie);
    expect(diagram.status).toBe(200);
    expect(diagram.headers.get('content-type')).toContain('image/svg+xml');
    const traversal = await call('/api/diagrams/..%2fknowledge.json', undefined, cookie);
    expect(traversal.status).toBe(404);
  });
});
