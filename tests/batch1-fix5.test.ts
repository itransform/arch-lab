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

// 批1 修订 5 道：旧 key -> 新 key（实质改题换新 key、新题 pending、旧题 retired 保留历史）
const MAP: Record<string, string> = {
  'variant-502-5-v2': 'variant-502-5-v3',
  'variant-504-6-v2': 'variant-504-6-v3',
  'variant-606-1-v2': 'variant-606-1-v3',
  'variant-606-3-v2': 'variant-606-3-v3',
  'variant-606-6': 'variant-606-6-v2',
};
const OLD_KEYS = Object.keys(MAP);
const NEW_KEYS = Object.values(MAP);
// 批1 其余 13 道已于首批放行 approved（本批 5 道修订题已于剩余放行 approved）
const KEEP13 = [
  'variant-502-1-v2', 'variant-502-2-v2', 'variant-502-3-v2', 'variant-502-4-v2',
  'variant-502-6-v2', 'variant-504-1-v2', 'variant-504-2-v2', 'variant-504-3-v2',
  'variant-504-4-v2', 'variant-504-5-v2', 'variant-606-2', 'variant-606-4',
  'variant-606-5',
];

describe('批1修订5道 内容包', () => {
  it('新key已放行入包、旧key不在包、13道已放行、正确项非唯一最长', () => {
    const qs = loadContentPacks().questions.questions as any[];
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const [oldKey, newKey] of Object.entries(MAP)) {
      expect(byKey.has(oldKey), oldKey).toBe(false);
      const q = byKey.get(newKey);
      expect(q, newKey).toBeTruthy();
      expect(q.reviewStatus).toBe('approved'); // 批1剩余5道已放行
      expect(q.sourceNote).toContain(`版本隔离:替代旧版${oldKey}`);
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      const lens = q.options.map((o: string) => o.length);
      const correctLen = lens['ABCD'.indexOf(q.answer[0])];
      const uniqueLongest =
        correctLen === Math.max(...lens) &&
        lens.filter((x: number) => x === Math.max(...lens)).length === 1;
      expect(uniqueLongest, `${newKey} 正确项不得唯一最长 ${lens}`).toBe(false);
      // 解析逐项引用三个错误选项字母
      for (const letter of 'ABCD') {
        if (letter !== q.answer[0]) expect(q.explanation).toContain(`${letter} `);
      }
    }
    for (const key of KEEP13) expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    // 502-5 题干须限定保留优先级调度，排除先来先服务双解
    expect(byKey.get('variant-502-5-v3').stem).toContain('保留优先级调度');
    // 606-1/606-3 二次修订：官方术语与逐项解析一致，不靠凑字数
    const q6061 = byKey.get('variant-606-1-v3');
    expect(q6061.options).toEqual(['架构内容框架', '架构开发方法', '企业连续体', '架构能力框架']);
    expect(q6061.answer).toEqual(['B']);
    expect(q6061.explanation).toContain('Architecture Capability Framework');
    expect(q6061.explanation).not.toContain('成熟度框架');
    const q6063 = byKey.get('variant-606-3-v3');
    expect(q6063.options).toEqual(['架构愿景', '迁移规划', '需求管理', '实施治理']);
    expect(q6063.answer).toEqual(['C']);
    expect(q6063.explanation).toContain('Requirements Management');
    expect(q6063.explanation).toContain('识别');
    expect(q6063.explanation).toContain('跨阶段跟踪');
    expect(q6063.options).not.toContain('需求变更管理');
  });
});

describe('批1修订5道 v18迁移与真实入口', () => {
  it('旧题停用不进组卷/提交/错题计数，新题已放行可组卷，历史保留，幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    // 模拟升级前旧库：5 道旧题已 approved 且有答题/收藏/记忆卡历史
    const kp = db.prepare(`SELECT id FROM knowledge_points WHERE slug='kp-606'`).get() as any;
    const oldIds: number[] = [];
    for (const key of OLD_KEYS) {
      const info = db.prepare(
        `INSERT INTO questions(stem,options_json,answer_json,content_key,kp_id,review_status,manually_edited)
         VALUES('旧题','["甲","乙","丙","丁"]','["A"]',?,?,'approved',0)`,
      ).run(key, kp.id);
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
    // 前置状态断言：升级前旧题确实 approved 且未停用
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${OLD_KEYS.map(() => '?').join(',')}) AND review_status='approved' AND retired=0`).get(...OLD_KEYS) as any).c,
    ).toBe(5);

    db.prepare(`DELETE FROM schema_migrations WHERE version IN (18,19)`).run();
    expect(runMigrations(db)).toEqual([18, 19]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);

    for (const key of OLD_KEYS) {
      const row = db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
      expect(row, key).toEqual({ review_status: 'disputed', retired: 1 });
      expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key=?`).get(key) as any).c).toBe(1);
    }
    for (const key of NEW_KEYS) {
      const row = db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
      expect(row, key).toEqual({ review_status: 'approved', retired: 0 }); // 剩余5道已放行
      expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key=?`).get(key) as any).c).toBe(1);
    }
    // 历史保留：答题/收藏/记忆卡不丢、排期不变
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(5);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(5);
    expect((db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c).toBe(5);

    // 组卷：旧题（retired）不进；新题已放行，kp-606 的 3 道新题进组卷
    const session = quizSession(db, 1, { mode: 'kp', kpSlug: 'kp-606', count: 50 });
    const sessionIds = new Set(session.map((q: any) => q.id));
    const newIds = NEW_KEYS.map(
      (k) => (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(k) as any).id,
    );
    for (const id of oldIds) expect(sessionIds.has(id)).toBe(false);
    for (const key of ['variant-606-1-v3', 'variant-606-3-v3', 'variant-606-6-v2']) {
      const id = (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id;
      expect(sessionIds.has(id), key).toBe(true);
    }

    // 提交：旧题单题与批量都拒；新题已放行可答（用标答不新增错题）
    for (const id of oldIds) {
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] })).toBeNull();
    }
    const batch = submitQuizBatch(db, 1, {
      clientId: 'batch1-fix5',
      answers: oldIds.map((questionId) => ({ questionId, selected: ['A'] })),
    });
    expect(batch.total).toBe(0);
    const correctOf: Record<string, string> = {
      'variant-502-5-v3': 'A', 'variant-504-6-v3': 'D', 'variant-606-1-v3': 'B',
      'variant-606-3-v3': 'C', 'variant-606-6-v2': 'A',
    };
    for (const key of NEW_KEYS) {
      const id = (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id;
      expect(answerQuestion(db, 1, { questionId: id, selected: [correctOf[key]] }), key).not.toBeNull();
    }
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(10);

    // 错题计数/分组：旧题错答历史保留但不再计入待复习错题
    const overview = quizOverview(db, 1);
    expect(overview.reviewPriority.wrongQuestions).toBe(0);
    expect(overview.wrongGroups).toEqual([]);
  });

  it('人工编辑保护与状态保留：manual approved 不改状态但 retired 拒提交；pending/rejected/disputed 不变', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const insert = (key: string, status: string, manual: number) =>
      Number(
        db.prepare(
          `INSERT INTO questions(stem,options_json,answer_json,content_key,review_status,manually_edited)
           VALUES('旧题','["甲","乙","丙","丁"]','["A"]',?,?,?)`,
        ).run(key, status, manual).lastInsertRowid,
      );
    const manualId = insert('variant-606-1', 'approved', 1);
    insert('variant-606-3', 'pending', 0);
    insert('variant-606-6', 'rejected', 0);
    insert('variant-502-5-v2', 'disputed', 0);

    db.prepare(`DELETE FROM schema_migrations WHERE version IN (18,19)`).run();
    expect(runMigrations(db)).toEqual([18, 19]);

    const get = (key: string) =>
      db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
    // 与 v17 既有语义一致：人工编辑保护 review_status，retired 仍停用
    expect(get('variant-606-1')).toEqual({ review_status: 'approved', retired: 1 });
    expect(get('variant-606-3')).toEqual({ review_status: 'pending', retired: 1 });
    expect(get('variant-606-6')).toEqual({ review_status: 'rejected', retired: 1 });
    expect(get('variant-502-5-v2')).toEqual({ review_status: 'disputed', retired: 1 });
    expect(answerQuestion(db, 1, { questionId: manualId, selected: ['A'] })).toBeNull();
    expect(runMigrations(db)).toEqual([]);
  });

  it('全新库：旧key不存在、新key已放行，重复 seed 不重复', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    for (const key of OLD_KEYS) {
      expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key=?`).get(key) as any).c).toBe(0);
    }
    for (const key of NEW_KEYS) {
      const rows = db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).all(key) as any[];
      expect(rows).toEqual([{ review_status: 'approved' }]);
    }
  });
});
