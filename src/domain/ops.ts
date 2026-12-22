// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { openDatabase } from '../db/database.js';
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

/**
 * 未检查点的 WAL / 热 journal 里可能有尚未落入主文件的已提交页。
 * 停服场景下直接复制或替换主文件会丢页，故一律拒绝并要求先正常停服检查点。
 * 返回拒绝原因；无此类旁文件（或 WAL 为空）时返回 null。
 */
function sidecarProblem(path: string, label: string): string | null {
  const wal = `${path}-wal`;
  if (existsSync(wal) && statSync(wal).size > 0) {
    return `${label}存在未检查点的 WAL（${wal}），请先正常停服使 WAL 检查点落盘后再操作`;
  }
  const journal = `${path}-journal`;
  if (existsSync(journal)) {
    return `${label}存在热 journal（${journal}），请先正常停服完成回滚/提交后再操作`;
  }
  return null;
}

interface ColumnInfo {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

interface ForeignKeyInfo {
  table: string;
  from: string;
  to: string | null;
  on_update: string;
  on_delete: string;
}

const normalize = (value: string | null) =>
  (value ?? '').replace(/\s+/g, ' ').trim().toUpperCase();

/**
 * 期望 schema 不硬编码字段清单，而是由现有迁移在内存库上真实生成的参考库：
 * 旧版本候选先在隔离暂存副本上跑同一迁移器，再与参考库比对，
 * 因此不会误拒尚未包含新字段的合法旧库。
 */
let referenceSchema: {
  tables: Map<string, { columns: ColumnInfo[]; foreignKeys: string[] }>;
  indexes: Set<string>;
} | null = null;

function getReferenceSchema() {
  if (referenceSchema) return referenceSchema;
  const ref = openDatabase(':memory:');
  try {
    const tableNames = (
      ref
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    const tables = new Map<string, { columns: ColumnInfo[]; foreignKeys: string[] }>();
    for (const table of tableNames) {
      const columns = ref.prepare(`PRAGMA table_info(${table})`).all() as ColumnInfo[];
      const foreignKeys = (
        ref.prepare(`PRAGMA foreign_key_list(${table})`).all() as ForeignKeyInfo[]
      ).map(
        (fk) =>
          `${fk.from}->${fk.table}.${fk.to ?? ''}|${fk.on_update}|${fk.on_delete}`,
      );
      tables.set(table, { columns, foreignKeys });
    }
    const indexes = new Set(
      (
        ref
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'",
          )
          .all() as { name: string }[]
      ).map((r) => r.name),
    );
    referenceSchema = { tables, indexes };
    return referenceSchema;
  } finally {
    ref.close();
  }
}

/** 迁移记录校验：必须存在、非空，且每条都是本版本认识的迁移（未知/未来版本拒绝，不猜测）。 */
function migrationRecordProblem(db: Database.Database): string | null {
  const cols = db.prepare('PRAGMA table_info(schema_migrations)').all() as ColumnInfo[];
  if (cols.length === 0) {
    return '缺少 schema_migrations 迁移记录，不是 ArchLab 整库备份';
  }
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('version') || !names.has('name')) {
    return 'schema_migrations 缺少 version/name 字段，不是 ArchLab 整库备份';
  }
  const rows = db.prepare('SELECT version, name FROM schema_migrations').all() as {
    version: unknown;
    name: unknown;
  }[];
  if (rows.length === 0) {
    return 'schema_migrations 迁移记录为空，不是 ArchLab 整库备份';
  }
  const known = new Map(MIGRATIONS.map((m) => [m.version, m.name]));
  for (const row of rows) {
    if (typeof row.version !== 'number' || !known.has(row.version)) {
      return `包含未知迁移版本 ${String(row.version)}，当前版本无法确认兼容性，拒绝恢复（请用对应版本程序恢复）`;
    }
    if (row.name !== known.get(row.version)) {
      return `迁移版本 ${row.version} 名称与本版本记录不一致（${String(row.name)}），拒绝恢复`;
    }
  }
  return null;
}

/**
 * 对已迁移到当前版本的暂存副本做完整结构校验：
 * integrity_check、外键数据检查，以及与迁移生成参考库比对必需表/字段/外键关系/索引。
 * 只要求「不缺失」：候选多出的表/字段不拒绝（未知迁移已在前面拦截）。
 */
function schemaProblem(db: Database.Database): string | null {
  const integrity = db.pragma('integrity_check', { simple: true }) as string;
  if (integrity !== 'ok') return `完整性检查失败：${integrity}`;
  const fkViolations = db.pragma('foreign_key_check') as unknown[];
  if (fkViolations.length > 0) {
    return `外键检查失败：存在 ${fkViolations.length} 条指向不存在记录的外键数据`;
  }
  const reference = getReferenceSchema();
  for (const [table, expected] of reference.tables) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as ColumnInfo[];
    if (columns.length === 0) return `缺少必需表 ${table}（迁移记录已声明齐全但结构不完整）`;
    const byName = new Map(columns.map((c) => [c.name, c]));
    for (const col of expected.columns) {
      const actual = byName.get(col.name);
      if (!actual) return `缺少必需字段 ${table}.${col.name}（迁移记录已声明齐全但结构不完整）`;
      if (
        normalize(actual.type) !== normalize(col.type) ||
        actual.notnull !== col.notnull ||
        actual.pk !== col.pk ||
        normalize(actual.dflt_value) !== normalize(col.dflt_value)
      ) {
        return `字段 ${table}.${col.name} 定义与迁移生成的结构不一致`;
      }
    }
    const actualFks = new Set(
      (db.prepare(`PRAGMA foreign_key_list(${table})`).all() as ForeignKeyInfo[]).map(
        (fk) => `${fk.from}->${fk.table}.${fk.to ?? ''}|${fk.on_update}|${fk.on_delete}`,
      ),
    );
    for (const fk of expected.foreignKeys) {
      if (!actualFks.has(fk)) return `表 ${table} 缺少必需外键关系 ${fk.split('|')[0]}`;
    }
  }
  const actualIndexes = new Set(
    (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all() as { name: string }[]
    ).map((r) => r.name),
  );
  for (const index of reference.indexes) {
    if (!actualIndexes.has(index)) return `缺少必需索引 ${index}（结构不完整）`;
  }
  return null;
}

/**
 * 把候选备份复制到隔离暂存文件，在暂存副本上校验迁移记录、跑现有迁移器
 * （合法旧版本在此升级，来源文件永不被修改），再做完整结构校验。
 * 成功返回暂存文件路径（已是当前版本结构）；失败抛错并清理暂存。
 */
function prepareStagedCandidate(backupPath: string, stagingDir: string): string {
  if (!existsSync(backupPath)) throw new Error('拒绝恢复：备份文件不存在');
  const sidecar = sidecarProblem(backupPath, '备份文件');
  if (sidecar) throw new Error(`拒绝恢复：${sidecar}`);
  mkdirSync(stagingDir, { recursive: true });
  const staged = join(stagingDir, `.restore-staging-${process.pid}-${randomUUID()}.db`);
  try {
    copyFileSync(backupPath, staged);
    // 先只读核迁移记录：未知/未来版本在动暂存副本之前就拒绝。
    let probe: Database.Database;
    try {
      probe = new Database(staged, { readonly: true, fileMustExist: true });
    } catch {
      throw new Error('拒绝恢复：不是有效的 SQLite 文件');
    }
    try {
      let problem: string | null;
      try {
        problem = migrationRecordProblem(probe);
      } catch {
        throw new Error('拒绝恢复：不是有效的 SQLite 文件');
      }
      if (problem) throw new Error(`拒绝恢复：${problem}`);
    } finally {
      probe.close();
    }
    // 在暂存副本上跑现有迁移器（旧版本升级；缺中间迁移导致的结构冲突在此暴露）。
    try {
      const migrated = openDatabase(staged);
      migrated.close();
    } catch (err) {
      throw new Error(
        `拒绝恢复：候选库迁移验证失败：${err instanceof Error ? err.message : '未知错误'}`,
      );
    }
    const check = new Database(staged, { readonly: true, fileMustExist: true });
    try {
      const problem = schemaProblem(check);
      if (problem) throw new Error(`拒绝恢复：${problem}`);
    } finally {
      check.close();
    }
    // 暂存副本关闭后不应残留 WAL/journal；有则说明状态未落盘，不可替换。
    const stagedSidecar = sidecarProblem(staged, '暂存副本');
    if (stagedSidecar) throw new Error(`拒绝恢复：${stagedSidecar}`);
    return staged;
  } catch (err) {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      rmSync(`${staged}${suffix}`, { force: true });
    }
    throw err;
  }
}

/**
 * 校验候选恢复文件：在隔离暂存副本上迁移并做完整结构校验，
 * 来源文件不被修改。合法旧版本返回 ok（恢复时会在暂存副本上升级）。
 */
export function validateBackupFile(path: string): { ok: boolean; reason?: string } {
  const stagingDir = mkdtempSync(join(tmpdir(), 'archlab-validate-'));
  try {
    const staged = prepareStagedCandidate(path, stagingDir);
    rmSync(staged, { force: true });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : '校验失败';
    return { ok: false, reason: message.replace(/^拒绝恢复：/, '') };
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
}

export interface RestoreResult {
  dbPath: string;
  /** 恢复前自动留存的当前库副本路径（当前库不存在时为 null）。 */
  previousBackup: string | null;
}

/**
 * 恢复整库：候选先复制到目标同目录隔离暂存、迁移并完整校验，
 * 通过后留存当前库一致副本，再同目录原子替换。任一步失败都不动目标库。
 * 调用前必须停服；目标或候选带未检查点 WAL/热 journal 时拒绝（防丢页）。
 */
export function restoreDatabase(backupPath: string, dbPath: string): RestoreResult {
  if (resolve(backupPath) === resolve(dbPath)) {
    throw new Error('拒绝恢复：备份文件与目标数据库是同一文件');
  }
  if (existsSync(backupPath) && existsSync(dbPath)) {
    const a = statSync(backupPath);
    const b = statSync(dbPath);
    if (a.ino === b.ino && a.dev === b.dev) {
      throw new Error('拒绝恢复：备份文件与目标数据库是同一文件');
    }
  }
  const targetSidecar = sidecarProblem(dbPath, '目标数据库');
  if (targetSidecar) throw new Error(`拒绝恢复：${targetSidecar}`);

  const targetDir = dirname(resolve(dbPath));
  const staged = prepareStagedCandidate(backupPath, targetDir);
  let previousBackup: string | null = null;
  try {
    if (existsSync(dbPath)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      previousBackup = join(targetDir, `pre-restore-${stamp}.db`);
      copyFileSync(dbPath, previousBackup);
    }
    // 目标 WAL 已确认不存在或为空、journal 不存在，移除空旁文件后原子替换。
    for (const suffix of ['-wal', '-shm']) {
      rmSync(`${dbPath}${suffix}`, { force: true });
    }
    renameSync(staged, dbPath);
  } catch (err) {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      rmSync(`${staged}${suffix}`, { force: true });
    }
    throw err;
  }
  // 打开一次确认恢复后的库可正常使用；异常则用恢复前副本回滚。
  try {
    const db = openDatabase(dbPath);
    db.close();
  } catch (err) {
    if (previousBackup && existsSync(previousBackup)) {
      for (const suffix of ['-wal', '-shm', '-journal']) {
        rmSync(`${dbPath}${suffix}`, { force: true });
      }
      copyFileSync(previousBackup, dbPath);
    }
    throw new Error(
      `恢复后打开校验失败，已回滚到恢复前副本：${err instanceof Error ? err.message : '未知错误'}`,
    );
  }
  return { dbPath, previousBackup };
}
