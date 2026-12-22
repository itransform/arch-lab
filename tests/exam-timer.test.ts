// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DURATIONS,
  formatRemaining,
  isExpired,
  parseStartedAt,
  persistedDurationMinutes,
  remainingMs,
  resolveDurations,
  sanitizeDurationMinutes,
  timerLevel,
} from '../web/src/examTimer.js';

const MIN = 60_000;

describe('模拟考计时纯函数', () => {
  it('三科默认时长为综合 150 / 案例 90 / 论文 120 分钟', () => {
    expect(DEFAULT_DURATIONS).toEqual({ comprehensive: 150, case: 90, essay: 120 });
    expect(resolveDurations(null)).toEqual(DEFAULT_DURATIONS);
    expect(resolveDurations(undefined)).toEqual(DEFAULT_DURATIONS);
  });

  it('时长配置可覆盖且非法值回退默认、越界钳制', () => {
    expect(resolveDurations({ comprehensive: 60 })).toEqual({
      comprehensive: 60, case: 90, essay: 120,
    });
    expect(resolveDurations({ case: 'abc', essay: -5 })).toEqual(DEFAULT_DURATIONS);
    expect(sanitizeDurationMinutes(0, 90)).toBe(90);
    expect(sanitizeDurationMinutes(Number.NaN, 90)).toBe(90);
    expect(sanitizeDurationMinutes(9999, 90)).toBe(600);
    expect(sanitizeDurationMinutes(45.6, 90)).toBe(46);
    expect(sanitizeDurationMinutes('30', 90)).toBe(30);
  });

  it('SQLite UTC 时间戳按 UTC 解析，ISO 带时区原样解析', () => {
    const utc = Date.UTC(2026, 11, 12, 2, 0, 0);
    expect(parseStartedAt('2026-12-12 02:00:00')).toBe(utc);
    expect(parseStartedAt('2026-12-12T02:00:00Z')).toBe(utc);
    expect(parseStartedAt('2026-12-12T10:00:00+08:00')).toBe(utc);
    expect(parseStartedAt('')).toBeNaN();
    expect(parseStartedAt(null)).toBeNaN();
    expect(parseStartedAt('not-a-date')).toBeNaN();
  });

  it('剩余时间由开考时间戳推导（刷新恢复口径）', () => {
    const start = Date.UTC(2026, 11, 12, 2, 0, 0);
    // 开考瞬间：满时长
    expect(remainingMs(start, 150, start)).toBe(150 * MIN);
    // 30 分钟后刷新：剩 120 分钟
    expect(remainingMs(start, 150, start + 30 * MIN)).toBe(120 * MIN);
    // 案例 90 分钟、已过 89 分钟：剩 1 分钟
    expect(remainingMs(start, 90, start + 89 * MIN)).toBe(1 * MIN);
    // 超过截止：下限 0，不为负
    expect(remainingMs(start, 120, start + 200 * MIN)).toBe(0);
    // 开考时间无效：NaN，调用方不计时也不误判超时
    expect(remainingMs(Number.NaN, 150, start)).toBeNaN();
  });

  it('超时判定：截止时刻即超时，无效开考时间不判超时', () => {
    const start = Date.UTC(2026, 11, 12, 2, 0, 0);
    expect(isExpired(start, 90, start + 89 * MIN)).toBe(false);
    expect(isExpired(start, 90, start + 90 * MIN - 1)).toBe(false);
    expect(isExpired(start, 90, start + 90 * MIN)).toBe(true);
    expect(isExpired(start, 90, start + 91 * MIN)).toBe(true);
    expect(isExpired(Number.NaN, 90, start)).toBe(false);
  });

  it('提醒档位：≤15 分钟 warning、≤5 分钟 critical、0 为 expired', () => {
    expect(timerLevel(16 * MIN)).toBe('normal');
    expect(timerLevel(15 * MIN)).toBe('warning');
    expect(timerLevel(6 * MIN)).toBe('warning');
    expect(timerLevel(5 * MIN)).toBe('critical');
    expect(timerLevel(1)).toBe('critical');
    expect(timerLevel(0)).toBe('expired');
  });

  it('剩余时间格式化', () => {
    expect(formatRemaining(150 * MIN)).toBe('2:30:00');
    expect(formatRemaining(90 * MIN)).toBe('1:30:00');
    expect(formatRemaining(14 * MIN + 5_000)).toBe('14:05');
    expect(formatRemaining(59_500)).toBe('01:00'); // 向上取整到秒
    expect(formatRemaining(0)).toBe('00:00');
    expect(formatRemaining(Number.NaN)).toBe('00:00');
  });
});

// #103：同一份服务端快照在两浏览器本机配置不同的情况下仍是同一截止时间。
describe('持久化模考时长', () => {
  it('不按恢复浏览器配置猜测旧卷，拒绝任何不可信值', () => {
    for (const invalid of [null, undefined, '90', 0, -1, 601, 1.1, NaN]) {
      expect(persistedDurationMinutes(invalid)).toBeNull();
    }
    expect(persistedDurationMinutes(1)).toBe(1);
    expect(persistedDurationMinutes(600)).toBe(600);
  });
  it('浏览器 B 配置更短不会导致提前交卷，真实截止时到期', () => {
    const start = Date.UTC(2026, 11, 22, 2, 0, 0);
    const a = resolveDurations({ comprehensive: 240 });
    const b = resolveDurations({ comprehensive: 30 });
    const snapshot = persistedDurationMinutes(a.comprehensive)!;
    // 旧逻辑在无本地快照的 B 上使用 b.comprehensive，提前超时：
    expect(isExpired(start, b.comprehensive, start + 60 * MIN)).toBe(true);
    expect(isExpired(start, snapshot, start + 60 * MIN)).toBe(false);
    expect(remainingMs(start, snapshot, start + 60 * MIN)).toBe(180 * MIN);
    expect(isExpired(start, snapshot, start + 240 * MIN)).toBe(true);
  });
});
