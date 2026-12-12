// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import {
  applyProgressImport,
  bankStats,
  createBankQuestion,
  createPaper,
  addQuestionsToPaper,
  deleteBankQuestion,
  editBankQuestion,
  exportProgress,
  extractExamPeriod,
  importQuestions,
  listBankQuestions,
  parseJsonQuestions,
  parsePdfQuestions,
  parseTextQuestions,
  previewProgressImport,
  resolveDispute,
  reviewQuestion,
  validateQuestion,
} from '../src/domain/bank.js';
import { answerQuestion, flagQuestion, quizSession } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'lutao', password: 'password-1', role: 'admin' });
  const member = createUser(db, { username: 'colleague', password: 'password-2', role: 'member' });
  return { db, admin, member };
}

/** 生成一页最小 PDF（英文文本），供 unpdf 抽取测试。 */
function makePdf(lines: string[]): Uint8Array {
  const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content =
    'BT /F1 12 Tf 50 800 Td ' +
    lines.map((l) => `(${escape(l)}) Tj 0 -18 Td`).join(' ') +
    ' ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

describe('导入完整性校验', () => {
  it('空选项过滤时答案字母重映射', () => {
    const result = validateQuestion({
      stem: '题干',
      options: ['', '选项乙', '选项丙'],
      answer: 'C',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.question.options).toEqual(['选项乙', '选项丙']);
      expect(result.question.answer).toEqual(['B']);
    }
  });

  it('答案指向空选项、题干为空、选项不足、答案越界均拒绝', () => {
    expect(validateQuestion({ stem: 'x', options: ['', 'b'], answer: 'A' }).ok).toBe(false);
    expect(validateQuestion({ stem: ' ', options: ['a', 'b'], answer: 'A' }).ok).toBe(false);
    expect(validateQuestion({ stem: 'x', options: ['a'], answer: 'A' }).ok).toBe(false);
    expect(validateQuestion({ stem: 'x', options: ['a', 'b'], answer: 'D' }).ok).toBe(false);
    expect(validateQuestion({ stem: 'x', options: ['a', 'b'] }).ok).toBe(false);
  });

  it('年份上下半年提取，提取不到不瞎编', () => {
    expect(extractExamPeriod('2023年下半年真题.pdf')).toEqual({
      examYear: 2023,
      examSession: 'autumn',
    });
    expect(extractExamPeriod('2024上 综合知识')).toEqual({
      examYear: 2024,
      examSession: 'spring',
    });
    expect(extractExamPeriod('某年真题')).toEqual({ examYear: null, examSession: null });
    expect(extractExamPeriod('2022年试题')).toEqual({ examYear: 2022, examSession: null });
  });
});

describe('四通道解析', () => {
  it('Markdown 通道解析题干/选项/答案/解析/考点', () => {
    const list = parseTextQuestions(
      `## 1. 以下哪项属于质量属性场景要素？\nA. 刺激源\nB. 数据库表\nC. 编译器\nD. 操作系统\n答案：A\n解析：刺激源是六要素之一。\n考点：kp-302\n\n## 2. 第二题题干\nA. 甲\nB. 乙\n答案：B`,
    );
    expect(list).toHaveLength(2);
    expect(list[0].answer).toBe('A');
    expect(list[0].kpSlug).toBe('kp-302');
    expect(list[1].stem).toContain('第二题');
  });

  it('批量文本通道解析题号块', () => {
    const list = parseTextQuestions(
      '1、第一题\nA、甲\nB、乙\n答案：B\n\n2、第二题\nA、甲\nB、乙\nC、丙\n答案：AC',
    );
    expect(list).toHaveLength(2);
    expect(list[1].answer).toBe('AC');
  });

  it('JSON 通道兼容字段别名与选项对象', () => {
    const list = parseJsonQuestions(
      JSON.stringify({
        questions: [
          { question: '题干一', options: { A: '甲', B: '乙' }, correctAnswer: 'B', year: 2023 },
        ],
      }),
    );
    expect(list[0].stem).toBe('题干一');
    const validated = validateQuestion(list[0]);
    expect(validated.ok).toBe(true);
    if (validated.ok) expect(validated.question.examYear).toBe(2023);
  });

  it('PDF 通道抽取文本并解析题目', async () => {
    const pdf = makePdf([
      '1. Which is a quality attribute?',
      'A. Availability',
      'B. Compiler',
      'Answer: A',
      '2. Second question stem',
      'A. Alpha',
      'B. Beta',
      'Answer: B',
    ]);
    const list = await parsePdfQuestions(pdf);
    expect(list.length).toBeGreaterThanOrEqual(2);
    expect(validateQuestion(list[0]).ok).toBe(true);
  });
});

describe('导入与审核流转', () => {
  it('导入逐题报告，待审核不进组卷，审核通过后进组卷', () => {
    const { db, admin, member } = setup();
    const report = importQuestions(db, admin.id, {
      channel: 'markdown',
      filename: '2023年下半年真题.md',
      provenance: 'past_exam',
      rawList: [
        { stem: '真题一：架构风格？', options: ['甲', '乙'], answer: 'A' },
        { stem: '', options: ['甲', '乙'], answer: 'A' },
        { stem: '真题二：答案指向空选项', options: ['', '乙'], answer: 'A' },
      ],
    });
    expect(report.accepted).toBe(1);
    expect(report.rejected).toHaveLength(2);
    const qid = report.questionIds[0];
    const pending = listBankQuestions(db, { status: 'pending' });
    expect(pending.questions[0].badgeText).toContain('真题·2023下');
    expect(pending.questions[0].unverified).toBe(true);
    // 待审核题不进组卷
    const before = quizSession(db, member.id, { mode: 'mixed', count: 50 });
    expect(before.some((q) => q.id === qid)).toBe(false);
    reviewQuestion(db, qid, 'approve');
    const approved = listBankQuestions(db, { status: 'approved', q: '真题一' });
    expect(approved.questions.some((q) => q.id === qid)).toBe(true);
  });

  it('AI 题默认 pending，手动录入直接 approved', () => {
    const { db, admin } = setup();
    const ai = createBankQuestion(db, admin.id, {
      stem: 'AI 生成题',
      options: ['甲', '乙'],
      answer: 'A',
      provenance: 'ai',
    });
    expect(ai.ok && ai.question.reviewStatus).toBe('pending');
    const manual = createBankQuestion(db, admin.id, {
      stem: '手动录入题',
      options: ['甲', '乙'],
      answer: 'B',
    });
    expect(manual.ok && manual.question.reviewStatus).toBe('approved');
  });

  it('存疑标记使已审核题退出组卷，复核通过恢复、驳回下架', () => {
    const { db, admin, member } = setup();
    const created = createBankQuestion(db, admin.id, {
      stem: '存疑闭环题',
      options: ['甲', '乙'],
      answer: 'A',
    });
    if (!created.ok) throw new Error('create failed');
    const qid = created.question.id;
    flagQuestion(db, member.id, qid, '答案可能有误');
    expect(listBankQuestions(db, { status: 'disputed' }).total).toBe(19); // 18 道存疑（14 导入审计+4 解析补写）+ 本题
    expect(
      quizSession(db, member.id, { mode: 'mixed', count: 50 }).some((q) => q.id === qid),
    ).toBe(false);
    const resolved = resolveDispute(db, admin.id, qid, 'approve', '复核无误');
    expect(resolved?.reviewStatus).toBe('approved');
    expect(resolved?.openFlags).toBe(0);
    flagQuestion(db, member.id, qid, '再次存疑');
    const rejected = resolveDispute(db, admin.id, qid, 'reject', '确认有误');
    expect(rejected?.reviewStatus).toBe('rejected');
  });

  it('最小编辑改答案/年份/考点并重新校验', () => {
    const { db, admin } = setup();
    const created = createBankQuestion(db, admin.id, {
      stem: '待编辑题',
      options: ['甲', '乙'],
      answer: 'A',
    });
    if (!created.ok) throw new Error('create failed');
    const edited = editBankQuestion(db, created.question.id, {
      answer: 'B',
      examYear: 2024,
      examSession: 'spring',
      explanation: '更正解析',
    });
    expect(edited.ok).toBe(true);
    if (edited.ok) {
      expect(edited.question.answer).toEqual(['B']);
      expect(edited.question.badgeText).toContain('2024上');
    }
    const bad = editBankQuestion(db, created.question.id, { answer: 'D' });
    expect(bad.ok).toBe(false);
  });

  it('题库统计与搜索筛选、删除', () => {
    const { db, admin } = setup();
    createBankQuestion(db, admin.id, {
      stem: '统计专用题干关键词',
      options: ['甲', '乙'],
      answer: 'A',
      provenance: 'ai',
    });
    const stats = bankStats(db);
    expect(stats.byProvenance.length).toBeGreaterThan(0);
    const found = listBankQuestions(db, { q: '统计专用', provenance: 'ai' });
    expect(found.total).toBe(1);
    expect(deleteBankQuestion(db, found.questions[0].id)).toBe(true);
    expect(listBankQuestions(db, { q: '统计专用' }).total).toBe(0);
  });

  it('真题卷显式建卷与题目关联', () => {
    const { db, admin } = setup();
    const paper = createPaper(db, admin.id, { title: '2023年下半年综合知识真题' }) as {
      id: number;
      exam_year: number;
      exam_session: string;
    };
    expect(paper.exam_year).toBe(2023);
    expect(paper.exam_session).toBe('autumn');
    const report = importQuestions(db, admin.id, {
      channel: 'batch',
      provenance: 'past_exam',
      paperId: paper.id,
      rawList: [{ stem: '卷内题', options: ['甲', '乙'], answer: 'A' }],
    });
    const linked = db
      .prepare('SELECT COUNT(*) AS n FROM paper_questions WHERE paper_id = ?')
      .get(paper.id) as { n: number };
    expect(linked.n).toBe(1);
    expect(report.accepted).toBe(1);
    const extra = createBankQuestion(db, admin.id, {
      stem: '补加题',
      options: ['甲', '乙'],
      answer: 'A',
    });
    if (!extra.ok) throw new Error('create failed');
    expect(addQuestionsToPaper(db, paper.id, [extra.question.id])?.added).toBe(1);
  });
});

describe('进度导出/导入防清空', () => {
  it('导出后导入到另一用户，合并且备份，空文件拒绝', () => {
    const { db, admin, member } = setup();
    const session = quizSession(db, admin.id, { mode: 'mixed', count: 3 });
    for (const q of session) answerQuestion(db, admin.id, { questionId: q.id, selected: ['A'] });
    const exported = exportProgress(db, admin.id);
    expect(exported.attempts.length).toBe(3);

    const preview = previewProgressImport(db, exported);
    expect(preview.ok).toBe(true);

    const applied = applyProgressImport(db, member.id, exported);
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.applied.attempts).toBe(3);
      expect(applied.backupId).toBeGreaterThan(0);
    }
    const memberAttempts = db
      .prepare('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ?')
      .get(member.id) as { n: number };
    expect(memberAttempts.n).toBe(3);
    // 重复导入幂等不重复计数
    const again = applyProgressImport(db, member.id, exported);
    expect(again.ok && again.applied.attempts).toBe(0);
    // 防清空：空文件与异常结构拒绝，现有进度不受影响
    expect(applyProgressImport(db, member.id, null).ok).toBe(false);
    expect(applyProgressImport(db, member.id, { app: 'archlab', version: 1 }).ok).toBe(false);
    expect(applyProgressImport(db, member.id, { app: 'other', version: 1, attempts: [{}] }).ok).toBe(false);
    const after = db
      .prepare('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ?')
      .get(member.id) as { n: number };
    expect(after.n).toBe(3);
  });
});

describe('管理路由权限隔离', () => {
  it('成员访问导入/审核/题库接口 403，管理员可导入并审核', async () => {
    const db = openDatabase(':memory:');
    const config: AppConfig = {
      mode: 'local',
      host: '127.0.0.1',
      port: 0,
      dbPath: ':memory:',
      cookieSecure: false,
      bootstrapAdmin: { username: 'lutao', password: 'password-1' },
    };
    const app = createApp({ db, config });
    const login = async (username: string, password: string) => {
      const res = await app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      return res.headers.get('set-cookie') ?? '';
    };
    const adminCookie = await login('lutao', 'password-1');
    const inviteRes = await app.request('/api/admin/invites', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({}),
    });
    const { code } = (await inviteRes.json()) as { code: string };
    await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'colleague', password: 'password-2', inviteCode: code }),
    });
    const memberCookie = await login('colleague', 'password-2');

    for (const path of ['/api/admin/bank/questions', '/api/admin/review/queue', '/api/admin/bank/stats']) {
      const res = await app.request(path, { headers: { cookie: memberCookie } });
      expect(res.status).toBe(403);
    }
    const memberImport = await app.request('/api/admin/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: memberCookie },
      body: JSON.stringify({ channel: 'batch', content: '1、题\nA、甲\nB、乙\n答案：A' }),
    });
    expect(memberImport.status).toBe(403);

    const importRes = await app.request('/api/admin/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        channel: 'markdown',
        filename: '2024上半年真题.md',
        provenance: 'past_exam',
        content: '## 1. 接口导入题\nA. 甲\nB. 乙\n答案：A',
      }),
    });
    expect(importRes.status).toBe(201);
    const { report } = (await importRes.json()) as { report: { accepted: number; questionIds: number[] } };
    expect(report.accepted).toBe(1);
    const reviewRes = await app.request(`/api/admin/review/${report.questionIds[0]}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(reviewRes.status).toBe(200);

    // 进度导出按用户：成员导出为空进度但结构合法
    const exportRes = await app.request('/api/progress/export', {
      headers: { cookie: memberCookie },
    });
    expect(exportRes.status).toBe(200);
    const emptyApply = await app.request('/api/progress/import/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: memberCookie },
      body: JSON.stringify({ app: 'archlab', version: 1 }),
    });
    expect(emptyApply.status).toBe(400);
  });
});
