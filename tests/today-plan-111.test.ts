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

import {
  canRecordPlanEvidence, decideEntry, dueDoneCount, elapsedMinutes, initialStepStates, isCurrentDayPlan,
  localDay, quizProgress, RequestGate, shouldNavigateToPracticeAfterLoad, shouldReplaceDraft,
  summarizePlan, transitionStep,
} from '../web/src/todayPlan.js';

describe('#121 P1 步骤状态机（入口不假完成）', () => {
  it('错题/精讲点击只进行中，自报才完成且标自报；未开始不能直接自报', () => {
    let steps = initialStepStates(25, 2);
    expect(steps.wrong.status).toBe('not-started');
    steps = transitionStep(steps, 'wrong', { type: 'self-report' });
    expect(steps.wrong.status).toBe('not-started');
    steps = transitionStep(steps, 'wrong', { type: 'start' });
    expect(steps.wrong.status).toBe('in-progress');
    steps = transitionStep(steps, 'wrong', { type: 'self-report' });
    expect(steps.wrong).toMatchObject({ status: 'done', selfReported: true });
    steps = transitionStep(steps, 'wrong', { type: 'skip' });
    expect(steps.wrong.status).toBe('done');
    let lesson = transitionStep(initialStepStates(60, 0), 'lesson', { type: 'evidence' });
    expect(lesson.lesson.status).toBe('not-started');
    lesson = transitionStep(lesson, 'lesson', { type: 'start' });
    lesson = transitionStep(lesson, 'lesson', { type: 'evidence' });
    expect(lesson.lesson).toMatchObject({ status: 'done', selfReported: false });
  });
  it('到期：目标2张，点击返回不完成，真实复习2张或回读清空才完成；无到期为空态', () => {
    let steps = initialStepStates(60, 2);
    steps = transitionStep(steps, 'due', { type: 'start' });
    expect(steps.due.status).toBe('in-progress');
    steps = transitionStep(steps, 'due', { type: 'due-reviewed', reviewedIds: [11], currentDue: 1 });
    expect(steps.due.status).toBe('in-progress');
    expect(dueDoneCount(steps.due)).toBe(1);
    steps = transitionStep(steps, 'due', { type: 'due-reviewed', reviewedIds: [11, 12, 12], currentDue: 0 });
    expect(steps.due.status).toBe('done');
    expect(dueDoneCount(steps.due)).toBe(2);
    let cleared = transitionStep(initialStepStates(10, 2), 'due', { type: 'start' });
    cleared = transitionStep(cleared, 'due', { type: 'due-observed', currentDue: 0 });
    expect(cleared.due.status).toBe('done');
    expect(initialStepStates(10, 0).due.status).toBe('empty');
    expect(initialStepStates(10, null).due.status).toBe('not-started');
    // 目标未定先真实复习再回读清空：完成而非空态；回读剩余时目标含已复习数
    let unknown = transitionStep(initialStepStates(10, null), 'due', { type: 'start' });
    unknown = transitionStep(unknown, 'due', { type: 'due-reviewed', reviewedIds: [1, 2], currentDue: 1 });
    unknown = transitionStep(unknown, 'due', { type: 'due-observed', currentDue: 1 });
    expect(unknown.due).toMatchObject({ status: 'in-progress', dueTarget: 3 });
    unknown = transitionStep(unknown, 'due', { type: 'due-observed', currentDue: 0 });
    expect(unknown.due.status).toBe('done');
  });
  it('跳过与空态口径独立，不冒充完成', () => {
    let steps = initialStepStates(25, 0);
    steps = transitionStep(steps, 'wrong', { type: 'skip' });
    expect(steps.wrong.status).toBe('skipped');
    const s = summarizePlan({ budget: 25, steps }, null);
    expect(s).toMatchObject({ done: 0, skipped: 1, empty: 1, total: 3 });
  });
  it('练习已判分不同题计数 1/5..5/5；考试未答交卷不完成', () => {
    expect(quizProgress([1, 2, 3, 4, 5], {}, [1, 1, 99], false))
      .toMatchObject({ graded: 1, answered: 0, total: 5, complete: false });
    let steps = initialStepStates(10, 0);
    steps = transitionStep(steps, 'quiz', { type: 'quiz-progress', graded: 1, answered: 0, total: 5, submitted: false });
    expect(steps.quiz).toMatchObject({ status: 'in-progress', quizGraded: 1, quizTotal: 5 });
    steps = transitionStep(steps, 'quiz', { type: 'quiz-progress', graded: 5, answered: 0, total: 5, submitted: false });
    expect(steps.quiz.status).toBe('done');
    let exam = initialStepStates(10, 0);
    exam = transitionStep(exam, 'quiz', { type: 'quiz-progress', graded: 0, answered: 3, total: 5, submitted: true });
    expect(exam.quiz).toMatchObject({ status: 'in-progress', submittedPartial: true });
    exam = transitionStep(exam, 'quiz', { type: 'quiz-progress', graded: 0, answered: 5, total: 5, submitted: true });
    expect(exam.quiz.status).toBe('done');
  });
});

describe('#121 P1 日期/草稿隔离决策', () => {
  const today = '2026-12-22';
  it('本地日与昨日计划不冒充今日', () => {
    expect(localDay(new Date(2026, 11, 22, 23, 59))).toBe(today);
    expect(isCurrentDayPlan({ day: today }, today)).toBe(true);
    expect(isCurrentDayPlan({ day: '2026-12-21' }, today)).toBe(false);
    expect(isCurrentDayPlan(null, today)).toBe(false);
  });
  it('计划/自主双向入口不静默改身份', () => {
    const planDraft = { budget: 60 as const, day: today, questionCount: 20 };
    const freeDraft = { day: today, questionCount: 5 };
    expect(decideEntry({ today, requested: { kind: 'free' }, plan: planDraft, free: null })).toBe('prompt-plan');
    expect(decideEntry({ today, requested: { kind: 'plan', budget: 25 }, plan: null, free: freeDraft })).toBe('prompt-free');
    expect(decideEntry({ today, requested: { kind: 'plan', budget: 60 }, plan: planDraft, free: freeDraft })).toBe('resume-plan');
    expect(decideEntry({ today, requested: { kind: 'free' }, plan: planDraft, free: freeDraft })).toBe('resume-free');
    expect(decideEntry({ today, requested: { kind: 'plan', budget: 25 }, plan: planDraft, free: null })).toBe('prompt-plan');
    expect(decideEntry({ today, requested: { kind: 'plan', budget: 25 }, plan: { ...planDraft, day: '2026-12-21' }, free: null })).toBe('prompt-old-plan');
    expect(decideEntry({ today, requested: { kind: 'free' }, plan: null, free: { day: '2026-12-21', questionCount: 5 } })).toBe('prompt-old-free');
    expect(decideEntry({ today, requested: { kind: 'plan', budget: 10 }, plan: null, free: null })).toBe('new-plan');
    expect(decideEntry({ today, requested: { kind: 'free' }, plan: null, free: null })).toBe('new-free');
  });
  it('旧 decideDraftAction：无计划入口遇计划草稿也提示，不当自主恢复', () => {
    expect(decideDraftAction({ questionCount: 20, planBudget: 60 }, null)).toBe('prompt');
  });
  it('经过时间诚实口径（开局至今）', () => {
    expect(elapsedMinutes(1000, 1000 + 61_000)).toBe(1);
    expect(elapsedMinutes(null, 1000)).toBeNull();
  });
});

describe('#121 P1 组卷失败/并发', () => {
  it('只有确认+成功+非空才替换旧草稿', () => {
    expect(shouldReplaceDraft({ confirmed: true, success: false, actualCount: 20 })).toBe(false);
    expect(shouldReplaceDraft({ confirmed: true, success: true, actualCount: 0 })).toBe(false);
    expect(shouldReplaceDraft({ confirmed: false, success: true, actualCount: 20 })).toBe(false);
    expect(shouldReplaceDraft({ confirmed: true, success: true, actualCount: 20 })).toBe(true);
  });
  it('请求代次：旧慢响应不能覆盖新选择', () => {
    const gate = new RequestGate();
    const first = gate.begin();
    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
    gate.finish(first);
    expect(gate.isCurrent(second)).toBe(true);
    gate.finish(second);
    expect(gate.busy).toBe(false);
  });
});

import { readFileSync } from 'node:fs';
describe('#121 页面接线（防假完成/丢草稿回归）', () => {
  const app = readFileSync('web/src/App.tsx', 'utf8');
  it('入口只标进行中，无点击即完成；完成走回执/自报', () => {
    expect(app).not.toContain("markStep('wrong')");
    expect(app).not.toContain("markStep('lesson')");
    expect(app).toContain("transitionPlanStep('wrong', { type: 'start' })");
    expect(app).toContain("transitionPlanStep('due', { type: 'start' })");
    expect(app).toContain('我已完成');
    expect(app).toContain('（自报）');
    expect(app).toContain('recordPlanEvidence');
    expect(app).toContain('due-reviewed');
  });
  it('组卷成功才替换、代次防旧响应、双槽隔离、首页继续计划', () => {
    expect(app).toContain('shouldReplaceDraft');
    expect(app).toContain('gate.isCurrent(seq)');
    expect(app).toContain('archlab-today-plan-draft:');
    expect(app).toContain('继续今日计划');
    expect(app).toContain('开局至今经过');
    expect(app).toContain('不计今日');
    expect(app).toContain('组卷中…');
  });
});

describe('#121 残留1-3（带问题通过后小修）', () => {
  it('残留1：组卷慢响应仅仍挂载且仍在刷题路由才写 hash，离开/切账号只持久化不拽回', () => {
    expect(shouldNavigateToPracticeAfterLoad('#/practice?mode=smart&plan=60', true)).toBe(true);
    expect(shouldNavigateToPracticeAfterLoad('#/practice', true)).toBe(true);
    expect(shouldNavigateToPracticeAfterLoad('#quiz', true)).toBe(true);
    // 跨导航离开到今日/精讲/错题复习：不导航
    expect(shouldNavigateToPracticeAfterLoad('#/today', true)).toBe(false);
    expect(shouldNavigateToPracticeAfterLoad('#/lessons', true)).toBe(false);
    expect(shouldNavigateToPracticeAfterLoad('#/review', true)).toBe(false);
    expect(shouldNavigateToPracticeAfterLoad('', true)).toBe(false);
    // 离开或切账号已卸载本刷题页：即使 hash 仍停在刷题页也不写（防拽新账号）
    expect(shouldNavigateToPracticeAfterLoad('#/practice?mode=smart&plan=60', false)).toBe(false);
  });
  it('残留3：昨日旧局仅当前恢复（id 匹配）才落 due/lesson 回执，未恢复不顺手记账', () => {
    const today = '2026-12-22';
    const old = { id: 'plan-old-1', day: '2026-12-21' };
    expect(canRecordPlanEvidence({ id: 'plan-today', day: today }, today, null)).toBe(true);
    expect(canRecordPlanEvidence(old, today, 'plan-old-1')).toBe(true);
    expect(canRecordPlanEvidence(old, today, null)).toBe(false);
    expect(canRecordPlanEvidence(old, today, 'plan-other')).toBe(false);
    expect(canRecordPlanEvidence(null, today, 'plan-old-1')).toBe(false);
    // 落账内容本身：旧局 lesson 已开始+真实已学回执完成；due 真实复习达目标完成，day 不变不冒充今日
    let steps = initialStepStates(60, 2);
    steps = transitionStep(steps, 'lesson', { type: 'start' });
    steps = transitionStep(steps, 'lesson', { type: 'evidence' });
    expect(steps.lesson).toMatchObject({ status: 'done', selfReported: false });
    steps = transitionStep(steps, 'due', { type: 'start' });
    steps = transitionStep(steps, 'due', { type: 'due-reviewed', reviewedIds: [1, 2], currentDue: 0 });
    expect(steps.due.status).toBe('done');
    expect(old.day).toBe('2026-12-21');
  });
  it('残留1-3 页面接线：hash 双守卫、活跃计划 id 标记、首页 30s 刷新', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    // 计划/自主两条 load 成功分支都走同一守卫，无无条件写 hash
    expect(app.match(/shouldNavigateToPracticeAfterLoad\(window\.location\.hash, mountedRef\.current\)/g)).toHaveLength(2);
    expect(app).toContain('mountedRef.current = false');
    // 恢复/新开计划标记活跃 id，切自主清除；回执按 id 匹配而非只今日
    expect(app).toContain('archlab-active-plan:');
    expect(app).toContain('sessionStorage.setItem(activePlanKeyOf(username), rec.id)');
    expect(app).toContain('canRecordPlanEvidence(rec, localDay(), sessionStorage.getItem(activePlanKeyOf(username)))');
    expect(app).not.toContain('rec.day !== localDay()');
    expect(app).not.toContain('rec.day === localDay()');
    // 残留2：首页计划经过分钟 30s 定时刷新（CreativeHome 区间内）
    const home = app.slice(app.indexOf('function CreativeHome'), app.indexOf('function DashboardView'));
    expect(home).toContain('setInterval(() => setNowTick(Date.now()), 30000)');
    expect(home).toContain('elapsedMinutes(existingToday.startedAt, nowTick)');
  });
});

import {
  answerClientId, sameSubmitIdentity, SubmitGate, submitReceiptTarget, type SubmitIdentity,
} from '../web/src/todayPlan.js';
import { answerQuestion, submitQuizBatch } from '../src/domain/learning.js';

describe('#121 第二轮 P1 判分/交卷提交锁与晚回执', () => {
  const a: SubmitIdentity = { username: 'u1', clientId: 'batch-a', planId: 'plan-a', questionIds: [1, 2, 3] };
  const b: SubmitIdentity = { username: 'u1', clientId: 'batch-b', planId: 'plan-b', questionIds: [4, 5, 6] };
  it('提交锁同步拦截连点，错误 seq 不能释放，释放后可再提交且订阅者收到通知', () => {
    const gate = new SubmitGate();
    let notices = 0;
    const off = gate.subscribe(() => { notices += 1; });
    const seq = gate.tryBegin(a);
    expect(seq).not.toBeNull();
    expect(gate.busy).toBe(true);
    expect(gate.identity).toEqual(a);
    // 连点逐题/交卷、或在途时再发起另一提交：一律拒绝，不重复落账
    expect(gate.tryBegin(a)).toBeNull();
    expect(gate.tryBegin(b)).toBeNull();
    gate.finish(seq! + 99);
    expect(gate.busy).toBe(true);
    gate.finish(seq!);
    expect(gate.busy).toBe(false);
    expect(gate.tryBegin(b)).not.toBeNull();
    expect(notices).toBe(3);
    off();
  });
  it('晚回执身份：同组写当前，换组/换计划/换账号/已离开只写捕获槽', () => {
    expect(sameSubmitIdentity(a, { ...a, questionIds: [1, 2, 3] })).toBe(true);
    expect(submitReceiptTarget(a, { ...a })).toBe('current');
    expect(submitReceiptTarget(a, b)).toBe('captured-only');
    expect(submitReceiptTarget(a, { ...a, planId: null })).toBe('captured-only');
    expect(submitReceiptTarget(a, { ...a, username: 'u2' })).toBe('captured-only');
    expect(submitReceiptTarget(a, { ...a, questionIds: [1, 2] })).toBe('captured-only');
    expect(submitReceiptTarget(a, { ...a, questionIds: [3, 2, 1] })).toBe('captured-only');
    expect(submitReceiptTarget(a, null)).toBe('captured-only');
    expect(submitReceiptTarget(a, { ...a, clientId: '' })).toBe('captured-only');
  });
  it('逐题幂等键同组同题确定性，异题/异组不同', () => {
    expect(answerClientId('batch-a', 7)).toBe(answerClientId('batch-a', 7));
    expect(answerClientId('batch-a', 7)).not.toBe(answerClientId('batch-a', 8));
    expect(answerClientId('batch-a', 7)).not.toBe(answerClientId('batch-b', 7));
  });
  it('服务端真实落账：同幂等键逐题重提与整卷重提均只落账一次', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'submit121', password: 'password-1', role: 'member' });
    const qs = quizSession(db, user.id, { mode: 'smart', count: 5, source: 'all' });
    expect(qs.length).toBe(5);
    const attempts = () => (db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ?')
      .get(user.id) as { n: number }).n;
    const key = answerClientId('batch-a-121', qs[0].id);
    const r1 = answerQuestion(db, user.id, { questionId: qs[0].id, selected: ['A'], clientId: key });
    const r2 = answerQuestion(db, user.id, { questionId: qs[0].id, selected: ['A'], clientId: key });
    expect(r1).not.toBeNull();
    expect(r2?.correct).toBe(r1?.correct);
    expect(attempts()).toBe(1);
    const batchInput = {
      clientId: 'batch-b-121',
      answers: qs.map((q) => ({ questionId: q.id, selected: ['A'] })),
    };
    const b1 = submitQuizBatch(db, user.id, batchInput);
    const afterBatch = attempts();
    const b2 = submitQuizBatch(db, user.id, batchInput);
    expect(b2).toEqual(b1);
    expect(attempts()).toBe(afterBatch);
  });
  it('页面接线：提交锁互斥换组/切模式、捕获身份、幂等键、失败可重试', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    expect(app).toContain('submitGateFor(username).busy');
    expect(app).toContain('gate.tryBegin(captured.identity)');
    expect(app).toContain('clientId: answerClientId(captured.identity.clientId, questionId)');
    expect(app).toContain('submitReceiptTarget(captured.identity');
    expect(app).toContain('writeCapturedReceipt');
    expect(app).toContain('disabled={loadBusy || submitBusy}');
    expect(app).toContain('判分/交卷进行中，暂不能换组');
    expect(app).toContain('判分失败');
    expect(app).toContain('不会重复计数');
    // 旧路径不得回归：逐题判分不再无幂等键直发，交卷不再读当前 questions/answers 组包
    expect(app).not.toContain('answers: questions.map((q) => ({ questionId: q.id, selected: answers[q.id] ?? [] }))');
  });
});

import { shouldApplyAnswerResult } from '../web/src/todayPlan.js';

describe('#121 判分在途跳题串解析（测试二 7947141705 阻塞）', () => {
  it('防线一：回执只挂捕获题本身，当前题已变/为空不挂（只写 practiceResults/槽）', () => {
    // A=591 提交、释放时仍在 A：正常显示 A 解析
    expect(shouldApplyAnswerResult(591, 591)).toBe(true);
    // 在途跳到未判分 B=692：A 回执不得挂 B（B 无解析、保持可选答）
    expect(shouldApplyAnswerResult(591, 692)).toBe(false);
    expect(shouldApplyAnswerResult(591, null)).toBe(false);
    expect(shouldApplyAnswerResult(591, undefined)).toBe(false);
  });
  it('防线二接线：jumpTo/next/键盘/自动下一题/答题卡/上下题提交中统一禁跳', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    const card = readFileSync('web/src/AnswerCard.tsx', 'utf8');
    // 回执分支核当前题 id 才 setResult，不再同组无条件挂解析
    expect(app).toContain('shouldApplyAnswerResult(questionId, questionsRef.current[indexRef.current]?.id)');
    expect(app).not.toContain("if (target === 'current') {\n        setResult(res);");
    // 函数层守卫：jumpTo（答题卡/上下题/只补未答）与 next（按钮/Enter/空格）
    expect(app).toContain('if (submitGateFor(username).busy) return; // 判分/交卷在途统一禁跳题');
    expect(app).toContain('if (submitGateFor(username).busy) return; // 判分/交卷在途禁止跳题（含键盘 Enter/空格）');
    // 键盘考试 Enter 直跳与 chooseExam 自动下一题定时器同锁
    expect(app).toContain('else if (!submitGateFor(username).busy && index < questions.length - 1)');
    expect(app).toContain('setTimeout(() => { if (submitGateFor(username).busy) return;');
    // 按钮层禁用：答题卡、上下题（两处）、只补未答、练习下一题
    expect(app).toContain('onJump={jumpTo} jumpDisabled={submitBusy}');
    expect(card).toContain('disabled={jumpDisabled}');
    expect(app.match(/disabled=\{submitBusy \|\| index === 0\}/g)).toHaveLength(2);
    expect(app.match(/disabled=\{submitBusy \|\| index >= questions\.length - 1\}/g)).toHaveLength(2);
    expect(app).toContain('<button onClick={next} disabled={submitBusy}>下一题（Enter / 空格）</button>');
  });
});
