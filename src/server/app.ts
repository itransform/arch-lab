// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { SESSION_COOKIE, SESSION_TTL_DAYS } from '../domain/auth.js';
import {
  bootstrapAdmin,
  countUsers,
  createInvite,
  listUsers,
  login,
  logout,
  registerWithInvite,
  userForSession,
  type User,
} from '../domain/users.js';
import { seedContent } from '../content/seed.js';
import type { AppConfig } from './config.js';
import { registerLearningRoutes } from './learning-routes.js';
import { registerExamRoutes } from './exam-routes.js';
import { registerBankRoutes } from './bank-routes.js';
import { registerAiRoutes } from './ai-routes.js';
import type { FetchImpl } from '../domain/ai.js';

export interface AppDeps {
  db: Db;
  config: AppConfig;
  /** 测试注入的假 LLM fetch；生产默认使用全局 fetch。 */
  llmFetch?: FetchImpl;
}

type Variables = { user: User };

const credentialsSchema = z.object({
  username: z.string().trim().min(2).max(32),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().max(64).optional(),
});

function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return headers.get('x-real-ip') ?? '127.0.0.1';
}

export function createApp({ db, config, llmFetch }: AppDeps) {
  // 自有内容包种子导入（幂等）：知识点/精讲卡/变式题。
  seedContent(db);
  if (config.bootstrapAdmin) {
    bootstrapAdmin(db, config.bootstrapAdmin);
  }

  const app = new Hono<{ Variables: Variables }>();

  const requireUser = async (
    c: Context<{ Variables: Variables }>,
    next: () => Promise<void>,
  ) => {
    const user = userForSession(db, getCookie(c, SESSION_COOKIE));
    if (!user) return c.json({ error: 'unauthorized' }, 401);
    c.set('user', user);
    await next();
  };

  const requireAdmin = async (
    c: Context<{ Variables: Variables }>,
    next: () => Promise<void>,
  ) => {
    const user = userForSession(db, getCookie(c, SESSION_COOKIE));
    if (!user) return c.json({ error: 'unauthorized' }, 401);
    if (user.role !== 'admin') return c.json({ error: 'forbidden' }, 403);
    c.set('user', user);
    await next();
  };

  const setSessionCookie = (c: Context<{ Variables: Variables }>, token: string) => {
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      secure: config.cookieSecure,
      maxAge: SESSION_TTL_DAYS * 24 * 3600,
    });
  };

  app.get('/api/health', (c) =>
    c.json({ ok: true, app: 'archlab', version: '1.0.0', mode: config.mode }),
  );

  app.get('/api/auth/status', (c) =>
    c.json({ needsBootstrap: countUsers(db) === 0, mode: config.mode }),
  );

  // 管理员初始化：仅当系统尚无任何用户时可用，创建后自动关闭。
  app.post('/api/auth/bootstrap', async (c) => {
    if (countUsers(db) > 0) return c.json({ error: 'already_initialized' }, 409);
    const parsed = credentialsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    bootstrapAdmin(db, parsed.data);
    const result = login(db, {
      username: parsed.data.username,
      password: parsed.data.password,
      ip: clientIp(c.req.raw.headers),
      userAgent: c.req.header('user-agent'),
    });
    if (!result.ok) return c.json({ error: result.error }, 500);
    setSessionCookie(c, result.sessionToken);
    return c.json({ user: result.user }, 201);
  });

  app.post('/api/auth/register', async (c) => {
    const schema = credentialsSchema.extend({ inviteCode: z.string().min(8).max(128) });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = registerWithInvite(db, parsed.data);
    if (!result.ok) {
      return c.json({ error: result.error }, result.error === 'username_taken' ? 409 : 403);
    }
    const loginResult = login(db, {
      username: parsed.data.username,
      password: parsed.data.password,
      ip: clientIp(c.req.raw.headers),
      userAgent: c.req.header('user-agent'),
    });
    if (loginResult.ok) setSessionCookie(c, loginResult.sessionToken);
    return c.json({ user: result.user }, 201);
  });

  app.post('/api/auth/login', async (c) => {
    const schema = z.object({
      username: z.string().trim().min(1).max(32),
      password: z.string().min(1).max(128),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = login(db, {
      ...parsed.data,
      ip: clientIp(c.req.raw.headers),
      userAgent: c.req.header('user-agent'),
    });
    if (!result.ok) {
      return c.json({ error: result.error }, result.error === 'locked' ? 429 : 401);
    }
    setSessionCookie(c, result.sessionToken);
    return c.json({ user: result.user });
  });

  app.post('/api/auth/logout', (c) => {
    logout(db, getCookie(c, SESSION_COOKIE));
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.get('/api/auth/me', requireUser, (c) => c.json({ user: c.get('user') }));

  app.post('/api/admin/invites', requireAdmin, async (c) => {
    const schema = z.object({
      role: z.enum(['admin', 'member']).optional(),
      expiresInDays: z.number().int().min(1).max(90).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const invite = createInvite(db, { createdBy: c.get('user').id, ...parsed.data });
    return c.json(invite, 201);
  });

  app.get('/api/admin/users', requireAdmin, (c) => c.json({ users: listUsers(db) }));

  app.get('/api/settings', requireUser, (c) => {
    const rows = db
      .prepare('SELECT key, value_json FROM settings WHERE user_id = ?')
      .all(c.get('user').id) as { key: string; value_json: string }[];
    const settings: Record<string, unknown> = {};
    for (const row of rows) settings[row.key] = JSON.parse(row.value_json);
    return c.json({ settings });
  });

  app.put('/api/settings', requireUser, async (c) => {
    const schema = z.record(z.string().max(64), z.unknown());
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const upsert = db.prepare(
      `INSERT INTO settings (user_id, key, value_json) VALUES (?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value_json = excluded.value_json,
         updated_at = datetime('now')`,
    );
    const userId = c.get('user').id;
    db.transaction(() => {
      for (const [key, value] of Object.entries(parsed.data)) {
        upsert.run(userId, key, JSON.stringify(value));
      }
    })();
    return c.json({ ok: true });
  });

  // 仪表盘摘要（M1 占位统计，M2 扩展为完整仪表盘）。严格按 user_id 隔离。
  app.get('/api/dashboard/summary', requireUser, (c) => {
    const userId = c.get('user').id;
    const attempts = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(correct), 0) AS correct
         FROM attempts WHERE user_id = ?`,
      )
      .get(userId) as { total: number; correct: number };
    const due = db
      .prepare(
        `SELECT COUNT(*) AS n FROM review_cards
         WHERE user_id = ? AND next_review_at <= datetime('now')`,
      )
      .get(userId) as { n: number };
    const questions = db
      .prepare("SELECT COUNT(*) AS n FROM questions WHERE review_status = 'approved'")
      .get() as { n: number };
    return c.json({
      attemptsTotal: attempts.total,
      attemptsCorrect: attempts.correct,
      reviewDue: due.n,
      approvedQuestions: questions.n,
    });
  });

  registerLearningRoutes(app, db, requireUser);
  registerExamRoutes(app, db, requireUser);
  registerBankRoutes(app, db, requireUser, requireAdmin);
  registerAiRoutes(app, db, requireUser, requireAdmin, {
    secret: config.llmSecret,
    allowLocal: config.allowLocalLlm,
    fetchImpl: llmFetch,
  });

  app.notFound((c) => c.json({ error: 'not_found' }, 404));

  return app;
}
