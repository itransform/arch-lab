// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { answerQuestion, quizSession } from '../src/domain/learning.js';
import { startSimulation } from '../src/domain/exam.js';

// 批4候选13道放行：pending -> approved，内容与 key 不改；叠加在批3候选2道放行（v24）之后；
// 逐题依据见 docs/batch4-release13.md（源自 docs/batch4-review.md 附记三口径），定版归 Codex。
const RELEASE13 = [
  'variant-501-3', 'variant-501-5', 'variant-501-6',
  'variant-506-1', 'variant-506-2',
  'variant-603-1-v2', 'variant-603-3-v2', 'variant-603-4-v2', 'variant-603-5-v2', 'variant-603-6-v2',
  'variant-604-1', 'variant-604-4', 'variant-604-6',
];
// 需修订11道已改写换 key（v27，见 docs/batch4-revision11.md），复验后全部 approved（#94 定版）
const REVISE11 = [
  'variant-501-1-v2', 'variant-501-2-v2', 'variant-501-4-v2', 'variant-603-2-v3',
  'variant-506-3-v2', 'variant-506-4-v2', 'variant-506-5-v2', 'variant-506-6-v2',
  'variant-604-2-v2', 'variant-604-3-v2', 'variant-604-5-v2',
];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('批4候选13道放行 内容包', () => {
  it('354 不变、approved 343/pending 11（#114停出批）、13 approved、需修订11道复验全部 approved', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(343);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(11);
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const key of RELEASE13) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    for (const key of REVISE11) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    // 答案分布 A3/B7/C1/D2（批次级偏差登记，不机械调序）
    const dist = RELEASE13.map((k) => byKey.get(k).answer[0]).sort().join('');
    expect(dist).toBe('AAABBBBBBBCDD');
    // 正确项唯一最长恰为审核登记的 3 道（括注/专有术语/否定项完整表述，非实质泄答）
    const ul = RELEASE13.filter((key) => {
      const q = byKey.get(key);
      const lens = q.options.map((o: string) => o.length);
      const cl = lens['ABCD'.indexOf(q.answer[0])];
      return cl === Math.max(...lens) && lens.filter((x: number) => x === Math.max(...lens)).length === 1;
    });
    expect(ul).toEqual(['variant-501-5', 'variant-506-2', 'variant-604-4']);
  });
});

describe('批4候选13道放行 v25迁移与真实入口', () => {
  it('全新库：13 道 approved 进考点组卷可提交，计数 835/11，重复 seed 幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const rows = db.prepare(
      `SELECT content_key,review_status,retired FROM questions WHERE content_key IN (${ph(RELEASE13)})`,
    ).all(...RELEASE13) as any[];
    expect(rows).toHaveLength(13);
    for (const r of rows) expect(r).toMatchObject({ review_status: 'approved', retired: 0 });
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c,
    ).toBe(835);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c,
    ).toBe(11);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    for (const slug of ['kp-501', 'kp-506', 'kp-603', 'kp-604']) {
      const ids = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: slug, count: 50 }).map((q: any) => q.id));
      const inside = RELEASE13.filter((k) =>
        (db.prepare(`SELECT kp_id FROM questions WHERE content_key=?`).get(k) as any).kp_id ===
        (db.prepare(`SELECT id FROM knowledge_points WHERE slug=?`).get(slug) as any).id);
      for (const key of inside) expect(ids.has(idOf(key)), `${slug} ${key}`).toBe(true);
    }
    for (const key of RELEASE13) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
    // 修订 11 道复验后全部 approved 可提交
    for (const key of REVISE11) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
  });

  it('普通/智能/顺序/随机/模考组卷可抽到 13 道（隔离其余 approved）', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='disputed' WHERE review_status='approved' AND content_key NOT IN (${ph(RELEASE13)})`,
    ).run(...RELEASE13);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    const want = new Set(RELEASE13.map(idOf));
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

  it('升级库：v25 只放行非人工 pending，历史保留，幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE13)})`,
    ).run(...RELEASE13);
    const qid = db.prepare(`SELECT id,kp_id FROM questions WHERE content_key='variant-604-6'`).get() as any;
    db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',1)`).run(qid.id);
    db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(qid.id);
    db.prepare(
      `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,next_review_at) VALUES(1,?,?,'f','b','2030-01-01')`,
    ).run(qid.id, qid.kp_id);
    db.prepare(`DELETE FROM schema_migrations WHERE version=25`).run();
    expect(runMigrations(db)).toEqual([25]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(RELEASE13)}) AND review_status='approved' AND retired=0`).get(...RELEASE13) as any).c,
    ).toBe(13);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(1);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(1);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c,
    ).toBe(1);
  });

  it('人工保护：人工 rejected/编辑 pending/存疑/停用不被 v25 覆盖', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (key: string, status: string, manual: number, retired = 0) =>
      db.prepare(`UPDATE questions SET review_status=?,manually_edited=?,retired=? WHERE content_key=?`)
        .run(status, manual, retired, key);
    set('variant-501-3', 'rejected', 1);
    set('variant-501-5', 'pending', 1);
    set('variant-501-6', 'disputed', 0);
    set('variant-506-1', 'pending', 0, 1);
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE13.slice(4))})`,
    ).run(...RELEASE13.slice(4));
    db.prepare(`DELETE FROM schema_migrations WHERE version=25`).run();
    expect(runMigrations(db)).toEqual([25]);
    seedContent(db);
    const get = (key: string) =>
      (db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).get(key) as any).review_status;
    expect(get('variant-501-3')).toBe('rejected');
    expect(get('variant-501-5')).toBe('pending');
    expect(get('variant-501-6')).toBe('disputed');
    expect(get('variant-506-1')).toBe('pending');
    for (const key of RELEASE13.slice(4)) expect(get(key), key).toBe('approved');
    expect(runMigrations(db)).toEqual([]);
  });
});
