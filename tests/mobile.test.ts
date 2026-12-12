// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { answerQuestion, quizSession, reviewCard, setBookmark } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

const config: AppConfig = {
  mode: 'local',
  host: '127.0.0.1',
  port: 8080,
  dbPath: ':memory:',
  cookieSecure: false,
};

function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'lutao', password: 'password-1', role: 'admin' });
  const member = createUser(db, { username: 'colleague', password: 'password-2', role: 'member' });
  const app = createApp({ db, config });
  return { db, admin, member, app };
}

async function mobileLogin(app: ReturnType<typeof createApp>, username: string, password: string) {
  const res = await app.request('/api/mobile/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://localhost' },
    body: JSON.stringify({ username, password, deviceName: '测试机' }),
  });
  return { res, body: (await res.json()) as Record<string, unknown> };
}

const bearer = (token: string) => ({
  authorization: `Bearer ${token}`,
  'content-type': 'application/json',
  origin: 'https://localhost',
});

describe('安卓移动令牌', () => {
  it('登录签发 30 天令牌，库里只存摘要，可访问刷题闭环', async () => {
    const { db, app } = setup();
    const { res, body } = await mobileLogin(app, 'lutao', 'password-1');
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    const token = body.token as string;
    expect(token.startsWith('alm_')).toBe(true);
    const row = db.prepare('SELECT token_hash, expires_at FROM mobile_tokens').get() as {
      token_hash: string;
      expires_at: string;
    };
    expect(row.token_hash).not.toContain(token);
    const days = (new Date(`${row.expires_at.replace(' ', 'T')}Z`).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThanOrEqual(30);

    const me = await app.request('/api/auth/me', { headers: bearer(token) });
    expect(me.status).toBe(200);
    const quiz = await app.request('/api/quiz/session?mode=mixed&count=5', {
      headers: bearer(token),
    });
    expect(quiz.status).toBe(200);
    expect(((await quiz.json()) as { questions: unknown[] }).questions).toHaveLength(5);
  });

  it('错误密码拒绝；移动令牌不能访问管理/AI 配置/导入', async () => {
    const { app } = setup();
    const bad = await mobileLogin(app, 'lutao', 'wrong-password');
    expect(bad.res.status).toBe(401);
    const { body } = await mobileLogin(app, 'lutao', 'password-1');
    const token = body.token as string;
    for (const path of ['/api/admin/users', '/api/admin/llm-providers', '/api/settings']) {
      const res = await app.request(path, { headers: bearer(token) });
      expect(res.status, path).toBe(403);
    }
    const createCard = await app.request('/api/cards', {
      method: 'POST', headers: bearer(token), body: JSON.stringify({ front: 'a', back: 'b' }),
    });
    expect(createCard.status).toBe(403);
  });

  it('过期/吊销后失效；双账号隔离；退出吊销当前令牌', async () => {
    const { db, app } = setup();
    const a = await mobileLogin(app, 'lutao', 'password-1');
    const b = await mobileLogin(app, 'colleague', 'password-2');
    const tokenA = a.body.token as string;
    const tokenB = b.body.token as string;
    const deviceB = (b.body.device as { id: number }).id;

    // A 不能吊销 B 的设备
    const cross = await app.request(`/api/mobile/devices/${deviceB}`, {
      method: 'DELETE',
      headers: bearer(tokenA),
    });
    expect(cross.status).toBe(404);
    expect((await app.request('/api/auth/me', { headers: bearer(tokenB) })).status).toBe(200);

    // 过期失效
    db.prepare("UPDATE mobile_tokens SET expires_at = datetime('now', '-1 day') WHERE id = ?").run(deviceB);
    expect((await app.request('/api/auth/me', { headers: bearer(tokenB) })).status).toBe(401);

    // 退出吊销
    const out = await app.request('/api/mobile/logout', { method: 'POST', headers: bearer(tokenA) });
    expect(out.status).toBe(200);
    expect((await app.request('/api/auth/me', { headers: bearer(tokenA) })).status).toBe(401);
  });

  it('CORS 只放行 App 来源', async () => {
    const { app } = setup();
    const evil = await app.request('/api/health', { headers: { origin: 'https://evil.example' } });
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    const pre = await app.request('/api/quiz/answer', {
      method: 'OPTIONS',
      headers: { origin: 'https://localhost' },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('https://localhost');
  });
});

describe('弱网幂等与收藏目标状态', () => {
  it('答题同一 clientId 重试只记一次并返回首次结果', () => {
    const { db, admin } = setup();
    const [q] = quizSession(db, admin.id, { mode: 'mixed', count: 1 });
    const first = answerQuestion(db, admin.id, {
      questionId: q.id, selected: ['A'], clientId: 'client-answer-1',
    });
    const retry = answerQuestion(db, admin.id, {
      questionId: q.id, selected: ['B'], clientId: 'client-answer-1',
    });
    expect(retry).toEqual(first);
    const attempts = db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ?').get(admin.id) as { n: number };
    expect(attempts.n).toBe(1);
    // 另一用户用同一 clientId 不互相影响
    const other = answerQuestion(db, admin.id + 1, {
      questionId: q.id, selected: ['A'], clientId: 'client-answer-1',
    });
    expect(other).not.toBeNull();
  });

  it('记忆卡评分同一 clientId 重试不重复推进排期', async () => {
    const { db, admin, app } = setup();
    const [q] = quizSession(db, admin.id, { mode: 'mixed', count: 1 });
    const row = db.prepare('SELECT answer_json FROM questions WHERE id = ?').get(q.id) as { answer_json: string };
    const answer = JSON.parse(row.answer_json) as string[];
    const wrong = ['A', 'B', 'C', 'D'].find((x) => !answer.includes(x))!;
    answerQuestion(db, admin.id, { questionId: q.id, selected: [wrong] });
    const card = db.prepare('SELECT id, repetitions FROM review_cards WHERE user_id = ?').get(admin.id) as {
      id: number; repetitions: number;
    };
    const first = reviewCard(db, admin.id, card.id, 4, 'client-review-1');
    const retry = reviewCard(db, admin.id, card.id, 1, 'client-review-1');
    expect(retry).toEqual(first);
    const after = db.prepare('SELECT repetitions FROM review_cards WHERE id = ?').get(card.id) as { repetitions: number };
    expect(after.repetitions).toBe(card.repetitions + 1);
    void app;
  });

  it('收藏目标状态重复设置结果不变且按用户隔离', async () => {
    const { db, admin, member, app } = setup();
    const [q] = quizSession(db, admin.id, { mode: 'mixed', count: 1 });
    expect(setBookmark(db, admin.id, q.id, true)).toBe(true);
    expect(setBookmark(db, admin.id, q.id, true)).toBe(true);
    const rows = db.prepare('SELECT COUNT(*) AS n FROM bookmarks').get() as { n: number };
    expect(rows.n).toBe(1);
    expect(quizSession(db, member.id, { mode: 'bookmark', count: 10 })).toHaveLength(0);
    expect(setBookmark(db, admin.id, q.id, false)).toBe(false);
    expect(setBookmark(db, admin.id, q.id, false)).toBe(false);

    const { body } = await mobileLogin(app, 'lutao', 'password-1');
    const res = await app.request(`/api/questions/${q.id}/bookmark`, {
      method: 'PUT',
      headers: bearer(body.token as string),
      body: JSON.stringify({ bookmarked: true }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ bookmarked: true });
  });

  it('知识点变式模式只出自编变式题', () => {
    const { db, admin } = setup();
    const session = quizSession(db, admin.id, { mode: 'variant', kpSlug: 'kp-302', count: 20 });
    expect(session.length).toBeGreaterThan(0);
    for (const q of session) expect(q.badge.provenanceLabel).toBe('自编变式');
    void db;
  });
});
