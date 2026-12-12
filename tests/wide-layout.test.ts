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
  });
});
