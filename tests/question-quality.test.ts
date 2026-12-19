// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks } from '../src/content/seed.js';
describe('题库质量检查', () => {
  it('确定性错误阻止通过', () => {
    const packs = loadContentPacks();
    const all = [...packs.questions.questions, ...packs.pastExam.questions];
    const kp = new Set(packs.knowledge.points.map((p:any)=>p.slug));
    const seen = new Set<string>();
    for (const q of all as any[]) {
      expect(seen.has(q.contentKey), q.contentKey).toBe(false); seen.add(q.contentKey);
      expect(q.stem.trim().length, q.contentKey).toBeGreaterThan(0);
      expect(q.explanation.trim().length, q.contentKey).toBeGreaterThan(0);
      expect(q.options.length, q.contentKey).toBe(4);
      expect(new Set(q.options).size, q.contentKey).toBe(4);
      for (const o of q.options) { expect(o.trim().length).toBeGreaterThan(0); expect(o).not.toContain('特定前提下可能成立'); }
      expect(q.answer.length, q.contentKey).toBe(1);
      expect('ABCD').toContain(q.answer[0]);
      if (q.kpSlug) expect(kp.has(q.kpSlug), q.contentKey+' '+q.kpSlug).toBe(true);
    }
    // 统计警告(不阻断):答案分布/最长选项
    const pend = (packs.questions.questions as any[]).filter(q=>q.reviewStatus==='pending');
    console.warn('pending', pend.length, 'answers', pend.reduce((m:any,q:any)=>(m[q.answer[0]]=(m[q.answer[0]]||0)+1,m),{}));
  });
});
