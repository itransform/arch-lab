// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db } from '../db/database.js';
import { hashToken, randomToken, SESSION_TTL_DAYS } from './auth.js';
import { authenticateUser, getUserById, type User } from './users.js';

/**
 * 安卓端移动令牌：按设备签发、30 天过期、可按设备吊销，库里只存摘要。
 * 与个人 API 令牌（MCP/CLI，无过期）分开；移动令牌在路由层另有作用域限制，
 * 不能访问管理、导入、AI 配置等桌面端功能。
 */
export const MOBILE_TOKEN_TTL_DAYS = SESSION_TTL_DAYS;

export interface MobileDevice {
  id: number;
  deviceName: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  current: boolean;
}

interface MobileTokenRow {
  id: number;
  user_id: number;
  device_name: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

function toDevice(row: MobileTokenRow, currentTokenHash?: string): MobileDevice {
  return {
    id: row.id,
    deviceName: row.device_name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    current: !!currentTokenHash && row.token_hash === currentTokenHash,
  };
}

export type MobileLoginResult =
  | { ok: true; user: User; token: string; expiresAt: string; device: MobileDevice }
  | { ok: false; error: 'invalid_credentials' | 'locked' | 'disabled' };

export function mobileLogin(
  db: Db,
  input: { username: string; password: string; deviceName?: string; ip: string },
): MobileLoginResult {
  const auth = authenticateUser(db, input);
  if (!auth.ok) return auth;
  const token = `alm_${randomToken(32)}`;
  const expiresAt = new Date(Date.now() + MOBILE_TOKEN_TTL_DAYS * 24 * 3600 * 1000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
  const info = db
    .prepare(
      'INSERT INTO mobile_tokens (user_id, device_name, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    )
    .run(auth.user.id, (input.deviceName ?? 'Android').slice(0, 100), hashToken(token), expiresAt);
  const row = db
    .prepare('SELECT * FROM mobile_tokens WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as MobileTokenRow;
  return { ok: true, user: auth.user, token, expiresAt, device: toDevice(row, hashToken(token)) };
}

/** 校验移动令牌：过期/吊销/用户禁用一律返回 null。 */
export function userForMobileToken(db: Db, token: string | undefined): User | null {
  if (!token || !token.startsWith('alm_')) return null;
  const row = db
    .prepare(
      `SELECT * FROM mobile_tokens
       WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > datetime('now')`,
    )
    .get(hashToken(token.trim())) as MobileTokenRow | undefined;
  if (!row) return null;
  const user = getUserById(db, row.user_id);
  if (!user || user.status !== 'active') return null;
  db.prepare("UPDATE mobile_tokens SET last_used_at = datetime('now') WHERE id = ?").run(row.id);
  return user;
}

export function listMobileDevices(db: Db, userId: number, currentToken?: string): MobileDevice[] {
  const rows = db
    .prepare('SELECT * FROM mobile_tokens WHERE user_id = ? ORDER BY id DESC')
    .all(userId) as MobileTokenRow[];
  return rows.map((r) => toDevice(r, currentToken ? hashToken(currentToken) : undefined));
}

/** 吊销自己的一台设备；吊销他人的设备返回 false（数据隔离）。 */
export function revokeMobileDevice(db: Db, userId: number, deviceId: number): boolean {
  const info = db
    .prepare(
      "UPDATE mobile_tokens SET revoked_at = datetime('now') WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
    )
    .run(deviceId, userId);
  return info.changes > 0;
}

/** 退出登录：吊销当前令牌本身。 */
export function revokeMobileToken(db: Db, token: string | undefined): void {
  if (!token) return;
  db.prepare(
    "UPDATE mobile_tokens SET revoked_at = datetime('now') WHERE token_hash = ? AND revoked_at IS NULL",
  ).run(hashToken(token.trim()));
}
