// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/**
 * 模拟考答题卡/逐题徽标状态纯函数（无副作用，可单测）。
 *
 * 口径（#79 D5，与刷题整组交卷 AL-05 对齐）：交卷后先判是否作答——
 * 未答保留 unanswered（不标答错、不计入已答），已答再分答对/答错。
 * 案例/论文（非 choice）交卷后仍按已答/未答展示，不走对错映射。
 * 评分与落账在服务端，本模块只决定展示态。
 */

export type SimAnswerState = 'unanswered' | 'answered' | 'correct' | 'wrong';

export interface SimItemAnswerLike {
  selected: string[];
  answerText: string;
}

/** 是否已作答：选择题看 selected，文本题看非空 answerText。 */
export function simItemDone(answer: SimItemAnswerLike | undefined): boolean {
  return !!answer && (answer.selected.length > 0 || answer.answerText.trim() !== '');
}

export function simAnswerState(input: {
  submitted: boolean;
  kind: 'choice' | 'case' | 'essay';
  done: boolean;
  correct?: boolean | null;
}): SimAnswerState {
  if (input.submitted && input.kind === 'choice' && input.done) {
    return input.correct ? 'correct' : 'wrong';
  }
  return input.done ? 'answered' : 'unanswered';
}

/**
 * 交卷后选择题逐题徽标文案；未交卷或非选择题返回 null（不展示）。
 * 未答与答错分开标注，复盘时能区分「没答」与「答错」。
 */
export function simChoiceBadge(input: {
  submitted: boolean;
  kind: 'choice' | 'case' | 'essay';
  done: boolean;
  correct?: boolean | null;
  answer?: string[];
}): { text: string; warn: boolean } | null {
  if (!input.submitted || input.kind !== 'choice') return null;
  const answerText = input.answer?.join('、') ?? '';
  if (!input.done) return { text: `未答，正确答案 ${answerText}`, warn: false };
  return input.correct
    ? { text: '答对', warn: false }
    : { text: `答错，正确答案 ${answerText}`, warn: true };
}
