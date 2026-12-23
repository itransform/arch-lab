// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/**
 * 模拟考交卷确认文案（纯函数）。
 * 未答题号为空（已全部答完）时不拼接未答提示，避免出现「还有 0 题未答（第 无 题）」。
 */
export function submitConfirmMessage(unansweredPositions: number[]): string {
  const base = '交卷后不可修改，将立即判分并揭示答案与解析。';
  if (unansweredPositions.length === 0) return `${base}已全部答完。`;
  return `${base}还有 ${unansweredPositions.length} 题未答（第 ${unansweredPositions.join('、')} 题），未答按空答计。`;
}
