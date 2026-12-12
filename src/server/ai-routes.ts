// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import {
  activateProvider,
  aiCaseFeedback,
  aiDiagnosis,
  aiErrorTags,
  aiEssayReview,
  aiExplain,
  aiGenerateQuestions,
  aiLecture,
  aiPlan,
  aiStatus,
  aiTutor,
  createProvider,
  deleteProvider,
  fetchModels,
  getArtifact,
  isAiError,
  listArtifacts,
  listProviders,
  testProvider,
  updateProvider,
  usageSummary,
  type AiError,
  type AiOptions,
} from '../domain/ai.js';
import { claimChallenge, gamification } from '../domain/gamification.js';
import { predictScores } from '../domain/prediction.js';
import type { User } from '../domain/users.js';

type Variables = { user: User };
type Middleware = (
  c: Context<{ Variables: Variables }>,
  next: () => Promise<void>,
) => Promise<Response | void>;

/**
 * M5 路由：LLM 配置（admin）、AI 功能、分数预测、激励。
 * Mock 结果带 mock:true 明确标注且不落库；真实失败返回明确错误。
 */
export function registerAiRoutes(
  app: Hono<{ Variables: Variables }>,
  db: Db,
  requireUser: Middleware,
  requireAdmin: Middleware,
  aiOptions: AiOptions = {},
): void {
  const fail = (c: Context<{ Variables: Variables }>, e: AiError) =>
    c.json({ error: e.error, message: e.message }, e.status as 400);

  // ---- 状态与预测/激励（成员可用，按用户隔离） ----
  app.get('/api/ai/status', requireUser, (c) =>
    c.json(aiStatus(db, c.get('user').id)),
  );
  app.get('/api/prediction', requireUser, (c) =>
    c.json(predictScores(db, c.get('user').id)),
  );
  app.get('/api/gamification', requireUser, (c) =>
    c.json(gamification(db, c.get('user').id)),
  );
  app.post('/api/challenges/:key/claim', requireUser, (c) => {
    const result = claimChallenge(db, c.get('user').id, c.req.param('key') ?? '');
    if (!result.ok) {
      return c.json({ error: result.error }, result.status as 404);
    }
    return c.json({ ok: true, rewardXp: result.rewardXp });
  });

  // ---- LLM provider 管理（admin） ----
  const providerSchema = z.object({
    name: z.string().trim().min(1).max(80),
    baseUrl: z.string().trim().min(8).max(300),
    model: z.string().trim().min(1).max(120),
    apiKey: z.string().max(500).optional(),
    dailyQuota: z.number().int().min(0).max(10000).nullable().optional(),
    confirmCustomHost: z.boolean().optional(),
  });

  app.get('/api/admin/llm-providers', requireAdmin, (c) =>
    c.json({ providers: listProviders(db, aiOptions) }),
  );
  app.post('/api/admin/llm-providers', requireAdmin, async (c) => {
    const parsed = providerSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = createProvider(db, c.get('user').id, parsed.data, aiOptions);
    if (!('ok' in result)) return fail(c, result);
    return c.json({ provider: result.provider }, 201);
  });
  app.put('/api/admin/llm-providers/:id', requireAdmin, async (c) => {
    const parsed = providerSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = updateProvider(db, Number(c.req.param('id')), parsed.data, aiOptions);
    if (!('ok' in result)) return fail(c, result);
    return c.json({ provider: result.provider });
  });
  app.delete('/api/admin/llm-providers/:id', requireAdmin, (c) => {
    if (!deleteProvider(db, Number(c.req.param('id')))) {
      return c.json({ error: 'not_found' }, 404);
    }
    return c.json({ ok: true });
  });
  app.post('/api/admin/llm-providers/:id/activate', requireAdmin, (c) => {
    const id = Number(c.req.param('id'));
    if (!activateProvider(db, id)) {
      return c.json({ error: 'not_found' }, 404);
    }
    const providers = listProviders(db, aiOptions);
    const active = providers.find((p) => p.id === id);
    // 无 Key 激活后仍是 Mock 演示模式,必须明说,免得管理员以为已接入真实模型。
    const message = active && !active.hasKey
      ? `已激活「${active.name}」，但尚未填写 API Key，AI 功能仍为演示（Mock）模式，填好 Key 后才走真实模型。`
      : undefined;
    return c.json({ ok: true, providers, ...(message ? { message } : {}) });
  });
  app.post('/api/admin/llm-providers/:id/test', requireAdmin, async (c) => {
    const result = await testProvider(db, Number(c.req.param('id')), aiOptions);
    return c.json(result);
  });
  app.get('/api/admin/llm-providers/:id/models', requireAdmin, async (c) => {
    const result = await fetchModels(db, Number(c.req.param('id')), aiOptions);
    if (!('models' in result)) return fail(c, result);
    return c.json({ models: result.models });
  });
  app.get('/api/admin/llm-usage', requireAdmin, (c) => c.json(usageSummary(db)));

  // ---- AI 功能 ----
  app.post('/api/ai/explain', requireUser, async (c) => {
    const schema = z.object({ questionId: z.number().int().positive() });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = await aiExplain(db, c.get('user').id, parsed.data.questionId, aiOptions);
    if (isAiError(result)) return fail(c, result);
    return c.json(result);
  });
  app.post('/api/ai/tutor', requireUser, async (c) => {
    const schema = z.object({
      message: z.string().trim().min(1).max(4000),
      kpSlug: z.string().max(64).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = await aiTutor(db, c.get('user').id, parsed.data, aiOptions);
    if (isAiError(result)) return fail(c, result);
    return c.json(result);
  });
  app.post('/api/ai/error-tags', requireUser, async (c) => {
    const schema = z.object({ questionId: z.number().int().positive() });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = await aiErrorTags(db, c.get('user').id, parsed.data.questionId, aiOptions);
    if ('error' in result) return fail(c, result);
    return c.json(result);
  });
  app.post('/api/admin/ai/generate-questions', requireAdmin, async (c) => {
    const schema = z.object({
      kpSlug: z.string().min(1).max(64),
      count: z.number().int().min(1).max(10).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = await aiGenerateQuestions(db, c.get('user').id, parsed.data, aiOptions);
    if ('error' in result) return fail(c, result);
    return c.json(result);
  });
  app.post('/api/ai/diagnosis', requireUser, async (c) => {
    const result = await aiDiagnosis(db, c.get('user').id, aiOptions);
    if (isAiError(result)) return fail(c, result);
    return c.json(result);
  });
  app.post('/api/ai/plan', requireUser, async (c) => {
    const schema = z.object({
      days: z.number().int().min(3).max(90).optional(),
      dailyMinutes: z.number().int().min(15).max(480).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = await aiPlan(db, c.get('user').id, parsed.data, aiOptions);
    if (isAiError(result)) return fail(c, result);
    return c.json(result);
  });
  app.post('/api/ai/lecture', requireUser, async (c) => {
    const schema = z.object({
      kpSlug: z.string().max(64).optional(),
      topic: z.string().trim().max(200).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = await aiLecture(db, c.get('user').id, parsed.data, aiOptions);
    if (isAiError(result)) return fail(c, result);
    return c.json(result);
  });
  app.get('/api/ai/artifacts', requireUser, (c) => {
    const kind = c.req.query('kind');
    return c.json({
      artifacts: listArtifacts(
        db,
        c.get('user').id,
        kind && ['diagnosis', 'plan', 'lecture'].includes(kind) ? kind : undefined,
      ),
    });
  });
  app.get('/api/ai/artifacts/:id', requireUser, (c) => {
    const artifact = getArtifact(db, c.get('user').id, Number(c.req.param('id')));
    if (!artifact) return c.json({ error: 'not_found' }, 404);
    return c.json({ artifact });
  });

  // ---- 论文 AI 批改 / 案例要点对照（接 M3 占位） ----
  app.post('/api/essays/:id/ai-review', requireUser, async (c) => {
    const result = await aiEssayReview(
      db, c.get('user').id, Number(c.req.param('id')), aiOptions,
    );
    if ('error' in result) return fail(c, result);
    return c.json(result);
  });
  app.post('/api/cases/:id/ai-feedback', requireUser, async (c) => {
    const schema = z.object({ drillId: z.number().int().positive().optional() });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = await aiCaseFeedback(
      db, c.get('user').id, Number(c.req.param('id')), parsed.data, aiOptions,
    );
    if ('error' in result) return fail(c, result);
    return c.json(result);
  });
}
