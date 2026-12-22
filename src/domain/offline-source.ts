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

function parseOptions(v: unknown): { options: string[]; answer: string[] } {
  if (Array.isArray(v)) {
    const options: string[] = [];
    const answer: string[] = [];
    v.forEach((o, i) => {
      if (typeof o === 'string') options.push(o.trim());
      else {
        const rec = asRecord(o);
        options.push(asText(rec.text ?? rec.label ?? rec.content));
        if (rec.isCorrect === true || rec.correct === true) {
          answer.push('ABCDEFGH'[i]);
        }
      }
    });
    return { options, answer };
  }
  const rec = asRecord(v);
  const keys = Object.keys(rec).filter((k) => /^[A-Ha-h]$/.test(k)).sort();
  const max = Math.max(...keys.map((k) => 'ABCDEFGH'.indexOf(k.toUpperCase())));
  const options: string[] = [];
  for (let i = 0; i <= max; i++) options.push(asText(rec['ABCDEFGH'[i]] ?? rec['abcdefgh'[i]]));
  return { options, answer: [] };
}

function parseAnswer(v: unknown): string[] {
  if (Array.isArray(v)) {
    return [...new Set(v.map((a) => asText(a).toUpperCase()).filter((a) => /^[A-H]$/.test(a)))];
  }
  return [...new Set(asText(v).toUpperCase().replace(/[^A-H]/g, '').split(''))];
}

function parseSub(v: unknown): OfflineSubQuestion {
  const r = asRecord(v);
  const { options, answer } = parseOptions(r.options);
  const explicit = parseAnswer(r.answer ?? r.correctAnswer);
  return {
    stem: asText(r.stem ?? r.question ?? r.prompt ?? r.title),
    options,
    answer: explicit.length ? explicit : answer,
    explanation: asText(r.explanation ?? r.analysis),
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
  const material = asText(r.material ?? r.scenario ?? r.promptMd ?? r.prompt ?? r.stem ?? r.title);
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
  review_status: string;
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
        .prepare('SELECT content_key, stem, options_json, answer_json, review_status FROM questions')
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
  const seenInBatch = new Map<string, string>(); // contentKey -> fingerprint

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
      const incomplete =
        !m.material || m.subQuestions.length === 0 || m.subQuestions.some((s) => !s.stem);
      if (incomplete) {
        m.subQuestions.forEach((sub, i) =>
          push(m, i, 'incomplete', '案例材料或子问残缺，只预览', sub.stem || m.material),
        );
        if (m.subQuestions.length === 0) push(m, 0, 'incomplete', '案例无子问，只预览', m.material);
        continue;
      }
      const existingCase = existingCases.find((r) => r.content_key === key);
      if (existingCase || seenInBatch.has(key)) {
        const caseFp = fingerprint([
          m.material,
          ...m.subQuestions.map((q) => `${q.stem}|${q.options.join('|')}|${q.answer.join('')}|${q.explanation}`),
        ]);
        const sameCase = existingCase
          ? norm(existingCase.scenario_md) === norm(m.material) &&
            norm(
              (JSON.parse(existingCase.questions_json) as { stem: string; options: string[]; answer: string[]; explanation: string }[])
                .map((q) => `${q.stem}|${q.options.join('|')}|${q.answer.join('')}|${q.explanation}`)
                .join(''),
            ) ===
              norm(m.subQuestions.map((q) => `${q.stem}|${q.options.join('|')}|${q.answer.join('')}|${q.explanation}`).join(''))
          : seenInBatch.get(key) === caseFp;
        m.subQuestions.forEach((sub, i) =>
          push(m, i, sameCase ? 'duplicate' : 'conflict',
            sameCase ? '案例材料已存在，重复导入不新增' : '同 key 案例材料不同，冲突不覆盖', sub.stem),
        );
        continue;
      }
      seenInBatch.set(key, fingerprint([m.material, ...m.subQuestions.map((q) => `${q.stem}|${q.options.join('|')}|${q.answer.join('')}|${q.explanation}`)]));
      counts.pendingNew += 1; // 案例按材料计 1 条待审
      m.subQuestions.forEach((sub, i) => {
        push(m, i, 'new', '案例材料整组进待审区（逐子问保留）', sub.stem);
        importable.push({ material: m, sub, subIndex: i });
      });
      continue;
    }
    // comprehensive：逐子问分类（反例 3：5 子问逐问保留）
    m.subQuestions.forEach((sub, i) => {
      const stem = sub.stem;
      const missingImage = sub.imageRequired && !sub.imageRef;
      const valid = validateQuestion({
        stem,
        options: sub.options,
        answer: sub.answer,
        explanation: sub.explanation,
        subject: 'comprehensive',
      });
      const emptyOption = sub.options.some((o) => !o.trim());
      if (!valid.ok || missingImage || emptyOption || !stem) {
        push(m, i, 'incomplete',
          missingImage ? '缺图，只预览'
            : emptyOption ? '选项缺失或为空（含字母不连续），只预览'
            : !stem ? '子问题干缺失，只预览'
            : `残缺：${valid.ok ? '' : valid.reason}，只预览`, stem || m.material);
        return;
      }
      const key = offlineContentKey(m, i);
      const normSub = { ...sub, stem, options: valid.question.options, answer: valid.question.answer };
      const fp = fingerprint([stem, ...normSub.options, normSub.answer.join('')]);
      const batchFp = seenInBatch.get(key);
      if (batchFp) {
        // 反例 2：同号异题/同 key 不同答案——冲突，不覆盖、不回填。
        push(m, i, batchFp === fp ? 'duplicate' : 'conflict',
          batchFp === fp ? '本批内重复' : '同 key 内容不同（同号异题或答案不同），冲突不覆盖', stem);
        return;
      }
      seenInBatch.set(key, fp);
      const sameKey = byKey.get(key);
      if (sameKey) {
        const sameContent =
          norm(sameKey.stem) === norm(stem) &&
          norm(JSON.parse(sameKey.options_json).join('|')) === norm(normSub.options.join('|')) &&
          norm(JSON.parse(sameKey.answer_json).join('')) === norm(normSub.answer.join(''));
        push(m, i, sameContent ? 'duplicate' : 'conflict',
          sameContent ? '已存在，重复导入不新增' : '同 key 与已有题不同，冲突不覆盖已有题及解析', stem);
        return;
      }
      const sameStem = byStem.get(norm(stem));
      if (sameStem) {
        const sameOptions =
          norm(JSON.parse(sameStem.options_json).join('|')) === norm(normSub.options.join('|'));
        const sameAnswer =
          norm(JSON.parse(sameStem.answer_json).join('')) === norm(normSub.answer.join(''));
        if (sameOptions && sameAnswer) {
          push(m, i, 'duplicate', '题干选项答案与已有题一致，重复不新增', stem);
        } else {
          // 选项换序/答案字母不同：不按相似度或答案字母自动回填。
          push(m, i, 'conflict', '同题干但选项顺序或答案不同，冲突只预览，不自动回填', stem);
        }
        return;
      }
      counts.pendingNew += 1;
      push(m, i, 'new', '新增进待审区（pending，不组卷不预测）', stem);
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
          JSON.stringify(
            m.subQuestions.map((s) => ({
              stem: s.stem,
              options: s.options,
              answer: s.answer,
              explanation: s.explanation,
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
          null, // 离线不带入第三方图片引用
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
