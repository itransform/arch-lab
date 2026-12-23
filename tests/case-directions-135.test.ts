// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { openDatabase, runMigrations, type Db } from '../src/db/database.js';
import { caseDrillSummary, listCases, submitCaseDrill } from '../src/domain/exam.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';
import { caseDirections, filterCases } from '../web/src/subjectPrep.js';

// #135: 单方向归类以现有题干的主要训练目标为准；不改问题内容与答案。
const MAPPINGS = [
  ['case-order-flash-sale', 'kp-305', 'kp-310', '性能工程与容量规划'],
  ['case-bank-legacy-migration', 'kp-301', 'kp-314', '遗留系统演进与重构'],
  ['case-iot-telemetry', 'kp-401', 'kp-315', '新兴技术架构（边缘/物联网/区块链）'],
  ['case-hospital-integration', 'kp-302', 'kp-506', '信息系统基础与企业应用'],
  ['case-saas-multitenant', 'kp-306', 'kp-311', '安全架构与零信任'],
  ['case-logistics-tracking', 'kp-402', 'kp-307', '事件驱动与消息架构'],
] as const;

const config: AppConfig = {
  mode: 'local', host: '127.0.0.1', port: 8080, dbPath: ':memory:', cookieSecure: false,
};

function storedCases(db: Db) {
  return db.prepare(
    `SELECT c.id, c.content_key, c.title, c.scenario_md, c.questions_json,
            c.review_status, c.provenance, c.source_note, c.created_by, c.created_at,
            kp.slug AS kp_slug
     FROM case_materials c LEFT JOIN knowledge_points kp ON c.kp_id = kp.id ORDER BY c.id`,
  ).all() as { id: number; content_key: string | null; kp_slug: string | null }[];
}

function assertMappings(db: Db, listed: ReturnType<typeof listCases>) {
  const rows = storedCases(db);
  expect(caseDirections(listed)).toContain('性能工程与容量规划');
  for (const [key, , slug, name] of MAPPINGS) {
    const row = rows.find((c) => c.content_key === key);
    expect(row, key).toBeDefined();
    expect(row!.kp_slug, key).toBe(slug);
    const target = listed.find((c) => c.id === row!.id);
    expect(target?.kpName, key).toBe(name);
    const directions = caseDirections(listed);
    expect(directions, key).toContain(name);
    expect(filterCases(listed, name, 'all').map((c) => c.id), key).toContain(row!.id);
    expect(target?.questions.every((q) => !('reference' in q)), key).toBe(true);
  }
}

describe('#135 案例方向与历史保护', () => {
  it('全新库实际 GET /api/cases：六案方向准确且前端按方向筛选', async () => {
    const db = openDatabase(':memory:');
    try {
      const app = createApp({ db, config });
      const boot = await app.request('/api/auth/bootstrap', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'directions135', password: 'password-1' }),
      });
      expect(boot.status).toBe(201);
      const cookie = (boot.headers.get('set-cookie') ?? '').match(/archlab_session=[^;]+/)?.[0];
      expect(cookie).toBeTruthy();
      const response = await app.request('/api/cases', { headers: { cookie: cookie! } });
      expect(response.status).toBe(200);
      const json = await response.json() as { cases: ReturnType<typeof listCases> };
      expect(json.cases).toHaveLength(loadContentPacks().cases.cases.length);
      assertMappings(db, json.cases);
      // 这六个种子案例每案均有独立主要方向，不会被另一方向筛选选中。
      const ids = new Map(storedCases(db).map((c) => [c.content_key, c.id]));
      for (const [key, , , name] of MAPPINGS) {
        const selectedSeedIds = filterCases(json.cases, name, 'all')
          .filter((c) => MAPPINGS.some(([k]) => ids.get(k) === c.id))
          .map((c) => c.id);
        expect(selectedSeedIds, key).toEqual([ids.get(key)]);
      }
    } finally {
      db.close();
    }
  });

  it('上一版种子方向的合成旧库重启与重复 seed：只换 kp，不重建案例或历史', () => {
    const db = openDatabase(':memory:');
    try {
      const packs = loadContentPacks();
      // issue #135 的差异只允许 kpSlug。以旧六个 slug 还原上一版案例包；
      // 所有表结构与 main v35 一致，不伪造迁移版本。
      const oldByKey = new Map<string, string>(MAPPINGS.map(([key, old]) => [key, old]));
      const newByKey = new Map<string, string>(MAPPINGS.map(([key, , slug]) => [key, slug]));
      const oldPacks = {
        ...packs,
        cases: {
          ...packs.cases,
          cases: packs.cases.cases.map((c) => ({ ...c, kpSlug: oldByKey.get(c.contentKey) ?? c.kpSlug })),
        },
      };
      seedContent(db, oldPacks);
      for (const [key, old] of MAPPINGS) {
        expect(storedCases(db).find((c) => c.content_key === key)?.kp_slug, key).toBe(old);
      }
      const learner = createUser(db, { username: 'old135', password: 'password-1', role: 'member' });
      const oldCases = storedCases(db);
      for (const [idx, [key]] of MAPPINGS.entries()) {
        const target = oldCases.find((c) => c.content_key === key)!;
        const result = submitCaseDrill(db, learner.id, {
          caseId: target.id, answers: ['已保留的作答' + idx, '第二问', '第三问'],
          selfScore: 10 + idx, errorTags: ['缺少量化'], note: '历史自评 ' + idx,
        });
        expect(result, key).toMatchObject({ ok: true, selfReviewed: true, maxScore: 25 });
      }
      const unfinished = submitCaseDrill(db, learner.id, {
        caseId: oldCases[0].id, answers: ['已提交、尚未自评'],
      });
      expect(unfinished).toMatchObject({ ok: true, selfReviewed: false });
      // 程序中既有的反馈依赖旧案例、旧演练 ID，不可被重建级联删除。
      const reviewed = db.prepare('SELECT id, case_id FROM case_drills WHERE self_reviewed=1 ORDER BY id LIMIT 1')
        .get() as { id: number; case_id: number };
      db.prepare('INSERT INTO case_ai_feedback(user_id,case_id,drill_id,score,feedback_md,model) VALUES(?,?,?,?,?,?)')
        .run(learner.id, reviewed.case_id, reviewed.id, 12, '合成反馈', 'fixture');
      // 非内置材料无 content_key：seed 不应触碰。
      db.prepare("INSERT INTO case_materials(title, scenario_md, questions_json, review_status) VALUES ('自建案例','自建材料','[]','pending')").run();

      const beforeCases = storedCases(db);
      const beforeDrills = db.prepare('SELECT * FROM case_drills ORDER BY id').all();
      const beforeFeedback = db.prepare('SELECT * FROM case_ai_feedback ORDER BY id').all();
      const beforeSummary = caseDrillSummary(db, learner.id);
      expect(beforeSummary.totalDrills).toBe(MAPPINGS.length);
      expect(beforeDrills).toHaveLength(MAPPINGS.length + 1);
      const beforeSchema = db.prepare('SELECT version,name FROM schema_migrations ORDER BY version').all();

      // createApp 是实际启动路径，会自动 seed 当前内容；重复调用显式 seed 验幂等。
      createApp({ db, config });
      seedContent(db);
      expect(runMigrations(db)).toEqual([]);
      expect(db.prepare('SELECT version,name FROM schema_migrations ORDER BY version').all()).toEqual(beforeSchema);
      expect(storedCases(db)).toEqual(beforeCases.map((c) => ({
        ...c,
        kp_slug: c.content_key === null ? c.kp_slug : newByKey.get(c.content_key) ?? c.kp_slug,
      })));
      expect(db.prepare('SELECT * FROM case_drills ORDER BY id').all()).toEqual(beforeDrills);
      expect(db.prepare('SELECT * FROM case_ai_feedback ORDER BY id').all()).toEqual(beforeFeedback);
      expect(caseDrillSummary(db, learner.id)).toEqual(beforeSummary);
      expect(db.pragma('foreign_key_check')).toEqual([]);

      const listed = listCases(db, learner.id);
      assertMappings(db, listed);
      for (const [idx, [key, , , name]] of MAPPINGS.entries()) {
        const target = oldCases.find((c) => c.content_key === key)!;
        expect(filterCases(listed, name, 'practiced').find((c) => c.id === target.id))
          .toMatchObject({ id: target.id, myDrills: 1, myBest: 10 + idx });
        expect(filterCases(listed, name, 'new').some((c) => c.id === target.id)).toBe(false);
      }
    } finally {
      db.close();
    }
  });
});
