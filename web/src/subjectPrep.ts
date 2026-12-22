// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/**
 * 三科备考推荐纯函数（无副作用，可单测）。
 *
 * 口径（#107）：案例/论文推荐只用本科目真实数据（已审核案例的实际演练记录、
 * 已有论文主题与个人稿件），不借用综合知识掌握度冒充本科目薄弱度，
 * 不编造考频、排名或百分比。案例自评是本人记录，不是官方分数。
 */

export interface CaseRecommendationInput {
  id: number;
  title: string;
  kpName: string | null;
  myDrills: number;
  myBest: number | null;
  maxScore: number;
}

/**
 * 案例推荐排序：未练优先（按 id 稳定排序）；已练按最高自评得分率升序
 * （得分率低的先复练），同率按演练次数升序、再按 id。
 */
export function recommendCases<T extends CaseRecommendationInput>(
  cases: readonly T[],
  limit = 5,
): T[] {
  const rate = (c: T) =>
    c.myBest !== null && c.maxScore > 0 ? c.myBest / c.maxScore : 1;
  return [...cases]
    .sort((a, b) => {
      const aNew = a.myDrills === 0 ? 0 : 1;
      const bNew = b.myDrills === 0 ? 0 : 1;
      if (aNew !== bNew) return aNew - bNew;
      if (aNew === 1) {
        const byRate = rate(a) - rate(b);
        if (byRate !== 0) return byRate;
        if (a.myDrills !== b.myDrills) return a.myDrills - b.myDrills;
      }
      return a.id - b.id;
    })
    .slice(0, Math.max(0, limit));
}

/** 案例实际记录文案：未练/样本不足如实标示，自评注明非官方分数，不给百分比。 */
export function caseRecordLabel(c: CaseRecommendationInput): string {
  if (c.myDrills === 0) return '未练 · 样本不足';
  const best = c.myBest !== null ? `最高自评 ${c.myBest}/${c.maxScore}（非官方分数）` : '自评记录不完整';
  const sample = c.myDrills < 2 ? ' · 样本不足' : '';
  return `已练 ${c.myDrills} 次 · ${best}${sample}`;
}

export interface EssayRecommendationInput {
  id: number;
  title: string;
  topic: string;
  status: string;
  bodyCount: number;
  outlineCount?: number;
  updatedAt?: string;
}

export type EssayRecommendation =
  | { kind: 'essay'; essayId: number; label: string; note: string }
  | { kind: 'topic'; topic: string; label: string; note: string };

/**
 * 论文推荐：先续写已有草稿（正文多的优先，接近成稿先收尾），
 * 再按已有主题建稿（未写过的主题优先）；不展示任何掌握度百分比。
 */
export function recommendEssays(
  topics: readonly string[],
  essays: readonly EssayRecommendationInput[],
  limit = 5,
): EssayRecommendation[] {
  const drafts = essays
    .filter((e) => e.status !== 'finished')
    // #112：继续入口取最近更新的未完成稿件；无 updatedAt 的旧调用方
    // 沿用正文多优先，避免推荐口径无声漂移。
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
      || b.bodyCount - a.bodyCount || a.id - b.id)
    .map<EssayRecommendation>((e) => ({
      kind: 'essay',
      essayId: e.id,
      label: `继续草稿：${e.title || e.topic || '未命名论文'}`,
      note: [
        e.outlineCount ? `提纲 ${e.outlineCount} 字` : '',
        e.bodyCount > 0 ? `正文 ${e.bodyCount} 字` : '正文未写',
        '草稿',
      ].filter(Boolean).join(' · '),
    }));
  const writtenTopics = new Set(essays.map((e) => e.topic).filter(Boolean));
  const topicItems = [...topics]
    .sort((a, b) => Number(writtenTopics.has(a)) - Number(writtenTopics.has(b)))
    .map<EssayRecommendation>((topic) => ({
      kind: 'topic',
      topic,
      label: `按主题建稿：${topic}`,
      note: writtenTopics.has(topic) ? '该主题已有稿件' : '未写过该主题',
    }));
  return [...drafts, ...topicItems].slice(0, Math.max(0, limit));
}

export interface CaseDraftSnapshot {
  answers: readonly string[];
  selfScore: string;
  tags: readonly string[];
}

/** 案例草稿是否有未提交内容（切换/返回前须提示，不得静默丢弃）。 */
export function hasUnsavedCaseDraft(
  input: CaseDraftSnapshot & { submitted: CaseDraftSnapshot | null },
): boolean {
  const edited =
    input.answers.some((a) => a.trim() !== '') ||
    input.selfScore.trim() !== '' ||
    input.tags.length > 0;
  if (!edited) return false;
  if (!input.submitted) return true;
  // 已提交后未再改动时不算草稿；答案/自评/错因任一改动过仍须提示。
  const same =
    input.answers.length === input.submitted.answers.length &&
    input.answers.every((a, i) => a === input.submitted?.answers[i]) &&
    input.selfScore === input.submitted.selfScore &&
    input.tags.length === input.submitted.tags.length &&
    input.tags.every((t) => input.submitted?.tags.includes(t));
  return !same;
}

export interface EssayFormSnapshot {
  id: number | null;
  title: string;
  topic: string;
  outline?: string;
  abstract: string;
  body: string;
  projectCardId: string;
}

/** 论文表单相对上次打开/保存基线是否有未保存改动。 */
export function hasUnsavedEssayDraft(
  form: EssayFormSnapshot,
  baseline: EssayFormSnapshot,
): boolean {
  return (
    form.id !== baseline.id ||
    form.title !== baseline.title ||
    form.topic !== baseline.topic ||
    (form.outline ?? '') !== (baseline.outline ?? '') ||
    form.abstract !== baseline.abstract ||
    form.body !== baseline.body ||
    form.projectCardId !== baseline.projectCardId
  );
}

// ---------------------------------------------------------------- #112 入口与短练习

/** 案例方向筛选值：kpName 为空归「未标注方向」，不编造方向。 */
export const CASE_DIRECTION_UNLABELED = '未标注方向';
export type CasePracticeStatus = 'all' | 'new' | 'practiced';

export function caseDirections(
  cases: readonly Pick<CaseRecommendationInput, 'kpName'>[],
): string[] {
  return [...new Set(cases.map((c) => c.kpName?.trim() || CASE_DIRECTION_UNLABELED))];
}

export function filterCases<T extends CaseRecommendationInput>(
  cases: readonly T[],
  direction: string,
  status: CasePracticeStatus,
): T[] {
  return cases.filter((c) => {
    const dir = c.kpName?.trim() || CASE_DIRECTION_UNLABELED;
    if (direction !== 'all' && dir !== direction) return false;
    if (status === 'new' && c.myDrills !== 0) return false;
    if (status === 'practiced' && c.myDrills === 0) return false;
    return true;
  });
}

export type EssayTopicStatus = 'all' | 'unwritten' | 'written';

export function filterEssayTopics(
  topics: readonly string[],
  writtenTopics: ReadonlySet<string>,
  keyword: string,
  status: EssayTopicStatus,
): string[] {
  const kw = keyword.trim();
  return topics.filter((t) => {
    if (kw && !t.includes(kw)) return false;
    if (status === 'unwritten' && writtenTopics.has(t)) return false;
    if (status === 'written' && !writtenTopics.has(t)) return false;
    return true;
  });
}

/** 随机抽主题：多主题时避开当前主题；仅 1 个时允许重复（调用方明示）。 */
export function pickEssayTopic(
  topics: readonly string[],
  current: string,
  random: () => number = Math.random,
): string | null {
  if (topics.length === 0) return null;
  const pool = topics.length > 1 ? topics.filter((t) => t !== current) : [...topics];
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  return pool[idx];
}

/** 案例本机草稿（纯前端 localStorage，键含 userId 隔离账号）。 */
export interface CaseLocalDraft {
  v: 1;
  caseId: number;
  title: string;
  answers: string[];
  stage: 'answering' | 'review';
  drillId: number | null;
  reference: string[] | null;
  selfScore: string;
  tags: string[];
  updatedAt: number;
}

export function caseDraftKey(userId: number, caseId: number): string {
  return `archlab-case-draft:${userId}:${caseId}`;
}

export function caseDraftPrefix(userId: number): string {
  return `archlab-case-draft:${userId}:`;
}

/** 解析本机草稿：结构不符一律视为无草稿，不把脏数据当作答恢复。 */
export function parseCaseDraft(raw: string | null): CaseLocalDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<CaseLocalDraft>;
    if (d.v !== 1 || typeof d.caseId !== 'number' || !Array.isArray(d.answers)
      || !d.answers.every((a) => typeof a === 'string')
      || (d.stage !== 'answering' && d.stage !== 'review')
      || typeof d.updatedAt !== 'number') return null;
    const reference = Array.isArray(d.reference)
      && d.reference.every((r) => typeof r === 'string') ? d.reference : null;
    return {
      v: 1,
      caseId: d.caseId,
      title: typeof d.title === 'string' ? d.title : '',
      answers: d.answers,
      // 对照阶段必须有 drillId 与参考要点，否则降回作答阶段，不假装已提交。
      stage: d.stage === 'review' && typeof d.drillId === 'number' && reference
        ? 'review' : 'answering',
      drillId: typeof d.drillId === 'number' ? d.drillId : null,
      reference,
      selfScore: typeof d.selfScore === 'string' ? d.selfScore : '',
      tags: Array.isArray(d.tags) ? d.tags.filter((t) => typeof t === 'string') : [],
      updatedAt: d.updatedAt,
    };
  } catch {
    return null;
  }
}

export function latestCaseDraft(drafts: readonly CaseLocalDraft[]): CaseLocalDraft | null {
  return drafts.length
    ? [...drafts].sort((a, b) => b.updatedAt - a.updatedAt || b.caseId - a.caseId)[0]
    : null;
}

/** 页首入口主按钮状态：加载中/失败/真空禁用，失败与真空文案不混淆。 */
export type SubjectEntryState = 'loading' | 'error' | 'empty' | 'ready';
export function subjectEntryState(input: {
  loaded: boolean;
  loadError: boolean;
  hasTarget: boolean;
}): SubjectEntryState {
  if (!input.loaded) return 'loading';
  if (input.loadError) return 'error';
  return input.hasTarget ? 'ready' : 'empty';
}

/** 案例入口请求：打开某案例，或定位题库列表。 */
export interface CaseEntryRequest {
  caseId?: number;
  showList?: boolean;
}

/** 论文入口请求：推荐目标、开始短提纲、定位主题选择。 */
export type EssayEntryRequest =
  | EssayRecommendation
  | { kind: 'outline-start' }
  | { kind: 'topic-select' };
