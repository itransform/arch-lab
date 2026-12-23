// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../src/db/database.js';
import { exportProgress } from '../src/domain/bank.js';
import { listPapers, paperDetail } from '../src/domain/exam.js';
import {
  dashboard, dueCards, errorCategoryStats, quizOverview,
} from '../src/domain/learning.js';
import { predictScores } from '../src/domain/prediction.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';

// 停用题统计口径：当前可练集合 = review_status='approved' AND retired=0。
// 停用只影响当前统计/预测题源，历史作答、记忆卡、收藏、导出必须保留。

function addDomainKp(db: Db, domainId: number): void {
  db.prepare('INSERT INTO knowledge_domains (slug, name, sort_order) VALUES (?, ?, ?)')
    .run(`d${domainId}`, `域${domainId}`, domainId);
  db.prepare('INSERT INTO knowledge_points (domain_id, slug, name, sort_order) VALUES (?, ?, ?, 1)')
    .run(domainId, `kp${domainId}`, `考点${domainId}`);
}

function addQuestion(
  db: Db,
  input: {
    stem: string; kpId?: number | null; status: string; retired: number;
    provenance?: string; examYear?: number | null; examSession?: string | null;
  },
): number {
  const info = db.prepare(
    `INSERT INTO questions
       (stem, kp_id, content_key, review_status, retired, provenance, exam_year, exam_session,
        options_json, answer_json, explanation)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '["甲","乙"]', '["A"]', '解析')`,
  ).run(
    input.stem, input.kpId ?? null, `key-${input.stem}`, input.status, input.retired,
    input.provenance ?? 'variant', input.examYear ?? null, input.examSession ?? null,
  );
  return Number(info.lastInsertRowid);
}

function addAttempt(
  db: Db, userId: number, questionId: number, correct: number, errorCategory?: string,
): void {
  db.prepare(
    'INSERT INTO attempts (user_id, question_id, selected_json, correct, error_category) VALUES (?, ?, ?, ?, ?)',
  ).run(userId, questionId, correct ? '["A"]' : '["B"]', correct, errorCategory ?? null);
}

describe('停用题不计入当前统计，历史保留', () => {
  // createApp 会灌入完整种子题库（content/*.json），本例先采基线再插夹具，
  // 全部全局计数只断言差量：新增 1 道 live 应 +1，retired/pending/disputed 应 +0。
  // 其余用例不建 app、不触发 seed，是隔离空库夹具，用户维度计数可直接断言。
  it('summary/domains/listPapers/errorCategory/prediction 与可练口径一致', async () => {
    const db = openDatabase(':memory:');
    try {
      const user = createUser(db, { username: 'learner', password: 'password-1', role: 'admin' });
      const app = createApp({
        db,
        config: { mode: 'local', host: '127.0.0.1', port: 8080, dbPath: ':memory:', cookieSecure: false },
      });
      const login = await app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'learner', password: 'password-1' }),
      });
      expect(login.status).toBe(200);
      const cookie = (login.headers.get('set-cookie') ?? '').match(/archlab_session=[^;]+/)?.[0] ?? '';
      const fetchSummary = async () => (await app.request('/api/dashboard/summary', { headers: { cookie } })).json() as {
        approvedQuestions: number; attemptsTotal: number; reviewDue: number;
      };
      const fetchDomains = async () => (await app.request('/api/domains', { headers: { cookie } })).json() as {
        domains: { slug: string; point_count: number; question_count: number }[];
      };
      const countRows = (table: string) =>
        (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

      // 完整种子库基线（不写死种子数字，种子增减时差量断言仍成立）
      const baseSummary = await fetchSummary();
      const baseDomains = await fetchDomains();
      const baseDomainCounts = new Map(baseDomains.domains.map((d) => [d.slug, d.question_count]));
      const basePapers = new Map(listPapers(db).map((paper) => [paper.id, paper.questionCount]));
      const baseQuestions = countRows('questions');
      const baseAttempts = countRows('attempts');
      expect(baseSummary.approvedQuestions).toBeGreaterThan(0);

      const domainId = Number(db.prepare(
        'INSERT INTO knowledge_domains (slug, name, sort_order) VALUES (?, ?, ?)',
      ).run('retired-stats-domain', '停用统计夹具域', 999).lastInsertRowid);
      const kpId = Number(db.prepare(
        'INSERT INTO knowledge_points (domain_id, slug, name, sort_order) VALUES (?, ?, ?, 1)',
      ).run(domainId, 'retired-stats-kp', '停用统计夹具考点').lastInsertRowid);
      const past = { kpId, provenance: 'past_exam', examYear: 2024, examSession: 'autumn' };
      const live = addQuestion(db, { stem: 'Q1 live', status: 'approved', retired: 0, ...past });
      const retiredApproved = addQuestion(db, { stem: 'Q2 retired-approved', status: 'approved', retired: 1, ...past });
      const pending = addQuestion(db, { stem: 'Q3 pending', status: 'pending', retired: 0, ...past });
      const retiredDisputed = addQuestion(db, { stem: 'Q4 retired-disputed', status: 'disputed', retired: 1, ...past });
      addQuestion(db, { stem: 'Q5 retired-pending', status: 'pending', retired: 1, ...past });
      addAttempt(db, user.id, live, 1);
      addAttempt(db, user.id, retiredApproved, 0, '概念不清');
      addAttempt(db, user.id, pending, 0, '概念不清');
      addAttempt(db, user.id, retiredDisputed, 0, '概念不清');
      db.prepare(
        `INSERT INTO review_cards (user_id, question_id, kp_id, front, back, source, next_review_at)
         VALUES (?, ?, ?, 'Q2题面', '答案A', 'wrong', datetime('now', '-1 hour'))`,
      ).run(user.id, retiredApproved, kpId);
      db.prepare('INSERT INTO bookmarks (user_id, question_id) VALUES (?, ?)').run(user.id, retiredApproved);

      // HTTP 入口差量：5 道夹具只有 Q1 live 进可练集合，summary 只 +1，
      // 且与完整 dashboard 同口径
      const summary = await fetchSummary();
      expect(summary.approvedQuestions).toBe(baseSummary.approvedQuestions + 1);
      expect(summary.approvedQuestions).toBe(dashboard(db, user.id).approvedQuestions);
      const domains = await fetchDomains();
      expect(domains.domains).toHaveLength(baseDomains.domains.length + 1);
      expect(domains.domains.find((d) => d.slug === 'retired-stats-domain'))
        .toMatchObject({ point_count: 1, question_count: 1 });
      for (const domain of domains.domains) {
        if (domain.slug === 'retired-stats-domain') continue;
        expect(domain.question_count).toBe(baseDomainCounts.get(domain.slug));
      }
      expect(quizOverview(db, user.id).domains.find((d) => d.slug === 'retired-stats-domain')?.total)
        .toBe(1);

      // 错因分布与错题分组同源：最新答错全在停用/待审/存疑题上，应为 0
      const overview = quizOverview(db, user.id);
      expect(overview.wrongGroups).toEqual([]);
      expect(overview.reviewPriority.wrongQuestions).toBe(0);
      const stats = errorCategoryStats(db, user.id);
      expect(stats.every((s) => s.count === 0)).toBe(true);
      expect(stats.reduce((sum, s) => sum + s.count, 0))
        .toBe((overview.wrongGroups as { wrongCount: number }[]).reduce((sum, g) => sum + g.wrongCount, 0));

      // 真题卷列表差量：夹具同属 2024 下半年综合虚拟卷，该卷只 +1（仅 Q1），
      // 其余卷不变，且列表计数与详情下发一致
      const papers = listPapers(db);
      expect(papers).toHaveLength(basePapers.size);
      for (const paper of papers) {
        const expected = (basePapers.get(paper.id) ?? 0)
          + (paper.id === 'virtual-2024-autumn-comprehensive' ? 1 : 0);
        expect(paper.questionCount).toBe(expected);
      }
      const targetPaper = papers.find((paper) => paper.id === 'virtual-2024-autumn-comprehensive');
      expect(targetPaper).toBeDefined();
      expect(targetPaper?.questionCount)
        .toBe(paperDetail(db, user.id, targetPaper!.id)?.questions.length);

      // 预测样本与首答题源只计 live：distinct=1，首答正确率只看 Q1
      const prediction = predictScores(db, user.id);
      expect(prediction.basis.distinctAnswered).toBe(1);
      expect(prediction.basis.domainsCovered).toBe(1);
      expect(prediction.basis.recentAccuracy).toBe(100);
      expect(prediction.subjects[0].score).toBeNull();
      expect(prediction.subjects[0].sampleSize).toBe(1);

      // 历史保留：累计作答、收藏、导出、题目行都不因统计口径被删；
      // 但关联停用题的错题卡缓存旧标答，到期选择与计数排除（#140 P0）。
      expect(summary.attemptsTotal).toBe(4);
      expect(summary.reviewDue).toBe(0);
      expect(dashboard(db, user.id).attemptsTotal).toBe(4);
      expect(dashboard(db, user.id).reviewDue).toBe(0);
      expect(dueCards(db, user.id).map((c) => c.front)).not.toContain('Q2题面');
      const exported = exportProgress(db, user.id);
      expect(exported.attempts).toHaveLength(4);
      expect(exported.bookmarks).toEqual([{ stem: 'Q2 retired-approved' }]);
      expect(exported.reviewCards).toHaveLength(1);
      expect(countRows('questions')).toBe(baseQuestions + 5);
      expect(countRows('attempts')).toBe(baseAttempts + 4);
    } finally {
      db.close();
    }
  });

  it('显式卷只数 approved+未停用，全停用卷为 0 且与详情一致；全停用虚拟卷不出现', () => {
    const db = openDatabase(':memory:');
    try {
      const user = createUser(db, { username: 'learner', password: 'password-1', role: 'member' });
      const live = addQuestion(db, { stem: 'live', status: 'approved', retired: 0, provenance: 'past_exam', examYear: 2024, examSession: 'autumn' });
      const retired = addQuestion(db, { stem: 'retired', status: 'approved', retired: 1, provenance: 'past_exam', examYear: 2024, examSession: 'autumn' });
      const pending = addQuestion(db, { stem: 'pending', status: 'pending', retired: 0, provenance: 'past_exam', examYear: 2024, examSession: 'autumn' });
      addQuestion(db, { stem: 'retired-only-year', status: 'approved', retired: 1, provenance: 'past_exam', examYear: 2023, examSession: 'spring' });
      db.exec(`INSERT INTO papers (title, subject) VALUES ('显式卷', 'comprehensive'), ('全停用卷', 'comprehensive')`);
      const link = db.prepare('INSERT INTO paper_questions (paper_id, question_id, position) VALUES (?, ?, ?)');
      link.run(1, live, 1); link.run(1, retired, 2); link.run(1, pending, 3);
      link.run(2, retired, 1);

      const papers = listPapers(db);
      // 虚拟卷：2024 三题全在显式卷内、2023 仅停用题，均不应出现
      expect(papers.every((p) => !p.virtual)).toBe(true);
      for (const paper of papers) {
        expect(paper.questionCount).toBe(paperDetail(db, user.id, paper.id)?.questions.length);
      }
      expect(papers.find((p) => p.id === '1')?.questionCount).toBe(1);
      expect(papers.find((p) => p.id === '2')?.questionCount).toBe(0);
    } finally {
      db.close();
    }
  });

  it('错因分布与 wrongGroups 同源：live 最新答错计入，停用/待审与已改对不计', () => {
    const db = openDatabase(':memory:');
    try {
      const user = createUser(db, { username: 'learner', password: 'password-1', role: 'member' });
      addDomainKp(db, 1);
      const liveWrong = addQuestion(db, { stem: 'live-wrong', kpId: 1, status: 'approved', retired: 0 });
      const liveFixed = addQuestion(db, { stem: 'live-fixed', kpId: 1, status: 'approved', retired: 0 });
      const retiredWrong = addQuestion(db, { stem: 'retired-wrong', kpId: 1, status: 'approved', retired: 1 });
      const pendingWrong = addQuestion(db, { stem: 'pending-wrong', kpId: 1, status: 'pending', retired: 0 });
      addAttempt(db, user.id, liveWrong, 0, '概念不清');
      addAttempt(db, user.id, liveFixed, 0, '原理混淆');
      addAttempt(db, user.id, liveFixed, 1);
      addAttempt(db, user.id, retiredWrong, 0, '概念不清');
      addAttempt(db, user.id, pendingWrong, 0, '原理混淆');

      const stats = errorCategoryStats(db, user.id);
      expect(stats.find((s) => s.category === '概念不清')?.count).toBe(1);
      expect(stats.find((s) => s.category === '原理混淆')?.count).toBe(0);
      const overview = quizOverview(db, user.id);
      expect(stats.reduce((sum, s) => sum + s.count, 0)).toBe(overview.reviewPriority.wrongQuestions);
      expect(stats.reduce((sum, s) => sum + s.count, 0))
        .toBe((overview.wrongGroups as { wrongCount: number }[]).reduce((sum, g) => sum + g.wrongCount, 0));
    } finally {
      db.close();
    }
  });

  it('预测门槛：29 live + 1 retired（独占第 5 域）不解锁；补 1 live 后首答样本仍不含停用题', () => {
    const db = openDatabase(':memory:');
    try {
      const user = createUser(db, { username: 'learner', password: 'password-1', role: 'member' });
      for (let d = 1; d <= 5; d++) addDomainKp(db, d);
      let n = 0;
      for (const [kpId, count] of [[1, 8], [2, 7], [3, 7], [4, 7]] as const) {
        for (let i = 0; i < count; i++) {
          const q = addQuestion(db, { stem: `live-${++n}`, kpId, status: 'approved', retired: 0 });
          addAttempt(db, user.id, q, 1);
        }
      }
      const retired = addQuestion(db, { stem: 'retired-d5', kpId: 5, status: 'approved', retired: 1 });
      addAttempt(db, user.id, retired, 1);

      const locked = predictScores(db, user.id);
      expect(locked.basis.distinctAnswered).toBe(29);
      expect(locked.basis.domainsCovered).toBe(4);
      expect(locked.subjects[0].score).toBeNull();
      expect(locked.subjects[0].confidence).toBe('insufficient');
      expect(locked.subjects[0].sampleSize).toBe(29);
      expect(locked.subjects[0].passOutlook).toContain('还差 1 题');
      expect(locked.subjects[0].passOutlook).toContain('当前 4 个');

      const liveD5 = addQuestion(db, { stem: 'live-d5', kpId: 5, status: 'approved', retired: 0 });
      addAttempt(db, user.id, liveD5, 1);
      const unlocked = predictScores(db, user.id);
      expect(unlocked.basis.distinctAnswered).toBe(30);
      expect(unlocked.basis.domainsCovered).toBe(5);
      expect(unlocked.subjects[0].score).not.toBeNull();
      // 练习首答分量样本 = 30 道 live，不含那道停用题（否则为 31）
      expect(unlocked.subjects[0].components.find((c) => c.key === 'accuracy')?.sampleSize).toBe(30);
    } finally {
      db.close();
    }
  });

  it('预测首答题源：全停用真题不产生样本；练习回退只计 live', () => {
    const db = openDatabase(':memory:');
    try {
      const user = createUser(db, { username: 'learner', password: 'password-1', role: 'member' });
      addDomainKp(db, 1);
      for (let i = 1; i <= 30; i++) {
        const q = addQuestion(db, {
          stem: `retired-past-${i}`, kpId: 1, status: 'approved', retired: 1,
          provenance: 'past_exam', examYear: 2024, examSession: 'autumn',
        });
        addAttempt(db, user.id, q, i <= 15 ? 1 : 0);
      }
      const onlyRetired = predictScores(db, user.id);
      expect(onlyRetired.basis.distinctAnswered).toBe(0);
      expect(onlyRetired.basis.domainsCovered).toBe(0);
      expect(onlyRetired.basis.recentAccuracy).toBeNull();
      expect(onlyRetired.subjects[0].score).toBeNull();
      expect(onlyRetired.subjects[0].sampleSize).toBe(0);

      // 无 live 真题首答时回退练习首答：停用/待审/存疑练习题同样不计
      const liveVariant = addQuestion(db, { stem: 'live-variant', kpId: 1, status: 'approved', retired: 0 });
      addAttempt(db, user.id, liveVariant, 1);
      for (const [stem, status, retired] of [
        ['retired-variant', 'approved', 1],
        ['pending-variant', 'pending', 0],
        ['disputed-variant', 'disputed', 0],
      ] as const) {
        const q = addQuestion(db, { stem, kpId: 1, status, retired });
        addAttempt(db, user.id, q, 0);
      }
      const fallback = predictScores(db, user.id);
      expect(fallback.basis.distinctAnswered).toBe(1);
      expect(fallback.basis.recentAccuracy).toBe(100);
    } finally {
      db.close();
    }
  });
});
