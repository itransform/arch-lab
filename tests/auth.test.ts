// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { createApp } from '../src/server/app.js';
import { assertCanStart, type AppConfig } from '../src/server/config.js';

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    mode: 'local',
    host: '127.0.0.1',
    port: 8080,
    dbPath: ':memory:',
    cookieSecure: false,
    ...overrides,
  };
}

function setup(overrides: Partial<AppConfig> = {}) {
  const db = openDatabase(':memory:');
  const app = createApp({ db, config: testConfig(overrides) });
  return { db, app };
}

async function json(app: ReturnType<typeof createApp>, path: string, body?: unknown, cookie?: string) {
  return app.request(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function sessionCookie(res: Response): string {
  const header = res.headers.get('set-cookie') ?? '';
  const match = header.match(/archlab_session=[^;]+/);
  if (!match) throw new Error(`响应缺少会话 cookie：${header}`);
  return match[0];
}

describe('迁移', () => {
  it('幂等：重复运行不报错、不重复应用', () => {
    const db = openDatabase(':memory:');
    expect(runMigrations(db)).toEqual([]);
    expect(runMigrations(db)).toEqual([]);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as { name: string }[];
    const names = tables.map((t) => t.name);
    for (const expected of ['users', 'invites', 'sessions', 'questions', 'attempts', 'review_cards']) {
      expect(names).toContain(expected);
    }
  });
});

describe('启动校验', () => {
  it('公网模式无管理员且无初始化密码时拒绝启动', () => {
    expect(() => assertCanStart(testConfig({ mode: 'public' }), 0)).toThrow(/拒绝启动/);
    expect(() =>
      assertCanStart(
        testConfig({ mode: 'public', llmSecret: 'test-secret', bootstrapAdmin: { username: 'admin', password: 'long-enough' } }),
        0,
      ),
    ).not.toThrow();
    expect(() => assertCanStart(testConfig({ mode: 'public', llmSecret: 'test-secret' }), 1)).not.toThrow();
    expect(() => assertCanStart(testConfig({ mode: 'public' }), 1)).toThrow(/ARCHLAB_SECRET/);
    expect(() => assertCanStart(testConfig({ mode: 'local' }), 0)).not.toThrow();
  });
});

describe('鉴权全流程', () => {
  it('管理员初始化 → 邀请注册 → 登录 → 数据隔离', async () => {
    const { db, app } = setup();

    const health = await json(app, '/api/health');
    expect(health.status).toBe(200);

    // 未登录访问受保护接口
    expect((await json(app, '/api/auth/me')).status).toBe(401);

    // 管理员初始化
    const bootstrap = await json(app, '/api/auth/bootstrap', {
      username: 'lutao',
      password: 'admin-password',
    });
    expect(bootstrap.status).toBe(201);
    const adminCookie = sessionCookie(bootstrap);
    expect(bootstrap.headers.get('set-cookie')).toContain('HttpOnly');

    // 初始化入口随即关闭
    const again = await json(app, '/api/auth/bootstrap', {
      username: 'other',
      password: 'other-password',
    });
    expect(again.status).toBe(409);

    // 无邀请码不能注册
    const noInvite = await json(app, '/api/auth/register', {
      inviteCode: 'not-a-real-code',
      username: 'colleague',
      password: 'member-password',
    });
    expect(noInvite.status).toBe(403);

    // 管理员生成邀请码
    const inviteRes = await json(app, '/api/admin/invites', {}, adminCookie);
    expect(inviteRes.status).toBe(201);
    const { code } = (await inviteRes.json()) as { code: string };
    expect(code.length).toBeGreaterThan(10);

    // 同事凭邀请码注册
    const register = await json(app, '/api/auth/register', {
      inviteCode: code,
      username: 'colleague',
      password: 'member-password',
    });
    expect(register.status).toBe(201);
    const memberCookie = sessionCookie(register);

    // 邀请码不能重复使用
    const reuse = await json(app, '/api/auth/register', {
      inviteCode: code,
      username: 'colleague2',
      password: 'member-password',
    });
    expect(reuse.status).toBe(403);

    // 成员不能访问管理员接口
    expect((await json(app, '/api/admin/users', undefined, memberCookie)).status).toBe(403);
    const users = await json(app, '/api/admin/users', undefined, adminCookie);
    expect(users.status).toBe(200);
    expect(((await users.json()) as { users: unknown[] }).users).toHaveLength(2);

    // 数据隔离：给管理员造一条答题记录，同事的仪表盘应为 0
    db.prepare(
      `INSERT INTO questions (stem, review_status) VALUES ('示例题', 'approved')`,
    ).run();
    const qid = (db.prepare('SELECT id FROM questions').get() as { id: number }).id;
    const adminId = (db.prepare("SELECT id FROM users WHERE username='lutao'").get() as { id: number }).id;
    db.prepare('INSERT INTO attempts (user_id, question_id, correct) VALUES (?, ?, 1)').run(
      adminId,
      qid,
    );

    const adminSummary = (await (
      await json(app, '/api/dashboard/summary', undefined, adminCookie)
    ).json()) as { attemptsTotal: number };
    const memberSummary = (await (
      await json(app, '/api/dashboard/summary', undefined, memberCookie)
    ).json()) as { attemptsTotal: number };
    expect(adminSummary.attemptsTotal).toBe(1);
    expect(memberSummary.attemptsTotal).toBe(0);

    // 设置按用户隔离
    await app.request('/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ examDate: '2026-11-07' }),
    });
    const memberSettings = (await (
      await json(app, '/api/settings', undefined, memberCookie)
    ).json()) as { settings: Record<string, unknown> };
    expect(memberSettings.settings.examDate).toBeUndefined();

    // 登出后会话失效
    await json(app, '/api/auth/logout', {}, memberCookie);
    expect((await json(app, '/api/auth/me', undefined, memberCookie)).status).toBe(401);
  });

  it('登录失败限速：5 次失败后锁定', async () => {
    const { app } = setup({
      bootstrapAdmin: { username: 'admin', password: 'correct-password' },
    });
    for (let i = 0; i < 5; i++) {
      const res = await json(app, '/api/auth/login', {
        username: 'admin',
        password: 'wrong-password',
      });
      expect(res.status).toBe(401);
    }
    const locked = await json(app, '/api/auth/login', {
      username: 'admin',
      password: 'correct-password',
    });
    expect(locked.status).toBe(429);
  });

  it('环境变量初始化管理员后可直接登录', async () => {
    const { app } = setup({
      mode: 'public',
      bootstrapAdmin: { username: 'admin', password: 'correct-password' },
    });
    const res = await json(app, '/api/auth/login', {
      username: 'admin',
      password: 'correct-password',
    });
    expect(res.status).toBe(200);
    const cookie = sessionCookie(res);
    const me = await json(app, '/api/auth/me', undefined, cookie);
    expect(((await me.json()) as { user: { role: string } }).user.role).toBe('admin');
  });
});
