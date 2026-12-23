// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { createHash } from 'node:crypto';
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

  it('Codex退回修复：支付竞态/事务换算/分片与切回口径、锚分与原6案不变', () => {
    const pack = loadContentPacks().cases;
    // 原 6 案逐对象不变（规范化 JSON 的 SHA-256 指纹，改动任一字段即红）。
    const fingerprints = [
      '99c23289ccdc2507b1808230b1e94cb1ccde607188bc2723b9eafff5d6e82625',
      '2a22bd247baf709109ba6f77b0a129cfd8728545b05506ffa57a7362dd815934',
      'a755bbfac11d1297add2607791e4fa008297126a00447a6ce1e4957f7b66868e',
      'ac3780b51dba508d7ad67312aca85f7bf979cd998769fa94e20d2c2e6a0df662',
      '70107b587ed46dc68b8e7adda4175cf695c805bcc66beeb11966b68dd1f50112',
      '86a0267ff3620c73a7acf8926eb74911706a788eec12f42319d38560ce69091b',
    ];
    // 规范化：递归按 key 排序后 JSON.stringify，与内容包字段顺序无关。
    const canonical = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(canonical)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v as Record<string, unknown>)
              .sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)]))
          : v;
    pack.cases.slice(0, 6).forEach((c, i) => {
      const hash = createHash('sha256')
        .update(JSON.stringify(canonical(c))).digest('hex');
      expect(hash, c.contentKey).toBe(fingerprints[i]);
    });
    // 两案锚分逐问不变（10+8+7=25）。
    const expectedAnchors = [
      [[2, 2, 2, 2, 1, 1], [2, 2, 2, 1, 1], [2, 2, 1, 1, 1]],
      [[2, 2, 2, 2, 2], [2, 2, 2, 1, 1], [2, 2, 1, 1, 1]],
    ];
    ADVANCED.forEach(([key], ci) => {
      const c = pack.cases.find((x) => x.contentKey === key)!;
      c.questions.forEach((q, qi) => {
        const anchors = [...q.reference.matchAll(/（(\d+(?:\.\d+)?)分）/g)]
          .map((m) => Number(m[1]));
        expect(anchors, `${key} Q${qi + 1}`).toEqual(expectedAnchors[ci][qi]);
      });
    });

    const ecom = pack.cases.find((c) => c.contentKey === ADVANCED[0][0])!;
    const ecomAll = ecom.scenario + ecom.questions.map((q) => q.prompt + q.reference).join('');
    // 支付竞态：关单/撤销确认、终态确认后才释放、结果不明保留、主动查询对账、持久化预留。
    for (const kw of ['发起关单/撤销确认', '只有支付渠道确认终态未支付后才释放',
      '结果不明', '保留库存', '主动查询对账', '持久化预留',
      '14:59', '15:01', '晚到成功回调', '重复回调只入账一次',
      '不能跨外部支付渠道做原子裁决', '1% 安全库存无法保证已付款有货',
      '明确接受安全替代设计', '仅在支付渠道确认终态未支付并确认释放后才回补发放']) {
      expect(ecomAll, kw).toContain(kw);
    }
    // 不得再出现无条件释放口径。
    for (const bad of ['未支付预占 15 分钟释放', '超时释放后回补发放', '已预占未支付可到期释放']) {
      expect(ecomAll, bad).not.toContain(bad);
    }
    // Q1 事务换算假设与热点压测。
    for (const kw of ['不能按一请求一事务直接相减', '实测事务成本', '主库余量',
      '热点 SKU 条件更新须单独压测']) {
      expect(ecom.questions[0].reference, kw).toContain(kw);
    }
    // 出处：Redis 正式链接 + Stripe 两链接，staging 链接不得残留。
    expect(ecom.questions[2].reference)
      .toContain('https://redis.io/docs/latest/develop/programmability/eval-intro/');
    expect(ecom.questions[2].reference)
      .toContain('https://docs.stripe.com/api/payment_intents/cancel');
    expect(ecom.questions[2].reference).toContain('https://docs.stripe.com/webhooks');
    expect(ecomAll).not.toContain('redis.io/docs/staging');

    const bank = pack.cases.find((c) => c.contentKey === ADVANCED[1][0])!;
    const bankAll = bank.scenario + bank.questions.map((q) => q.prompt + q.reference).join('');
    // Q2② 分片只局部化单账户、跨账户比例须实测；Q3④ 切回触发/单写者/fencing/前滚；
    // Q1⑤ 外部指令完成前可撤销与完成后冲正区分并保留审计。
    for (const kw of ['只能使单账户操作局部化', '跨账户可能跨分片，按实际路由判断',
      '同分片可本地事务', '跨分片比例实测',
      '不得默认多数交易落在单分片', '切回触发不限于系统性记账错误',
      '预设关键指标', '停止扩量', '单写者', 'fencing', '回迁条件', '前滚修复',
      '最终完成（渠道终态确认）前可按渠道规则撤销', '最终完成后不可撤销',
      '冲正或退汇', '保留完整审计链']) {
      expect(bankAll, kw).toContain(kw);
    }
    expect(bankAll).not.toContain('使多数交易落在单分片');
    // Codex差分复验两句：旧绝对表述不得残留，新表述须在对应问。
    expect(ecom.questions[1].reference).toContain('可考虑低速DB路径，实际能否承担须通过热点压测和预算证实');
    expect(ecomAll).not.toContain('数据库条件更新的吞吐足够');
    expect(bank.questions[1].reference).toContain('跨账户可能跨分片，按实际路由判断；同分片可本地事务，跨分片比例实测');
    expect(bank.questions[1].reference).toContain('https://learn.microsoft.com/en-us/azure/architecture/patterns/sharding');
    expect(bankAll).not.toContain('跨账户交易必然跨分片');
    expect(bankAll).not.toContain('只有新系统出现系统性记账错误');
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
