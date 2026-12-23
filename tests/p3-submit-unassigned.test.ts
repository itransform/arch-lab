// 作者：lutao
// P3 修复（#79 登记）：D-1 答满交卷文案、D-2 刷题页未归类行兜底。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { quizOverview } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';
import { submitConfirmMessage } from '../web/src/submitConfirm.js';

describe('D-1 交卷确认文案 submitConfirmMessage', () => {
  it('全部答完：不含未答提示与「无」', () => {
    const msg = submitConfirmMessage([]);
    expect(msg).toContain('已全部答完');
    expect(msg).not.toContain('未答');
    expect(msg).not.toContain('无');
    expect(msg).not.toContain('0 题');
  });
  it('一题未答：报数并列题号', () => {
    expect(submitConfirmMessage([3])).toContain('还有 1 题未答（第 3 题），未答按空答计。');
  });
  it('多题未答：题号以顿号连接', () => {
    expect(submitConfirmMessage([2, 5])).toContain('还有 2 题未答（第 2、5 题），未答按空答计。');
  });
  it('ExamViews 已接入纯函数且无旧「|| 无」拼接', () => {
    const exam = readFileSync('web/src/ExamViews.tsx', 'utf8');
    expect(exam).toContain('submitConfirmMessage(unansweredPositions)');
    expect(exam).not.toContain("|| '无'");
  });
});

describe('D-2 quizOverview 未归类行', () => {
  it('全新库：未归类行存在且领域分母合计恒等可练总数', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const u = createUser(db, { username: 'p3a', password: 'password-1', role: 'member' });
    const approved = (db.prepare(
      "SELECT COUNT(*) AS n FROM questions WHERE review_status = 'approved' AND retired = 0",
    ).get() as { n: number }).n;
    const unassignedN = (db.prepare(
      "SELECT COUNT(*) AS n FROM questions WHERE kp_id IS NULL AND review_status = 'approved' AND retired = 0",
    ).get() as { n: number }).n;
    expect(unassignedN).toBeGreaterThan(0);
    const ov = quizOverview(db, u.id);
    const row = ov.domains.find((d) => d.slug === 'unassigned');
    expect(row?.name).toBe('未归类');
    expect(row?.total).toBe(unassignedN);
    expect(ov.domains.reduce((s, d) => s + d.total, 0)).toBe(approved);
  });
  it('未归类可练为 0 时不显示该行，合计仍恒等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const u = createUser(db, { username: 'p3b', password: 'password-1', role: 'member' });
    // 合成场景：未归类题全部停用（不改内容包，只验 n=0 分支）。
    db.prepare("UPDATE questions SET retired = 1 WHERE kp_id IS NULL AND review_status = 'approved'").run();
    const approved = (db.prepare(
      "SELECT COUNT(*) AS n FROM questions WHERE review_status = 'approved' AND retired = 0",
    ).get() as { n: number }).n;
    const ov = quizOverview(db, u.id);
    expect(ov.domains.some((d) => d.slug === 'unassigned')).toBe(false);
    expect(ov.domains.reduce((s, d) => s + d.total, 0)).toBe(approved);
  });
  it('未归类题作答计入该行 done/attempts/accuracy', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const u = createUser(db, { username: 'p3c', password: 'password-1', role: 'member' });
    const q = db.prepare(
      "SELECT id FROM questions WHERE kp_id IS NULL AND review_status = 'approved' AND retired = 0 LIMIT 1",
    ).get() as { id: number };
    db.prepare("INSERT INTO attempts (user_id, question_id, selected_json, correct, source) VALUES (?,?, '[]', 1, 'quiz')")
      .run(u.id, q.id);
    const row = quizOverview(db, u.id).domains.find((d) => d.slug === 'unassigned');
    expect(row?.done).toBe(1);
    expect(row?.attempts).toBe(1);
    expect(row?.accuracy).toBe(1);
  });
  it('刷题页未归类行为静态行（不可点选组卷）', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8');
    expect(app).toContain("d.slug === 'unassigned'");
    expect(app).toContain('未归类 ${d.total} 题');
    // 静态行不可点选，光标不得继承 .domain-row 的 pointer。
    expect(app).toContain('domain-row domain-row-static');
    const css = readFileSync('web/src/styles.css', 'utf8');
    expect(css).toContain('.domain-row-static { cursor: default; }');
  });
});
