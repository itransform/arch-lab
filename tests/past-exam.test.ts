// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { listBankQuestions } from '../src/domain/bank.js';
import { quizSession } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

describe('开源真题内容包 past-exam.json', () => {
  it('署名完整，数量与审计结论一致', () => {
    const { pastExam } = loadContentPacks();
    expect(pastExam.attribution.sourceRepository).toBe(
      'Zhang-986/ruankao-architect-practice',
    );
    expect(pastExam.attribution.upstreamRepository).toBe(
      'wujiaming88/awesome-ruankao',
    );
    expect(pastExam.attribution.license).toBe('CC BY-SA 4.0');
    expect(pastExam.attribution.licenseUrl).toContain('creativecommons.org');
    expect(pastExam.attribution.copyrightNote).toContain('不属于 lutao 原创');
    // 源池 553 道：完整性剔除 1 + 残缺/错位/重构剔除 19 + 跨年去重 7 = 526。
    expect(pastExam.attribution.counts).toMatchObject({
      sourcePool: 553,
      imported: 526,
      approved: 492,
      disputed: 34,
      excluded: 19,
      deduped: 7,
      invalid: 1,
    });
    expect(pastExam.questions).toHaveLength(526);
  });

  it('每题字段完整：contentKey 唯一、4 选项、单字母答案、年份学期与署名', () => {
    const { pastExam } = loadContentPacks();
    const keys = new Set<string>();
    for (const q of pastExam.questions) {
      expect(q.contentKey).toMatch(/^past-\d{4}-(spring|autumn)-\d+$/);
      expect(keys.has(q.contentKey)).toBe(false);
      keys.add(q.contentKey);
      expect(q.provenance).toBe('past_exam');
      expect(q.subject).toBe('comprehensive');
      expect(q.stem.trim()).not.toBe('');
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.options.every((o) => o.trim() !== '')).toBe(true);
      expect(q.answer).toHaveLength(1);
      expect(['A', 'B', 'C', 'D']).toContain(q.answer[0]);
      expect(q.explanation.trim()).not.toBe('');
      expect(q.examYear).toBeGreaterThanOrEqual(2020);
      expect(q.examYear).toBeLessThanOrEqual(2025);
      expect(['spring', 'autumn']).toContain(q.examSession);
      expect(q.sourceNote).toContain('CC BY-SA 4.0');
      expect(q.sourceNote).toContain('未经官方答案核验');
      expect(['approved', 'disputed']).toContain(q.reviewStatus);
    }
  });

  it('去重：跨年份同题干只保留较新年份，同年多空配对题保留', () => {
    const { pastExam } = loadContentPacks();
    const keys = new Set(pastExam.questions.map((q) => q.contentKey));
    // 结构化设计工具题 2021 下与 2025 下重复，只保留 2025 下第 22 题。
    expect(keys.has('past-2021-autumn-30')).toBe(false);
    expect(keys.has('past-2025-autumn-22')).toBe(true);
    // 2024 上第 16/17 题同题干不同空位，是两道小题，全部保留。
    expect(keys.has('past-2024-spring-16')).toBe(true);
    expect(keys.has('past-2024-spring-17')).toBe(true);
    // 残缺/错位/重构题未导入。
    for (const key of [
      'past-2022-autumn-8',
      'past-2022-autumn-13',
      'past-2024-autumn-65',
      'past-2025-spring-18',
    ]) {
      expect(keys.has(key)).toBe(false);
    }
  });

  it('seed 幂等且不回滚审核状态，disputed 不进组卷，徽标含真题年份', () => {
    const db = openDatabase(':memory:');
    const first = seedContent(db);
    expect(first.pastExamQuestions).toBe(526);
    const second = seedContent(db);
    expect(second).toEqual(first);

    const counts = db
      .prepare(
        `SELECT review_status AS status, COUNT(*) AS n FROM questions
         WHERE provenance = 'past_exam' GROUP BY review_status`,
      )
      .all() as { status: string; n: number }[];
    expect(Object.fromEntries(counts.map((r) => [r.status, r.n]))).toEqual({
      approved: 492,
      disputed: 34,
    });

    // 用户把一道 approved 真题标为存疑后，重复 seed 不得回滚其状态。
    const before = db.prepare(
      `SELECT review_status FROM questions WHERE content_key = 'past-2020-autumn-2'`,
    ).get() as { review_status: string };
    expect(before.review_status).toBe('approved');
    db.prepare(
      `UPDATE questions SET review_status = 'disputed'
       WHERE content_key = 'past-2020-autumn-2'`,
    ).run();
    seedContent(db);
    const row = db
      .prepare(
        `SELECT review_status FROM questions WHERE content_key = 'past-2020-autumn-2'`,
      )
      .get() as { review_status: string };
    expect(row.review_status).toBe('disputed');

    const user = createUser(db, {
      username: 'lutao',
      password: 'password-1',
      role: 'admin',
    });
    const session = quizSession(db, user.id, { mode: 'mixed', count: 50 });
    expect(session.length).toBeGreaterThan(0);
    for (const q of session) expect(q.badge.unverified).toBe(false);

    const bank = listBankQuestions(db, { provenance: 'past_exam', limit: 200 });
    expect(bank.total).toBe(526);
    const sample = bank.questions.find((q) => q.examYear === 2025);
    expect(sample?.badgeText).toMatch(/^真题·2025[上下]/);
    expect(sample?.provenance).toBe('past_exam');
  });
});

describe('V14 迁移保护 rejected', () => {
  it('只改 approved，不重标 rejected/pending', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/db/migrations.ts', 'utf8');
    expect(src).toContain("review_status = 'approved' AND content_key IN ('past-2021-autumn-7'");
  });
});

describe('V14 迁移实际执行', () => {
  it('旧库:approved->disputed,rejected/pending/人工修订不变,历史保留', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const set = (k:string,st:string,me=0)=>db.prepare(`UPDATE questions SET review_status=?,manually_edited=? WHERE content_key=?`).run(st,me,k);
    set('past-2021-autumn-7','approved'); set('past-2021-autumn-70','rejected');
    set('past-2020-autumn-1','pending'); set('past-2021-autumn-1','approved',1);
    db.prepare(`DELETE FROM schema_migrations WHERE version=14`).run();
    expect(runMigrations(db)).toEqual([14]);
    const get=(k:string)=>(db.prepare(`SELECT review_status FROM questions WHERE content_key=?`).get(k) as any).review_status;
    expect(get('past-2021-autumn-7')).toBe('disputed');
    expect(get('past-2021-autumn-70')).toBe('rejected');
    expect(get('past-2020-autumn-1')).toBe('pending');
    expect(get('past-2021-autumn-1')).toBe('approved');
    expect(runMigrations(db)).toEqual([]);
  });
});
