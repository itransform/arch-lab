// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { MIGRATIONS } from '../src/db/migrations.js';
import { backupDatabase, restoreDatabase, validateBackupFile } from '../src/domain/ops.js';

/**
 * #109：迁移记录齐全但结构不完整的候选库（缺表/缺字段/FK 异常/未知迁移）
 * 必须在替换目标库之前被拒绝，原目标库与来源备份字节不变；
 * 合法旧版本只在隔离暂存副本上迁移，来源文件不被修改。
 */
describe('整库恢复结构校验（#109）', () => {
  let tmp: string;
  let targetPath: string;

  const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

  /** 造一个带学习记录的当前版本目标库（合成数据）。 */
  function makeTarget() {
    const db = openDatabase(targetPath);
    db.prepare(
      "INSERT INTO users (username, password_hash, role) VALUES ('learner', 'x', 'admin')",
    ).run();
    db.prepare(
      "INSERT INTO questions (stem, review_status, content_key) VALUES ('题干', 'approved', 'q-109')",
    ).run();
    db.prepare(
      'INSERT INTO attempts (user_id, question_id, selected_json, correct) VALUES (1, 1, \'["A"]\', 1)',
    ).run();
    db.close();
  }

  /** 从目标库生成一致副本，再按 mutate 篡改成候选备份。 */
  async function makeCandidate(name: string, mutate: (db: Database.Database) => void) {
    const candidate = join(tmp, name);
    await backupDatabase(targetPath, candidate);
    const db = new Database(candidate);
    db.pragma('foreign_keys = OFF');
    mutate(db);
    db.close();
    return candidate;
  }

  /** 断言候选被拒，且目标库、来源备份字节与目录文件清单均不变。 */
  function expectRejected(candidate: string, reasonPattern: RegExp) {
    const targetBefore = hash(targetPath);
    const candidateBefore = hash(candidate);
    const filesBefore = readdirSync(tmp).sort();

    const check = validateBackupFile(candidate);
    expect(check.ok).toBe(false);
    expect(check.reason ?? '').toMatch(reasonPattern);
    expect(() => restoreDatabase(candidate, targetPath)).toThrow(/拒绝恢复/);

    expect(hash(targetPath)).toBe(targetBefore);
    expect(hash(candidate)).toBe(candidateBefore);
    expect(readdirSync(tmp).sort()).toEqual(filesBefore);

    // 原目标库仍可用，学习记录还在。
    const db = openDatabase(targetPath);
    const attempts = db.prepare('SELECT COUNT(*) AS n FROM attempts').get() as { n: number };
    expect(attempts.n).toBe(1);
    db.close();
  }

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'archlab-109-'));
    targetPath = join(tmp, 'main.db');
    makeTarget();
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('缺 attempts 表（迁移齐全、integrity ok）被拒，原库与来源不变', async () => {
    const candidate = await makeCandidate('missing-attempts.db', (db) => {
      db.exec('DROP TABLE attempts');
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    });
    expectRejected(candidate, /attempts/);
  });

  it('缺 simulations.duration_minutes 字段被拒', async () => {
    const candidate = await makeCandidate('missing-sim-field.db', (db) => {
      db.exec('ALTER TABLE simulations DROP COLUMN duration_minutes');
    });
    expectRejected(candidate, /simulations\.duration_minutes/);
  });

  it('缺 essays.abstract 字段被拒', async () => {
    const candidate = await makeCandidate('missing-essay-field.db', (db) => {
      db.exec('ALTER TABLE essays DROP COLUMN abstract');
    });
    expectRejected(candidate, /essays\.abstract/);
  });

  it('FK 数据异常（attempts 指向不存在的用户）被拒', async () => {
    const candidate = await makeCandidate('fk-data.db', (db) => {
      db.prepare(
        'INSERT INTO attempts (user_id, question_id, selected_json, correct) VALUES (99999, 1, \'[]\', 0)',
      ).run();
    });
    expectRejected(candidate, /外键|foreign/i);
  });

  it('FK 关系定义缺失（bookmarks 重建为无外键）被拒', async () => {
    const candidate = await makeCandidate('fk-schema.db', (db) => {
      db.exec(`
        CREATE TABLE bookmarks_nofk (
          user_id INTEGER NOT NULL,
          question_id INTEGER NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, question_id)
        );
        DROP TABLE bookmarks;
        ALTER TABLE bookmarks_nofk RENAME TO bookmarks;
      `);
    });
    expectRejected(candidate, /bookmarks/);
  });

  it('未知迁移版本（未来版本 999）被拒，不猜测兼容', async () => {
    const candidate = await makeCandidate('unknown-migration.db', (db) => {
      db.prepare("INSERT INTO schema_migrations (version, name) VALUES (999, 'future')").run();
    });
    expectRejected(candidate, /999|未知迁移/);
  });

  it('空 SQLite（无迁移记录）被拒，不当作新库恢复', () => {
    const candidate = join(tmp, 'empty.db');
    const db = new Database(candidate);
    db.exec('CREATE TABLE t (id INTEGER)');
    db.close();
    expectRejected(candidate, /迁移|schema_migrations/);
  });

  it('候选带未检查点 WAL / 热 journal 时被拒，文件不动', async () => {
    const candidate = await makeCandidate('with-wal.db', () => {});
    writeFileSync(`${candidate}-wal`, Buffer.alloc(4096, 1));
    const targetBefore = hash(targetPath);
    expect(validateBackupFile(candidate).ok).toBe(false);
    expect(() => restoreDatabase(candidate, targetPath)).toThrow(/WAL|journal/);
    expect(hash(targetPath)).toBe(targetBefore);
    expect(existsSync(`${candidate}-wal`)).toBe(true);
    rmSync(`${candidate}-wal`);

    writeFileSync(`${candidate}-journal`, Buffer.alloc(512, 1));
    expect(() => restoreDatabase(candidate, targetPath)).toThrow(/WAL|journal/);
    expect(hash(targetPath)).toBe(targetBefore);
    expect(existsSync(`${candidate}-journal`)).toBe(true);
  });

  it('目标库带未检查点 WAL 时拒绝恢复，不丢页、不动目标', async () => {
    const candidate = await makeCandidate('good.db', () => {});
    writeFileSync(`${targetPath}-wal`, Buffer.alloc(4096, 1));
    const targetBefore = hash(targetPath);
    expect(() => restoreDatabase(candidate, targetPath)).toThrow(/WAL|journal/);
    expect(hash(targetPath)).toBe(targetBefore);
    expect(existsSync(`${targetPath}-wal`)).toBe(true);
    expect(readdirSync(tmp).some((f) => f.startsWith('pre-restore-'))).toBe(false);
  });

  it('合法旧版本（仅 v1）在隔离暂存迁移后恢复，来源文件不变、重复恢复幂等', () => {
    const oldPath = join(tmp, 'old-v1.db');
    const old = new Database(oldPath);
    old.exec(`
      CREATE TABLE schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
    old.exec(MIGRATIONS[0].sql);
    old
      .prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)')
      .run(MIGRATIONS[0].version, MIGRATIONS[0].name);
    old
      .prepare("INSERT INTO users (username, password_hash, role) VALUES ('old-user', 'x', 'admin')")
      .run();
    old.prepare("INSERT INTO questions (stem, review_status) VALUES ('旧题', 'approved')").run();
    old
      .prepare(
        'INSERT INTO attempts (user_id, question_id, selected_json, correct) VALUES (1, 1, \'["B"]\', 0)',
      )
      .run();
    old.close();
    const sourceBefore = hash(oldPath);

    expect(validateBackupFile(oldPath).ok).toBe(true);
    expect(hash(oldPath)).toBe(sourceBefore);

    for (let round = 0; round < 2; round += 1) {
      const result = restoreDatabase(oldPath, targetPath);
      expect(result.previousBackup).toBeTruthy();
      expect(existsSync(result.previousBackup!)).toBe(true);
      expect(hash(oldPath)).toBe(sourceBefore);
      const db = openDatabase(targetPath);
      const user = db.prepare('SELECT username FROM users').get() as { username: string };
      expect(user.username).toBe('old-user');
      const attempt = db.prepare('SELECT correct FROM attempts').get() as { correct: number };
      expect(attempt.correct).toBe(0);
      const versions = db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as {
        n: number;
      };
      expect(versions.n).toBe(MIGRATIONS.length);
      db.close();
    }
    // 来源仍是 v1，未被迁移改写。
    const src = new Database(oldPath, { readonly: true });
    const srcVersions = src.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as {
      n: number;
    };
    expect(srcVersions.n).toBe(1);
    src.close();
  });

  it('当前完整备份恢复闭环：数据回到备份状态，恢复前副本留存，重复恢复幂等', async () => {
    const candidate = await makeCandidate('current.db', () => {});
    const db = openDatabase(targetPath);
    db.prepare(
      "INSERT INTO users (username, password_hash, role) VALUES ('extra', 'x', 'member')",
    ).run();
    db.close();

    for (let round = 0; round < 2; round += 1) {
      const result = restoreDatabase(candidate, targetPath);
      expect(result.previousBackup).toBeTruthy();
      const restored = openDatabase(targetPath);
      const users = restored.prepare('SELECT username FROM users ORDER BY id').all() as {
        username: string;
      }[];
      expect(users.map((u) => u.username)).toEqual(['learner']);
      const attempts = restored.prepare('SELECT COUNT(*) AS n FROM attempts').get() as {
        n: number;
      };
      expect(attempts.n).toBe(1);
      restored.close();
    }
    // 第一轮的恢复前副本含 extra 用户（变更后状态）。
    const pre = readdirSync(tmp).filter((f) => f.startsWith('pre-restore-'));
    expect(pre.length).toBe(2);
  });

  it('备份与目标为同一文件时拒绝', () => {
    const before = hash(targetPath);
    expect(() => restoreDatabase(targetPath, targetPath)).toThrow(/拒绝恢复/);
    expect(hash(targetPath)).toBe(before);
  });
});
