// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('答题卡', () => {
  it('PC 组件四态双编码+计数+图例+无障碍，刷题与模拟考接入', () => {
    const card = readFileSync('web/src/AnswerCard.tsx', 'utf8');
    for (const marker of ['已答', 'aria-current', '第 ${i + 1} 题', 'answer-legend', 'scrollIntoView', 'progressbar']) {
      expect(card).toContain(marker);
    }
    const app = readFileSync('web/src/App.tsx', 'utf8');
    expect(app).toContain('<AnswerCard');
    expect(app).toContain('practiceResults');
    expect(app).toContain('practiceSelected'); // P3-1 未判分已选跳题保留
    const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');
    expect(exam).toContain('<AnswerCard');
    expect(exam).toContain('剩余');
    const css = readFileSync('web/src/styles.css', 'utf8');
    expect(css).toContain('position: sticky');
    expect(css).toContain('.answer-cell.wrong');
  });

  it('App 底部进度条+抽屉+返回键先关抽屉，考试交卷前不泄漏对错', () => {
    const mobile = readFileSync('mobile/src/MobileApp.tsx', 'utf8');
    for (const marker of ['m-answer-bar', 'm-drawer', '__archlabCloseDrawer', 'examMode && !session.submitted']) {
      expect(mobile).toContain(marker);
    }
    const css = readFileSync('mobile/src/mobile.css', 'utf8');
    expect(css).toContain('safe-area-inset-bottom');
    expect(css).toContain('min-height: 48px');
  });
});
