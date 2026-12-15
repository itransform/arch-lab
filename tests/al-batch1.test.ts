// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('web/src/styles.css', 'utf8');
const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');
const app = readFileSync('web/src/App.tsx', 'utf8');

describe('AL批次一回归', () => {
  it('AL-03 窄屏规则在 1500 媒体查询之后生效', () => {
    expect(css.lastIndexOf('@media (max-width: 899px)')).toBeGreaterThan(css.lastIndexOf('@media (max-width: 1500px)'));
    expect(css).toContain('.shell.focus .quiz-layout');
  });
  it('AL-04 模考本机草稿即时暂存、恢复优先、交卷清理', () => {
    expect(exam).toContain('archlab-sim-draft:');
    expect(exam).toContain('草稿同步失败，已暂存本机');
    expect(exam).toContain('localStorage.removeItem(`archlab-sim-draft:${target.id}`)');
  });
  it('AL-05 未答独立状态、交卷刷新概览、只补未答入口', () => {
    expect(app).toContain("'unanswered' as const : r && r.correct");
    expect(app).toContain('只补未答题');
  });
});
