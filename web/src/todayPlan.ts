// ArchLab — 今日学习时间预算计划（#111）
// Copyright (c) 2026 lutao. All rights reserved.
//
// 今日学习 = 系统推荐的时间预算计划，与自主刷题（自选模式/题量）语义独立：
// 计划题量/步骤由显式参数传递，不读写自主刷题偏好（archlab-session-count）。

export type PlanBudget = 10 | 25 | 60;
export type PlanStepKey = 'due' | 'quiz' | 'wrong' | 'lesson';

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
      { key: 'due', title: '到期复习优先', detail: '到期记忆卡/回炉题优先纳入本局', estMinutes: 3 },
      { key: 'quiz', title: '约 5 道推荐题', detail: '智能推荐组卷（到期优先）', estMinutes: 7 },
    ],
  },
  25: {
    budget: 25, count: 10,
    steps: [
      { key: 'due', title: '到期复习优先', detail: '到期记忆卡/回炉题优先纳入本局', estMinutes: 5 },
      { key: 'quiz', title: '约 10 道推荐题', detail: '智能推荐组卷（到期优先）', estMinutes: 15 },
      { key: 'wrong', title: '错题回顾', detail: '回看错题解析与错因，针对性回炉', estMinutes: 5 },
    ],
  },
  60: {
    budget: 60, count: 20,
    steps: [
      { key: 'due', title: '到期复习优先', detail: '到期记忆卡/回炉题优先纳入本局', estMinutes: 10 },
      { key: 'quiz', title: '约 20 道推荐题', detail: '智能推荐组卷（到期优先）', estMinutes: 35 },
      { key: 'lesson', title: '精讲 / 复述', detail: '学一篇精讲并合上书复述原理', estMinutes: 15 },
    ],
  },
};

export function planForBudget(budget: PlanBudget): TodayPlan {
  return PLANS[budget];
}

/** 显式计划参数解析：只认 10/25/60，其余视为无计划（自主刷题）。 */
export function parsePlanBudget(raw: string | null | undefined): PlanBudget | null {
  const n = Number(raw);
  return n === 10 || n === 25 || n === 60 ? n : null;
}

export interface DraftLike {
  questionCount: number;
  /** 草稿所属计划预算；旧草稿/自主刷题草稿为 null。 */
  planBudget: PlanBudget | null;
}

/**
 * 草稿处置：计划入口遇到异预算/旧草稿必须提示「继续旧局或新开计划」，
 * 不静默覆盖或丢进度；同预算草稿直接恢复；无计划时保持旧恢复行为。
 */
export function decideDraftAction(
  draft: DraftLike | null,
  budget: PlanBudget | null,
): 'new' | 'resume' | 'prompt' {
  if (!draft || draft.questionCount === 0) return 'new';
  if (budget === null) return 'resume';
  return draft.planBudget === budget ? 'resume' : 'prompt';
}

/** 到期复习空态文案：无到期明说，不伪造已完成。 */
export function dueStepNote(dueCards: number): string {
  return dueCards > 0
    ? `到期记忆卡 ${dueCards} 张，优先纳入本局回炉`
    : '无到期复习，本步为空，可直接做推荐题';
}

/** 实际题量不足时说明差额；足量返回空串。 */
export function shortfallNote(requested: number, actual: number): string {
  if (actual >= requested) return '';
  if (actual === 0) return `计划约 ${requested} 题，但当前题池暂无可练题目，未伪造题目。`;
  return `计划约 ${requested} 题，题池实际只组到 ${actual} 题（差 ${requested - actual} 题），按实际题量完成即可。`;
}
