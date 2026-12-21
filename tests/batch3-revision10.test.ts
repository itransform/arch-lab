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

// 批3需修订10道：按审核方案改写换 key、新题 pending 不放行、旧题 v26 retired 保留历史；
// 逐题依据见 docs/batch3-revision10.md，定版与放行归 Codex。
const MAP: Record<string, string> = {
  'variant-hotspot-hallucination-1': 'variant-hotspot-hallucination-1-v2',
  'variant-hotspot-hallucination-2': 'variant-hotspot-hallucination-2-v3',
  'variant-hotspot-rag-1': 'variant-hotspot-rag-1-v2',
  'variant-hotspot-rag-2': 'variant-hotspot-rag-2-v2',
  'variant-hotspot-rag-3': 'variant-hotspot-rag-3-v2',
  'variant-hotspot-datalake-2': 'variant-hotspot-datalake-2-v2',
  'variant-hotspot-datalake-3': 'variant-hotspot-datalake-3-v2',
  'variant-hotspot-aiops-1': 'variant-hotspot-aiops-1-v2',
  'variant-hotspot-aiops-2': 'variant-hotspot-aiops-2-v2',
  'variant-hotspot-aiops-3': 'variant-hotspot-aiops-3-v2',
};
const OLD_KEYS = Object.keys(MAP);
const NEW_KEYS = Object.values(MAP);
const ph = (keys: string[]) => keys.map(() => '?').join(',');
// 复验放行（#94 Codex 定版，v28）：新 key 中放行者 approved，保持者 pending
const KEEP_PENDING = ['variant-hotspot-hallucination-2-v3'];
const RELEASED_KEYS = NEW_KEYS.filter((k) => k !== 'variant-hotspot-hallucination-2-v3');

describe('批3需修订10道改写 内容包', () => {
  it('354 不变、352/2、新key 复验状态、旧key不在包、答案A2/B2/C3/D3、唯一最长0/10、解析逐项引用', () => {
    const qs = loadContentPacks().questions.questions as any[];
    expect(qs).toHaveLength(354);
    expect(qs.filter((q) => q.reviewStatus === 'approved')).toHaveLength(352);
    expect(qs.filter((q) => q.reviewStatus === 'pending')).toHaveLength(2);
    const byKey = new Map(qs.map((q) => [q.contentKey, q]));
    for (const [oldKey, newKey] of Object.entries(MAP)) {
      expect(byKey.has(oldKey), oldKey).toBe(false);
      const q = byKey.get(newKey);
      expect(q, newKey).toBeTruthy();
      expect(q.reviewStatus, newKey).toBe(newKey === 'variant-hotspot-hallucination-2-v3' ? 'pending' : 'approved');
      expect(q.sourceNote).toContain(`版本隔离:替代旧版${oldKey}`);
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      for (const letter of 'ABCD') {
        expect(q.explanation, `${newKey} ${letter}`).toContain(`${letter} `);
      }
      expect(q.explanation).toContain(`选${q.answer[0]}`);
    }
    const dist = NEW_KEYS.map((k) => byKey.get(k).answer[0]).sort().join('');
    expect(dist).toBe('AABBCCCDDD');
    const ul = NEW_KEYS.filter((key) => {
      const q = byKey.get(key);
      const lens = q.options.map((o: string) => o.length);
      const cl = lens['ABCD'.indexOf(q.answer[0])];
      return cl === Math.max(...lens) && lens.filter((x: number) => x === Math.max(...lens)).length === 1;
    });
    expect(ul).toEqual([]);
    // 改写消除结构泄答：干扰项无绝对化收尾（「删除」仅 rag-3 正确项治理动作）
    for (const key of NEW_KEYS) {
      const q = byKey.get(key);
      q.options.forEach((opt: string, i: number) => {
        if ('ABCD'[i] === q.answer[0]) return;
        for (const w of ['保证', '无需', '即可', '无限', '取消', '自然一致']) {
          expect(opt, `${key} ${w}`).not.toContain(w);
        }
      });
    }
  });
});

describe('批3需修订10道 v26迁移与真实入口', () => {
  it('全新库：旧key不存在、新key 复验状态进组卷/提交、计数880=844+2+34、幂等', () => {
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
    for (const slug of ['kp-321', 'kp-322', 'kp-323', 'kp-324']) {
      const ids = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: slug, count: 50 }).map((q: any) => q.id));
      for (const key of NEW_KEYS) {
        const row = db.prepare(`SELECT id,kp_id FROM questions WHERE content_key=?`).get(key) as any;
        const kpId = (db.prepare(`SELECT id FROM knowledge_points WHERE slug=?`).get(slug) as any).id;
        // 放行题进本考点组卷；保持 pending 与他考点题不进
        expect(ids.has(row.id), `${slug} ${key}`).toBe(RELEASED_KEYS.includes(key) && row.kp_id === kpId);
      }
    }
    for (const key of RELEASED_KEYS) {
      const id = (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id;
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] }), key).not.toBeNull();
    }
    for (const key of KEEP_PENDING) {
      const id = (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any).id;
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] }), key).toBeNull();
    }
  });

  it('升级库：旧10道 pending 转 disputed+retired、新题复验状态、历史保留、旧题提交全拒、幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const kp = db.prepare(`SELECT id FROM knowledge_points WHERE slug='kp-322'`).get() as any;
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
    ).toBe(10);

    db.prepare(`DELETE FROM schema_migrations WHERE version=26`).run();
    expect(runMigrations(db)).toEqual([26]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);

    for (const key of OLD_KEYS) {
      const row = db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
      expect(row, key).toEqual({ review_status: 'disputed', retired: 1 });
    }
    for (const key of NEW_KEYS) {
      const rows = db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).all(key) as any[];
      expect(rows, key).toEqual([
        { review_status: KEEP_PENDING.includes(key) ? 'pending' : 'approved', retired: 0 },
      ]);
    }
    // 升级库计数（本批旧10行保留）：890 = 844 + 2 + 44
    expect((db.prepare(`SELECT COUNT(*) c FROM questions`).get() as any).c).toBe(890);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='pending'`).get() as any).c).toBe(2);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='disputed'`).get() as any).c).toBe(44);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(10);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks WHERE user_id=1`).get() as any).c).toBe(10);
    expect((db.prepare(`SELECT COUNT(*) c FROM review_cards WHERE user_id=1 AND next_review_at LIKE '2030%'`).get() as any).c).toBe(10);
    const sessionIds = new Set(quizSession(db, 1, { mode: 'kp', kpSlug: 'kp-322', count: 50 }).map((q: any) => q.id));
    const idOfKey = (k: string) => (db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(k) as any).id;
    const newIds = NEW_KEYS.map(idOfKey);
    // 旧 retired 与保持 pending 不进组卷、不可答
    for (const id of [...oldIds, ...KEEP_PENDING.map(idOfKey)]) {
      expect(sessionIds.has(id)).toBe(false);
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] })).toBeNull();
    }
    // 放行题整组交卷（选正确答案）：只计放行题，旧题与保持题被拒
    const correctOf = (id: number) =>
      JSON.parse((db.prepare(`SELECT answer_json FROM questions WHERE id=?`).get(id) as any).answer_json);
    const batch = submitQuizBatch(db, 1, {
      clientId: 'batch3-revision',
      answers: [...oldIds, ...newIds].map((questionId) => ({ questionId, selected: correctOf(questionId) })),
    });
    expect(batch.total).toBe(9);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(19);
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
    const m0 = insert('variant-hotspot-hallucination-1', 'approved', 1);
    const m1 = insert('variant-hotspot-hallucination-2', 'pending', 1);
    insert('variant-hotspot-rag-1', 'rejected', 0);
    insert('variant-hotspot-rag-2', 'disputed', 0);
    insert('variant-hotspot-rag-3', 'approved', 0);

    db.prepare(`DELETE FROM schema_migrations WHERE version=26`).run();
    expect(runMigrations(db)).toEqual([26]);
    const get = (key: string) =>
      db.prepare(`SELECT review_status,retired FROM questions WHERE content_key=?`).get(key) as any;
    expect(get('variant-hotspot-hallucination-1')).toEqual({ review_status: 'approved', retired: 1 });
    expect(get('variant-hotspot-hallucination-2')).toEqual({ review_status: 'pending', retired: 1 });
    expect(get('variant-hotspot-rag-1')).toEqual({ review_status: 'rejected', retired: 1 });
    expect(get('variant-hotspot-rag-2')).toEqual({ review_status: 'disputed', retired: 1 });
    expect(get('variant-hotspot-rag-3')).toEqual({ review_status: 'disputed', retired: 1 });
    expect(answerQuestion(db, 1, { questionId: m0, selected: ['A'] })).toBeNull();
    expect(answerQuestion(db, 1, { questionId: m1, selected: ['A'] })).toBeNull();
    expect(runMigrations(db)).toEqual([]);
  });
});
