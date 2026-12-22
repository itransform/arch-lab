import Database from 'better-sqlite3';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, runMigrations, type Db } from '../src/db/database.js';
import { MIGRATIONS } from '../src/db/migrations.js';
import { runCli } from '../src/cli.js';
import { validateBackupFile } from '../src/domain/ops.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'archlab-migration9-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function applyPublished(db: Db, from: number, to: number) {
  for (const m of MIGRATIONS.filter(m => m.version >= from && m.version <= to)) {
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations(version,name) VALUES (?,?)').run(m.version, m.name);
    })();
  }
}

function legacy(path: string, version: number) {
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  db.exec("CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  applyPublished(db, 1, version);
  db.exec(`
    INSERT INTO users(id,username,password_hash) VALUES (10,'synthetic-a','test'),(20,'synthetic-b','test');
    INSERT INTO questions(id,stem) VALUES (31,'synthetic question'),(32,'synthetic second question');
    INSERT INTO simulations(id,user_id,subject,status,score,payload_json,started_at,submitted_at,title,max_score,correct_count,question_count,degraded_reason)
      VALUES (41,10,'comprehensive','submitted',1,'{"test":true}','2025-01-01','2025-01-02','old paper',2,1,1,NULL),
             (42,10,'case','in_progress',NULL,'{}','2025-01-03',NULL,'older draft',25,NULL,1,NULL),
             (43,10,'essay','in_progress',NULL,'{}','2025-01-04',NULL,'newer draft',75,NULL,1,'synthetic'),
             (44,20,'comprehensive','in_progress',NULL,'{}','2025-01-05',NULL,'other user draft',1,NULL,1,NULL);
    INSERT INTO simulation_items(id,simulation_id,position,kind,question_id,case_id,prompt_snapshot,options_json,answer_json,explanation,selected_json,answer_text,self_score,score,max_score,correct)
      VALUES (51,41,0,'choice',31,NULL,'stored prompt','["A","B"]','["A"]','stored explanation','["A"]','',NULL,1,2,1),
             (52,42,0,'case',NULL,9,'stored case','[]','[]','case rubric','[]','partial case answer',12,NULL,25,NULL),
             (53,43,0,'essay',NULL,NULL,'stored essay','[]','[]','essay rubric','[]','draft essay',NULL,NULL,75,NULL),
             (54,44,0,'choice',32,NULL,'second prompt','["X","Y"]','["B"]','second explanation','["B"]','',NULL,NULL,1,NULL);
  `);
  return db;
}

const parents = (db: Db) => db.prepare('SELECT * FROM simulations ORDER BY id').all() as Record<string, unknown>[];
const children = (db: Db) => db.prepare('SELECT * FROM simulation_items ORDER BY id').all();
const version = (db: Db) => db.prepare('SELECT max(version) AS v FROM schema_migrations').get();
const expectedParents = (db: Db) => parents(db).map(row => ({
  ...row, status: row.id === 42 ? 'abandoned' : row.status, duration_minutes: null,
}));

describe('历史迁移 v9 重建模考父表', () => {
  it.each([3, 4, 5, 6, 7, 8])('真实 v%i 旧库直接打开：完整保留父子历史和外键约束', v => {
    const path = join(dir, 'legacy.db');
    const old = legacy(path, v);
    const beforeParents = expectedParents(old);
    const beforeItems = children(old);
    expect(beforeItems).toHaveLength(4);
    expect(version(old)).toEqual({ v });
    old.close();

    const migrated = openDatabase(path);
    try {
      expect(parents(migrated)).toEqual(beforeParents);
      expect(children(migrated)).toEqual(beforeItems);
      expect(version(migrated)).toEqual({ v: MIGRATIONS.at(-1)!.version });
      expect(runMigrations(migrated)).toEqual([]);
      expect(children(migrated)).toEqual(beforeItems);
      expect(migrated.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(migrated.pragma('foreign_key_check')).toEqual([]);
      expect(migrated.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(() => migrated.exec("INSERT INTO simulation_items(simulation_id,position,kind) VALUES (999,0,'choice')")).toThrow(/FOREIGN KEY/);
      migrated.exec('DELETE FROM simulations WHERE id=41');
      expect(children(migrated)).toEqual(beforeItems.slice(1));
    } finally { migrated.close(); }
  });

  it('v8 CLI 隔离恢复保存完整父子快照、来源和目标旧备份', async () => {
    const candidate = join(dir, 'backup.db');
    const target = join(dir, 'target.db');
    const old = legacy(candidate, 8);
    const beforeParents = expectedParents(old);
    const beforeItems = children(old);
    old.close();
    const current = openDatabase(target);
    current.exec("INSERT INTO users(username,password_hash) VALUES ('previous','test')");
    current.close();
    const original = readFileSync(candidate);
    const priorTarget = readFileSync(target);
    const priorEnv = process.env.ARCHLAB_DB_PATH;
    process.env.ARCHLAB_DB_PATH = target;
    try {
      expect(validateBackupFile(candidate)).toEqual({ ok: true });
      expect(await runCli(['restore', candidate])).toBe(0);
      expect(readFileSync(candidate)).toEqual(original);
      const previous = readdirSync(dir).filter(name => name.startsWith('pre-restore-'));
      expect(previous).toHaveLength(1);
      expect(readFileSync(join(dir, previous[0]))).toEqual(priorTarget);
      const migrated = openDatabase(target);
      try {
        expect(parents(migrated)).toEqual(beforeParents);
        expect(children(migrated)).toEqual(beforeItems);
        expect(migrated.pragma('foreign_key_check')).toEqual([]);
        expect(runMigrations(migrated)).toEqual([]);
      } finally { migrated.close(); }
    } finally {
      if (priorEnv === undefined) delete process.env.ARCHLAB_DB_PATH;
      else process.env.ARCHLAB_DB_PATH = priorEnv;
    }
  });

  it('旧库含孤儿引用时拒绝提交 v9，并恢复外键设置，不丢历史', () => {
    const db = legacy(join(dir, 'legacy.db'), 8);
    try {
      db.pragma('foreign_keys = OFF');
      db.exec('UPDATE simulation_items SET question_id=999 WHERE id=51');
      db.pragma('foreign_keys = ON');
      const beforeParents = parents(db);
      const beforeItems = children(db);
      expect(db.pragma('foreign_key_check')).toHaveLength(1);
      expect(() => runMigrations(db)).toThrow(/外键/);
      expect(version(db)).toEqual({ v: 8 });
      expect(parents(db)).toEqual(beforeParents);
      expect(children(db)).toEqual(beforeItems);
      expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(db.inTransaction).toBe(false);
      expect(db.pragma('table_info(users)')).not.toEqual(expect.arrayContaining([expect.objectContaining({ name: 'must_change_password' })]));
    } finally { db.close(); }
  });

  it('外层事务中不得尝试切换外键或执行 v9，保持旧库可重试', () => {
    const db = legacy(join(dir, 'legacy.db'), 8);
    try {
      const saved = children(db);
      db.transaction(() => {
        expect(() => runMigrations(db)).toThrow(/事务/);
        expect(version(db)).toEqual({ v: 8 });
        expect(children(db)).toEqual(saved);
        expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
      })();
      expect(runMigrations(db)).toContain(9);
      expect(children(db)).toEqual(saved);
    } finally { db.close(); }
  });

  it('显式关闭外键的调用方在 v9 结束后保留原设置', () => {
    const db = legacy(join(dir, 'legacy.db'), 8);
    try {
      const saved = children(db);
      db.pragma('foreign_keys = OFF');
      expect(runMigrations(db)).toContain(9);
      expect(children(db)).toEqual(saved);
      expect(db.pragma('foreign_keys', { simple: true })).toBe(0);
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });

  it('已执行旧实现 v9 且子项已丢失时不凭空重建', () => {
    const db = legacy(join(dir, 'legacy.db'), 8);
    try {
      applyPublished(db, 9, 9);
      expect(children(db)).toEqual([]);
      expect(version(db)).toEqual({ v: 9 });
      const beforeParents = parents(db).map(row => ({ ...row, duration_minutes: null }));
      expect(runMigrations(db)).not.toContain(9);
      expect(children(db)).toEqual([]);
      expect(parents(db)).toEqual(beforeParents);
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });
});
