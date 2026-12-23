// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { knowledgePoints, lessonDetail, quizSession } from '../src/domain/learning.js';

// 映射二期 P1（Codex 定版）：新建 kp-412/607/507/413 四细目 + 4 篇精讲，
// 10 道 approved 未归类真题仅 kpSlug null->新 slug；余 5 道另验不挂，
// past-2024-autumn-36 迁入未定版不动（仍 kp-106）。不新增迁移，靠 seed 同步。
const MAPPING: Record<string, string> = {
  'past-2020-autumn-31': 'kp-412',
  'past-2020-autumn-32': 'kp-412',
  'past-2020-autumn-36': 'kp-607',
  'past-2020-autumn-37': 'kp-607',
  'past-2020-autumn-38': 'kp-607',
  'past-2020-autumn-74': 'kp-507',
  'past-2020-autumn-75': 'kp-507',
  'past-2021-autumn-31': 'kp-413',
  'past-2021-autumn-32': 'kp-413',
  'past-2025-spring-5': 'kp-413',
};
const NEW_SLUGS = ['kp-412', 'kp-607', 'kp-507', 'kp-413'];
const REMAINING_APPROVED_UNCLASSIFIED = [
  'past-2021-autumn-75',
  'past-2024-autumn-58',
  'past-2025-autumn-65',
  'past-2025-spring-39',
  'past-2025-spring-68',
];
const ph = (keys: string[]) => keys.map(() => '?').join(',');

describe('映射二期P1 内容包', () => {
  it('四细目+四精讲同构、frequency 占位诚实标注、10题映射与余5题未挂', () => {
    const packs = loadContentPacks();
    expect(packs.knowledge.points).toHaveLength(65);
    expect(packs.knowledge.lessons).toHaveLength(65);
    const domains = new Set(packs.knowledge.domains.map((d) => d.slug));
    const pointKeys = Object.keys(packs.knowledge.points[0]).sort();
    const lessonKeys = Object.keys(packs.knowledge.lessons[0]).sort();
    const whys = new Set<string>();
    for (const slug of NEW_SLUGS) {
      const point = packs.knowledge.points.find((p) => p.slug === slug)!;
      expect(point, slug).toBeDefined();
      expect(Object.keys(point).sort(), slug).toEqual(pointKeys);
      expect(domains.has(point.domainSlug), slug).toBe(true);
      // 占位不得冒充考频：标签明示待核不计权，examFrequency 必须为 0
      // （0=未核定不计权，非从未考过），否则会混入 PC 考频洞察的域汇总
      expect(point.frequencyLabel, slug).toContain('待核定（占位·非考频统计，不计权）');
      expect(point.frequencyLabel, slug).not.toContain('高频');
      expect(point.examFrequency, slug).toBe(0);
      const lesson = packs.knowledge.lessons.find((l) => l.kpSlug === slug)!;
      expect(lesson, slug).toBeDefined();
      expect(Object.keys(lesson).sort(), slug).toEqual(lessonKeys);
      expect(lesson.title.length, `${slug}.title`).toBeGreaterThan(4);
      for (const field of ['definition', 'why', 'examFocus', 'pitfalls', 'mnemonic'] as const) {
        expect(lesson[field].length, `${slug}.${field}`).toBeGreaterThan(10);
      }
      expect(lesson.diagramRef, slug).toBeNull();
      expect(lesson.sourceNote, slug).toContain('非考频统计');
      whys.add(lesson.why);
    }
    expect(whys.size).toBe(4); // 逐卡绑定原理，非模板复制

    // 考频域汇总防回归（Codex 首轮退回）：按 PC「考频洞察」表达式
    // domainFreq += examFrequency||0 逐域求和，12 域须与 P1 前基线逐域一致，
    // 四细目占位不得改变分值与排名；原有真实权重仍正常参与（总分 223）。
    const domainFreq = new Map<string, number>();
    for (const point of packs.knowledge.points) {
      domainFreq.set(point.domainSlug, (domainFreq.get(point.domainSlug) ?? 0) + (point.examFrequency || 0));
    }
    expect(Object.fromEntries(domainFreq)).toEqual({
      architecture: 95,
      databases: 32,
      'computer-systems': 19,
      'software-engineering': 16,
      'operating-systems': 12,
      'emerging-tech': 12,
      networks: 11,
      security: 8,
      'project-management': 8,
      'design-patterns': 4,
      'applied-math': 3,
      'information-systems': 3,
    });
    const ranked = [...domainFreq.entries()].sort((a, b) => b[1] - a[1]).map(([slug]) => slug);
    expect(ranked.indexOf('software-engineering')).toBe(3); // 第 4，未被占位抬到第 3
    expect([...domainFreq.values()].reduce((a, b) => a + b, 0)).toBe(223);

    // kp-413 精讲两段一致（Codex 首轮退回）：why 排序无直接耦合在数据耦合之前，
    // pitfalls 不得无条件称数据耦合最低。
    const kp413 = packs.knowledge.lessons.find((l) => l.kpSlug === 'kp-413')!;
    expect(kp413.why).toContain('无直接耦合、数据耦合');
    expect(kp413.pitfalls).toContain('数据耦合|有直接交互时最低');
    expect(kp413.pitfalls).toContain('无直接耦合更低');
    expect(kp413.pitfalls).not.toContain('数据耦合|最低');

    const past = packs.pastExam.questions;
    expect(past).toHaveLength(526);
    const byKey = new Map(past.map((q) => [q.contentKey, q]));
    for (const [key, slug] of Object.entries(MAPPING)) {
      expect(byKey.get(key)?.kpSlug, key).toBe(slug);
      expect(byKey.get(key)?.reviewStatus, key).toBe('approved');
    }
    const unclassified = past.filter((q) => q.kpSlug === null);
    expect(unclassified).toHaveLength(17);
    expect(
      unclassified.filter((q) => q.reviewStatus === 'approved').map((q) => q.contentKey).sort(),
    ).toEqual([...REMAINING_APPROVED_UNCLASSIFIED].sort());
    expect(unclassified.filter((q) => q.reviewStatus === 'disputed')).toHaveLength(12);
    // 未定版迁入不动
    expect(byKey.get('past-2024-autumn-36')?.kpSlug).toBe('kp-106');
    // 总量口径（#114 停出批后 approved 835、pending 11）
    const all = [...packs.questions.questions, ...past];
    expect(all).toHaveLength(880);
    expect(all.filter((q) => q.reviewStatus === 'approved')).toHaveLength(835);
    expect(all.filter((q) => q.reviewStatus === 'pending')).toHaveLength(11);
    expect(all.filter((q) => q.reviewStatus === 'disputed')).toHaveLength(34);
  });
});

describe('映射二期P1 全新库与组卷入口', () => {
  it('seed 两次幂等：65点/65精讲、未归类approved 5、四细目组卷恰为挂载题', () => {
    const db = openDatabase(':memory:');
    const first = seedContent(db);
    expect(seedContent(db)).toEqual(first);
    expect(first.points).toBe(65);
    expect(first.lessons).toBe(65);
    expect(first.questions).toBe(880);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const count = (sql: string) => (db.prepare(sql).get() as any).c as number;
    expect(count(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`)).toBe(835);
    expect(count(`SELECT COUNT(*) c FROM questions WHERE kp_id IS NULL`)).toBe(17);
    expect(count(`SELECT COUNT(*) c FROM questions WHERE kp_id IS NULL AND review_status='approved'`)).toBe(5);
    const points = knowledgePoints(db, 1);
    expect(points).toHaveLength(65);
    expect(points.filter((p) => p.frequencyTier === 'high')).toHaveLength(31);
    expect(points.filter((p) => p.frequencyTier === 'hotspot')).toHaveLength(4);
    for (const slug of NEW_SLUGS) {
      const want = Object.entries(MAPPING)
        .filter(([, s]) => s === slug)
        .map(([k]) => k)
        .sort();
      const keyById = new Map(
        (db.prepare(`SELECT id, content_key FROM questions`).all() as any[]).map((r) => [
          r.id,
          r.content_key as string,
        ]),
      );
      const got = quizSession(db, 1, { mode: 'kp', kpSlug: slug, count: 50 })
        .map((q) => keyById.get(q.id)!)
        .sort();
      expect(got, slug).toEqual(want);
      const lesson = lessonDetail(db, 1, slug) as any;
      expect(lesson, slug).not.toBeNull();
      expect(lesson.definition.length, slug).toBeGreaterThan(10);
      expect(lesson.sourceNote, slug).toContain('非考频统计');
    }
  });
});

describe('映射二期P1 旧库升级（seed 同步，无新迁移）', () => {
  it('旧库无四细目/10题未归类+历史：升级建点挂题、历史保留、人工保护、重复启动幂等', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const keys = Object.keys(MAPPING);
    // 还原 P1 前旧库形态：删四细目与精讲、10 题 kp 置空
    db.prepare(`UPDATE questions SET kp_id=NULL WHERE content_key IN (${ph(keys)})`).run(...keys);
    db.prepare(
      `DELETE FROM lessons WHERE kp_id IN (SELECT id FROM knowledge_points WHERE slug IN (${ph(NEW_SLUGS)}))`,
    ).run(...NEW_SLUGS);
    db.prepare(`DELETE FROM knowledge_points WHERE slug IN (${ph(NEW_SLUGS)})`).run(...NEW_SLUGS);
    expect((db.prepare(`SELECT COUNT(*) c FROM knowledge_points`).get() as any).c).toBe(61);
    // 历史：3 道挂载题各 1 次作答 + 收藏 + 记忆卡（排期固定值便于核对不变）
    const histKeys = ['past-2020-autumn-31', 'past-2020-autumn-36', 'past-2021-autumn-31'];
    for (const key of histKeys) {
      const q = db.prepare(`SELECT id FROM questions WHERE content_key=?`).get(key) as any;
      db.prepare(
        `INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',1)`,
      ).run(q.id);
      db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(q.id);
      db.prepare(
        `INSERT INTO review_cards(user_id,question_id,kp_id,front,back,interval_days,repetitions,next_review_at)
         VALUES(1,?,NULL,'f','b',7,3,'2027-01-01 00:00:00')`,
      ).run(q.id);
    }
    // 人工编辑保护：一道人工改过且 kp 为空，seed 不得覆盖
    db.prepare(
      `UPDATE questions SET manually_edited=1 WHERE content_key='past-2020-autumn-32'`,
    ).run();

    // 升级启动（迁移已在 openDatabase 跑完，此处 seed 同步内容包）+ 重复启动
    seedContent(db);
    seedContent(db);

    expect((db.prepare(`SELECT COUNT(*) c FROM knowledge_points`).get() as any).c).toBe(65);
    expect((db.prepare(`SELECT COUNT(*) c FROM lessons`).get() as any).c).toBe(65);
    const slugOf = (key: string) =>
      (
        db
          .prepare(
            `SELECT kp.slug s FROM questions q LEFT JOIN knowledge_points kp ON kp.id=q.kp_id
             WHERE q.content_key=?`,
          )
          .get(key) as any
      ).s as string | null;
    for (const [key, slug] of Object.entries(MAPPING)) {
      if (key === 'past-2020-autumn-32') expect(slugOf(key), key).toBeNull();
      else expect(slugOf(key), key).toBe(slug);
    }
    // 未归类：17 + 人工保护 1 = 18（approved 6），其余口径不变
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE kp_id IS NULL`).get() as any).c).toBe(18);
    expect(
      (db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0`).get() as any).c,
    ).toBe(835);
    // 历史保留：作答/收藏各 3，记忆卡排期不变且 kp 跟随题目
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts`).get() as any).c).toBe(3);
    expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks`).get() as any).c).toBe(3);
    const cards = db
      .prepare(
        `SELECT rc.interval_days, rc.repetitions, rc.next_review_at, kp.slug
         FROM review_cards rc JOIN knowledge_points kp ON kp.id=rc.kp_id ORDER BY kp.slug`,
      )
      .all() as any[];
    expect(cards).toHaveLength(3);
    expect(cards.map((c) => c.slug)).toEqual(['kp-412', 'kp-413', 'kp-607']);
    for (const c of cards) {
      expect(c.interval_days).toBe(7);
      expect(c.repetitions).toBe(3);
      expect(c.next_review_at).toBe('2027-01-01 00:00:00');
    }
    // 掌握度按历史作答计入新细目
    const mastery = db
      .prepare(
        `SELECT kp.slug, m.attempts FROM kp_mastery m JOIN knowledge_points kp ON kp.id=m.kp_id
         WHERE kp.slug IN (${ph(NEW_SLUGS)}) ORDER BY kp.slug`,
      )
      .all(...NEW_SLUGS) as any[];
    expect(mastery).toEqual([
      { slug: 'kp-412', attempts: 1 },
      { slug: 'kp-413', attempts: 1 },
      { slug: 'kp-607', attempts: 1 },
    ]);
    // past-2024-autumn-36 未被顺手迁移
    expect(slugOf('past-2024-autumn-36')).toBe('kp-106');
  });
});
