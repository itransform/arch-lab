// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { answerQuestion, quizSession } from '../src/domain/learning.js';
import { startSimulation } from '../src/domain/exam.js';

// 批1剩余5道独立放行：pending -> approved，内容与 key 不改；
// 依据逐题独立复核（遮答案推导、唯一性、长度、解析一致），定版归 Codex。
const RELEASE5 = [
  'variant-502-5-v3', 'variant-504-6-v3', 'variant-606-1-v3',
  'variant-606-3-v3', 'variant-606-6-v2',
];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('批1剩余5道放行 内容包', () => {
  it('354 不变、approved 343/pending 11（#114停出批）、5 道 approved 且正确项非唯一最长', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(343);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(11);
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const key of RELEASE5) {
      const q = byKey.get(key);
      expect(q?.reviewStatus, key).toBe('approved');
      const lens = q.options.map((o: string) => o.length);
      const correctLen = lens['ABCD'.indexOf(q.answer[0])];
      const uniqueLongest =
        correctLen === Math.max(...lens) &&
        lens.filter((x: number) => x === Math.max(...lens)).length === 1;
      expect(uniqueLongest, `${key} 正确项不得唯一最长 ${lens}`).toBe(false);
    }
    // 答案分布 A2/B1/C1/D1
    expect(RELEASE5.map((k) => byKey.get(k).answer[0]).sort()).toEqual(['A', 'A', 'B', 'C', 'D']);
  });
});

describe('批1剩余5道放行 v21迁移与真实入口', () => {
  it('全新库：5 道 approved 进考点组卷可提交，计数 835/11，重复 seed 幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const rows = db.prepare(
      `SELECT content_key,review_status,retired FROM questions WHERE content_key IN (${ph(RELEASE5)})`,
    ).all(...RELEASE5) as any[];
    expect(rows).toHaveLength(5);
    for (const r of rows) expect(r).toMatchObject({ review_status: 'approved', retired: 0 });
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c,
    ).toBe(835);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c,
    ).toBe(11);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    const kpCases: [string, string[]][] = [
      ['kp-502', ['variant-502-5-v3']],
      ['kp-504', ['variant-504-6-v3']],
      ['kp-606', ['variant-606-1-v3', 'variant-606-3-v3', 'variant-606-6-v2']],
    ];
    for (const [slug, inside] of kpCases) {
      const ids = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: slug, count: 50 }).map((q: any) => q.id));
      for (const key of inside) expect(ids.has(idOf(key)), `${slug} ${key}`).toBe(true);
    }
    for (const key of RELEASE5) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
  });

  it('普通/智能/顺序/随机/模考组卷可抽到 5 道（隔离其余 approved）', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='disputed' WHERE review_status='approved' AND content_key NOT IN (${ph(RELEASE5)})`,
    ).run(...RELEASE5);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    const want = new Set(RELEASE5.map(idOf));
    for (const mode of ['mixed', 'smart', 'sequence', 'random'] as const) {
      const ids = quizSession(db, 1, { mode, count: 50 }).map((q: any) => q.id);
      expect(new Set(ids), mode).toEqual(want);
    }
    const sim = startSimulation(db, 1, 'comprehensive') as any;
    expect(sim.error).toBeUndefined();
    const itemIds = (db.prepare(
      `SELECT question_id FROM simulation_items WHERE simulation_id=?`,
    ).all(sim.id) as any[]).map((r) => r.question_id);
    expect(new Set(itemIds)).toEqual(want);
  });

  it('升级库：v21 只放行非人工 pending，历史保留，幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE5)})`,
    ).run(...RELEASE5);
    const qid = db.prepare(`SELECT id,kp_id FROM questions WHERE content_key='variant-606-6-v2'`).get() as any;
    db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',1)`).run(qid.id);
    db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(qid.id);
    db.prepare(
      `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,next_review_at) VALUES(1,?,?,'f','b','2030-01-01')`,
    ).run(qid.id, qid.kp_id);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(RELEASE5)}) AND review_status='pending'`).get(...RELEASE5) as any).c,
    ).toBe(5);

    db.prepare(`DELETE FROM schema_migrations WHERE version=21`).run();
    expect(runMigrations(db)).toEqual([21]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);

    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(RELEASE5)}) AND review_status='approved' AND retired=0`).get(...RELEASE5) as any).c,
    ).toBe(5);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(1);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(1);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c,
    ).toBe(1);
  });

  it('人工保护：人工 rejected/编辑 pending/存疑/停用不被 v21 覆盖', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (key: string, status: string, manual: number, retired = 0) =>
      db.prepare(`UPDATE questions SET review_status=?,manually_edited=?,retired=? WHERE content_key=?`)
        .run(status, manual, retired, key);
    set('variant-502-5-v3', 'rejected', 1);
    set('variant-504-6-v3', 'pending', 1);
    set('variant-606-1-v3', 'disputed', 0);
    set('variant-606-3-v3', 'pending', 0, 1);
    set('variant-606-6-v2', 'pending', 0);

    db.prepare(`DELETE FROM schema_migrations WHERE version=21`).run();
    expect(runMigrations(db)).toEqual([21]);
    seedContent(db);

    const get = (key: string) =>
      (db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).get(key) as any).review_status;
    expect(get('variant-502-5-v3')).toBe('rejected');
    expect(get('variant-504-6-v3')).toBe('pending');
    expect(get('variant-606-1-v3')).toBe('disputed');
    expect(get('variant-606-3-v3')).toBe('pending');
    expect(get('variant-606-6-v2')).toBe('approved');
    expect(runMigrations(db)).toEqual([]);
  });
});
