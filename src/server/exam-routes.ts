// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import {
  abandonSimulation,
  activeSimulation,
  addEssaySelfReview,
  caseDrillSummary,
  createEssay,
  createProjectCard,
  deleteEssay,
  deleteProjectCard,
  essayWordCheck,
  ESSAY_RUBRIC_DISCLAIMER,
  ESSAY_TEMPLATES,
  ESSAY_TOPIC_RUBRICS,
  ESSAY_TOPICS,
  ERROR_TAGS,
  getSimulation,
  listCases,
  listEssays,
  listPapers,
  listProjectCards,
  listSimulations,
  selfReviewCaseDrill,
  paperDetail,
  saveSimulationAnswers,
  startSimulation,
  submitCaseDrill,
  submitSimulation,
  updateEssay,
  updateProjectCard,
  type ExamError,
} from '../domain/exam.js';
import type { User } from '../domain/users.js';

type Variables = { user: User };
type RequireUser = (
  c: Context<{ Variables: Variables }>,
  next: () => Promise<void>,
) => Promise<Response | void>;

const answersSchema = z.array(
  z.object({
    itemId: z.number().int().positive(),
    selected: z.array(z.string().max(2)).max(8).optional(),
    answerText: z.string().max(20000).optional(),
    selfScore: z.number().min(0).max(75).optional(),
  }),
).max(200);

const projectCardSchema = z.object({
  title: z.string().trim().min(1).max(200),
  industry: z.string().max(200).optional(),
  scale: z.string().max(500).optional(),
  role: z.string().max(200).optional(),
  techStack: z.string().max(1000).optional(),
  highlights: z.string().max(4000).optional(),
  challenges: z.string().max(4000).optional(),
  metrics: z.string().max(2000).optional(),
});

const essaySchema = z.object({
  title: z.string().trim().min(1).max(200),
  topic: z.string().max(200).optional(),
  outline: z.string().max(8000).optional(),
  abstract: z.string().max(5000).optional(),
  body: z.string().max(30000).optional(),
  projectCardId: z.number().int().positive().nullable().optional(),
  status: z.enum(['draft', 'finished']).optional(),
});

function fail(c: Context<{ Variables: Variables }>, err: ExamError) {
  return c.json({ error: err.error }, err.status as 400 | 404 | 409);
}

/** M3 考试闭环路由：模拟三科、案例演练、论文、真题卷。 */
export function registerExamRoutes(
  app: Hono<{ Variables: Variables }>,
  db: Db,
  requireUser: RequireUser,
): void {
  // ---- 全真模拟 ----
  app.post('/api/simulations', requireUser, async (c) => {
    const schema = z.object({
      subject: z.enum(['comprehensive', 'case', 'essay']),
      essayTopic: z.string().max(200).optional(),
      durationMinutes: z.number().int().min(1).max(600).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const view = startSimulation(db, c.get('user').id, parsed.data.subject, {
      essayTopic: parsed.data.essayTopic,
      durationMinutes: parsed.data.durationMinutes,
    }) as { error?: string; simulation?: unknown };
    if (view.error) return c.json(view, view.error === 'invalid_duration' ? 400 : 409);
    return c.json({ simulation: view }, 201);
  });

  app.get('/api/simulations/active', requireUser, (c) =>
    c.json({ simulation: activeSimulation(db, c.get('user').id) }));

  app.post('/api/simulations/:id/abandon', requireUser, (c) => {
    const result = abandonSimulation(db, c.get('user').id, Number(c.req.param('id')));
    if (!('ok' in result)) return fail(c, result);
    return c.json({ ok: true });
  });

  app.get('/api/simulations', requireUser, (c) =>
    c.json({ simulations: listSimulations(db, c.get('user').id) }),
  );

  app.get('/api/simulations/:id', requireUser, (c) => {
    const view = getSimulation(db, c.get('user').id, Number(c.req.param('id')));
    if (!view) return c.json({ error: 'not_found' }, 404);
    return c.json({ simulation: view });
  });

  app.put('/api/simulations/:id/answers', requireUser, async (c) => {
    const parsed = z.object({ answers: answersSchema })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = saveSimulationAnswers(
      db, c.get('user').id, Number(c.req.param('id')), parsed.data.answers,
    );
    if (!('ok' in result)) return fail(c, result);
    return c.json({ simulation: result.view });
  });

  app.post('/api/simulations/:id/submit', requireUser, async (c) => {
    // 仅真正空请求兼容旧客户端的手动交卷；截断/畸形 JSON 必须拒绝，
    // 不能丢失 auto 与 answers 后隐式按手动交卷落账。
    let input: unknown;
    try {
      const raw = await c.req.text();
      input = raw === '' ? {} : JSON.parse(raw);
    } catch {
      return c.json({ error: 'invalid_input' }, 400);
    }
    const parsed = z.object({ answers: answersSchema.optional(), auto: z.boolean().optional() })
      .safeParse(input);
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = submitSimulation(
      db, c.get('user').id, Number(c.req.param('id')), parsed.data.answers ?? [], parsed.data.auto ?? false,
    );
    if (!('ok' in result)) return fail(c, result);
    return c.json({ simulation: result.view });
  });

  // ---- 案例演练 ----
  app.get('/api/cases', requireUser, (c) =>
    c.json({ cases: listCases(db, c.get('user').id), errorTags: ERROR_TAGS }),
  );

  app.post('/api/cases/:id/drills', requireUser, async (c) => {
    const schema = z.object({
      answers: z.array(z.string().max(8000)).max(10),
      // #112 两阶段：不带 selfScore 先提交作答看参考要点，之后 PATCH 自评；
      // 旧客户端带分一次提交行为不变。
      selfScore: z.number().min(0).max(25).optional(),
      errorTags: z.array(z.string().max(20)).max(8).optional(),
      note: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = submitCaseDrill(db, c.get('user').id, {
      caseId: Number(c.req.param('id')),
      ...parsed.data,
    });
    if (!('ok' in result)) return fail(c, result);
    return c.json(result, 201);
  });

  app.patch('/api/cases/drills/:id/self-review', requireUser, async (c) => {
    const schema = z.object({
      selfScore: z.number().min(0).max(25),
      errorTags: z.array(z.string().max(20)).max(8).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = selfReviewCaseDrill(
      db, c.get('user').id, Number(c.req.param('id')), parsed.data,
    );
    if (!('ok' in result)) return fail(c, result);
    return c.json(result);
  });

  app.get('/api/cases/summary', requireUser, (c) =>
    c.json(caseDrillSummary(db, c.get('user').id)),
  );

  // ---- 论文 ----
  // #142：保留旧字段 topics/templates 原样，新增兼容字段 topicRubrics
  // （与 topics 同序；9 主题 status=pending 标待补充）与 rubricDisclaimer。
  // 仅练习辅助数据，不进模拟考判分、不泄漏考试模式数据。
  app.get('/api/essays/meta', requireUser, (c) =>
    c.json({
      topics: ESSAY_TOPICS,
      templates: ESSAY_TEMPLATES,
      topicRubrics: ESSAY_TOPIC_RUBRICS,
      rubricDisclaimer: ESSAY_RUBRIC_DISCLAIMER,
    }),
  );

  app.post('/api/essays/word-check', requireUser, async (c) => {
    const schema = z.object({
      abstract: z.string().max(5000).default(''),
      body: z.string().max(30000).default(''),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    return c.json(essayWordCheck(parsed.data.abstract, parsed.data.body));
  });

  app.get('/api/project-cards', requireUser, (c) =>
    c.json({ cards: listProjectCards(db, c.get('user').id) }),
  );
  app.post('/api/project-cards', requireUser, async (c) => {
    const parsed = projectCardSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    return c.json({ card: createProjectCard(db, c.get('user').id, parsed.data) }, 201);
  });
  app.put('/api/project-cards/:id', requireUser, async (c) => {
    const parsed = projectCardSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const card = updateProjectCard(db, c.get('user').id, Number(c.req.param('id')), parsed.data);
    if (!card) return c.json({ error: 'not_found' }, 404);
    return c.json({ card });
  });
  app.delete('/api/project-cards/:id', requireUser, (c) => {
    const ok = deleteProjectCard(db, c.get('user').id, Number(c.req.param('id')));
    if (!ok) return c.json({ error: 'not_found' }, 404);
    return c.json({ ok: true });
  });

  app.get('/api/essays', requireUser, (c) =>
    c.json({ essays: listEssays(db, c.get('user').id) }),
  );
  app.post('/api/essays', requireUser, async (c) => {
    const parsed = essaySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = createEssay(db, c.get('user').id, parsed.data);
    if (!('ok' in result)) return fail(c, result);
    return c.json({ essay: result.essay }, 201);
  });
  app.put('/api/essays/:id', requireUser, async (c) => {
    const parsed = essaySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = updateEssay(db, c.get('user').id, Number(c.req.param('id')), parsed.data);
    if (!('ok' in result)) return fail(c, result);
    return c.json({ essay: result.essay });
  });
  app.delete('/api/essays/:id', requireUser, (c) => {
    const ok = deleteEssay(db, c.get('user').id, Number(c.req.param('id')));
    if (!ok) return c.json({ error: 'not_found' }, 404);
    return c.json({ ok: true });
  });
  app.post('/api/essays/:id/self-review', requireUser, async (c) => {
    const schema = z.object({
      score: z.number().min(0).max(75),
      comment: z.string().max(2000).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = addEssaySelfReview(db, c.get('user').id, Number(c.req.param('id')), parsed.data);
    if (!('ok' in result)) return fail(c, result);
    return c.json(result, 201);
  });
  // 论文 AI 批改路由在 ai-routes 注册（M5 接入真实模型，Mock 透明标注）。

  // ---- 真题卷 ----
  app.get('/api/papers', requireUser, (c) => c.json({ papers: listPapers(db) }));
  app.get('/api/papers/:id', requireUser, (c) => {
    const detail = paperDetail(db, c.get('user').id, c.req.param('id') ?? '');
    if (!detail) return c.json({ error: 'not_found' }, 404);
    return c.json({ paper: detail });
  });
}
