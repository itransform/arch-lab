// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import {
  addQuestionsToPaper,
  applyProgressImport,
  bankStats,
  createBankQuestion,
  createPaper,
  deleteBankQuestion,
  deletePaper,
  editBankQuestion,
  exportProgress,
  importQuestions,
  listBankQuestions,
  listOpenFlags,
  parseJsonQuestions,
  parsePdfQuestions,
  parseTextQuestions,
  previewProgressImport,
  removeQuestionFromPaper,
  resolveDispute,
  reviewQuestion,
  type ImportChannel,
  type Provenance,
  type RawQuestion,
} from '../domain/bank.js';
import type { User } from '../domain/users.js';

type Variables = { user: User };
type Middleware = (
  c: Context<{ Variables: Variables }>,
  next: () => Promise<void>,
) => Promise<Response | void>;

const provenanceSchema = z.enum(['past_exam', 'import', 'ai', 'manual']);
const rawQuestionSchema = z
  .object({
    stem: z.string().max(20000).optional(),
    options: z.union([z.array(z.string().max(2000)), z.record(z.string(), z.string())]).optional(),
    answer: z.union([z.string().max(32), z.array(z.string().max(2))]).optional(),
    explanation: z.string().max(20000).optional(),
    subject: z.string().max(32).optional(),
    qtype: z.string().max(32).optional(),
    kpSlug: z.string().max(64).nullable().optional(),
    examYear: z.number().int().nullable().optional(),
    examSession: z.enum(['spring', 'autumn']).nullable().optional(),
    imageRef: z.string().max(500).optional(),
    sourceNote: z.string().max(500).optional(),
    provenance: z.string().max(32).optional(),
  })
  .passthrough();

/** M4 题库与审核路由：导入/审核/题库管理仅 admin，进度导出导入按用户。 */
export function registerBankRoutes(
  app: Hono<{ Variables: Variables }>,
  db: Db,
  requireUser: Middleware,
  requireAdmin: Middleware,
): void {
  // ---------- 导入 ----------
  app.post('/api/admin/import', requireAdmin, async (c) => {
    const schema = z.object({
      channel: z.enum(['markdown', 'json', 'batch']),
      content: z.string().min(1).max(5_000_000),
      filename: z.string().max(200).optional(),
      provenance: provenanceSchema.default('import'),
      defaultKpSlug: z.string().max(64).nullable().optional(),
      paperId: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    let rawList: RawQuestion[];
    try {
      rawList =
        parsed.data.channel === 'json'
          ? parseJsonQuestions(parsed.data.content)
          : parseTextQuestions(parsed.data.content);
    } catch (err) {
      return c.json(
        { error: 'parse_failed', message: err instanceof Error ? err.message : '解析失败' },
        400,
      );
    }
    if (rawList.length === 0) return c.json({ error: 'no_questions_found' }, 400);
    const report = importQuestions(db, c.get('user').id, {
      channel: parsed.data.channel as ImportChannel,
      filename: parsed.data.filename,
      provenance: parsed.data.provenance as Provenance,
      rawList,
      defaultKpSlug: parsed.data.defaultKpSlug ?? null,
      paperId: parsed.data.paperId ?? null,
    });
    return c.json({ report }, 201);
  });

  app.post('/api/admin/import/pdf', requireAdmin, async (c) => {
    const schema = z.object({
      filename: z.string().max(200).optional(),
      dataBase64: z.string().min(1).max(20_000_000),
      provenance: provenanceSchema.default('past_exam'),
      defaultKpSlug: z.string().max(64).nullable().optional(),
      paperId: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    let rawList: RawQuestion[];
    try {
      const bytes = new Uint8Array(Buffer.from(parsed.data.dataBase64, 'base64'));
      rawList = await parsePdfQuestions(bytes);
    } catch (err) {
      return c.json(
        { error: 'parse_failed', message: err instanceof Error ? err.message : 'PDF 解析失败' },
        400,
      );
    }
    if (rawList.length === 0) return c.json({ error: 'no_questions_found' }, 400);
    const report = importQuestions(db, c.get('user').id, {
      channel: 'pdf',
      filename: parsed.data.filename,
      provenance: parsed.data.provenance as Provenance,
      rawList,
      defaultKpSlug: parsed.data.defaultKpSlug ?? null,
      paperId: parsed.data.paperId ?? null,
    });
    return c.json({ report }, 201);
  });

  // ---------- 题库管理 ----------
  app.get('/api/admin/bank/stats', requireAdmin, (c) => c.json(bankStats(db)));

  app.get('/api/admin/bank/questions', requireAdmin, (c) => {
    const schema = z.object({
      q: z.string().max(200).optional(),
      domainSlug: z.string().max(64).optional(),
      kpSlug: z.string().max(64).optional(),
      provenance: z.string().max(32).optional(),
      status: z.enum(['pending', 'approved', 'rejected', 'disputed']).optional(),
      subject: z.string().max(32).optional(),
      limit: z.coerce.number().int().min(1).max(200).optional(),
      offset: z.coerce.number().int().min(0).optional(),
    });
    const parsed = schema.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    return c.json(listBankQuestions(db, parsed.data));
  });

  app.post('/api/admin/bank/questions', requireAdmin, async (c) => {
    const parsed = rawQuestionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const result = createBankQuestion(db, c.get('user').id, parsed.data as RawQuestion & { provenance?: string });
    if (!result.ok) return c.json({ error: 'validation_failed', message: result.reason }, 400);
    return c.json({ question: result.question }, 201);
  });

  app.patch('/api/admin/bank/questions/:id', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const parsed = rawQuestionSchema.partial().safeParse(await c.req.json().catch(() => null));
    if (!Number.isInteger(id) || !parsed.success) {
      return c.json({ error: 'invalid_input' }, 400);
    }
    const result = editBankQuestion(db, id, parsed.data as Partial<RawQuestion>);
    if (!result.ok) return c.json({ error: 'validation_failed', message: result.reason }, 400);
    return c.json({ question: result.question });
  });

  app.delete('/api/admin/bank/questions/:id', requireAdmin, (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || !deleteBankQuestion(db, id)) {
      return c.json({ error: 'not_found' }, 404);
    }
    return c.json({ ok: true });
  });

  // ---------- 审核区与存疑复核 ----------
  app.get('/api/admin/review/queue', requireAdmin, (c) => {
    const pending = listBankQuestions(db, { status: 'pending', limit: 100 });
    const disputed = listBankQuestions(db, { status: 'disputed', limit: 100 });
    return c.json({ pending, disputed, flags: listOpenFlags(db) });
  });

  app.post('/api/admin/review/:id', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const schema = z.object({ decision: z.enum(['approve', 'reject']) });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!Number.isInteger(id) || !parsed.success) {
      return c.json({ error: 'invalid_input' }, 400);
    }
    const question = reviewQuestion(db, id, parsed.data.decision);
    if (!question) return c.json({ error: 'not_found' }, 404);
    return c.json({ question });
  });

  app.post('/api/admin/review/:id/resolve-dispute', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const schema = z.object({
      decision: z.enum(['approve', 'reject']),
      note: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!Number.isInteger(id) || !parsed.success) {
      return c.json({ error: 'invalid_input' }, 400);
    }
    const question = resolveDispute(
      db,
      c.get('user').id,
      id,
      parsed.data.decision,
      parsed.data.note ?? '',
    );
    if (!question) return c.json({ error: 'not_found' }, 404);
    return c.json({ question });
  });

  // ---------- 真题卷管理 ----------
  app.post('/api/admin/papers', requireAdmin, async (c) => {
    const schema = z.object({
      title: z.string().trim().min(1).max(200),
      subject: z.string().max(32).optional(),
      examYear: z.number().int().nullable().optional(),
      examSession: z.enum(['spring', 'autumn']).nullable().optional(),
      sourceNote: z.string().max(500).optional(),
      questionIds: z.array(z.number().int().positive()).max(500).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);
    const paper = createPaper(db, c.get('user').id, parsed.data) as { id: number };
    if (parsed.data.questionIds?.length) {
      addQuestionsToPaper(db, paper.id, parsed.data.questionIds);
    }
    return c.json({ paper }, 201);
  });

  app.delete('/api/admin/papers/:id', requireAdmin, (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || !deletePaper(db, id)) {
      return c.json({ error: 'not_found' }, 404);
    }
    return c.json({ ok: true });
  });

  app.post('/api/admin/papers/:id/questions', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const schema = z.object({
      questionIds: z.array(z.number().int().positive()).min(1).max(500),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!Number.isInteger(id) || !parsed.success) {
      return c.json({ error: 'invalid_input' }, 400);
    }
    const result = addQuestionsToPaper(db, id, parsed.data.questionIds);
    if (!result) return c.json({ error: 'not_found' }, 404);
    return c.json(result);
  });

  app.delete('/api/admin/papers/:id/questions/:questionId', requireAdmin, (c) => {
    const id = Number(c.req.param('id'));
    const questionId = Number(c.req.param('questionId'));
    if (
      !Number.isInteger(id) ||
      !Number.isInteger(questionId) ||
      !removeQuestionFromPaper(db, id, questionId)
    ) {
      return c.json({ error: 'not_found' }, 404);
    }
    return c.json({ ok: true });
  });

  // ---------- 个人进度导出/导入 ----------
  app.get('/api/progress/export', requireUser, (c) =>
    c.json(exportProgress(db, c.get('user').id)),
  );

  app.post('/api/progress/import/preview', requireUser, async (c) => {
    const payload = await c.req.json().catch(() => null);
    const result = previewProgressImport(db, payload);
    if (!result.ok) return c.json({ error: 'validation_failed', message: result.reason }, 400);
    return c.json(result);
  });

  app.post('/api/progress/import/apply', requireUser, async (c) => {
    const payload = await c.req.json().catch(() => null);
    const result = applyProgressImport(db, c.get('user').id, payload);
    if (!result.ok) return c.json({ error: 'validation_failed', message: result.reason }, 400);
    return c.json(result);
  });
}
