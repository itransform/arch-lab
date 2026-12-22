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
