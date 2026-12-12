// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('页面改版第四批：三科+真题考点+学习报告（含移动端并入）', () => {
  it('三科入口与预估口径、真题来源口径', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    for (const m of ['综合知识', '案例分析', '论文', '真题与考点', '学习报告', '样本不足不编造']) {
      expect(app).toContain(m);
    }
  });
  it('App 今日四步直达与报告同源', () => {
    const mobile = readFileSync('mobile/src/MobileApp.tsx', 'utf8');
    for (const m of ['1 到期复习', '2 错题/薄弱回炉', '4 混合复测', '样本不足不预测']) {
      expect(mobile).toContain(m);
    }
  });
});
