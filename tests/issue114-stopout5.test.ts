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

// #114 停出批（Codex 7947741993 批准先执行）：304-1 泄题、306-1/310-1 多解、
// 307-1 绝对保证、205-2 缺判别条件，共 5 个旧 key 停出；新 key -v2 五道
// 全部 pending 待独立盲审与 Codex 验收，不放行。旧 key 不在内容包，
// 升级库由迁移 v32 转 disputed+retired，历史保留、不改判。
const MAP: Record<string, string> = {
  'variant-304-1': 'variant-304-1-v2',
  'variant-306-1': 'variant-306-1-v2',
  'variant-310-1': 'variant-310-1-v2',
  'variant-307-1': 'variant-307-1-v2',
  'variant-205-2': 'variant-205-2-v2',
};
const OLD_KEYS = Object.keys(MAP);
const NEW_KEYS = Object.values(MAP);
const KP_OF: Record<string, string> = {
  'variant-304-1-v2': 'kp-304',
  'variant-306-1-v2': 'kp-306',
  'variant-310-1-v2': 'kp-310',
  'variant-307-1-v2': 'kp-307',
  'variant-205-2-v2': 'kp-205',
};
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('#114 停出批 内容包', () => {
  it('354=343 approved+11 pending、旧key不在包、新key pending、答案A/C/D/B/D、解析逐项引用', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(343);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(11);
    expect(
      qs.filter((q) => q.reviewStatus === 'pending').map((q) => q.contentKey).sort(),
    ).toEqual([...NEW_KEYS, 'variant-205-4-v2', 'variant-207-6-v2', 'variant-101-3-v2', 'variant-318-3-v2', 'variant-102-3-v2', 'variant-102-1-v2'].sort()); // 本批5 + 下一批3 + 今日优先批3
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const [oldKey, newKey] of Object.entries(MAP)) {
      expect(byKey.has(oldKey), oldKey).toBe(false);
      const q = byKey.get(newKey);
      expect(q, newKey).toBeTruthy();
      expect(q.reviewStatus, newKey).toBe('pending');
      expect(q.kpSlug, newKey).toBe(KP_OF[newKey]);
      expect(q.sourceNote).toContain(`版本隔离:替代旧版${oldKey}`);
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.explanation, newKey).toContain(`选${q.answer[0]}`);
      for (const letter of 'ABCD') {
        if (letter !== q.answer[0]) {
          expect(q.explanation, `${newKey} ${letter}`).toContain(`${letter} `);
        }
      }
      // 304-1-v2 四项为六要素术语本身（Codex 修稿原样），正确项长度差为术语长度；
      // 其余四道正确项不得唯一最长。
      if (newKey !== 'variant-304-1-v2') {
        const lens = q.options.map((o: string) => o.length);
        const cl = lens['ABCD'.indexOf(q.answer[0])];
        const uniqueLongest =
          cl === Math.max(...lens) &&
          lens.filter((x: number) => x === Math.max(...lens)).length === 1;
        expect(uniqueLongest, newKey).toBe(false);
      }
    }
    expect(NEW_KEYS.map((k) => byKey.get(k).answer[0])).toEqual(['A', 'C', 'D', 'B', 'D']);
    // Codex 修稿要点逐项落地
    const q304 = byKey.get('variant-304-1-v2');
    expect(q304.stem).toContain('每秒500次请求');
    expect(q304.options).toEqual(['触发请求主体', '环境', '制品', '响应度量']);
    const q307 = byKey.get('variant-307-1-v2');
    expect(q307.explanation).toContain('处理成功后再消费确认');
    expect(q307.options[1]).toContain('持久队列及消息');
    expect(q307.explanation).toContain('有界重试');
    expect(q307.explanation).toContain('死信');
    expect(q307.explanation).toContain('原子幂等');
    expect(q307.explanation).toContain('不能承诺绝对不丢');
    const q205 = byKey.get('variant-205-2-v2');
    // 205-2-v2 已按 Codex 7956951661 实质修订：行键/列族/单元格多版本设题
    expect(q205.stem).toContain('行键');
    expect(q205.stem).toContain('多个时间戳版本');
    expect(q205.explanation).toContain('不绝对比较性能');
  });
});

describe('#114 停出批 v32 迁移与真实入口', () => {
  it('全新库：旧key不存在、新key pending 不进组卷不可提交、计数880=835+11+34、幂等', () => {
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
    // disputed 34 为原有真题争议，本批旧 key 全新库不存在、不混入
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(34);
    for (const key of NEW_KEYS) {
      const row = db
        .prepare(`SELECT id,review_status,retired FROM questions WHERE content_key=?`)
        .get(key) as any;
      expect(row, key).toMatchObject({ review_status: 'pending', retired: 0 });
      const ids = new Set(
        quizSession(db, 1, { mode: 'kp', kpSlug: KP_OF[key], count: 50 }).map((q: any) => q.id),
      );
      expect(ids.has(row.id), `${KP_OF[key]} ${key}`).toBe(false);
      expect(answerQuestion(db, 1, { questionId: row.id, selected: ['A'] }), key).toBeNull();
    }
    const batch = submitQuizBatch(db, 1, {
      clientId: 'issue114-stopout-fresh',
      answers: NEW_KEYS.map((key) => ({
        questionId: (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id,
        selected: ['A'],
      })),
    });
    expect(batch.total).toBe(0);
  });

  it('升级库：旧5道转 disputed+retired、历史保留、旧题提交全拒、新题 pending、幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const kp = db.prepare(`SELECT id FROM knowledge_points WHERE slug='kp-304'`).get() as any;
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
    ).toBe(5);

    db.prepare(`DELETE FROM schema_migrations WHERE version=32`).run();
    expect(runMigrations(db)).toEqual([32]);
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
    // 升级库计数（本批旧5行保留）：885 = 835 + 11 + 39（原34真题争议+本批5；下一批3道全新库不存在）
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(885);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c,
    ).toBe(835);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(11);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(39);
    // 历史保留且不改判
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1 AND correct=0`).get() as any).c).toBe(5);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(5);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c,
    ).toBe(5);
    for (const id of oldIds) {
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] })).toBeNull();
    }
    const idOfKey = (k: string) =>
      (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(k) as any).id;
    const batch = submitQuizBatch(db, 1, {
      clientId: 'issue114-stopout-upgrade',
      answers: [...oldIds, ...NEW_KEYS.map(idOfKey)].map((questionId) => ({
        questionId,
        selected: ['A'],
      })),
    });
    expect(batch.total).toBe(0); // 旧 retired 与新 pending 均拒提交
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(5);
    const overview = quizOverview(db, 1);
    expect(overview.reviewPriority.wrongQuestions).toBe(0); // 旧题历史错题不进回炉
  });

  it('人工编辑保护：manual 状态不覆盖但 retired 拒提交；rejected 不变', () => {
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
    const m0 = insert('variant-304-1', 'approved', 1);
    const m1 = insert('variant-205-2', 'pending', 1);
    insert('variant-306-1', 'rejected', 0);

    db.prepare(`DELETE FROM schema_migrations WHERE version=32`).run();
    expect(runMigrations(db)).toEqual([32]);
    const get = (key: string) =>
      db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
    expect(get('variant-304-1')).toEqual({ review_status: 'approved', retired: 1 });
    expect(get('variant-205-2')).toEqual({ review_status: 'pending', retired: 1 });
    expect(get('variant-306-1')).toEqual({ review_status: 'rejected', retired: 1 });
    expect(answerQuestion(db, 1, { questionId: m0, selected: ['A'] })).toBeNull();
    expect(answerQuestion(db, 1, { questionId: m1, selected: ['A'] })).toBeNull();
    expect(runMigrations(db)).toEqual([]);
  });
});
