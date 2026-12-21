// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { ESSAY_TOPICS } from '../src/domain/exam.js';
import { knowledgePoints, lessonDetail } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

/**
 * 热点方向内容完整性：大模型幻觉治理、数据湖、RAG、IT 智能运维。
 * 全部为自编方向材料（公开复盘仅作方向信号），不得冒充真题原文/官方答案。
 */
const HOTSPOTS = [
  { slug: 'kp-321', name: '大模型幻觉治理' },
  { slug: 'kp-322', name: 'RAG 检索增强生成' },
  { slug: 'kp-323', name: '数据湖与湖仓一体' },
  { slug: 'kp-324', name: 'IT 智能运维（AIOps）' },
] as const;

describe('热点方向内容包', () => {
  it('四方向各有知识点、精讲卡、易混对比与论文提纲，且标注自编待审核', () => {
    const { knowledge } = loadContentPacks();
    for (const h of HOTSPOTS) {
      const point = knowledge.points.find((p) => p.slug === h.slug);
      expect(point, h.slug).toBeTruthy();
      expect(point!.name).toContain(h.name.replace('（AIOps）', ''));
      const lesson = knowledge.lessons.find((l) => l.kpSlug === h.slug);
      expect(lesson, h.slug).toBeTruthy();
      expect(lesson!.definition).toContain('自编方向材料');
      expect(lesson!.why.length).toBeGreaterThan(300);
      expect(lesson!.examFocus.length).toBeGreaterThan(20);
      // 易混对比至少 4 组，沿用「概念|区别；」格式供前端渲染
      const contrasts = lesson!.pitfalls.split('；').filter(Boolean);
      expect(contrasts.length).toBeGreaterThanOrEqual(4);
      for (const c of contrasts) expect(c).toContain('|');
      expect(lesson!.mnemonic.length).toBeGreaterThan(5);
      expect(lesson!.sourceNote).toContain('自编方向材料');
      expect(lesson!.sourceNote).toContain('待审核');
      const outline = lesson!.essayOutline ?? '';
      for (const kw of ['摘要', '背景', '问题', '方案', '权衡', '成效', '反思', '请替换为本人项目']) {
        expect(outline, `${h.slug} 提纲缺 ${kw}`).toContain(kw);
      }
      expect(outline).toContain('自编');
    }
  });

  it('每方向至少 3 道原创变式题，答案与逐项解析完整，待审核标注正确', () => {
    const { questions } = loadContentPacks();
    for (const h of HOTSPOTS) {
      const qs = questions.questions.filter((q) => q.kpSlug === h.slug);
      expect(qs.length, h.slug).toBeGreaterThanOrEqual(3);
      for (const q of qs) {
        expect(q.qtype).toBe('single');
        expect(q.options).toHaveLength(4);
        expect(q.answer).toHaveLength(1);
        expect(['A', 'B', 'C', 'D']).toContain(q.answer[0]);
        // 解析须逐项覆盖 A/B/C/D 的判断理由
        for (const letter of ['A', 'B', 'C', 'D']) {
          expect(q.explanation, `${q.contentKey} 解析缺 ${letter}`).toContain(letter);
        }
        expect(q.provenance).toBe('variant');
        // 批3候选2道已放行 approved（docs/batch3-release2.md），其余热点变式保持 pending 待修订
        expect(q.reviewStatus).toBe(
          ['variant-hotspot-hallucination-3', 'variant-hotspot-datalake-1'].includes(q.contentKey)
            ? 'approved'
            : 'pending',
        );
        expect(q.sourceNote).toContain('自编');
        expect(q.sourceNote).toContain('待审核');
        expect(q.examYear).toBeNull();
        expect(q.examSession).toBeNull();
      }
    }
  });

  it('ID 全局唯一，且无冒充真题原文/官方答案的标注', () => {
    const { knowledge, questions } = loadContentPacks();
    const slugs = knowledge.points.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const keys = questions.questions.map((q) => q.contentKey);
    expect(new Set(keys).size).toBe(keys.length);
    const lessonSlugs = knowledge.lessons.map((l) => l.kpSlug);
    expect(new Set(lessonSlugs).size).toBe(lessonSlugs.length);
    // 热点素材只能以否定形式提及真题/官方（如「非真题原文」），不得声称是真题或官方答案
    const hotspotText = JSON.stringify({
      lessons: knowledge.lessons.filter((l) => HOTSPOTS.some((h) => h.slug === l.kpSlug)),
      questions: questions.questions.filter((q) => HOTSPOTS.some((h) => h.slug === q.kpSlug)),
    });
    const stripped = hotspotText
      .replaceAll('非真题原文/官方答案', '')
      .replaceAll('非真题原文', '')
      .replaceAll('非真题范文', '');
    expect(stripped).not.toContain('真题原文');
    expect(stripped).not.toContain('官方答案');
    expect(hotspotText).not.toContain('必考');
  });

  it('种子导入后四方向可在知识精讲中学习，变式题进入待审核池', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db); // 幂等：重复导入不重复、不覆盖审核状态
    const user = createUser(db, { username: 'hotspot', password: 'password-1', role: 'member' });
    const points = knowledgePoints(db, user.id);
    for (const h of HOTSPOTS) {
      const p = points.find((x) => x.slug === h.slug);
      expect(p, h.slug).toBeTruthy();
      expect(p!.hasLesson).toBe(true);
      const detail = lessonDetail(db, user.id, h.slug) as {
        sourceNote: string;
        essayOutline: string;
        definition: string;
      };
      expect(detail.definition).toContain('自编方向材料');
      expect(detail.sourceNote).toContain('待审核');
      expect(detail.essayOutline).toContain('请替换为本人项目');
      const pending = db
        .prepare(
          `SELECT COUNT(*) AS n FROM questions q
           JOIN knowledge_points kp ON kp.id = q.kp_id
           WHERE kp.slug = ? AND q.review_status = 'pending'`,
        )
        .get(h.slug) as { n: number };
      // kp-321/kp-323 各放行 1 道后 pending 剩 2，kp-322/kp-324 仍 3
      expect(pending.n).toBe(h.slug === 'kp-322' || h.slug === 'kp-324' ? 3 : 2);
    }
  });

  it('论文题目池包含四方向自编题目角度', () => {
    const topics = ESSAY_TOPICS.join('；');
    for (const kw of ['幻觉治理', 'RAG', '数据湖', 'AIOps']) {
      expect(topics).toContain(kw);
    }
  });
});
