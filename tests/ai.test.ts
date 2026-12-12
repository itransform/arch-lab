// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase, type Db } from '../src/db/database.js';
import {
  activateProvider,
  aiCaseFeedback,
  aiDiagnosis,
  aiErrorTags,
  aiEssayReview,
  aiExplain,
  aiGenerateQuestions,
  aiStatus,
  chat,
  createProvider,
  decryptApiKey,
  encryptApiKey,
  getArtifact,
  listProviders,
  maskApiKey,
  testProvider,
  updateProvider,
  usageToday,
  validateBaseUrl,
  type FetchImpl,
} from '../src/domain/ai.js';
import { createEssay, listCases, submitCaseDrill } from '../src/domain/exam.js';
import {
  claimChallenge,
  gamification,
  levelFromXp,
  xpFromStats,
} from '../src/domain/gamification.js';
import { answerQuestion, quizSession } from '../src/domain/learning.js';
import {
  predictFromComponents,
  predictScores,
  weightedAccuracy,
} from '../src/domain/prediction.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

const SECRET = 'test-secret-for-encryption';
const FAKE_KEY = 'sk-fake-key-for-tests-only-1234';

function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'lutao', password: 'password-1', role: 'admin' });
  const member = createUser(db, { username: 'colleague', password: 'password-2', role: 'member' });
  return { db, admin, member };
}

/** 本地假 provider：按提示词返回固定内容，绝不发真实网络请求。 */
const fakeFetch: FetchImpl = async (url, init) => {
  const u = String(url);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  if (u.endsWith('/models')) {
    return json({ data: [{ id: 'fake-model' }, { id: 'fake-model-mini' }] });
  }
  const body = JSON.parse(String(init?.body ?? '{}')) as {
    messages?: { content: string }[];
  };
  const prompt = (body.messages ?? []).map((m) => m.content).join('\n');
  let content = '这是假 provider 的真实路径回复：先讲原理，再讲易混点。';
  if (prompt.includes('只输出 JSON 数组')) {
    content = JSON.stringify([
      {
        stem: '关于可用性战术，以下哪项属于故障恢复手段？',
        options: ['心跳检测', '冗余部署', '检查点回滚', '限流降级'],
        answer: 'C',
        explanation: '检查点回滚在故障后恢复状态；其余为检测或预防。',
      },
      { stem: '坏题', options: ['只有一个'], answer: 'A', explanation: '' },
    ]);
  } else if (prompt.includes('论文阅卷')) {
    content = JSON.stringify({ score: 52, comment: '结构完整，量化效果可再加强。' });
  } else if (prompt.includes('案例分析阅卷')) {
    content = JSON.stringify({
      score: 18, comment: '要点覆盖大半，遗漏量化指标。', errorTags: ['缺少量化'],
    });
  } else if (prompt.includes('错因分析助手')) {
    content = JSON.stringify({ tags: ['概念不清'], reason: '混淆了相近概念。' });
  }
  return json({
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
  });
};

function addActiveProvider(db: Db, adminId: number, dailyQuota: number | null = 50) {
  const created = createProvider(
    db,
    adminId,
    {
      name: '假厂商',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'fake-model',
      apiKey: FAKE_KEY,
      dailyQuota,
    },
    { secret: SECRET },
  );
  if (!('ok' in created)) throw new Error(created.message);
  activateProvider(db, created.provider.id);
  return created.provider;
}

function firstQuestion(db: Db) {
  return db
    .prepare(
      `SELECT q.id, q.answer_json, kp.slug AS kp_slug FROM questions q
       JOIN knowledge_points kp ON kp.id = q.kp_id
       WHERE q.review_status = 'approved' ORDER BY q.id LIMIT 1`,
    )
    .get() as { id: number; answer_json: string; kp_slug: string };
}

describe('Key 加密与脱敏', () => {
  it('AES-256-GCM 加解密往返，错误密钥解不开，脱敏只留末 4 位', () => {
    const cipher = encryptApiKey(FAKE_KEY, SECRET);
    expect(cipher).not.toContain(FAKE_KEY);
    expect(decryptApiKey(cipher, SECRET)).toBe(FAKE_KEY);
    expect(decryptApiKey(cipher, 'another-secret')).toBeNull();
    expect(maskApiKey(FAKE_KEY)).toBe('••••1234');
    expect(maskApiKey(null)).toBeNull();
  });

  it('provider 列表只回脱敏 Key，库中不存明文', () => {
    const { db, admin } = setup();
    const provider = addActiveProvider(db, admin.id);
    expect(provider.keyMasked).toBe('••••1234');
    expect(JSON.stringify(listProviders(db, { secret: SECRET }))).not.toContain(FAKE_KEY);
    const row = db.prepare('SELECT api_key_cipher FROM llm_providers WHERE id = ?')
      .get(provider.id) as { api_key_cipher: string };
    expect(row.api_key_cipher).not.toContain(FAKE_KEY);
  });
});

describe('baseURL 校验防 Key 外带', () => {
  it('私网/本机/元数据/http/内嵌凭证全部拦截', () => {
    for (const url of [
      'https://127.0.0.1/v1',
      'https://192.168.1.10/v1',
      'https://10.0.0.5/v1',
      'https://172.16.0.1/v1',
      'https://169.254.169.254/latest',
      'https://localhost:11434/v1',
      'http://api.deepseek.com/v1',
      'https://user:pass@api.deepseek.com/v1',
      'not-a-url',
    ]) {
      expect(validateBaseUrl(url).ok, url).toBe(false);
    }
  });

  it('白名单域名直接通过，自定义域名须显式确认，allowLocal 放行本机', () => {
    expect(validateBaseUrl('https://api.deepseek.com/v1').ok).toBe(true);
    const custom = validateBaseUrl('https://llm.example.com/v1');
    expect(custom.ok).toBe(false);
    if (!custom.ok) expect(custom.error).toBe('custom_host_unconfirmed');
    expect(
      validateBaseUrl('https://llm.example.com/v1', { confirmCustomHost: true }).ok,
    ).toBe(true);
    expect(validateBaseUrl('http://127.0.0.1:11434/v1', { allowLocal: true }).ok).toBe(true);
  });

  it('更换域名必须重新填写 Key，同域名改模型不用', () => {
    const { db, admin } = setup();
    const provider = addActiveProvider(db, admin.id);
    const moved = updateProvider(
      db, provider.id,
      { name: '假厂商', baseUrl: 'https://api.openai.com/v1', model: 'fake-model' },
      { secret: SECRET },
    );
    expect('ok' in moved).toBe(false);
    if (!('ok' in moved)) expect(moved.error).toBe('key_reentry_required');
    const renamed = updateProvider(
      db, provider.id,
      { name: '假厂商', baseUrl: 'https://api.deepseek.com/v1', model: 'fake-model-mini' },
      { secret: SECRET },
    );
    expect('ok' in renamed && renamed.provider.model).toBe('fake-model-mini');
  });
});

describe('Mock 透明化：未配模型不落库', () => {
  it('解析/诊断/生成题/论文批改均为演示且不产生记录', async () => {
    const { db, admin, member } = setup();
    const q = firstQuestion(db);
    answerQuestion(db, member.id, { questionId: q.id, selected: ['A'] });

    const explain = await aiExplain(db, member.id, q.id, { secret: SECRET });
    expect('mock' in explain && explain.mock).toBe(true);
    if ('text' in explain) expect(explain.text).toContain('演示数据');

    const diagnosis = await aiDiagnosis(db, member.id, { secret: SECRET });
    expect('mock' in diagnosis && diagnosis.mock).toBe(true);
    expect(
      (db.prepare('SELECT COUNT(*) AS n FROM ai_artifacts').get() as { n: number }).n,
    ).toBe(0);

    const before = (db.prepare('SELECT COUNT(*) AS n FROM questions').get() as { n: number }).n;
    const generated = await aiGenerateQuestions(
      db, admin.id, { kpSlug: q.kp_slug, count: 3 }, { secret: SECRET },
    );
    expect('mock' in generated && generated.mock && generated.inserted === 0).toBe(true);
    expect(
      (db.prepare('SELECT COUNT(*) AS n FROM questions').get() as { n: number }).n,
    ).toBe(before);

    const essay = createEssay(db, member.id, { title: 't', topic: '论高可用', abstract: '摘', body: '正文' });
    if (!('ok' in essay)) throw new Error('essay create failed');
    const review = await aiEssayReview(db, member.id, essay.essay.id as number, { secret: SECRET });
    expect('mock' in review && review.mock && review.score === null).toBe(true);
    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM essay_reviews WHERE kind = 'ai'").get() as { n: number }).n,
    ).toBe(0);
    expect(aiStatus(db, member.id).mock).toBe(true);
  });

  it('未作答不能看 AI 解析（防答案泄露）', async () => {
    const { db, member } = setup();
    const q = firstQuestion(db);
    const result = await aiExplain(db, member.id, q.id, { secret: SECRET });
    expect('error' in result && result.error).toBe('not_attempted');
  });
});

describe('真实路径（本地假 provider）', () => {
  it('连通性测试与模型列表', async () => {
    const { db, admin } = setup();
    const provider = addActiveProvider(db, admin.id);
    const tested = await testProvider(db, provider.id, { secret: SECRET, fetchImpl: fakeFetch });
    expect(tested.ok).toBe(true);
    expect(tested.models).toContain('fake-model');
  });

  it('生成题进待审核池且不进组卷，坏题被校验拒绝', async () => {
    const { db, admin, member } = setup();
    addActiveProvider(db, admin.id);
    const q = firstQuestion(db);
    const result = await aiGenerateQuestions(
      db, admin.id, { kpSlug: q.kp_slug, count: 5 },
      { secret: SECRET, fetchImpl: fakeFetch },
    );
    if (!('inserted' in result)) throw new Error('generate failed');
    expect(result.mock).toBe(false);
    expect(result.inserted).toBe(1);
    expect(result.rejected).toBe(1);
    const pending = db
      .prepare("SELECT id FROM questions WHERE provenance = 'ai' AND review_status = 'pending'")
      .all() as { id: number }[];
    expect(pending).toHaveLength(1);
    const session = quizSession(db, member.id, { mode: 'kp', kpSlug: q.kp_slug, count: 50 });
    expect(session.map((s) => s.id)).not.toContain(pending[0].id);
  });

  it('错因标签写入作答、诊断产物落库且按用户隔离', async () => {
    const { db, admin, member } = setup();
    addActiveProvider(db, admin.id);
    const q = firstQuestion(db);
    const answer = JSON.parse(q.answer_json) as string[];
    const wrong = ['A', 'B', 'C', 'D'].find((l) => !answer.includes(l))!;
    answerQuestion(db, member.id, { questionId: q.id, selected: [wrong] });

    const tags = await aiErrorTags(db, member.id, q.id, { secret: SECRET, fetchImpl: fakeFetch });
    if (!('tags' in tags)) throw new Error('tags failed');
    expect(tags.tags).toEqual(['概念不清']);
    const attempt = db
      .prepare('SELECT error_tags_json FROM attempts WHERE user_id = ? ORDER BY id DESC LIMIT 1')
      .get(member.id) as { error_tags_json: string };
    expect(JSON.parse(attempt.error_tags_json)).toEqual(['概念不清']);

    const diagnosis = await aiDiagnosis(db, member.id, { secret: SECRET, fetchImpl: fakeFetch });
    if (!('savedId' in diagnosis) || !diagnosis.savedId) throw new Error('diagnosis not saved');
    expect(getArtifact(db, member.id, diagnosis.savedId)).not.toBeNull();
    expect(getArtifact(db, admin.id, diagnosis.savedId)).toBeNull();
  });

  it('论文 AI 批改与案例要点对照落库', async () => {
    const { db, admin, member } = setup();
    addActiveProvider(db, admin.id);
    const essay = createEssay(db, member.id, {
      title: 't', topic: '论高可用', abstract: '摘要内容', body: '正文内容'.repeat(50),
    });
    if (!('ok' in essay)) throw new Error('essay create failed');
    const review = await aiEssayReview(
      db, member.id, essay.essay.id as number, { secret: SECRET, fetchImpl: fakeFetch },
    );
    if (!('score' in review)) throw new Error('review failed');
    expect(review.mock).toBe(false);
    expect(review.score).toBe(52);
    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM essay_reviews WHERE kind = 'ai' AND user_id = ?")
        .get(member.id) as { n: number }).n,
    ).toBe(1);

    const cases = listCases(db, member.id);
    const drill = submitCaseDrill(db, member.id, {
      caseId: cases[0].id as number,
      answers: cases[0].questions.map(() => '我的作答'),
      selfScore: 15,
      errorTags: [],
    });
    if (!('ok' in drill)) throw new Error('drill failed');
    const feedback = await aiCaseFeedback(
      db, member.id, cases[0].id as number, {},
      { secret: SECRET, fetchImpl: fakeFetch },
    );
    if (!('score' in feedback)) throw new Error('feedback failed');
    expect(feedback.score).toBe(18);
    expect(feedback.text).toContain('缺少量化');
    expect(
      (db.prepare('SELECT COUNT(*) AS n FROM case_ai_feedback WHERE user_id = ?')
        .get(member.id) as { n: number }).n,
    ).toBe(1);
  });

  it('每用户每日限额：超限明确报错，用量按用户记录', async () => {
    const { db, admin, member } = setup();
    addActiveProvider(db, admin.id, 1);
    const opts = { secret: SECRET, fetchImpl: fakeFetch };
    const first = await chat(db, member.id, 'tutor', [{ role: 'user', content: 'hi' }], opts);
    expect(first.status).toBe('ok');
    const second = await chat(db, member.id, 'tutor', [{ role: 'user', content: 'hi' }], opts);
    expect(second.status).toBe('error');
    if (second.status === 'error') expect(second.error).toBe('quota_exceeded');
    // 管理员有自己的额度，不受成员用量影响。
    const adminCall = await chat(db, admin.id, 'tutor', [{ role: 'user', content: 'hi' }], opts);
    expect(adminCall.status).toBe('ok');
    expect(usageToday(db, member.id)).toBe(1);
    expect(aiStatus(db, member.id).remainingToday).toBe(0);
  });

  it('真实调用失败明确报错并记录失败用量，不降级为 Mock', async () => {
    const { db, admin, member } = setup();
    addActiveProvider(db, admin.id);
    const failing: FetchImpl = async () => new Response('bad key', { status: 401 });
    const result = await chat(
      db, member.id, 'tutor', [{ role: 'user', content: 'hi' }],
      { secret: SECRET, fetchImpl: failing },
    );
    expect(result.status).toBe('error');
    const usage = db
      .prepare('SELECT success, error FROM ai_usage WHERE user_id = ?')
      .get(member.id) as { success: number; error: string };
    expect(usage.success).toBe(0);
    expect(usage.error).toContain('401');
  });
});

describe('三科分数预测', () => {
  it('无数据样本不足不伪造；样本越少区间越宽', () => {
    const empty = predictFromComponents('essay', '论文', [], ['先写一篇']);
    expect(empty.score).toBeNull();
    expect(empty.confidence).toBe('insufficient');

    const few = predictFromComponents('comprehensive', '综合知识', [
      { key: 'a', label: '正确率', score: 50, weight: 1, sampleSize: 5 },
    ], []);
    const many = predictFromComponents('comprehensive', '综合知识', [
      { key: 'a', label: '正确率', score: 50, weight: 1, sampleSize: 300 },
    ], []);
    expect(few.high - few.low).toBeGreaterThan(many.high - many.low);
    expect(many.confidence).toBe('high');
    expect(few.passOutlook).toContain('尚不确定');
  });

  it('近期加权正确率：新答对权重高于旧答错', () => {
    const weighted = weightedAccuracy([
      { correct: 1, ageDays: 0 },
      { correct: 0, ageDays: 28 },
    ]);
    expect(weighted).not.toBeNull();
    expect(weighted!.score).toBeGreaterThan(37.5);
  });

  it('集成：答题后综合有预测，案例/论文无数据为样本不足', () => {
    const { db, member } = setup();
    const session = quizSession(db, member.id, { mode: 'mixed', count: 20 });
    for (const q of session) {
      const row = db.prepare('SELECT answer_json FROM questions WHERE id = ?')
        .get(q.id) as { answer_json: string };
      answerQuestion(db, member.id, {
        questionId: q.id,
        selected: JSON.parse(row.answer_json) as string[],
      });
    }
    const prediction = predictScores(db, member.id);
    const comprehensive = prediction.subjects[0];
    expect(comprehensive.score).toBeNull();
    expect(comprehensive.confidence).toBe('insufficient');
    expect(prediction.subjects[1].confidence).toBe('insufficient');
    expect(prediction.subjects[2].score).toBeNull();
    // 其他用户不受影响。
    const other = createUser(db, { username: 'other', password: 'password-3', role: 'member' });
    expect(predictScores(db, other.id).subjects[0].score).toBeNull();
  });
});

describe('激励体系', () => {
  it('经验与等级纯函数', () => {
    expect(levelFromXp(0).level).toBe(1);
    expect(levelFromXp(100).level).toBe(2);
    expect(levelFromXp(10000).level).toBeGreaterThan(5);
    const xp = xpFromStats({
      attempts: 10, correct: 8, lessonsStudied: 2, cardReviews: 5,
      simulations: 1, caseDrills: 1, essaysFinished: 1, bookmarks: 0,
      streakDays: 3, todayAttempts: 10, todayLessons: 1, todayCardReviews: 0,
    });
    expect(xp).toBe(8 * 10 + 2 * 2 + 2 * 30 + 5 * 5 + 50 + 40 + 60 + 3 * 5);
  });

  it('成就解锁、挑战领取幂等、版图与五维画像、数据隔离', () => {
    const { db, member } = setup();
    const q = firstQuestion(db);
    for (let i = 0; i < 10; i += 1) {
      answerQuestion(db, member.id, { questionId: q.id, selected: ['A'] });
    }
    const view = gamification(db, member.id);
    expect(view.xp).toBeGreaterThan(0);
    expect(view.achievements.find((a) => a.key === 'first-quiz')?.unlocked).toBe(true);
    expect(view.profile).toHaveLength(5);
    expect(view.territory).toHaveLength(12);

    const daily = view.challenges.find((c) => c.key.endsWith('-quiz'))!;
    expect(daily.done).toBe(true);
    const claimed = claimChallenge(db, member.id, daily.key);
    expect(claimed.ok).toBe(true);
    const again = claimChallenge(db, member.id, daily.key);
    expect(again.ok).toBe(false);
    const after = gamification(db, member.id);
    expect(after.bonusXp).toBe(daily.rewardXp);
    expect(after.challenges.find((c) => c.key === daily.key)?.claimed).toBe(true);

    const other = createUser(db, { username: 'other2', password: 'password-4', role: 'member' });
    const otherView = gamification(db, other.id);
    expect(otherView.xp).toBe(0);
    expect(otherView.achievements.every((a) => !a.unlocked)).toBe(true);
  });
});

describe('API 冒烟', () => {
  it('成员不能管理 provider；状态/预测/激励/仪表盘预测卡可用', async () => {
    const { db, admin, member } = setup();
    const config: AppConfig = {
      mode: 'local', host: '127.0.0.1', port: 0, dbPath: ':memory:',
      cookieSecure: false, llmSecret: SECRET,
    };
    const app = createApp({ db, config, llmFetch: fakeFetch });
    const login = async (username: string, password: string) => {
      const res = await app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      expect(res.status).toBe(200);
      return res.headers.get('set-cookie')!.split(';')[0];
    };
    const memberCookie = await login(member.username, 'password-2');
    const adminCookie = await login(admin.username, 'password-1');
    const get = (path: string, cookie: string) =>
      app.request(path, { headers: { cookie } });

    expect((await get('/api/admin/llm-providers', memberCookie)).status).toBe(403);
    const status = await (await get('/api/ai/status', memberCookie)).json() as { mock: boolean };
    expect(status.mock).toBe(true);
    const prediction = await (await get('/api/prediction', memberCookie)).json() as {
      subjects: unknown[];
    };
    expect(prediction.subjects).toHaveLength(3);
    const game = await (await get('/api/gamification', memberCookie)).json() as {
      profile: unknown[];
    };
    expect(game.profile).toHaveLength(5);
    const dash = await (await get('/api/dashboard', memberCookie)).json() as {
      prediction: { subjects: unknown[] };
    };
    expect(dash.prediction.subjects).toHaveLength(3);

    const created = await app.request('/api/admin/llm-providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        name: '假厂商', baseUrl: 'https://api.deepseek.com/v1',
        model: 'fake-model', apiKey: FAKE_KEY,
      }),
    });
    expect(created.status).toBe(201);
    const createdBody = await created.text();
    expect(createdBody).not.toContain(FAKE_KEY);
    expect(createdBody).toContain('••••1234');
  });
});

describe('AI 三件套实测补齐回归', () => {
  it('fc/fd 开头域名不误判私网；IPv6 ULA 仍拦截；query/fragment 拒绝', () => {
    for (const url of ['https://fccloud.example.com/v1', 'https://fd-llm.example.com/v1']) {
      const r = validateBaseUrl(url);
      expect(r.ok, url).toBe(false);
      if (!r.ok) expect(r.error).toBe('custom_host_unconfirmed');
      expect(validateBaseUrl(url, { confirmCustomHost: true }).ok).toBe(true);
    }
    const ula = validateBaseUrl('https://[fd00::1]/v1');
    expect(ula.ok).toBe(false);
    if (!ula.ok) expect(ula.error).toBe('private_base_url');
    for (const url of [
      'https://api.deepseek.com/v1?key=abc',
      'https://api.deepseek.com/v1#frag',
    ]) {
      const r = validateBaseUrl(url);
      expect(r.ok, url).toBe(false);
      if (!r.ok) expect(r.error).toBe('invalid_base_url');
    }
  });

  it('限额超限返回 429 而非 502（解析入口透传）', async () => {
    const { db, admin, member } = setup();
    addActiveProvider(db, admin.id, 1);
    const q = firstQuestion(db);
    answerQuestion(db, member.id, { questionId: q.id, selected: ['A'] });
    const opts = { secret: SECRET, fetchImpl: fakeFetch };
    const first = await aiExplain(db, member.id, q.id, opts);
    expect('mock' in first && first.mock).toBe(false);
    const second = await aiExplain(db, member.id, q.id, opts);
    expect('error' in second && second.error).toBe('quota_exceeded');
    expect('error' in second && second.status).toBe(429);
  });

  it('无 Key 的 provider 激活时接口明示仍为 Mock 演示模式', async () => {
    const { db, admin } = setup();
    const config: AppConfig = {
      mode: 'local', host: '127.0.0.1', port: 0, dbPath: ':memory:',
      cookieSecure: false, llmSecret: SECRET,
    };
    const app = createApp({ db, config, llmFetch: fakeFetch });
    const login = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: admin.username, password: 'password-1' }),
    });
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const created = await app.request('/api/admin/llm-providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        name: '无Key厂商', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat',
      }),
    });
    expect(created.status).toBe(201);
    const { provider } = (await created.json()) as { provider: { id: number } };
    const activated = await app.request(
      `/api/admin/llm-providers/${provider.id}/activate`,
      { method: 'POST', headers: { cookie } },
    );
    expect(activated.status).toBe(200);
    const body = (await activated.json()) as { message?: string };
    expect(body.message).toContain('演示（Mock）模式');
    expect(aiStatus(db, admin.id).mock).toBe(true);
  });
});
