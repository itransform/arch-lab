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

// 保持 pending 2 道修订（#79 Codex 安排）：hallucination-2 补题干逐例约束排除
// 第二可辩护项、602-6 统一选项粒度消除独长；换 -v3 key、新稿 pending、
// 旧题 v29 retired 保留历史。逐题依据见 docs/pending2-revision.md，放行归 Codex。
const MAP: Record<string, string> = {
  'variant-hotspot-hallucination-2-v2': 'variant-hotspot-hallucination-2-v3',
  'variant-602-6-v2': 'variant-602-6-v3',
};
const OLD_KEYS = Object.keys(MAP);
const NEW_KEYS = Object.values(MAP);
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('保持2道修订 内容包', () => {
  it('354 不变、352/2、新key pending、旧key不在包、答案C/B、正确项非唯一最长、解析逐项引用', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(352);
    expect(qs.filter((q) => q.reviewStatus === 'pending').map((q) => q.contentKey).sort())
      .toEqual([...NEW_KEYS].sort());
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const [oldKey, newKey] of Object.entries(MAP)) {
      expect(byKey.has(oldKey), oldKey).toBe(false);
      const q = byKey.get(newKey);
      expect(q, newKey).toBeTruthy();
      expect(q.reviewStatus, newKey).toBe('pending');
      expect(q.sourceNote).toContain(`版本隔离:替代旧版${oldKey}`);
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.explanation, newKey).toContain(`选${q.answer[0]}`);
      for (const letter of 'ABCD') {
        if (letter !== q.answer[0]) expect(q.explanation, `${newKey} ${letter}`).toContain(`${letter} `);
      }
      const lens = q.options.map((o: string) => o.length);
      const cl = lens['ABCD'.indexOf(q.answer[0])];
      const uniqueLongest = cl === Math.max(...lens)
        && lens.filter((x: number) => x === Math.max(...lens)).length === 1;
      expect(uniqueLongest, newKey).toBe(false);
    }
    // hallucination-2-v3：题干逐例约束 + B 明示抽检全量生效，答案轮换 C
    const h = byKey.get('variant-hotspot-hallucination-2-v3');
    expect(h.stem).toContain('逐例核对，不得以抽检代替');
    expect(h.stem).toContain('最能满足该要求');
    expect(h.options[1]).toContain('抽检通过后全量生效');
    expect(h.answer).toEqual(['C']);
    expect(h.options.map((o: string) => o.length)).toEqual([38, 40, 39, 37]);
    // 602-6-v3：四项等长 6 字，答案轮换 B
    const m = byKey.get('variant-602-6-v3');
    expect(m.options).toEqual(['视觉掩蔽效应', '听觉掩蔽效应', '空间相关冗余', '时间相关冗余']);
    expect(m.options.map((o: string) => o.length)).toEqual([6, 6, 6, 6]);
    expect(m.answer).toEqual(['B']);
  });
});

describe('保持2道修订 v29迁移与真实入口', () => {
  it('全新库：旧key不存在、新key pending 不进组卷不可提交、计数880=844+2+34、幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    for (const key of OLD_KEYS) {
      expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key=?`).get(key) as any).c).toBe(0);
    }
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(880);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c).toBe(844);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(2);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(34);
    for (const slug of ['kp-321', 'kp-602']) {
      const ids = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: slug, count: 50 }).map((q: any) => q.id));
      for (const key of NEW_KEYS) {
        const id = (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id;
        expect(ids.has(id), `${slug} ${key}`).toBe(false);
      }
    }
    for (const key of NEW_KEYS) {
      const id = (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id;
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] }), key).toBeNull();
    }
    const batch = submitQuizBatch(db, 1, {
      clientId: 'pending2-fresh',
      answers: NEW_KEYS.map((key) => ({
        questionId: (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id,
        selected: ['A'],
      })),
    });
    expect(batch.total).toBe(0);
  });

  it('升级库：旧2道 pending 转 disputed+retired、新题 pending、历史保留、旧题提交全拒、幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const kp = db.prepare(`SELECT id FROM knowledge_points WHERE slug='kp-602'`).get() as any;
    const oldIds: number[] = [];
    for (const key of OLD_KEYS) {
      const info = db.prepare(
        `INSERT INTO questions(stem,options_json,answer_json,content_key,kp_id,review_status,manually_edited)
         VALUES('旧题','["甲","乙","丙","丁"]','["A"]',?,?,'pending',0)`,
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
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key IN (${ph(OLD_KEYS)}) AND review_status='pending' AND retired=0`).get(...OLD_KEYS) as any).c,
    ).toBe(2);

    db.prepare(`DELETE FROM schema_migrations WHERE version=29`).run();
    expect(runMigrations(db)).toEqual([29]);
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
    // 升级库计数（本批旧2行保留）：882 = 844 + 2 + 36
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(882);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(2);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(36);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(2);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(2);
    expect((db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c).toBe(2);
    const idOfKey = (k: string) => (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(k) as any).id;
    for (const id of [...oldIds, ...NEW_KEYS.map(idOfKey)]) {
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] })).toBeNull();
    }
    const batch = submitQuizBatch(db, 1, {
      clientId: 'pending2-upgrade',
      answers: [...oldIds, ...NEW_KEYS.map(idOfKey)].map((questionId) => ({ questionId, selected: ['A'] })),
    });
    expect(batch.total).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(2);
    const overview = quizOverview(db, 1);
    expect(overview.reviewPriority.wrongQuestions).toBe(0);
    expect(overview.wrongGroups).toEqual([]);
  });

  it('人工编辑保护：manual 状态不覆盖但 retired 拒提交；rejected/disputed 不变', () => {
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
    const m0 = insert('variant-hotspot-hallucination-2-v2', 'approved', 1);
    const m1 = insert('variant-602-6-v2', 'pending', 1);

    db.prepare(`DELETE FROM schema_migrations WHERE version=29`).run();
    expect(runMigrations(db)).toEqual([29]);
    const get = (key: string) =>
      db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
    expect(get('variant-hotspot-hallucination-2-v2')).toEqual({ review_status: 'approved', retired: 1 });
    expect(get('variant-602-6-v2')).toEqual({ review_status: 'pending', retired: 1 });
    expect(answerQuestion(db, 1, { questionId: m0, selected: ['A'] })).toBeNull();
    expect(answerQuestion(db, 1, { questionId: m1, selected: ['A'] })).toBeNull();
    expect(runMigrations(db)).toEqual([]);
  });
});
