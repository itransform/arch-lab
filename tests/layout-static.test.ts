// lutao
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
describe('布局静态检查', () => {
  it('页面容器 max-width 不小于 1200（阅读除外）', () => {
    const css = readFileSync('web/src/styles.css', 'utf8');
    const bad = [...css.matchAll(/(?<!focus )\.content \{[^}]*max-width:\s*(\d+)px/g)]
      .filter((m) => Number(m[1]) < 1200);
    expect(bad).toEqual([]);
    expect(css).toContain('.layout-three');
    expect(css).toContain('.layout-reading');
  });
});
