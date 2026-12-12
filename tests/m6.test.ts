// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { openDatabase } from '../src/db/database.js';
import { seedContent } from '../src/content/seed.js';
import { migrateLegacy } from '../src/domain/legacy-migrate.js';
import { backupDatabase, restoreDatabase, validateBackupFile } from '../src/domain/ops.js';
import { createApiToken, listApiTokens, revokeApiToken, userForApiToken } from '../src/domain/tokens.js';
import { createUser } from '../src/domain/users.js';
import { createMcpServer } from '../src/mcp/server.js';
import { runCli } from '../src/cli.js';

const tmp = mkdtempSync(join(tmpdir(), 'archlab-m6-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'admin', password: 'admin-pass-1', role: 'admin' });
  const member = createUser(db, { username: 'member', password: 'member-pass-1', role: 'member' });
  return { db, admin, member };
}

describe('API 令牌', () => {
  it('创建/校验/吊销，明文不落库，用户隔离', () => {
    const { db, admin, member } = setup();
    const { token, info } = createApiToken(db, member.id, 'mcp');
    expect(token.startsWith('al_')).toBe(true);
    const stored = db.prepare('SELECT token_hash FROM api_tokens WHERE id = ?').get(info.id) as {
      token_hash: string;
    };
    expect(stored.token_hash).not.toContain(token);
    expect(userForApiToken(db, token)?.id).toBe(member.id);
    expect(userForApiToken(db, 'al_wrong')).toBeNull();
    expect(userForApiToken(db, undefined)).toBeNull();
    expect(listApiTokens(db, admin.id)).toHaveLength(0);
    // 不能吊销别人的令牌
    expect(revokeApiToken(db, admin.id, info.id)).toBe(false);
    expect(revokeApiToken(db, member.id, info.id)).toBe(true);
    expect(userForApiToken(db, token)).toBeNull();
  });
});

describe('MCP 服务', () => {
  it('工具按令牌用户隔离：组卷无答案、作答判分、掌握度与诊断', async () => {
    const { db, member } = setup();
    const { token } = createApiToken(db, member.id, 'mcp');
    const user = userForApiToken(db, token)!;
    const server = createMcpServer(db, user);
    const client = new Client({ name: 'test-client', version: '0.0.1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name);
      expect(names).toEqual(
        expect.arrayContaining([
          'list_knowledge_points',
          'get_lesson',
          'quiz_session',
          'answer_question',
          'due_review_cards',
          'mastery_overview',
          'score_prediction',
          'diagnosis_data',
        ]),
      );
      const textOf = (result: unknown) =>
        (result as { content: { text: string }[] }).content[0].text;

      const points = JSON.parse(textOf(await client.callTool({
        name: 'list_knowledge_points',
        arguments: {},
      }))) as unknown[];
      expect(points.length).toBeGreaterThan(40);

      const quiz = JSON.parse(textOf(await client.callTool({
        name: 'quiz_session',
        arguments: { mode: 'mixed', count: 3 },
      }))) as { id: number; answer?: unknown }[];
      expect(quiz.length).toBe(3);
      expect(quiz[0].answer).toBeUndefined();

      const answered = JSON.parse(textOf(await client.callTool({
        name: 'answer_question',
        arguments: { questionId: quiz[0].id, selected: ['A'] },
      }))) as { correct: boolean; answer: string[] };
      expect(typeof answered.correct).toBe('boolean');
      expect(answered.answer.length).toBeGreaterThan(0);
      const attempts = db
        .prepare('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ?')
        .get(member.id) as { n: number };
      expect(attempts.n).toBe(1);

      const diagnosis = JSON.parse(textOf(await client.callTool({
        name: 'diagnosis_data',
        arguments: {},
      }))) as { prediction: unknown };
      expect(diagnosis.prediction).toBeTruthy();
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('备份与恢复', () => {
  it('整库备份可校验，恢复替换并留存当前库，坏文件拒绝', async () => {
    const dbPath = join(tmp, 'main.db');
    const db = openDatabase(dbPath);
    seedContent(db);
    createUser(db, { username: 'admin', password: 'admin-pass-1', role: 'admin' });
    db.close();

    const backupPath = join(tmp, 'backup.db');
    const backup = await backupDatabase(dbPath, backupPath);
    expect(backup.bytes).toBeGreaterThan(0);
    expect(validateBackupFile(backupPath).ok).toBe(true);

    const badPath = join(tmp, 'bad.db');
    writeFileSync(badPath, 'not a database');
    expect(validateBackupFile(badPath).ok).toBe(false);
    expect(() => restoreDatabase(badPath, dbPath)).toThrow(/拒绝恢复/);

    // 篡改当前库后恢复，应回到备份状态并留存篡改前副本
    const db2 = openDatabase(dbPath);
    createUser(db2, { username: 'extra', password: 'extra-pass-1', role: 'member' });
    db2.close();
    const restored = restoreDatabase(backupPath, dbPath);
    expect(restored.previousBackup).toBeTruthy();
    expect(existsSync(restored.previousBackup!)).toBe(true);
    const db3 = openDatabase(dbPath);
    const users = db3.prepare('SELECT username FROM users').all() as { username: string }[];
    expect(users.map((u) => u.username)).toEqual(['admin']);
    db3.close();
  });
});

/** 构造假 legacy 库（不读取任何真实用户数据库）。 */
function makeFakeLegacy(path: string) {
  const legacy = new Database(path);
  legacy.exec(`
    CREATE TABLE questions (id INTEGER PRIMARY KEY, stem TEXT, options_json TEXT,
      answer_json TEXT, explanation TEXT, provenance TEXT, review_status TEXT,
      exam_year INTEGER, exam_session TEXT, kp_slug TEXT);
    CREATE TABLE attempts (id INTEGER PRIMARY KEY, question_id INTEGER,
      selected_json TEXT, correct INTEGER, created_at TEXT);
    CREATE TABLE bookmarks (question_id INTEGER);
    CREATE TABLE flags (id INTEGER PRIMARY KEY, question_id INTEGER, reason TEXT);
    CREATE TABLE review_cards (id INTEGER PRIMARY KEY, question_id INTEGER, front TEXT,
      back TEXT, ease REAL, interval_days REAL, repetitions INTEGER, lapses INTEGER,
      next_review_at TEXT);
    CREATE TABLE simulations (id INTEGER PRIMARY KEY, subject TEXT, score REAL,
      title TEXT, started_at TEXT, submitted_at TEXT);
    CREATE TABLE project_cards (id INTEGER PRIMARY KEY, title TEXT, industry TEXT);
    CREATE TABLE essays (id INTEGER PRIMARY KEY, title TEXT, body TEXT, abstract TEXT,
      project_card_id INTEGER, status TEXT);
    CREATE TABLE case_drills (id INTEGER PRIMARY KEY, case_id INTEGER, case_title TEXT,
      answers_json TEXT, self_score REAL, error_tags_json TEXT);
    CREATE TABLE plans (id INTEGER PRIMARY KEY, title TEXT, body_json TEXT);
    CREATE TABLE settings (key TEXT, value_json TEXT);
    CREATE TABLE llm_providers (id INTEGER PRIMARY KEY, name TEXT, base_url TEXT,
      model TEXT, api_key TEXT);
  `);
  const q = legacy.prepare(
    'INSERT INTO questions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  q.run(1, '导入真题：CAP 中 C 指什么？', '["一致性","可用性"]', '["A"]', '解析', 'past_exam', 'approved', 2024, 'autumn', null);
  q.run(2, 'AI 生成题：微服务拆分原则？', '["按业务能力","按表"]', '["A"]', '', 'ai', 'pending', null, null, null);
  q.run(3, '旧版自带种子题', '["甲","乙"]', '["A"]', '', 'seed', 'approved', null, null, null);
  q.run(4, '变式题', '["甲","乙"]', '["B"]', '', 'variant', 'approved', null, null, null);
  const a = legacy.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, ?)');
  a.run(1, 1, '["A"]', 1, '2026-01-01 10:00:00');
  a.run(2, 3, '["B"]', 0, '2026-01-01 11:00:00');
  a.run(3, 4, '["B"]', 1, '2026-01-01 12:00:00');
  legacy.prepare('INSERT INTO bookmarks VALUES (?)').run(1);
  legacy.prepare('INSERT INTO flags VALUES (?, ?, ?)').run(1, 2, '答案存疑');
  legacy.prepare('INSERT INTO review_cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    1, 1, 'CAP 的 C？', '一致性', 2.6, 6, 2, 0, '2026-01-10 00:00:00',
  );
  legacy.prepare('INSERT INTO simulations VALUES (?, ?, ?, ?, ?, ?)').run(
    1, 'comprehensive', 52, '模拟一', '2026-01-02 09:00:00', '2026-01-02 11:00:00',
  );
  legacy.prepare('INSERT INTO project_cards VALUES (?, ?, ?)').run(1, '电商平台', '零售');
  legacy.prepare('INSERT INTO essays VALUES (?, ?, ?, ?, ?, ?)').run(
    1, '论微服务', '正文', '摘要', 1, 'finished',
  );
  legacy.prepare('INSERT INTO case_drills VALUES (?, ?, ?, ?, ?, ?)').run(
    1, 9, '高并发案例', '["要点"]', 18, '["概念混淆"]',
  );
  legacy.prepare('INSERT INTO plans VALUES (?, ?, ?)').run(1, '冲刺计划', '{"weeks":4}');
  legacy.prepare('INSERT INTO settings VALUES (?, ?)').run('examDate', '"2026-05-23"');
  legacy.prepare('INSERT INTO settings VALUES (?, ?)').run('apiKey', '"should-not-migrate"');
  legacy.prepare('INSERT INTO llm_providers VALUES (?, ?, ?, ?, ?)').run(
    1, 'DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat', 'sk-plaintext-secret',
  );
  legacy.close();
}

describe('legacy 数据迁移', () => {
  it('演练不写入；正式迁移对账正确、种子转快照、Key 不迁、重复运行幂等', () => {
    const { db, admin } = setup();
    const legacyPath = join(tmp, 'legacy.db');
    makeFakeLegacy(legacyPath);
    const countQuestions = () =>
      (db.prepare('SELECT COUNT(*) AS n FROM questions').get() as { n: number }).n;
    const before = countQuestions();

    const dry = migrateLegacy(db, legacyPath, admin.id, { dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.categories.questions.migrated).toBe(2);
    expect(countQuestions()).toBe(before);

    const report = migrateLegacy(db, legacyPath, admin.id);
    expect(report.categories.questions).toEqual({ migrated: 2, already: 0, skipped: 2 });
    expect(report.categories.attempts.migrated).toBe(1);
    expect(report.snapshot).toEqual({ questions: 2, attempts: 2, correct: 1 });
    expect(report.warnings.join('')).toMatch(/未迁移 API Key/);

    const migrated = db
      .prepare(
        "SELECT provenance, review_status FROM questions WHERE content_key LIKE 'legacy:%' ORDER BY id",
      )
      .all() as { provenance: string; review_status: string }[];
    expect(migrated).toEqual([
      { provenance: 'past_exam', review_status: 'approved' },
      { provenance: 'ai', review_status: 'pending' },
    ]);
    const provider = db
      .prepare('SELECT api_key_cipher, is_active FROM llm_providers')
      .get() as { api_key_cipher: string | null; is_active: number };
    expect(provider.api_key_cipher).toBeNull();
    expect(provider.is_active).toBe(0);
    const settings = db
      .prepare('SELECT key FROM settings WHERE user_id = ?')
      .all(admin.id) as { key: string }[];
    expect(settings.map((s) => s.key)).toContain('examDate');
    expect(settings.map((s) => s.key)).not.toContain('apiKey');
    const snapshot = db
      .prepare("SELECT value_json FROM system_settings WHERE key = 'legacySnapshot'")
      .get() as { value_json: string };
    expect(JSON.parse(snapshot.value_json).attempts).toBe(2);

    const again = migrateLegacy(db, legacyPath, admin.id);
    expect(again.categories.questions.migrated).toBe(0);
    expect(again.categories.questions.already).toBe(2);
    expect(again.categories.attempts.already).toBe(1);
    expect(again.categories.simulations.already).toBe(1);
    expect(countQuestions()).toBe(before + 2);
  });
});

describe('CLI', () => {
  it('users/token/import/migrate-legacy 命令可用', async () => {
    const dbPath = join(tmp, 'cli.db');
    process.env.ARCHLAB_DB_PATH = dbPath;
    try {
      expect(await runCli(['help'])).toBe(0);
      expect(
        await runCli(['users', 'create', '--username', 'root', '--password', 'root-pass-1', '--role', 'admin']),
      ).toBe(0);
      expect(await runCli(['users', 'list'])).toBe(0);
      expect(await runCli(['token', 'create', '--username', 'root', '--name', 'mcp'])).toBe(0);
      expect(await runCli(['token', 'list', '--username', 'root'])).toBe(0);

      const importFile = join(tmp, 'bank.json');
      writeFileSync(
        importFile,
        JSON.stringify([
          { stem: 'CLI 导入题？', options: ['甲', '乙'], answer: ['A'], explanation: '解析' },
        ]),
      );
      expect(await runCli(['import', importFile, '--username', 'root'])).toBe(0);

      const legacyPath = join(tmp, 'legacy-cli.db');
      makeFakeLegacy(legacyPath);
      expect(
        await runCli(['migrate-legacy', legacyPath, '--username', 'root', '--dry-run']),
      ).toBe(0);
      expect(await runCli(['backup', '--out', join(tmp, 'cli-backup.db')])).toBe(0);
      expect(existsSync(join(tmp, 'cli-backup.db'))).toBe(true);
      expect(await runCli(['unknown-command'])).toBe(1);
    } finally {
      delete process.env.ARCHLAB_DB_PATH;
    }
  });
});
