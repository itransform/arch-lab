// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../src/db/database.js';
import { listPapers, paperDetail } from '../src/domain/exam.js';
import { createUser } from '../src/domain/users.js';

// #83：虚拟卷 any 是「未标场次」桶（listPapers 按 exam_session 分组、
// NULL 组 id 为 any、examSession 为 null），不是全年卷。
// 每张卷列表 questionCount 必须与详情题目 ID 集合一致。

let seq = 0;
function addQuestion(
  db: Db,
  input: {
    examYear: number;
    examSession: 'spring' | 'autumn' | null;
    subject?: string;
    reviewStatus?: string;
    retired?: number;
  },
): number {
  seq += 1;
  const info = db
    .prepare(
      `INSERT INTO questions
         (stem, content_key, options_json, answer_json, explanation, provenance,
          review_status, retired, exam_year, exam_session, subject)
       VALUES (?, ?, '["甲","乙"]', '["A"]', '解析', 'past_exam', ?, ?, ?, ?, ?)`,
    )
    .run(
      `真题夹具${seq}`,
      `issue83-${seq}`,
      input.reviewStatus ?? 'approved',
      input.retired ?? 0,
      input.examYear,
      input.examSession,
      input.subject ?? 'comprehensive',
    );
  const id = Number(info.lastInsertRowid);
  // 前置断言：夹具确实处于声称的状态，避免空转通过。
  const row = db
    .prepare(
      'SELECT provenance, review_status, retired, exam_year, exam_session, subject FROM questions WHERE id = ?',
    )
    .get(id) as Record<string, unknown>;
  expect(row).toMatchObject({
    provenance: 'past_exam',
    review_status: input.reviewStatus ?? 'approved',
    retired: input.retired ?? 0,
    exam_year: input.examYear,
    exam_session: input.examSession,
    subject: input.subject ?? 'comprehensive',
  });
  return id;
}

function setup() {
  const db = openDatabase(':memory:');
  const user = createUser(db, { username: 'learner', password: 'password-1', role: 'admin' });
  return { db, userId: user.id };
}

/** 断言列表题数与详情 ID 集合同时等于期望集合。 */
function expectPaper(db: Db, userId: number, paperId: string, expectedIds: number[]) {
  const summary = listPapers(db).find((p) => p.id === paperId);
  expect(summary, `列表应含 ${paperId}`).toBeDefined();
  expect(summary!.questionCount).toBe(expectedIds.length);
  const detail = paperDetail(db, userId, paperId);
  expect(detail, `详情应存在 ${paperId}`).not.toBeNull();
  expect(detail!.questions.map((q) => Number(q.id)).sort((a, b) => a - b)).toEqual(
    [...expectedIds].sort((a, b) => a - b),
  );
}

describe('虚拟真题卷未标场次（any）口径 #83', () => {
  it('同年空场次与春秋混合：any 仅含未标场次题，列表数与详情一致', () => {
    const { db, userId } = setup();
    const unlabelled1 = addQuestion(db, { examYear: 2024, examSession: null });
    const unlabelled2 = addQuestion(db, { examYear: 2024, examSession: null });
    const spring = addQuestion(db, { examYear: 2024, examSession: 'spring' });
    const autumn = addQuestion(db, { examYear: 2024, examSession: 'autumn' });

    expectPaper(db, userId, 'virtual-2024-any-comprehensive', [unlabelled1, unlabelled2]);
    expectPaper(db, userId, 'virtual-2024-spring-comprehensive', [spring]);
    expectPaper(db, userId, 'virtual-2024-autumn-comprehensive', [autumn]);
    const anySummary = listPapers(db).find((p) => p.id === 'virtual-2024-any-comprehensive');
    expect(anySummary).toMatchObject({ examSession: null, virtual: true });
  });

  it('单一空场次：any 含全部未标场次题，春秋详情为空', () => {
    const { db, userId } = setup();
    const a = addQuestion(db, { examYear: 2022, examSession: null });
    const b = addQuestion(db, { examYear: 2022, examSession: null });

    expectPaper(db, userId, 'virtual-2022-any-comprehensive', [a, b]);
    expect(paperDetail(db, userId, 'virtual-2022-spring-comprehensive')).toBeNull();
    expect(paperDetail(db, userId, 'virtual-2022-autumn-comprehensive')).toBeNull();
    expect(listPapers(db).filter((p) => p.virtual)).toHaveLength(1);
  });

  it('不同年份及科目互不串卷', () => {
    const { db, userId } = setup();
    const y2024Comp = addQuestion(db, { examYear: 2024, examSession: null });
    const y2023Comp = addQuestion(db, { examYear: 2023, examSession: null });
    const y2024Case = addQuestion(db, { examYear: 2024, examSession: null, subject: 'case' });
    const y2024CaseAutumn = addQuestion(db, {
      examYear: 2024, examSession: 'autumn', subject: 'case',
    });

    expectPaper(db, userId, 'virtual-2024-any-comprehensive', [y2024Comp]);
    expectPaper(db, userId, 'virtual-2023-any-comprehensive', [y2023Comp]);
    expectPaper(db, userId, 'virtual-2024-any-case', [y2024Case]);
    expectPaper(db, userId, 'virtual-2024-autumn-case', [y2024CaseAutumn]);

    // 仅有已标场次题时不存在 any 卷，手拼 any id 也不得返回已标场次题。
    addQuestion(db, { examYear: 2021, examSession: 'autumn' });
    expect(listPapers(db).find((p) => p.id === 'virtual-2021-any-comprehensive'))
      .toBeUndefined();
    expect(paperDetail(db, userId, 'virtual-2021-any-comprehensive')).toBeNull();
  });

  it('显式卷题目不进虚拟卷，显式卷详情仍含该题', () => {
    const { db, userId } = setup();
    const inExplicit = addQuestion(db, { examYear: 2024, examSession: null });
    const inVirtual = addQuestion(db, { examYear: 2024, examSession: null });
    const paperId = Number(
      db
        .prepare(
          "INSERT INTO papers (title, subject, exam_year, exam_session) VALUES ('显式卷', 'comprehensive', 2024, NULL)",
        )
        .run().lastInsertRowid,
    );
    db.prepare('INSERT INTO paper_questions (paper_id, question_id, position) VALUES (?, ?, 1)')
      .run(paperId, inExplicit);

    expectPaper(db, userId, 'virtual-2024-any-comprehensive', [inVirtual]);
    expectPaper(db, userId, String(paperId), [inExplicit]);
  });

  it('停用与待审题不进 any 列表与详情', () => {
    const { db, userId } = setup();
    const live = addQuestion(db, { examYear: 2024, examSession: null });
    addQuestion(db, { examYear: 2024, examSession: null, retired: 1 });
    addQuestion(db, { examYear: 2024, examSession: null, reviewStatus: 'pending' });
    addQuestion(db, { examYear: 2024, examSession: 'autumn', retired: 1 });
    addQuestion(db, { examYear: 2024, examSession: 'autumn', reviewStatus: 'pending' });

    expectPaper(db, userId, 'virtual-2024-any-comprehensive', [live]);
    expect(listPapers(db).find((p) => p.id === 'virtual-2024-autumn-comprehensive'))
      .toBeUndefined();
    expect(paperDetail(db, userId, 'virtual-2024-autumn-comprehensive')).toBeNull();
  });
});
