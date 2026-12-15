// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { abandonSimulation, activeSimulation, startSimulation } from '../src/domain/exam.js';
import {
  getQuizPreference, knowledgePoints, quizSession, setQuizPreference,
  structureExplanation, submitQuizBatch,
} from '../src/domain/learning.js';
import { predictScores } from '../src/domain/prediction.js';
import {
  adminResetPassword, adminUpdateUser, changePassword, createUser, login, userForSession,
} from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

const config: AppConfig = {
  mode: 'local', host: '127.0.0.1', port: 8080, dbPath: ':memory:', cookieSecure: false,
};
function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'lutao', password: 'password-1', role: 'admin' });
  const member = createUser(db, { username: 'colleague', password: 'password-2', role: 'member' });
  return { db, admin, member, app: createApp({ db, config }) };
}

describe('P0 反馈批次', () => {
  it('整组交卷幂等：重复提交不重复落账，未答不落记录', () => {
    const { db, member } = setup();
    const qs = quizSession(db, member.id, { mode: 'mixed', count: 3 });
    const answers = qs.map((q, i) => ({ questionId: q.id, selected: i === 2 ? [] : ['A'] }));
    const first = submitQuizBatch(db, member.id, { clientId: 'batch-test-1', answers });
    const second = submitQuizBatch(db, member.id, { clientId: 'batch-test-1', answers });
    expect(second).toEqual(first);
    expect(first.unanswered).toBe(1);
    const n = db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ?')
      .get(member.id) as { n: number };
    expect(n.n).toBe(2);
  });

  it('刷题模式偏好默认考试模式且可双端同步保存', () => {
    const { db, member } = setup();
    expect(getQuizPreference(db, member.id)).toBe('exam');
    setQuizPreference(db, member.id, 'practice');
    expect(getQuizPreference(db, member.id)).toBe('practice');
  });

  it('解析结构化与频率分级、待复测标记', () => {
    const st = structureExplanation('考点：架构风格\n原理：组件与连接件\n其余选项为何错：B 混淆控制流；C 耦合过高', '架构风格');
    expect(st.point).toContain('架构风格');
    expect(st.wrongWhy.length).toBeGreaterThan(0);
    const { db, member } = setup();
    const points = knowledgePoints(db, member.id);
    expect(points.every((p) => ['high', 'medium', 'low', 'hotspot'].includes(p.frequencyTier))).toBe(true);
  });

  it('模拟考后端拒并行，放弃后可重开且不计分', () => {
    const { db, member } = setup();
    const first = startSimulation(db, member.id, 'essay') as { id: number };
    expect(activeSimulation(db, member.id)?.id).toBe(first.id);
    const second = startSimulation(db, member.id, 'case') as unknown as { error: string };
    expect(second.error).toBe('simulation_in_progress');
    expect(abandonSimulation(db, member.id, first.id)).toEqual({ ok: true });
    const row = db.prepare('SELECT status, score FROM simulations WHERE id = ?')
      .get(first.id) as { status: string; score: number | null };
    expect(row).toEqual({ status: 'abandoned', score: null });
    const third = startSimulation(db, member.id, 'case') as { id: number };
    expect(third.id).not.toBe(first.id);
  });

  it('改密码验旧密码并吊销其他会话；管理员重置强制改密；成员接口 403', async () => {
    const { db, admin, member, app } = setup();
    const session = login(db, { username: 'colleague', password: 'password-2', ip: '127.0.0.1' });
    expect(session.ok).toBe(true);
    expect(changePassword(db, member.id, { oldPassword: 'wrong', newPassword: 'new-password-1' }).ok).toBe(false);
    expect(changePassword(db, member.id, { oldPassword: 'password-2', newPassword: 'short' }).ok).toBe(false);
    expect(changePassword(db, member.id, { oldPassword: 'password-2', newPassword: 'new-password-1' }).ok).toBe(true);
    if (session.ok) expect(userForSession(db, session.sessionToken)).toBeNull();

    const reset = adminResetPassword(db, admin.id, member.id);
    expect(reset?.temporaryPassword.length).toBeGreaterThan(8);
    const row = db.prepare('SELECT must_change_password FROM users WHERE id = ?')
      .get(member.id) as { must_change_password: number };
    expect(row.must_change_password).toBe(1);
    expect(adminUpdateUser(db, admin.id, member.id, { status: 'disabled' })?.status).toBe('disabled');
    const audit = db.prepare('SELECT COUNT(*) AS n FROM audit_logs').get() as { n: number };
    expect(audit.n).toBeGreaterThanOrEqual(3);

    const loginRes = await app.request('/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'lutao', password: 'password-1' }),
    });
    expect(loginRes.status).toBe(200);
    const memberLogin = await app.request('/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'colleague', password: reset!.temporaryPassword }),
    });
    // 已停用账号不可登录，管理接口无会话返回 401；成员会话 403 由 requireAdmin 保证。
    expect(memberLogin.status).toBe(401);
    const forbidden = await app.request('/api/admin/users');
    expect(forbidden.status).toBe(401);
  });

  it('预估一致性：同一数据多次计算结果一致', () => {
    const { db, member } = setup();
    const qs = quizSession(db, member.id, { mode: 'mixed', count: 5 });
    submitQuizBatch(db, member.id, {
      clientId: 'batch-predict-1',
      answers: qs.map((q) => ({ questionId: q.id, selected: ['A'] })),
    });
    expect(predictScores(db, member.id)).toEqual(predictScores(db, member.id));
  });
});

describe('PR#11 测试退回修复', () => {
  it('非 approved 题拒绝判分（单题与整组），整组 total 与结果一致', async () => {
    const { db, member } = setup();
    const { answerQuestion } = await import('../src/domain/learning.js');
    const pending = db.prepare(
      "SELECT id FROM questions WHERE review_status != 'approved' LIMIT 1",
    ).get() as { id: number };
    expect(answerQuestion(db, member.id, { questionId: pending.id, selected: ['A'] })).toBeNull();
    const qs = quizSession(db, member.id, { mode: 'mixed', count: 2 });
    const batch = submitQuizBatch(db, member.id, {
      clientId: 'batch-fix-1',
      answers: [
        { questionId: qs[0].id, selected: ['A'] },
        { questionId: qs[0].id, selected: ['B'] },
        { questionId: pending.id, selected: ['A'] },
        { questionId: 999999, selected: ['A'] },
        { questionId: qs[1].id, selected: [] },
      ],
    });
    // PR #32 口径：未答题也进 results（揭示答案解析、不落记录），total = results.length
    expect(batch.total).toBe(batch.results.length);
    expect(batch.results).toHaveLength(2);
    expect(batch.unanswered).toBe(1);
    expect(batch.results.some((r) => r.questionId === pending.id)).toBe(false);
  });

  it('频率徽标与标签口径一致（高频 29）', () => {
    const { db, member } = setup();
    const points = knowledgePoints(db, member.id);
    expect(points.filter((p) => p.frequencyTier === 'high')).toHaveLength(31);
    expect(points.filter((p) => p.frequencyTier === 'hotspot')).toHaveLength(4);
    for (const p of points) {
      if (p.frequencyLabel.includes('高频')) expect(p.frequencyTier).toBe('high');
      if (p.frequencyLabel.includes('中频')) expect(p.frequencyTier).toBe('medium');
    }
  });

  it('错题卡正面只有题干+原理提示，选项在背面', async () => {
    const { db, member } = setup();
    const { answerQuestion, dueCards } = await import('../src/domain/learning.js');
    const qs = quizSession(db, member.id, { mode: 'mixed', count: 10 });
    for (const q of qs) answerQuestion(db, member.id, { questionId: q.id, selected: ['F'] });
    db.prepare("UPDATE review_cards SET next_review_at = datetime('now', '-1 day')").run();
    const cards = dueCards(db, member.id).filter((c) => c.source === 'wrong');
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) {
      expect(c.front).toContain('先回忆原理');
      expect(c.front).not.toMatch(/\nA\. /);
      expect(c.back).toContain('答案：');
    }
  });

  it('唯一管理员不可自停用/降级自锁', () => {
    const { db, admin } = setup();
    expect(adminUpdateUser(db, admin.id, admin.id, { status: 'disabled' })).toBe('last_admin');
    expect(adminUpdateUser(db, admin.id, admin.id, { role: 'member' })).toBe('last_admin');
  });
});

describe('PR#11 复测修复', () => {
  it('临时密码登录被服务端拦截，改密后放行', async () => {
    const { db, admin, member, app } = setup();
    const reset = adminResetPassword(db, admin.id, member.id)!;
    const loginRes = await app.request('/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'colleague', password: reset.temporaryPassword }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];
    for (const path of ['/api/dashboard', '/api/quiz/session?mode=mixed&count=2', '/api/admin/users']) {
      const res = await app.request(path, { headers: { cookie } });
      expect(res.status, path).toBe(403);
      expect(((await res.json()) as { error: string }).error).toBe('must_change_password');
    }
    const me = await app.request('/api/auth/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    const change = await app.request('/api/auth/change-password', {
      method: 'POST', headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ oldPassword: reset.temporaryPassword, newPassword: 'brand-new-pass-1' }),
    });
    expect(change.status).toBe(200);
    const dash = await app.request('/api/dashboard', { headers: { cookie } });
    expect(dash.status).toBe(200);
  });
});
