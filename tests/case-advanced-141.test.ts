// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { openDatabase, type Db } from '../src/db/database.js';
import { caseDrillSummary, listCases, submitCaseDrill } from '../src/domain/exam.js';
import { createUser } from '../src/domain/users.js';

// #141: 保留原 6 案逐对象不变，新增 2 道原创进阶案例（电商 kp-310、银行 kp-314）。
const ORIGINAL_KEYS = [
  'case-order-flash-sale',
  'case-bank-legacy-migration',
  'case-iot-telemetry',
  'case-hospital-integration',
  'case-saas-multitenant',
  'case-logistics-tracking',
];
const ADVANCED = [
  ['case-advanced-flash-sale-capacity', 'kp-310', '性能工程与容量规划'],
  ['case-advanced-bank-core-migration', 'kp-314', '遗留系统演进与重构'],
] as const;

function storedCases(db: Db) {
  return db.prepare(
    `SELECT c.id, c.content_key, c.title, c.scenario_md, c.questions_json,
            c.review_status, c.provenance, kp.slug AS kp_slug
     FROM case_materials c LEFT JOIN knowledge_points kp ON c.kp_id = kp.id ORDER BY c.id`,
  ).all() as { id: number; content_key: string | null; kp_slug: string | null }[];
}

describe('#141 进阶案例样板', () => {
  it('内容包：原6案在前且key/kp/分值不变，新2案各3问25分且评分锚可复算', () => {
    const pack = loadContentPacks().cases;
    expect(pack.cases).toHaveLength(8);
    expect(pack.cases.slice(0, 6).map((c) => c.contentKey)).toEqual(ORIGINAL_KEYS);
    for (const c of pack.cases.slice(0, 6)) {
      expect(c.questions.map((q) => q.points), c.contentKey).toEqual([10, 8, 7]);
    }
    for (const [key, slug] of ADVANCED) {
      const c = pack.cases.find((x) => x.contentKey === key);
      expect(c, key).toBeDefined();
      expect(c!.kpSlug).toBe(slug);
      expect(c!.title).toContain('进阶训练');
      // 量化虚构数据须明示练习假设与非官方评分，不得伪造真题/真实监管数字。
      expect(c!.scenario).toContain('练习假设');
      expect(c!.scenario).toContain('非官方评分');
      expect(c!.questions.map((q) => q.points)).toEqual([10, 8, 7]);
      for (const q of c!.questions) {
        const anchors = [...q.reference.matchAll(/（(\d+(?:\.\d+)?)分）/g)]
          .map((m) => Number(m[1]));
        expect(anchors.length, key).toBeGreaterThanOrEqual(5);
        expect(anchors.reduce((s, n) => s + n, 0), key).toBe(q.points);
        expect(q.reference).toContain('【可接受替代方案】');
        expect(q.reference).toContain('【常见错解】');
      }
      // 每案附实际核过的官方文档/标准链接（在第三问参考中）。
      expect(c!.questions[2].reference).toContain('【出处（作者实际核过）】');
      expect(c!.questions[2].reference).toMatch(/https:\/\//);
    }
    // 业务不变量红线：不得把缓存原子执行、TCC/Saga、RPO/RTO 写成无条件结论。
    const ecom = pack.cases.find((c) => c.contentKey === ADVANCED[0][0])!;
    expect(ecom.questions[1].reference).toContain('不等于端到端绝不超卖');
    const bank = pack.cases.find((c) => c.contentKey === ADVANCED[1][0])!;
    expect(bank.questions[1].reference).toContain('只适用于可容忍中间态');
    expect(bank.questions[2].reference).toContain('不可互相替代');
  });

  it('合成旧库（仅原6案+历史+自建案例+人工编辑题）重复seed：只新增2案，历史与ID不变', () => {
    const db = openDatabase(':memory:');
    try {
      const packs = loadContentPacks();
      const oldPacks = {
        ...packs,
        cases: {
          ...packs.cases,
          cases: packs.cases.cases.filter((c) => ORIGINAL_KEYS.includes(c.contentKey)),
        },
      };
      expect(seedContent(db, oldPacks).cases).toBe(6);
      const learner = createUser(db, { username: 'old141', password: 'password-1', role: 'member' });
      const oldCases = storedCases(db);
      const drill = submitCaseDrill(db, learner.id, {
        caseId: oldCases[0].id, answers: ['旧作答一', '旧作答二', '旧作答三'],
        selfScore: 18, errorTags: ['缺少量化'], note: '历史自评',
      });
      expect(drill).toMatchObject({ ok: true, maxScore: 25 });
      db.prepare('INSERT INTO case_ai_feedback(user_id,case_id,drill_id,score,feedback_md,model) VALUES(?,?,?,?,?,?)')
        .run(learner.id, oldCases[0].id, (drill as { drillId: number }).drillId, 15, '合成反馈', 'fixture');
      // 自建案例无 content_key，seed 不得触碰。
      db.prepare("INSERT INTO case_materials(title, scenario_md, questions_json, review_status) VALUES ('自建案例','自建材料','[]','pending')").run();
      // 人工编辑过的选择题受 manually_edited 保护，seed 不得覆盖。
      const edited = db.prepare(
        "SELECT id, content_key FROM questions WHERE content_key IS NOT NULL ORDER BY id LIMIT 1",
      ).get() as { id: number; content_key: string };
      db.prepare("UPDATE questions SET stem='人工修订题干', manually_edited=1 WHERE id=?").run(edited.id);

      const beforeCases = storedCases(db);
      const beforeDrills = db.prepare('SELECT * FROM case_drills ORDER BY id').all();
      const beforeFeedback = db.prepare('SELECT * FROM case_ai_feedback ORDER BY id').all();
      const beforeSummary = caseDrillSummary(db, learner.id);

      // 升级到新内容包并重复 seed，验证幂等。
      expect(seedContent(db).cases).toBe(8);
      expect(seedContent(db).cases).toBe(8);

      const afterCases = storedCases(db);
      // 原 6 案与自建案例逐行不变（含 DB ID），仅多出 2 道进阶案。
      expect(afterCases.slice(0, beforeCases.length)).toEqual(beforeCases);
      expect(afterCases).toHaveLength(beforeCases.length + 2);
      expect(db.prepare('SELECT * FROM case_drills ORDER BY id').all()).toEqual(beforeDrills);
      expect(db.prepare('SELECT * FROM case_ai_feedback ORDER BY id').all()).toEqual(beforeFeedback);
      expect(caseDrillSummary(db, learner.id)).toEqual(beforeSummary);
      expect(
        (db.prepare('SELECT stem FROM questions WHERE id=?').get(edited.id) as { stem: string }).stem,
      ).toBe('人工修订题干');
      expect(db.pragma('foreign_key_check')).toEqual([]);

      // 新旧均可练：方向名正确、作答前不下发参考、提交后揭示逐点锚。
      const listed = listCases(db, learner.id);
      expect(listed).toHaveLength(8);
      for (const [key, slug, name] of ADVANCED) {
        const row = afterCases.find((c) => c.content_key === key);
        expect(row?.kp_slug, key).toBe(slug);
        const target = listed.find((c) => c.id === row!.id);
        expect(target?.kpName, key).toBe(name);
        expect(target?.maxScore, key).toBe(25);
        expect(target?.questions.every((q) => !('reference' in q)), key).toBe(true);
        const submitted = submitCaseDrill(db, learner.id, {
          caseId: row!.id, answers: ['作答一', '作答二', '作答三'], selfScore: 25,
        });
        expect(submitted, key).toMatchObject({ ok: true, maxScore: 25, selfReviewed: true });
        if ('ok' in submitted) {
          expect(submitted.reference).toHaveLength(3);
          expect(submitted.reference[0]).toContain('【评分锚');
        }
        // 满分边界：26 分拒绝。
        expect(submitCaseDrill(db, learner.id, {
          caseId: row!.id, answers: [], selfScore: 26,
        })).toEqual({ error: 'self_score_out_of_range', status: 400 });
      }
    } finally {
      db.close();
    }
  });
});
