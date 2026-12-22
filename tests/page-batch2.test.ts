// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('页面改版第二批：今日学习+全真模拟', () => {
  it('今日计划步骤直达、预估摘要可点、专注隐藏（#111 去重复任务流入口）', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    for (const m of ['今日学习计划', '开始 {minutes} 分钟计划', '三科预估摘要']) {
      expect(app).toContain(m);
    }
    expect(app).not.toContain('今日防遗忘流程');
    expect(app).toContain('data.prediction && !focus');
  });
  it('三科大卡状态/锁定禁用原因/历史含已放弃', () => {
    const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');
    for (const m of ['三科联考', '上次成绩', '继续作答', '已有其他科目进行中', '已放弃']) {
      expect(exam).toContain(m);
    }
    expect(exam).toContain('parseStartedAt(active.startedAt)'); // 进入即显示剩余时间
  });
});
