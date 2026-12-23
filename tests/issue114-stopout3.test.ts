// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import {
  answerQuestion,
  quizOverview,
  quizSession,
  submitQuizBatch,
} from '../src/domain/learning.js';

// #114 今日优先批（Codex 评论 7973647636 批准）：318-3/102-3/102-1 旧 key
// 停出换新 key pending；318-5/317-5/103-1/504-2-v2 原 key 仅修解析（题干/
// 选项/答案不变）；迁移 v35，v34 登记改 merged 并登记 v35。不放行、不自验，
// 新题待非作者盲审与 Codex 验收后另提放行 PR。
const MAP: Record<string, string> = {
  'variant-318-3': 'variant-318-3-v2',
  'variant-102-3': 'variant-102-3-v2',
  'variant-102-1': 'variant-102-1-v2',
};
const OLD_KEYS = Object.keys(MAP);
const NEW_KEYS = Object.values(MAP);
const KP_OF: Record<string, string> = {
  'variant-318-3-v2': 'kp-318',
  'variant-102-3-v2': 'kp-102',
  'variant-102-1-v2': 'kp-102',
};
const PENDING11 = [
  'variant-304-1-v2',
  'variant-306-1-v2',
  'variant-307-1-v2',
  'variant-310-1-v2',
  'variant-205-2-v2',
  'variant-205-4-v2',
  'variant-207-6-v2',
  'variant-101-3-v2',
  ...NEW_KEYS,
];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('#114 今日优先批 内容包', () => {
  it('354=343 approved+11 pending、旧3key不在包、新3key pending 答案B/B/C、正确项非唯一最长', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(343);
    expect(
      qs.filter((q) => q.reviewStatus === 'pending').map((q) => q.contentKey).sort(),
    ).toEqual([...PENDING11].sort());
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const [oldKey, newKey] of Object.entries(MAP)) {
      expect(byKey.has(oldKey), oldKey).toBe(false);
      const q = byKey.get(newKey);
      expect(q.reviewStatus, newKey).toBe('pending');
      expect(q.kpSlug, newKey).toBe(KP_OF[newKey]);
      expect(q.sourceNote).toContain(`版本隔离:替代旧版${oldKey}`);
      expect(new Set(q.options).size).toBe(4);
      expect(q.explanation, newKey).toContain(`选 ${q.answer[0]}`);
      for (const letter of 'ABCD') {
        if (letter !== q.answer[0]) {
          expect(q.explanation, `${newKey} ${letter}`).toContain(`${letter} 项错`);
        }
      }
      const lens = q.options.map((o: string) => o.length);
      const cl = lens['ABCD'.indexOf(q.answer[0])];
      const uniqueLongest =
        cl === Math.max(...lens) &&
        lens.filter((x: number) => x === Math.max(...lens)).length === 1;
      expect(uniqueLongest, newKey).toBe(false);
    }
    expect(NEW_KEYS.map((k) => byKey.get(k).answer[0])).toEqual(['B', 'B', 'C']);
    // 判别条件逐项落地
    const q318 = byKey.get('variant-318-3-v2');
    expect(q318.options[1]).toContain('独立设计');
    expect(q318.explanation).toContain('不是 Paxos 的简化实现');
    expect(q318.explanation).toContain('仍需过半');
    const q1023 = byKey.get('variant-102-3-v2');
    expect(q1023.stem).toContain('预防同类死锁再次发生');
    expect(q1023.explanation).toContain('不能直接解除已经形成的死锁');
    expect(q1023.explanation).toContain('回滚或终止一方');
    const q1021 = byKey.get('variant-102-1-v2');
    expect(q1021.stem).toContain('教材信号量模型');
    expect(q1021.explanation).toContain('1-2=-1');
    expect(q1021.explanation).toContain('sem_getvalue');
    expect(q1021.explanation).toContain('非负');
  });

  it('原key仅修解析：题面/选项/答案不变、边界句逐项落地、仍 approved', () => {
    const qs = loadContentPacks().questions.questions as any[];
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    const expectStem = (key: string, stem: string, answer: string) => {
      expect(byKey.get(key).stem, key).toBe(stem);
      expect(byKey.get(key).answer, key).toEqual([answer]);
      expect(byKey.get(key).reviewStatus, key).toBe('approved');
    };
    expectStem('variant-318-5', 'Raft中跟随者发现自己日志与领导者不一致时的处理方式是？', 'C');
    expectStem('variant-317-5', 'SLI/SLO与错误预算的管理方式是？', 'A');
    expectStem('variant-103-1', '视频会议对时延敏感、可容忍少量丢包，传输层宜选？', 'B');
    expectStem(
      'variant-504-2-v2',
      '在可容忍少量丢包、强调低时延且应用层可自行处理可靠性的场景下，适合用 UDP 的是？',
      'A',
    );
    const e3185 = byKey.get('variant-318-5').explanation;
    expect(e3185).toContain('含所有已提交条目');
    expect(e3185).toContain('先比末条任期');
    expect(e3185).toContain('再比末条索引');
    expect(e3185).toContain('冲突的未提交后缀');
    expect(e3185).toContain('已提交条目不会被删除');
    expect(e3185).not.toContain('日志最全');
    const e3175 = byKey.get('variant-317-5').explanation;
    expect(e3175).toContain('事先约定的错误预算政策');
    expect(e3175).toContain('安全与紧急修复应有例外通道');
    expect(e3175).not.toContain('成本无限');
    const e1031 = byKey.get('variant-103-1').explanation;
    expect(e1031).toContain('低时延不是 UDP 的必然属性');
    expect(e1031).toContain('拥塞控制');
    expect(e1031).toContain('QUIC');
    const e5042 = byKey.get('variant-504-2-v2').explanation;
    expect(e5042).toContain('UDP 与可靠性并非绝对互斥');
    expect(e5042).toContain('QUIC 基于 UDP 提供可靠流');
    expect(e5042).toContain('低时延也不是 UDP 的必然属性');
  });
});

describe('#114 今日优先批 v35 迁移与真实入口', () => {
  it('全新库：旧3key不存在、11 pending 不进组卷不可提交、计数880=835+11+34、幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    for (const key of OLD_KEYS) {
      expect(
        (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key=?`).get(key) as any).c,
      ).toBe(0);
    }
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(880);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c,
    ).toBe(835);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(11);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(34);
    for (const key of PENDING11) {
      const row = db
        .prepare(`SELECT id,review_status,retired FROM questions WHERE content_key=?`)
        .get(key) as any;
      expect(row, key).toMatchObject({ review_status: 'pending', retired: 0 });
      expect(answerQuestion(db, 1, { questionId: row.id, selected: ['A'] }), key).toBeNull();
    }
    for (const key of NEW_KEYS) {
      const row = db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any;
      const ids = new Set(
        quizSession(db, 1, { mode: 'kp', kpSlug: KP_OF[key], count: 50 }).map((q: any) => q.id),
      );
      expect(ids.has(row.id), `${KP_OF[key]} ${key}`).toBe(false);
    }
    const batch = submitQuizBatch(db, 1, {
      clientId: 'issue114-stopout3-fresh',
      answers: PENDING11.map((key) => ({
        questionId: (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id,
        selected: ['A'],
      })),
    });
    expect(batch.total).toBe(0);
  });

  it('升级库：旧3道转 disputed+retired、历史保留、提交全拒、计数883=835+11+37、幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const kp = db.prepare(`SELECT id FROM knowledge_points WHERE slug='kp-102'`).get() as any;
    const oldIds: number[] = [];
    for (const key of OLD_KEYS) {
      const info = db
        .prepare(
          `INSERT INTO questions(stem,options_json,answer_json,content_key,kp_id,review_status,manually_edited)
           VALUES('旧题','["甲","乙","丙","丁"]','["A"]',?,?,'approved',0)`,
        )
        .run(key, kp.id);
      oldIds.push(Number(info.lastInsertRowid));
    }
    for (const id of oldIds) {
      db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["B"]',0)`).run(id);
      db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(id);
      db.prepare(
        `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,next_review_at)
         VALUES(1,?,?,'f','b','2030-01-01')`,
      ).run(id, kp.id);
    }
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(OLD_KEYS)}) AND review_status='approved' AND retired=0`).get(...OLD_KEYS) as any).c,
    ).toBe(3);

    db.prepare(`DELETE FROM schema_migrations WHERE version=35`).run();
    expect(runMigrations(db)).toEqual([35]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);

    for (const key of OLD_KEYS) {
      const row = db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
      expect(row, key).toEqual({ review_status: 'disputed', retired: 1 });
    }
    for (const key of NEW_KEYS) {
      const rows = db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).all(key) as any[];
      expect(rows, key).toEqual([{ review_status: 'pending', retired: 0 }]);
    }
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(883);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c,
    ).toBe(835);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(11);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(37);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1 AND correct=0`).get() as any).c).toBe(3);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(3);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c,
    ).toBe(3);
    for (const id of oldIds) {
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] })).toBeNull();
    }
    const idOfKey = (k: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(k) as any).id;
    const batch = submitQuizBatch(db, 1, {
      clientId: 'issue114-stopout3-upgrade',
      answers: [...oldIds, ...PENDING11.map(idOfKey)].map((questionId) => ({
        questionId,
        selected: ['A'],
      })),
    });
    expect(batch.total).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(3);
    expect(quizOverview(db, 1).reviewPriority.wrongQuestions).toBe(0);
  });

  it('人工编辑保护：manual 状态不覆盖但 retired 拒提交；解析修订 seed 不覆盖 manual 行', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const insert = (key: string, status: string, manual: number) =>
      Number(
        db
          .prepare(
            `INSERT INTO questions(stem,options_json,answer_json,content_key,review_status,manually_edited)
             VALUES('旧题','["甲","乙","丙","丁"]','["A"]',?,?,?)`,
          )
          .run(key, status, manual).lastInsertRowid,
      );
    const m0 = insert('variant-318-3', 'approved', 1);
    const m1 = insert('variant-102-1', 'pending', 1);
    insert('variant-102-3', 'rejected', 0);
    db.prepare(
      `UPDATE questions SET manually_edited=1, explanation='人工解析保留' WHERE content_key='variant-318-5'`,
    ).run();

    db.prepare(`DELETE FROM schema_migrations WHERE version=35`).run();
    expect(runMigrations(db)).toEqual([35]);
    seedContent(db);
    const get = (key: string) =>
      db.prepare(`SELECT review_status,retired,explanation FROM questions WHERE content_key=?`).get(key) as any;
    expect(get('variant-318-3')).toMatchObject({ review_status: 'approved', retired: 1 });
    expect(get('variant-102-1')).toMatchObject({ review_status: 'pending', retired: 1 });
    expect(get('variant-102-3')).toMatchObject({ review_status: 'rejected', retired: 1 });
    expect(get('variant-318-5').explanation).toBe('人工解析保留');
    expect(get('variant-317-5').explanation).toContain('事先约定的错误预算政策');
    expect(get('variant-103-1').explanation).toContain('低时延不是 UDP 的必然属性');
    expect(answerQuestion(db, 1, { questionId: m0, selected: ['A'] })).toBeNull();
    expect(answerQuestion(db, 1, { questionId: m1, selected: ['A'] })).toBeNull();
    expect(runMigrations(db)).toEqual([]);
  });
});
