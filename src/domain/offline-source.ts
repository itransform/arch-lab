// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
//
// 题源离线适配（#100）：历史采集/导入脚本的结构适配，clean-room 重写。
// 来源结构参考 Tian-Zhen-Yin/ruankao-buddy 历史版本
// 46cd590f5af28ec602ba4563bc3919315d21d099 的 scripts/past-exam/
// crawl-cheko.js（blob c13fe69b）与 import-past-exam.js（blob 59934fcd），
// 该仓库按 Apache-2.0 发布。修改说明见 docs/offline-source-import.md。
//
// 硬边界：
// - 解析与网络拆开。联网默认关闭；未同时显式开启并确认授权时，
//   collectOfflineSource 不调用任何 fetcher，请求数为 0。
// - 本模块不内置、不抓取、不分发任何第三方题文；只处理调用方在本地
//   提供的结构化材料（合成样本或已获授权的自有材料）。
// - 默认只预览；显式导入也只进 pending 待审区，永不自动发布，
//   不改动已有题、人工编辑、作答与复习历史。
import { createHash } from 'node:crypto';
import type { Db } from '../db/database.js';
import { validateQuestion } from './bank.js';

export type OfflineSubject = 'comprehensive' | 'case' | 'essay';

export interface OfflineSubQuestion {
  stem: string;
  options: string[];
  answer: string[];
  explanation: string;
  /** 案例子问参考要点（现有规范 questions_json.reference）；缺失不编造。 */
  reference: string;
  /** 案例子问真实分值（现有规范 questions_json.points）；缺失/非法为 null，不编造。 */
  points: number | null;
  /** 答案为非标准表示时的诊断；非空即不猜字母、只预览。 */
  answerInvalid: string | null;
  /** 显式答案与选项布尔标记冲突。 */
  answerConflict: boolean;
  imageRef: string | null;
  imageRequired: boolean;
}

export interface OfflineMaterial {
  /** 来源内稳定标识（原站题号等），仅作溯源，不作身份判定。 */
  sourceId: string;
  sourceUrl: string | null;
  /** 资格原文，如「系统架构设计师」；缺失即待确认，不推断。 */
  qualification: string;
  subject: OfflineSubject | null;
  examYear: number | null;
  examSession: 'spring' | 'autumn' | null;
  questionNo: number | null;
  /** 材料/题干（综合题为题干，案例为材料，论文为题面）。 */
  material: string;
  expectedSubQuestions: number | null;
  /** 材料级所需图标记（子问数组形态下材料图同样约束整组）。 */
  imageRef: string | null;
  imageRequired: boolean;
  subQuestions: OfflineSubQuestion[];
}

export interface OfflineParseResult {
  materials: OfflineMaterial[];
  /** 来源链接数：输入中出现的来源 URL 条数（与解析成功数分开报）。 */
  sourceLinks: number;
  parseFailures: { reason: string }[];
}

export type OfflineItemStatus =
  | 'new'
  | 'duplicate'
  | 'conflict'
  | 'incomplete'
  | 'skipped_qualification'
  | 'needs_confirmation'
  | 'preview_only';

export interface OfflinePreviewItem {
  sourceId: string;
  subject: OfflineSubject | null;
  questionNo: number | null;
  subIndex: number;
  status: OfflineItemStatus;
  reason: string;
  stemPreview: string;
}

export interface OfflineCounts {
  sourceLinks: number;
  parsedMaterials: number;
  subQuestions: number;
  /** 预览判定可新增进待审区的条数（案例按材料计 1；其余分类按子问计，单位见 docs）。 */
  pendingNew: number;
  /** 本流程永不直接产出可练题，恒为 0，与待审新增分开报。 */
  playableNew: 0;
  duplicates: number;
  conflicts: number;
  incomplete: number;
  skippedQualification: number;
  needsConfirmation: number;
  previewOnly: number;
  parseFailures: number;
}

export interface OfflinePreview {
  counts: OfflineCounts;
  items: OfflinePreviewItem[];
}

const ARCHITECT = /系统架构设计师|system[\s_-]*architect/i;
const OTHER_QUALIFICATION = /系统分析师|系统规划|网络规划|信息系统项目管理|软件设计师|数据库系统工程师/i;

function asText(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}
/** 别名链取第一个非空文本：空/空白/非字符串不遮蔽后续非空别名。 */
function firstText(...values: unknown[]): string {
  for (const v of values) {
    const t = asText(v);
    if (t) return t;
  }
  return '';
}
function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function parseSubject(v: unknown): OfflineSubject | null {
  const s = asText(v).toLowerCase();
  if (['comprehensive', 'select', 'choice', '综合', '综合知识'].includes(s)) return 'comprehensive';
  if (['case', '案例', '案例分析'].includes(s)) return 'case';
  if (['essay', '论文'].includes(s)) return 'essay';
  return null;
}

function parseOptions(v: unknown): { options: string[]; answer: string[]; invalid: string | null } {
  if (Array.isArray(v)) {
    const options: string[] = [];
    const answer: string[] = [];
    let invalid: string | null = null;
    v.forEach((o, i) => {
      if (typeof o === 'string') options.push(o.trim());
      else {
        const rec = asRecord(o);
        options.push(asText(rec.text ?? rec.label ?? rec.content));
        for (const flag of ['isCorrect', 'correct'] as const) {
          if (flag in rec && typeof rec[flag] !== 'boolean') {
            invalid = `选项 ${'ABCDEFGH'[i] ?? i + 1} 的 ${flag} 不是布尔值`;
          }
        }
        if (rec.isCorrect === true || rec.correct === true) {
          if (i < 8) answer.push('ABCDEFGH'[i]);
          else invalid = '布尔标记的正确选项超出 A-H';
        }
      }
    });
    return { options, answer, invalid };
  }
  const rec = asRecord(v);
  const letterKeys = Object.keys(rec).filter((k) => /^[A-Za-z]$/.test(k));
  const invalid = letterKeys.some((k) => !/^[A-Ha-h]$/.test(k))
    ? '选项键超出 A-H'
    : null;
  const keys = letterKeys.filter((k) => /^[A-Ha-h]$/.test(k)).sort();
  if (keys.length === 0) return { options: [], answer: [], invalid };
  const max = Math.max(...keys.map((k) => 'ABCDEFGH'.indexOf(k.toUpperCase())));
  const options: string[] = [];
  for (let i = 0; i <= max; i++) options.push(asText(rec['ABCDEFGH'[i]] ?? rec['abcdefgh'[i]]));
  return { options, answer: [], invalid };
}

/**
 * 答案只接受明确表示，绝不按字符过滤任意文本猜字母：
 * - 数组：每项恰为单个 A-H 字母；
 * - 字符串：字母串（可小写/全角），字母间可带空格或 ,，、/ 分隔；
 * - 带标签：答案/正确答案/参考答案/Answer + 冒号 + 上述字母串。
 * 其余（"Answer is B"、"选B项"、数字等）一律 invalid，只预览不猜。
 */
function parseAnswer(v: unknown): { letters: string[]; present: boolean; invalid: boolean } {
  if (v == null || v === '') return { letters: [], present: false, invalid: false };
  if (Array.isArray(v)) {
    if (v.length === 0) return { letters: [], present: false, invalid: false };
    const letters: string[] = [];
    for (const a of v) {
      const t = typeof a === 'string' ? a.trim() : '';
      if (!/^[A-Ha-h]$/.test(t)) return { letters: [], present: true, invalid: true };
      letters.push(t.toUpperCase());
    }
    return { letters: [...new Set(letters)].sort(), present: true, invalid: false };
  }
  if (typeof v !== 'string') return { letters: [], present: true, invalid: true };
  let text = v.trim().replace(/[Ａ-Ｈａ-ｈ]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0),
  );
  if (!text) return { letters: [], present: false, invalid: false };
  const labelled = /^(?:答案|正确答案|参考答案|answer)\s*[:：]\s*(.+)$/i.exec(text);
  if (labelled) text = labelled[1].trim();
  if (!/^[A-Ha-h]+(?:\s*[,，、/]\s*[A-Ha-h]+|\s+[A-Ha-h]+)*$/.test(text)) {
    return { letters: [], present: true, invalid: true };
  }
  const letters = text.replace(/[^A-Ha-h]/g, '').toUpperCase().split('');
  return { letters: [...new Set(letters)].sort(), present: true, invalid: false };
}

/** 案例分值只接受真实数值或「10」「10分」；区间/文字/非正数一律 null。 */
function parsePoints(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v === 'string') {
    const m = /^(\d+(?:\.\d+)?)\s*分?$/.exec(v.trim());
    if (m) {
      const n = Number(m[1]);
      return n > 0 ? n : null;
    }
  }
  return null;
}

function parseSub(v: unknown): OfflineSubQuestion {
  const r = asRecord(v);
  const { options, answer: boolAnswer, invalid: optionsInvalid } = parseOptions(r.options);
  const explicit = parseAnswer(r.answer ?? r.correctAnswer);
  const sameSet = (a: string[], b: string[]) =>
    a.length === b.length && a.every((x) => b.includes(x));
  const answerConflict =
    explicit.present && !explicit.invalid && boolAnswer.length > 0 &&
    !sameSet(explicit.letters, boolAnswer);
  let reference = asText(
    r.reference ?? r.referencePoints ?? r.referenceAnswer ?? r.answerText ??
      r.analysis ?? r.explanation,
  );
  // 案例子问的 answer 若为整段文字（非字母表示），作参考要点保留，不当选择题答案猜。
  if (!reference && typeof r.answer === 'string' && explicit.invalid && r.answer.trim().length > 1) {
    reference = r.answer.trim();
  }
  return {
    stem: asText(r.stem ?? r.question ?? r.prompt ?? r.title),
    options,
    answer: explicit.present && !explicit.invalid ? explicit.letters : boolAnswer,
    explanation: asText(r.explanation ?? r.analysis),
    reference,
    points: parsePoints(r.points ?? r.score ?? r.maxScore),
    answerInvalid: explicit.invalid
      ? '答案不是明确支持的表示（单字母/字母串/带标签字母串/单字母数组）'
      : optionsInvalid,
    answerConflict,
    imageRef: asText(r.imageRef ?? r.imageUrl ?? r.image_url) || null,
    imageRequired: r.imageRequired === true || r.missingImage === true,
  };
}

function parseMaterial(v: unknown): OfflineMaterial {
  const r = asRecord(v);
  const paper = asRecord(r.paper);
  const subsRaw = Array.isArray(r.subQuestions)
    ? r.subQuestions
    : Array.isArray(r.subQuestionsMd)
      ? r.subQuestionsMd
      : null;
  const material = firstText(r.material, r.scenario, r.promptMd, r.prompt, r.stem, r.title);
  // 逐子问展开：历史脚本只读 subQuestionsMd[0]，此处全部保留；
  // 无子问数组时，材料本身作为唯一子问（综合单题形态）。
  const subQuestions = subsRaw
    ? subsRaw.map(parseSub)
    : [
        parseSub({
          stem: material,
          options: r.options,
          answer: r.answer,
          explanation: r.explanation ?? r.analysis,
          reference: r.reference ?? r.referencePoints ?? r.referenceAnswer ?? r.answerText,
          points: r.points ?? r.score ?? r.maxScore,
          imageRef: r.imageRef ?? r.imageUrl,
          imageRequired: r.imageRequired ?? r.missingImage,
        }),
      ];
  const yearRaw = r.examYear ?? r.year;
  const sessionRaw = asText(r.examSession ?? r.session).toLowerCase();
  return {
    sourceId: asText(r.sourceId ?? r.id ?? r.qid) || 'unknown',
    sourceUrl: asText(r.sourceUrl ?? r.url) || null,
    qualification: asText(r.qualification ?? r.examName ?? paper.name ?? r.paperName),
    subject: parseSubject(r.subject ?? r.kind ?? r.type),
    examYear: typeof yearRaw === 'number' ? yearRaw : null,
    examSession:
      sessionRaw === 'spring' || sessionRaw === 'autumn'
        ? sessionRaw
        : sessionRaw.includes('上')
          ? 'spring'
          : sessionRaw.includes('下')
            ? 'autumn'
            : null,
    questionNo: typeof r.questionNo === 'number' ? r.questionNo : null,
    material,
    expectedSubQuestions:
      typeof r.expectedSubQuestions === 'number' ? r.expectedSubQuestions : null,
    imageRef: asText(r.imageRef ?? r.imageUrl ?? r.image_url) || null,
    imageRequired: r.imageRequired === true || r.missingImage === true,
    subQuestions,
  };
}

/**
 * 离线解析：只处理本地字符串/对象，不发任何网络请求。
 * HTML 输入只抽取内嵌 __NEXT_DATA__ JSON；登录页、无题目页、
 * 坏 JSON 一律记解析失败（写入为 0 由导入层保证）。
 */
export function parseOfflineSource(input: unknown): OfflineParseResult {
  if (typeof input === 'string') {
    const text = input.trim();
    if (!text) return { materials: [], sourceLinks: 0, parseFailures: [{ reason: '空输入' }] };
    if (text.startsWith('<')) {
      const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(text);
      if (!m) {
        const login = /登录|login|sign[\s_-]*in/i.test(text);
        return {
          materials: [],
          sourceLinks: 0,
          parseFailures: [{ reason: login ? '登录页，无题目数据' : '页面无题目数据' }],
        };
      }
      try {
        const pageProps = asRecord(asRecord(JSON.parse(m[1])).props).pageProps;
        const props = asRecord(pageProps);
        for (const kind of ['select', 'case', 'essay']) {
          const q = asRecord(props[kind]);
          if (q.id != null) {
            return parseOfflineSource([{ ...q, subject: kind }]);
          }
        }
        return { materials: [], sourceLinks: 0, parseFailures: [{ reason: '页面无题目数据' }] };
      } catch {
        return { materials: [], sourceLinks: 0, parseFailures: [{ reason: '内嵌 JSON 解析失败' }] };
      }
    }
    // JSON 或 JSONL
    try {
      return parseOfflineSource(JSON.parse(text));
    } catch {
      const rows: unknown[] = [];
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          rows.push(JSON.parse(line));
        } catch {
          return { materials: [], sourceLinks: 0, parseFailures: [{ reason: 'JSON/JSONL 解析失败' }] };
        }
      }
      return parseOfflineSource(rows);
    }
  }
  const list = Array.isArray(input)
    ? input
    : Array.isArray(asRecord(input).records)
      ? (asRecord(input).records as unknown[])
      : Array.isArray(asRecord(input).materials)
        ? (asRecord(input).materials as unknown[])
        : null;
  if (!list) {
    return { materials: [], sourceLinks: 0, parseFailures: [{ reason: '输入结构不正确：需要数组或 { records: [] }' }] };
  }
  const materials = list.map(parseMaterial);
  return {
    materials,
    sourceLinks: materials.filter((m) => m.sourceUrl).length,
    parseFailures: [],
  };
}

export interface OfflineCollectResult {
  requests: number;
  blocked: boolean;
  reason: string;
  materials: OfflineMaterial[];
}

/**
 * 联网采集开关：默认关闭。未同时 networkEnabled=true 且
 * authorized=true 时绝不调用 fetcher（请求数 0）。
 * 即使开启，也只调用注入的 fetcher——本模块不内置任何站点地址、
 * 凭据或抓取策略；真实联网须另行确认授权后由调用方注入。
 */
export async function collectOfflineSource(input: {
  urls: string[];
  networkEnabled?: boolean;
  authorized?: boolean;
  fetcher?: (url: string) => Promise<string>;
}): Promise<OfflineCollectResult> {
  if (!input.networkEnabled || !input.authorized || !input.fetcher) {
    return {
      requests: 0,
      blocked: true,
      reason: '联网默认关闭且未确认授权，未发任何请求',
      materials: [],
    };
  }
  const materials: OfflineMaterial[] = [];
  let requests = 0;
  for (const url of input.urls) {
    requests += 1;
    const html = await input.fetcher(url);
    materials.push(...parseOfflineSource(html).materials);
  }
  return { requests, blocked: false, reason: '', materials };
}

function norm(s: string): string {
  return s.replace(/\s+/g, '').toLowerCase();
}
function fingerprint(parts: string[]): string {
  return createHash('sha256').update(parts.map(norm).join('\u0000')).digest('hex').slice(0, 24);
}

/** 待审导入的稳定 content_key：来源+科目+期次+原题号+子问序。 */
export function offlineContentKey(m: OfflineMaterial, subIndex: number): string {
  const period = m.examYear ? `${m.examYear}-${m.examSession ?? 'unknown'}` : 'unknown-period';
  return `offline-${m.subject ?? 'unknown'}-${period}-${m.questionNo ?? m.sourceId}-${subIndex + 1}`;
}

interface ExistingRow {
  content_key: string | null;
  stem: string;
  options_json: string;
  answer_json: string;
  explanation: string;
  review_status: string;
}

/** 已随合规材料落库的站内图引用；外部 https 引用不复制、不落库。 */
const LOCAL_IMAGE_REF = /^\/api\/diagrams\/[a-z0-9-]+\.svg$/;

/**
 * 文本字段内嵌图片扫描（#102 独立测试 P2）：题干/材料/选项/解析/
 * 案例 scenario/prompt/reference 里以 markdown `![图](…)`（含引用式）
 * 或 `<img …>` 内嵌的图片，即使未标 imageRequired、无 imageRef，
 * 也不能当完整题落库——外部 http(s)（含协议相对）图未随合规材料
 * 落库、不复制未授权图片；站内 `/api/diagrams/*.svg` 内嵌同样只
 * 预览，因为文本字段在前端纯文本渲染、内嵌标记不会显示为图片，
 * 综合题须改走 imageRef 字段随题保存（现有口径），案例规范无图
 * 字段、带图整组只预览。相对路径/data: 等非站内引用同理。
 * 纯文字「如图所示」、普通链接/裸 URL 文本不拦（非内嵌图标记）。
 */
function embeddedImageProblems(
  fields: [string, string][],
  subject: OfflineSubject,
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const add = (field: string, rawTarget: string) => {
    const target = rawTarget.replace(/&amp;/gi, '&').trim();
    const key = `${field}\u0000${target}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (/^https?:\/\//i.test(target) || target.startsWith('//')) {
      problems.push(`${field}内嵌外部图片（${target}），未随合规材料落库，不复制未授权图片`);
    } else if (LOCAL_IMAGE_REF.test(target)) {
      problems.push(
        subject === 'case'
          ? `${field}内嵌站内图片（${target}），案例规范无图字段，带图案例整组只预览`
          : `${field}内嵌站内图片（${target}），文本字段纯文本渲染不显示内嵌标记，须改走 imageRef 字段随题保存`,
      );
    } else {
      problems.push(
        `${field}内嵌图片引用（${target || '无目标'}）非已落库站内图，文本字段纯文本渲染不显示内嵌标记`,
      );
    }
  };
  for (const [field, text] of fields) {
    if (!text) continue;
    // markdown 行内图：![alt](target)、![alt](<target> "标题")，
    // alt 可含一层嵌套括号，标题可用引号或括号
    for (const m of text.matchAll(
      /!\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*(?:<([^>\s]*)>|([^\s)]*))(?:\s+(?:["'][^"']*["']|\([^)]*\)))?\s*\)/g,
    )) {
      add(field, m[1] ?? m[2] ?? '');
    }
    // markdown 引用式图：![alt][id] / ![alt][] / 快捷式 ![alt]，
    // 目标取同文本内定义，无定义也按内嵌图标记处理
    for (const m of text.matchAll(/!\[([^\]]*)\](?:\[([^\]]*)\]|(?![\[(]))/g)) {
      const id = (m[2] || m[1]).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const def = id
        ? new RegExp(`^\\s{0,3}\\[${id}\\]:\\s*<?([^\\s>]+)>?`, 'im').exec(text)
        : null;
      add(field, def?.[1] ?? '');
    }
    // HTML/SVG 图标签：<img src/srcset>、<picture><source srcset>、<image href>，引号可有可无
    for (const m of text.matchAll(/<\s*(?:img|image|source)\b([^>]*)>/gi)) {
      const attrs = m[1];
      let found = false;
      for (const a of attrs.matchAll(
        /\b(?:src|href|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`>]+))/gi,
      )) {
        found = true;
        const v = a[1] ?? a[2] ?? (a[3] ?? '').replace(/\/$/, '');
        add(field, v);
      }
      for (const a of attrs.matchAll(
        /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`>]+))/gi,
      )) {
        found = true;
        const set = a[1] ?? a[2] ?? (a[3] ?? '').replace(/\/$/, '');
        for (const cand of set.split(',')) {
          const url = cand.trim().split(/\s+/)[0];
          if (url) add(field, url);
        }
      }
      if (!found) add(field, '');
    }
  }
  return problems;
}

/** 案例内容指纹串：材料 + 每小问 prompt/reference/points（现有规范）。 */
function caseContent(m: OfflineMaterial): string {
  return [
    m.material,
    ...m.subQuestions.map((q) => `${q.stem}|${q.reference}|${q.points ?? ''}`),
  ].join('\u0001');
}

/** 已有案例行按同一口径读回；旧不兼容结构（stem/explanation、无 points）读作缺分值。 */
function existingCaseContent(row: { scenario_md: string; questions_json: string }): string {
  let subs: Record<string, unknown>[] = [];
  try {
    const parsed = JSON.parse(row.questions_json) as unknown;
    if (Array.isArray(parsed)) subs = parsed.map(asRecord);
  } catch { /* 坏 JSON 按空处理，与新内容必不相等 -> 冲突不覆盖 */ }
  return [
    row.scenario_md,
    ...subs.map((q) =>
      `${asText(q.prompt ?? q.stem)}|${asText(q.reference ?? q.explanation)}|` +
      `${typeof q.points === 'number' ? q.points : ''}`),
  ].join('\u0001');
}

function classify(
  db: Db | null,
  parsed: OfflineParseResult,
): { preview: OfflinePreview; importable: { material: OfflineMaterial; sub: OfflineSubQuestion; subIndex: number }[] } {
  const items: OfflinePreviewItem[] = [];
  const importable: { material: OfflineMaterial; sub: OfflineSubQuestion; subIndex: number }[] = [];
  const counts: OfflineCounts = {
    sourceLinks: parsed.sourceLinks,
    parsedMaterials: parsed.materials.length,
    subQuestions: 0,
    pendingNew: 0,
    playableNew: 0,
    duplicates: 0,
    conflicts: 0,
    incomplete: 0,
    skippedQualification: 0,
    needsConfirmation: 0,
    previewOnly: 0,
    parseFailures: parsed.parseFailures.length,
  };

  const existing: ExistingRow[] = db
    ? (db
        .prepare('SELECT content_key, stem, options_json, answer_json, explanation, review_status FROM questions')
        .all() as ExistingRow[])
    : [];
  const existingCases = db
    ? (db.prepare('SELECT content_key, title, scenario_md, questions_json FROM case_materials').all() as {
        content_key: string | null;
        title: string;
        questions_json: string;
        scenario_md: string;
      }[])
    : [];
  const byKey = new Map(existing.filter((r) => r.content_key).map((r) => [r.content_key!, r]));
  const byStem = new Map(existing.map((r) => [norm(r.stem), r]));
  // 批内已见：core=题干+选项+答案，full=core+解析。解析不同是冲突，不是精确重复。
  const seenInBatch = new Map<string, { core: string; full: string }>();
  const seenStemInBatch = new Map<string, { core: string; full: string }>();

  const push = (
    m: OfflineMaterial,
    subIndex: number,
    status: OfflineItemStatus,
    reason: string,
    stem: string,
  ) => {
    items.push({
      sourceId: m.sourceId,
      subject: m.subject,
      questionNo: m.questionNo,
      subIndex,
      status,
      reason,
      stemPreview: stem.slice(0, 60),
    });
    if (status === 'duplicate') counts.duplicates += 1;
    else if (status === 'conflict') counts.conflicts += 1;
    else if (status === 'incomplete') counts.incomplete += 1;
    else if (status === 'skipped_qualification') counts.skippedQualification += 1;
    else if (status === 'needs_confirmation') counts.needsConfirmation += 1;
    else if (status === 'preview_only') counts.previewOnly += 1;
  };

  for (const m of parsed.materials) {
    counts.subQuestions += m.subQuestions.length;
    // 反例 1：资格隔离。同期同号混入其他资格或资格缺失，
    // 不得当成系统架构设计师；跳过/待确认单列计数。
    const qualBypass =
      ARCHITECT.test(m.qualification) &&
      (OTHER_QUALIFICATION.test(m.qualification) || /非系统架构|不是系统架构|不含系统架构/.test(m.qualification));
    if (!ARCHITECT.test(m.qualification) || qualBypass) {
      const other = OTHER_QUALIFICATION.test(m.qualification) && !qualBypass;
      m.subQuestions.forEach((sub, i) =>
        push(
          m,
          i,
          other ? 'skipped_qualification' : 'needs_confirmation',
          other ? `资格为「${m.qualification}」，非系统架构设计师，跳过` : '资格缺失或含异资格/否定表述，待确认，只预览',
          sub.stem || m.material,
        ),
      );
      continue;
    }
    if (!m.subject) {
      m.subQuestions.forEach((sub, i) =>
        push(m, i, 'needs_confirmation', '科目缺失或无法识别，待确认，只预览', sub.stem || m.material),
      );
      continue;
    }
    if (
      m.expectedSubQuestions != null &&
      m.expectedSubQuestions !== m.subQuestions.length
    ) {
      m.subQuestions.forEach((sub, i) =>
        push(m, i, 'incomplete', `子问数 ${m.subQuestions.length} 与期望 ${m.expectedSubQuestions} 不符，整组只预览`, sub.stem || m.material),
      );
      continue;
    }
    if (m.subject === 'essay') {
      // 现有结构无论文题面隔离区：只预览，不写入、不回填。
      m.subQuestions.forEach((sub, i) =>
        push(m, i, 'preview_only', '论文题面无隔离存储，只预览', sub.stem || m.material),
      );
      continue;
    }
    if (m.subject === 'case') {
      const key = offlineContentKey(m, 0);
      // 文本内嵌图（材料/scenario、子问 prompt/reference、选项）：
      // 整组 incomplete 只预览，优先于子问总数不明的待确认口径。
      const embedded = embeddedImageProblems(
        [
          ['案例材料（scenario）', m.material],
          ...m.subQuestions.flatMap((q, qi): [string, string][] => [
            [`案例子问${qi + 1} prompt`, q.stem],
            [`案例子问${qi + 1}参考要点（reference）`, q.reference],
            ...q.options.map(
              (o, oi): [string, string] => [`案例子问${qi + 1}选项${oi + 1}`, o],
            ),
          ]),
        ],
        'case',
      );
      if (embedded.length > 0 && m.expectedSubQuestions == null) {
        const reason =
          `案例残缺：${embedded.join('；')}；expectedSubQuestions 未提供、子问总数不明，整组只预览`;
        m.subQuestions.forEach((sub, i) => push(m, i, 'incomplete', reason, sub.stem || m.material));
        if (m.subQuestions.length === 0) push(m, 0, 'incomplete', reason, m.material);
        continue;
      }
      // 子问总数不明：整组完整性无法确认，待确认只预览，不宣称已完整。
      if (m.expectedSubQuestions == null) {
        m.subQuestions.forEach((sub, i) =>
          push(m, i, 'needs_confirmation',
            'expectedSubQuestions 未提供，案例子问总数不明，整组待确认只预览', sub.stem || m.material),
        );
        if (m.subQuestions.length === 0) push(m, 0, 'needs_confirmation', 'expectedSubQuestions 未提供且案例无子问，待确认只预览', m.material);
        continue;
      }
      // 适配现有规范 {prompt, reference, points}：缺材料/子问/参考要点/真实
      // 分值、含选项结构、或所需图未随合规材料落库，整组 incomplete 只预览，
      // 不编造分值或要点，不复制未授权图片。
      const problems: string[] = [];
      if (!m.material) problems.push('案例材料缺失');
      if (m.subQuestions.length === 0) problems.push('案例无子问');
      if (m.subQuestions.some((q) => !q.stem)) problems.push('子问题干（prompt）缺失');
      if (m.subQuestions.some((q) => !q.reference)) problems.push('子问参考要点（reference）缺失，不编造');
      if (m.subQuestions.some((q) => q.points == null)) problems.push('子问真实分值（points）缺失或非法，不编造');
      if (m.subQuestions.some((q) => q.options.some((o) => o.trim()))) {
        problems.push('子问含选项结构，与现有案例规范不兼容');
      }
      const imageSub = m.subQuestions.find((q) => q.imageRequired || q.imageRef);
      if (m.imageRequired || m.imageRef || imageSub) {
        const ref = imageSub?.imageRef ?? m.imageRef;
        problems.push(
          `所需图未随合规材料落库（来源图引用 ${ref ?? '无'}），不复制未授权图片`,
        );
      }
      problems.push(...embedded);
      if (problems.length > 0) {
        const reason = `案例残缺：${problems.join('；')}，整组只预览`;
        m.subQuestions.forEach((sub, i) => push(m, i, 'incomplete', reason, sub.stem || m.material));
        if (m.subQuestions.length === 0) push(m, 0, 'incomplete', reason, m.material);
        continue;
      }
      const caseFp = fingerprint([caseContent(m)]);
      const existingCase = existingCases.find((r) => r.content_key === key);
      const batchSeen = seenInBatch.get(key);
      if (existingCase || batchSeen) {
        const sameCase = existingCase
          ? norm(existingCaseContent(existingCase)) === norm(caseContent(m))
          : batchSeen!.full === caseFp;
        m.subQuestions.forEach((sub, i) =>
          push(m, i, sameCase ? 'duplicate' : 'conflict',
            sameCase ? '案例材料已存在（含参考要点与分值一致），重复导入不新增'
              : '同 key 案例材料/参考要点/分值不同，冲突不覆盖', sub.stem),
        );
        continue;
      }
      seenInBatch.set(key, { core: caseFp, full: caseFp });
      counts.pendingNew += 1; // 案例按材料计 1 条待审
      m.subQuestions.forEach((sub, i) => {
        push(m, i, 'new',
          '案例材料整组进待审区（prompt/reference/points 逐子问保留）；资格来源未核实，待审核确认，不视为已完整',
          sub.stem);
        importable.push({ material: m, sub, subIndex: i });
      });
      continue;
    }
    // comprehensive：逐子问分类（反例 3：5 子问逐问保留）
    m.subQuestions.forEach((sub, i) => {
      const subStem = sub.stem;
      // 共享材料保留（#102 第二轮退回）：material 非空且与子问不同时，
      // 按明确分隔把材料原文拼进每个子问的 pending 题干，子问脱离
      // 材料组单独审核/作答时仍完整；material===stem（单题形态或
      // 同文）不重复拼接；material 为空只留子问。材料别名入口
      // （material/scenario/promptMd/prompt/stem/title）已在
      // parseMaterial 统一归入 m.material，此处一并覆盖。案例材料
      // 走 case_materials.scenario_md、论文只预览，均不在此拼接。
      // 有效题干同时用于校验、指纹/重复冲突判定与落库：材料变更
      // 同 key 判冲突不覆盖，同子问不同材料不误判重复。
      const hasSharedMaterial = Boolean(m.material && subStem && m.material !== subStem);
      const stem = hasSharedMaterial
        ? `【共享材料】\n${m.material}\n\n【问题】\n${subStem}`
        : subStem;
      // 缺图不能入库：所需图（或外部图引用）未随合规材料落库即 incomplete。
      // 只有已落库的站内图引用可随题保存；外部 https 引用保留在诊断里，
      // 不复制未授权图片，也不把图悄悄丢掉后当完整题入库。
      const imageRef = sub.imageRef ?? m.imageRef;
      const imageRequired = sub.imageRequired || m.imageRequired;
      const imageProblem =
        (imageRequired && !(imageRef && LOCAL_IMAGE_REF.test(imageRef))) ||
        (!imageRequired && imageRef != null && !LOCAL_IMAGE_REF.test(imageRef));
      // 文本内嵌图与 imageRef 口径并列：共享材料内嵌图约束每个子问
      // （含图仍只预览，不因材料拼入题干而落库），子问题干/选项/
      // 解析内嵌图只拦该子问；单题形态 material 与子问同文不重复
      // 扫；拼接后的有效题干不再整段扫，避免材料内嵌图重复诊断。
      // 纯文字「如图所示」无标记不拦。
      const embedded = embeddedImageProblems(
        [
          ...(m.material && m.material !== subStem
            ? [['共享材料', m.material] as [string, string]]
            : []),
          ['题干', subStem] as [string, string],
          ...sub.options.map(
            (o, oi): [string, string] => [`选项${'ABCDEFGH'[oi] ?? oi + 1}`, o],
          ),
          ['解析', sub.explanation] as [string, string],
        ],
        'comprehensive',
      );
      if (imageProblem || embedded.length > 0) {
        const parts = [
          ...(imageProblem
            ? [`所需图未随合规材料落库（来源图引用 ${imageRef ?? '无'}），不复制未授权图片`]
            : []),
          ...embedded,
        ];
        push(m, i, 'incomplete', `${parts.join('；')}，只预览`, stem || m.material);
        return;
      }
      if (sub.answerInvalid) {
        push(m, i, 'incomplete', `残缺：${sub.answerInvalid}，不猜字母，只预览`, stem || m.material);
        return;
      }
      if (sub.answerConflict) {
        push(m, i, 'needs_confirmation',
          '显式答案与选项布尔标记（isCorrect）冲突，待确认，不猜字母，只预览', stem || m.material);
        return;
      }
      const valid = validateQuestion({
        stem,
        options: sub.options,
        answer: sub.answer,
        explanation: sub.explanation,
        subject: 'comprehensive',
      });
      const emptyOption = sub.options.some((o) => !o.trim());
      if (!valid.ok || emptyOption || !subStem) {
        push(m, i, 'incomplete',
          emptyOption ? '选项缺失或为空（含字母不连续），只预览'
            : !subStem ? '子问题干缺失，只预览（共享材料不代替子问）'
            : `残缺：${valid.ok ? '' : valid.reason}，只预览`, stem || m.material);
        return;
      }
      const key = offlineContentKey(m, i);
      const normSub = { ...sub, stem, options: valid.question.options, answer: valid.question.answer, imageRef };
      // 解析纳入精确重复判定：同题同选项同答案但解析不同 = 解析冲突单列，
      // 不覆盖已有解析；解析也相同才算精确重复。
      const core = fingerprint([stem, ...normSub.options, normSub.answer.join('')]);
      const full = fingerprint([stem, ...normSub.options, normSub.answer.join(''), sub.explanation]);
      const judge = (seen: { core: string; full: string }, where: string): boolean => {
        if (seen.full === full) {
          push(m, i, 'duplicate', `${where}已存在（题干/选项/答案/解析一致），重复不新增`, stem);
          return true;
        }
        push(m, i, 'conflict',
          seen.core === core
            ? `${where}同题同选项同答案但解析不同，解析冲突单列供审核，不覆盖`
            : `${where}同 key/同题干内容不同（同号异题、选项换序或答案不同），冲突不覆盖、不自动回填`,
          stem);
        return true;
      };
      const batchByKey = seenInBatch.get(key);
      if (batchByKey) { judge(batchByKey, '本批内'); return; }
      const batchByStem = seenStemInBatch.get(norm(stem));
      if (batchByStem) { judge(batchByStem, '本批内'); return; }
      seenInBatch.set(key, { core, full });
      seenStemInBatch.set(norm(stem), { core, full });
      const existingJudge = (row: ExistingRow, where: string) => {
        let opts: string[] = [];
        let ans: string[] = [];
        try { opts = JSON.parse(row.options_json) as string[]; } catch { /* 坏数据按不同处理 */ }
        try { ans = JSON.parse(row.answer_json) as string[]; } catch { /* 同上 */ }
        return judge({
          core: fingerprint([row.stem, ...opts, ans.join('')]),
          full: fingerprint([row.stem, ...opts, ans.join(''), row.explanation ?? '']),
        }, where);
      };
      const sameKey = byKey.get(key);
      if (sameKey) { existingJudge(sameKey, '已有题'); return; }
      const sameStem = byStem.get(norm(stem));
      if (sameStem) { existingJudge(sameStem, '已有题'); return; }
      counts.pendingNew += 1;
      push(m, i, 'new',
        '新增进待审区（pending，不组卷不预测）；资格来源未核实，待审核确认，不视为已完整' +
          (hasSharedMaterial ? '；共享材料已按【共享材料】/【问题】分隔保留于题干' : '') +
          (m.expectedSubQuestions == null && m.subQuestions.length > 1
            ? '；expectedSubQuestions 未提供，子问总数未核实'
            : ''),
        stem);
      importable.push({ material: m, sub: normSub, subIndex: i });
    });
  }
  return { preview: { counts, items }, importable };
}

/** 默认预览：不写库。db 为 null 时只做结构分类（重复/冲突仅查批内）。 */
export function previewOfflineImport(db: Db | null, parsed: OfflineParseResult): OfflinePreview {
  return classify(db, parsed).preview;
}

export interface OfflineImportReport extends OfflinePreview {
  applied: boolean;
  insertedQuestions: number;
  insertedCases: number;
}

/**
 * 显式导入：单事务，只写分类为 new 的综合子问（questions pending）
 * 与案例材料（case_materials pending）。任一失败整体回滚。
 * 解析失败、冲突、残缺、跳过、待确认、只预览一律不写。
 */
export function applyOfflineImport(
  db: Db,
  adminId: number,
  parsed: OfflineParseResult,
): OfflineImportReport {
  const { preview, importable } = classify(db, parsed);
  let insertedQuestions = 0;
  let insertedCases = 0;
  let insertedCaseSubQuestions = 0;
  if (parsed.parseFailures.length > 0 && parsed.materials.length === 0) {
    return { ...preview, applied: true, insertedQuestions: 0, insertedCases: 0 };
  }
  const caseDone = new Set<string>();
  db.transaction(() => {
    const batch = db
      .prepare(
        `INSERT INTO import_batches (created_by, channel, filename, provenance, total, accepted, rejected)
         VALUES (?, 'json', 'offline-source', 'import', ?, 0, 0)`,
      )
      .run(adminId, preview.counts.subQuestions);
    const batchId = Number(batch.lastInsertRowid);
    const insertQ = db.prepare(
      `INSERT INTO questions
         (content_key, subject, qtype, stem, options_json, answer_json, explanation,
          provenance, review_status, exam_year, exam_session, image_ref,
          source_note, created_by, import_batch_id)
       VALUES (?, 'comprehensive', ?, ?, ?, ?, ?, 'import', 'pending', ?, ?, ?, ?, ?, ?)`,
    );
    const insertCase = db.prepare(
      `INSERT INTO case_materials
         (content_key, title, scenario_md, questions_json, provenance, review_status, source_note, created_by)
       VALUES (?, ?, ?, ?, 'import', 'pending', ?, ?)`,
    );
    for (const { material: m, sub, subIndex } of importable) {
      const sourceNote =
        `离线适配导入（待审）· 来源ID ${m.sourceId}` +
        (m.questionNo != null ? ` · 原题号 ${m.questionNo}` : '') +
        (m.sourceUrl ? ` · ${m.sourceUrl}` : '');
      if (m.subject === 'case') {
        const key = offlineContentKey(m, 0);
        if (caseDone.has(key)) continue;
        caseDone.add(key);
        insertCase.run(
          key,
          m.material.slice(0, 80),
          m.material,
          // 现有案例规范 {prompt, reference, points}，与 exam.ts 列表/模拟/自评同构。
          JSON.stringify(
            m.subQuestions.map((s) => ({
              prompt: s.stem,
              reference: s.reference,
              points: s.points,
            })),
          ),
          sourceNote,
          adminId,
        );
        insertedCases += 1;
        insertedCaseSubQuestions += m.subQuestions.length;
      } else {
        insertQ.run(
          offlineContentKey(m, subIndex),
          sub.answer.length > 1 ? 'multiple' : 'single',
          sub.stem,
          JSON.stringify(sub.options),
          JSON.stringify(sub.answer),
          sub.explanation,
          m.examYear,
          m.examSession,
          // 只保存已随合规材料落库的站内图引用；外部引用在分类阶段已标残缺。
          sub.imageRef && LOCAL_IMAGE_REF.test(sub.imageRef) ? sub.imageRef : null,
          sourceNote,
          adminId,
          batchId,
        );
        insertedQuestions += 1;
      }
    }
    const acceptedSubQuestions = insertedQuestions + insertedCaseSubQuestions;
    db.prepare('UPDATE import_batches SET accepted = ?, rejected = ? WHERE id = ?').run(
      acceptedSubQuestions,
      preview.counts.subQuestions - acceptedSubQuestions,
      batchId,
    );
  })();
  return { ...preview, applied: true, insertedQuestions, insertedCases };
}
