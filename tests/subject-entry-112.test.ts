// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
// #112 案例/论文显式专项入口与短练习闭环：纯函数、两阶段接口、outline 兼容、v32 迁移。
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { MIGRATIONS } from '../src/db/migrations.js';
import { seedContent } from '../src/content/seed.js';
import {
  caseDrillSummary, createEssay, listCases, listEssays, selfReviewCaseDrill,
  submitCaseDrill, updateEssay,
} from '../src/domain/exam.js';
import { createUser } from '../src/domain/users.js';
import {
  caseDirections, caseDraftKey, filterCases, filterEssayTopics, hasUnsavedEssayDraft,
  latestCaseDraft, parseCaseDraft, pickEssayTopic, recommendEssays, subjectEntryState,
  type CaseRecommendationInput,
} from '../web/src/subjectPrep.js';

function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'lutao112', password: 'password-1', role: 'admin' });
  const member = createUser(db, { username: 'colleague112', password: 'password-2', role: 'member' });
  return { db, admin, member };
}

const cs = (over: Partial<CaseRecommendationInput>): CaseRecommendationInput => ({
  id: 1, title: '案例', kpName: null, myDrills: 0, myBest: null, maxScore: 25, ...over,
});

describe('#112 入口状态与筛选纯函数', () => {
  it('入口状态：加载中/失败/真空/就绪四态可区分', () => {
    expect(subjectEntryState({ loaded: false, loadError: false, hasTarget: false })).toBe('loading');
    expect(subjectEntryState({ loaded: true, loadError: true, hasTarget: false })).toBe('error');
    expect(subjectEntryState({ loaded: true, loadError: false, hasTarget: false })).toBe('empty');
    expect(subjectEntryState({ loaded: true, loadError: false, hasTarget: true })).toBe('ready');
  });

  it('案例方向/状态筛选，空 kpName 归未标注方向', () => {
    const list = [
      cs({ id: 1, kpName: '架构风格' }),
      cs({ id: 2, kpName: '数据架构', myDrills: 2, myBest: 10 }),
      cs({ id: 3, kpName: null }),
      cs({ id: 4, kpName: '架构风格', myDrills: 1, myBest: 20 }),
    ];
    expect(caseDirections(list)).toEqual(['架构风格', '数据架构', '未标注方向']);
    expect(filterCases(list, '架构风格', 'all').map((c) => c.id)).toEqual([1, 4]);
    expect(filterCases(list, 'all', 'new').map((c) => c.id)).toEqual([1, 3]);
    expect(filterCases(list, 'all', 'practiced').map((c) => c.id)).toEqual([2, 4]);
    expect(filterCases(list, '未标注方向', 'all').map((c) => c.id)).toEqual([3]);
    expect(filterCases(list, '数据架构', 'new')).toEqual([]);
  });

  it('论文主题关键词/状态筛选与抽取避开当前主题', () => {
    const topics = ['论高可用', '论微服务治理', '论数据治理'];
    const written = new Set(['论微服务治理']);
    expect(filterEssayTopics(topics, written, '治理', 'all')).toEqual(['论微服务治理', '论数据治理']);
    expect(filterEssayTopics(topics, written, '', 'unwritten')).toEqual(['论高可用', '论数据治理']);
    expect(filterEssayTopics(topics, written, '', 'written')).toEqual(['论微服务治理']);
    expect(filterEssayTopics(topics, written, '不存在', 'all')).toEqual([]);
    // random=0 取避开当前后的第一个，证明不与当前相同
    expect(pickEssayTopic(topics, '论高可用', () => 0)).toBe('论微服务治理');
    expect(pickEssayTopic(topics, '论高可用', () => 0.99)).toBe('论数据治理');
    expect(pickEssayTopic(['唯一主题'], '唯一主题', () => 0)).toBe('唯一主题');
    expect(pickEssayTopic([], '', () => 0)).toBeNull();
  });

  it('本机草稿解析：脏数据拒绝，对照阶段缺 drillId 降回作答，键含 userId', () => {
    expect(caseDraftKey(7, 3)).toBe('archlab-case-draft:7:3');
    expect(parseCaseDraft(null)).toBeNull();
    expect(parseCaseDraft('not json')).toBeNull();
    expect(parseCaseDraft(JSON.stringify({ v: 2, caseId: 1, answers: [], stage: 'answering', updatedAt: 1 }))).toBeNull();
    const reviewNoDrill = parseCaseDraft(JSON.stringify({
      v: 1, caseId: 1, title: '甲', answers: ['答'], stage: 'review',
      drillId: null, reference: ['要点'], selfScore: '', tags: [], updatedAt: 5,
    }));
    expect(reviewNoDrill?.stage).toBe('answering');
    const ok = parseCaseDraft(JSON.stringify({
      v: 1, caseId: 2, title: '乙', answers: ['答'], stage: 'review',
      drillId: 9, reference: ['要点'], selfScore: '12', tags: ['缺少量化'], updatedAt: 9,
    }));
    expect(ok).toMatchObject({ stage: 'review', drillId: 9, selfScore: '12' });
    expect(latestCaseDraft([reviewNoDrill!, ok!])?.caseId).toBe(2);
    expect(latestCaseDraft([])).toBeNull();
  });

  it('论文提纲纳入未保存判定；推荐继续取最近更新稿件并带提纲字数', () => {
    const form = {
      id: 1, title: '稿', topic: '论甲', outline: '要点', abstract: '', body: '', projectCardId: '',
    };
    expect(hasUnsavedEssayDraft(form, { ...form, outline: '' })).toBe(true);
    expect(hasUnsavedEssayDraft(form, { ...form })).toBe(false);
    const recs = recommendEssays(['论甲'], [
      { id: 1, title: '旧稿', topic: '论甲', status: 'draft', bodyCount: 2000, updatedAt: '2026-12-20 10:00:00' },
      { id: 2, title: '新稿', topic: '论甲', status: 'draft', bodyCount: 0, outlineCount: 120, updatedAt: '2026-12-22 10:00:00' },
    ]);
    expect(recs[0]).toMatchObject({ kind: 'essay', essayId: 2 });
    expect(recs[0].note).toContain('提纲 120 字');
  });
});

describe('#112 案例两阶段接口', () => {
  it('先提交作答未自评不污染统计，保存自评后计入，重复自评 409、他人 404', () => {
    const { db, admin, member } = setup();
    const cases = listCases(db, admin.id);
    expect(cases.length).toBeGreaterThan(0);
    const target = cases[0];

    const submitted = submitCaseDrill(db, admin.id, {
      caseId: target.id, answers: ['结论', '', '方案'],
    });
    expect('ok' in submitted && submitted.ok).toBe(true);
    if (!('ok' in submitted)) throw new Error('submit failed');
    expect(submitted.selfReviewed).toBe(false);
    expect(submitted.reference.length).toBe(target.questions.length);

    // 未自评：汇总、列表 myDrills/myBest 均不计入（不按 0 分污染）
    expect(caseDrillSummary(db, admin.id).totalDrills).toBe(0);
    expect(caseDrillSummary(db, admin.id).averageScoreRate).toBeNull();
    const afterSubmit = listCases(db, admin.id).find((c) => c.id === target.id)!;
    expect(afterSubmit.myDrills).toBe(0);
    expect(afterSubmit.myBest).toBeNull();

    // 他人不可写自评；超范围被拒且仍未自评
    expect(selfReviewCaseDrill(db, member.id, submitted.drillId, { selfScore: 10 }))
      .toEqual({ error: 'not_found', status: 404 });
    expect(selfReviewCaseDrill(db, admin.id, submitted.drillId, { selfScore: 999 }))
      .toEqual({ error: 'self_score_out_of_range', status: 400 });
    expect(caseDrillSummary(db, admin.id).totalDrills).toBe(0);

    const reviewed = selfReviewCaseDrill(db, admin.id, submitted.drillId, {
      selfScore: 15, errorTags: ['缺少量化'],
    });
    expect(reviewed).toEqual({ ok: true, drillId: submitted.drillId });
    expect(caseDrillSummary(db, admin.id).totalDrills).toBe(1);
    expect(caseDrillSummary(db, admin.id).averageScoreRate).toBeCloseTo(15 / target.maxScore);
    const afterReview = listCases(db, admin.id).find((c) => c.id === target.id)!;
    expect(afterReview.myDrills).toBe(1);
    expect(afterReview.myBest).toBe(15);

    // 重复保存不覆盖
    expect(selfReviewCaseDrill(db, admin.id, submitted.drillId, { selfScore: 25 }))
      .toEqual({ error: 'already_self_reviewed', status: 409 });
    expect(listCases(db, admin.id).find((c) => c.id === target.id)!.myBest).toBe(15);
  });

  it('旧客户端带 selfScore 一次提交行为不变', () => {
    const { db, admin } = setup();
    const target = listCases(db, admin.id)[0];
    const drill = submitCaseDrill(db, admin.id, {
      caseId: target.id, answers: ['答'], selfScore: 18, errorTags: ['方案不完整'],
    });
    expect('ok' in drill && drill.selfReviewed).toBe(true);
    expect(caseDrillSummary(db, admin.id).totalDrills).toBe(1);
    expect(listCases(db, admin.id).find((c) => c.id === target.id)!.myBest).toBe(18);
  });
});

describe('#112 论文提纲兼容字段', () => {
  it('创建/更新透传 outline，旧客户端不带 outline 不清空，显式空串清空，他人不可改', () => {
    const { db, admin, member } = setup();
    const created = createEssay(db, admin.id, {
      title: '短提纲稿', topic: '论高可用', outline: '论点；决策；指标', abstract: '', body: '',
    });
    expect('ok' in created && created.ok).toBe(true);
    if (!('ok' in created)) throw new Error('create failed');
    expect(created.essay.outline).toBe('论点；决策；指标');

    // 旧客户端 PUT 不带 outline：保留
    const legacy = updateEssay(db, admin.id, created.essay.id as number, {
      title: '短提纲稿', topic: '论高可用', abstract: '摘要', body: '正文',
    });
    expect('ok' in legacy && legacy.essay.outline).toBe('论点；决策；指标');

    // 显式空串清空
    const cleared = updateEssay(db, admin.id, created.essay.id as number, {
      title: '短提纲稿', topic: '论高可用', outline: '', abstract: '摘要', body: '正文',
    });
    expect('ok' in cleared && cleared.essay.outline).toBe('');

    // 他人更新 404，本人列表可见提纲字段
    expect(updateEssay(db, member.id, created.essay.id as number, { title: 'x' }))
      .toEqual({ error: 'not_found', status: 404 });
    expect(listEssays(db, admin.id)[0]).toHaveProperty('outline');
    expect(listEssays(db, member.id)).toEqual([]);
  });
});

describe('#112 v31→v32 旧库升级', () => {
  it('旧稿件提纲为空、旧演练仍计入汇总，迁移幂等', () => {
    const db = new Database(':memory:');
    // 只应用 v1..v31 造旧库，再写入旧数据
    db.exec(`CREATE TABLE schema_migrations (
      version INTEGER PRIMARY KEY, name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now')));`);
    for (const m of MIGRATIONS.filter((x) => x.version <= 31)) {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(m.version, m.name);
    }
    const user = createUser(db, { username: 'old112', password: 'password-1', role: 'admin' });
    db.prepare(`INSERT INTO essays (user_id, title, body, abstract, topic, status)
      VALUES (?, '旧稿', '旧正文', '', '论甲', 'draft')`).run(user.id);
    db.prepare(`INSERT INTO case_materials (title, scenario_md, questions_json, review_status)
      VALUES ('旧案例', '材料', ?, 'approved')`)
      .run(JSON.stringify([{ prompt: '问', reference: '要点', points: 25 }]));
    const caseId = (db.prepare('SELECT id FROM case_materials').get() as { id: number }).id;
    db.prepare(`INSERT INTO case_drills (user_id, case_id, answers_json, self_score, max_score, error_tags_json)
      VALUES (?, ?, '["答"]', 20, 25, '[]')`).run(user.id, caseId);

    const applied = runMigrations(db);
    expect(applied).toEqual([32]);
    expect(runMigrations(db)).toEqual([]); // 幂等

    const essays = listEssays(db, user.id);
    expect(essays).toHaveLength(1);
    expect(essays[0].outline).toBe('');
    expect(essays[0].body).toBe('旧正文');
    expect(caseDrillSummary(db, user.id).totalDrills).toBe(1);
    expect(caseDrillSummary(db, user.id).averageScoreRate).toBeCloseTo(20 / 25);
    expect(listCases(db, user.id)[0].myBest).toBe(20);
    db.close();
  });

  it('新库全量迁移后两列存在且默认值正确', () => {
    const db = openDatabase(':memory:');
    const essayCols = db.prepare('PRAGMA table_info(essays)').all() as { name: string }[];
    const drillCols = db.prepare('PRAGMA table_info(case_drills)').all() as { name: string }[];
    expect(essayCols.map((c) => c.name)).toContain('outline');
    expect(drillCols.map((c) => c.name)).toContain('self_reviewed');
    const version = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number };
    expect(version.v).toBe(32);
    db.close();
  });
});

describe('#112 页面接线（静态守卫，真实点击由独立测试浏览器验证）', () => {
  const app = readFileSync('web/src/App.tsx', 'utf8');
  const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');

  it('两科页首入口三动作与整科模拟带 subject，综合页不承载', () => {
    for (const label of ['开始专项练习', '继续上次草稿', '案例题库选择', '整科模拟（案例）',
      '开始短提纲练习', '主题选择', '整科模拟（论文）']) {
      expect(app).toContain(label);
    }
    expect(app).toContain('`#/exam?subject=${subject}`');
    expect(app).toContain("subject === 'case' && (");
    expect(app).toContain("subject === 'essay' && (");
  });

  it('案例两阶段顺序：作答提交后才出现自评与漏点，草稿本机保存', () => {
    expect(exam).toContain('提交作答并看参考要点');
    expect(exam).toContain('保存自评记录');
    expect(exam).toContain('本次漏点自查');
    expect(exam).toContain('自写训练案例（非真题）');
    expect(exam).toContain('草稿保存在本机浏览器');
    expect(exam).toContain("stage === 'answering'");
    // 作答阶段不渲染自评分：自评区在 stage !== 'answering' 分支内
    expect(exam.indexOf("stage !== 'answering' && (")).toBeLessThan(exam.indexOf('保存自评记录'));
  });

  it('论文短提纲、主题抽取、参考结构折叠与自写标注', () => {
    expect(exam).toContain('短提纲练习（预计 10 分钟）');
    expect(exam).toContain('保存提纲');
    expect(exam).toContain('随机抽一个');
    expect(exam).toContain('对照参考结构');
    expect(exam).toContain('自写训练主题，非真题题干');
    expect(exam).toContain('自写结构模板，非真题范文/官方要求');
    expect(exam).toContain('继续整篇写作');
  });
});
