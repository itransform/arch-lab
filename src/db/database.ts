// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { MIGRATIONS } from './migrations.js';

export type Db = Database.Database;

/** 打开 SQLite 数据库并应用全部迁移。path 传 ':memory:' 用于测试。 */
export function openDatabase(path: string): Db {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  runMigrations(db);
  return db;
}

/** 幂等执行迁移：已应用版本跳过，可重复调用。返回本次新应用的版本号。 */
export function runMigrations(db: Db): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map(
      (r) => r.version,
    ),
  );
  const newlyApplied: number[] = [];
  // v16 旧版无 retired 列兼容:引用前确保列存在
  const cols = db.prepare("PRAGMA table_info(questions)").all() as {name:string}[];
  if (cols.length && !cols.some(c=>c.name==='retired') && applied.has(16)) db.exec("ALTER TABLE questions ADD COLUMN retired INTEGER NOT NULL DEFAULT 0");
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    const apply = db.transaction(() => {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        migration.version,
        migration.name,
      );
    });
    apply();
    newlyApplied.push(migration.version);
  }
  return newlyApplied;
}
