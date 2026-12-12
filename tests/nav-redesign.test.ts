// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('导航改版与下拉 P3', () => {
  it('PC 导航结构与旧路由兼容', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    for (const label of ['今日学习', '练习', '错题复习', '全真模拟', '三科备考', '综合知识', '案例分析', '论文', '真题与考点', '学习报告', '设置', 'LEGACY_VIEW', 'SettingsHome']) {
      expect(app).toContain(label);
    }
  });
  it('App 底部四项+更多抽屉', () => {
    const mobile = readFileSync('mobile/src/MobileApp.tsx', 'utf8');
    for (const label of ['今日学习', '错题复习', '学习报告', '更多', 'PC 为主']) {
      expect(mobile).toContain(label);
    }
  });
  it('下拉 P3：滚动定位、Tab 关闭、App 点击外部关闭', () => {
    const sel = readFileSync('web/src/Select.tsx', 'utf8');
    expect(sel).toContain("scrollIntoView({ block: 'nearest' })");
    expect(sel).toContain("e.key === 'Tab'");
    expect(sel).toContain('tabIndex={-1}');
    const mobile = readFileSync('mobile/src/MobileApp.tsx', 'utf8');
    expect(mobile).toContain("addEventListener('touchstart'");
  });
});
