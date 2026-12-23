// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { answerQuestion, quizSession, submitQuizBatch } from '../src/domain/learning.js';
import { startSimulation } from '../src/domain/exam.js';

// 剩余 2 道 v3 修订题放行（#98 Codex verified 后指示单提放行 PR）：
// 仅 variant-hotspot-hallucination-2-v3、variant-602-6-v3 未人工编辑且
// 未停用的 pending 转 approved；不改题干/选项/答案/解析，不放行其他题。
const RELEASE2 = ['variant-hotspot-hallucination-2-v3', 'variant-602-6-v3'];
const OLD2 = ['variant-hotspot-hallucination-2-v2', 'variant-602-6-v2'];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('剩余2道放行 内容包', () => {
  it('354=343 approved+8 pending（#114停出批）、2 道 approved、旧 key 不在包', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(343);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(11);
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const key of RELEASE2) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    for (const key of OLD2) expect(byKey.has(key), key).toBe(false);
  });
});

describe('剩余2道放行 v30迁移与真实入口', () => {
  it('全新库：计数 880=835+11+34，2 道进考点/四模式/模考组卷可提交，重复 seed 幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(880);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c).toBe(835);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(11);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(34);
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    const kpOf: Record<string, string> = {
      'variant-hotspot-hallucination-2-v3': 'kp-321',
      'variant-602-6-v3': 'kp-602',
    };
    for (const key of RELEASE2) {
      const ids = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: kpOf[key], count: 50 }).map((q: any) => q.id));
      expect(ids.has(idOf(key)), `${kpOf[key]} ${key}`).toBe(true);
      expect(answerQuestion(db, 1, { questionId: idOf(key), selected: ['A'] }), key).not.toBeNull();
    }
    // 隔离其余 approved 后，四模式与模考组卷恰为这 2 道
    db.prepare(
      `UPDATE questions SET review_status='disputed' WHERE review_status='approved' AND content_key NOT IN (${ph(RELEASE2)})`,
    ).run(...RELEASE2);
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

  it('v29 库升级 v30：非人工 pending 转 approved，旧 key 停用拒提交，历史保留，重启幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    // 还原 v29 库形态：2 道 v3 为非人工 pending，旧 v2 行 disputed+retired 且有历史
    db.prepare(
      `UPDATE questions SET review_status='pending',manually_edited=0,retired=0 WHERE content_key IN (${ph(RELEASE2)})`,
    ).run(...RELEASE2);
    const kp = db.prepare(`SELECT id FROM knowledge_points WHERE slug='kp-602'`).get() as any;
    const oldIds: number[] = [];
    for (const key of OLD2) {
      const info = db.prepare(
        `INSERT INTO questions(stem,options_json,answer_json,content_key,kp_id,review_status,manually_edited,retired)
         VALUES('旧题','["甲","乙","丙","丁"]','["A"]',?,?,'disputed',0,1)`,
      ).run(key, kp.id);
      oldIds.push(Number(info.lastInsertRowid));
    }
    for (const id of oldIds) {
      db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["B"]',0)`).run(id);
      db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(id);
      db.prepare(
        `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,next_review_at) VALUES(1,?,?,'f','b','2030-01-01')`,
      ).run(id, kp.id);
    }
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(RELEASE2)}) AND review_status='pending' AND manually_edited=0 AND retired=0`).get(...RELEASE2) as any).c,
    ).toBe(2);

    db.prepare(`DELETE FROM schema_migrations WHERE version=30`).run();
    expect(runMigrations(db)).toEqual([30]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);

    for (const key of RELEASE2) {
      const row = db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
      expect(row, key).toEqual({ review_status: 'approved', retired: 0 });
    }
    // 升级库计数（旧 2 行保留）：882 = 835 + 11 + 36
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(882);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c).toBe(835);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(11);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(36);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(2);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(2);
    expect((db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c).toBe(2);
    // 旧版 key 单题与整组提交均拒，新版可提交
    const idOf = (key: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id as number;
    for (const id of oldIds) {
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] })).toBeNull();
    }
    const batch = submitQuizBatch(db, 1, {
      clientId: 'release2-upgrade',
      answers: [...oldIds, ...RELEASE2.map(idOf)].map((questionId) => ({ questionId, selected: ['A'] })),
    });
    expect(batch.total).toBe(2);
    expect(runMigrations(db)).toEqual([]);
  });

  it('人工保护：人工编辑/已决策/存疑/停用状态不被 v30 覆盖', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (key: string, status: string, manual: number, retired = 0) =>
      db.prepare(`UPDATE questions SET review_status=?,manually_edited=?,retired=? WHERE content_key=?`)
        .run(status, manual, retired, key);
    const get = (key: string) =>
      db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
    const rerunV30 = () => {
      db.prepare(`DELETE FROM schema_migrations WHERE version=30`).run();
      expect(runMigrations(db)).toEqual([30]);
    };
    // 人工编辑 pending / 人工 rejected
    set(RELEASE2[0], 'pending', 1);
    set(RELEASE2[1], 'rejected', 1);
    rerunV30();
    expect(get(RELEASE2[0])).toEqual({ review_status: 'pending', retired: 0 });
    expect(get(RELEASE2[1])).toEqual({ review_status: 'rejected', retired: 0 });
    // 非人工 disputed / 停用 pending
    set(RELEASE2[0], 'disputed', 0);
    set(RELEASE2[1], 'pending', 0, 1);
    rerunV30();
    expect(get(RELEASE2[0])).toEqual({ review_status: 'disputed', retired: 0 });
    expect(get(RELEASE2[1])).toEqual({ review_status: 'pending', retired: 1 });
    // 人工 approved 保持；正常非人工 pending 才放行
    set(RELEASE2[0], 'approved', 1);
    set(RELEASE2[1], 'pending', 0, 0);
    rerunV30();
    expect(get(RELEASE2[0])).toEqual({ review_status: 'approved', retired: 0 });
    expect(get(RELEASE2[1])).toEqual({ review_status: 'approved', retired: 0 });
    expect(runMigrations(db)).toEqual([]);
  });
});
