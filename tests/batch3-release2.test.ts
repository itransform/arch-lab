// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { answerQuestion, quizSession } from '../src/domain/learning.js';
import { startSimulation } from '../src/domain/exam.js';

// 批3候选2道放行：pending -> approved，内容与 key 不改；
// 逐题依据见 docs/batch3-release2.md（源自 docs/batch3-review.md 逐题结论），定版归 Codex。
const RELEASE2 = ['variant-hotspot-hallucination-3', 'variant-hotspot-datalake-1'];
// 需修订10道已改写换 -v2 key（v26，见 docs/batch3-revision10.md）；复验放行 9 道，
// hallucination-2-v2 保持 pending 不可提交（#94 Codex 定版）
const REVISE10 = [
  'variant-hotspot-hallucination-1-v2', 'variant-hotspot-hallucination-2-v2',
  'variant-hotspot-rag-1-v2', 'variant-hotspot-rag-2-v2', 'variant-hotspot-rag-3-v2',
  'variant-hotspot-datalake-2-v2', 'variant-hotspot-datalake-3-v2',
  'variant-hotspot-aiops-1-v2', 'variant-hotspot-aiops-2-v2', 'variant-hotspot-aiops-3-v2',
];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('批3候选2道放行 内容包', () => {
  it('354 不变、approved 352/pending 2、2 approved、需修订10道复验放行9+hallucination-2-v2保持 pending', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(352);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(2);
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const key of RELEASE2) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    for (const key of REVISE10.filter((k) => k !== 'variant-hotspot-hallucination-2-v2'))
      expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    expect(byKey.get('variant-hotspot-hallucination-2-v2')?.reviewStatus).toBe('pending');
    // 答案分布 B1/C1
    const dist = RELEASE2.map((k) => byKey.get(k).answer[0]).sort().join('');
    expect(dist).toBe('BC');
    // 正确项唯一最长 0/2（hallucination-3 最长为错项 A，datalake-1 仅 +2 字但四项基本等长——
    // datalake-1 正确项 35 字为唯一最长，此处按实测登记，判定非实质泄答见 docs/batch3-release2.md）
    const ul = RELEASE2.filter((key) => {
      const q = byKey.get(key);
      const lens = q.options.map((o: string) => o.length);
      const cl = lens['ABCD'.indexOf(q.answer[0])];
      return cl === Math.max(...lens) && lens.filter((x: number) => x === Math.max(...lens)).length === 1;
    });
    expect(ul).toEqual(['variant-hotspot-datalake-1']);
  });
});

describe('批3候选2道放行 v24迁移与真实入口', () => {
  it('全新库：2 道 approved 进考点组卷可提交，计数 844/2，重复 seed 幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const rows = db.prepare(
      `SELECT content_key,review_status,retired FROM questions WHERE content_key IN (${ph(RELEASE2)})`,
    ).all(...RELEASE2) as any[];
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toMatchObject({ review_status: 'approved', retired: 0 });
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c,
    ).toBe(844);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c,
    ).toBe(2);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    for (const slug of ['kp-321', 'kp-323']) {
      const ids = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: slug, count: 50 }).map((q: any) => q.id));
      const inside = RELEASE2.filter((k) =>
        (db.prepare(`SELECT kp_id FROM questions WHERE content_key=?`).get(k) as any).kp_id ===
        (db.prepare(`SELECT id FROM knowledge_points WHERE slug=?`).get(slug) as any).id);
      for (const key of inside) expect(ids.has(idOf(key)), `${slug} ${key}`).toBe(true);
    }
    for (const key of RELEASE2) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
    // 修订 10 道复验后 9 道 approved 可提交，hallucination-2-v2 保持 pending 不可提交
    for (const key of REVISE10.filter((k) => k !== 'variant-hotspot-hallucination-2-v2')) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
    expect(answerQuestion(db, 1, { questionId: idOf('variant-hotspot-hallucination-2-v2'), selected: ['A'] })).toBeNull();
  });

  it('普通/智能/顺序/随机/模考组卷可抽到 2 道（隔离其余 approved）', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='disputed' WHERE review_status='approved' AND content_key NOT IN (${ph(RELEASE2)})`,
    ).run(...RELEASE2);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    const want = new Set(RELEASE2.map(idOf));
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

  it('升级库：v24 只放行非人工 pending，历史保留，幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE2)})`,
    ).run(...RELEASE2);
    const qid = db.prepare(`SELECT id,kp_id FROM questions WHERE content_key='variant-hotspot-datalake-1'`).get() as any;
    db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',1)`).run(qid.id);
    db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(qid.id);
    db.prepare(
      `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,next_review_at) VALUES(1,?,?,'f','b','2030-01-01')`,
    ).run(qid.id, qid.kp_id);
    db.prepare(`DELETE FROM schema_migrations WHERE version=24`).run();
    expect(runMigrations(db)).toEqual([24]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(RELEASE2)}) AND review_status='approved' AND retired=0`).get(...RELEASE2) as any).c,
    ).toBe(2);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(1);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(1);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c,
    ).toBe(1);
  });

  it('人工保护：人工 rejected/编辑 pending 不被 v24 覆盖', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (key: string, status: string, manual: number, retired = 0) =>
      db.prepare(`UPDATE questions SET review_status=?,manually_edited=?,retired=? WHERE content_key=?`)
        .run(status, manual, retired, key);
    set('variant-hotspot-hallucination-3', 'rejected', 1);
    set('variant-hotspot-datalake-1', 'pending', 1);
    db.prepare(`DELETE FROM schema_migrations WHERE version=24`).run();
    expect(runMigrations(db)).toEqual([24]);
    seedContent(db);
    const get = (key: string) =>
      (db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).get(key) as any).review_status;
    expect(get('variant-hotspot-hallucination-3')).toBe('rejected');
    expect(get('variant-hotspot-datalake-1')).toBe('pending');
    expect(runMigrations(db)).toEqual([]);
  });

  it('存疑/停用保护：disputed 与 retired pending 不被 v24 覆盖', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (key: string, status: string, manual: number, retired = 0) =>
      db.prepare(`UPDATE questions SET review_status=?,manually_edited=?,retired=? WHERE content_key=?`)
        .run(status, manual, retired, key);
    set('variant-hotspot-hallucination-3', 'disputed', 0);
    set('variant-hotspot-datalake-1', 'pending', 0, 1);
    db.prepare(`DELETE FROM schema_migrations WHERE version=24`).run();
    expect(runMigrations(db)).toEqual([24]);
    seedContent(db);
    const get = (key: string) =>
      (db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).get(key) as any).review_status;
    expect(get('variant-hotspot-hallucination-3')).toBe('disputed');
    expect(get('variant-hotspot-datalake-1')).toBe('pending');
    expect(runMigrations(db)).toEqual([]);
  });
});
