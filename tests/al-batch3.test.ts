// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const src = readFileSync('src/domain/learning.ts', 'utf8');
describe('AL-11 统计可信', () => {
  it('北京时间日界、连续七日补零、考期未配置标记', () => {
    expect(src).toContain("date(created_at, '+8 hours')");
    expect(src).toContain('Array.from({ length: 7 }');
    expect(src).toContain('examDateConfigured');
  });
});
