// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../src/db/database.js';
import { backupDatabase, restoreDatabase, validateBackupFile } from '../src/domain/ops.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

// Release smoke uses a fresh directory and Hono's actual authenticated API routes.
// SQL is only the independent oracle for fixture answers, persisted state, and
// snapshot integrity. Never read ARCHLAB_DB_PATH or write a user's database.
const trackedTables = [
  'schema_migrations', 'questions', 'knowledge_points', 'lessons', 'case_materials',
  'attempts', 'bookmarks', 'review_cards', 'kp_mastery', 'lesson_progress',
  'simulations', 'simulation_items', 'case_drills', 'project_cards', 'essays',
  'essay_reviews', 'idempotency_records',
] as const;
type Snapshot = Record<string, { count: number; sha256: string }>;

// On createApp(), seedContent deliberately rewrites updated_at on these four
// tables (recomputes kp_mastery from attempts). Exact backup/restore checks still
// include timestamps; after startup, compare all other data, including last_verified_at.
const reseededTables = new Set<string>(['questions', 'lessons', 'case_materials', 'kp_mastery']);
function snapshot(db: Db, afterSeed = false): Snapshot {
  expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(db.pragma('foreign_key_check')).toEqual([]);
  const out: Snapshot = {};
  for (const table of trackedTables) {
    // Fixed table names, full row values and stable ordering. Only digests/counts
    // appear in a failing assertion, not the contents of learning records.
    const rows = db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[];
    const canonical = rows.map(row => {
      const copy = { ...row };
      if (afterSeed && reseededTables.has(table)) delete copy.updated_at;
      return JSON.stringify(copy);
    }).sort();
    out[table] = {
      count: rows.length,
      sha256: createHash('sha256').update(JSON.stringify(canonical)).digest('hex'),
    };
  }
  const users = db.prepare('SELECT id, username, role, status FROM users ORDER BY id').all();
  out.users = { count: users.length, sha256: createHash('sha256').update(JSON.stringify(users)).digest('hex') };
  return out;
}

function snapshotFile(path: string): Snapshot {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try { return snapshot(db); } finally { db.close(); }
}

function apiClient(app: ReturnType<typeof createApp>) {
  async function request<T>(method: string, path: string, body?: unknown, cookie?: string, status = 200) {
    const response = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    expect(response.status, `${method} ${path}`).toBe(status);
    return { data: (await response.json()) as T, response };
  }
  function sessionCookie(response: Response) {
    const cookie = (response.headers.get('set-cookie') ?? '').match(/archlab_session=[^;]+/)?.[0];
    // Do not print a cookie/token in test output.
    expect(Boolean(cookie)).toBe(true);
    return cookie!;
  }
  return { request, sessionCookie };
}

type Identity = { user: { id: number; username: string; role: string } };
type Choice = { id: number; options: string[] };
type SimItem = { id: number; questionId: number | null; selected: string[]; answerText: string; selfScore: number | null; maxScore: number };
type Sim = { id: number; subject: string; durationMinutes: number | null; status: string; score: number | null; items: SimItem[] };
type Case = { id: number; maxScore: number; questions: { prompt: string }[]; myDrills: number };
type Essay = { id: number; projectCardId: number; title: string; body: string; reviews: { score: number; kind: string }[] };

describe('#108 PC 发布回归：学习闭环与整库在线备份/离线恢复', () => {
  it('真实 API 产生三科学习记录，快照、恢复和二次登录保持数据及用户隔离', async () => {
    const root = mkdtempSync(join(tmpdir(), 'archlab-release-test-'));
    const dbPath = join(root, 'active.db');
    const backupPath = join(root, 'online-snapshot.db');
    const config: AppConfig = { mode: 'local', host: '127.0.0.1', port: 8080, dbPath, cookieSecure: false };
    let db: Db | undefined;
    try {
      db = openDatabase(dbPath);
      let api = apiClient(createApp({ db, config }));
      expect((await api.request<{ needsBootstrap: boolean }>('GET', '/api/auth/status')).data.needsBootstrap).toBe(true);

      const adminCredentials = { username: 'release-admin', password: 'fixture-admin-pass' };
      const memberCredentials = { username: 'release-member', password: 'fixture-member-pass' };
      const admin = await api.request<Identity>('POST', '/api/auth/bootstrap', adminCredentials, undefined, 201);
      let adminCookie = api.sessionCookie(admin.response);
      const adminId = admin.data.user.id;
      const invite = await api.request<{ code: string }>('POST', '/api/admin/invites', { role: 'member' }, adminCookie, 201);
      const member = await api.request<Identity>('POST', '/api/auth/register', { ...memberCredentials, inviteCode: invite.data.code }, undefined, 201);
      let memberCookie = api.sessionCookie(member.response);
      const memberId = member.data.user.id;
      expect(memberId).not.toBe(adminId);

      const dashboard = async (cookie: string) => (await api.request<{ attemptsTotal: number; approvedQuestions: number; totalLessons: number }>('GET', '/api/dashboard', undefined, cookie)).data;
      const baseline = await dashboard(adminCookie);
      expect(baseline.attemptsTotal).toBe(0);
      expect(baseline.approvedQuestions).toBeGreaterThan(0);
      expect(baseline.totalLessons).toBeGreaterThan(0);
      expect((await dashboard(memberCookie)).attemptsTotal).toBe(0);

      const questions = (await api.request<{ questions: Choice[] }>('GET', '/api/quiz/session?mode=mixed&count=10', undefined, adminCookie)).data.questions;
      expect(questions.length).toBe(10);
      expect(questions.every(q => !('answer' in q))).toBe(true);
      const answerFor = (questionId: number) =>
        JSON.parse((db!.prepare('SELECT answer_json FROM questions WHERE id=?').get(questionId) as { answer_json: string }).answer_json) as string[];
      const first = questions[0];
      const second = questions.find(q => q.id !== first.id && q.options.length >= 2 && answerFor(q.id).length >= 1);
      expect(Boolean(second)).toBe(true);
      const correctFirst = answerFor(first.id);
      const secondAnswer = answerFor(second!.id);
      const wrongSecond = second!.options.map((_, i) => String.fromCharCode(65 + i)).find(letter => !secondAnswer.includes(letter)) ?? secondAnswer[0];
      expect([wrongSecond]).not.toEqual(secondAnswer);
      const correct = await api.request<{ correct: boolean }>('POST', '/api/quiz/answer', { questionId: first.id, selected: correctFirst, clientId: 'release-correct-001' }, adminCookie);
      expect(correct.data.correct).toBe(true);
      const wrong = await api.request<{ correct: boolean; queuedForReview: boolean }>('POST', '/api/quiz/answer', { questionId: second!.id, selected: [wrongSecond], clientId: 'release-wrong-002' }, adminCookie);
      expect(wrong.data).toMatchObject({ correct: false, queuedForReview: true });
      expect((await dashboard(adminCookie)).attemptsTotal).toBe(baseline.attemptsTotal + 2);
      expect((await dashboard(memberCookie)).attemptsTotal).toBe(0);
      await api.request('PUT', `/api/questions/${second!.id}/bookmark`, { bookmarked: true }, adminCookie);
      const wrongCard = db.prepare('SELECT id FROM review_cards WHERE user_id=? AND question_id=?').get(adminId, second!.id);
      expect(wrongCard).toBeTruthy();
      expect((db.prepare('SELECT COUNT(*) n FROM kp_mastery WHERE user_id=?').get(adminId) as { n: number }).n).toBeGreaterThan(0);

      const map = (await api.request<{ points: { slug: string }[] }>('GET', '/api/knowledge/map', undefined, adminCookie)).data;
      const slug = map.points[0].slug;
      await api.request('GET', `/api/lessons/${slug}`, undefined, adminCookie);
      await api.request('POST', `/api/lessons/${slug}/studied`, {}, adminCookie);
      const card = (await api.request<{ card: { id: number } }>('POST', '/api/cards', { front: 'release fixture front', back: 'release fixture back', kpSlug: slug }, adminCookie, 201)).data.card;
      const due = (await api.request<{ cards: { id: number }[] }>('GET', '/api/cards/due', undefined, adminCookie)).data.cards;
      expect(due.some(c => c.id === card.id)).toBe(true);
      await api.request('POST', `/api/cards/${card.id}/review`, { grade: 4, clientId: 'release-review-001' }, adminCookie);

      // Three mock subjects: closed objective and essay exams and one saved case draft.
      const start = async (subject: string, durationMinutes: number) =>
        (await api.request<{ simulation: Sim }>('POST', '/api/simulations', { subject, durationMinutes }, adminCookie, 201)).data.simulation;
      const sim = await start('comprehensive', 240);
      expect(sim.durationMinutes).toBe(240);
      const simAnswer = JSON.parse((db.prepare('SELECT answer_json FROM simulation_items WHERE id=?').get(sim.items[0].id) as { answer_json: string }).answer_json) as string[];
      await api.request('PUT', `/api/simulations/${sim.id}/answers`, { answers: [{ itemId: sim.items[0].id, selected: simAnswer }] }, adminCookie);
      const submitted = (await api.request<{ simulation: Sim }>('POST', `/api/simulations/${sim.id}/submit`, {}, adminCookie)).data.simulation;
      expect(submitted).toMatchObject({ status: 'submitted', score: 1, durationMinutes: 240 });

      const writing = await start('essay', 120);
      const essaySim = (await api.request<{ simulation: Sim }>('POST', `/api/simulations/${writing.id}/submit`, { answers: [{ itemId: writing.items[0].id, answerText: 'release fixture timed essay', selfScore: 48 }] }, adminCookie)).data.simulation;
      expect(essaySim).toMatchObject({ status: 'submitted', score: 48, durationMinutes: 120 });
      const active = await start('case', 91);
      const draftText = 'release fixture saved case draft';
      const draftScore = Math.min(10, active.items[0].maxScore);
      const saved = await api.request<{ simulation: Sim }>('PUT', `/api/simulations/${active.id}/answers`, {
        answers: [{ itemId: active.items[0].id, answerText: draftText, selfScore: draftScore }],
      }, adminCookie);
      expect(saved.data.simulation.items[0]).toMatchObject({ answerText: draftText, selfScore: draftScore });
      expect(saved.data.simulation.durationMinutes).toBe(91);

      const cases = (await api.request<{ cases: Case[] }>('GET', '/api/cases', undefined, adminCookie)).data.cases;
      expect(cases.length).toBeGreaterThan(0);
      const caseMaterial = cases[0];
      const drillScore = Math.min(18, caseMaterial.maxScore);
      await api.request('POST', `/api/cases/${caseMaterial.id}/drills`, {
        answers: caseMaterial.questions.map((_, i) => `release fixture case answer ${i + 1}`),
        selfScore: drillScore, errorTags: [],
      }, adminCookie, 201);
      const caseSum = (await api.request<{ totalDrills: number }>('GET', '/api/cases/summary', undefined, adminCookie)).data;
      expect(caseSum.totalDrills).toBe(1);

      const project = (await api.request<{ card: { id: number } }>('POST', '/api/project-cards', { title: 'release fixture project', scale: 'synthetic 100 rps' }, adminCookie, 201)).data.card;
      const topic = (await api.request<{ topics: string[] }>('GET', '/api/essays/meta', undefined, adminCookie)).data.topics[0];
      const essayBody = 'release fixture saved essay';
      const essay = (await api.request<{ essay: Essay }>('POST', '/api/essays', { title: 'release fixture essay', topic, abstract: 'synthetic abstract', body: essayBody, projectCardId: project.id, status: 'draft' }, adminCookie, 201)).data.essay;
      await api.request('POST', `/api/essays/${essay.id}/self-review`, { score: 52, comment: 'synthetic self review' }, adminCookie, 201);

      // A separate member's record on the same question must never be attributed to admin.
      await api.request('POST', '/api/quiz/answer', { questionId: first.id, selected: correctFirst, clientId: 'release-member-001' }, memberCookie);
      expect((await dashboard(memberCookie)).attemptsTotal).toBe(1);
      expect((await api.request<{ simulations: Sim[] }>('GET', '/api/simulations', undefined, memberCookie)).data.simulations).toEqual([]);
      await api.request('GET', `/api/simulations/${active.id}`, undefined, memberCookie, 404);
      expect((await api.request<{ essays: Essay[] }>('GET', '/api/essays', undefined, memberCookie)).data.essays).toEqual([]);
      expect((await api.request<{ totalDrills: number }>('GET', '/api/cases/summary', undefined, memberCookie)).data.totalDrills).toBe(0);

      const before = snapshot(db);
      const beforeStartup = snapshot(db, true);
      for (const name of ['attempts', 'bookmarks', 'review_cards', 'kp_mastery', 'lesson_progress', 'simulations', 'simulation_items', 'case_drills', 'project_cards', 'essays', 'essay_reviews'] as const) {
        expect(before[name].count, name).toBeGreaterThan(0);
      }
      expect((db.prepare('SELECT COUNT(*) n FROM simulations WHERE user_id=?').get(adminId) as { n: number }).n).toBe(3);

      // The original app/connection is still open throughout the online backup.
      const backedUp = await backupDatabase(dbPath, backupPath);
      expect(backedUp.bytes).toBeGreaterThan(0);
      expect(validateBackupFile(backupPath).ok).toBe(true);
      expect(snapshotFile(backupPath)).toEqual(before);

      // Deliberate post-backup changes through real API, then stop the service.
      await api.request('PUT', `/api/simulations/${active.id}/answers`, {
        answers: [{ itemId: active.items[0].id, answerText: 'later fixture change', selfScore: draftScore }],
      }, adminCookie);
      await api.request('POST', '/api/quiz/answer', { questionId: second!.id, selected: answerFor(second!.id), clientId: 'release-member-002' }, memberCookie);
      const after = snapshot(db);
      expect(after.simulation_items.sha256).not.toBe(before.simulation_items.sha256);
      expect(after.attempts.count).toBe(before.attempts.count + 1);
      db.close(); db = undefined;

      // Non-database and SQLite files missing the core validation tables must
      // leave the live copy intact. #109 separately tracks partial schemas that
      // historically passed the three-table check despite missing learning tables.
      const bad = join(root, 'bad.db');
      writeFileSync(bad, 'not a database');
      const incomplete = join(root, 'incomplete.db');
      const incompleteDb = new Database(incomplete);
      try { incompleteDb.exec('CREATE TABLE unrelated (id INTEGER PRIMARY KEY)'); }
      finally { incompleteDb.close(); }
      for (const invalid of [bad, incomplete]) {
        expect(validateBackupFile(invalid).ok).toBe(false);
        expect(() => restoreDatabase(invalid, dbPath)).toThrow(/拒绝恢复/);
        expect(snapshotFile(dbPath)).toEqual(after);
      }

      const restored = restoreDatabase(backupPath, dbPath);
      expect(Boolean(restored.previousBackup)).toBe(true);
      expect(snapshotFile(restored.previousBackup!)).toEqual(after);
      expect(snapshotFile(dbPath)).toEqual(before);
      expect(snapshotFile(backupPath)).toEqual(before);

      // Reopen after restore, run seed/migrations as the real app does, and
      // authenticate anew rather than reusing a pre-restore browser cookie.
      db = openDatabase(dbPath);
      api = apiClient(createApp({ db, config }));
      expect(snapshot(db, true)).toEqual(beforeStartup);
      const adminLogin = await api.request<Identity>('POST', '/api/auth/login', adminCredentials);
      const memberLogin = await api.request<Identity>('POST', '/api/auth/login', memberCredentials);
      adminCookie = api.sessionCookie(adminLogin.response);
      memberCookie = api.sessionCookie(memberLogin.response);
      expect(adminLogin.data.user).toMatchObject({ id: adminId, role: 'admin' });
      expect(memberLogin.data.user).toMatchObject({ id: memberId, role: 'member' });
      expect((await dashboard(adminCookie)).attemptsTotal).toBe(baseline.attemptsTotal + 3);
      expect((await dashboard(memberCookie)).attemptsTotal).toBe(1);

      const recovered = (await api.request<{ simulation: Sim }>('GET', '/api/simulations/active', undefined, adminCookie)).data.simulation;
      expect(recovered).toMatchObject({ id: active.id, subject: 'case', status: 'in_progress', durationMinutes: 91 });
      expect(recovered.items[0]).toMatchObject({ id: active.items[0].id, answerText: draftText, selfScore: draftScore });
      const history = (await api.request<{ simulations: Sim[] }>('GET', '/api/simulations', undefined, adminCookie)).data.simulations;
      expect(history).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: sim.id, status: 'submitted', score: 1, durationMinutes: 240 }),
        expect.objectContaining({ id: writing.id, status: 'submitted', score: 48, durationMinutes: 120 }),
      ]));
      expect((await api.request<{ cases: Case[] }>('GET', '/api/cases', undefined, adminCookie)).data.cases.find(c => c.id === caseMaterial.id)?.myDrills).toBe(1);
      const essays = (await api.request<{ essays: Essay[] }>('GET', '/api/essays', undefined, adminCookie)).data.essays;
      expect(essays.find(e => e.id === essay.id)).toMatchObject({ projectCardId: project.id, body: essayBody, reviews: [expect.objectContaining({ kind: 'self', score: 52 })] });
      expect((await api.request<{ simulations: Sim[] }>('GET', '/api/simulations', undefined, memberCookie)).data.simulations).toEqual([]);
      await api.request('GET', `/api/simulations/${active.id}`, undefined, memberCookie, 404);
      expect((await api.request<{ essays: Essay[] }>('GET', '/api/essays', undefined, memberCookie)).data.essays).toEqual([]);
      expect((await api.request<{ totalDrills: number }>('GET', '/api/cases/summary', undefined, memberCookie)).data.totalDrills).toBe(0);
      expect(snapshot(db, true)).toEqual(beforeStartup);
      db.close(); db = undefined;
      // Repeat recovery from the immutable backup: same logical snapshot.
      restoreDatabase(backupPath, dbPath);
      expect(snapshotFile(dbPath)).toEqual(before);
    } finally {
      db?.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
