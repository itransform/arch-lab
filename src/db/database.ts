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
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    runMigrations(db);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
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
    // 已发布 v9 重建 simulations 父表。启用 FK 时 DROP TABLE 会触发
    // simulation_items 的 ON DELETE CASCADE（即使随后重建同名父表）。
    // 仅此版本按 SQLite 重建表流程执行；不改历史迁移 SQL。
    const rebuildsSimulationParent = migration.version === 9;
    const apply = db.transaction(() => {
      db.exec(migration.sql);
      if (rebuildsSimulationParent) {
        // 即使 FK 暂停，仍可在提交前检查完整性；有孤儿则整个 v9 回滚，
        // 不登记版本号、不删除历史，也不让错误旧库继续升级。
        const violations = db.pragma('foreign_key_check') as { table: string }[];
        if (violations.length) {
          throw new Error('v9 迁移外键完整性检查失败：' + violations[0].table);
        }
      }
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        migration.version,
        migration.name,
      );
    });
    if (rebuildsSimulationParent) {
      // SQLite 不允许在事务内切换 foreign_keys，且可能静默忽略该 PRAGMA。
      if (db.inTransaction) throw new Error('v9 迁移必须在独立事务中执行');
      const wasEnabled = db.pragma('foreign_keys', { simple: true }) === 1;
      try {
        db.pragma('foreign_keys = OFF');
        if (db.pragma('foreign_keys', { simple: true }) !== 0) {
          throw new Error('v9 迁移无法暂停外键检查');
        }
        apply.immediate();
      } finally {
        db.pragma(wasEnabled ? 'foreign_keys = ON' : 'foreign_keys = OFF');
      }
    } else {
      apply();
    }
    newlyApplied.push(migration.version);
  }
  return newlyApplied;
}
