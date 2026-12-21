// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { answerQuestion, quizSession } from '../src/domain/learning.js';
import { startSimulation } from '../src/domain/exam.js';

// 批2候选23道放行：pending -> approved，内容与 key 不改；
// 逐题依据见 docs/batch2-release23.md（源自 #78 verified 审核），定版归 Codex。
const RELEASE23 = [
  'variant-503-1-v2', 'variant-503-2-v2-v3', 'variant-503-3-v2', 'variant-503-4-v2',
  'variant-503-5-v2', 'variant-503-6-v2', 'variant-505-1', 'variant-505-3',
  'variant-505-4', 'variant-505-5', 'variant-601-1', 'variant-601-2',
  'variant-601-4', 'variant-601-5', 'variant-602-2', 'variant-602-3',
  'variant-602-4', 'variant-605-1-v2', 'variant-605-2-v2', 'variant-605-3-v2',
  'variant-605-4-v2', 'variant-605-5-v2', 'variant-605-6-v2',
];
const REVISE7 = [
  'variant-505-2-v2', 'variant-505-6-v2', 'variant-601-3-v2', 'variant-601-6-v2',
  'variant-602-1-v2', 'variant-602-5-v2', 'variant-602-6-v2',
];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('批2候选23道放行 内容包', () => {
  it('354 不变、approved 352/pending 2、23 approved、修订7道-v2复验放行6+602-6-v2保持 pending', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(352);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(2);
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const key of RELEASE23) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    for (const key of REVISE7.slice(0, 6)) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    expect(byKey.get('variant-602-6-v2')?.reviewStatus).toBe('pending');
    // 答案分布 A3/B12/C2/D6（批次级偏差登记，不机械调序）
    const dist = RELEASE23.map((k) => byKey.get(k).answer[0]).sort().join('');
    expect(dist).toBe('AAABBBBBBBBBBBBCCDDDDDD');
    // 正确项唯一最长恰为审核登记的 4 道（定义/术语完整表述，非实质泄答）
    const ul = RELEASE23.filter((key) => {
      const q = byKey.get(key);
      const lens = q.options.map((o: string) => o.length);
      const cl = lens['ABCD'.indexOf(q.answer[0])];
      return cl === Math.max(...lens) && lens.filter((x: number) => x === Math.max(...lens)).length === 1;
    });
    expect(ul).toEqual(['variant-601-1', 'variant-601-4', 'variant-602-2', 'variant-602-3']);
  });
});

describe('批2候选23道放行 v22迁移与真实入口', () => {
  it('全新库：23 道 approved 进考点组卷可提交，计数 844/2，重复 seed 幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const rows = db.prepare(
      `SELECT content_key,review_status,retired FROM questions WHERE content_key IN (${ph(RELEASE23)})`,
    ).all(...RELEASE23) as any[];
    expect(rows).toHaveLength(23);
    for (const r of rows) expect(r).toMatchObject({ review_status: 'approved', retired: 0 });
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c,
    ).toBe(844);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c,
    ).toBe(2);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    for (const slug of ['kp-503', 'kp-505', 'kp-601', 'kp-602', 'kp-605']) {
      const ids = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: slug, count: 50 }).map((q: any) => q.id));
      const inside = RELEASE23.filter((k) =>
        (db.prepare(`SELECT kp_id FROM questions WHERE content_key=?`).get(k) as any).kp_id ===
        (db.prepare(`SELECT id FROM knowledge_points WHERE slug=?`).get(slug) as any).id);
      for (const key of inside) expect(ids.has(idOf(key)), `${slug} ${key}`).toBe(true);
    }
    for (const key of RELEASE23) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
    // 修订 7 道复验后 6 道 approved 可提交，602-6-v2 保持 pending 不可提交（#94 定版）
    for (const key of REVISE7.slice(0, 6)) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
    expect(answerQuestion(db, 1, { questionId: idOf('variant-602-6-v2'), selected: ['A'] })).toBeNull();
  });

  it('普通/智能/顺序/随机/模考组卷可抽到 23 道（隔离其余 approved）', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='disputed' WHERE review_status='approved' AND content_key NOT IN (${ph(RELEASE23)})`,
    ).run(...RELEASE23);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    const want = new Set(RELEASE23.map(idOf));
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

  it('升级库：v22 只放行非人工 pending，历史保留，幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE23)})`,
    ).run(...RELEASE23);
    const qid = db.prepare(`SELECT id,kp_id FROM questions WHERE content_key='variant-605-6-v2'`).get() as any;
    db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',1)`).run(qid.id);
    db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(qid.id);
    db.prepare(
      `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,next_review_at) VALUES(1,?,?,'f','b','2030-01-01')`,
    ).run(qid.id, qid.kp_id);
    db.prepare(`DELETE FROM schema_migrations WHERE version=22`).run();
    expect(runMigrations(db)).toEqual([22]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(RELEASE23)}) AND review_status='approved' AND retired=0`).get(...RELEASE23) as any).c,
    ).toBe(23);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(1);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(1);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c,
    ).toBe(1);
  });

  it('人工保护：人工 rejected/编辑 pending/存疑/停用不被 v22 覆盖', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (key: string, status: string, manual: number, retired = 0) =>
      db.prepare(`UPDATE questions SET review_status=?,manually_edited=?,retired=? WHERE content_key=?`)
        .run(status, manual, retired, key);
    set('variant-503-1-v2', 'rejected', 1);
    set('variant-503-2-v2-v3', 'pending', 1);
    set('variant-503-3-v2', 'disputed', 0);
    set('variant-503-4-v2', 'pending', 0, 1);
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE23.slice(4))})`,
    ).run(...RELEASE23.slice(4));
    db.prepare(`DELETE FROM schema_migrations WHERE version=22`).run();
    expect(runMigrations(db)).toEqual([22]);
    seedContent(db);
    const get = (key: string) =>
      (db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).get(key) as any).review_status;
    expect(get('variant-503-1-v2')).toBe('rejected');
    expect(get('variant-503-2-v2-v3')).toBe('pending');
    expect(get('variant-503-3-v2')).toBe('disputed');
    expect(get('variant-503-4-v2')).toBe('pending');
    for (const key of RELEASE23.slice(4)) expect(get(key), key).toBe('approved');
    expect(runMigrations(db)).toEqual([]);
  });
});
