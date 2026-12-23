// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadContentPacks, seedContent, type PastExamPack } from '../src/content/seed.js';
import { openDatabase, runMigrations, type Db } from '../src/db/database.js';
import { getSimulation, startSimulation, submitSimulation } from '../src/domain/exam.js';
import { answerQuestion, type AnswerResult } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

const config: AppConfig = {
  mode: 'local', host: '127.0.0.1', port: 8080, dbPath: ':memory:', cookieSecure: false,
};
const ledger = readFileSync('docs/issue137-past-exam-explanation-ledger.md', 'utf8');
type Question = PastExamPack['questions'][number];
type Entry = { key: string; oldHash: string; newHash: string; fixedHash: string; explanationHash: string };
const entries: Entry[] = [...ledger.matchAll(
  /^\| (past-\d{4}-(?:spring|autumn)-\d+) \| [^|]+ \| ([0-9a-f]{64}) \| ([0-9a-f]{64}) \| ([0-9a-f]{64}) \| ([0-9a-f]{64}) \| /gm,
)].map(([, key, oldHash, newHash, fixedHash, explanationHash]) =>
  ({ key, oldHash, newHash, fixedHash, explanationHash }));
const byKey = new Map(entries.map((e) => [e.key, e]));
const expectedGroups = { '2024-spring': 27, '2024-autumn': 21, '2025-spring': 22, '2025-autumn': 19 };
const oldText = (key: string) => '用于种子升级演练的历史解释快照：' + key;
function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
function canonical(x: unknown): string {
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (x !== null && typeof x === 'object') {
    const obj = x as Record<string, unknown>;
    return '{' + Object.keys(obj).sort().map(k => JSON.stringify(k) + ':' + canonical(obj[k])).join(',') + '}';
  }
  return JSON.stringify(x);
}
function fixedPart(question: Question) {
  const { explanation: _explanation, ...other } = question;
  return other;
}
type Stored = Record<string, unknown> & {
  id: number; content_key: string; explanation: string; review_status: string;
};
function readQuestions(db: Db) {
  return db.prepare('SELECT * FROM questions ORDER BY id').all() as Stored[];
}
function getQuestion(db: Db, key: string) {
  return db.prepare('SELECT * FROM questions WHERE content_key=?').get(key) as Stored | undefined;
}
function snapshot(db: Db, table: 'attempts' | 'bookmarks' | 'review_cards' | 'idempotency_records' | 'simulations' | 'simulation_items') {
  return db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
}
function normalizedDbQuestion(row: Stored) {
  // seed 本身更新 updated_at；此批只允许 explanation 变化，其他字段与 ID 不变。
  const { updated_at: _updated, explanation: _explanation, ...fixed } = row;
  return fixed;
}

describe('#137 原创真题解析修订范围与真实练习接口', () => {
  it('89个独立稿件 exact key/hash，非解析字段保持原始摘要', () => {
    expect(entries).toHaveLength(89);
    expect(byKey.size).toBe(89);
    const groups: Record<string, number> = {};
    const data = loadContentPacks().pastExam;
    for (const e of entries) {
      const group = e.key.replace(/^past-/, '').replace(/-\d+$/, '');
      groups[group] = (groups[group] ?? 0) + 1;
      const q = data.questions.find(x => x.contentKey === e.key);
      expect(q, e.key).toBeDefined();
      expect(q!.reviewStatus, e.key).toBe('approved');
      expect(q!.sourceNote, e.key).toContain('未经官方答案核验');
      expect(e.newHash, e.key).not.toBe(e.oldHash);
      expect(sha(canonical(fixedPart(q!))), e.key).toBe(e.fixedHash);
      expect(sha(q!.explanation), e.key).toBe(e.explanationHash);
      expect(sha(canonical(q!)), e.key).toBe(e.newHash);
    }
    expect(groups).toEqual(expectedGroups);
  });

  it('全新库四场真题卷不泄露答案，89题逐题实际答题揭示新解释与原标答', async () => {
    const db = openDatabase(':memory:');
    try {
      const packs = loadContentPacks();
      const app = createApp({ db, config });
      const boot = await app.request('/api/auth/bootstrap', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'past137fresh', password: 'password-1' }),
      });
      expect(boot.status).toBe(201);
      const cookie = boot.headers.get('set-cookie')?.match(/archlab_session=[^;]+/)?.[0];
      expect(cookie).toBeTruthy();
      const all = readQuestions(db).filter(q => q.provenance === 'past_exam');
      expect(all).toHaveLength(packs.pastExam.questions.length);
      const actualStatuses = all.reduce<Record<string, number>>((acc, q) =>
        ({ ...acc, [q.review_status]: (acc[q.review_status] ?? 0) + 1 }), {});
      const seedStatuses = packs.pastExam.questions.reduce<Record<string, number>>((acc, q) =>
        ({ ...acc, [q.reviewStatus]: (acc[q.reviewStatus] ?? 0) + 1 }), {});
      expect(actualStatuses).toEqual(seedStatuses);
      for (const group of Object.keys(expectedGroups)) {
        const response = await app.request('/api/papers/virtual-' + group + '-comprehensive', {
          headers: { cookie: cookie! },
        });
        expect(response.status, group).toBe(200);
        const { paper } = await response.json() as { paper: { questions: Array<{ id: number }> } };
        const paperIds = new Set(paper.questions.map(q => q.id));
        for (const q of paper.questions) {
          expect(q).not.toHaveProperty('explanation');
          expect(q).not.toHaveProperty('answer');
        }
        const targets = entries.filter(e => e.key.startsWith('past-' + group + '-'));
        for (const e of targets) {
          const q = packs.pastExam.questions.find(q => q.contentKey === e.key)!;
          const stored = getQuestion(db, e.key)!;
          expect(paperIds.has(stored.id), e.key).toBe(true);
          expect(sha(stored.explanation), e.key).toBe(e.explanationHash);
          const result = await app.request('/api/quiz/answer', {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: cookie! },
            body: JSON.stringify({ questionId: stored.id, selected: q.answer }),
          });
          expect(result.status, e.key).toBe(200);
          const graded = await result.json() as AnswerResult;
          expect(graded.correct, e.key).toBe(true);
          expect(graded.answer, e.key).toEqual(q.answer);
          expect(sha(graded.explanation), e.key).toBe(e.explanationHash);
          expect(graded.sourceNote, e.key).toBe(q.sourceNote);
        }
      }
      expect(snapshot(db, 'attempts')).toHaveLength(entries.length);
    } finally {
      db.close();
    }
  });

  it('当前schema的合成旧种子升级/重复seed：新作答读新文，历史、人工编辑、用户状态及tombstone保持', () => {
    const db = openDatabase(':memory:');
    try {
      const packs = loadContentPacks();
      // 还原旧种子结构：本批只允许 explanation 差异。旧解释使用合成标记，不复制旧题解；真实旧/新blob逐行对比见台账。
      seedContent(db, {
        ...packs,
        pastExam: { ...packs.pastExam, questions: packs.pastExam.questions.map(q =>
          byKey.has(q.contentKey) ? { ...q, explanation: oldText(q.contentKey) } : q) },
      });
      const learner = createUser(db, { username: 'past137old', password: 'password-1', role: 'member' });
      const historical = 'past-2024-spring-1';
      const manual = 'past-2024-spring-2';
      const statusChanged = 'past-2024-spring-6';
      const retired = 'past-2024-spring-8';
      const deleted = 'past-2024-spring-10';
      const selectedQ = packs.pastExam.questions.find(q => q.contentKey === historical)!;
      const historicRow = getQuestion(db, historical)!;
      expect(historicRow.explanation).toBe(oldText(historical));
      const wrong = ['ABCD'.split('').find(a => a !== selectedQ.answer[0])!];
      const oldAnswer = answerQuestion(db, learner.id, {
        questionId: historicRow.id, selected: wrong, clientId: 'old-137-idempotent',
      });
      expect(oldAnswer).toMatchObject({ correct: false, queuedForReview: true, explanation: oldText(historical) });
      db.prepare('INSERT INTO bookmarks (user_id,question_id) VALUES (?,?)').run(learner.id, historicRow.id);

      // 临时收窄独立测试组卷池，真实 start/submitSimulation 产生确定的历史快照；
      // 恢复所有临时状态后才演练 seed，不改真实数据库。
      db.exec('CREATE TEMP TABLE saved_status_137 AS SELECT id,review_status FROM questions');
      db.prepare("UPDATE questions SET review_status='pending' WHERE review_status='approved' AND id<>?").run(historicRow.id);
      const sim = startSimulation(db, learner.id, 'comprehensive', { durationMinutes: 120 });
      expect(sim.items).toHaveLength(1);
      expect(sim.items[0].questionId).toBe(historicRow.id);
      const submitted = submitSimulation(db, learner.id, sim.id, [{ itemId: sim.items[0].id, selected: selectedQ.answer }]);
      expect(submitted).toMatchObject({ ok: true, view: { score: 1, items: [{ explanation: oldText(historical) }] } });
      db.exec('UPDATE questions SET review_status=(SELECT s.review_status FROM saved_status_137 s WHERE s.id=questions.id); DROP TABLE saved_status_137');

      // 用户既有人工修订与审核/退役决定应保留；tombstone 代表用户删除，不能被 seed 复活。
      db.prepare("UPDATE questions SET manually_edited=1,explanation='用户人工修订解析',source_note='用户资料备注' WHERE content_key=?").run(manual);
      db.prepare("UPDATE questions SET review_status='disputed',source_note='用户标记待复核' WHERE content_key=?").run(statusChanged);
      db.prepare('UPDATE questions SET retired=1 WHERE content_key=?').run(retired);
      const deletedRow = getQuestion(db, deleted)!;
      db.prepare('INSERT INTO content_tombstones(content_key) VALUES(?)').run(deleted);
      db.prepare('DELETE FROM questions WHERE id=?').run(deletedRow.id);
      expect(getQuestion(db, deleted)).toBeUndefined();

      const before = readQuestions(db);
      const tables = ['attempts', 'bookmarks', 'review_cards', 'idempotency_records', 'simulations', 'simulation_items'] as const;
      const histories = new Map(tables.map(t => [t, snapshot(db, t)]));
      expect(histories.get('attempts')).toHaveLength(2);
      expect(histories.get('bookmarks')).toHaveLength(1);
      expect(histories.get('review_cards')).toHaveLength(1);
      expect(histories.get('simulation_items')).toHaveLength(1);
      const baselineMigrations = db.prepare('SELECT version,name FROM schema_migrations ORDER BY version').all();

      // 实际 app 启动自动导入，再重复 seed。此批不应出现数据库迁移或任何历史删除。
      createApp({ db, config });
      seedContent(db);
      expect(runMigrations(db)).toEqual([]);
      expect(db.prepare('SELECT version,name FROM schema_migrations ORDER BY version').all()).toEqual(baselineMigrations);
      const after = readQuestions(db);
      expect(after.map(normalizedDbQuestion)).toEqual(before.map(normalizedDbQuestion));
      for (let i = 0; i < after.length; i++) {
        const row = after[i];
        const e = byKey.get(row.content_key);
        if (e && row.content_key !== manual) expect(sha(row.explanation), row.content_key).toBe(e.explanationHash);
        else expect(row.explanation, row.content_key).toBe(before[i].explanation);
      }
      expect(getQuestion(db, deleted)).toBeUndefined();
      expect(getQuestion(db, manual)).toMatchObject({ manually_edited: 1, explanation: '用户人工修订解析', source_note: '用户资料备注' });
      expect(getQuestion(db, statusChanged)).toMatchObject({ review_status: 'disputed', source_note: '用户标记待复核' });
      expect(getQuestion(db, retired)).toMatchObject({ retired: 1 });
      for (const table of tables) expect(snapshot(db, table), table).toEqual(histories.get(table));
      expect(db.pragma('foreign_key_check')).toEqual([]);
      expect(getSimulation(db, learner.id, sim.id)).toMatchObject({ score: 1, items: [{ explanation: oldText(historical) }] });
      // 幂等重放保留既有响应快照；新作答读取新解释。错误/退役用户状态仍挡提交。
      const replay = answerQuestion(db, learner.id, {
        questionId: historicRow.id, selected: wrong, clientId: 'old-137-idempotent',
      });
      expect(replay).toEqual(oldAnswer);
      expect(snapshot(db, 'attempts')).toEqual(histories.get('attempts'));
      expect(answerQuestion(db, learner.id, { questionId: getQuestion(db, statusChanged)!.id, selected: ['A'] })).toBeNull();
      expect(answerQuestion(db, learner.id, { questionId: getQuestion(db, retired)!.id, selected: ['A'] })).toBeNull();
      const freshAnswer = answerQuestion(db, learner.id, {
        questionId: historicRow.id, selected: selectedQ.answer, clientId: 'new-137-idempotent',
      });
      expect(freshAnswer).toMatchObject({ correct: true, answer: selectedQ.answer });
      expect(sha(freshAnswer!.explanation)).toBe(byKey.get(historical)!.explanationHash);
      expect(snapshot(db, 'attempts')).toHaveLength(3);
    } finally {
      db.close();
    }
  });
});
