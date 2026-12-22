// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import Database from 'better-sqlite3';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, realpathSync, rmSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { openDatabase, runMigrations } from '../db/database.js';
import { MIGRATIONS } from '../db/migrations.js';

/** 运维工具：整库备份与恢复（SQLite 单文件，备份即复制一致性快照）。 */

export interface BackupResult {
  path: string;
  bytes: number;
}

/** 用 SQLite 在线备份 API 生成一致性快照（服务运行中也可执行）。 */
export async function backupDatabase(dbPath: string, outPath: string): Promise<BackupResult> {
  mkdirSync(dirname(outPath), { recursive: true });
  const db = openDatabase(dbPath);
  try {
    await db.backup(outPath);
  } finally {
    db.close();
  }
  return { path: outPath, bytes: statSync(outPath).size };
}

function requireSingleFile(path: string, label: string): void {
  for (const [suffix, name] of [['-wal', 'WAL'], ['-journal', 'journal']]) {
    if (existsSync(path + suffix) && statSync(path + suffix).size > 0) {
      throw new Error(`${label}存在非空 ${name}；请先停服并生成一致性单文件备份或完成 SQLite 检查点，保留原文件及 sidecar 后重试`);
    }
  }
}

function checkIntegrity(db: Database.Database): void {
  const integrity = db.pragma('integrity_check', { simple: true }) as string;
  if (integrity !== 'ok') throw new Error(`完整性检查失败：${integrity}`);
}

type Column = { name: string; type: string; notnull: number; pk: number; dflt_value: string | null };
type ForeignKey = { id: number; seq: number; table: string; from: string; to: string | null; on_update: string; on_delete: string; match: string };

/** 不依赖内部 FK id 顺序；多列关系按 seq 分组比较。 */
function foreignKeys(db: Database.Database, table: string): string[] {
  const groups = new Map<number, ForeignKey[]>();
  for (const fk of db.pragma(`foreign_key_list(${JSON.stringify(table)})`) as ForeignKey[]) {
    const group = groups.get(fk.id) ?? [];
    group.push(fk);
    groups.set(fk.id, group);
  }
  return [...groups.values()].map(group => JSON.stringify(group
    .sort((a,b) => a.seq - b.seq)
    .map(({ table, from, to, on_update, on_delete, match }) => [table, from, to, on_update, on_delete, match])));
}

type IndexList = { name: string; unique: number; origin: string; partial: number };
type IndexColumn = { seqno: number; name: string | null; desc: number; coll: string | null; key: number };

/**
 * 检查迁移声明的索引（含 UNIQUE/部分索引），不要求候选库没有额外索引。
 * UPSERT 的冲突目标依赖实际唯一索引，单看列名与 integrity_check 不足。
 */
function indexShape(db: Database.Database, index: IndexList): string {
  const cols = (db.pragma(`index_xinfo(${JSON.stringify(index.name)})`) as IndexColumn[])
    .filter(col => col.key)
    .sort((a,b) => a.seqno - b.seqno)
    .map(({ name, desc, coll }) => [name, desc, coll]);
  // 部分索引的谓词不同，即使索引列相同也可能不满足应用 UPSERT。
  // 已发布迁移生成的条件是基准；保留大小写/字面值，不做不安全的 SQL 语义推断。
  const sql = (db.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND name=?")
    .get(index.name) as {sql: string | null} | undefined)?.sql;
  const predicate = index.partial ? sql?.match(/\bWHERE\b([\s\S]+)$/i)?.[1]?.trim() ?? null : null;
  return JSON.stringify([index.unique, index.origin, index.partial, cols, predicate]);
}

function checkIndexes(expected: Database.Database, actual: Database.Database, table: string): void {
  const pragma = `index_list(${JSON.stringify(table)})`;
  const indexes = actual.pragma(pragma) as IndexList[];
  for (const required of expected.pragma(pragma) as IndexList[]) {
    const shape = indexShape(expected, required);
    // 显式索引必须具同名同结构；SQLite 自动生成的约束索引按实际形状匹配。
    const compatible = indexes.some(index =>
      (required.origin !== 'c' || index.name === required.name) && indexShape(actual, index) === shape);
    if (!compatible) throw new Error(`缺少或不兼容必需索引 ${table}.${required.name}`);
  }
}

function checkSchema(db: Database.Database): void {
  // 以本版本真实迁移创建的空库为参照，不维护会过期的硬编码表/列清单。
  const expected = openDatabase(':memory:');
  try {
    const names = (d: Database.Database) => (d.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    ).all() as { name: string }[]).map(row => row.name);
    const actual = new Set(names(db));
    for (const table of names(expected)) {
      if (!actual.has(table)) throw new Error(`缺少必需表 ${table}`);
      const pragma = `table_info(${JSON.stringify(table)})`;
      const columns = new Map((db.pragma(pragma) as Column[]).map(col => [col.name, col]));
      for (const col of expected.pragma(pragma) as Column[]) {
        const got = columns.get(col.name);
        if (!got) throw new Error(`缺少必需字段 ${table}.${col.name}`);
        if (got.type.toUpperCase() !== col.type.toUpperCase() || got.pk !== col.pk || (col.notnull && !got.notnull)) {
          throw new Error(`字段结构不兼容 ${table}.${col.name}`);
        }
        if (col.dflt_value !== null && got.dflt_value !== col.dflt_value) {
          throw new Error(`字段默认值不兼容 ${table}.${col.name}`);
        }
      }
      const actualFks = new Set(foreignKeys(db, table));
      for (const fk of foreignKeys(expected, table)) {
        if (!actualFks.has(fk)) throw new Error(`缺少必需外键关系 ${table}`);
      }
      checkIndexes(expected, db, table);
    }
    const violations = db.pragma('foreign_key_check') as {table: string}[];
    if (violations.length) {
      throw new Error(`外键完整性检查失败：${violations[0].table}`);
    }
  } finally {
    expected.close();
  }
}

/** 单文件候选只在隔离副本上检查及迁移，原备份不打开、不写入。 */
function stageBackup(source: string, staged: string): void {
  if (!existsSync(source)) throw new Error('文件不存在');
  requireSingleFile(source, '候选备份');
  copyFileSync(source, staged);
  const db = new Database(staged, { fileMustExist: true });
  try {
    checkIntegrity(db);
    const names = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {name: string}[]).map(row=>row.name));
    for (const table of ['users','questions','schema_migrations']) {
      if (!names.has(table)) throw new Error(`缺少核心表 ${table}`);
    }
    const versions = (db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as {version: number}[]).map(row=>row.version);
    if (!versions.length || versions.length > MIGRATIONS.length || versions.some((version,index) => version !== MIGRATIONS[index].version)) {
      throw new Error('不支持的迁移版本或不连续的迁移记录');
    }
    // 恢复文件最终必须是可独立移动的单文件；不把暂存 WAL 留在旧位置。
    db.pragma('journal_mode = DELETE');
    db.pragma('foreign_keys = ON');
    // 已发布迁移可能重建某些表。对于实际旧库，拒绝迁移过程中
    // 无意丢失已有记录（例如父表重建引起的级联删除）。
    const priorCounts = new Map<string, number>();
    if (versions.length < MIGRATIONS.length) {
      for (const table of names) {
        if (table.startsWith('sqlite_') || table === 'schema_migrations') continue;
        const ident = '"' + table.replaceAll('"', '""') + '"';
        priorCounts.set(ident, (db.prepare(`SELECT count(*) AS n FROM ${ident}`).get() as {n: number}).n);
      }
    }
    runMigrations(db);
    for (const [ident, count] of priorCounts) {
      const after = (db.prepare(`SELECT count(*) AS n FROM ${ident}`).get() as {n: number}).n;
      if (after < count) throw new Error(`迁移减少已有记录：${ident}（${count} → ${after}）`);
    }
    checkSchema(db);
    checkIntegrity(db);
  } finally {
    db.close();
  }
  requireSingleFile(staged, '暂存恢复库');
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : '校验失败';
}

/** 校验候选恢复文件：隔离迁移并核验与本版本兼容的完整结构。 */
export function validateBackupFile(path: string): { ok: boolean; reason?: string } {
  let work: string | undefined;
  try {
    work = mkdtempSync(join(tmpdir(), 'archlab-validate-'));
    stageBackup(path, join(work, 'staged.db'));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: reason(err) };
  } finally {
    if (work) rmSync(work, { recursive: true, force: true });
  }
}

export interface RestoreResult {
  dbPath: string;
  /** 恢复前自动留存的当前库副本路径（当前库不存在时为 null）。 */
  previousBackup: string | null;
}

/**
 * 恢复整库：必须停服。候选先在目标的同文件系统隔离副本迁移，
 * 完整检查之后才留存当前库并原子替换。非空 WAL/journal 不静默删除。
 */
export function restoreDatabase(backupPath: string, dbPath: string): RestoreResult {
  let work: string | undefined;
  let previousBackup: string | null = null;
  try {
    if (resolve(backupPath) === resolve(dbPath) ||
        (existsSync(backupPath) && existsSync(dbPath) && realpathSync(backupPath) === realpathSync(dbPath))) throw new Error('备份与目标不能是同一路径');
    requireSingleFile(dbPath, '当前库');
    mkdirSync(dirname(dbPath), { recursive: true });
    work = mkdtempSync(join(dirname(dbPath), '.archlab-restore-'));
    const staged = join(work, 'staged.db');
    stageBackup(backupPath, staged);
    // 再检查一次，避免迁移期间出现未合并的写入；不能代替停服要求。
    requireSingleFile(dbPath, '当前库');
    if (existsSync(dbPath)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      previousBackup = join(dirname(dbPath), `pre-restore-${stamp}-${randomUUID()}.db`);
      copyFileSync(dbPath, previousBackup);
    }
    // WAL/journal 已确认无未合并页。如 rename 失败，原库本身仍未被替换。
    for (const suffix of ['-wal', '-shm', '-journal']) {
      rmSync(`${dbPath}${suffix}`, { force: true });
    }
    renameSync(staged, dbPath);
    return { dbPath, previousBackup };
  } catch (err) {
    throw new Error(`拒绝恢复：${reason(err)}`);
  } finally {
    if (work) rmSync(work, { recursive: true, force: true });
  }
}
