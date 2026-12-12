// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db } from '../db/database.js';
import {
  hashPassword,
  hashToken,
  randomToken,
  verifyPassword,
  LOGIN_LOCK_MINUTES,
  LOGIN_MAX_FAILURES,
  SESSION_TTL_DAYS,
} from './auth.js';

export type Role = 'admin' | 'member';

export interface User {
  id: number;
  username: string;
  displayName: string;
  role: Role;
  status: 'active' | 'disabled';
  createdAt: string;
  lastLoginAt: string | null;
  mustChangePassword: boolean;
}

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  password_hash: string;
  role: Role;
  status: 'active' | 'disabled';
  created_at: string;
  last_login_at: string | null;
  must_change_password?: number;
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    mustChangePassword: row.must_change_password === 1,
  };
}

export function countUsers(db: Db): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
  return row.n;
}

export function createUser(
  db: Db,
  input: { username: string; password: string; displayName?: string; role: Role },
): User {
  const info = db
    .prepare(
      'INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)',
    )
    .run(input.username, input.displayName ?? '', hashPassword(input.password), input.role);
  return getUserById(db, Number(info.lastInsertRowid))!;
}

export function getUserById(db: Db, id: number): User | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  return row ? toUser(row) : null;
}

export function listUsers(db: Db): User[] {
  return (db.prepare('SELECT * FROM users ORDER BY id').all() as UserRow[]).map(toUser);
}

/** 管理员初始化：仅当系统无任何用户时创建首个 admin，返回是否创建。 */
export function bootstrapAdmin(
  db: Db,
  input: { username: string; password: string },
): boolean {
  if (countUsers(db) > 0) return false;
  createUser(db, { ...input, role: 'admin' });
  return true;
}

export function createInvite(
  db: Db,
  input: { createdBy: number; role?: Role; expiresInDays?: number },
): { code: string; expiresAt: string } {
  const code = randomToken(18);
  const expiresAt = new Date(
    Date.now() + (input.expiresInDays ?? 7) * 24 * 3600 * 1000,
  ).toISOString().replace('T', ' ').slice(0, 19);
  db.prepare(
    'INSERT INTO invites (code_hash, role, created_by, expires_at) VALUES (?, ?, ?, ?)',
  ).run(hashToken(code), input.role ?? 'member', input.createdBy, expiresAt);
  return { code, expiresAt };
}

export type RegisterResult =
  | { ok: true; user: User }
  | { ok: false; error: 'invalid_invite' | 'username_taken' };

/** 邀请注册：不开放公开注册，必须持有未过期、未使用的邀请码。 */
export function registerWithInvite(
  db: Db,
  input: { inviteCode: string; username: string; password: string; displayName?: string },
): RegisterResult {
  const invite = db
    .prepare('SELECT * FROM invites WHERE code_hash = ?')
    .get(hashToken(input.inviteCode)) as
    | { id: number; role: Role; expires_at: string; used_by: number | null }
    | undefined;
  const inviteExpired = new Date(`${invite?.expires_at.replace(' ', 'T')}Z`) < new Date();
  if (!invite || invite.used_by !== null || inviteExpired) {
    return { ok: false, error: 'invalid_invite' };
  }
  const existing = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(input.username) as { id: number } | undefined;
  if (existing) return { ok: false, error: 'username_taken' };

  const create = db.transaction((): User => {
    const user = createUser(db, {
      username: input.username,
      password: input.password,
      displayName: input.displayName,
      role: invite.role,
    });
    db.prepare("UPDATE invites SET used_by = ?, used_at = datetime('now') WHERE id = ?").run(
      user.id,
      invite.id,
    );
    return user;
  });
  return { ok: true, user: create() };
}

export type LoginResult =
  | { ok: true; user: User; sessionToken: string }
  | { ok: false; error: 'invalid_credentials' | 'locked' | 'disabled' };

export type AuthenticateResult =
  | { ok: true; user: User }
  | { ok: false; error: 'invalid_credentials' | 'locked' | 'disabled' };

/** 校验用户名密码（含失败锁定）；桌面会话与移动令牌登录共用同一套规则。 */
export function authenticateUser(
  db: Db,
  input: { username: string; password: string; ip: string },
): AuthenticateResult {
  const failures = db
    .prepare(
      `SELECT COUNT(*) AS n FROM login_attempts
       WHERE username = ? AND ip = ? AND success = 0
         AND created_at >= datetime('now', ?)`,
    )
    .get(input.username, input.ip, `-${LOGIN_LOCK_MINUTES} minutes`) as { n: number };
  if (failures.n >= LOGIN_MAX_FAILURES) return { ok: false, error: 'locked' };

  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(input.username) as
    | UserRow
    | undefined;
  const passwordOk = row ? verifyPassword(input.password, row.password_hash) : false;
  db.prepare('INSERT INTO login_attempts (username, ip, success) VALUES (?, ?, ?)').run(
    input.username,
    input.ip,
    passwordOk && row?.status === 'active' ? 1 : 0,
  );
  if (!row || !passwordOk) return { ok: false, error: 'invalid_credentials' };
  if (row.status !== 'active') return { ok: false, error: 'disabled' };
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(row.id);
  return { ok: true, user: toUser(row) };
}

export function login(
  db: Db,
  input: { username: string; password: string; ip: string; userAgent?: string },
): LoginResult {
  const auth = authenticateUser(db, input);
  if (!auth.ok) return auth;
  const sessionToken = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 3600 * 1000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?)',
  ).run(hashToken(sessionToken), auth.user.id, expiresAt, input.ip, input.userAgent ?? null);
  return { ok: true, user: auth.user, sessionToken };
}

export function userForSession(db: Db, sessionToken: string | undefined): User | null {
  if (!sessionToken) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.status = 'active'`,
    )
    .get(hashToken(sessionToken)) as UserRow | undefined;
  if (!row) return null;
  db.prepare("UPDATE sessions SET last_seen_at = datetime('now') WHERE token_hash = ?").run(
    hashToken(sessionToken),
  );
  return toUser(row);
}

export function logout(db: Db, sessionToken: string | undefined): void {
  if (!sessionToken) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(sessionToken));
}

export function audit(db: Db, actorId: number | null, action: string,
  targetType = '', targetId: number | null = null, detail = ''): void {
  db.prepare('INSERT INTO audit_logs (actor_id, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?)')
    .run(actorId, action, targetType, targetId, detail.slice(0, 500));
}
export function listAudit(db: Db, limit = 100) {
  return db.prepare(
    `SELECT a.id, a.action, a.target_type AS targetType, a.target_id AS targetId,
       a.detail, a.created_at AS createdAt, u.username AS actor
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
     ORDER BY a.id DESC LIMIT ?`,
  ).all(Math.max(1, Math.min(500, limit)));
}
function revokeAllCredentials(db: Db, userId: number, exceptSessionHash?: string): void {
  if (exceptSessionHash) {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, exceptSessionHash);
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
  db.prepare("UPDATE mobile_tokens SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL")
    .run(userId);
  db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(userId);
}
/** 改自己密码：验旧密码、新密码≥8 位；其他设备会话与移动令牌失效。 */
export function changePassword(db: Db, userId: number,
  input: { oldPassword: string; newPassword: string; keepSessionToken?: string }):
  { ok: true } | { ok: false; error: 'invalid_credentials' | 'weak_password' | 'not_found' } {
  if (input.newPassword.length < 8) return { ok: false, error: 'weak_password' };
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!row) return { ok: false, error: 'not_found' };
  if (!verifyPassword(input.oldPassword, row.password_hash)) {
    return { ok: false, error: 'invalid_credentials' };
  }
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?')
      .run(hashPassword(input.newPassword), userId);
    revokeAllCredentials(db, userId,
      input.keepSessionToken ? hashToken(input.keepSessionToken) : undefined);
    audit(db, userId, 'change_password', 'user', userId);
  })();
  return { ok: true };
}
export function adminUpdateUser(db: Db, actorId: number, targetId: number,
  input: { role?: Role; status?: 'active' | 'disabled' }): User | 'last_admin' | null {
  const target = getUserById(db, targetId);
  if (!target) return null;
  const demoting = target.role === 'admin' && input.role === 'member';
  const disabling = target.status === 'active' && input.status === 'disabled';
  if (target.role === 'admin' && (demoting || disabling)) {
    const admins = db.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'",
    ).get() as { n: number };
    if (admins.n <= 1) return 'last_admin';
  }
  db.transaction(() => {
    if (input.role) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(input.role, targetId);
    if (input.status) {
      db.prepare('UPDATE users SET status = ? WHERE id = ?').run(input.status, targetId);
      if (input.status === 'disabled') revokeAllCredentials(db, targetId);
    }
    audit(db, actorId, 'admin_update_user', 'user', targetId, JSON.stringify(input));
  })();
  return getUserById(db, targetId);
}
/** 管理员重置密码：临时密码首登强制改，吊销全部会话与令牌。 */
export function adminResetPassword(db: Db, actorId: number, targetId: number):
  { temporaryPassword: string } | null {
  if (!getUserById(db, targetId)) return null;
  const temporaryPassword = randomToken(9);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')
      .run(hashPassword(temporaryPassword), targetId);
    revokeAllCredentials(db, targetId);
    audit(db, actorId, 'admin_reset_password', 'user', targetId);
  })();
  return { temporaryPassword };
}
