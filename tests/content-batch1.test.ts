// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { knowledgePoints, lessonDetail } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

/** 内容批次第一批：样板卡扩充、大纲补点、真题解析补写。 */
describe('内容批次第一批', () => {
  it('大纲补点 6 点各有精讲卡与至少 6 道变式题（待审核）', () => {
    const packs = loadContentPacks();
    for (const slug of ['kp-501', 'kp-502', 'kp-503', 'kp-504', 'kp-505', 'kp-506']) {
      expect(packs.knowledge.points.some((p) => p.slug === slug), slug).toBe(true);
      expect(packs.knowledge.lessons.some((l) => l.kpSlug === slug), slug).toBe(true);
      const variants = packs.questions.questions.filter((q) => q.kpSlug === slug);
      expect(variants.length, slug).toBeGreaterThanOrEqual(6);
      expect(variants.every((q) => q.reviewStatus === 'pending'), slug).toBe(true);
    }
    expect(packs.knowledge.points).toHaveLength(55);
    expect(packs.knowledge.domains).toHaveLength(12);
  });

  it('样板卡含公式推导与例题演算', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'learner', password: 'password-123', role: 'member' });
    const lesson = lessonDetail(db, user.id, 'kp-101')!;
    expect(lesson.why).toContain('公式推导');
    expect(lesson.why).toContain('例题演算');
    expect(lesson.examFocus).toContain('变式提示');
    const points = knowledgePoints(db, user.id);
    expect(points).toHaveLength(55);
    expect(points.some((p) => p.domainName === '应用数学')).toBe(true);
    expect(points.some((p) => p.domainName === '信息系统基础')).toBe(true);
  });

  it('真题解析占位已清零且结构化', () => {
    const packs = loadContentPacks();
    const todo = packs.pastExam.questions.filter((q) => q.explanation.includes('解析待补充'));
    expect(todo).toHaveLength(0);
    const supplemented = packs.pastExam.questions.filter((q) => q.explanation.includes('逐项错因'));
    expect(supplemented.length).toBeGreaterThanOrEqual(61);
  });
});
