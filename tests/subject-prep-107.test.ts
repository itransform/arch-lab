// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
// #107 三科备考推荐路由：案例/论文不得误跳综合选择题，通用掌握度不得冒充本科目薄弱。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  caseRecordLabel,
  hasUnsavedCaseDraft,
  hasUnsavedEssayDraft,
  recommendCases,
  recommendEssays,
  type CaseRecommendationInput,
} from '../web/src/subjectPrep.js';

const cs = (over: Partial<CaseRecommendationInput>): CaseRecommendationInput => ({
  id: 1, title: '案例', kpName: null, myDrills: 0, myBest: null, maxScore: 25, ...over,
});

describe('#107 案例推荐（真实已审核案例，未练优先）', () => {
  it('未练优先，已练按最高自评得分率升序复练', () => {
    const list = [
      cs({ id: 1, myDrills: 3, myBest: 20 }),
      cs({ id: 2 }),
      cs({ id: 3, myDrills: 1, myBest: 10 }),
      cs({ id: 4 }),
      cs({ id: 5, myDrills: 2, myBest: 10 }),
    ];
    expect(recommendCases(list).map((c) => c.id)).toEqual([2, 4, 3, 5, 1]);
  });

  it('空列表返回空（空态由页面明示，不伪造推荐）', () => {
    expect(recommendCases([])).toEqual([]);
  });

  it('记录文案：未练/样本不足标示，自评注明非官方，不给百分比', () => {
    expect(caseRecordLabel(cs({}))).toContain('未练');
    expect(caseRecordLabel(cs({}))).toContain('样本不足');
    const once = caseRecordLabel(cs({ myDrills: 1, myBest: 15 }));
    expect(once).toContain('已练 1 次');
    expect(once).toContain('15/25');
    expect(once).toContain('非官方分数');
    expect(once).toContain('样本不足');
    const twice = caseRecordLabel(cs({ myDrills: 2, myBest: 15 }));
    expect(twice).not.toContain('样本不足');
    for (const label of [once, twice]) expect(label).not.toContain('%');
  });
});

describe('#107 论文推荐（已有主题/稿件，无假百分比）', () => {
  it('草稿续写优先，未写主题先于已写主题', () => {
    const recs = recommendEssays(
      ['论甲', '论乙', '论丙'],
      [
        { id: 7, title: '甲稿', topic: '论甲', status: 'draft', bodyCount: 800 },
        { id: 8, title: '乙稿', topic: '论乙', status: 'finished', bodyCount: 2000 },
      ],
    );
    expect(recs[0]).toMatchObject({ kind: 'essay', essayId: 7 });
    expect(recs.slice(1).map((r) => (r.kind === 'topic' ? r.topic : ''))).toEqual(['论丙', '论甲', '论乙']);
    for (const r of recs) expect(`${r.label}${r.note}`).not.toContain('%');
  });

  it('无主题无稿件返回空（空态由页面明示）', () => {
    expect(recommendEssays([], [])).toEqual([]);
  });
});

describe('#107 草稿不静默覆盖', () => {
  it('案例未提交作答算草稿，提交后未改不算，改动后仍算', () => {
    const base = { answers: ['要点'], selfScore: '15', tags: ['审题'], submitted: null };
    expect(hasUnsavedCaseDraft(base)).toBe(true);
    expect(hasUnsavedCaseDraft({ ...base, answers: [''], selfScore: '', tags: [] })).toBe(false);
    const submitted = { answers: ['要点'], selfScore: '15', tags: ['审题'] };
    expect(hasUnsavedCaseDraft({ ...base, submitted })).toBe(false);
    expect(hasUnsavedCaseDraft({ ...base, answers: ['改过'], submitted })).toBe(true);
    expect(hasUnsavedCaseDraft({ ...base, selfScore: '18', submitted })).toBe(true);
  });

  it('论文表单相对基线有改动算草稿', () => {
    const form = { id: null, title: '', topic: '论甲', abstract: '', body: '正文', projectCardId: '' };
    expect(hasUnsavedEssayDraft(form, { ...form, body: '' })).toBe(true);
    expect(hasUnsavedEssayDraft(form, { ...form })).toBe(false);
  });
});

describe('#107 页面接线（静态守卫，真实点击由独立测试浏览器验证）', () => {
  const app = readFileSync('web/src/App.tsx', 'utf8');
  const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');

  it('综合维持知识点选择题跳转，案例/论文推荐走本科目定位', () => {
    expect(app).toContain("go('quiz', p.slug)");
    expect(app).toContain('推荐案例（真实已审核案例，未练优先）');
    expect(app).toContain('推荐论文演练（已有主题与稿件）');
    expect(app).toContain('onOpenCase?.(c.id)');
    expect(app).toContain('暂无可练的已审核案例');
    expect(app).toContain('暂无论文主题与稿件');
  });

  it('保留的全站补强与防遗忘明确标注综合口径', () => {
    expect(app).toContain('综合知识基础补强（选择题）');
    expect(app).toContain('不是案例/论文薄弱度');
    expect(app).toContain('防遗忘（全站/综合知识）');
    expect(app).toContain('综合知识变式复测（选择题）');
  });

  it('案例/论文打开请求带草稿确认，不静默覆盖', () => {
    expect(exam).toContain('openRequest');
    expect(exam).toContain('未提交的案例草稿');
    expect(exam).toContain('未保存的论文草稿');
  });

});

describe('#115 退回修复：异步晚响应与一次性请求守卫（静态守卫，延迟 API 由浏览器探针验证）', () => {
  const app = readFileSync('web/src/App.tsx', 'utf8');
  const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');

  it('论文保存：快照 baseline、只补 id 保留保存期间新输入、防重复与切换拦截', () => {
    expect(exam).toContain('const snapshot: EssayFormSnapshot = { ...essayForm }');
    expect(exam).toContain('setEssayBaseline({ ...snapshot, id: savedId })');
    expect(exam).toContain('setEssayForm((f) => ({ ...f, id: savedId }))');
    expect(exam).toContain('essaySavingRef');
    expect(exam).toContain('正在保存论文，保存完成后再切换');
    expect(exam).not.toContain('const saved = { ...essayForm, id: res.essay.id }');
  });

  it('案例提交/AI：代次守卫晚响应、防重复提交、历史仍刷新', () => {
    expect(exam).toContain('caseGenRef');
    expect(exam.match(/caseGenRef\.current !== gen/g)?.length).toBeGreaterThanOrEqual(2);
    expect(exam.match(/caseGenRef\.current === gen/g)?.length).toBeGreaterThanOrEqual(2);
    expect(exam).toContain('submitBusyRef');
    expect(exam).toContain('aiFeedbackForActive');
  });

  it('一次性打开请求：按 nonce 消费清空，离开科目/换账号/登出清空', () => {
    expect(exam.match(/onConsumeOpenRequest\?\.\(openRequest\.nonce\)/g)?.length).toBe(2);
    expect(app).toContain('consumeCaseOpenRequest');
    expect(app).toContain('consumeEssayOpenRequest');
    expect(app).toContain("if (view !== 'casesubject') setCaseOpenRequest(null)");
    expect(app).toContain("if (view !== 'essaysubject') setEssayOpenRequest(null)");
    expect(app).toContain('}, [user?.id]);');
  });
});

describe('#115 独立测试退回：加载失败态与一次性请求不悬置（静态守卫，500 由浏览器探针验证）', () => {
  const app = readFileSync('web/src/App.tsx', 'utf8');
  const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');

  it('案例 refresh 捕获异常、失败态区别空态、finally 置 loaded 消费请求', () => {
    expect(exam).toContain('caseLoadError');
    expect(exam).toContain('案例列表加载失败，未能确认是否有可练案例（不是暂无案例）');
    expect(exam).toContain('加载失败，暂无法显示案例列表，请重新加载。');
    expect(exam).toContain('暂无案例材料。');
    expect(exam).toMatch(/catch \{\s*if \(caseRefreshSeqRef\.current === seq\) setCaseLoadError\(true\);/);
  });

  it('论文 refresh 捕获异常、失败态区别空态、finally 置 loaded 消费请求', () => {
    expect(exam).toContain('essayLoadError');
    expect(exam).toContain('论文主题、稿件与项目卡加载失败，未能确认是否已有稿件（不是暂无稿件）');
    expect(exam).toMatch(/catch \{\s*if \(essayRefreshSeqRef\.current === seq\) setEssayLoadError\(true\);/);
  });

  it('案例推荐失败文案属实：不再声称下方案例列表仍可直接选练', () => {
    expect(app).not.toContain('下方案例列表仍可直接选练');
    expect(app).toContain('下方案例列表与推荐使用同一数据、同样无法加载');
    expect(app).toContain('主题与已有稿件列表可能未加载');
  });

  it('旧 openRequest 跨挂载不重放：消费清空与离开清空同时存在', () => {
    expect(exam.match(/onConsumeOpenRequest\?\.\(openRequest\.nonce\)/g)?.length).toBe(2);
    expect(app).toContain('prev?.nonce === nonce ? null : prev');
    expect(app).toContain("if (view !== 'casesubject') setCaseOpenRequest(null)");
    expect(app).toContain("if (view !== 'essaysubject') setEssayOpenRequest(null)");
  });
});

describe('#115 对抗性自查：同类入口晚响应/重复提交守卫', () => {
  const app = readFileSync('web/src/App.tsx', 'utf8');
  const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');

  it('案例 AI 防重复（ref 守卫，不只靠 state）', () => {
    expect(exam).toContain('aiBusyRef');
    expect(exam).toContain('if (!active || aiBusyRef.current || submitBusyRef.current) return;');
  });

  it('论文自评/AI 批改防重复、失败有提示、与保存互斥', () => {
    expect(exam).toContain('reviewBusyRef');
    expect(exam).toContain('自评记录失败');
    expect(exam).toContain('if (essaySavingRef.current || reviewBusyRef.current) return;');
  });

  it('项目卡保存防重复、快照保存、晚响应不清空保存期间新输入、失败有提示', () => {
    expect(exam).toContain('cardSavingRef');
    expect(exam).toContain('const snapshot = { ...cardForm };');
    expect(exam).toContain('JSON.stringify(f) === JSON.stringify(snapshot)');
    expect(exam).toContain('项目卡保存失败');
    expect(exam).not.toContain('setCardForm({ ...cardForm,');
  });

  it('列表/推荐刷新序号守卫：旧响应不覆盖新刷新', () => {
    expect(exam).toContain('caseRefreshSeqRef');
    expect(exam).toContain('essayRefreshSeqRef');
    expect(app).toContain('recSeq');
    expect(app).toContain('seq !== recSeq');
  });

  it('加载失败时打开推荐提示属实，不误报不存在', () => {
    expect(exam).toContain('案例列表加载失败，无法打开推荐案例');
    expect(exam).toContain('稿件列表加载失败，无法打开推荐草稿');
  });
});
