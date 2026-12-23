// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase, type Db } from '../src/db/database.js';
import { bankStats, listBankQuestions } from '../src/domain/bank.js';
import { dashboard } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';

// #139：首页/题库可练与状态统计口径。
// exclusive 互斥：停用优先，其余按 review_status 分可练/待审/存疑/已驳回，
// 五类之和恒等于总数（含停用）；byStatus/byProvenance/byDomain 保留全状态兼容口径；
// openFlags 单列不入分母。数字全部动态计算，不写死内容包题量。

function addQuestion(db: Db, stem: string, status: string, retired: number): number {
  const info = db
    .prepare(
      `INSERT INTO questions
         (stem, content_key, review_status, retired, provenance, options_json, answer_json, explanation)
       VALUES (?, ?, ?, ?, 'variant', '["甲","乙"]', '["A"]', '解析')`,
    )
    .run(stem, `key-139-${stem}`, status, retired);
  return Number(info.lastInsertRowid);
}

function sumExclusive(e: ReturnType<typeof bankStats>['exclusive']): number {
  return e.playable + e.pending + e.disputed + e.rejected + e.retired;
}

describe('#139 题库互斥统计', () => {
  it('全新种子库：五类互斥求和=总数，可练与首页 dashboard 同口径，旧字段保留', () => {
    const db = openDatabase(':memory:');
    try {
      seedContent(db);
      const user = createUser(db, { username: 'learner139', password: 'password-1', role: 'admin' });
      const stats = bankStats(db);
      const totalRows = (db.prepare('SELECT COUNT(*) AS n FROM questions').get() as { n: number }).n;
      expect(stats.exclusive.total).toBe(totalRows);
      expect(sumExclusive(stats.exclusive)).toBe(stats.exclusive.total);
      // 首页「可练题目」与题库「可练」同一集合：approved 且未停用
      expect(stats.exclusive.playable).toBe(dashboard(db, user.id).approvedQuestions);
      const playableSql = (
        db
          .prepare("SELECT COUNT(*) AS n FROM questions WHERE review_status = 'approved' AND retired = 0")
          .get() as { n: number }
      ).n;
      expect(stats.exclusive.playable).toBe(playableSql);
      // 旧 API 兼容：byStatus/byProvenance/byDomain 全状态（含停用）求和仍为总记录
      expect(stats.byStatus.reduce((a, s) => a + s.n, 0)).toBe(totalRows);
      expect(stats.byProvenance.reduce((a, s) => a + s.n, 0)).toBe(totalRows);
      expect(stats.byDomain.reduce((a, s) => a + s.n, 0)).toBe(totalRows);
      expect(stats.openFlags).toBe(0);
    } finally {
      db.close();
    }
  });

  it('合成升级库：retired×approved/disputed/pending、active rejected 与 flags 互斥差量', () => {
    const db = openDatabase(':memory:');
    try {
      seedContent(db);
      const user = createUser(db, { username: 'learner139b', password: 'password-1', role: 'member' });
      const before = bankStats(db);
      // 前置状态断言：夹具 key 尚不存在
      expect(
        (db.prepare("SELECT COUNT(*) AS n FROM questions WHERE content_key LIKE 'key-139-%'").get() as { n: number }).n,
      ).toBe(0);

      const retiredApproved = addQuestion(db, 'retired-approved', 'approved', 1);
      const retiredDisputed = addQuestion(db, 'retired-disputed', 'disputed', 1);
      const retiredPending = addQuestion(db, 'retired-pending', 'pending', 1);
      addQuestion(db, 'active-rejected', 'rejected', 0);
      addQuestion(db, 'active-playable', 'approved', 0);
      // 未处理存疑标记 2 条（挂在停用题上也不改变题目分类）
      db.prepare("INSERT INTO flags (user_id, question_id, reason, status) VALUES (?, ?, '存疑', 'open')")
        .run(user.id, retiredApproved);
      db.prepare("INSERT INTO flags (user_id, question_id, reason, status) VALUES (?, ?, '存疑', 'open')")
        .run(user.id, retiredDisputed);
      db.prepare("INSERT INTO flags (user_id, question_id, reason, status) VALUES (?, ?, '已处理', 'resolved')")
        .run(user.id, retiredPending);

      const after = bankStats(db);
      // 互斥差量：停用 +3（不论原状态），已驳回 +1，可练 +1，待审/存疑 +0
      expect(after.exclusive.retired).toBe(before.exclusive.retired + 3);
      expect(after.exclusive.rejected).toBe(before.exclusive.rejected + 1);
      expect(after.exclusive.playable).toBe(before.exclusive.playable + 1);
      expect(after.exclusive.pending).toBe(before.exclusive.pending);
      expect(after.exclusive.disputed).toBe(before.exclusive.disputed);
      expect(after.exclusive.total).toBe(before.exclusive.total + 5);
      expect(sumExclusive(after.exclusive)).toBe(after.exclusive.total);
      // flag 单列：只计 open，不参与题目分母
      expect(after.openFlags).toBe(before.openFlags + 2);
      // 旧字段不变口径：byStatus 仍按 review_status 全状态计（含停用）
      const byStatus = new Map(after.byStatus.map((s) => [s.key, s.n]));
      const byStatusBefore = new Map(before.byStatus.map((s) => [s.key, s.n]));
      expect(byStatus.get('approved')).toBe((byStatusBefore.get('approved') ?? 0) + 2);
      expect(byStatus.get('disputed')).toBe((byStatusBefore.get('disputed') ?? 0) + 1);
      expect(byStatus.get('pending')).toBe((byStatusBefore.get('pending') ?? 0) + 1);
      expect(byStatus.get('rejected')).toBe((byStatusBefore.get('rejected') ?? 0) + 1);
      expect(after.byProvenance.reduce((a, s) => a + s.n, 0)).toBe(after.exclusive.total);
      expect(after.byDomain.reduce((a, s) => a + s.n, 0)).toBe(after.exclusive.total);
      // 首页可练与题库可练一致（停用 approved 不计）
      expect(dashboard(db, user.id).approvedQuestions).toBe(after.exclusive.playable);
      // 列表行带 retired 标记，供前端优先展示「停用」
      const listed = listBankQuestions(db, { q: 'retired-approved' });
      expect(listed.total).toBe(1);
      expect(listed.questions[0].retired).toBe(true);
      expect(listed.questions[0].reviewStatus).toBe('approved');
      const playableListed = listBankQuestions(db, { q: 'active-playable' });
      expect(playableListed.questions[0].retired).toBe(false);
    } finally {
      db.close();
    }
  });

  it('空库：互斥统计全零且求和恒等，不产生 NaN', () => {
    const db = openDatabase(':memory:');
    try {
      const stats = bankStats(db);
      expect(stats.exclusive).toEqual({
        playable: 0, pending: 0, disputed: 0, rejected: 0, retired: 0, total: 0,
      });
      expect(stats.openFlags).toBe(0);
      expect(stats.byStatus).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('真实入口：管理员可读 stats（含 exclusive），非管理员 403，首页 summary 可练同口径', async () => {
    const db = openDatabase(':memory:');
    try {
      const admin = createUser(db, { username: 'admin139', password: 'password-1', role: 'admin' });
      createUser(db, { username: 'member139', password: 'password-2', role: 'member' });
      const app = createApp({
        db,
        config: { mode: 'local', host: '127.0.0.1', port: 8080, dbPath: ':memory:', cookieSecure: false },
      });
      const login = async (username: string, password: string) => {
        const res = await app.request('/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        expect(res.status).toBe(200);
        return (res.headers.get('set-cookie') ?? '').match(/archlab_session=[^;]+/)?.[0] ?? '';
      };
      const adminCookie = await login('admin139', 'password-1');
      const memberCookie = await login('member139', 'password-2');

      const statsRes = await app.request('/api/admin/bank/stats', { headers: { cookie: adminCookie } });
      expect(statsRes.status).toBe(200);
      const stats = (await statsRes.json()) as ReturnType<typeof bankStats>;
      expect(sumExclusive(stats.exclusive)).toBe(stats.exclusive.total);
      expect(stats.exclusive.playable).toBe(dashboard(db, admin.id).approvedQuestions);

      const memberStats = await app.request('/api/admin/bank/stats', { headers: { cookie: memberCookie } });
      expect(memberStats.status).toBe(403);

      const summaryRes = await app.request('/api/dashboard/summary', { headers: { cookie: memberCookie } });
      expect(summaryRes.status).toBe(200);
      const summary = (await summaryRes.json()) as { approvedQuestions: number };
      expect(summary.approvedQuestions).toBe(stats.exclusive.playable);
    } finally {
      db.close();
    }
  });
});
