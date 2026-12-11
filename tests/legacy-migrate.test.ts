// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { migrateLegacy } from '../src/domain/legacy-migrate.js';
import { createUser } from '../src/domain/users.js';

const tmp = mkdtempSync(join(tmpdir(), 'archlab-legacy-rehearsal-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/**
 * 合成旧库演练（不读取任何真实用户数据库）：14 张表共 45 行，
 * 覆盖重复题/重复收藏/同题重复记忆卡、种子与变式题、坏题、答案越界与
 * 重复、带空白的枚举、已解决存疑、嵌套密钥、非法 JSON、重复 provider。
 */
function makeSyntheticLegacy(path: string) {
  const legacy = new Database(path);
  legacy.exec(`
    CREATE TABLE questions (id INTEGER PRIMARY KEY, stem TEXT, options_json TEXT,
      answer_json TEXT, explanation TEXT, provenance TEXT, review_status TEXT,
      exam_year TEXT, exam_session TEXT, subject TEXT);
    CREATE TABLE attempts (id INTEGER PRIMARY KEY, question_id INTEGER,
      selected_json TEXT, correct INTEGER, created_at TEXT);
    CREATE TABLE bookmarks (question_id INTEGER);
    CREATE TABLE flags (id INTEGER PRIMARY KEY, question_id INTEGER, reason TEXT, status TEXT);
    CREATE TABLE review_cards (id INTEGER PRIMARY KEY, question_id INTEGER, front TEXT,
      back TEXT, ease REAL, interval_days REAL, repetitions INTEGER, lapses INTEGER,
      next_review_at TEXT);
    CREATE TABLE simulations (id INTEGER PRIMARY KEY, subject TEXT, score REAL, title TEXT,
      payload_json TEXT, started_at TEXT, submitted_at TEXT);
    CREATE TABLE project_cards (id INTEGER PRIMARY KEY, title TEXT, industry TEXT);
    CREATE TABLE essays (id INTEGER PRIMARY KEY, title TEXT, body TEXT, abstract TEXT,
      project_card_id INTEGER, status TEXT);
    CREATE TABLE case_drills (id INTEGER PRIMARY KEY, case_id INTEGER, case_title TEXT,
      answers_json TEXT, self_score REAL, error_tags_json TEXT);
    CREATE TABLE plans (id INTEGER PRIMARY KEY, title TEXT, body_json TEXT);
    CREATE TABLE diagnoses (id INTEGER PRIMARY KEY, title TEXT, body_md TEXT);
    CREATE TABLE settings (key TEXT, value_json TEXT);
    CREATE TABLE game_state (id INTEGER PRIMARY KEY, xp INTEGER, api_key TEXT);
    CREATE TABLE llm_providers (id INTEGER PRIMARY KEY, name TEXT, base_url TEXT,
      model TEXT, api_key TEXT);
  `);
  const q = legacy.prepare('INSERT INTO questions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  q.run(1, '导入题一？', '["甲","乙","丙"]', '["A"]', '解析', 'import', ' approved ', '2024', '下半年', 'comprehensive');
  q.run(2, '导入题一？', '["甲","乙","丙"]', '["A"]', '解析', 'import', 'approved', 2024, 'autumn', 'comprehensive');
  q.run(3, '种子题？', '["甲","乙"]', '["A"]', '', ' seed ', 'approved', null, null, 'comprehensive');
  q.run(4, '变式题？', '["甲","乙"]', '["B"]', '', 'variant', 'approved', null, null, 'comprehensive');
  q.run(5, 'AI题？', '["甲","乙"]', '["B"]', '', 'ai', 'pending', null, null, 'comprehensive');
  q.run(6, '坏题？', '["甲"]', '["A"]', '', 'import', 'pending', null, null, 'comprehensive');
  q.run(7, '答案越界？', '["甲","乙"]', '["E"]', '', 'import', 'approved', null, null, 'comprehensive');
  q.run(8, '答案重复？', '["甲","乙"]', '["A","A"]', '', 'import', 'approved', null, null, 'comprehensive');
  q.run(9, '案例题？', '["甲","乙"]', '["A"]', '', 'past_exam', 'approved', '2023年', '上半年', ' case ');
  const a = legacy.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, ?)');
  a.run(1, 1, '["A"]', 1, '2026-01-01 10:00:00');
  a.run(2, 2, '["B"]', 0, '2026-01-01 11:00:00');
  a.run(3, 3, '["A"]', 1, '2026-01-01 12:00:00');
  a.run(4, 4, '["A"]', 0, '2026-01-01 13:00:00');
  a.run(5, 999, '["A"]', 1, '2026-01-01 14:00:00');
  a.run(6, 6, '["A"]', 1, '2026-01-01 15:00:00');
  legacy.prepare('INSERT INTO bookmarks VALUES (?)').run(1);
  legacy.prepare('INSERT INTO bookmarks VALUES (?)').run(1);
  legacy.prepare('INSERT INTO bookmarks VALUES (?)').run(3);
  legacy.prepare('INSERT INTO flags VALUES (?, ?, ?, ?)').run(1, 1, '存疑', 'open');
  legacy.prepare('INSERT INTO flags VALUES (?, ?, ?, ?)').run(2, 1, '重复存疑', 'open');
  legacy.prepare('INSERT INTO flags VALUES (?, ?, ?, ?)').run(3, 5, '已处理', 'resolved');
  const c = legacy.prepare('INSERT INTO review_cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  c.run(1, 1, '正面1', '背面', 2.6, 6, 2, 0, '2026-01-10 00:00:00');
  // 同题第二张卡：新库 UNIQUE(user_id, question_id)，不得让整批迁移崩溃。
  c.run(2, 1, '正面1重复卡', '背面', 0.5, -3, 1.7, -1, '2026-01-11 00:00:00');
  c.run(3, null, '独立卡', '答', 2.5, 0, 0, 0, null);
  c.run(4, 3, '种子题卡', '答', 2.5, 1, 1, 0, null);
  c.run(5, null, '', '', 2.5, 0, 0, 0, null);
  legacy.prepare('INSERT INTO simulations VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    1, 'comprehensive', 52, '模拟一', '{"ok":true}', '2026-01-02 09:00:00', '2026-01-02 11:00:00',
  );
  legacy.prepare('INSERT INTO simulations VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    2, 'case', null, '未交卷', 'not-json', '2026-01-03 09:00:00', null,
  );
  legacy.prepare('INSERT INTO project_cards VALUES (?, ?, ?)').run(1, '电商平台', '零售');
  legacy.prepare('INSERT INTO essays VALUES (?, ?, ?, ?, ?, ?)').run(1, '论微服务', '正文', '摘要', 1, 'finished');
  legacy.prepare('INSERT INTO essays VALUES (?, ?, ?, ?, ?, ?)').run(2, '草稿', '正文2', '', 999, 'draft');
  legacy.prepare('INSERT INTO case_drills VALUES (?, ?, ?, ?, ?, ?)').run(1, 9, '高并发', '["要点"]', 18, '["概念"]');
  legacy.prepare('INSERT INTO case_drills VALUES (?, ?, ?, ?, ?, ?)').run(2, 9, '高并发', '["要点2"]', 20, '[]');
  legacy.prepare('INSERT INTO plans VALUES (?, ?, ?)').run(1, '冲刺', '{"weeks":4}');
  legacy.prepare('INSERT INTO plans VALUES (?, ?, ?)').run(2, '坏计划', '纯文本计划');
  legacy.prepare('INSERT INTO diagnoses VALUES (?, ?, ?)').run(1, '诊断', '报告');
  const s = legacy.prepare('INSERT INTO settings VALUES (?, ?)');
  s.run('examDate', '"2026-05-23"');
  s.run('examDate', '"2027-01-01"');
  s.run('apiKey', '"SECRET1"');
  s.run('llm', '{"apiKey":"SECRET2","model":"x"}');
  s.run('theme', '"dark"');
  legacy.prepare('INSERT INTO game_state VALUES (?, ?, ?)').run(1, 120, 'SECRET3');
  legacy.prepare('INSERT INTO llm_providers VALUES (?, ?, ?, ?, ?)').run(
    1, 'DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat', 'SECRET4',
  );
  legacy.prepare('INSERT INTO llm_providers VALUES (?, ?, ?, ?, ?)').run(
    2, 'DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat', 'SECRET4',
  );
  legacy.prepare('INSERT INTO llm_providers VALUES (?, ?, ?, ?, ?)').run(3, '', 'https://x', 'm', 'SECRET5');
  legacy.close();
}

describe('legacy 迁移合成库演练', () => {
  it('dry-run 零写入 → 正式对账 → 重跑幂等，边界数据不崩溃不泄密', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const admin = createUser(db, { username: 'admin', password: 'admin-pass-1', role: 'admin' });
    const legacyPath = join(tmp, 'legacy.db');
    makeSyntheticLegacy(legacyPath);
    const tables = [
      'questions', 'attempts', 'bookmarks', 'flags', 'review_cards', 'simulations',
      'project_cards', 'essays', 'case_materials', 'case_drills', 'plans',
      'ai_artifacts', 'settings', 'llm_providers', 'migration_records',
    ];
    const counts = () =>
      Object.fromEntries(
        tables.map((t) => [
          t,
          (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n,
        ]),
      );
    const before = counts();

    const dry = migrateLegacy(db, legacyPath, admin.id, { dryRun: true });
    expect(counts()).toEqual(before);
    // 9 题：迁 4（导入/AI/答案去重/案例）、重复 1、跳过 4（种子/变式/坏题/越界）
    expect(dry.categories.questions).toEqual({ migrated: 4, already: 1, skipped: 4 });
    expect(dry.snapshot).toEqual({ questions: 2, attempts: 2, correct: 1 });

    const report = migrateLegacy(db, legacyPath, admin.id);
    expect(report.categories).toEqual(dry.categories);
    expect(report.categories.attempts).toEqual({ migrated: 2, already: 0, skipped: 4 });
    expect(report.categories.bookmarks).toEqual({ migrated: 1, already: 1, skipped: 1 });
    // 已解决存疑不重开
    expect(report.categories.flags).toEqual({ migrated: 1, already: 1, skipped: 1 });
    // 同题重复卡计 already 而非整批回滚
    expect(report.categories.reviewCards).toEqual({ migrated: 3, already: 1, skipped: 1 });
    expect(report.categories.settings).toEqual({ migrated: 3, already: 1, skipped: 1 });
    expect(report.categories.llmProviders).toEqual({ migrated: 1, already: 1, skipped: 1 });

    const after = counts();
    expect(after.questions).toBe(before.questions + 4);
    expect(after.attempts).toBe(2);
    expect(after.bookmarks).toBe(1);
    expect(after.flags).toBe(1);
    expect(after.review_cards).toBe(3);
    expect(after.simulations).toBe(2);
    expect(after.case_drills).toBe(2);
    expect(after.case_materials).toBe(before.case_materials + 1);
    expect(after.settings).toBe(4);
    expect(after.llm_providers).toBe(1);

    const migrated = db
      .prepare(
        `SELECT stem, subject, exam_year, exam_session, review_status, qtype, answer_json
         FROM questions WHERE content_key LIKE 'legacy:%' ORDER BY stem`,
      )
      .all() as Record<string, unknown>[];
    expect(migrated.map((r) => r.stem)).not.toContain('种子题？');
    expect(migrated.find((r) => r.stem === '导入题一？')).toMatchObject({
      review_status: 'approved', exam_year: 2024, exam_session: 'autumn',
    });
    expect(migrated.find((r) => r.stem === '案例题？')).toMatchObject({
      subject: 'case', exam_year: 2023, exam_session: 'spring',
    });
    expect(migrated.find((r) => r.stem === '答案重复？')).toMatchObject({
      qtype: 'single', answer_json: '["A"]',
    });

    // 任何密钥明文都不得进入新库（settings 嵌套、game_state、provider）
    const dump = JSON.stringify(
      db.prepare('SELECT key, value_json FROM settings').all(),
    );
    expect(dump).not.toMatch(/SECRET/);
    expect(dump).toContain('legacyGameState');
    const provider = db
      .prepare('SELECT api_key_cipher, is_active FROM llm_providers')
      .get() as { api_key_cipher: string | null; is_active: number };
    expect(provider).toEqual({ api_key_cipher: null, is_active: 0 });

    // 非法 JSON 被包层保留，落库值始终可解析
    for (const row of db.prepare('SELECT body_json FROM plans').all() as { body_json: string }[]) {
      expect(() => JSON.parse(row.body_json)).not.toThrow();
    }
    for (const row of db.prepare('SELECT payload_json FROM simulations').all() as {
      payload_json: string;
    }[]) {
      expect(() => JSON.parse(row.payload_json)).not.toThrow();
    }

    const again = migrateLegacy(db, legacyPath, admin.id);
    expect(counts()).toEqual(after);
    for (const c of Object.values(again.categories)) expect(c.migrated).toBe(0);
    expect(again.categories.settings.already).toBe(4);
    expect(again.categories.gameState).toEqual({ migrated: 0, already: 1, skipped: 0 });
    db.close();
  });

  it('空表旧库：报告含全部类别且不覆盖已有聚合快照', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const admin = createUser(db, { username: 'admin', password: 'admin-pass-1', role: 'admin' });
    db.prepare(
      "INSERT INTO system_settings (key, value_json) VALUES ('legacySnapshot', ?)",
    ).run(JSON.stringify({ questions: 9, attempts: 9, correct: 9, migratedForUser: admin.id }));

    const emptyPath = join(tmp, 'empty.db');
    const empty = new Database(emptyPath);
    empty.exec(
      'CREATE TABLE questions (id INTEGER); CREATE TABLE attempts (id INTEGER);' +
        'CREATE TABLE settings (key TEXT, value_json TEXT);',
    );
    empty.close();

    const report = migrateLegacy(db, emptyPath, admin.id);
    expect(Object.keys(report.categories)).toHaveLength(14);
    for (const c of Object.values(report.categories)) {
      expect(c).toEqual({ migrated: 0, already: 0, skipped: 0 });
    }
    const snapshot = db
      .prepare("SELECT value_json FROM system_settings WHERE key = 'legacySnapshot'")
      .get() as { value_json: string };
    expect(JSON.parse(snapshot.value_json).questions).toBe(9);
    db.close();
  });
});
