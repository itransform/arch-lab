// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { answerQuestion, quizSession } from '../src/domain/learning.js';
import { startSimulation } from '../src/domain/exam.js';

// 28道修订题复验放行26（#94 Codex verified 定版：放行26、保持2 pending，
// 该 2 道已随 v30 放行）；内容与 key 不改，仅 reviewStatus + v28 迁移。
const RELEASE26 = [
  'variant-hotspot-hallucination-1-v2', 'variant-hotspot-rag-1-v2', 'variant-hotspot-rag-2-v2',
  'variant-hotspot-rag-3-v2', 'variant-hotspot-datalake-2-v2', 'variant-hotspot-datalake-3-v2',
  'variant-hotspot-aiops-1-v2', 'variant-hotspot-aiops-2-v2', 'variant-hotspot-aiops-3-v2',
  'variant-501-1-v2', 'variant-501-2-v2', 'variant-501-4-v2',
  'variant-505-2-v2', 'variant-505-6-v2',
  'variant-506-3-v2', 'variant-506-4-v2', 'variant-506-5-v2', 'variant-506-6-v2',
  'variant-601-3-v2', 'variant-601-6-v2',
  'variant-602-1-v2', 'variant-602-5-v2',
  'variant-603-2-v3',
  'variant-604-2-v2', 'variant-604-3-v2', 'variant-604-5-v2',
];
const KEEP2 = ['variant-hotspot-hallucination-2-v3', 'variant-602-6-v3']; // v28 时保持 pending，v30 已放行
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('复验放行26 内容包', () => {
  it('354 不变、approved 343/pending 11（#114停出批）、26 approved、原保持2已随 v30 放行', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(343);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(11);
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const key of RELEASE26) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
  });
});

describe('复验放行26 v28迁移与真实入口', () => {
  it('全新库：计数 880=824+11+45，26 与原保持2均可提交，重复 seed 幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(880);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c).toBe(824);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(11);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(45);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    for (const key of RELEASE26) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
    for (const key of KEEP2) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
  });

  it('普通/智能/顺序/随机/模考组卷可抽到 26 道（隔离其余 approved）', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='disputed' WHERE review_status='approved' AND content_key NOT IN (${ph(RELEASE26)})`,
    ).run(...RELEASE26);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    const want = new Set(RELEASE26.map(idOf));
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

  it('升级库：v28 只放行非人工 pending，历史保留，幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE26)})`,
    ).run(...RELEASE26);
    const qid = db.prepare(`SELECT id,kp_id FROM questions WHERE content_key='variant-604-5-v2'`).get() as any;
    db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',1)`).run(qid.id);
    db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(qid.id);
    db.prepare(
      `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,next_review_at) VALUES(1,?,?,'f','b','2030-01-01')`,
    ).run(qid.id, qid.kp_id);
    db.prepare(`DELETE FROM schema_migrations WHERE version=28`).run();
    expect(runMigrations(db)).toEqual([28]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(RELEASE26)}) AND review_status='approved' AND retired=0`).get(...RELEASE26) as any).c,
    ).toBe(26);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(1);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(1);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c,
    ).toBe(1);
  });

  it('人工保护：人工 rejected/编辑 pending/存疑/停用不被 v28 覆盖', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (key: string, status: string, manual: number, retired = 0) =>
      db.prepare(`UPDATE questions SET review_status=?,manually_edited=?,retired=? WHERE content_key=?`)
        .run(status, manual, retired, key);
    set(RELEASE26[0], 'rejected', 1);
    set(RELEASE26[1], 'pending', 1);
    set(RELEASE26[2], 'disputed', 0);
    set(RELEASE26[3], 'pending', 0, 1);
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE26.slice(4))})`,
    ).run(...RELEASE26.slice(4));
    db.prepare(`DELETE FROM schema_migrations WHERE version=28`).run();
    expect(runMigrations(db)).toEqual([28]);
    seedContent(db);
    const get = (key: string) =>
      (db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).get(key) as any).review_status;
    expect(get(RELEASE26[0])).toBe('rejected');
    expect(get(RELEASE26[1])).toBe('pending');
    expect(get(RELEASE26[2])).toBe('disputed');
    expect(get(RELEASE26[3])).toBe('pending');
    for (const key of RELEASE26.slice(4)) expect(get(key), key).toBe('approved');
    for (const key of KEEP2) expect(get(key), key).toBe('approved'); // seed 已 approved，v28 不动
    expect(runMigrations(db)).toEqual([]);
  });
});
