// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import Database from 'better-sqlite3';
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { openDatabase } from '../db/database.js';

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

/** 校验候选恢复文件：是完整 SQLite 且含 ArchLab 核心表。 */
export function validateBackupFile(path: string): { ok: boolean; reason?: string } {
  if (!existsSync(path)) return { ok: false, reason: '文件不存在' };
  let db: Database.Database;
  try {
    db = new Database(path, { readonly: true, fileMustExist: true });
  } catch {
    return { ok: false, reason: '不是有效的 SQLite 文件' };
  }
  try {
    const integrity = db.pragma('integrity_check', { simple: true }) as string;
    if (integrity !== 'ok') return { ok: false, reason: `完整性检查失败：${integrity}` };
    const tables = new Set(
      (
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
          name: string;
        }[]
      ).map((r) => r.name),
    );
    for (const required of ['users', 'questions', 'schema_migrations']) {
      if (!tables.has(required)) return { ok: false, reason: `缺少核心表 ${required}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : '校验失败' };
  } finally {
    db.close();
  }
}

export interface RestoreResult {
  dbPath: string;
  /** 恢复前自动留存的当前库副本路径（当前库不存在时为 null）。 */
  previousBackup: string | null;
}

/**
 * 恢复整库：先校验备份文件，再把当前库另存一份，最后替换。
 * 调用前必须停服；替换后删除旧 WAL/SHM 避免新旧页混杂。
 */
export function restoreDatabase(backupPath: string, dbPath: string): RestoreResult {
  const check = validateBackupFile(backupPath);
  if (!check.ok) throw new Error(`拒绝恢复：${check.reason}`);
  mkdirSync(dirname(dbPath), { recursive: true });
  let previousBackup: string | null = null;
  if (existsSync(dbPath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    previousBackup = join(dirname(dbPath), `pre-restore-${stamp}.db`);
    copyFileSync(dbPath, previousBackup);
  }
  for (const suffix of ['-wal', '-shm']) {
    rmSync(`${dbPath}${suffix}`, { force: true });
  }
  copyFileSync(backupPath, dbPath);
  // 打开一次触发迁移，确认恢复后的库可正常使用。
  const db = openDatabase(dbPath);
  db.close();
  return { dbPath, previousBackup };
}
