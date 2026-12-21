// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { simAnswerState, simChoiceBadge, simItemDone } from '../web/src/simAnswerState.js';

/**
 * #79 D2/D5 前端修复回归。
 * D5：模拟交卷未答不得标答错，已答计数=实答数（与刷题 AL-05 同口径）。
 * D2：练习逐题判分后重拉 overview（PC+App），TOP5 空态文案对齐 ≥5 门槛。
 */
describe('#79 D5 模拟交卷未答态', () => {
  it('simItemDone：selected/非空文本才算已答', () => {
    expect(simItemDone(undefined)).toBe(false);
    expect(simItemDone({ selected: [], answerText: '' })).toBe(false);
    expect(simItemDone({ selected: [], answerText: '  ' })).toBe(false);
    expect(simItemDone({ selected: ['A'], answerText: '' })).toBe(true);
    expect(simItemDone({ selected: [], answerText: '案例作答' })).toBe(true);
  });

  it('交卷后选择题：未答保留 unanswered，已答才分对错', () => {
    expect(simAnswerState({ submitted: true, kind: 'choice', done: false, correct: false })).toBe('unanswered');
    expect(simAnswerState({ submitted: true, kind: 'choice', done: false, correct: null })).toBe('unanswered');
    expect(simAnswerState({ submitted: true, kind: 'choice', done: true, correct: true })).toBe('correct');
    expect(simAnswerState({ submitted: true, kind: 'choice', done: true, correct: false })).toBe('wrong');
  });

  it('交卷前与非选择题不走对错映射', () => {
    expect(simAnswerState({ submitted: false, kind: 'choice', done: true, correct: false })).toBe('answered');
    expect(simAnswerState({ submitted: false, kind: 'choice', done: false })).toBe('unanswered');
    expect(simAnswerState({ submitted: true, kind: 'case', done: true })).toBe('answered');
    expect(simAnswerState({ submitted: true, kind: 'essay', done: false })).toBe('unanswered');
  });

  it('三档已答计数=实答数（答题卡 answered=state!==unanswered）', () => {
    const count = (answeredN: number) => Array.from({ length: 75 }, (_, i) => simAnswerState({
      submitted: true, kind: 'choice', done: i < answeredN, correct: false,
    })).filter((s) => s !== 'unanswered').length;
    expect(count(1)).toBe(1);
    expect(count(0)).toBe(0);
    expect(count(75)).toBe(75);
  });

  it('逐题徽标：未答与答错分开标注', () => {
    expect(simChoiceBadge({ submitted: true, kind: 'choice', done: false, correct: false, answer: ['B'] }))
      .toEqual({ text: '未答，正确答案 B', warn: false });
    expect(simChoiceBadge({ submitted: true, kind: 'choice', done: true, correct: false, answer: ['B'] }))
      .toEqual({ text: '答错，正确答案 B', warn: true });
    expect(simChoiceBadge({ submitted: true, kind: 'choice', done: true, correct: true, answer: ['B'] }))
      .toEqual({ text: '答对', warn: false });
    expect(simChoiceBadge({ submitted: false, kind: 'choice', done: false, answer: ['B'] })).toBeNull();
    expect(simChoiceBadge({ submitted: true, kind: 'case', done: false })).toBeNull();
  });

  it('ExamViews 接入纯函数，旧丢弃未答态映射已移除', () => {
    const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');
    expect(exam).toContain('simAnswerState({');
    expect(exam).toContain('simChoiceBadge({');
    expect(exam).not.toContain("item.correct ? 'correct' as const : 'wrong' as const");
    expect(exam).not.toContain('答错，正确答案 ${item.answer');
  });
});

describe('#79 D2 判分后重拉 overview', () => {
  it('PC 练习逐题与整组交卷均 refreshOverview，TOP5 空态含 ≥5 门槛', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    // 定义 1 处 + 逐题 submit 1 处 + 整组 submitBatch 1 处
    expect(app.match(/refreshOverview/g)?.length).toBeGreaterThanOrEqual(4);
    const submitBody = app.slice(app.indexOf('const submit = useCallback'), app.indexOf('const next = useCallback'));
    expect(submitBody).toContain('/api/quiz/answer');
    expect(submitBody).toContain('refreshOverview();');
    const batchBody = app.slice(app.indexOf('const submitBatch'), app.indexOf('const toggleBookmark'));
    expect(batchBody).toContain('refreshOverview();');
    expect(app).toContain('同一考点累计作答 ≥5 次后');
    expect(app).not.toContain('答错的知识点会出现在这里');
  });

  it('App 逐题与整组交卷均 refreshOverview（双端同口径）', () => {
    const mobile = readFileSync('mobile/src/MobileApp.tsx', 'utf8');
    expect(mobile.match(/refreshOverview\(\);/g)?.length).toBe(2);
    expect(mobile).toContain('const refreshOverview = useCallback');
  });
});
