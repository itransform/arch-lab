// ArchLab — 今日学习时间预算计划（#111，#121 退回修复）
// Copyright (c) 2026 lutao. All rights reserved.
//
// 今日学习 = 系统推荐的时间预算计划，与自主刷题（自选模式/题量）语义独立：
// 计划题量/步骤由显式参数传递，不读写自主刷题偏好（archlab-session-count）。
// 步骤状态机：未开始/进行中/完成/跳过/空态。入口点击只标进行中，
// 完成必须有真实回执（到期复习/判分/交卷全答）或用户明确自报（标自报）。

export type PlanBudget = 10 | 25 | 60;
export type PlanStepKey = 'due' | 'quiz' | 'wrong' | 'lesson';
export type StepStatus = 'not-started' | 'in-progress' | 'done' | 'skipped' | 'empty';

export interface PlanStep {
  key: PlanStepKey;
  title: string;
  detail: string;
  estMinutes: number;
}

export interface TodayPlan {
  budget: PlanBudget;
  /** 计划组卷题量（约数：题池不足时实际更少，须明说差额）。 */
  count: number;
  steps: PlanStep[];
}

const PLANS: Record<PlanBudget, TodayPlan> = {
  10: {
    budget: 10, count: 5,
    steps: [
      { key: 'due', title: '到期复习优先', detail: '到期记忆卡先在错题复习页清掉，再做推荐题', estMinutes: 3 },
      { key: 'quiz', title: '约 5 道推荐题', detail: '智能推荐组卷', estMinutes: 7 },
    ],
  },
  25: {
    budget: 25, count: 10,
    steps: [
      { key: 'due', title: '到期复习优先', detail: '到期记忆卡先在错题复习页清掉，再做推荐题', estMinutes: 5 },
      { key: 'quiz', title: '约 10 道推荐题', detail: '智能推荐组卷', estMinutes: 15 },
      { key: 'wrong', title: '错题回顾', detail: '回看错题解析与错因，针对性回炉', estMinutes: 5 },
    ],
  },
  60: {
    budget: 60, count: 20,
    steps: [
      { key: 'due', title: '到期复习优先', detail: '到期记忆卡先在错题复习页清掉，再做推荐题', estMinutes: 10 },
      { key: 'quiz', title: '约 20 道推荐题', detail: '智能推荐组卷', estMinutes: 35 },
      { key: 'lesson', title: '精讲 / 复述', detail: '学一篇精讲并合上书复述原理', estMinutes: 15 },
    ],
  },
};

export function planForBudget(budget: PlanBudget): TodayPlan {
  return PLANS[budget];
}

/** 显式计划参数解析：只认 10/25/60，其余视为无计划（自主刷题）。 */
export function parsePlanBudget(raw: string | number | null | undefined): PlanBudget | null {
  const n = Number(raw);
  return n === 10 || n === 25 || n === 60 ? n : null;
}

/** 本地日 YYYY-MM-DD（计划归属日，不用 UTC，避免跨午夜口径漂移）。 */
export function localDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function isCurrentDayPlan(
  state: { day?: string | null } | null | undefined,
  today: string = localDay(),
): boolean {
  return !!state && state.day === today;
}

// ---------- 步骤状态机 ----------

export interface StepState {
  status: StepStatus;
  /** 错题/精讲经用户明确自报完成（非系统自动判定）。 */
  selfReported?: boolean;
  /** 到期步当次目标张数；null=尚未读到到期数。 */
  dueTarget?: number | null;
  /** 本计划内真实复习成功的记忆卡 id（去重）。 */
  dueReviewedIds?: number[];
  quizAnswered?: number;
  quizGraded?: number;
  quizTotal?: number;
  /** 已交卷但未答全：不计完成。 */
  submittedPartial?: boolean;
}

export type StepStates = Partial<Record<PlanStepKey, StepState>>;

export function initialStepStates(budget: PlanBudget, dueCount: number | null): StepStates {
  const steps: StepStates = {};
  for (const st of planForBudget(budget).steps) {
    if (st.key === 'due') {
      steps.due = dueCount === null
        ? { status: 'not-started', dueTarget: null, dueReviewedIds: [] }
        : dueCount === 0
          ? { status: 'empty', dueTarget: 0, dueReviewedIds: [] }
          : { status: 'not-started', dueTarget: dueCount, dueReviewedIds: [] };
    } else {
      steps[st.key] = { status: 'not-started' };
    }
  }
  return steps;
}

export function dueDoneCount(step: StepState | undefined): number {
  if (!step) return 0;
  const reviewed = new Set(step.dueReviewedIds ?? []).size;
  const target = step.dueTarget ?? null;
  if (step.status === 'done' && target !== null) return target;
  return target === null ? reviewed : Math.min(reviewed, target);
}

export type StepEvent =
  | { type: 'start' }
  | { type: 'skip' }
  | { type: 'self-report' }
  | { type: 'evidence' }
  | { type: 'due-target'; dueCount: number }
  | { type: 'due-reviewed'; reviewedIds: number[]; currentDue: number }
  | { type: 'due-observed'; currentDue: number }
  | { type: 'quiz-progress'; graded: number; answered: number; total: number; submitted: boolean };

const TERMINAL: StepStatus[] = ['done', 'skipped', 'empty'];

/**
 * 步骤状态转移（纯函数）。关键防假完成：
 * - start 只到 in-progress；self-report 仅 wrong/lesson 且须先 in-progress；
 * - due 完成须真实复习数达目标或回读到期已清空（目标>0）；
 * - quiz 完成须练习判分全量或考试交卷且全答，未答交卷保持 in-progress；
 * - done/skipped/empty 为终态，不被后续事件回退。
 */
export function transitionStep(steps: StepStates, key: PlanStepKey, event: StepEvent): StepStates {
  const cur: StepState = steps[key] ?? { status: 'not-started' };
  if (TERMINAL.includes(cur.status)) return steps;
  let next: StepState | null = null;
  switch (event.type) {
    case 'start':
      if (cur.status === 'not-started') next = { ...cur, status: 'in-progress' };
      break;
    case 'skip':
      next = { ...cur, status: 'skipped' };
      break;
    case 'self-report':
      if ((key === 'wrong' || key === 'lesson') && cur.status === 'in-progress') {
        next = { ...cur, status: 'done', selfReported: true };
      }
      break;
    case 'evidence':
      // 真实动作回执（如精讲「已学」落账）且步骤已开始，才自动完成。
      if ((key === 'wrong' || key === 'lesson') && cur.status === 'in-progress') {
        next = { ...cur, status: 'done', selfReported: false };
      }
      break;
    case 'due-target':
      if (key === 'due' && (cur.dueTarget === null || cur.dueTarget === undefined)) {
        next = event.dueCount === 0
          ? { ...cur, status: 'empty', dueTarget: 0 }
          : { ...cur, dueTarget: event.dueCount };
      }
      break;
    case 'due-reviewed': {
      if (key !== 'due') break;
      const ids = [...new Set([...(cur.dueReviewedIds ?? []), ...event.reviewedIds])];
      const target = cur.dueTarget ?? null;
      const done = (target !== null && target > 0 && (ids.length >= target || event.currentDue === 0));
      next = { ...cur, dueReviewedIds: ids, status: done ? 'done' : 'in-progress' };
      break;
    }
    case 'due-observed': {
      if (key !== 'due') break;
      const target = cur.dueTarget ?? null;
      if (target === null) {
        const reviewed = new Set(cur.dueReviewedIds ?? []).size;
        next = event.currentDue === 0
          ? (reviewed > 0
              ? { ...cur, status: 'done', dueTarget: reviewed }
              : { ...cur, status: 'empty', dueTarget: 0 })
          : { ...cur, dueTarget: event.currentDue + reviewed };
      } else if (target > 0 && event.currentDue === 0) {
        next = { ...cur, status: 'done' };
      }
      break;
    }
    case 'quiz-progress': {
      if (key !== 'quiz' || event.total <= 0) break;
      const complete = event.graded >= event.total
        || (event.submitted && event.answered >= event.total);
      next = {
        ...cur,
        status: complete ? 'done' : (event.graded > 0 || event.answered > 0 || event.submitted ? 'in-progress' : cur.status),
        quizAnswered: event.answered,
        quizGraded: event.graded,
        quizTotal: event.total,
        submittedPartial: event.submitted && event.answered < event.total,
      };
      break;
    }
  }
  return next ? { ...steps, [key]: next } : steps;
}

/** 练习已判分/考试已答均按本组不同题 id 实数，不重复计数。 */
export function quizProgress(
  questionIds: number[],
  answers: Record<number, string[] | undefined>,
  practiceResultIds: number[],
  submitted: boolean,
): { answered: number; graded: number; total: number; complete: boolean; submittedPartial: boolean } {
  const ids = new Set(questionIds);
  const answered = [...ids].filter((id) => (answers[id]?.length ?? 0) > 0).length;
  const graded = new Set(practiceResultIds.filter((id) => ids.has(id))).size;
  const total = ids.size;
  return {
    answered, graded, total,
    complete: total > 0 && (graded >= total || (submitted && answered >= total)),
    submittedPartial: submitted && answered < total,
  };
}

export interface PlanStateLike {
  id?: string;
  day?: string | null;
  budget: PlanBudget;
  steps: StepStates;
  startedAt?: number | null;
  quizMode?: 'exam' | 'practice';
}

export function summarizePlan(
  state: { budget: PlanBudget; steps: StepStates },
  quiz: { answered: number; graded: number; total: number } | null,
): { done: number; skipped: number; empty: number; inProgress: number; total: number; quizDone: number; quizTotal: number } {
  const defs = planForBudget(state.budget).steps;
  let done = 0; let skipped = 0; let empty = 0; let inProgress = 0;
  for (const d of defs) {
    const s = state.steps[d.key]?.status ?? 'not-started';
    if (s === 'done') done += 1;
    else if (s === 'skipped') skipped += 1;
    else if (s === 'empty') empty += 1;
    else if (s === 'in-progress') inProgress += 1;
  }
  const quizStep = state.steps.quiz;
  return {
    done, skipped, empty, inProgress, total: defs.length,
    quizDone: quiz ? Math.max(quiz.graded, quiz.answered) : Math.max(quizStep?.quizGraded ?? 0, quizStep?.quizAnswered ?? 0),
    quizTotal: quiz?.total ?? quizStep?.quizTotal ?? planForBudget(state.budget).count,
  };
}

/** 开局至今经过分钟（含离开时间，诚实标注，不冒充实际学习时长）。 */
export function elapsedMinutes(startedAt: number | null | undefined, now: number = Date.now()): number | null {
  if (!startedAt) return null;
  return Math.max(0, Math.floor((now - startedAt) / 60000));
}

// ---------- 草稿隔离 / 入口决策 ----------

export interface DraftLike {
  questionCount: number;
  /** 草稿所属计划预算；旧草稿/自主刷题草稿为 null。 */
  planBudget: PlanBudget | null;
}

/**
 * 旧单草稿处置（兼容）：计划草稿在无计划入口也必须提示，
 * 不得被当自主草稿静默恢复（#121 混淆修复）。
 */
export function decideDraftAction(
  draft: DraftLike | null,
  budget: PlanBudget | null,
): 'new' | 'resume' | 'prompt' {
  if (!draft || draft.questionCount === 0) return 'new';
  if (budget === null) return draft.planBudget === null ? 'resume' : 'prompt';
  return draft.planBudget === budget ? 'resume' : 'prompt';
}

export interface EntryDraftInfo {
  day: string | null;
  questionCount: number;
}
export interface EntryPlanInfo extends EntryDraftInfo {
  budget: PlanBudget;
}

export type EntryAction =
  | 'resume-plan' | 'resume-free' | 'new-plan' | 'new-free'
  | 'prompt-plan' | 'prompt-free' | 'prompt-old-plan' | 'prompt-old-free';

/**
 * 计划槽与自主槽隔离后的入口决策：同身份同日直接恢复；
 * 异身份/异预算/昨日旧局一律显式提示，不静默改身份、不冒充今日。
 * 计划状态存在但题组槽为空时 questionCount 传 0 仍视为已有计划（恢复同 id 补组卷）。
 */
export function decideEntry(input: {
  today: string;
  requested: { kind: 'plan'; budget: PlanBudget } | { kind: 'free' };
  plan: EntryPlanInfo | null;
  free: EntryDraftInfo | null;
}): EntryAction {
  const { today, requested, plan, free } = input;
  const hasFree = !!free && free.questionCount > 0;
  if (requested.kind === 'plan') {
    if (plan) {
      if (plan.day !== today) return 'prompt-old-plan';
      return plan.budget === requested.budget ? 'resume-plan' : 'prompt-plan';
    }
    if (hasFree) return free!.day === today ? 'prompt-free' : 'prompt-old-free';
    return 'new-plan';
  }
  if (hasFree) return free!.day === today ? 'resume-free' : 'prompt-old-free';
  if (plan) return plan.day === today ? 'prompt-plan' : 'prompt-old-plan';
  return 'new-free';
}

/** 旧草稿仅在用户确认且新组成功可练（非空）并持久化后才替换。 */
export function shouldReplaceDraft(input: { confirmed: boolean; success: boolean; actualCount: number }): boolean {
  return input.confirmed && input.success && input.actualCount > 0;
}

/** 组卷请求代次：新请求使旧响应失效，旧慢响应不得覆盖新选择。 */
export class RequestGate {
  private seq = 0;
  private active = 0;
  begin(): number {
    this.seq += 1;
    this.active = this.seq;
    return this.seq;
  }
  isCurrent(seq: number): boolean {
    return seq === this.active && seq !== 0;
  }
  finish(seq: number): void {
    if (seq === this.active) this.active = 0;
  }
  get busy(): boolean {
    return this.active !== 0;
  }
}

/**
 * 组卷慢响应成功后能否写刷题 hash（#121 残留1）：
 * 仅当发起组卷的刷题页仍挂载（未跨导航离开、未切账号卸载）
 * 且当前路由仍是刷题页时才导航；离开则只持久化草稿/计划，不把人拽回。
 */
export function shouldNavigateToPracticeAfterLoad(currentHash: string, stillMounted: boolean): boolean {
  if (!stillMounted) return false;
  const base = currentHash.split('?')[0];
  return base === '#/practice' || base === '#quiz';
}

/**
 * 真实回执（到期复习/精讲已学）能否落账到已存计划（#121 残留3）：
 * 今日计划照旧可落；昨日旧局仅当它正是本会话已恢复的当前计划
 * （activePlanId 与计划 id 精确匹配）才可落，未恢复的旧局不被顺手记账，
 * 也不冒充今日完成（计划 day 不变）。
 */
export function canRecordPlanEvidence(
  rec: { id: string; day: string } | null | undefined,
  today: string,
  activePlanId: string | null | undefined,
): boolean {
  if (!rec) return false;
  return rec.day === today || (!!activePlanId && rec.id === activePlanId);
}

/** 到期复习空态文案：无到期明说，不伪造已完成。 */
export function dueStepNote(dueCards: number): string {
  return dueCards > 0
    ? `到期记忆卡 ${dueCards} 张，请先到错题复习页真实复习（智能组卷不等于记忆卡复习）`
    : '无到期复习，本步为空，可直接做推荐题';
}

/** 实际题量不足时说明差额；足量返回空串。 */
export function shortfallNote(requested: number, actual: number): string {
  if (actual >= requested) return '';
  if (actual === 0) return `计划约 ${requested} 题，但当前题池暂无可练题目，未伪造题目。`;
  return `计划约 ${requested} 题，题池实际只组到 ${actual} 题（差 ${requested - actual} 题），按实际题量完成即可。`;
}

// ---------- 判分/交卷提交锁与晚回执身份（#121 第二轮 P1） ----------

/** 一次判分/交卷请求发起时捕获的组身份：账号 + 组 clientId + 计划 id + 题组 id 序。 */
export interface SubmitIdentity {
  username: string;
  clientId: string;
  planId: string | null;
  questionIds: number[];
}

export function sameSubmitIdentity(a: SubmitIdentity, b: SubmitIdentity): boolean {
  return a.username === b.username
    && a.clientId !== '' && a.clientId === b.clientId
    && a.planId === b.planId
    && a.questionIds.length === b.questionIds.length
    && a.questionIds.every((id, i) => id === b.questionIds[i]);
}

/**
 * 晚回执落点：仍是同一组才写当前界面/槽；已离开、已换组或身份对不上时
 * 只写捕获时那一槽（captured-only），绝不把 A 局结果写进 B 局。
 */
export function submitReceiptTarget(
  captured: SubmitIdentity,
  current: SubmitIdentity | null,
): 'current' | 'captured-only' {
  return current && sameSubmitIdentity(captured, current) ? 'current' : 'captured-only';
}

/**
 * 逐题回执能否挂到当前界面：同组还不够，当前题必须仍是提交时捕获的那一题。
 * 在途期间当前题已变（跳题/自动下一题等任何路径）时回执只写 practiceResults
 * 与槽、落账照常，绝不把 A 题解析/禁选挂到未判分 B 题；跳回 A 时按
 * practiceResults 正常显示。
 */
export function shouldApplyAnswerResult(
  capturedQuestionId: number,
  currentQuestionId: number | null | undefined,
): boolean {
  return currentQuestionId != null && currentQuestionId === capturedQuestionId;
}

/** 逐题判分幂等键：同组同题确定性生成，连点/失败重试只落账一次（服务端幂等）。 */
export function answerClientId(groupClientId: string, questionId: number): string {
  return `${groupClientId}:answer:${questionId}`;
}

/**
 * 判分/交卷提交锁：同一账号同时只允许一个提交在途。
 * tryBegin 同步拦截连点（不等 React 重渲染）；在途期间换组/切模式入口
 * 以 busy 为互斥条件。按账号共享实例时跨导航离开/返回仍互斥，
 * 订阅者可在锁释放后回读捕获槽刷新界面。
 */
export class SubmitGate {
  private seq = 0;
  private active: { seq: number; identity: SubmitIdentity } | null = null;
  private listeners = new Set<() => void>();

  tryBegin(identity: SubmitIdentity): number | null {
    if (this.active) return null;
    this.seq += 1;
    this.active = { seq: this.seq, identity };
    this.notify();
    return this.seq;
  }

  finish(seq: number): void {
    if (this.active?.seq !== seq) return;
    this.active = null;
    this.notify();
  }

  get busy(): boolean {
    return this.active !== null;
  }

  get identity(): SubmitIdentity | null {
    return this.active?.identity ?? null;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }
}
