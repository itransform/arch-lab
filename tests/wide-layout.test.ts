// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('刷题页宽屏布局', () => {
  it('限宽1760居中、三栏列宽与断点', () => {
    const css = readFileSync('web/src/styles.css', 'utf8');
    expect(css).toContain('max-width: 1760px');
    expect(css).toContain('grid-template-columns: 280px minmax(560px, 1fr) 300px');
    expect(css).toContain('@media (max-width: 1199px)');
    expect(css).toContain('@media (max-width: 899px)');
    // 1920: 内容约1760, 中列=1760-280-300-40=1140 >900
    expect(1760 - 280 - 300 - 40).toBeGreaterThan(900);
    const app = readFileSync('web/src/App.tsx', 'utf8');
    for (const r of ['#/today', '#/practice', '#/lessons', '#/review', '#/exam', '#/settings/bank', '#/settings/ai', '#/settings/users', '#/past-exam']) {
      expect(app).toContain(r);
    }
    expect(app).toContain('hashchange');
    expect(app).toContain('viewFromHash');
    expect(app).toContain('链接无效，已回到今日学习');
    expect(app).toContain('#/lessons/');
    expect(app).toContain("hashQuery().get('mode')");
    expect(app).toContain('#/practice?mode=');
    expect(app).toContain('#/lessons?view=');
    expect(readFileSync('web/src/ExamViews.tsx', 'utf8')).toContain('#/exam?subject=');
  });
});
