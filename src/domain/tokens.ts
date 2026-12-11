// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db } from '../db/database.js';
import { hashToken, randomToken } from './auth.js';
import { getUserById, type User } from './users.js';

/**
 * 个人 API 令牌：供 MCP 服务与 CLI 以某个用户身份访问数据。
 * 明文只在创建时返回一次，库里只存 SHA-256 摘要；可随时吊销。
 * 令牌权限等于所属用户本人，个人数据仍按 user_id 隔离。
 */

export interface ApiTokenInfo {
  id: number;
  userId: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

interface TokenRow {
  id: number;
  user_id: number;
  name: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

function toInfo(row: TokenRow): ApiTokenInfo {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
  };
}

export function createApiToken(
  db: Db,
  userId: number,
  name: string,
): { token: string; info: ApiTokenInfo } {
  const token = `al_${randomToken(32)}`;
  const info = db
    .prepare('INSERT INTO api_tokens (user_id, name, token_hash) VALUES (?, ?, ?)')
    .run(userId, name.slice(0, 100), hashToken(token));
  const row = db
    .prepare('SELECT * FROM api_tokens WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as TokenRow;
  return { token, info: toInfo(row) };
}

export function listApiTokens(db: Db, userId: number): ApiTokenInfo[] {
  return (
    db
      .prepare('SELECT * FROM api_tokens WHERE user_id = ? ORDER BY id')
      .all(userId) as TokenRow[]
  ).map(toInfo);
}

export function revokeApiToken(db: Db, userId: number, tokenId: number): boolean {
  const info = db
    .prepare(
      "UPDATE api_tokens SET revoked_at = datetime('now') WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
    )
    .run(tokenId, userId);
  return info.changes > 0;
}

/** 校验令牌并返回所属用户；吊销/禁用/不存在一律返回 null。 */
export function userForApiToken(db: Db, token: string | undefined): User | null {
  if (!token) return null;
  const row = db
    .prepare('SELECT * FROM api_tokens WHERE token_hash = ? AND revoked_at IS NULL')
    .get(hashToken(token.trim())) as TokenRow | undefined;
  if (!row) return null;
  const user = getUserById(db, row.user_id);
  if (!user || user.status !== 'active') return null;
  db.prepare("UPDATE api_tokens SET last_used_at = datetime('now') WHERE id = ?").run(row.id);
  return user;
}
