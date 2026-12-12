// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { quizOverview, quizSession } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

describe('刷题页改版第一批', () => {
  it('概览领域进度/薄弱TOP5/复习优先级，四模式可组卷', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'learner', password: 'password-123', role: 'member' });
    const ov = quizOverview(db, user.id);
    expect(ov.domains.length).toBeGreaterThan(0);
    expect(ov.domains.every((d) => d.accuracy === null)).toBe(true);
    expect(ov.weakTop5.length).toBe(0); // 未作答不进薄弱榜
    for (const mode of ['smart', 'sequence', 'random'] as const) {
      expect(quizSession(db, user.id, { mode, count: 5 }).length).toBeGreaterThan(0);
    }
  });
  it('三栏布局与记忆卡评分行 4 列', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    for (const m of ['领域进度', '智能推荐', '顺序刷题', '错题攻坚', '随机刷题', '薄弱考点 TOP5', '复习优先级']) {
      expect(app).toContain(m);
    }
    const css = readFileSync('mobile/src/mobile.css', 'utf8');
    expect(css).toContain('.m-grade-row { display: grid; grid-template-columns: repeat(4, 1fr);');
    expect(css).toContain('.m-tabbar');
    expect(app).toContain('暂无薄弱数据');
    expect(app).toContain('题目来源');
    const learning = readFileSync('src/domain/learning.ts', 'utf8');
    expect(learning).toContain('next_review_at <= datetime'); // 智能推荐到期回炉
  });
});
