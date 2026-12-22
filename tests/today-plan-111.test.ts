// ArchLab — 今日学习时间预算计划（#111）
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import {
  decideDraftAction, dueStepNote, parsePlanBudget, planForBudget, shortfallNote,
} from '../web/src/todayPlan.js';

describe('#111 时间预算计划定义', () => {
  it('三预算题量与步骤真实不同', () => {
    expect(planForBudget(10).count).toBe(5);
    expect(planForBudget(10).steps.map((s) => s.key)).toEqual(['due', 'quiz']);
    expect(planForBudget(25).count).toBe(10);
    expect(planForBudget(25).steps.map((s) => s.key)).toEqual(['due', 'quiz', 'wrong']);
    expect(planForBudget(60).count).toBe(20);
    expect(planForBudget(60).steps.map((s) => s.key)).toEqual(['due', 'quiz', 'lesson']);
  });
  it('步骤预计用时合计等于预算（预计而非硬限时）', () => {
    for (const b of [10, 25, 60] as const) {
      expect(planForBudget(b).steps.reduce((s, x) => s + x.estMinutes, 0)).toBe(b);
    }
  });
  it('显式计划参数只认 10/25/60，非法值不伪造计划', () => {
    expect(parsePlanBudget('25')).toBe(25);
    expect(parsePlanBudget('60')).toBe(60);
    expect(parsePlanBudget('5')).toBeNull();
    expect(parsePlanBudget(null)).toBeNull();
    expect(parsePlanBudget('abc')).toBeNull();
  });
});

describe('#111 旧草稿处置', () => {
  const legacy5 = { questionCount: 5, planBudget: null };
  it('旧 5 题草稿切 25/60 必须提示，不静默覆盖', () => {
    expect(decideDraftAction(legacy5, 25)).toBe('prompt');
    expect(decideDraftAction(legacy5, 60)).toBe('prompt');
    expect(decideDraftAction(legacy5, 10)).toBe('prompt');
  });
  it('同预算计划草稿直接恢复（刷新恢复预算/题量/步骤）', () => {
    expect(decideDraftAction({ questionCount: 10, planBudget: 25 }, 25)).toBe('resume');
    expect(decideDraftAction({ questionCount: 10, planBudget: 25 }, 60)).toBe('prompt');
  });
  it('无草稿直接新开；无计划（自主刷题）保持旧恢复行为', () => {
    expect(decideDraftAction(null, 25)).toBe('new');
    expect(decideDraftAction(legacy5, null)).toBe('resume');
    expect(decideDraftAction(null, null)).toBe('new');
  });
});

describe('#111 空态诚实', () => {
  it('无到期复习明说空态，不伪造已完成', () => {
    expect(dueStepNote(0)).toContain('无到期');
    expect(dueStepNote(3)).toContain('3');
  });
  it('实际题量不足说明差额，足量不报假差额', () => {
    expect(shortfallNote(20, 7)).toContain('7');
    expect(shortfallNote(20, 7)).toContain('20');
    expect(shortfallNote(10, 10)).toBe('');
    expect(shortfallNote(10, 0)).toContain('暂无');
  });
});

import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { quizSession } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

describe('#111 计划题量真实组卷（合成账号/隔离库）', () => {
  it('新开三预算实际请求 5/10/20，组卷题量与计划一致', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'plan111', password: 'password-1', role: 'member' });
    for (const budget of [10, 25, 60] as const) {
      const plan = planForBudget(budget);
      const questions = quizSession(db, user.id, { mode: 'smart', count: plan.count, source: 'all' });
      expect(questions.length).toBe(plan.count);
    }
  });
});
