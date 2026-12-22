// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
// #100 题源离线适配自测：全部合成样本，不含第三方题文，不发网络请求。
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { quizSession } from '../src/domain/learning.js';
import {
  applyOfflineImport,
  collectOfflineSource,
  parseOfflineSource,
  previewOfflineImport,
} from '../src/domain/offline-source.js';
import { createUser } from '../src/domain/users.js';
import { listCases, startSimulation, submitCaseDrill } from '../src/domain/exam.js';

const QUAL = '系统架构设计师';
function comp(id: string, no: number, stem: string, answer = 'A', extra: object = {}) {
  return {
    sourceId: id,
    sourceUrl: `https://example.invalid/preview/select?id=${id}`,
    qualification: QUAL,
    subject: 'comprehensive',
    examYear: 2026,
    examSession: 'spring',
    questionNo: no,
    stem,
    options: ['合成选项甲', '合成选项乙', '合成选项丙', '合成选项丁'],
    answer,
    explanation: '合成解析',
    ...extra,
  };
}
function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'admin100', password: 'password-100', role: 'admin' });
  const before = db
    .prepare("SELECT COUNT(*) AS n FROM questions WHERE review_status='approved' AND retired=0")
    .get() as { n: number };
  return { db, admin, approvedBefore: before.n };
}

describe('#100 离线解析与联网开关', () => {
  it('未授权联网请求数为 0，fetcher 不被调用', async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return '<html></html>';
    };
    for (const opts of [{}, { networkEnabled: true }, { authorized: true }]) {
      const r = await collectOfflineSource({ urls: ['https://example.invalid/x'], fetcher, ...opts });
      expect(r.requests).toBe(0);
      expect(r.blocked).toBe(true);
    }
    expect(calls).toBe(0);
  });

  it('登录页与无题目页解析失败，写入为 0', () => {
    const { db, admin } = setup();
    for (const html of ['<html><body>请登录后查看</body></html>', '<html><body>暂无内容</body></html>']) {
      const parsed = parseOfflineSource(html);
      expect(parsed.materials).toHaveLength(0);
      expect(parsed.parseFailures).toHaveLength(1);
      const report = applyOfflineImport(db, admin.id, parsed);
      expect(report.insertedQuestions + report.insertedCases).toBe(0);
      expect(report.counts.playableNew).toBe(0);
    }
  });

  it('三科合成样本结构化解析，计数分开报', () => {
    const parsed = parseOfflineSource([
      comp('s1', 1, '合成综合题干一'),
      {
        sourceId: 'c1', qualification: QUAL, subject: 'case', examYear: 2026,
        examSession: 'spring', questionNo: 1, material: '合成案例材料', expectedSubQuestions: 1,
        subQuestionsMd: [{ stem: '合成案例子问', options: [], answer: [], analysis: '合成要点', points: 25 }],
      },
      {
        sourceId: 'e1', qualification: QUAL, subject: 'essay', examYear: 2026,
        examSession: 'spring', questionNo: 1, material: '合成论文题面',
      },
    ]);
    const preview = previewOfflineImport(null, parsed);
    expect(preview.counts.sourceLinks).toBe(1);
    expect(preview.counts.parsedMaterials).toBe(3);
    expect(preview.counts.subQuestions).toBe(3);
    expect(preview.counts.pendingNew).toBe(2); // 综合 1 + 案例材料 1
    expect(preview.counts.playableNew).toBe(0);
    expect(preview.counts.previewOnly).toBe(1); // 论文只预览
  });
});

describe('#100 三组反例', () => {
  it('反例1：同期同号混入系统分析师跳过、资格缺失待确认', () => {
    const parsed = parseOfflineSource([
      comp('a1', 1, '合成架构题'),
      comp('a2', 1, '合成分析师题', 'A', { qualification: '系统分析师' }),
      comp('a3', 1, '合成无资格题', 'A', { qualification: '' }),
    ]);
    const { counts, items } = previewOfflineImport(null, parsed);
    expect(counts.pendingNew).toBe(1);
    expect(counts.skippedQualification).toBe(1);
    expect(counts.needsConfirmation).toBe(1);
    expect(items.find((i) => i.sourceId === 'a2')?.status).toBe('skipped_qualification');
    expect(items.find((i) => i.sourceId === 'a3')?.status).toBe('needs_confirmation');
  });

  it('反例2：同号异题、同 key 不同答案、选项换序均冲突不回填', () => {
    const { db, admin, approvedBefore } = setup();
    const first = applyOfflineImport(db, admin.id, parseOfflineSource([comp('b1', 7, '合成原题干', 'A')]));
    expect(first.insertedQuestions).toBe(1);
    // 同号异题 + 同号同题不同答案
    const conflict = previewOfflineImport(
      db,
      parseOfflineSource([comp('b2', 7, '合成另一题干', 'B')]),
    );
    expect(conflict.counts.conflicts).toBe(1);
    expect(conflict.counts.pendingNew).toBe(0);
    // 同题干选项换序（答案字母随之变化）不自动回填
    const reordered = comp('b3', 8, '合成原题干', 'B', {
      options: ['合成选项乙', '合成选项甲', '合成选项丙', '合成选项丁'],
    });
    const preview = previewOfflineImport(db, parseOfflineSource([reordered]));
    expect(preview.counts.conflicts).toBe(1);
    const row = db
      .prepare("SELECT answer_json, review_status FROM questions WHERE content_key LIKE 'offline-%-7-1'")
      .get() as { answer_json: string; review_status: string };
    expect(JSON.parse(row.answer_json)).toEqual(['A']); // 已有题不变
    expect(row.review_status).toBe('pending');
    const after = db
      .prepare("SELECT COUNT(*) AS n FROM questions WHERE review_status='approved' AND retired=0")
      .get() as { n: number };
    expect(after.n).toBe(approvedBefore);
  });

  it('反例3：材料含 5 子问逐问保留，不只取第一问', () => {
    const subs = Array.from({ length: 5 }, (_, i) => ({
      stem: `合成材料子问${i + 1}`,
      options: ['甲', '乙', '丙', '丁'].map((x) => `子问${i + 1}选项${x}`),
      answer: 'A',
      analysis: '合成解析',
    }));
    const parsed = parseOfflineSource([
      {
        sourceId: 'm1', qualification: QUAL, subject: 'comprehensive', examYear: 2026,
        examSession: 'spring', questionNo: 20, material: '合成共享材料', subQuestionsMd: subs,
      },
    ]);
    const preview = previewOfflineImport(null, parsed);
    expect(preview.counts.subQuestions).toBe(5);
    expect(preview.counts.pendingNew).toBe(5);
    expect(preview.items).toHaveLength(5);
  });
});

describe('#100 显式导入隔离', () => {
  it('默认预览不写库；显式导入只进 pending，重复导入新增 0，不进组卷', () => {
    const { db, admin, approvedBefore } = setup();
    const parsed = parseOfflineSource([comp('d1', 3, '合成待审题')]);
    const totalBefore = (db.prepare('SELECT COUNT(*) AS n FROM questions').get() as { n: number }).n;
    previewOfflineImport(db, parsed);
    expect((db.prepare('SELECT COUNT(*) AS n FROM questions').get() as { n: number }).n).toBe(totalBefore);

    const applied = applyOfflineImport(db, admin.id, parsed);
    expect(applied.insertedQuestions).toBe(1);
    expect(applied.counts.playableNew).toBe(0);
    const again = applyOfflineImport(db, admin.id, parsed);
    expect(again.insertedQuestions).toBe(0);
    expect(again.counts.duplicates).toBe(1);

    const session = quizSession(db, admin.id, { mode: 'mixed', count: 50 });
    expect(session.some((q) => q.stem === '合成待审题')).toBe(false);
    const after = db
      .prepare("SELECT COUNT(*) AS n FROM questions WHERE review_status='approved' AND retired=0")
      .get() as { n: number };
    expect(after.n).toBe(approvedBefore);
  });

  it('案例整组进 case_materials pending，重复不新增；缺图残缺只预览', () => {
    const { db, admin } = setup();
    const caseRec = {
      sourceId: 'case1', qualification: QUAL, subject: 'case', examYear: 2026,
      examSession: 'autumn', questionNo: 2, material: '合成案例材料二', expectedSubQuestions: 2,
      subQuestionsMd: [
        { stem: '子问一', options: [], answer: [], analysis: '要点一', points: 10 },
        { stem: '子问二', options: [], answer: [], analysis: '要点二', points: 15 },
      ],
    };
    const missing = comp('img1', 9, '合成缺图题（见图）', 'A', { imageRequired: true });
    const parsed = parseOfflineSource([caseRec, missing]);
    const report = applyOfflineImport(db, admin.id, parsed);
    expect(report.insertedCases).toBe(1);
    expect(report.counts.incomplete).toBe(1);
    const row = db
      .prepare("SELECT review_status, questions_json FROM case_materials WHERE content_key LIKE 'offline-case-%'")
      .get() as { review_status: string; questions_json: string };
    expect(row.review_status).toBe('pending');
    expect(JSON.parse(row.questions_json)).toHaveLength(2);
    expect(applyOfflineImport(db, admin.id, parsed).insertedCases).toBe(0);
  });

  it('失败回滚：管理员不存在时整批不写入', () => {
    const { db } = setup();
    const parsed = parseOfflineSource([comp('r1', 11, '合成回滚题')]);
    const totalBefore = (db.prepare('SELECT COUNT(*) AS n FROM questions').get() as { n: number }).n;
    expect(() => applyOfflineImport(db, 999999, parsed)).toThrow();
    expect((db.prepare('SELECT COUNT(*) AS n FROM questions').get() as { n: number }).n).toBe(totalBefore);
    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM import_batches WHERE filename='offline-source'").get() as { n: number }).n,
    ).toBe(0);
  });
  it('独立反例修复：资格绕过、选项缺键、案例同key异材料、期望子问数', () => {
    const bypass = previewOfflineImport(null, parseOfflineSource([
      comp('x1', 1, '合成双资格题', 'A', { qualification: '系统分析师/系统架构设计师' }),
      comp('x2', 2, '合成否定资格题', 'A', { qualification: '非系统架构设计师' }),
    ]));
    expect(bypass.counts.needsConfirmation).toBe(2);
    expect(bypass.counts.pendingNew).toBe(0);
    const gap = previewOfflineImport(null, parseOfflineSource([
      comp('x3', 3, '合成缺键题', 'B', { options: { B: '乙', C: '丙', D: '丁' } }),
    ]));
    expect(gap.counts.incomplete).toBe(1);
    const { db, admin } = setup();
    const caseRec = (material: string) => ({
      sourceId: 'cx', qualification: QUAL, subject: 'case', examYear: 2026,
      examSession: 'spring', questionNo: 5, material, expectedSubQuestions: 1,
      subQuestionsMd: [{ stem: '子问', options: [], answer: [], analysis: '要点', points: 25 }],
    });
    expect(applyOfflineImport(db, admin.id, parseOfflineSource([caseRec('合成材料甲')])).insertedCases).toBe(1);
    const conflict = previewOfflineImport(db, parseOfflineSource([caseRec('合成材料乙')]));
    expect(conflict.counts.conflicts).toBe(1);
    const batch = db.prepare("SELECT total, accepted, rejected FROM import_batches WHERE filename='offline-source'").get() as { total: number; accepted: number; rejected: number };
    expect(batch.accepted + batch.rejected).toBe(batch.total);
    const expected = previewOfflineImport(null, parseOfflineSource([
      { ...caseRec('合成材料丙'), questionNo: 6, expectedSubQuestions: 5 },
    ]));
    expect(expected.counts.incomplete).toBe(1);
    expect(expected.counts.pendingNew).toBe(0);
  });
});

describe('#102 Codex 退回四点', () => {
  const caseComplete = (extra: object = {}, subExtra: object = {}) => ({
    sourceId: 'case102', qualification: QUAL, subject: 'case', examYear: 2026,
    examSession: 'spring', questionNo: 31, material: '合成案例材料102',
    expectedSubQuestions: 2,
    subQuestionsMd: [
      { stem: '子问甲：说明方案', analysis: '要点甲一；要点甲二', points: 10, ...subExtra },
      { prompt: '子问乙：说明取舍', reference: '要点乙一', points: 15 },
    ],
    ...extra,
  });

  it('P1-1 完整案例适配 {prompt,reference,points}，审核后列表/模拟/自评回读', () => {
    const { db, admin } = setup();
    const report = applyOfflineImport(db, admin.id, parseOfflineSource([caseComplete()]));
    expect(report.insertedCases).toBe(1);
    expect(report.counts.playableNew).toBe(0);
    const row = db.prepare("SELECT id, review_status, questions_json FROM case_materials WHERE content_key LIKE 'offline-case-%-31-1'").get() as { id: number; review_status: string; questions_json: string };
    expect(row.review_status).toBe('pending');
    expect(JSON.parse(row.questions_json)).toEqual([
      { prompt: '子问甲：说明方案', reference: '要点甲一；要点甲二', points: 10 },
      { prompt: '子问乙：说明取舍', reference: '要点乙一', points: 15 },
    ]);
    // pending 不进案例列表；隔离库模拟审核通过后真实回读
    expect(listCases(db, admin.id).some((c) => c.id === row.id)).toBe(false);
    db.prepare("UPDATE case_materials SET review_status='approved' WHERE id=?").run(row.id);
    const listed = listCases(db, admin.id).find((c) => c.id === row.id)!;
    expect(listed.questions).toEqual([
      { prompt: '子问甲：说明方案', points: 10 },
      { prompt: '子问乙：说明取舍', points: 15 },
    ]);
    expect(listed.maxScore).toBe(25);
    const drill = submitCaseDrill(db, admin.id, { caseId: row.id, answers: ['答甲', '答乙'], selfScore: 20, errorTags: [] });
    expect(drill).toMatchObject({ ok: true, maxScore: 25, reference: ['要点甲一；要点甲二', '要点乙一'] });
    // 模拟组卷：只保留本案例为 approved 案例，验证 prompt 快照无 undefined/NaN
    db.prepare("UPDATE case_materials SET review_status='pending' WHERE id<>?").run(row.id);
    const sim = startSimulation(db, admin.id, 'case') as unknown as { items: { prompt: string; explanation?: string }[] };
    expect(sim.items).toHaveLength(1);
    expect(sim.items[0].prompt).toContain('问题1（10分）：子问甲：说明方案');
    expect(sim.items[0].prompt).toContain('问题2（15分）：子问乙：说明取舍');
    expect(sim.items[0].prompt).not.toContain('undefined');
    expect(sim.items[0].prompt).not.toContain('NaN');
  });

  it('P1-1 缺分值/缺参考要点/缺材料/子问总数不明只预览不编造', () => {
    const { db, admin } = setup();
    const noPoints = caseComplete({}, { points: undefined });
    const badPoints = { ...caseComplete(), questionNo: 32, subQuestionsMd: [
      { stem: '子问甲', analysis: '要点', points: 0 },
      { stem: '子问乙', analysis: '要点', points: '十至十五分' },
    ] };
    const noRef = { ...caseComplete(), questionNo: 33, subQuestionsMd: [
      { stem: '子问甲', points: 10 }, { stem: '子问乙', analysis: '要点乙', points: 15 },
    ] };
    const noMaterial = { ...caseComplete(), questionNo: 34, material: '' };
    const unknownCount = { ...caseComplete(), questionNo: 35, expectedSubQuestions: undefined };
    const parsed = parseOfflineSource([noPoints, badPoints, noRef, noMaterial, unknownCount]);
    const preview = previewOfflineImport(db, parsed);
    expect(preview.counts.pendingNew).toBe(0);
    expect(preview.counts.incomplete).toBe(8); // 前四组各 2 子问
    expect(preview.counts.needsConfirmation).toBe(2); // 子问总数不明整组待确认
    expect(preview.items.some((i) => /分值/.test(i.reason))).toBe(true);
    expect(preview.items.some((i) => /expectedSubQuestions|子问总数/.test(i.reason))).toBe(true);
    expect(applyOfflineImport(db, admin.id, parsed).insertedCases).toBe(0);
  });

  it('P1-2 缺图不能入库：综合 https 图引用、案例无图/有图均整组 incomplete', () => {
    const { db, admin } = setup();
    const compImg = comp('img102', 41, '合成看图题', 'A', { imageRequired: true, imageUrl: 'https://example.invalid/fig.png' });
    const compImgNoRef = comp('img103', 42, '合成缺图题二', 'A', { imageRequired: true });
    const caseImg = { ...caseComplete(), questionNo: 43, subQuestionsMd: [
      { stem: '子问甲', analysis: '要点', points: 10, imageRequired: true },
      { stem: '子问乙', analysis: '要点', points: 15 },
    ] };
    const caseImgRef = { ...caseComplete(), questionNo: 44, subQuestionsMd: [
      { stem: '子问甲', analysis: '要点', points: 10, imageRequired: true, imageUrl: 'https://example.invalid/case.png' },
      { stem: '子问乙', analysis: '要点', points: 15 },
    ] };
    const parsed = parseOfflineSource([compImg, compImgNoRef, caseImg, caseImgRef]);
    const preview = previewOfflineImport(db, parsed);
    expect(preview.counts.pendingNew).toBe(0);
    expect(preview.counts.incomplete).toBe(6); // 综合2 + 案例整组2+2
    expect(preview.items.some((i) => i.reason.includes('https://example.invalid/fig.png'))).toBe(true);
    const report = applyOfflineImport(db, admin.id, parsed);
    expect(report.insertedQuestions + report.insertedCases).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM questions WHERE content_key LIKE 'offline-%-41-1'").get() as { n: number }).n).toBe(0);
  });

  it('P1-3 答案仅明确表示：带标签合法、任意文本不猜字母、布尔冲突待确认', () => {
    const opts8 = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛'].map((x) => `合成选项${x}`);
    const ok = previewOfflineImport(null, parseOfflineSource([
      comp('ans1', 51, '合成八选项题', 'Answer: B', { options: opts8 }),
      comp('ans2', 52, '合成带标签多选', '正确答案：A、C'),
      comp('ans3', 53, '合成小写多选', 'a b'),
      comp('ans4', 54, '合成数组答案', ['A', 'c'] as unknown as string),
    ]));
    expect(ok.counts.pendingNew).toBe(4);
    const bad = previewOfflineImport(null, parseOfflineSource([
      comp('ans5', 55, '合成非法答案一', 'Answer is B', { options: opts8 }),
      comp('ans6', 56, '合成非法答案二', '选B项'),
      comp('ans7', 57, '合成非法答案三', 'B选项正确'),
      comp('ans8', 58, '合成非法答案四', 'E'), // 超出 4 选项
      comp('ans9', 59, '合成非法答案五', ['AB'] as unknown as string),
    ]));
    expect(bad.counts.pendingNew).toBe(0);
    expect(bad.counts.incomplete + bad.counts.needsConfirmation).toBe(5);
    // 布尔选项与显式答案冲突 / 一致
    const boolOpts = (correctIdx: number) => ['甲', '乙', '丙', '丁'].map((x, i) => ({ text: `合成选项${x}`, isCorrect: i === correctIdx }));
    const conflict = previewOfflineImport(null, parseOfflineSource([
      comp('ans10', 60, '合成布尔冲突题', 'B', { options: boolOpts(0) }),
    ]));
    expect(conflict.counts.pendingNew).toBe(0);
    expect(conflict.counts.needsConfirmation).toBe(1);
    const agree = previewOfflineImport(null, parseOfflineSource([
      comp('ans11', 61, '合成布尔一致题', 'A', { options: boolOpts(0) }),
      comp('ans12', 62, '合成纯布尔题', '', { options: boolOpts(1) }),
    ]));
    expect(agree.counts.pendingNew).toBe(2);
    // 落库答案精确：Answer: B 只存 ["B"]
    const { db, admin } = setup();
    applyOfflineImport(db, admin.id, parseOfflineSource([comp('ans13', 63, '合成八选项落库', 'Answer: B', { options: opts8 })]));
    const row = db.prepare("SELECT answer_json FROM questions WHERE content_key LIKE 'offline-%-63-1'").get() as { answer_json: string };
    expect(JSON.parse(row.answer_json)).toEqual(['B']);
  });

  it('P2 解析不同单列冲突不覆盖（批内与跨批），解析相同才精确重复', () => {
    const { db, admin } = setup();
    // 批内同 key 同题同答案、解析不同
    const inBatch = previewOfflineImport(null, parseOfflineSource([
      comp('exp1', 71, '合成解析冲突题', 'A', { explanation: '解析甲' }),
      comp('exp2', 71, '合成解析冲突题', 'A', { explanation: '解析乙' }),
      comp('exp3', 71, '合成解析冲突题', 'A', { explanation: '解析甲' }),
    ]));
    expect(inBatch.counts.pendingNew).toBe(1);
    expect(inBatch.counts.conflicts).toBe(1);
    expect(inBatch.counts.duplicates).toBe(1);
    expect(inBatch.items.some((i) => i.status === 'conflict' && /解析/.test(i.reason))).toBe(true);
    // 跨批：先落库，再同 key 解析不同 -> 冲突且不覆盖；解析相同 -> 重复
    applyOfflineImport(db, admin.id, parseOfflineSource([comp('exp4', 72, '合成跨批解析题', 'A', { explanation: '原解析' })]));
    const cross = previewOfflineImport(db, parseOfflineSource([comp('exp5', 72, '合成跨批解析题', 'A', { explanation: '新解析' })]));
    expect(cross.counts.conflicts).toBe(1);
    expect(cross.counts.duplicates).toBe(0);
    const same = previewOfflineImport(db, parseOfflineSource([comp('exp6', 72, '合成跨批解析题', 'A', { explanation: '原解析' })]));
    expect(same.counts.duplicates).toBe(1);
    // 跨批不同 key 同题干解析不同也冲突
    const crossStem = previewOfflineImport(db, parseOfflineSource([comp('exp7', 73, '合成跨批解析题', 'A', { explanation: '另一解析' })]));
    expect(crossStem.counts.conflicts).toBe(1);
    const row = db.prepare("SELECT explanation FROM questions WHERE content_key LIKE 'offline-%-72-1'").get() as { explanation: string };
    expect(row.explanation).toBe('原解析');
  });

  it('资格来源未核实明示待审核确认，不宣称已完整', () => {
    const preview = previewOfflineImport(null, parseOfflineSource([comp('q102', 81, '合成资格未核实题')]));
    expect(preview.counts.pendingNew).toBe(1);
    expect(preview.items[0].reason).toMatch(/资格来源未核实/);
    expect(preview.items[0].reason).toMatch(/待审核确认|待确认/);
  });
});

describe('#102 G4 对抗负例', () => {
  it('案例重复/参考要点冲突/分值冲突；answer 长文作要点；含选项与材料级缺图残缺', () => {
    const { db, admin } = setup();
    const base = {
      sourceId: 'g4c', qualification: QUAL, subject: 'case', examYear: 2026,
      examSession: 'spring', questionNo: 91, material: '合成G4案例', expectedSubQuestions: 1,
      subQuestionsMd: [{ stem: '子问', answer: '参考要点长文：先隔离再回滚', points: '25分' }],
    };
    expect(applyOfflineImport(db, admin.id, parseOfflineSource([base])).insertedCases).toBe(1);
    const row = db.prepare("SELECT questions_json FROM case_materials WHERE content_key LIKE 'offline-case-%-91-1'").get() as { questions_json: string };
    expect(JSON.parse(row.questions_json)).toEqual([
      { prompt: '子问', reference: '参考要点长文：先隔离再回滚', points: 25 },
    ]);
    expect(previewOfflineImport(db, parseOfflineSource([base])).counts.duplicates).toBe(1);
    const refDiff = { ...base, subQuestionsMd: [{ stem: '子问', analysis: '另一要点', points: 25 }] };
    expect(previewOfflineImport(db, parseOfflineSource([refDiff])).counts.conflicts).toBe(1);
    const pointsDiff = { ...base, subQuestionsMd: [{ stem: '子问', answer: '参考要点长文：先隔离再回滚', points: 20 }] };
    expect(previewOfflineImport(db, parseOfflineSource([pointsDiff])).counts.conflicts).toBe(1);
    const withOptions = { ...base, questionNo: 92, subQuestionsMd: [
      { stem: '子问', options: ['甲', '乙'], answer: 'A', analysis: '要点', points: 25 },
    ] };
    const materialImage = { ...base, questionNo: 93, imageRequired: true };
    const preview = previewOfflineImport(db, parseOfflineSource([withOptions, materialImage]));
    expect(preview.counts.incomplete).toBe(2);
    expect(preview.counts.pendingNew).toBe(0);
  });

  it('站内图引用可落库；外部图引用未标 required 也不静默丢图入库', () => {
    const { db, admin } = setup();
    const local = comp('g4img1', 94, '合成站内图题', 'A', { imageRequired: true, imageRef: '/api/diagrams/synth-fig.svg' });
    const external = comp('g4img2', 95, '合成外部图题', 'A', { imageUrl: 'https://example.invalid/x.png' });
    const report = applyOfflineImport(db, admin.id, parseOfflineSource([local, external]));
    expect(report.insertedQuestions).toBe(1);
    expect(report.counts.incomplete).toBe(1);
    const row = db.prepare("SELECT image_ref FROM questions WHERE content_key LIKE 'offline-%-94-1'").get() as { image_ref: string };
    expect(row.image_ref).toBe('/api/diagrams/synth-fig.svg');
  });

  it('更多非法答案不猜：无冒号标签、和连接、句号、数字、布尔非布尔/全假', () => {
    const boolOpts = (flag: unknown) => ['甲', '乙'].map((x) => ({ text: `合成选项${x}`, isCorrect: flag }));
    const preview = previewOfflineImport(null, parseOfflineSource([
      comp('g4a1', 96, '合成非法甲', '答案 B'),
      comp('g4a2', 97, '合成非法乙', 'A和B'),
      comp('g4a3', 98, '合成非法丙', 'B。'),
      comp('g4a4', 99, '合成非法丁', 2 as unknown as string),
      comp('g4a5', 100, '合成非法戊', '', { options: boolOpts('yes') }),
      comp('g4a6', 101, '合成非法己', '', { options: boolOpts(false) }),
    ]));
    expect(preview.counts.pendingNew).toBe(0);
    expect(preview.counts.incomplete).toBe(6);
  });

  it('批内不同 key 同题解析冲突；与已审核题解析冲突不覆盖原题', () => {
    const inBatch = previewOfflineImport(null, parseOfflineSource([
      comp('g4e1', 102, '合成批内同题', 'A', { explanation: '解析一' }),
      comp('g4e2', 103, '合成批内同题', 'A', { explanation: '解析二' }),
    ]));
    expect(inBatch.counts.pendingNew).toBe(1);
    expect(inBatch.counts.conflicts).toBe(1);
    const { db, admin, approvedBefore } = setup();
    db.prepare(
      `INSERT INTO questions (content_key, subject, qtype, stem, options_json, answer_json, explanation, provenance, review_status)
       VALUES ('g4-approved', 'comprehensive', 'single', '合成已审核题', ?, '["A"]', '原解析', 'manual', 'approved')`,
    ).run(JSON.stringify(['合成选项甲', '合成选项乙', '合成选项丙', '合成选项丁']));
    const preview = previewOfflineImport(db, parseOfflineSource([
      comp('g4e3', 104, '合成已审核题', 'A', { explanation: '新解析' }),
    ]));
    expect(preview.counts.conflicts).toBe(1);
    expect(preview.counts.pendingNew).toBe(0);
    const row = db.prepare("SELECT explanation, review_status FROM questions WHERE content_key='g4-approved'").get() as { explanation: string; review_status: string };
    expect(row).toEqual({ explanation: '原解析', review_status: 'approved' });
    expect(approvedBefore).toBeGreaterThan(0);
  });
});

describe('#102 内嵌图片文本扫描（独立测试 P2）', () => {
  const caseRec = (no: number, extra: object = {}, subExtra: object = {}) => ({
    sourceId: `emb-case-${no}`, qualification: QUAL, subject: 'case', examYear: 2026,
    examSession: 'spring', questionNo: no, material: '合成案例材料（内嵌图）',
    expectedSubQuestions: 2,
    subQuestionsMd: [
      { prompt: '子问甲：说明方案', reference: '要点甲', points: 10, ...subExtra },
      { prompt: '子问乙：说明取舍', reference: '要点乙', points: 15 },
    ],
    ...extra,
  });

  it('综合题干/选项/解析内嵌外部图 incomplete 只预览，纯文字如图所示不拦', () => {
    const { db, admin } = setup();
    const parsed = parseOfflineSource([
      comp('emb1', 201, '合成题干 ![图](https://example.invalid/a.png) 求解'),
      comp('emb2', 202, '合成选项图题', 'A', {
        options: ['合成选项甲', '<img src="https://example.invalid/b.png">', '合成选项丙', '合成选项丁'],
      }),
      comp('emb3', 203, '合成解析图题', 'A', {
        explanation: '合成解析 ![图](http://example.invalid/c.png)',
      }),
      comp('emb4', 204, '如图所示，合成纯文字题（无内嵌图标记）'),
    ]);
    const preview = previewOfflineImport(db, parsed);
    expect(preview.counts.pendingNew).toBe(1);
    expect(preview.counts.incomplete).toBe(3);
    expect(preview.items.filter((i) => i.status === 'incomplete').every((i) => /内嵌.*外部图片|外部图片.*内嵌/.test(i.reason))).toBe(true);
    expect(preview.items.some((i) => i.reason.includes('https://example.invalid/a.png'))).toBe(true);
    expect(preview.items.some((i) => i.reason.includes('https://example.invalid/b.png'))).toBe(true);
    const report = applyOfflineImport(db, admin.id, parsed);
    expect(report.insertedQuestions).toBe(1);
    for (const no of [201, 202, 203]) {
      expect((db.prepare(`SELECT COUNT(*) AS n FROM questions WHERE content_key LIKE 'offline-%-${no}-1'`).get() as { n: number }).n).toBe(0);
    }
  });

  it('综合共享材料内嵌外部图整组子问 incomplete；单子问内嵌只拦该子问', () => {
    const shared = {
      sourceId: 'emb-shared', qualification: QUAL, subject: 'comprehensive', examYear: 2026,
      examSession: 'spring', questionNo: 205,
      material: '合成共享材料 ![图](https://example.invalid/shared.png)',
      expectedSubQuestions: 2,
      subQuestionsMd: [
        { stem: '共享子问一', options: ['甲', '乙', '丙', '丁'], answer: 'A', analysis: '解析一' },
        { stem: '共享子问二', options: ['甲', '乙', '丙', '丁'], answer: 'B', analysis: '解析二' },
      ],
    };
    const partial = {
      ...shared, sourceId: 'emb-partial', questionNo: 206, material: '合成共享材料纯文字',
      subQuestionsMd: [
        { prompt: '局部子问一 <img src="https://example.invalid/p.png">', options: ['甲', '乙', '丙', '丁'], answer: 'A', analysis: '解析一' },
        { prompt: '局部子问二', options: ['甲', '乙', '丙', '丁'], answer: 'B', analysis: '解析二' },
      ],
    };
    const preview = previewOfflineImport(null, parseOfflineSource([shared, partial]));
    expect(preview.counts.incomplete).toBe(3);
    expect(preview.counts.pendingNew).toBe(1);
  });

  it('案例材料/scenario/prompt/参考要点内嵌外部图整组 incomplete 只预览', () => {
    const { db, admin } = setup();
    const parsed = parseOfflineSource([
      caseRec(207, { material: '合成案例材料 ![图](https://example.invalid/case-a.png)' }),
      caseRec(208, { material: undefined, scenario: '合成案例场景 <img src="https://example.invalid/case-b.png">' }),
      caseRec(209, {}, { prompt: '子问甲 ![图](https://example.invalid/case-c.png)' }),
      caseRec(210, {}, { reference: '要点甲 <img src=https://example.invalid/case-d.png>' }),
    ]);
    const preview = previewOfflineImport(db, parsed);
    expect(preview.counts.pendingNew).toBe(0);
    expect(preview.counts.incomplete).toBe(8);
    expect(applyOfflineImport(db, admin.id, parsed).insertedCases).toBe(0);
  });

  it('站内图内嵌文本同样只预览（纯文本渲染不显示标记，须改走 imageRef）；imageRef 字段站内图照旧可进待审', () => {
    const { db, admin } = setup();
    const parsed = parseOfflineSource([
      comp('emb-local1', 211, '合成站内内嵌题 ![图](/api/diagrams/synth-fig.svg)'),
      comp('emb-local2', 212, '合成站内字段题（见图）', 'A', {
        imageRequired: true, imageRef: '/api/diagrams/synth-fig.svg',
      }),
      caseRec(213, { material: '合成案例材料 ![图](/api/diagrams/synth-fig.svg)' }),
    ]);
    const preview = previewOfflineImport(db, parsed);
    expect(preview.counts.pendingNew).toBe(1);
    expect(preview.counts.incomplete).toBe(3);
    expect(preview.items.some((i) => i.sourceId === 'emb-local1' && /imageRef/.test(i.reason))).toBe(true);
    expect(applyOfflineImport(db, admin.id, parsed).insertedQuestions).toBe(1);
  });

  it('内嵌变体均识别：大小写/引号/尖括号标题/srcset/协议相对/引用式；普通链接文本不拦', () => {
    const preview = previewOfflineImport(null, parseOfflineSource([
      comp('embv1', 221, "合成变体一 <IMG SRC='https://example.invalid/v1.png'>"),
      comp('embv2', 222, '合成变体二 ![图](<https://example.invalid/v2.png> "标题")'),
      comp('embv3', 223, '合成变体三 <img srcset="https://example.invalid/v3.png 1x">'),
      comp('embv4', 224, '合成变体四 ![图](//example.invalid/v4.png)'),
      comp('embv5', 225, '合成变体五 ![图][fig]\n\n[fig]: https://example.invalid/v5.png'),
      comp('embv6', 226, '合成普通链接题，参考 [资料](https://example.invalid/doc) 与 https://example.invalid/page'),
      comp('embv7', 227, '合成变体六 ![图]'),
      comp('embv8', 228, '合成变体七 <picture><source srcset="https://example.invalid/v8.png"></picture>'),
      comp('embv9', 229, '合成变体八 ![图[1]](https://example.invalid/v9.png (标题))'),
    ]));
    expect(preview.counts.incomplete).toBe(8);
    expect(preview.counts.pendingNew).toBe(1);
  });
});

describe('#102 第二轮退回：综合题共享材料保留', () => {
  const sharedMaterial =
    '合成共享材料：某系统每日新增日志 50GB，保留 30 天，峰值写入为平时的 3 倍。';
  const sharedRec = (extra: object = {}) => ({
    sourceId: 'shared-50gb', qualification: QUAL, subject: 'comprehensive',
    examYear: 2026, examSession: 'spring', questionNo: 301,
    material: sharedMaterial, expectedSubQuestions: 2,
    subQuestionsMd: [
      {
        stem: '子问一：30 天日志总量约为多少？',
        options: ['150GB', '1500GB', '500GB', '50GB'], answer: 'B',
        analysis: '解析一：50GB × 30 = 1500GB。',
      },
      {
        stem: '子问二：峰值写入时优先保障什么？',
        options: ['写入吞吐', '报表美观', '字体大小', '菜单层级'], answer: 'A',
        analysis: '解析二：峰值 3 倍先保障写入吞吐。',
      },
    ],
    ...extra,
  });

  it('material 含 50GB 的两子问回读完整材料+各自问题，答案解析绑定，重复导入新增 0', () => {
    const { db, admin, approvedBefore } = setup();
    const parsed = parseOfflineSource([sharedRec()]);
    const report = applyOfflineImport(db, admin.id, parsed);
    expect(report.insertedQuestions).toBe(2);
    expect(report.counts.pendingNew).toBe(2);
    expect(report.counts.playableNew).toBe(0);
    const rows = db.prepare(
      `SELECT content_key, stem, answer_json, explanation, review_status
       FROM questions WHERE content_key LIKE 'offline-comprehensive-%-301-%'
       ORDER BY content_key`,
    ).all() as { content_key: string; stem: string; answer_json: string; explanation: string; review_status: string }[];
    expect(rows).toHaveLength(2);
    expect(rows[0].stem).toBe(
      `【共享材料】\n${sharedMaterial}\n\n【问题】\n子问一：30 天日志总量约为多少？`,
    );
    expect(rows[1].stem).toBe(
      `【共享材料】\n${sharedMaterial}\n\n【问题】\n子问二：峰值写入时优先保障什么？`,
    );
    expect(rows.every((r) => r.stem.includes('50GB') && r.review_status === 'pending')).toBe(true);
    expect(JSON.parse(rows[0].answer_json)).toEqual(['B']);
    expect(rows[0].explanation).toContain('解析一');
    expect(JSON.parse(rows[1].answer_json)).toEqual(['A']);
    expect(rows[1].explanation).toContain('解析二');
    const again = applyOfflineImport(db, admin.id, parsed);
    expect(again.insertedQuestions).toBe(0);
    expect(again.counts.duplicates).toBe(2);
    const approvedAfter = (db.prepare(
      "SELECT COUNT(*) AS n FROM questions WHERE review_status='approved' AND retired=0",
    ).get() as { n: number }).n;
    expect(approvedAfter).toBe(approvedBefore);
  });

  it('material===stem 不重复拼接；material 为空只留子问；别名入口同样保留', () => {
    const { db, admin } = setup();
    const sameText = '合成同文题干：材料与子问完全相同。';
    const report = applyOfflineImport(db, admin.id, parseOfflineSource([
      {
        sourceId: 'shared-same', qualification: QUAL, subject: 'comprehensive',
        examYear: 2026, examSession: 'spring', questionNo: 302,
        material: sameText, expectedSubQuestions: 1,
        subQuestionsMd: [{ stem: sameText, options: ['甲', '乙', '丙', '丁'], answer: 'A', analysis: '同文解析' }],
      },
      {
        sourceId: 'shared-empty', qualification: QUAL, subject: 'comprehensive',
        examYear: 2026, examSession: 'spring', questionNo: 303,
        material: '', expectedSubQuestions: 1,
        subQuestionsMd: [{ stem: '无材料子问', options: ['甲', '乙', '丙', '丁'], answer: 'C', analysis: '无材料解析' }],
      },
      {
        sourceId: 'shared-alias', qualification: QUAL, subject: 'comprehensive',
        examYear: 2026, examSession: 'spring', questionNo: 304,
        promptMd: '合成别名材料：容量 50GB。', expectedSubQuestions: 1,
        subQuestionsMd: [{ stem: '别名子问', options: ['甲', '乙', '丙', '丁'], answer: 'D', analysis: '别名解析' }],
      },
    ]));
    expect(report.insertedQuestions).toBe(3);
    const stems = (db.prepare(
      `SELECT stem FROM questions WHERE content_key LIKE 'offline-comprehensive-%-30%-1'
       ORDER BY content_key`,
    ).all() as { stem: string }[]).map((r) => r.stem);
    expect(stems[0]).toBe(sameText);
    expect(stems[1]).toBe('无材料子问');
    expect(stems[2]).toBe('【共享材料】\n合成别名材料：容量 50GB。\n\n【问题】\n别名子问');
  });

  it('material 别名链空/空白/非字符串不遮蔽后续非空别名，材料落库不丢失', () => {
    const sub = [{ stem: '遮蔽回归子问', options: ['甲', '乙', '丙', '丁'], answer: 'A', analysis: '遮蔽回归解析' }];
    const rec = (no: number, extra: object) => ({
      sourceId: `alias-shadow-${no}`, qualification: QUAL, subject: 'comprehensive',
      examYear: 2026, examSession: 'spring', questionNo: no,
      expectedSubQuestions: 1, subQuestionsMd: sub, ...extra,
    });
    const parsed = parseOfflineSource([
      rec(311, { material: '', scenario: '空串遮蔽后材料甲' }),
      rec(312, { material: '   ', scenario: '', promptMd: '空白遮蔽后材料乙' }),
      rec(313, { material: 123, scenario: { text: '对象不是材料' }, prompt: '非字符串遮蔽后材料丙' }),
      rec(314, { material: false, scenario: [], promptMd: ' \t ', prompt: 0, stem: '多重遮蔽后材料丁' }),
      rec(315, { material: '', scenario: null, promptMd: '  ', prompt: undefined, stem: 42, title: '末位别名材料戊' }),
      rec(316, { material: '  首选材料己  ', scenario: '次选材料不应覆盖' }),
      rec(317, { material: '', scenario: '  ', promptMd: 7, prompt: false, stem: [], title: '   ' }),
    ]);
    expect(parsed.materials.map((m) => m.material)).toEqual([
      '空串遮蔽后材料甲',
      '空白遮蔽后材料乙',
      '非字符串遮蔽后材料丙',
      '多重遮蔽后材料丁',
      '末位别名材料戊',
      '首选材料己',
      '',
    ]);
    const { db, admin } = setup();
    const report = applyOfflineImport(db, admin.id, parseOfflineSource([
      rec(318, { material: '   ', scenario: 99, promptMd: '落库共享材料：容量 50GB。' }),
    ]));
    expect(report.insertedQuestions).toBe(1);
    const row = db.prepare(
      "SELECT stem, review_status FROM questions WHERE content_key LIKE 'offline-comprehensive-%-318-1'",
    ).get() as { stem: string; review_status: string };
    expect(row.stem).toBe('【共享材料】\n落库共享材料：容量 50GB。\n\n【问题】\n遮蔽回归子问');
    expect(row.review_status).toBe('pending');
  });

  it('材料变更同 key 冲突不覆盖；同子问不同材料不误判重复；材料含图仍只预览', () => {
    const { db, admin } = setup();
    expect(applyOfflineImport(db, admin.id, parseOfflineSource([sharedRec()])).insertedQuestions).toBe(2);
    const changed = previewOfflineImport(db, parseOfflineSource([
      sharedRec({ material: '合成共享材料：某系统每日新增日志 80GB，保留 30 天。' }),
    ]));
    expect(changed.counts.conflicts).toBe(2);
    expect(changed.counts.duplicates).toBe(0);
    expect(changed.counts.pendingNew).toBe(0);
    const otherMaterial = previewOfflineImport(db, parseOfflineSource([
      sharedRec({ sourceId: 'shared-other', questionNo: 305, material: '另一份合成材料：容量 50GB。' }),
    ]));
    expect(otherMaterial.counts.pendingNew).toBe(2);
    expect(otherMaterial.counts.duplicates).toBe(0);
    const withImage = parseOfflineSource([
      sharedRec({
        sourceId: 'shared-image', questionNo: 306,
        material: `${sharedMaterial} ![图](https://example.invalid/shared-50gb.png)`,
      }),
    ]);
    const imagePreview = previewOfflineImport(db, withImage);
    expect(imagePreview.counts.incomplete).toBe(2);
    expect(imagePreview.counts.pendingNew).toBe(0);
    expect(applyOfflineImport(db, admin.id, withImage).insertedQuestions).toBe(0);
    const row = db.prepare(
      "SELECT stem FROM questions WHERE content_key LIKE 'offline-comprehensive-%-301-1'",
    ).get() as { stem: string };
    expect(row.stem).toContain('50GB');
    expect(row.stem).not.toContain('80GB');
  });
});
