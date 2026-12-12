// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
describe('视觉走查修复', () => {
  it('模拟双栏主列弹性答题卡固定', () => {
    const css = readFileSync('web/src/styles.css', 'utf8');
    expect(css).toContain('.sim-layout { grid-template-columns: minmax(560px, 1fr) 300px; }');
    expect(readFileSync('web/src/ExamViews.tsx', 'utf8')).toContain('sim-layout');
  });
});
