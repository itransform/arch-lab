// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db } from '../db/database.js';
import { nextReviewAt, scheduleSm2, SM2_INITIAL, type Sm2State } from './sm2.js';

/**
 * 核心学习闭环领域逻辑：刷题组卷/判分、知识精讲、记忆卡、仪表盘。
 * 题目与精讲内容共享只读；答题、收藏、存疑、记忆卡、掌握度、学习进度
 * 全部按 user_id 隔离。
 */

/**
 * 记忆卡可练一致性谓词（#140）：关联题目已停用（retired<>0，含 2/-1 等
 * 非零值）的错题卡缓存着旧题干/标答，到期选择与对应计数统一排除、
 * 直达评分拒绝；原卡与历史保留不删不改判。question_id 为 NULL 的
 * 手工/精讲卡及关联正常题的卡不受影响。alias 为 review_cards 表别名。
 */
export function reviewCardActiveSql(alias: string): string {
  return `(${alias}.question_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM questions q WHERE q.id = ${alias}.question_id AND q.retired <> 0))`;
}

export const STAGES = [
  { stage: 1, name: '基础底座' },
  { stage: 2, name: '架构核心' },
  { stage: 3, name: '数据与分布式' },
  { stage: 4, name: '工程实践' },
  { stage: 5, name: '案例论文冲刺' },
] as const;

const PROVENANCE_LABELS: Record<string, string> = {
  variant: '自编变式',
  past_exam: '真题',
  import: '导入',
  manual: '手动录入',
  ai: 'AI 生成',
};

export interface QuestionBadge {
  provenanceLabel: string;
  examYear: number | null;
  examSessionLabel: string | null;
  kpAbbreviation: string;
  text: string;
  unverified: boolean;
}

export interface QuizQuestion {
  id: number;
  subject: string;
  qtype: string;
  stem: string;
  options: string[];
  kpSlug: string | null;
  kpName: string | null;
  imageRef: string | null;
  bookmarked: boolean;
  flagged: boolean;
  badge: QuestionBadge;
}

interface QuestionRow {
  id: number;
  subject: string;
  qtype: string;
  stem: string;
  options_json: string;
  answer_json: string;
  explanation: string;
  kp_id: number | null;
  kp_slug: string | null;
  kp_name: string | null;
  kp_abbr: string | null;
  provenance: string;
  review_status: string;
  retired?: number;
  exam_year: number | null;
  exam_session: string | null;
  image_ref: string | null;
  bookmarked: number;
  flagged: number;
  source_note: string | null;
}

const QUESTION_SELECT = `
  SELECT q.*, kp.slug AS kp_slug, kp.name AS kp_name, kp.abbreviation AS kp_abbr,
    EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = @userId AND b.question_id = q.id) AS bookmarked,
    EXISTS (SELECT 1 FROM flags f WHERE f.user_id = @userId AND f.question_id = q.id AND f.status = 'open') AS flagged
  FROM questions q
  LEFT JOIN knowledge_points kp ON kp.id = q.kp_id
`;

function badgeOf(row: QuestionRow): QuestionBadge {
  const provenanceLabel = PROVENANCE_LABELS[row.provenance] ?? row.provenance;
  const examSessionLabel =
    row.exam_session === 'spring' ? '上' : row.exam_session === 'autumn' ? '下' : null;
  const unverified = row.review_status !== 'approved';
  const parts = [provenanceLabel];
  if (row.exam_year) parts.push(`${row.exam_year}${examSessionLabel ?? ''}`);
  if (row.kp_abbr) parts.push(row.kp_abbr);
  if (unverified) parts.push('未验证');
  return {
    provenanceLabel,
    examYear: row.exam_year,
    examSessionLabel,
    kpAbbreviation: row.kp_abbr ?? '',
    text: parts.join('·'),
    unverified,
  };
}

function toQuizQuestion(row: QuestionRow): QuizQuestion {
  return {
    id: row.id,
    subject: row.subject,
    qtype: row.qtype,
    stem: row.stem,
    options: JSON.parse(row.options_json) as string[],
    kpSlug: row.kp_slug,
    kpName: row.kp_name,
    imageRef: row.image_ref,
    bookmarked: row.bookmarked === 1,
    flagged: row.flagged === 1,
    badge: badgeOf(row),
  };
}

export type QuizMode = 'mixed' | 'domain' | 'kp' | 'wrong' | 'bookmark' | 'variant' | 'retest' | 'smart' | 'sequence' | 'random';

/**
 * 组卷抽题：只抽已审核（approved）题目，存疑/待审核题不进组卷。
 * mixed 优先未做过与薄弱知识点的题；wrong 只抽答错过且最近一次仍错的题。
 */
export function quizSession(
  db: Db,
  userId: number,
  input: { mode?: QuizMode; domainSlug?: string; kpSlug?: string; count?: number; source?: 'all' | 'past' | 'variant' } = {},
): QuizQuestion[] {
  const mode = input.mode ?? 'mixed';
  const count = Math.max(1, Math.min(50, input.count ?? 10));
  const params: Record<string, unknown> = { userId, count };
  let where = "q.review_status = 'approved' AND q.retired = 0";
  if (input.source === 'variant') where += " AND q.provenance = 'variant'";
  if (input.source === 'past') where += " AND q.provenance != 'variant'";
  let order = 'RANDOM()';

  if (mode === 'domain' && input.domainSlug) {
    where += ` AND kp.domain_id = (SELECT id FROM knowledge_domains WHERE slug = @domainSlug)`;
    params.domainSlug = input.domainSlug;
  } else if ((mode === 'kp' || mode === 'variant') && input.kpSlug) {
    where += ' AND kp.slug = @kpSlug';
    params.kpSlug = input.kpSlug;
    // 知识点变式模式只出自编变式题，不混入真题/导入题。
    if (mode === 'variant') where += " AND q.provenance = 'variant'";
  } else if (mode === 'variant') {
    where += " AND q.provenance = 'variant'";
  } else if (mode === 'bookmark') {
    where +=
      ' AND EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = @userId AND b.question_id = q.id)';
  } else if (mode === 'wrong') {
    if (input.kpSlug === 'unclassified') where += ' AND q.kp_id IS NULL';
    else if (input.kpSlug) { where += ' AND kp.slug = @kpSlug'; params.kpSlug = input.kpSlug; }
    where += ` AND EXISTS (
      SELECT 1 FROM attempts a WHERE a.user_id = @userId AND a.question_id = q.id AND a.correct = 0
      AND a.id = (SELECT MAX(a2.id) FROM attempts a2
                  WHERE a2.user_id = @userId AND a2.question_id = q.id)
    )`;
  }
  if (mode === 'retest') {
    where += ` AND q.provenance = 'variant' AND EXISTS (
      SELECT 1 FROM kp_mastery m WHERE m.user_id = @userId AND m.kp_id = q.kp_id
        AND COALESCE(m.last_verified_at, m.updated_at) <= datetime('now', '-7 days'))`;
    order = 'RANDOM()';
  }
  if (mode === 'sequence') {
    order = `(SELECT COUNT(*) FROM attempts a WHERE a.user_id = @userId AND a.question_id = q.id) ASC, kp.sort_order ASC, q.id ASC`;
  }
  if (mode === 'smart') {
    // 到期记忆卡对应知识点优先（到期回炉），其次未做、低掌握。
    order = `EXISTS (SELECT 1 FROM review_cards rc WHERE rc.user_id = @userId
      AND rc.kp_id = q.kp_id AND rc.next_review_at <= datetime('now')
      AND ${reviewCardActiveSql('rc')}) DESC,
    (SELECT COUNT(*) FROM attempts a WHERE a.user_id = @userId AND a.question_id = q.id) ASC,
    COALESCE((SELECT m.mastery FROM kp_mastery m WHERE m.user_id = @userId AND m.kp_id = q.kp_id), 0) ASC,
    RANDOM()`;
  }
  if (mode === 'mixed') {
    // 未做过的优先，其次掌握度低的知识点，最后随机打散。
    order = `(
      SELECT COUNT(*) FROM attempts a WHERE a.user_id = @userId AND a.question_id = q.id
    ) ASC,
    COALESCE((SELECT m.mastery FROM kp_mastery m
              WHERE m.user_id = @userId AND m.kp_id = q.kp_id), 0) ASC,
    RANDOM()`;
  }

  const rows = db
    .prepare(`${QUESTION_SELECT} WHERE ${where} ORDER BY ${order} LIMIT @count`)
    .all(params) as unknown as QuestionRow[];
  return rows.map(toQuizQuestion);
}


/** 刷题页概览：领域进度（只计已审核可组卷题）、复习优先级、薄弱 TOP5。 */
export function quizOverview(db: Db, userId: number) {
  const domains = db.prepare(
    `SELECT d.slug, d.name,
       (SELECT COUNT(*) FROM questions q JOIN knowledge_points kp ON kp.id = q.kp_id
        WHERE kp.domain_id = d.id AND q.review_status = 'approved' AND q.retired = 0) AS total,
       (SELECT COUNT(DISTINCT a.question_id) FROM attempts a
        JOIN questions q ON q.id = a.question_id JOIN knowledge_points kp ON kp.id = q.kp_id
        WHERE kp.domain_id = d.id AND q.review_status = 'approved' AND q.retired = 0 AND a.user_id = ?) AS done,
       (SELECT COUNT(*) FROM attempts a JOIN questions q ON q.id = a.question_id
        JOIN knowledge_points kp ON kp.id = q.kp_id
        WHERE kp.domain_id = d.id AND a.user_id = ?) AS attempts,
       (SELECT COUNT(*) FROM attempts a JOIN questions q ON q.id = a.question_id
        JOIN knowledge_points kp ON kp.id = q.kp_id
        WHERE kp.domain_id = d.id AND a.user_id = ? AND a.correct = 1) AS correct
     FROM knowledge_domains d ORDER BY d.sort_order`,
  ).all(userId, userId, userId) as { slug: string; name: string; total: number; done: number; attempts: number; correct: number }[];
  // 未归类兜底行：kp_id 为空的可练题不属于任何领域，n>0 时追加一行，
  // 使领域分母合计恒等于可练总数（归类定版归内容路，此行只保口径恒等）。
  const unassigned = db.prepare(
    `SELECT
       (SELECT COUNT(*) FROM questions q
        WHERE q.kp_id IS NULL AND q.review_status = 'approved' AND q.retired = 0) AS total,
       (SELECT COUNT(DISTINCT a.question_id) FROM attempts a
        JOIN questions q ON q.id = a.question_id
        WHERE q.kp_id IS NULL AND q.review_status = 'approved' AND q.retired = 0 AND a.user_id = ?) AS done,
       (SELECT COUNT(*) FROM attempts a JOIN questions q ON q.id = a.question_id
        WHERE q.kp_id IS NULL AND a.user_id = ?) AS attempts,
       (SELECT COUNT(*) FROM attempts a JOIN questions q ON q.id = a.question_id
        WHERE q.kp_id IS NULL AND a.user_id = ? AND a.correct = 1) AS correct`,
  ).get(userId, userId, userId) as { total: number; done: number; attempts: number; correct: number };
  if (unassigned.total > 0) {
    domains.push({ slug: 'unassigned', name: '未归类', ...unassigned });
  }
  const weak = db.prepare(
    `SELECT COALESCE(kp.slug,'unclassified') AS slug, COALESCE(kp.name,'待归类') AS name, COALESCE(m.mastery, 0) AS mastery, COALESCE(m.attempts, 0) AS attempts
     FROM knowledge_points kp JOIN kp_mastery m ON m.kp_id = kp.id AND m.user_id = ? AND m.attempts >= 5
     ORDER BY mastery ASC, attempts DESC LIMIT 5`,
  ).all(userId);
  const due = db.prepare(
    `SELECT COUNT(*) AS n FROM review_cards c
     WHERE c.user_id = ? AND c.next_review_at <= datetime('now')
       AND ${reviewCardActiveSql('c')}`,
  ).get(userId) as { n: number };
  const wrong = db.prepare(
    `SELECT COUNT(DISTINCT a.question_id) AS n FROM attempts a JOIN questions q ON q.id = a.question_id
     WHERE a.user_id = ? AND a.correct = 0 AND q.review_status = 'approved' AND q.retired = 0
     AND a.id = (SELECT MAX(a2.id) FROM attempts a2 WHERE a2.user_id = a.user_id AND a2.question_id = a.question_id)`,
  ).get(userId) as { n: number };
  const points = db.prepare(
    `SELECT COALESCE(kp.slug,'unclassified') AS slug, COALESCE(kp.name,'待归类') AS name, d.slug AS domainSlug,
       (SELECT COUNT(*) FROM questions q WHERE q.kp_id = kp.id AND q.review_status = 'approved' AND q.retired = 0) AS total,
       (SELECT COUNT(DISTINCT a.question_id) FROM attempts a JOIN questions q ON q.id = a.question_id
        WHERE q.kp_id = kp.id AND q.review_status = 'approved' AND q.retired = 0 AND a.user_id = ?) AS done,
       COALESCE((SELECT m.mastery FROM kp_mastery m WHERE m.kp_id = kp.id AND m.user_id = ?), 0) AS mastery,
       EXISTS (SELECT 1 FROM review_cards rc WHERE rc.user_id = ? AND rc.kp_id = kp.id
         AND rc.next_review_at <= datetime('now') AND ${reviewCardActiveSql('rc')}) AS retestDue
     FROM knowledge_points kp JOIN knowledge_domains d ON d.id = kp.domain_id
     ORDER BY d.sort_order, kp.sort_order`,
  ).all(userId, userId, userId);
  const wrongGroups = db.prepare(
    `SELECT COALESCE(kp.slug,'unclassified') AS slug, COALESCE(kp.name,'待归类') AS name, COUNT(DISTINCT a.question_id) AS wrongCount, MAX(a.created_at) AS lastWrongAt
     FROM attempts a JOIN questions q ON q.id = a.question_id LEFT JOIN knowledge_points kp ON kp.id = q.kp_id
     WHERE a.user_id = ? AND a.correct = 0 AND q.review_status = 'approved' AND q.retired = 0
       AND a.id = (SELECT MAX(a2.id) FROM attempts a2 WHERE a2.user_id = a.user_id AND a2.question_id = a.question_id)
     GROUP BY q.kp_id ORDER BY lastWrongAt DESC`,
  ).all(userId);
  return {
    wrongGroups,
    points,
    domains: domains.map((d) => ({
      ...d,
      accuracy: d.attempts > 0 ? d.correct / d.attempts : null,
    })),
    weakTop5: weak,
    reviewPriority: { dueCards: due.n, wrongQuestions: wrong.n },
    errorCategories: errorCategoryStats(db, userId),
  };
}

/** 判分纯函数：所选字母集合与标准答案集合完全一致才算对。 */
export function gradeAnswer(selected: string[], answer: string[]): boolean {
  const norm = (xs: string[]) => [...new Set(xs.map((x) => x.trim().toUpperCase()))].sort();
  const a = norm(selected);
  const b = norm(answer);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

interface CardRow {
  id: number;
  user_id: number;
  question_id: number | null;
  kp_id: number | null;
  front: string;
  back: string;
  ease: number;
  interval_days: number;
  repetitions: number;
  lapses: number;
  next_review_at: string;
  source: string;
}

function applySm2ToCard(db: Db, card: CardRow, grade: number): Sm2State {
  const next = scheduleSm2(
    {
      ease: card.ease,
      intervalDays: card.interval_days,
      repetitions: card.repetitions,
      lapses: card.lapses,
    },
    grade,
  );
  db.prepare(
    `UPDATE review_cards SET ease = ?, interval_days = ?, repetitions = ?, lapses = ?,
       next_review_at = ?, last_reviewed_at = datetime('now') WHERE id = ?`,
  ).run(next.ease, next.intervalDays, next.repetitions, next.lapses, nextReviewAt(next.intervalDays), card.id);
  return next;
}

/** 答错自动进 SM-2 队列（同题唯一卡，重复答错只推进排期）。 */
export function enqueueWrongQuestion(db: Db, userId: number, row: QuestionRow): void {
  const key = `q:${row.id}`;
  const existing = db
    .prepare('SELECT * FROM review_cards WHERE user_id = ? AND card_key = ?')
    .get(userId, key) as CardRow | undefined;
  const options = JSON.parse(row.options_json) as string[];
  const answer = JSON.parse(row.answer_json) as string[];
  const front = `${row.stem}\n\n先回忆原理，再展开看选项与答案。`;
  const back = `${options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n')}\n\n答案：${answer.join('、')}\n${row.explanation}`;
  if (!existing) {
    const state = scheduleSm2(SM2_INITIAL, 1);
    db.prepare(
      `INSERT INTO review_cards
         (user_id, question_id, kp_id, front, back, ease, interval_days, repetitions, lapses,
          next_review_at, card_key, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'wrong')`,
    ).run(
      userId, row.id, row.kp_id, front, back,
      state.ease, state.intervalDays, state.repetitions, state.lapses,
      nextReviewAt(state.intervalDays), key,
    );
  } else {
    applySm2ToCard(db, existing, 1);
  }
}

export function updateMastery(db: Db, userId: number, kpId: number | null, correct: boolean): void {
  if (!kpId) return;
  db.prepare(
    `INSERT INTO kp_mastery (user_id, kp_id, mastery, attempts, correct, last_verified_at)
     VALUES (?, ?, ?, 1, ?, datetime('now'))
     ON CONFLICT(user_id, kp_id) DO UPDATE SET
       attempts = attempts + 1,
       correct = correct + excluded.correct,
       mastery = (correct + excluded.correct + 1.0) / (attempts + 1 + 2.0),
       last_verified_at = datetime('now'),
       updated_at = datetime('now')`,
  ).run(userId, kpId, correct ? 2 / 3 : 1 / 3, correct ? 1 : 0);
}

function idempotentResult<T>(db: Db, userId: number, kind: string, clientId?: string): T | null {
  if (!clientId) return null;
  const row = db
    .prepare('SELECT response_json FROM idempotency_records WHERE user_id = ? AND kind = ? AND client_id = ?')
    .get(userId, kind, clientId) as { response_json: string } | undefined;
  return row ? (JSON.parse(row.response_json) as T) : null;
}

function storeIdempotent(db: Db, userId: number, kind: string, clientId: string | undefined, result: unknown): void {
  if (!clientId) return;
  db.prepare(
    'INSERT OR IGNORE INTO idempotency_records (user_id, kind, client_id, response_json) VALUES (?, ?, ?, ?)',
  ).run(userId, kind, clientId, JSON.stringify(result));
}

export interface AnswerResult {
  correct: boolean;
  answer: string[];
  explanation: string;
  structured: StructuredExplanation;
  badge: QuestionBadge;
  sourceNote: string;
  queuedForReview: boolean;
}

/** 提交作答：判分、落答题记录、更新掌握度，答错进复习队列。 */
export function answerQuestion(
  db: Db,
  userId: number,
  input: { questionId: number; selected: string[]; durationMs?: number; source?: string; clientId?: string },
): AnswerResult | null {
  const replay = idempotentResult<AnswerResult>(db, userId, 'quiz-answer', input.clientId);
  if (replay) return replay;
  const row = db
    .prepare(`${QUESTION_SELECT} WHERE q.id = @questionId`)
    .get({ userId, questionId: input.questionId }) as unknown as QuestionRow | undefined;
  if (!row || row.review_status !== 'approved' || row.retired) return null;
  const answer = JSON.parse(row.answer_json) as string[];
  const correct = gradeAnswer(input.selected, answer);
  const run = db.transaction(() => {
    db.prepare(
      `INSERT INTO attempts (user_id, question_id, selected_json, correct, duration_ms, source)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      userId,
      row.id,
      JSON.stringify(input.selected),
      correct ? 1 : 0,
      input.durationMs ?? null,
      input.source ?? 'practice',
    );
    updateMastery(db, userId, row.kp_id, correct);
    if (!correct) enqueueWrongQuestion(db, userId, row);
    storeIdempotent(db, userId, 'quiz-answer', input.clientId, {
      correct, answer, explanation: row.explanation,
      structured: structureExplanation(row.explanation, row.kp_name ?? ''),
      badge: badgeOf(row), sourceNote: row.source_note ?? '', queuedForReview: !correct,
    });
  });
  run();
  return {
    correct, answer, explanation: row.explanation,
    structured: structureExplanation(row.explanation, row.kp_name ?? ''),
    badge: badgeOf(row), sourceNote: row.source_note ?? '', queuedForReview: !correct,
  };
}

export interface StructuredExplanation {
  point: string; principle: string; correctWhy: string;
  wrongWhy: string[]; confusion: string; variantHint: string;
}
/** 存量解析结构化呈现：按考点/原理/逐项错因等段落拆分，无标记时整段归入原理。 */
export function structureExplanation(explanation: string, kpName = ''): StructuredExplanation {
  const text = explanation.trim();
  const pick = (labels: string[]) => {
    for (const label of labels) {
      const m = text.match(new RegExp(`(?:^|\\n)\\s*(?:【?${label}】?[:：]?)\\s*([^\\n]+(?:\\n(?!\\s*【)[^\\n]+)*)`));
      if (m) return m[1].trim();
    }
    return '';
  };
  const wrong = pick(['其余选项为何错', '逐项错因', '错误选项', '错因']);
  return {
    point: pick(['考点']) || kpName,
    principle: pick(['原理', '解析']) || text,
    correctWhy: pick(['正确为何成立', '正确项', '答案为何对']),
    wrongWhy: wrong ? wrong.split(/\n|；|;/).map((x) => x.trim()).filter(Boolean) : [],
    confusion: pick(['易混点', '易混']),
    variantHint: pick(['变式提示', '变式']),
  };
}

export interface BatchAnswerResult {
  total: number; correctCount: number; unanswered: number;
  results: (AnswerResult & { questionId: number; selected: string[] })[];
}
/** 考试模式整组交卷：批量判分落账，整批幂等（clientId）；未答题不落答题记录，但返回正确答案与解析供揭示，计数 total=results.length、unanswered 单列。 */
export function submitQuizBatch(
  db: Db, userId: number,
  input: { clientId: string; answers: { questionId: number; selected: string[] }[] },
): BatchAnswerResult {
  const replay = idempotentResult<BatchAnswerResult>(db, userId, 'quiz-batch', input.clientId);
  if (replay) return replay;
  const seen = new Set<number>();
  const results: BatchAnswerResult['results'] = [];
  let unanswered = 0;
  const run = db.transaction(() => {
    for (const a of input.answers) {
      if (seen.has(a.questionId)) continue;
      seen.add(a.questionId);
      if (!a.selected.length) {
        unanswered += 1;
        const row = db.prepare(`${QUESTION_SELECT} WHERE q.id = @questionId`)
          .get({ userId, questionId: a.questionId }) as unknown as QuestionRow | undefined;
        if (row && row.review_status === 'approved' && !row.retired) {
          results.push({
            correct: false, answer: JSON.parse(row.answer_json) as string[],
            explanation: row.explanation,
            structured: structureExplanation(row.explanation, row.kp_name ?? ''),
            badge: badgeOf(row), sourceNote: row.source_note ?? '', queuedForReview: false,
            questionId: a.questionId, selected: [],
          });
        }
        continue;
      }
      const r = answerQuestion(db, userId, {
        questionId: a.questionId, selected: a.selected, source: 'exam-batch',
        clientId: `${input.clientId}:${a.questionId}`,
      });
      if (r) results.push({ ...r, questionId: a.questionId, selected: a.selected });
    }
    const out: BatchAnswerResult = {
      total: results.length,
      correctCount: results.filter((r) => r.correct).length,
      unanswered, results,
    };
    storeIdempotent(db, userId, 'quiz-batch', input.clientId, out);
    return out;
  });
  return run();
}

export const ERROR_CATEGORIES = ['概念不清', '原理混淆', '计算失误', '审题遗漏', '记忆遗忘', '蒙对存疑'] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];
/** 给最近一次答题记录标错因（可选填，可传 null 清除）；只动本人记录。 */
export function setErrorCategory(db: Db, userId: number, questionId: number, category: ErrorCategory | null): boolean {
  const row = db.prepare(
    'SELECT id FROM attempts WHERE user_id = ? AND question_id = ? ORDER BY id DESC LIMIT 1',
  ).get(userId, questionId) as { id: number } | undefined;
  if (!row) return false;
  db.prepare('UPDATE attempts SET error_category = ? WHERE id = ? AND user_id = ?').run(category, row.id, userId);
  return true;
}
/** 错因分布：最近一次答错的题按错因分组，存量未标显示未分类。错题页与报告同源。 */
export function errorCategoryStats(db: Db, userId: number): { category: string; count: number }[] {
  const rows = db.prepare(
    `SELECT COALESCE(a.error_category, '未分类') AS category, COUNT(DISTINCT a.question_id) AS count
     FROM attempts a JOIN questions q ON q.id = a.question_id
     WHERE a.user_id = ? AND a.correct = 0 AND q.review_status = 'approved' AND q.retired = 0
       AND a.id = (SELECT MAX(a2.id) FROM attempts a2 WHERE a2.user_id = a.user_id AND a2.question_id = a.question_id)
     GROUP BY category`,
  ).all(userId) as { category: string; count: number }[];
  const order = [...ERROR_CATEGORIES, '未分类'];
  return order.map((category) => ({ category, count: rows.find((r) => r.category === category)?.count ?? 0 }));
}

export type QuizPreference = 'exam' | 'practice';
export function getQuizPreference(db: Db, userId: number): QuizPreference {
  const row = db.prepare("SELECT value_json FROM settings WHERE user_id = ? AND key = 'quizMode'")
    .get(userId) as { value_json: string } | undefined;
  return row && JSON.parse(row.value_json) === 'practice' ? 'practice' : 'exam';
}
export function setQuizPreference(db: Db, userId: number, mode: QuizPreference): void {
  db.prepare(`INSERT INTO settings (user_id, key, value_json) VALUES (?, 'quizMode', ?)
    ON CONFLICT(user_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`)
    .run(userId, JSON.stringify(mode));
}

export function toggleBookmark(db: Db, userId: number, questionId: number): boolean | null {
  const exists = db.prepare('SELECT id FROM questions WHERE id = ?').get(questionId);
  if (!exists) return null;
  const current = db
    .prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND question_id = ?')
    .get(userId, questionId);
  if (current) {
    db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND question_id = ?').run(userId, questionId);
    return false;
  }
  db.prepare('INSERT INTO bookmarks (user_id, question_id) VALUES (?, ?)').run(userId, questionId);
  return true;
}

/** 收藏目标状态设置（可重试）：重复设置同一状态结果不变，弱网重试安全。 */
export function setBookmark(
  db: Db,
  userId: number,
  questionId: number,
  bookmarked: boolean,
): boolean | null {
  const exists = db.prepare('SELECT id FROM questions WHERE id = ?').get(questionId);
  if (!exists) return null;
  if (bookmarked) {
    db.prepare('INSERT OR IGNORE INTO bookmarks (user_id, question_id) VALUES (?, ?)').run(
      userId,
      questionId,
    );
  } else {
    db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND question_id = ?').run(userId, questionId);
  }
  return bookmarked;
}

/** 标记存疑：同一用户对同一题只保留一条 open 记录。 */
export function flagQuestion(
  db: Db,
  userId: number,
  questionId: number,
  reason: string,
): boolean {
  const exists = db.prepare('SELECT id FROM questions WHERE id = ?').get(questionId);
  if (!exists) return false;
  db.transaction(() => {
    db.prepare(
      `INSERT INTO flags (user_id, question_id, reason) VALUES (?, ?, ?)
       ON CONFLICT(user_id, question_id) WHERE status = 'open'
       DO UPDATE SET reason = excluded.reason`,
    ).run(userId, questionId, reason.slice(0, 500));
    // 已审核题被标记存疑后立即退出组卷，待管理员复核闭环后恢复。
    db.prepare(
      `UPDATE questions SET review_status = 'disputed', updated_at = datetime('now')
       WHERE id = ? AND review_status = 'approved' AND retired = 0`,
    ).run(questionId);
  })();
  return true;
}

export interface KnowledgePointView {
  slug: string;
  name: string;
  abbreviation: string;
  domainSlug: string;
  domainName: string;
  stage: number;
  examFrequency: number;
  frequencyLabel: string;
  essence: string;
  mastery: number | null;
  attempts: number;
  studied: boolean;
  hasLesson: boolean;
  questionCount: number;
  prerequisites: string[];
  ready: boolean;
  frequencyTier: 'high' | 'medium' | 'low' | 'hotspot';
  lastVerifiedAt: string | null;
  decayedMastery: number | null;
  needsRetest: boolean;
}

function daysSince(ts: string | null): number | null {
  if (!ts) return null;
  return (Date.now() - new Date(`${ts.replace(' ', 'T')}Z`).getTime()) / 86400000;
}
function decayed(mastery: number | null, ts: string | null): number | null {
  if (mastery === null) return null;
  const d = daysSince(ts);
  if (d === null || d <= 7) return mastery;
  return Math.max(0, mastery * Math.pow(0.97, d - 7));
}
function needsRetest(ts: string | null): boolean {
  const d = daysSince(ts);
  return d !== null && d > 14;
}

export function knowledgePoints(db: Db, userId: number): KnowledgePointView[] {
  const rows = db
    .prepare(
      `SELECT kp.*, d.slug AS domain_slug, d.name AS domain_name,
         m.mastery AS mastery, COALESCE(m.attempts, 0) AS attempts, COALESCE(m.last_verified_at, m.updated_at) AS last_verified_at,
         EXISTS (SELECT 1 FROM lesson_progress lp
                 WHERE lp.user_id = @userId AND lp.kp_id = kp.id AND lp.study_count > 0) AS studied,
         EXISTS (SELECT 1 FROM lessons l WHERE l.kp_id = kp.id) AS has_lesson,
         (SELECT COUNT(*) FROM questions q
          WHERE q.kp_id = kp.id AND q.review_status = 'approved' AND q.retired = 0) AS question_count
       FROM knowledge_points kp
       JOIN knowledge_domains d ON d.id = kp.domain_id
       LEFT JOIN kp_mastery m ON m.user_id = @userId AND m.kp_id = kp.id
       ORDER BY kp.sort_order`,
    )
    .all({ userId }) as Record<string, unknown>[];
  const prereqRows = db
    .prepare(
      `SELECT kp.slug AS slug, pre.slug AS prereq_slug
       FROM kp_prerequisites e
       JOIN knowledge_points kp ON kp.id = e.kp_id
       JOIN knowledge_points pre ON pre.id = e.prerequisite_id`,
    )
    .all() as { slug: string; prereq_slug: string }[];
  const prereqMap = new Map<string, string[]>();
  for (const r of prereqRows) {
    prereqMap.set(r.slug, [...(prereqMap.get(r.slug) ?? []), r.prereq_slug]);
  }
  const studiedSet = new Set(
    rows.filter((r) => r.studied === 1).map((r) => r.slug as string),
  );
  return rows.map((r) => {
    const prerequisites = prereqMap.get(r.slug as string) ?? [];
    return {
      slug: r.slug as string,
      name: r.name as string,
      abbreviation: r.abbreviation as string,
      domainSlug: r.domain_slug as string,
      domainName: r.domain_name as string,
      stage: r.stage as number,
      examFrequency: r.exam_frequency as number,
      frequencyLabel: r.frequency_label as string,
      essence: r.essence as string,
      mastery: (r.mastery as number | null) ?? null,
      attempts: r.attempts as number,
      studied: r.studied === 1,
      hasLesson: r.has_lesson === 1,
      questionCount: r.question_count as number,
      prerequisites,
      ready: prerequisites.every((slug) => studiedSet.has(slug)),
      frequencyTier: /热点|前沿/.test(r.frequency_label as string) ? 'hotspot'
        : (r.frequency_label as string).includes('高频') ? 'high'
        : (r.frequency_label as string).includes('中频') ? 'medium'
        : (r.frequency_label as string).includes('低频') ? 'low'
        : (r.exam_frequency as number) >= 5 ? 'high'
        : (r.exam_frequency as number) >= 3 ? 'medium' : 'low',
      lastVerifiedAt: (r.last_verified_at as string | null) ?? null,
      decayedMastery: decayed(r.mastery as number | null, r.last_verified_at as string | null),
      needsRetest: needsRetest(r.last_verified_at as string | null),
    };
  });
}

/** 学习路径：五阶段分组（第 5 阶段为高频冲刺集）+ 推荐下一步 Top5。 */
export function learningPath(db: Db, userId: number) {
  const points = knowledgePoints(db, userId);
  const stages = STAGES.map(({ stage, name }) => ({
    stage,
    name,
    points:
      stage < 5
        ? points.filter((p) => p.stage === stage)
        : points.filter((p) => p.examFrequency >= 5),
  }));
  const recommended = points
    .filter((p) => !p.studied && p.ready)
    .sort((a, b) => a.stage - b.stage || b.examFrequency - a.examFrequency)
    .slice(0, 5);
  return { stages, recommended };
}

export function lessonDetail(db: Db, userId: number, kpSlug: string) {
  const row = db
    .prepare(
      `SELECT COALESCE(kp.slug,'unclassified') AS slug, COALESCE(kp.name,'待归类') AS name, kp.abbreviation, kp.essence, kp.stage, kp.exam_frequency,
         d.name AS domain_name, l.title, l.definition, l.why_md, l.exam_focus_md,
         l.pitfalls_md, l.mnemonic, l.diagram_ref, l.diagram_caption,
         l.source_note, l.essay_outline_md,
         COALESCE(lp.study_count, 0) AS study_count, lp.last_studied_at,
         m.mastery
       FROM knowledge_points kp
       JOIN knowledge_domains d ON d.id = kp.domain_id
       LEFT JOIN lessons l ON l.kp_id = kp.id
       LEFT JOIN lesson_progress lp ON lp.user_id = @userId AND lp.kp_id = kp.id
       LEFT JOIN kp_mastery m ON m.user_id = @userId AND m.kp_id = kp.id
       WHERE kp.slug = @kpSlug`,
    )
    .get({ userId, kpSlug }) as Record<string, unknown> | undefined;
  if (!row) return null;
  const prerequisites = db
    .prepare(
      `SELECT pre.slug, pre.name FROM kp_prerequisites e
       JOIN knowledge_points kp ON kp.id = e.kp_id
       JOIN knowledge_points pre ON pre.id = e.prerequisite_id
       WHERE kp.slug = ? ORDER BY pre.sort_order`,
    )
    .all(kpSlug) as { slug: string; name: string }[];
  return {
    slug: row.slug,
    name: row.name,
    abbreviation: row.abbreviation,
    essence: row.essence,
    stage: row.stage,
    examFrequency: row.exam_frequency,
    domainName: row.domain_name,
    title: row.title,
    definition: row.definition,
    why: row.why_md,
    examFocus: row.exam_focus_md,
    pitfalls: row.pitfalls_md,
    mnemonic: row.mnemonic,
    diagramRef: row.diagram_ref,
    diagramCaption: row.diagram_caption,
    sourceNote: row.source_note ?? '',
    essayOutline: row.essay_outline_md ?? '',
    studyCount: row.study_count,
    lastStudiedAt: row.last_studied_at,
    mastery: row.mastery,
    prerequisites,
  };
}

/**
 * 「学懂了」：记录学习进度并推进该知识点记忆卡的 SM-2 排期。
 * 同日重复点击不重复推进（防连点刷间隔）。
 */
export function markLessonStudied(
  db: Db,
  userId: number,
  kpSlug: string,
): { studyCount: number; advanced: boolean; nextReviewAt: string | null } | null {
  const kp = db
    .prepare('SELECT id, name FROM knowledge_points WHERE slug = ?')
    .get(kpSlug) as { id: number; name: string } | undefined;
  if (!kp) return null;
  const today = new Date().toISOString().slice(0, 10);
  const progress = db
    .prepare('SELECT study_count, last_studied_at FROM lesson_progress WHERE user_id = ? AND kp_id = ?')
    .get(userId, kp.id) as { study_count: number; last_studied_at: string | null } | undefined;
  const alreadyToday = progress?.last_studied_at?.slice(0, 10) === today;

  const run = db.transaction(() => {
    db.prepare(
      `INSERT INTO lesson_progress (user_id, kp_id, study_count, last_studied_at)
       VALUES (?, ?, 1, datetime('now'))
       ON CONFLICT(user_id, kp_id) DO UPDATE SET
         study_count = study_count + 1, last_studied_at = datetime('now')`,
    ).run(userId, kp.id);

    const key = `kp:${kp.id}`;
    let card = db
      .prepare('SELECT * FROM review_cards WHERE user_id = ? AND card_key = ?')
      .get(userId, key) as CardRow | undefined;
    if (!card) {
      const lesson = db
        .prepare('SELECT definition, mnemonic FROM lessons WHERE kp_id = ?')
        .get(kp.id) as { definition: string; mnemonic: string } | undefined;
      const state = scheduleSm2(SM2_INITIAL, 4);
      const info = db
        .prepare(
          `INSERT INTO review_cards
             (user_id, question_id, kp_id, front, back, ease, interval_days, repetitions, lapses,
              next_review_at, card_key, source)
           VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'lesson')`,
        )
        .run(
          userId, kp.id,
          `回忆「${kp.name}」的核心原理与易混点`,
          `${lesson?.definition ?? ''}\n口诀：${lesson?.mnemonic ?? ''}`,
          state.ease, state.intervalDays, state.repetitions, state.lapses,
          nextReviewAt(state.intervalDays), key,
        );
      card = db
        .prepare('SELECT * FROM review_cards WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as CardRow;
      return { advanced: true, nextReviewAt: card.next_review_at };
    }
    if (alreadyToday) {
      return { advanced: false, nextReviewAt: card.next_review_at };
    }
    const next = applySm2ToCard(db, card, 4);
    return { advanced: true, nextReviewAt: nextReviewAt(next.intervalDays) };
  });
  const result = run();
  const after = db
    .prepare('SELECT study_count FROM lesson_progress WHERE user_id = ? AND kp_id = ?')
    .get(userId, kp.id) as { study_count: number };
  return { studyCount: after.study_count, ...result };
}

export interface ReviewCardView {
  id: number;
  front: string;
  back: string;
  source: string;
  kpSlug: string | null;
  nextReviewAt: string;
  intervalDays: number;
  repetitions: number;
  lapses: number;
}

export function dueCards(db: Db, userId: number, limit = 50): ReviewCardView[] {
  const rows = db
    .prepare(
      `SELECT c.*, kp.slug AS kp_slug FROM review_cards c
       LEFT JOIN knowledge_points kp ON kp.id = c.kp_id
       WHERE c.user_id = ? AND c.next_review_at <= datetime('now')
         AND ${reviewCardActiveSql('c')}
       ORDER BY c.next_review_at LIMIT ?`,
    )
    .all(userId, Math.max(1, Math.min(200, limit))) as Record<string, unknown>[];
  return rows.map((r) => {
    const front = r.front as string;
    const back = r.back as string;
    const isWrong = r.source === 'wrong' && front.includes('\nA. ');
    const stem = isWrong ? front.split('\nA. ')[0] : front;
    const options = isWrong ? `A. ${front.split('\nA. ')[1]}` : '';
    return {
    id: r.id as number,
    front: isWrong ? `${stem}\n\n先回忆原理，再展开看选项与答案。` : front,
    back: isWrong ? `${options}\n\n${back}` : back,
    source: r.source as string,
    kpSlug: (r.kp_slug as string | null) ?? null,
    nextReviewAt: r.next_review_at as string,
    intervalDays: r.interval_days as number,
    repetitions: r.repetitions as number,
    lapses: r.lapses as number,
    };
  });
}

export function createManualCard(
  db: Db,
  userId: number,
  input: { front: string; back: string; kpSlug?: string },
): ReviewCardView {
  const kp = input.kpSlug
    ? (db.prepare('SELECT id FROM knowledge_points WHERE slug = ?').get(input.kpSlug) as
        | { id: number }
        | undefined)
    : undefined;
  const info = db
    .prepare(
      `INSERT INTO review_cards (user_id, kp_id, front, back, source)
       VALUES (?, ?, ?, ?, 'manual')`,
    )
    .run(userId, kp?.id ?? null, input.front.slice(0, 2000), input.back.slice(0, 4000));
  const row = db
    .prepare(
      `SELECT c.*, kp.slug AS kp_slug FROM review_cards c
       LEFT JOIN knowledge_points kp ON kp.id = c.kp_id WHERE c.id = ?`,
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return {
    id: row.id as number,
    front: row.front as string,
    back: row.back as string,
    source: row.source as string,
    kpSlug: (row.kp_slug as string | null) ?? null,
    nextReviewAt: row.next_review_at as string,
    intervalDays: row.interval_days as number,
    repetitions: row.repetitions as number,
    lapses: row.lapses as number,
  };
}

/** 复习评分：只能评自己的卡（数据隔离）。 */
export function reviewCard(
  db: Db,
  userId: number,
  cardId: number,
  grade: number,
  clientId?: string,
): { intervalDays: number; nextReviewAt: string } | null {
  const card = db
    .prepare('SELECT * FROM review_cards WHERE id = ? AND user_id = ?')
    .get(cardId, userId) as CardRow | undefined;
  // 关联题已停用：拒绝评分且不写卡（原卡/历史保留），幂等回放也不放行。
  if (card && card.question_id !== null) {
    const q = db
      .prepare('SELECT retired FROM questions WHERE id = ?')
      .get(card.question_id) as { retired: number } | undefined;
    if (q && Number(q.retired ?? 0) !== 0) return null;
  }
  const replay = idempotentResult<{ intervalDays: number; nextReviewAt: string }>(
    db, userId, 'card-review', clientId,
  );
  if (replay) return replay;
  if (!card) return null;
  const result = db.transaction(() => {
    const next = applySm2ToCard(db, card, grade);
    const out = { intervalDays: next.intervalDays, nextReviewAt: nextReviewAt(next.intervalDays) };
    storeIdempotent(db, userId, 'card-review', clientId, out);
    return out;
  })();
  return result;
}

/** 完整仪表盘：倒计时、每日任务、薄弱点、掌握度与趋势（按用户隔离）。 */
export function dashboard(db: Db, userId: number) {
  const setting = db
    .prepare("SELECT value_json FROM settings WHERE user_id = ? AND key = 'examDate'")
    .get(userId) as { value_json: string } | undefined;
  const examDate = setting ? (JSON.parse(setting.value_json) as string) : '2027-05-22';
  const daysToExam = examDate
    ? Math.max(
        0,
        Math.ceil((new Date(`${examDate}T00:00:00`).getTime() - Date.now()) / 86400000),
      )
    : null;

  const totals = db
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(correct), 0) AS correct,
         SUM(CASE WHEN date(created_at, '+8 hours') = date('now', '+8 hours') THEN 1 ELSE 0 END) AS today_total,
         SUM(CASE WHEN date(created_at, '+8 hours') = date('now', '+8 hours') THEN correct ELSE 0 END) AS today_correct
       FROM attempts WHERE user_id = ?`,
    )
    .get(userId) as Record<string, number>;
  const due = db
    .prepare(
      `SELECT COUNT(*) AS n FROM review_cards c
       WHERE c.user_id = ? AND c.next_review_at <= datetime('now')
         AND ${reviewCardActiveSql('c')}`,
    )
    .get(userId) as { n: number };
  const approved = db
    .prepare("SELECT COUNT(*) AS n FROM questions WHERE review_status = 'approved' AND retired = 0")
    .get() as { n: number };
  const studied = db
    .prepare(
      'SELECT COUNT(*) AS n FROM lesson_progress WHERE user_id = ? AND study_count > 0',
    )
    .get(userId) as { n: number };
  const totalLessons = db.prepare('SELECT COUNT(*) AS n FROM lessons').get() as { n: number };
  const trendRows = db
    .prepare(
      `SELECT date(created_at, '+8 hours') AS day, COUNT(*) AS total, SUM(correct) AS correct
       FROM attempts WHERE user_id = ? AND created_at >= datetime('now', '-8 days')
       GROUP BY day ORDER BY day`,
    )
    .all(userId) as { day: string; total: number; correct: number }[];
  // AL-11：连续七个自然日补零（北京时间日界）。
  const trend = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() + 8 * 3600_000 - (6 - i) * 86400_000);
    const day = d.toISOString().slice(0, 10);
    const row = trendRows.find((r) => r.day === day);
    return { day, total: row?.total ?? 0, correct: row?.correct ?? 0 };
  });

  const points = knowledgePoints(db, userId);
  const weakPoints = points
    .filter((p) => p.attempts > 0)
    .sort((a, b) => (a.decayedMastery ?? a.mastery ?? 0) - (b.decayedMastery ?? b.mastery ?? 0))
    .slice(0, 5);
  const { recommended } = learningPath(db, userId);
  const masteryValues = points.filter((p) => p.mastery !== null).map((p) => p.mastery!);
  const averageMastery = masteryValues.length
    ? masteryValues.reduce((s, v) => s + v, 0) / masteryValues.length
    : null;

  const wrongDue = points.filter((pt) => pt.needsRetest).length;
  const todayFlow = [
    { key: 'review', title: '到期复习', count: due.n, done: due.n === 0 },
    { key: 'wrong', title: '错题/薄弱回炉', count: weakPoints.length, done: weakPoints.length === 0 },
    { key: 'lesson', title: '新精讲', count: recommended.length, done: recommended.length === 0, kpSlug: recommended[0]?.slug ?? null },
    { key: 'retest', title: '混合复测（7/14/30 天前）', count: wrongDue, done: wrongDue === 0 },
    { key: 'summary', title: '今日小结', count: totals.today_total ?? 0, done: (totals.today_total ?? 0) > 0 },
  ];
  const dailyTasks = [
    { key: 'review', title: '到期记忆卡复习', target: due.n, done: due.n === 0 },
    {
      key: 'lesson',
      title: recommended[0] ? `精讲：${recommended[0].name}` : '精讲卡学习',
      target: 1,
      done: recommended.length === 0,
      kpSlug: recommended[0]?.slug ?? null,
    },
    {
      key: 'quiz',
      title: '变式/混合刷题 10 道',
      target: 10,
      done: (totals.today_total ?? 0) >= 10,
      progress: Math.min(10, totals.today_total ?? 0),
    },
  ];

  return {
    examDate,
    examDateConfigured: Boolean(setting),
    daysToExam,
    attemptsTotal: totals.total,
    attemptsCorrect: totals.correct,
    accuracy: totals.total ? totals.correct / totals.total : null,
    todayAttempts: totals.today_total ?? 0,
    todayCorrect: totals.today_correct ?? 0,
    reviewDue: due.n,
    approvedQuestions: approved.n,
    lessonsStudied: studied.n,
    totalLessons: totalLessons.n,
    averageMastery,
    weakPoints,
    recommended,
    dailyTasks,
    todayFlow,
    retestDue: wrongDue,
    trend,
    errorCategories: errorCategoryStats(db, userId),
  };
}
