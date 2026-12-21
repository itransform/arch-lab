// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { knowledgePoints, lessonDetail } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

/** 内容批次第一批：样板卡扩充、大纲补点、真题解析补写。 */
describe('内容批次第一批', () => {
  it('大纲补点 6 点各有精讲卡与至少 6 道变式题（502/503/504 已全部放行，505 放行4/修订2）', () => {
    const packs = loadContentPacks();
    for (const slug of ['kp-501', 'kp-502', 'kp-503', 'kp-504', 'kp-505', 'kp-506']) {
      expect(packs.knowledge.points.some((p) => p.slug === slug), slug).toBe(true);
      expect(packs.knowledge.lessons.some((l) => l.kpSlug === slug), slug).toBe(true);
      const variants = packs.questions.questions.filter((q) => q.kpSlug === slug);
      expect(variants.length, slug).toBeGreaterThanOrEqual(6);
      if (slug === 'kp-502' || slug === 'kp-504' || slug === 'kp-503') {
        // 批1/批2放行完成：502/503/504 各 6 道全部 approved
        expect(variants.filter((q) => q.reviewStatus === 'approved'), slug).toHaveLength(6);
        expect(variants.filter((q) => q.reviewStatus === 'pending'), slug).toHaveLength(0);
      } else if (slug === 'kp-505') {
        // 批2放行 4 道，505-2/505-6 需修订保持 pending
        expect(variants.filter((q) => q.reviewStatus === 'approved'), slug).toHaveLength(4);
        expect(variants.filter((q) => q.reviewStatus === 'pending'), slug).toHaveLength(2);
      } else if (slug === 'kp-501') {
        // 批4放行 3 道（501-3/501-5/501-6），501-1/501-2/501-4 需修订保持 pending
        expect(variants.filter((q) => q.reviewStatus === 'approved'), slug).toHaveLength(3);
        expect(variants.filter((q) => q.reviewStatus === 'pending'), slug).toHaveLength(3);
      } else {
        // kp-506：批4放行 2 道（506-1/506-2），506-3/506-4/506-5/506-6 需修订保持 pending
        expect(variants.filter((q) => q.reviewStatus === 'approved'), slug).toHaveLength(2);
        expect(variants.filter((q) => q.reviewStatus === 'pending'), slug).toHaveLength(4);
      }
    }
    expect(packs.knowledge.points).toHaveLength(61);
    expect(packs.knowledge.domains).toHaveLength(12);
  });

  it('样板卡含公式推导与例题演算', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'learner', password: 'password-123', role: 'member' });
    const lesson = lessonDetail(db, user.id, 'kp-101')!;
    expect(lesson.why).toContain('公式推导');
    expect(lesson.why).toContain('例题演算');
    expect(lesson.examFocus).toContain('变式提示');
    const points = knowledgePoints(db, user.id);
    expect(points).toHaveLength(61);
    expect(points.some((p) => p.domainName === '应用数学')).toBe(true);
    expect(points.some((p) => p.domainName === '信息系统基础')).toBe(true);
  });

  it('真题解析占位已清零且结构化', () => {
    const packs = loadContentPacks();
    const todo = packs.pastExam.questions.filter((q) => q.explanation.includes('解析待补充'));
    expect(todo).toHaveLength(0);
    const supplemented = packs.pastExam.questions.filter((q) => q.explanation.includes('逐项错因'));
    expect(supplemented.length).toBeGreaterThanOrEqual(61);
  });
});

describe('内容批次存量升级回归', () => {
  it('旧库升级后 4 道存疑转 disputed、61 道标注落题、不回滚其他审核变更', async () => {
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const path = join(mkdtempSync(join(tmpdir(), 'archlab-upgrade-')), 'old.db');
    const disputedKeys = [24, 26, 38, 62].map((n) => `past-2024-spring-${n}`);
    let db = openDatabase(path);
    seedContent(db);
    // 模拟上一版存量库：4 题仍 approved、无标注；另有一道用户手动标 disputed。
    db.prepare(
      `UPDATE questions SET review_status = 'approved',
         source_note = replace(replace(source_note, '；答案存疑（解析补写时发现口径冲突），待审核确认', ''), '；解析为自编补写（AI 辅助待审核）', '')
       WHERE content_key IN (${disputedKeys.map(() => '?').join(',')})`,
    ).run(...disputedKeys);
    db.prepare(
      "UPDATE questions SET source_note = replace(source_note, '；解析为自编补写（AI 辅助待审核）', '') WHERE source_note LIKE '%AI 辅助待审核%'",
    ).run();
    const userMarked = db.prepare(
      "SELECT content_key FROM questions WHERE review_status = 'approved' AND provenance = 'variant' LIMIT 1",
    ).get() as { content_key: string };
    db.prepare("UPDATE questions SET review_status = 'disputed' WHERE content_key = ?")
      .run(userMarked.content_key);
    db.prepare('DELETE FROM schema_migrations WHERE version = 11').run();
    db.close();
    // 升级：重开数据库跑迁移 v11，再 seed 新内容包。
    db = openDatabase(path);
    seedContent(db);
    for (const key of disputedKeys) {
      const row = db.prepare(
        'SELECT review_status, source_note FROM questions WHERE content_key = ?',
      ).get(key) as { review_status: string; source_note: string };
      expect(row.review_status, key).toBe('disputed');
      expect(row.source_note, key).toContain('答案存疑');
      expect(row.source_note, key).toContain('AI 辅助待审核');
    }
    const noted = db.prepare(
      "SELECT COUNT(*) AS n FROM questions WHERE source_note LIKE '%AI 辅助待审核%'",
    ).get() as { n: number };
    expect(noted.n).toBeGreaterThanOrEqual(61);
    const preserved = db.prepare(
      'SELECT review_status FROM questions WHERE content_key = ?',
    ).get(userMarked.content_key) as { review_status: string };
    expect(preserved.review_status).toBe('disputed');
    db.close();
  });
});
