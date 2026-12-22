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
        examSession: 'spring', questionNo: 1, material: '合成案例材料',
        subQuestionsMd: [{ stem: '合成案例子问', options: [], answer: [], analysis: '合成要点' }],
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
      examSession: 'autumn', questionNo: 2, material: '合成案例材料二',
      subQuestionsMd: [
        { stem: '子问一', options: [], answer: [], analysis: '要点一' },
        { stem: '子问二', options: [], answer: [], analysis: '要点二' },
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
      examSession: 'spring', questionNo: 5, material,
      subQuestionsMd: [{ stem: '子问', options: [], answer: [], analysis: '要点' }],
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
