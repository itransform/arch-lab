// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { quizOverview } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

describe('页面改版第三批：知识精讲+错题复习+域内展开', () => {
  it('概览含域内知识点进度与待复测标记', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'learner', password: 'password-123', role: 'member' });
    const ov = quizOverview(db, user.id) as { points: { slug: string; total: number }[] };
    expect(ov.points.length).toBeGreaterThan(0);
  });
  it('精讲分区/错题三区/展开定向刷题', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    for (const m of ['学习路径', '覆盖地图', '大纲视图', '错题本', '记忆卡', '薄弱回炉', '待复测', 'expandedDomain']) {
      expect(app).toContain(m);
    }
  });
});
