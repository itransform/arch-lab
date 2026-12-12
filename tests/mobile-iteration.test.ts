// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('独立移动端迭代七项', () => {
  it('四步预设/报告/三科大卡/横滑TOP5/精讲/错题分组/域内展开', () => {
    const m = readFileSync('mobile/src/MobileApp.tsx', 'utf8');
    for (const x of ['预设错题攻坚', '直达精讲页', '预设智能推荐', '三科预估详情', '全真模拟三科大卡',
      '领域进度横滑条', '薄弱 TOP5', '知识精讲', '错题本（按知识点分组）', '薄弱回炉：变式验证（预设）', '域内展开知识点', '直达精讲页', '近14天趋势', '成就画像', '导出备份（真实入口）', '开始/继续模拟考（真实开考）', '刷题页领域进度横滑条与薄弱TOP5', '/api/knowledge/lessons/']) {
      expect(m).toContain(x);
    }
  });
});
