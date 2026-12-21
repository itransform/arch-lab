// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { answerQuestion, quizSession } from '../src/domain/learning.js';
import { startSimulation } from '../src/domain/exam.js';

// 批1首批13道独立放行：pending -> approved，内容与 key 不改；
// 批1修订 5 道保持 pending 待 Codex 复验，不随本批放行。
const RELEASE13 = [
  'variant-502-1-v2', 'variant-502-2-v2', 'variant-502-3-v2', 'variant-502-4-v2',
  'variant-502-6-v2', 'variant-504-1-v2', 'variant-504-2-v2', 'variant-504-3-v2',
  'variant-504-4-v2', 'variant-504-5-v2', 'variant-606-2', 'variant-606-4',
  'variant-606-5',
];
const KEEP_PENDING5 = [
  'variant-502-5-v3', 'variant-504-6-v3', 'variant-606-1-v3',
  'variant-606-3-v3', 'variant-606-6-v2',
];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('批1首批13道放行 内容包', () => {
  it('354 不变、approved 283/pending 71、13 道 approved、修订 5 道 pending', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(283);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(71);
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const key of RELEASE13) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    for (const key of KEEP_PENDING5) expect(byKey.get(key)?.reviewStatus, key).toBe('pending');
    // 长度提示登记：504-4 唯一最长源于记录名本身；606-5 正确项复合定义偏长、干扰项成体系
    const lens = (key: string) => byKey.get(key).options.map((o: string) => o.length);
    expect(lens('variant-504-4-v2')).toEqual([1, 4, 5, 2]);
    expect(byKey.get('variant-504-4-v2').options).toEqual(['A', 'AAAA', 'CNAME', 'MX']);
    expect(lens('variant-606-5')).toEqual([4, 7, 4, 4]);
  });
});

describe('批1首批13道放行 v20迁移与真实入口', () => {
  it('全新库：13 道 approved 可组卷，修订 5 道 pending 不进组卷/提交，重复 seed 幂等', () => {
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
    ).toBe(775);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c,
    ).toBe(71);

    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    // 考点组卷：三考点放行题全进、修订题不进
    const kpCases: [string, string[], string[]][] = [
      ['kp-502', RELEASE13.slice(0, 5), ['variant-502-5-v3']],
      ['kp-504', RELEASE13.slice(5, 10), ['variant-504-6-v3']],
      ['kp-606', RELEASE13.slice(10), ['variant-606-1-v3', 'variant-606-3-v3', 'variant-606-6-v2']],
    ];
    for (const [slug, inside, outside] of kpCases) {
      const ids = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: slug, count: 50 }).map((q: any) => q.id));
      for (const key of inside) expect(ids.has(idOf(key)), `${slug} ${key}`).toBe(true);
      for (const key of outside) expect(ids.has(idOf(key)), `${slug} ${key}`).toBe(false);
    }
    // 提交：放行题可答、pending 修订题拒答
    expect(answerQuestion(db, 1, { questionId: idOf('variant-502-1-v2'), selected: ['B'] })).not.toBeNull();
    for (const key of KEEP_PENDING5) {
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).toBeNull();
    }
  });

  it('普通/智能/顺序/模考组卷可抽到 13 道且抽不到 pending 5 道', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    // 只保留 13 道 approved，其余 approved 暂转 disputed，验证各入口的资格过滤本身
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

  it('升级库：v20 只放行非人工 pending，历史保留，幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    // 模拟升级前：13 道仍 pending（非人工），其中一道已有历史
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0 WHERE content_key IN (${ph(RELEASE13)})`,
    ).run(...RELEASE13);
    const qid = (db.prepare(`SELECT id,kp_id FROM questions WHERE content_key='variant-606-5'`).get() as any);
    db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',0)`).run(qid.id);
    db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(qid.id);
    db.prepare(
      `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,next_review_at) VALUES(1,?,?,'f','b','2030-01-01')`,
    ).run(qid.id, qid.kp_id);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(RELEASE13)}) AND review_status='pending'`).get(...RELEASE13) as any).c,
    ).toBe(13);

    db.prepare(`DELETE FROM schema_migrations WHERE version=20`).run();
    expect(runMigrations(db)).toEqual([20]);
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

  it('人工保护：人工 rejected/编辑 pending/存疑不被 v20 覆盖', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (key: string, status: string, manual: number) =>
      db.prepare(`UPDATE questions SET review_status=?,manually_edited=? WHERE content_key=?`).run(status, manual, key);
    set('variant-502-1-v2', 'rejected', 1); // 人工拒绝
    set('variant-502-2-v2', 'pending', 1); // 人工编辑后仍待审，内容未经复核不放行
    set('variant-502-3-v2', 'disputed', 0); // 存疑
    set('variant-502-4-v2', 'approved', 1); // 人工已放行
    for (const key of RELEASE13.slice(4)) set(key, 'pending', 0);

    db.prepare(`DELETE FROM schema_migrations WHERE version=20`).run();
    expect(runMigrations(db)).toEqual([20]);
    seedContent(db);

    const get = (key: string) =>
      (db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).get(key) as any).review_status;
    expect(get('variant-502-1-v2')).toBe('rejected');
    expect(get('variant-502-2-v2')).toBe('pending');
    expect(get('variant-502-3-v2')).toBe('disputed');
    expect(get('variant-502-4-v2')).toBe('approved');
    for (const key of RELEASE13.slice(4)) expect(get(key), key).toBe('approved');
    expect(runMigrations(db)).toEqual([]);
  });
});
