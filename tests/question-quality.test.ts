// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks } from '../src/content/seed.js';
describe('题库质量检查', () => {
  it('确定性错误:重复选项/机械填充/答案越界', () => {
    const { questions } = loadContentPacks();
    for (const q of questions.questions) {
      expect(new Set(q.options).size, q.contentKey).toBe(q.options.length);
      for (const o of q.options) expect(o).not.toContain('特定前提下可能成立');
      for (const a of q.answer) expect('ABCD').toContain(a);
    }
  });
});
