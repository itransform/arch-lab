// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const app = readFileSync('web/src/App.tsx', 'utf8');
describe('AL批次二回归', () => {
  it('AL-09 草稿带组卷条件、恢复题量与实卷一致、末题回绕未完成', () => {
    // #121：草稿槽带身份（计划/自主）、日期、模式与组卷条件，恢复不混淆。
    expect(app).toContain('planId: isPlan ? rec!.id : null');
    expect(app).toContain('quizMode: over.quizMode ?? quizModeRef.current');
    expect(app).toContain('sourceFilter: over.sourceFilter ?? sourceFilter');
    expect(app).toContain('已恢复上次草稿');
    expect(app).toContain('questions.findIndex((q) => !practiceResults[q.id])');
  });
  it('AL-10 首页推荐带正确模式、错题拆重做与拓展', () => {
    // #111：首页今日计划显式传预算参数，不再裸跳 smart 共用刷题偏好。
    expect(app).toContain("go('quiz', undefined, 'smart', minutes)");
    expect(app).toContain("go('quiz', undefined, 'wrong')");
    expect(app).toContain('重做原错题');
    expect(app).toContain('同考点拓展');
  });
});
