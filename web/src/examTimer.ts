// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/**
 * 模拟考计时纯函数（无副作用，可单测）。
 *
 * 口径：剩余时间只由「开考时间戳 + 时长」推导，不靠本地递减计数，
 * 因此刷新页面、切后台再回来都不会漂移；超时判定同理。
 * 时长配置是本机偏好；开考后的可信时长取服务端快照，旧卷不猜测。
 */

export type ExamSubject = 'comprehensive' | 'case' | 'essay';

/** 三科默认时长（分钟）：综合 150 / 案例 90 / 论文 120，与真实考试一致。 */
export const DEFAULT_DURATIONS: Record<ExamSubject, number> = {
  comprehensive: 150,
  case: 90,
  essay: 120,
};

export const WARN_AT_MS = 15 * 60_000;
export const CRITICAL_AT_MS = 5 * 60_000;

const MIN_MINUTES = 1;
const MAX_MINUTES = 600;

/** 把用户配置的分钟数收敛到合法整数；非法输入回退默认值。 */
export function sanitizeDurationMinutes(input: unknown, fallback: number): number {
  const n = typeof input === 'string' ? Number(input) : (input as number);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(n)));
}

/** 只接受服务端持久化的合法时长，不能用本机配置补旧卷。 */
export function persistedDurationMinutes(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_MINUTES && value <= MAX_MINUTES ? value : null;
}

/** 合并 localStorage 里存的时长配置（可能缺项/损坏）与默认值。 */
export function resolveDurations(
  stored: Partial<Record<ExamSubject, unknown>> | null | undefined,
): Record<ExamSubject, number> {
  const out = { ...DEFAULT_DURATIONS };
  if (stored && typeof stored === 'object') {
    (Object.keys(DEFAULT_DURATIONS) as ExamSubject[]).forEach((subject) => {
      if (subject in stored) {
        out[subject] = sanitizeDurationMinutes(stored[subject], DEFAULT_DURATIONS[subject]);
      }
    });
  }
  return out;
}

/**
 * 解析服务端开考时间戳为 epoch 毫秒。
 * 服务端 started_at 来自 SQLite datetime('now')，格式 "YYYY-MM-DD HH:MM:SS" 且为 UTC，
 * 无时区后缀时必须按 UTC 解析（直接 new Date 会被当本地时间，偏差数小时）；
 * 带 Z / 时区偏移的 ISO 字符串按原样解析。无法解析返回 NaN。
 */
export function parseStartedAt(value: string | null | undefined): number {
  if (!value) return Number.NaN;
  const text = value.trim();
  const sqliteUtc = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text);
  return Date.parse(sqliteUtc ? `${text.replace(' ', 'T')}Z` : text);
}

/** 剩余毫秒：开考 + 时长 - 现在，下限 0；开考时间无效时返回 NaN（调用方不计时）。 */
export function remainingMs(startedAtMs: number, durationMinutes: number, nowMs: number): number {
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs)) return Number.NaN;
  const deadline = startedAtMs + sanitizeDurationMinutes(durationMinutes, 0) * 60_000;
  return Math.max(0, deadline - nowMs);
}

/** 是否已超时（到达或越过截止时刻）。开考时间无效时不判超时，避免误交卷。 */
export function isExpired(startedAtMs: number, durationMinutes: number, nowMs: number): boolean {
  const left = remainingMs(startedAtMs, durationMinutes, nowMs);
  return Number.isFinite(left) && left <= 0;
}

export type TimerLevel = 'normal' | 'warning' | 'critical' | 'expired';

/** 提醒档位：剩 ≤15 分钟 warning，≤5 分钟 critical，0 为 expired。 */
export function timerLevel(leftMs: number): TimerLevel {
  if (!Number.isFinite(leftMs) || leftMs <= 0) return 'expired';
  if (leftMs <= CRITICAL_AT_MS) return 'critical';
  if (leftMs <= WARN_AT_MS) return 'warning';
  return 'normal';
}

/** 格式化剩余时间：≥1 小时为 H:MM:SS，否则 MM:SS；向上取整到秒，避免显示 00:00 却未超时。 */
export function formatRemaining(leftMs: number): string {
  if (!Number.isFinite(leftMs) || leftMs <= 0) return '00:00';
  const totalSeconds = Math.ceil(leftMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
