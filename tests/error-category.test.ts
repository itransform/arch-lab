// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import {
  answerQuestion, dashboard, errorCategoryStats, quizOverview, quizSession, setErrorCategory,
} from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'lutao', password: 'password-1', role: 'admin' });
  const member = createUser(db, { username: 'colleague', password: 'password-2', role: 'member' });
  return { db, admin, member };
}

describe('错因分类与回炉', () => {
  it('保存错因、存量未分类、筛选分布与报告同源、用户隔离', () => {
    const { db, admin, member } = setup();
    const qs = quizSession(db, admin.id, { mode: 'mixed', count: 5 });
    expect(qs.length).toBeGreaterThanOrEqual(2);
    // 答错两题（选不存在的组合确保错：空选不落，用错字母）
    for (const q of qs.slice(0, 2)) {
      answerQuestion(db, admin.id, { questionId: q.id, selected: ['Z'], source: 'practice' });
    }
    // 存量未标：两道未分类
    let stats = errorCategoryStats(db, admin.id);
    expect(stats.find((s) => s.category === '未分类')?.count).toBe(2);
    // 保存错因
    expect(setErrorCategory(db, admin.id, qs[0].id, '原理混淆')).toBe(true);
    stats = errorCategoryStats(db, admin.id);
    expect(stats.find((s) => s.category === '原理混淆')?.count).toBe(1);
    expect(stats.find((s) => s.category === '未分类')?.count).toBe(1);
    // 错题页 overview 与报告 dashboard 同源
    expect(quizOverview(db, admin.id).errorCategories).toEqual(stats);
    expect(dashboard(db, admin.id).errorCategories).toEqual(stats);
    // 隔离：他人看不到、改不了
    expect(errorCategoryStats(db, member.id).every((s) => s.count === 0)).toBe(true);
    expect(setErrorCategory(db, member.id, qs[0].id, '概念不清')).toBe(false);
    // 可清除（跳过/改回未分类）
    expect(setErrorCategory(db, admin.id, qs[0].id, null)).toBe(true);
    expect(errorCategoryStats(db, admin.id).find((s) => s.category === '未分类')?.count).toBe(2);
  });
});
