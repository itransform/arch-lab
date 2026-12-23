// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { contentDir } from '../content/seed.js';
import type { Db } from '../db/database.js';
import {
  answerQuestion,
  createManualCard,
  dashboard,
  dueCards,
  flagQuestion,
  knowledgePoints,
  learningPath,
  lessonDetail,
  markLessonStudied,
  quizOverview,
  quizSession,
  reviewCard,
  submitQuizBatch,
  getQuizPreference,
  setQuizPreference,
  setBookmark,
  setErrorCategory,
  ERROR_CATEGORIES,
  toggleBookmark,
  type QuizMode,
} from '../domain/learning.js';
import type { User } from '../domain/users.js';
import { predictScores } from '../domain/prediction.js';
import { knowledgeLibrary } from '../domain/knowledge-library.js';

type Variables = { user: User };
type RequireUser = (
  c: Context<{ Variables: Variables }>,
  next: () => Promise<void>,
) => Promise<Response | void>;

/** M2 核心学习闭环路由：刷题、精讲、记忆卡、仪表盘、配图。 */
export function registerLearningRoutes(
  app: Hono<{ Variables: Variables }>,
  db: Db,
  requireUser: RequireUser,
): void {
  app.get('/api/domains', requireUser, (c) => {
    const domains = db
      .prepare(
        `SELECT d.slug, d.name,
           (SELECT COUNT(*) FROM knowledge_points kp WHERE kp.domain_id = d.id) AS point_count,
           (SELECT COUNT(*) FROM questions q JOIN knowledge_points kp ON kp.id = q.kp_id
            WHERE kp.domain_id = d.id AND q.review_status = 'approved' AND q.retired = 0) AS question_count
         FROM knowledge_domains d ORDER BY d.sort_order`,
      )
      .all();
    return c.json({ domains });
  });

  app.get('/api/quiz/overview', requireUser, (c) => c.json(quizOverview(db, c.get('user').id)));

  app.get('/api/quiz/session', requireUser, (c) => {
    const schema = z.object({
      mode: z.enum(['mixed', 'domain', 'kp', 'wrong', 'bookmark', 'variant', 'retest', 'smart', 'sequence', 'random']).optional(),
      domainSlug: z.string().max(64).optional(),
      kpSlug: z.string().max(64).optional(),
      count: z.coerce.number().int().min(1).max(50).optional(),
      source: z.enum(['all', 'past', 'variant']).optional(),
    });
    const parsed = schema.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const questions = quizSession(db, c.get('user').id, {
      ...parsed.data,
      mode: parsed.data.mode as QuizMode | undefined,
    });
    return c.json({ questions });
  });

  app.post('/api/quiz/answer', requireUser, async (c) => {
    const schema = z.object({
      questionId: z.number().int().positive(),
      selected: z.array(z.string().max(2)).min(1).max(8),
      durationMs: z.number().int().min(0).max(3600000).optional(),
      source: z.enum(['practice', 'variant', 'wrong', 'bookmark']).optional(),
      clientId: z.string().min(8).max(128).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = answerQuestion(db, c.get('user').id, parsed.data);
    if (!result) return c.json({ error: 'not_found' }, 404);
    return c.json(result);
  });

  app.post('/api/quiz/batch', requireUser, async (c) => {
    const schema = z.object({
      clientId: z.string().min(8).max(128),
      answers: z.array(z.object({
        questionId: z.number().int().positive(),
        selected: z.array(z.string().max(2)).max(8),
      })).min(1).max(100),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    return c.json(submitQuizBatch(db, c.get('user').id, parsed.data));
  });

  app.get('/api/preferences/quiz-mode', requireUser, (c) =>
    c.json({ quizMode: getQuizPreference(db, c.get('user').id) }));
  app.put('/api/preferences/quiz-mode', requireUser, async (c) => {
    const parsed = z.object({ quizMode: z.enum(['exam', 'practice']) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    setQuizPreference(db, c.get('user').id, parsed.data.quizMode);
    return c.json({ quizMode: parsed.data.quizMode });
  });

  app.put('/api/questions/:id/error-category', requireUser, async (c) => {
    const id = Number(c.req.param('id'));
    const parsed = z.object({ category: z.enum(ERROR_CATEGORIES).nullable() }).safeParse(await c.req.json().catch(() => null));
    if (!Number.isInteger(id) || !parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const ok = setErrorCategory(db, c.get('user').id, id, parsed.data.category);
    if (!ok) return c.json({ error: 'not_found' }, 404);
    return c.json({ category: parsed.data.category });
  });

  app.post('/api/questions/:id/bookmark', requireUser, (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id)) return c.json({ error: 'invalid_input' }, 400);
    const bookmarked = toggleBookmark(db, c.get('user').id, id);
    if (bookmarked === null) return c.json({ error: 'not_found' }, 404);
    return c.json({ bookmarked });
  });

  // 收藏目标状态设置：弱网重试同一请求结果不变（toggle 保留兼容桌面旧调用）。
  app.put('/api/questions/:id/bookmark', requireUser, async (c) => {
    const id = Number(c.req.param('id'));
    const schema = z.object({ bookmarked: z.boolean() });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!Number.isInteger(id) || !parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const bookmarked = setBookmark(db, c.get('user').id, id, parsed.data.bookmarked);
    if (bookmarked === null) return c.json({ error: 'not_found' }, 404);
    return c.json({ bookmarked });
  });

  app.post('/api/questions/:id/flag', requireUser, async (c) => {
    const id = Number(c.req.param('id'));
    const schema = z.object({ reason: z.string().max(500).optional() });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!Number.isInteger(id) || !parsed.success) {
      return c.json({ error: 'invalid_input' }, 400);
    }
    const ok = flagQuestion(db, c.get('user').id, id, parsed.data.reason ?? '');
    if (!ok) return c.json({ error: 'not_found' }, 404);
    return c.json({ flagged: true });
  });

  app.get('/api/knowledge/map', requireUser, (c) =>
    c.json({ points: knowledgePoints(db, c.get('user').id) }),
  );

  app.get('/api/knowledge/library', requireUser, (c) => {
    if (Object.keys(c.req.query()).length > 0) return c.json({ error: 'invalid_input' }, 400);
    return c.json({ entries: knowledgeLibrary(db) });
  });

  app.get('/api/knowledge/path', requireUser, (c) =>
    c.json(learningPath(db, c.get('user').id)),
  );

  app.get('/api/lessons/:kpSlug', requireUser, (c) => {
    const lesson = lessonDetail(db, c.get('user').id, c.req.param('kpSlug') ?? '');
    if (!lesson) return c.json({ error: 'not_found' }, 404);
    return c.json({ lesson });
  });

  app.post('/api/lessons/:kpSlug/studied', requireUser, (c) => {
    const result = markLessonStudied(db, c.get('user').id, c.req.param('kpSlug') ?? '');
    if (!result) return c.json({ error: 'not_found' }, 404);
    return c.json(result);
  });

  app.get('/api/cards/due', requireUser, (c) => {
    const limit = Number(c.req.query('limit') ?? 50);
    return c.json({ cards: dueCards(db, c.get('user').id, Number.isFinite(limit) ? limit : 50) });
  });

  app.post('/api/cards', requireUser, async (c) => {
    const schema = z.object({
      front: z.string().trim().min(1).max(2000),
      back: z.string().trim().min(1).max(4000),
      kpSlug: z.string().max(64).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    return c.json({ card: createManualCard(db, c.get('user').id, parsed.data) }, 201);
  });

  app.post('/api/cards/:id/review', requireUser, async (c) => {
    const id = Number(c.req.param('id'));
    const schema = z.object({ grade: z.number().int().min(0).max(5), clientId: z.string().min(8).max(128).optional() });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!Number.isInteger(id) || !parsed.success) {
      return c.json({ error: 'invalid_input' }, 400);
    }
    const result = reviewCard(db, c.get('user').id, id, parsed.data.grade, parsed.data.clientId);
    if (!result) return c.json({ error: 'not_found' }, 404);
    return c.json(result);
  });

  app.get('/api/dashboard', requireUser, (c) =>
    c.json({
      ...dashboard(db, c.get('user').id),
      prediction: predictScores(db, c.get('user').id),
    }),
  );

  // 原创配图（content/diagrams/*.svg），登录后可访问，文件名白名单防穿越。
  app.get('/api/diagrams/:file', requireUser, (c) => {
    const file = basename(c.req.param('file') ?? '');
    if (!/^[a-z0-9-]+\.svg$/.test(file)) return c.json({ error: 'not_found' }, 404);
    try {
      const svg = readFileSync(join(contentDir(), 'diagrams', file), 'utf8');
      return c.body(svg, 200, {
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': 'private, max-age=86400',
      });
    } catch {
      return c.json({ error: 'not_found' }, 404);
    }
  });
}
