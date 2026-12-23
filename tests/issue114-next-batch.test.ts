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

// #114 下一批（Codex 7955994085 批准停出、7956951661 五道 pending 复审、
// 7956991122 101-3 联动隔离）：205-4/207-6/101-3 旧 key 停出换新 key
// pending；306/310 解析小修、307 选项小修、205-2 实质修订仍 pending；
// 206-5/205-5/datalake-3-v2/101-1/2/4/5 原 key 仅改解析；304/rag 不变。
// 不放行、不自验，新题待非作者盲审与 Codex 验收。
const MAP: Record<string, string> = {
  'variant-205-4': 'variant-205-4-v2',
  'variant-207-6': 'variant-207-6-v2',
  'variant-101-3': 'variant-101-3-v2',
};
const OLD_KEYS = Object.keys(MAP);
const NEW_KEYS = Object.values(MAP);
const KP_OF: Record<string, string> = {
  'variant-205-4-v2': 'kp-205',
  'variant-207-6-v2': 'kp-207',
  'variant-101-3-v2': 'kp-101',
};
const PENDING8 = [
  'variant-304-1-v2',
  'variant-306-1-v2',
  'variant-307-1-v2',
  'variant-310-1-v2',
  'variant-205-2-v2',
  ...NEW_KEYS,
];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('#114 下一批 内容包', () => {
  it('354=343 approved+11 pending（本批8+今日优先批3）、旧3key不在包、新3key pending 答案D/B/A、正确项非唯一最长', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(343);
    expect(
      qs.filter((q) => q.reviewStatus === 'pending').map((q) => q.contentKey).sort(),
    ).toEqual([...PENDING8, 'variant-318-3-v2', 'variant-102-3-v2', 'variant-102-1-v2'].sort());
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const [oldKey, newKey] of Object.entries(MAP)) {
      expect(byKey.has(oldKey), oldKey).toBe(false);
      const q = byKey.get(newKey);
      expect(q.reviewStatus, newKey).toBe('pending');
      expect(q.kpSlug, newKey).toBe(KP_OF[newKey]);
      expect(q.sourceNote).toContain(`版本隔离:替代旧版${oldKey}`);
      expect(new Set(q.options).size).toBe(4);
      expect(q.explanation, newKey).toContain(`选${q.answer[0]}`);
      for (const letter of 'ABCD') {
        if (letter !== q.answer[0]) {
          expect(q.explanation, `${newKey} ${letter}`).toContain(`${letter} `);
        }
      }
      const lens = q.options.map((o: string) => o.length);
      const cl = lens['ABCD'.indexOf(q.answer[0])];
      const uniqueLongest =
        cl === Math.max(...lens) &&
        lens.filter((x: number) => x === Math.max(...lens)).length === 1;
      expect(uniqueLongest, newKey).toBe(false);
    }
    expect(NEW_KEYS.map((k) => byKey.get(k).answer[0])).toEqual(['D', 'B', 'A']);
    // 判别条件逐项落地
    expect(byKey.get('variant-205-4-v2').stem).toContain('按嵌套属性过滤查询');
    expect(byKey.get('variant-207-6-v2').stem).toContain('无并发更新');
    expect(byKey.get('variant-207-6-v2').explanation).toContain('不等同线性一致');
    const q101 = byKey.get('variant-101-3-v2');
    expect(q101.options).toEqual(['56ns', '50ns', '40ns', '140ns']);
    expect(q101.explanation).toContain('(5+10-1)×4=56ns');
    expect(q101.explanation).toContain('50ns 是另一模型');
  });

  it('pending 修订与解析修订逐项落地、304/rag 不变、原key题面答案不变', () => {
    const qs = loadContentPacks().questions.questions as any[];
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    // 306/310 解析小修
    expect(byKey.get('variant-306-1-v2').explanation).toContain(
      'Web MVC 中通常由路由机制映射请求至控制器行动，非 ViewModel 职责',
    );
    expect(byKey.get('variant-310-1-v2').explanation).toContain(
      '令牌桶可积累额度而受控突发；恒速漏桶整形平滑输出',
    );
    // 307 选项小修：B 补持久队列、四项同构、答案不变
    const q307 = byKey.get('variant-307-1-v2');
    expect(q307.options[1]).toBe('持久队列及消息、发布与消费确认、有界重试和死信、原子幂等');
    expect(q307.answer).toEqual(['B']);
    const lens307 = q307.options.map((o: string) => o.length);
    expect(lens307[1] === Math.max(...lens307) && lens307.filter((x: number) => x === Math.max(...lens307)).length === 1).toBe(false);
    // 205-2 实质修订：选项只列模型名称
    const q205 = byKey.get('variant-205-2-v2');
    expect(q205.options).toEqual(['文档数据库模型', '图数据库模型', '关系数据库模型', '列族数据库模型']);
    expect(q205.explanation).toContain('不绝对比较性能');
    expect(q205.reviewStatus).toBe('pending');
    // 解析修订：限定条件与边界句
    expect(byKey.get('variant-206-5').explanation).toContain('不是 SCD 类型');
    expect(byKey.get('variant-206-5').explanation).not.toContain('退化维');
    expect(byKey.get('variant-205-5').explanation).toContain('关系型必然强一致');
    expect(byKey.get('variant-hotspot-datalake-3-v2').explanation).toContain(
      '有效快照及其引用文件仍存在',
    );
    expect(byKey.get('variant-101-1').explanation).toContain('同步模型下首条');
    expect(byKey.get('variant-101-2').explanation).toContain('理想单发射');
    expect(byKey.get('variant-101-4').explanation).toContain('理想单发射');
    expect(byKey.get('variant-101-5').explanation).toContain('理想单发射');
    for (const k of ['variant-206-5', 'variant-205-5', 'variant-hotspot-datalake-3-v2', 'variant-101-1', 'variant-101-2', 'variant-101-4', 'variant-101-5']) {
      expect(byKey.get(k).reviewStatus, k).toBe('approved');
    }
    expect(byKey.get('variant-206-5').answer).toEqual(['C']);
    expect(byKey.get('variant-205-5').answer).toEqual(['C']);
    // kp-101 精讲两模型同步
    const lesson = loadContentPacks().knowledge.lessons.find((l: any) => l.kpSlug === 'kp-101') as any;
    expect(lesson.why).toContain('(5+10-1)×4=56ns');
    expect(lesson.why).toContain('14+9×4=50ns');
    expect(lesson.why).toContain('先分模型');
  });
});

describe('#114 下一批 v34 迁移与真实入口', () => {
  it('全新库：旧3key不存在、本批8 pending 不进组卷不可提交、计数880=835+11+34、幂等', () => {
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
    for (const key of PENDING8) {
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
      clientId: 'issue114-next-fresh',
      answers: PENDING8.map((key) => ({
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
    const kp = db.prepare(`SELECT id FROM knowledge_points WHERE slug='kp-205'`).get() as any;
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

    db.prepare(`DELETE FROM schema_migrations WHERE version=34`).run();
    expect(runMigrations(db)).toEqual([34]);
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
      clientId: 'issue114-next-upgrade',
      answers: [...oldIds, ...PENDING8.map(idOfKey)].map((questionId) => ({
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
    const m0 = insert('variant-205-4', 'approved', 1);
    const m1 = insert('variant-101-3', 'pending', 1);
    insert('variant-207-6', 'rejected', 0);
    // 解析修订题的人工编辑行：seed 不得覆盖其解析
    db.prepare(
      `UPDATE questions SET manually_edited=1, explanation='人工解析保留' WHERE content_key='variant-206-5'`,
    ).run();

    db.prepare(`DELETE FROM schema_migrations WHERE version=34`).run();
    expect(runMigrations(db)).toEqual([34]);
    seedContent(db);
    const get = (key: string) =>
      db.prepare(`SELECT review_status,retired,explanation FROM questions WHERE content_key=?`).get(key) as any;
    expect(get('variant-205-4')).toMatchObject({ review_status: 'approved', retired: 1 });
    expect(get('variant-101-3')).toMatchObject({ review_status: 'pending', retired: 1 });
    expect(get('variant-207-6')).toMatchObject({ review_status: 'rejected', retired: 1 });
    expect(get('variant-206-5').explanation).toBe('人工解析保留');
    // 非人工解析修订行随 seed 更新到新解析
    expect(get('variant-205-5').explanation).toContain('关系型必然强一致');
    expect(answerQuestion(db, 1, { questionId: m0, selected: ['A'] })).toBeNull();
    expect(answerQuestion(db, 1, { questionId: m1, selected: ['A'] })).toBeNull();
    expect(runMigrations(db)).toEqual([]);
  });
});
