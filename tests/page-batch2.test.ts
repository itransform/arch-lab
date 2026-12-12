// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('页面改版第二批：今日学习+全真模拟', () => {
  it('任务流顺序直达、预估摘要可点、专注隐藏', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    for (const m of ['1 到期复习', '2 错题/薄弱回炉', '3 新精讲', '4 混合复测', '三科预估摘要']) {
      expect(app).toContain(m);
    }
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
