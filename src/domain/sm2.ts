// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/** SM-2 间隔重复状态。刷题答错、精讲学懂、记忆卡复习共用同一算法。 */
export interface Sm2State {
  ease: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
}

export const SM2_INITIAL: Sm2State = { ease: 2.5, intervalDays: 0, repetitions: 0, lapses: 0 };
export const SM2_MAX_INTERVAL_DAYS = 180;
export const SM2_MIN_EASE = 1.3;

/**
 * 按 0–5 评分推进排期（纯函数）：
 * - 评分 < 3 视为遗忘：重复次数清零、间隔回到 1 天、记一次 lapse；
 * - 评分 >= 3：间隔依次 1 天、6 天、之后按 ease 倍增，封顶 180 天；
 * - ease 按经典 SM-2 公式调整，下限 1.3。
 */
export function scheduleSm2(state: Sm2State, grade: number): Sm2State {
  const g = Math.max(0, Math.min(5, Math.round(grade)));
  const ease = Math.max(
    SM2_MIN_EASE,
    state.ease + (0.1 - (5 - g) * (0.08 + (5 - g) * 0.02)),
  );
  if (g < 3) {
    return { ease, intervalDays: 1, repetitions: 0, lapses: state.lapses + 1 };
  }
  const repetitions = state.repetitions + 1;
  let intervalDays: number;
  if (repetitions === 1) intervalDays = 1;
  else if (repetitions === 2) intervalDays = 6;
  else intervalDays = Math.round(state.intervalDays * ease);
  intervalDays = Math.max(1, Math.min(SM2_MAX_INTERVAL_DAYS, intervalDays));
  return { ease, intervalDays, repetitions, lapses: state.lapses };
}

/** 由间隔天数计算下次复习时间（SQLite UTC 文本格式）。 */
export function nextReviewAt(intervalDays: number, from: Date = new Date()): string {
  const next = new Date(from.getTime() + intervalDays * 24 * 3600 * 1000);
  return next.toISOString().replace('T', ' ').slice(0, 19);
}
