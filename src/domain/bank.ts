// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db } from '../db/database.js';

/**
 * 题库与审核领域逻辑（M4）：多通道导入、完整性校验、审核流转、
 * 存疑复核闭环、题库 CRUD、真题卷管理、个人进度导出/导入。
 * 题库共享；导入与审核仅管理员（路由层把关）；进度严格按 user_id 隔离。
 */

export type ImportChannel = 'markdown' | 'json' | 'batch' | 'pdf' | 'manual';
export type Provenance = 'past_exam' | 'import' | 'ai' | 'manual' | 'variant';

export interface RawQuestion {
  stem?: unknown;
  options?: unknown;
  answer?: unknown;
  explanation?: unknown;
  subject?: unknown;
  qtype?: unknown;
  kpSlug?: unknown;
  examYear?: unknown;
  examSession?: unknown;
  imageRef?: unknown;
  sourceNote?: unknown;
}

export interface ValidQuestion {
  stem: string;
  options: string[];
  answer: string[];
  explanation: string;
  subject: string;
  qtype: string;
  kpSlug: string | null;
  examYear: number | null;
  examSession: 'spring' | 'autumn' | null;
  imageRef: string | null;
  sourceNote: string;
}

const LETTERS = 'ABCDEFGH';

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 从文件名/题干提取考试年份与上下半年；提取不到返回 null，不瞎编。 */
export function extractExamPeriod(text: string): {
  examYear: number | null;
  examSession: 'spring' | 'autumn' | null;
} {
  const yearMatch = /(20\d{2})/.exec(text);
  const examYear = yearMatch ? Number(yearMatch[1]) : null;
  let examSession: 'spring' | 'autumn' | null = null;
  if (/下半年|秋季|秋考|11\s*月|autumn|fall/i.test(text) || /20\d{2}\s*[-年]?\s*下/.test(text)) {
    examSession = 'autumn';
  } else if (
    /上半年|春季|春考|5\s*月|spring/i.test(text) ||
    /20\d{2}\s*[-年]?\s*上/.test(text)
  ) {
    examSession = 'spring';
  }
  return { examYear, examSession: examYear ? examSession : null };
}

function normalizeOptions(raw: unknown): string[] | null {
  if (Array.isArray(raw)) {
    return raw.map((o) => (typeof o === 'string' ? o.trim() : ''));
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => /^[A-Ha-h]$/.test(k))
      .sort();
    if (keys.length === 0) return null;
    // 按字母顺序补齐到最大字母，缺失位置留空，交给校验做重映射/拒绝。
    const max = Math.max(...keys.map((k) => LETTERS.indexOf(k.toUpperCase())));
    const options: string[] = [];
    for (let i = 0; i <= max; i++) {
      const value = obj[LETTERS[i]] ?? obj[LETTERS[i].toLowerCase()];
      options.push(typeof value === 'string' ? value.trim() : '');
    }
    return options;
  }
  return null;
}

function normalizeAnswer(raw: unknown): string[] | null {
  if (Array.isArray(raw)) {
    const letters = raw
      .map((a) => (typeof a === 'string' ? a.trim().toUpperCase() : ''))
      .filter(Boolean);
    return letters.length ? [...new Set(letters)] : null;
  }
  if (typeof raw === 'string') {
    const letters = raw.toUpperCase().replace(/[^A-H]/g, '').split('');
    return letters.length ? [...new Set(letters)] : null;
  }
  return null;
}

/**
 * 导入完整性校验：题干非空、选项>=2、无空选项（过滤空选项时答案字母重映射，
 * 答案指向空选项直接拒绝）、答案字母合法。
 */
export function validateQuestion(
  raw: RawQuestion,
  defaults: { examYear?: number | null; examSession?: 'spring' | 'autumn' | null } = {},
): { ok: true; question: ValidQuestion } | { ok: false; reason: string } {
  const stem = asText(raw.stem);
  if (!stem) return { ok: false, reason: '题干为空' };

  const rawOptions = normalizeOptions(raw.options);
  if (!rawOptions) return { ok: false, reason: '选项缺失或格式不正确' };
  if (rawOptions.length < 2) return { ok: false, reason: '选项少于 2 个' };
  if (rawOptions.length > 8) return { ok: false, reason: '选项多于 8 个' };

  const answer = normalizeAnswer(raw.answer);
  if (!answer) return { ok: false, reason: '答案缺失或格式不正确' };
  for (const letter of answer) {
    const idx = LETTERS.indexOf(letter);
    if (idx < 0 || idx >= rawOptions.length) {
      return { ok: false, reason: `答案 ${letter} 超出选项范围` };
    }
    if (!rawOptions[idx]) return { ok: false, reason: `答案 ${letter} 指向空选项` };
  }

  // 过滤空选项并重映射答案字母（A 空、B/C 有效时答案 B->A、C->B）。
  const remap = new Map<number, number>();
  const options: string[] = [];
  rawOptions.forEach((option, idx) => {
    if (option) {
      remap.set(idx, options.length);
      options.push(option);
    }
  });
  if (options.length < 2) return { ok: false, reason: '有效选项少于 2 个' };
  const mappedAnswer = answer
    .map((letter) => LETTERS[remap.get(LETTERS.indexOf(letter))!])
    .sort();

  const subject = ['comprehensive', 'case', 'essay'].includes(asText(raw.subject))
    ? asText(raw.subject)
    : 'comprehensive';
  const qtype =
    asText(raw.qtype) === 'multiple' || mappedAnswer.length > 1 ? 'multiple' : 'single';

  const period = extractExamPeriod(stem);
  const examYear =
    typeof raw.examYear === 'number' && raw.examYear >= 2000 && raw.examYear <= 2100
      ? raw.examYear
      : (defaults.examYear ?? period.examYear);
  const examSession =
    raw.examSession === 'spring' || raw.examSession === 'autumn'
      ? raw.examSession
      : (defaults.examSession ?? period.examSession);

  const imageRef = asText(raw.imageRef);
  return {
    ok: true,
    question: {
      stem,
      options,
      answer: mappedAnswer,
      explanation: asText(raw.explanation),
      subject,
      qtype,
      kpSlug: asText(raw.kpSlug) || null,
      examYear,
      examSession: examYear ? examSession : null,
      // 配图只接受站内相对引用或 https，防 javascript:/data: 等危险协议。
      imageRef: /^(\/api\/diagrams\/[a-z0-9-]+\.svg|https:\/\/[^\s]+)$/.test(imageRef)
        ? imageRef
        : null,
      sourceNote: asText(raw.sourceNote).slice(0, 500),
    },
  };
}

/** JSON 通道：数组或 { questions: [...] }，字段名兼容 stem/question、kpSlug/kp。 */
export function parseJsonQuestions(text: string): RawQuestion[] {
  const data = JSON.parse(text) as unknown;
  const list = Array.isArray(data)
    ? data
    : ((data as { questions?: unknown[] })?.questions ?? null);
  if (!Array.isArray(list)) throw new Error('JSON 格式不正确：需要数组或 { questions: [] }');
  return list.map((item) => {
    const o = (item ?? {}) as Record<string, unknown>;
    return {
      stem: o.stem ?? o.question ?? o.title,
      options: o.options ?? o.choices,
      answer: o.answer ?? o.correctAnswer,
      explanation: o.explanation ?? o.analysis,
      subject: o.subject,
      qtype: o.qtype ?? o.type,
      kpSlug: o.kpSlug ?? o.kp,
      examYear: o.examYear ?? o.year,
      examSession: o.examSession ?? o.session,
      imageRef: o.imageRef ?? o.image_url ?? o.imageUrl,
      sourceNote: o.sourceNote ?? o.source,
    };
  });
}

const OPTION_LINE = /^\s*(?:[-*]\s*)?([A-Ha-h])\s*[.、:：)）]\s*(.*)$/;
const ANSWER_LINE = /^\s*(?:答案|正确答案|参考答案|Answer)\s*[:：]?\s*([A-Ha-h,，、\s]+)$/i;
const EXPLANATION_LINE = /^\s*(?:解析|答案解析|说明|Explanation)\s*[:：]\s*(.*)$/i;
const KP_LINE = /^\s*(?:考点|知识点|kp)\s*[:：]\s*([a-z0-9-]+)\s*$/i;

/**
 * 文本类通道（Markdown/批量/PDF 抽取文本共用规则解析）：
 * 题块以标题行或题号行分隔，选项行 A. / A、，答案行「答案：B」，解析行「解析：…」。
 */
export function parseTextQuestions(text: string): RawQuestion[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: string[][] = [];
  let current: string[] = [];
  const isBlockStart = (line: string) =>
    /^#{1,4}\s+/.test(line) || /^\s*\d+\s*[.、)）]\s*\S/.test(line);
  for (const line of lines) {
    if (isBlockStart(line) && current.some((l) => OPTION_LINE.test(l))) {
      blocks.push(current);
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.some((l) => l.trim())) blocks.push(current);

  const questions: RawQuestion[] = [];
  for (const block of blocks) {
    const stemLines: string[] = [];
    const options: string[] = [];
    let answer = '';
    let explanation = '';
    let kpSlug: string | undefined;
    let inExplanation = false;
    for (const rawLine of block) {
      const line = rawLine.trim();
      if (!line) continue;
      const answerMatch = ANSWER_LINE.exec(line);
      if (answerMatch) {
        answer = answerMatch[1];
        inExplanation = false;
        continue;
      }
      const explanationMatch = EXPLANATION_LINE.exec(line);
      if (explanationMatch) {
        explanation = explanationMatch[1];
        inExplanation = true;
        continue;
      }
      const kpMatch = KP_LINE.exec(line);
      if (kpMatch) {
        kpSlug = kpMatch[1];
        continue;
      }
      const optionMatch = OPTION_LINE.exec(line);
      if (optionMatch && !inExplanation) {
        const idx = LETTERS.indexOf(optionMatch[1].toUpperCase());
        while (options.length < idx) options.push('');
        options[idx] = optionMatch[2].trim();
        continue;
      }
      if (inExplanation) {
        explanation = explanation ? `${explanation}\n${line}` : line;
      } else if (options.length === 0) {
        stemLines.push(line.replace(/^#{1,4}\s+/, '').replace(/^\d+\s*[.、)）]\s*/, ''));
      } else {
        // 选项续行并入最后一个选项。
        options[options.length - 1] = `${options[options.length - 1]} ${line}`.trim();
      }
    }
    if (stemLines.length === 0 && options.length === 0) continue;
    questions.push({
      stem: stemLines.join('\n'),
      options,
      answer,
      explanation,
      kpSlug,
    });
  }
  return questions;
}

/** PDF 通道：unpdf 抽取文本后走规则解析。 */
export async function parsePdfQuestions(data: Uint8Array): Promise<RawQuestion[]> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: true });
  return parseTextQuestions(text);
}

export interface ImportReport {
  batchId: number;
  total: number;
  accepted: number;
  rejected: { index: number; reason: string; stemPreview: string }[];
  questionIds: number[];
}

/**
 * 执行导入：逐题校验、落库为待审核（pending），真题/导入/AI 均不直接进组卷，
 * 管理员审核通过后才 approved。文件名中的年份/上下半年作为整批默认值。
 */
export function importQuestions(
  db: Db,
  adminId: number,
  input: {
    channel: ImportChannel;
    filename?: string;
    provenance: Provenance;
    rawList: RawQuestion[];
    defaultKpSlug?: string | null;
    paperId?: number | null;
  },
): ImportReport {
  const filename = (input.filename ?? '').slice(0, 200);
  const period = extractExamPeriod(filename);
  const rejected: ImportReport['rejected'] = [];
  const questionIds: number[] = [];

  const kpIdBySlug = (slug: string | null): number | null => {
    if (!slug) return null;
    const row = db.prepare('SELECT id FROM knowledge_points WHERE slug = ?').get(slug) as
      | { id: number }
      | undefined;
    return row?.id ?? null;
  };

  const batchId = db.transaction(() => {
    const batch = db
      .prepare(
        `INSERT INTO import_batches (created_by, channel, filename, provenance, total)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(adminId, input.channel, filename, input.provenance, input.rawList.length);
    const id = Number(batch.lastInsertRowid);
    const insert = db.prepare(
      `INSERT INTO questions
         (subject, qtype, stem, options_json, answer_json, explanation, kp_id,
          provenance, review_status, exam_year, exam_session, image_ref,
          source_note, created_by, import_batch_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`,
    );
    input.rawList.forEach((raw, index) => {
      const result = validateQuestion(raw, period);
      if (!result.ok) {
        rejected.push({
          index,
          reason: result.reason,
          stemPreview: asText(raw.stem).slice(0, 60),
        });
        return;
      }
      const q = result.question;
      const kpId = kpIdBySlug(q.kpSlug ?? input.defaultKpSlug ?? null);
      const info = insert.run(
        q.subject,
        q.qtype,
        q.stem,
        JSON.stringify(q.options),
        JSON.stringify(q.answer),
        q.explanation,
        kpId,
        input.provenance,
        q.examYear,
        q.examSession,
        q.imageRef,
        q.sourceNote || filename,
        adminId,
        id,
      );
      questionIds.push(Number(info.lastInsertRowid));
    });
    db.prepare('UPDATE import_batches SET accepted = ?, rejected = ? WHERE id = ?').run(
      questionIds.length,
      rejected.length,
      id,
    );
    if (input.paperId && questionIds.length > 0) {
      const paper = db.prepare('SELECT id FROM papers WHERE id = ?').get(input.paperId);
      if (paper) {
        const maxPos = db
          .prepare(
            'SELECT COALESCE(MAX(position), 0) AS m FROM paper_questions WHERE paper_id = ?',
          )
          .get(input.paperId) as { m: number };
        const link = db.prepare(
          `INSERT OR IGNORE INTO paper_questions (paper_id, question_id, position)
           VALUES (?, ?, ?)`,
        );
        questionIds.forEach((qid, i) => link.run(input.paperId, qid, maxPos.m + i + 1));
      }
    }
    return id;
  })();

  return {
    batchId,
    total: input.rawList.length,
    accepted: questionIds.length,
    rejected,
    questionIds,
  };
}

// ---------- 题库管理与审核 ----------

export interface BankQuestion {
  id: number;
  subject: string;
  qtype: string;
  stem: string;
  options: string[];
  answer: string[];
  explanation: string;
  kpSlug: string | null;
  kpName: string | null;
  domainSlug: string | null;
  provenance: string;
  reviewStatus: string;
  /** 停用标记（retired<>0）：与 reviewStatus 独立，展示与互斥统计时优先于审核状态。 */
  retired: boolean;
  examYear: number | null;
  examSession: string | null;
  badgeText: string;
  sourceNote: string;
  unverified: boolean;
  openFlags: number;
  createdAt: string;
}

const PROVENANCE_LABELS: Record<string, string> = {
  variant: '自编变式',
  past_exam: '真题',
  import: '导入',
  manual: '手动录入',
  ai: 'AI 生成',
};

function toBankQuestion(row: Record<string, unknown>): BankQuestion {
  const provenance = String(row.provenance);
  const reviewStatus = String(row.review_status);
  const retired = Number(row.retired ?? 0) !== 0;
  const examYear = (row.exam_year as number | null) ?? null;
  const examSession = (row.exam_session as string | null) ?? null;
  const parts = [PROVENANCE_LABELS[provenance] ?? provenance];
  if (examYear) {
    parts.push(`${examYear}${examSession === 'spring' ? '上' : examSession === 'autumn' ? '下' : ''}`);
  }
  if (row.kp_abbr) parts.push(String(row.kp_abbr));
  const unverified = reviewStatus !== 'approved';
  if (unverified) parts.push('未验证');
  // #140 停用识别与 #139 互斥统计并集：retired<>0（含 2/-1）徽标明示已停用。
  if (retired) parts.push('已停用');
  return {
    id: Number(row.id),
    subject: String(row.subject),
    qtype: String(row.qtype),
    stem: String(row.stem),
    options: JSON.parse(String(row.options_json)) as string[],
    answer: JSON.parse(String(row.answer_json)) as string[],
    explanation: String(row.explanation),
    kpSlug: (row.kp_slug as string | null) ?? null,
    kpName: (row.kp_name as string | null) ?? null,
    domainSlug: (row.domain_slug as string | null) ?? null,
    provenance,
    reviewStatus,
    retired,
    examYear,
    examSession,
    badgeText: parts.join('·'),
    sourceNote: String(row.source_note ?? ''),
    unverified,
    openFlags: Number(row.open_flags ?? 0),
    createdAt: String(row.created_at),
  };
}

const BANK_SELECT = `
  SELECT q.*, kp.slug AS kp_slug, kp.name AS kp_name, kp.abbreviation AS kp_abbr,
    d.slug AS domain_slug,
    (SELECT COUNT(*) FROM flags f WHERE f.question_id = q.id AND f.status = 'open') AS open_flags
  FROM questions q
  LEFT JOIN knowledge_points kp ON kp.id = q.kp_id
  LEFT JOIN knowledge_domains d ON d.id = kp.domain_id
`;

export function listBankQuestions(
  db: Db,
  filters: {
    q?: string;
    domainSlug?: string;
    kpSlug?: string;
    provenance?: string;
    status?: string;
    subject?: string;
    limit?: number;
    offset?: number;
  } = {},
): { questions: BankQuestion[]; total: number } {
  const where: string[] = [];
  const params: Record<string, unknown> = {};
  if (filters.q) {
    where.push('q.stem LIKE @q');
    params.q = `%${filters.q}%`;
  }
  if (filters.domainSlug) {
    where.push('d.slug = @domainSlug');
    params.domainSlug = filters.domainSlug;
  }
  if (filters.kpSlug) {
    where.push('kp.slug = @kpSlug');
    params.kpSlug = filters.kpSlug;
  }
  if (filters.provenance) {
    where.push('q.provenance = @provenance');
    params.provenance = filters.provenance;
  }
  if (filters.status) {
    where.push('q.review_status = @status');
    params.status = filters.status;
  }
  if (filters.subject) {
    where.push('q.subject = @subject');
    params.subject = filters.subject;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM questions q
         LEFT JOIN knowledge_points kp ON kp.id = q.kp_id
         LEFT JOIN knowledge_domains d ON d.id = kp.domain_id ${whereSql}`,
      )
      .get(params) as { n: number }
  ).n;
  const limit = Math.max(1, Math.min(200, filters.limit ?? 50));
  const offset = Math.max(0, filters.offset ?? 0);
  const rows = db
    .prepare(`${BANK_SELECT} ${whereSql} ORDER BY q.id DESC LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit, offset }) as Record<string, unknown>[];
  return { questions: rows.map(toBankQuestion), total };
}

/**
 * 题库统计（#139）。
 * - exclusive 为互斥口径：停用（retired<>0）优先单独计，其余按 review_status 分
 *   可练（approved 且未停用）/待审/存疑/已驳回，五类之和恒等于 total（含停用）。
 *   「可练」只表示已放行进组卷，不等于新标准最终核验。
 * - byStatus/byProvenance/byDomain 为既有全状态口径（含停用记录），保留兼容旧消费者；
 *   byStatus 按 review_status 分组，停用题仍计入其审核状态，不可与 exclusive 混加。
 * - openFlags 为未处理存疑标记数，单列展示，不参与题目总数分母。
 */
export function bankStats(db: Db) {
  const byStatus = db
    .prepare(
      'SELECT review_status AS key, COUNT(*) AS n FROM questions GROUP BY review_status',
    )
    .all() as { key: string; n: number }[];
  const byProvenance = db
    .prepare('SELECT provenance AS key, COUNT(*) AS n FROM questions GROUP BY provenance')
    .all() as { key: string; n: number }[];
  const byDomain = db
    .prepare(
      `SELECT COALESCE(d.slug, 'unassigned') AS key, COALESCE(d.name, '未归类') AS name,
              COUNT(*) AS n
       FROM questions q
       LEFT JOIN knowledge_points kp ON kp.id = q.kp_id
       LEFT JOIN knowledge_domains d ON d.id = kp.domain_id
       GROUP BY key ORDER BY n DESC`,
    )
    .all() as { key: string; name: string; n: number }[];
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN retired = 0 AND review_status = 'approved' THEN 1 ELSE 0 END), 0) AS playable,
         COALESCE(SUM(CASE WHEN retired = 0 AND review_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
         COALESCE(SUM(CASE WHEN retired = 0 AND review_status = 'disputed' THEN 1 ELSE 0 END), 0) AS disputed,
         COALESCE(SUM(CASE WHEN retired = 0 AND review_status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected,
         COALESCE(SUM(CASE WHEN retired <> 0 THEN 1 ELSE 0 END), 0) AS retired,
         COUNT(*) AS total
       FROM questions`,
    )
    .get() as {
    playable: number;
    pending: number;
    disputed: number;
    rejected: number;
    retired: number;
    total: number;
  };
  const exclusive = {
    playable: Number(row.playable),
    pending: Number(row.pending),
    disputed: Number(row.disputed),
    rejected: Number(row.rejected),
    retired: Number(row.retired),
    total: Number(row.total),
  };
  const openFlags = (
    db.prepare("SELECT COUNT(*) AS n FROM flags WHERE status = 'open'").get() as { n: number }
  ).n;
  return { byStatus, byProvenance, byDomain, openFlags, exclusive };
}

/** 管理员手动录入（含 AI 生成模拟）：manual 直接 approved，ai 默认 pending。 */
export function createBankQuestion(
  db: Db,
  adminId: number,
  raw: RawQuestion & { provenance?: string },
): { ok: true; question: BankQuestion } | { ok: false; reason: string } {
  const result = validateQuestion(raw);
  if (!result.ok) return result;
  const provenance: Provenance = raw.provenance === 'ai' ? 'ai' : 'manual';
  const q = result.question;
  const kp = q.kpSlug
    ? (db.prepare('SELECT id FROM knowledge_points WHERE slug = ?').get(q.kpSlug) as
        | { id: number }
        | undefined)
    : undefined;
  const info = db
    .prepare(
      `INSERT INTO questions
         (subject, qtype, stem, options_json, answer_json, explanation, kp_id,
          provenance, review_status, exam_year, exam_session, image_ref, source_note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      q.subject,
      q.qtype,
      q.stem,
      JSON.stringify(q.options),
      JSON.stringify(q.answer),
      q.explanation,
      kp?.id ?? null,
      provenance,
      provenance === 'ai' ? 'pending' : 'approved',
      q.examYear,
      q.examSession,
      q.imageRef,
      q.sourceNote,
      adminId,
    );
  const row = db
    .prepare(`${BANK_SELECT} WHERE q.id = ?`)
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return { ok: true, question: toBankQuestion(row) };
}

/** 最小编辑：答案/解析/年份/上下半年/考点/题干/选项，编辑后重新校验。 */
export function editBankQuestion(
  db: Db,
  id: number,
  patch: Partial<RawQuestion>,
): { ok: true; question: BankQuestion } | { ok: false; reason: string } {
  const row = db.prepare(`${BANK_SELECT} WHERE q.id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) return { ok: false, reason: '题目不存在' };
  const current = toBankQuestion(row);
  const merged: RawQuestion = {
    stem: patch.stem ?? current.stem,
    options: patch.options ?? current.options,
    answer: patch.answer ?? current.answer,
    explanation: patch.explanation ?? current.explanation,
    subject: patch.subject ?? current.subject,
    kpSlug: patch.kpSlug === undefined ? current.kpSlug : patch.kpSlug,
    examYear: patch.examYear === undefined ? current.examYear : patch.examYear,
    examSession: patch.examSession === undefined ? current.examSession : patch.examSession,
    imageRef: patch.imageRef,
    sourceNote: patch.sourceNote,
  };
  const result = validateQuestion(merged);
  if (!result.ok) return result;
  const q = result.question;
  let kpId: number | null = null;
  if (q.kpSlug) {
    const kp = db.prepare('SELECT id FROM knowledge_points WHERE slug = ?').get(q.kpSlug) as
      | { id: number }
      | undefined;
    if (!kp) return { ok: false, reason: `考点 ${q.kpSlug} 不存在` };
    kpId = kp.id;
  }
  db.prepare(
    `UPDATE questions SET stem = ?, options_json = ?, answer_json = ?, explanation = ?,
       subject = ?, qtype = ?, kp_id = ?, exam_year = ?, exam_session = ?,
       manually_edited = 1, updated_at = datetime('now') WHERE id = ?`,
  ).run(
    q.stem,
    JSON.stringify(q.options),
    JSON.stringify(q.answer),
    q.explanation,
    q.subject,
    q.qtype,
    kpId,
    q.examYear,
    q.examSession,
    id,
  );
  const updated = db.prepare(`${BANK_SELECT} WHERE q.id = ?`).get(id) as Record<
    string,
    unknown
  >;
  return { ok: true, question: toBankQuestion(updated) };
}

export function deleteBankQuestion(db: Db, id: number): boolean {
  const exists = db.prepare('SELECT id FROM questions WHERE id = ?').get(id);
  if (!exists) return false;
  db.transaction(() => {
    // 模拟考快照保留，仅断开题目引用；其余个人数据级联删除。
    db.prepare('UPDATE simulation_items SET question_id = NULL WHERE question_id = ?').run(id);
    const row = db.prepare('SELECT content_key FROM questions WHERE id = ?').get(id) as
      | { content_key: string | null } | undefined;
    if (row?.content_key) {
      db.prepare('INSERT OR IGNORE INTO content_tombstones (content_key) VALUES (?)').run(row.content_key);
    }
    db.prepare('DELETE FROM questions WHERE id = ?').run(id);
  })();
  return true;
}

/** 审核流转：approve 进组卷，reject 退出；disputed 题走存疑复核闭环。 */
export function reviewQuestion(
  db: Db,
  id: number,
  decision: 'approve' | 'reject',
): BankQuestion | null {
  const info = db
    .prepare(
      `UPDATE questions SET review_status = ?, updated_at = datetime('now')
       WHERE id = ? AND review_status IN ('pending', 'disputed', 'rejected', 'approved')`,
    )
    .run(decision === 'approve' ? 'approved' : 'rejected', id);
  if (info.changes === 0) return null;
  const row = db.prepare(`${BANK_SELECT} WHERE q.id = ?`).get(id) as Record<string, unknown>;
  return toBankQuestion(row);
}

export function listOpenFlags(db: Db) {
  return db
    .prepare(
      `SELECT f.id, f.question_id AS questionId, f.reason, f.created_at AS createdAt,
              u.username AS flaggedBy, q.stem, q.review_status AS reviewStatus
       FROM flags f
       JOIN users u ON u.id = f.user_id
       JOIN questions q ON q.id = f.question_id
       WHERE f.status = 'open' ORDER BY f.id DESC LIMIT 200`,
    )
    .all();
}

/** 存疑复核闭环：处理该题全部 open 存疑，approve 恢复组卷资格，reject 下架。 */
export function resolveDispute(
  db: Db,
  adminId: number,
  questionId: number,
  decision: 'approve' | 'reject',
  note = '',
): BankQuestion | null {
  const exists = db.prepare('SELECT id FROM questions WHERE id = ?').get(questionId);
  if (!exists) return null;
  db.transaction(() => {
    db.prepare(
      `UPDATE flags SET status = 'resolved', resolved_by = ?, resolved_at = datetime('now'),
         resolution = ? WHERE question_id = ? AND status = 'open'`,
    ).run(adminId, note.slice(0, 500) || decision, questionId);
    db.prepare(
      `UPDATE questions SET review_status = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(decision === 'approve' ? 'approved' : 'rejected', questionId);
  })();
  const row = db.prepare(`${BANK_SELECT} WHERE q.id = ?`).get(questionId) as Record<
    string,
    unknown
  >;
  return toBankQuestion(row);
}

// ---------- 真题卷管理 ----------

export function createPaper(
  db: Db,
  adminId: number,
  input: {
    title: string;
    subject?: string;
    examYear?: number | null;
    examSession?: 'spring' | 'autumn' | null;
    sourceNote?: string;
  },
) {
  const period = extractExamPeriod(input.title);
  const info = db
    .prepare(
      `INSERT INTO papers (title, subject, exam_year, exam_session, source_note, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.title.trim().slice(0, 200),
      ['comprehensive', 'case', 'essay'].includes(input.subject ?? '')
        ? input.subject
        : 'comprehensive',
      input.examYear ?? period.examYear,
      input.examSession ?? period.examSession,
      (input.sourceNote ?? '').slice(0, 500),
      adminId,
    );
  return db.prepare('SELECT * FROM papers WHERE id = ?').get(Number(info.lastInsertRowid));
}

export function deletePaper(db: Db, paperId: number): boolean {
  return db.prepare('DELETE FROM papers WHERE id = ?').run(paperId).changes > 0;
}

export function addQuestionsToPaper(
  db: Db,
  paperId: number,
  questionIds: number[],
): { added: number } | null {
  const paper = db.prepare('SELECT id FROM papers WHERE id = ?').get(paperId);
  if (!paper) return null;
  let added = 0;
  db.transaction(() => {
    const maxPos = db
      .prepare('SELECT COALESCE(MAX(position), 0) AS m FROM paper_questions WHERE paper_id = ?')
      .get(paperId) as { m: number };
    const link = db.prepare(
      'INSERT OR IGNORE INTO paper_questions (paper_id, question_id, position) VALUES (?, ?, ?)',
    );
    questionIds.forEach((qid, i) => {
      const exists = db.prepare('SELECT id FROM questions WHERE id = ?').get(qid);
      if (exists) added += link.run(paperId, qid, maxPos.m + i + 1).changes;
    });
  })();
  return { added };
}

export function removeQuestionFromPaper(
  db: Db,
  paperId: number,
  questionId: number,
): boolean {
  return (
    db
      .prepare('DELETE FROM paper_questions WHERE paper_id = ? AND question_id = ?')
      .run(paperId, questionId).changes > 0
  );
}

// ---------- 个人进度导出/导入 ----------

export interface ProgressExport {
  app: 'archlab';
  version: 1;
  exportedAt: string;
  settings: Record<string, unknown>;
  attempts: {
    stem: string;
    provenance: string;
    examYear: number | null;
    selected: string[];
    correct: boolean;
    source: string;
    createdAt: string;
  }[];
  bookmarks: { stem: string }[];
  reviewCards: Record<string, unknown>[];
  mastery: Record<string, unknown>[];
  lessonProgress: Record<string, unknown>[];
}

export function exportProgress(db: Db, userId: number): ProgressExport {
  const settings: Record<string, unknown> = {};
  for (const row of db
    .prepare('SELECT key, value_json FROM settings WHERE user_id = ?')
    .all(userId) as { key: string; value_json: string }[]) {
    settings[row.key] = JSON.parse(row.value_json);
  }
  const attempts = (
    db
      .prepare(
        `SELECT q.stem, q.provenance, q.exam_year, a.selected_json, a.correct, a.source,
                a.created_at
         FROM attempts a JOIN questions q ON q.id = a.question_id
         WHERE a.user_id = ? ORDER BY a.id`,
      )
      .all(userId) as Record<string, unknown>[]
  ).map((r) => ({
    stem: String(r.stem),
    provenance: String(r.provenance),
    examYear: (r.exam_year as number | null) ?? null,
    selected: JSON.parse(String(r.selected_json)) as string[],
    correct: r.correct === 1,
    source: String(r.source),
    createdAt: String(r.created_at),
  }));
  const bookmarks = db
    .prepare(
      `SELECT q.stem FROM bookmarks b JOIN questions q ON q.id = b.question_id
       WHERE b.user_id = ?`,
    )
    .all(userId) as { stem: string }[];
  const reviewCards = db
    .prepare(
      `SELECT c.card_key AS cardKey, c.front, c.back, c.ease, c.interval_days AS intervalDays,
              c.repetitions, c.lapses, c.next_review_at AS nextReviewAt, c.source,
              q.stem AS questionStem, kp.slug AS kpSlug
       FROM review_cards c
       LEFT JOIN questions q ON q.id = c.question_id
       LEFT JOIN knowledge_points kp ON kp.id = c.kp_id
       WHERE c.user_id = ?`,
    )
    .all(userId) as Record<string, unknown>[];
  const mastery = db
    .prepare(
      `SELECT kp.slug AS kpSlug, m.mastery, m.attempts, m.correct
       FROM kp_mastery m JOIN knowledge_points kp ON kp.id = m.kp_id WHERE m.user_id = ?`,
    )
    .all(userId) as Record<string, unknown>[];
  const lessonProgress = db
    .prepare(
      `SELECT kp.slug AS kpSlug, lp.study_count AS studyCount,
              lp.last_studied_at AS lastStudiedAt
       FROM lesson_progress lp JOIN knowledge_points kp ON kp.id = lp.kp_id
       WHERE lp.user_id = ?`,
    )
    .all(userId) as Record<string, unknown>[];
  return {
    app: 'archlab',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    attempts,
    bookmarks,
    reviewCards,
    mastery,
    lessonProgress,
  };
}

function progressCounts(payload: Partial<ProgressExport>) {
  return {
    settings: Object.keys(payload.settings ?? {}).length,
    attempts: payload.attempts?.length ?? 0,
    bookmarks: payload.bookmarks?.length ?? 0,
    reviewCards: payload.reviewCards?.length ?? 0,
    mastery: payload.mastery?.length ?? 0,
    lessonProgress: payload.lessonProgress?.length ?? 0,
  };
}

/** 进度导入校验：防清空——空文件/异常结构/零记录一律拒绝。 */
export function validateProgressPayload(
  payload: unknown,
): { ok: true; data: ProgressExport; counts: ReturnType<typeof progressCounts> } | { ok: false; reason: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, reason: '文件为空或不是 JSON 对象' };
  }
  const data = payload as Partial<ProgressExport>;
  if (data.app !== 'archlab' || data.version !== 1) {
    return { ok: false, reason: '不是 ArchLab 进度文件（app/version 不匹配）' };
  }
  for (const key of ['attempts', 'bookmarks', 'reviewCards', 'mastery', 'lessonProgress'] as const) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      return { ok: false, reason: `字段 ${key} 格式不正确` };
    }
  }
  const counts = progressCounts(data);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total === 0) return { ok: false, reason: '进度文件没有任何记录，已拒绝以防清空现有进度' };
  return {
    ok: true,
    data: {
      app: 'archlab',
      version: 1,
      exportedAt: data.exportedAt ?? '',
      settings: data.settings ?? {},
      attempts: data.attempts ?? [],
      bookmarks: data.bookmarks ?? [],
      reviewCards: data.reviewCards ?? [],
      mastery: data.mastery ?? [],
      lessonProgress: data.lessonProgress ?? [],
    },
    counts,
  };
}

export function previewProgressImport(db: Db, payload: unknown) {
  const validated = validateProgressPayload(payload);
  if (!validated.ok) return validated;
  const stems = new Set(
    (db.prepare('SELECT stem FROM questions').all() as { stem: string }[]).map((r) => r.stem),
  );
  const unmatchedAttempts = validated.data.attempts.filter((a) => !stems.has(a.stem)).length;
  return { ok: true as const, counts: validated.counts, unmatchedAttempts };
}

/**
 * 应用进度导入：只合并、不删除（防清空）；导入前把当前进度备份到 progress_backups。
 * 题目按题干匹配，匹配不到的记录跳过并计数。
 */
export function applyProgressImport(db: Db, userId: number, payload: unknown) {
  const validated = validateProgressPayload(payload);
  if (!validated.ok) return validated;
  const data = validated.data;

  const questionIdByStem = new Map<string, number>();
  for (const row of db.prepare('SELECT id, stem FROM questions').all() as {
    id: number;
    stem: string;
  }[]) {
    if (!questionIdByStem.has(row.stem)) questionIdByStem.set(row.stem, row.id);
  }
  const kpIdBySlug = new Map<string, number>();
  for (const row of db.prepare('SELECT id, slug FROM knowledge_points').all() as {
    id: number;
    slug: string;
  }[]) {
    kpIdBySlug.set(row.slug, row.id);
  }

  const applied = { settings: 0, attempts: 0, bookmarks: 0, reviewCards: 0, mastery: 0, lessonProgress: 0, skipped: 0 };
  let backupId = 0;
  db.transaction(() => {
    const backup = db
      .prepare('INSERT INTO progress_backups (user_id, reason, payload_json) VALUES (?, ?, ?)')
      .run(userId, 'pre-import', JSON.stringify(exportProgress(db, userId)));
    backupId = Number(backup.lastInsertRowid);

    const upsertSetting = db.prepare(
      `INSERT INTO settings (user_id, key, value_json) VALUES (?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value_json = excluded.value_json,
         updated_at = datetime('now')`,
    );
    for (const [key, value] of Object.entries(data.settings)) {
      upsertSetting.run(userId, key.slice(0, 64), JSON.stringify(value));
      applied.settings++;
    }

    const attemptExists = db.prepare(
      `SELECT 1 FROM attempts WHERE user_id = ? AND question_id = ? AND created_at = ?
       AND selected_json = ?`,
    );
    const insertAttempt = db.prepare(
      `INSERT INTO attempts (user_id, question_id, selected_json, correct, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const attempt of data.attempts) {
      const qid = questionIdByStem.get(attempt.stem);
      if (!qid) {
        applied.skipped++;
        continue;
      }
      const selectedJson = JSON.stringify(attempt.selected ?? []);
      if (attemptExists.get(userId, qid, attempt.createdAt, selectedJson)) continue;
      insertAttempt.run(
        userId,
        qid,
        selectedJson,
        attempt.correct ? 1 : 0,
        attempt.source || 'import',
        attempt.createdAt || new Date().toISOString(),
      );
      applied.attempts++;
    }

    const insertBookmark = db.prepare(
      'INSERT OR IGNORE INTO bookmarks (user_id, question_id) VALUES (?, ?)',
    );
    for (const bookmark of data.bookmarks) {
      const qid = questionIdByStem.get(bookmark.stem);
      if (!qid) {
        applied.skipped++;
        continue;
      }
      applied.bookmarks += insertBookmark.run(userId, qid).changes;
    }

    const upsertCard = db.prepare(
      `INSERT INTO review_cards
         (user_id, question_id, kp_id, card_key, front, back, ease, interval_days,
          repetitions, lapses, next_review_at, source)
       VALUES (@userId, @questionId, @kpId, @cardKey, @front, @back, @ease, @intervalDays,
               @repetitions, @lapses, @nextReviewAt, @source)
       ON CONFLICT(user_id, question_id) WHERE question_id IS NOT NULL DO UPDATE SET
         ease = excluded.ease, interval_days = excluded.interval_days,
         repetitions = excluded.repetitions, lapses = excluded.lapses,
         next_review_at = excluded.next_review_at`,
    );
    for (const card of data.reviewCards) {
      const qid = card.questionStem ? questionIdByStem.get(String(card.questionStem)) : undefined;
      if (card.questionStem && !qid) {
        applied.skipped++;
        continue;
      }
      upsertCard.run({
        userId,
        questionId: qid ?? null,
        kpId: card.kpSlug ? (kpIdBySlug.get(String(card.kpSlug)) ?? null) : null,
        cardKey: (card.cardKey as string | null) ?? null,
        front: String(card.front ?? ''),
        back: String(card.back ?? ''),
        ease: Number(card.ease ?? 2.5),
        intervalDays: Number(card.intervalDays ?? 0),
        repetitions: Number(card.repetitions ?? 0),
        lapses: Number(card.lapses ?? 0),
        nextReviewAt: String(card.nextReviewAt ?? new Date().toISOString()),
        source: String(card.source ?? 'import'),
      });
      applied.reviewCards++;
    }

    const upsertMastery = db.prepare(
      `INSERT INTO kp_mastery (user_id, kp_id, mastery, attempts, correct)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, kp_id) DO UPDATE SET
         mastery = MAX(kp_mastery.mastery, excluded.mastery),
         attempts = MAX(kp_mastery.attempts, excluded.attempts),
         correct = MAX(kp_mastery.correct, excluded.correct),
         updated_at = datetime('now')`,
    );
    for (const item of data.mastery) {
      const kpId = kpIdBySlug.get(String(item.kpSlug));
      if (!kpId) {
        applied.skipped++;
        continue;
      }
      upsertMastery.run(
        userId,
        kpId,
        Number(item.mastery ?? 0),
        Number(item.attempts ?? 0),
        Number(item.correct ?? 0),
      );
      applied.mastery++;
    }

    const upsertLesson = db.prepare(
      `INSERT INTO lesson_progress (user_id, kp_id, study_count, last_studied_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, kp_id) DO UPDATE SET
         study_count = MAX(lesson_progress.study_count, excluded.study_count),
         last_studied_at = excluded.last_studied_at`,
    );
    for (const item of data.lessonProgress) {
      const kpId = kpIdBySlug.get(String(item.kpSlug));
      if (!kpId) {
        applied.skipped++;
        continue;
      }
      upsertLesson.run(
        userId,
        kpId,
        Number(item.studyCount ?? 0),
        (item.lastStudiedAt as string | null) ?? null,
      );
      applied.lessonProgress++;
    }
  })();

  return { ok: true as const, backupId, applied };
}
