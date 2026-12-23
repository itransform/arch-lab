// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import Database from 'better-sqlite3';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { MIGRATIONS } from '../src/db/migrations.js';
import {
  abandonSimulation,
  activeSimulation,
  addEssaySelfReview,
  allocateQuota,
  caseDrillSummary,
  createEssay,
  createProjectCard,
  essayAiReviewPlaceholder,
  essayWordCheck,
  getSimulation,
  listCases,
  listEssays,
  listPapers,
  listSimulations,
  listProjectCards,
  paperDetail,
  saveSimulationAnswers,
  startSimulation,
  submitCaseDrill,
  submitSimulation,
  updateEssay,
} from '../src/domain/exam.js';
import { createUser } from '../src/domain/users.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

function setup() {
  const db = openDatabase(':memory:');
  seedContent(db);
  const admin = createUser(db, { username: 'lutao', password: 'password-1', role: 'admin' });
  const member = createUser(db, { username: 'colleague', password: 'password-2', role: 'member' });
  return { db, admin, member };
}

describe('组卷配额纯函数', () => {
  it('按权重分配且不超可用量，余量补足到 75', () => {
    const quota = allocateQuota(
      [
        { slug: 'architecture', available: 60, weight: 22 },
        { slug: 'databases', available: 30, weight: 10 },
        { slug: 'networks', available: 3, weight: 6 },
        { slug: 'security', available: 30, weight: 6 },
      ],
      75,
    );
    const total = [...quota.values()].reduce((s, v) => s + v, 0);
    expect(total).toBe(75);
    expect(quota.get('networks')).toBeLessThanOrEqual(3);
    expect(quota.get('architecture')!).toBeGreaterThan(quota.get('databases')!);
  });

  it('可用总量不足时降级为实际题量', () => {
    const quota = allocateQuota([{ slug: 'a', available: 10, weight: 1 }], 75);
    expect(quota.get('a')).toBe(10);
  });
});

describe('全真模拟：综合知识', () => {
  it('组满 75 题仅用 approved 题，交卷前不揭示答案', () => {
    const { db, admin } = setup();
    db.prepare(
      "INSERT INTO questions (stem, review_status, provenance) VALUES ('待审核题', 'pending', 'ai')",
    ).run();
    const sim = startSimulation(db, admin.id, 'comprehensive');
    expect(sim.questionCount).toBe(75);
    expect(sim.maxScore).toBe(75);
    expect(sim.degradedReason).toBeNull();
    expect(sim.items).toHaveLength(75);
    expect(sim.items.every((i) => !('answer' in i))).toBe(true);
    const bound = db
      .prepare(
        `SELECT COUNT(*) AS n FROM simulation_items si
         JOIN questions q ON q.id = si.question_id
         WHERE si.simulation_id = ? AND q.review_status != 'approved'`,
      )
      .get(sim.id) as { n: number };
    expect(bound.n).toBe(0);
    // 试卷内题目不重复
    const ids = sim.items.map((i) => i.questionId);
    expect(new Set(ids).size).toBe(75);
  });

  it('题量不足时明确降级提示', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'lutao', password: 'password-1', role: 'admin' });
    db.prepare("UPDATE questions SET review_status = 'pending' WHERE review_status = 'approved' AND id NOT IN (SELECT id FROM questions WHERE review_status = 'approved' ORDER BY id LIMIT 20)").run();
    const sim = startSimulation(db, user.id, 'comprehensive');
    expect(sim.questionCount).toBe(20);
    expect(sim.maxScore).toBe(20);
    expect(sim.degradedReason).toContain('降级');
  });

  it('分段保存草稿、交卷判分封顶、重复交卷拒绝、复盘揭示', () => {
    const { db, admin } = setup();
    const sim = startSimulation(db, admin.id, 'comprehensive');
    const first = sim.items[0];
    const answerRow = db
      .prepare('SELECT answer_json FROM simulation_items WHERE id = ?')
      .get(first.id) as { answer_json: string };
    const answer = JSON.parse(answerRow.answer_json) as string[];

    const saved = saveSimulationAnswers(db, admin.id, sim.id, [
      { itemId: first.id, selected: answer },
    ]);
    expect('ok' in saved && saved.ok).toBe(true);
    // 草稿阶段仍不揭示答案
    expect(getSimulation(db, admin.id, sim.id)!.items[0]).not.toHaveProperty('answer');

    const submitted = submitSimulation(db, admin.id, sim.id);
    expect('ok' in submitted && submitted.ok).toBe(true);
    if ('ok' in submitted) {
      expect(submitted.view.score).toBe(1);
      expect(submitted.view.correctCount).toBe(1);
      expect(submitted.view.items[0]).toHaveProperty('answer');
      expect(submitted.view.items[0].explanation).toBeTruthy();
    }
    const again = submitSimulation(db, admin.id, sim.id);
    expect(again).toEqual({ error: 'already_submitted', status: 409 });
    const saveAfter = saveSimulationAnswers(db, admin.id, sim.id, [
      { itemId: first.id, selected: ['A'] },
    ]);
    expect(saveAfter).toEqual({ error: 'already_submitted', status: 409 });
  });

  it('防刷分：重复题、越权题、非法选项、题型不匹配全部拒绝', () => {
    const { db, admin, member } = setup();
    const sim = startSimulation(db, admin.id, 'comprehensive');
    const item = sim.items[0];
    expect(
      submitSimulation(db, admin.id, sim.id, [
        { itemId: item.id, selected: ['A'] },
        { itemId: item.id, selected: ['A'] },
      ]),
    ).toEqual({ error: 'duplicate_item', status: 400 });
    expect(
      submitSimulation(db, admin.id, sim.id, [{ itemId: 999999, selected: ['A'] }]),
    ).toEqual({ error: 'item_not_in_paper', status: 400 });
    expect(
      submitSimulation(db, admin.id, sim.id, [{ itemId: item.id, selected: ['Z'] }]),
    ).toEqual({ error: 'invalid_option', status: 400 });
    expect(
      submitSimulation(db, admin.id, sim.id, [{ itemId: item.id, answerText: '抄答案' }]),
    ).toEqual({ error: 'kind_mismatch', status: 400 });
    // 拒绝后试卷仍可正常交卷（事务回滚）
    expect(getSimulation(db, admin.id, sim.id)!.status).toBe('in_progress');
    // 他人试卷不可见、不可交
    expect(getSimulation(db, member.id, sim.id)).toBeNull();
    expect(submitSimulation(db, member.id, sim.id)).toEqual({
      error: 'not_found',
      status: 404,
    });
  });
});

describe('全真模拟：案例与论文', () => {
  it('案例卷绑定 3 道材料，自评分逐题封顶', () => {
    const { db, admin } = setup();
    const sim = startSimulation(db, admin.id, 'case');
    expect(sim.questionCount).toBe(3);
    expect(sim.items.every((i) => i.kind === 'case' && i.maxScore === 25)).toBe(true);
    expect(sim.items[0].prompt).toContain('问题1');
    // 自评分超上限拒绝
    expect(
      submitSimulation(db, admin.id, sim.id, [
        { itemId: sim.items[0].id, answerText: '方案', selfScore: 26 },
      ]),
    ).toEqual({ error: 'self_score_out_of_range', status: 400 });
    const submitted = submitSimulation(
      db,
      admin.id,
      sim.id,
      sim.items.map((i) => ({ itemId: i.id, answerText: '作答', selfScore: 20 })),
    );
    expect('ok' in submitted && submitted.view.score).toBe(60);
    if ('ok' in submitted) {
      expect(submitted.view.items[0].explanation).toContain('参考要点');
    }
  });

  it('论文卷绑定题目，自评分封顶 75', () => {
    const { db, admin } = setup();
    const sim = startSimulation(db, admin.id, 'essay', {
      essayTopic: '论分布式系统的一致性设计',
    });
    expect(sim.questionCount).toBe(1);
    expect(sim.items[0].prompt).toContain('一致性');
    expect(
      submitSimulation(db, admin.id, sim.id, [
        { itemId: sim.items[0].id, answerText: '正文', selfScore: 76 },
      ]),
    ).toEqual({ error: 'self_score_out_of_range', status: 400 });
    const submitted = submitSimulation(db, admin.id, sim.id, [
      { itemId: sim.items[0].id, answerText: '正文', selfScore: 75 },
    ]);
    expect('ok' in submitted && submitted.view.score).toBe(75);
  });
});

describe('案例专项演练', () => {
  it('材料不下发参考要点，提交自评后揭示，汇总按用户隔离', () => {
    const { db, admin, member } = setup();
    const cases = listCases(db, admin.id);
    expect(cases).toHaveLength(8); // #141: 原6案+2进阶案
    expect(cases[0].questions[0]).not.toHaveProperty('reference');
    expect(cases[0].maxScore).toBe(25);

    const drill = submitCaseDrill(db, admin.id, {
      caseId: cases[0].id,
      answers: ['方案一', '方案二', '方案三'],
      selfScore: 18,
      errorTags: ['缺少量化', '方案不完整'],
      note: '下次补容量估算',
    });
    expect('ok' in drill && drill.ok).toBe(true);
    if ('ok' in drill) expect(drill.reference).toHaveLength(3);

    expect(
      submitCaseDrill(db, admin.id, {
        caseId: cases[0].id, answers: [], selfScore: 26, errorTags: [],
      }),
    ).toEqual({ error: 'self_score_out_of_range', status: 400 });
    expect(
      submitCaseDrill(db, admin.id, {
        caseId: cases[0].id, answers: [], selfScore: 10, errorTags: ['不存在的标签'],
      }),
    ).toEqual({ error: 'invalid_error_tag', status: 400 });

    const summary = caseDrillSummary(db, admin.id);
    expect(summary.totalDrills).toBe(1);
    expect(summary.averageScoreRate).toBeCloseTo(18 / 25);
    expect(summary.errorTags).toContainEqual({ tag: '缺少量化', count: 1 });
    expect(caseDrillSummary(db, member.id).totalDrills).toBe(0);
  });
});

describe('论文与项目卡', () => {
  it('字数检测：摘要 300 / 正文 2500，按非空白字符计', () => {
    expect(essayWordCheck('摘 要 测 试', '正 文')).toMatchObject({
      abstractCount: 4,
      bodyCount: 2,
      abstractOver: false,
      bodyOver: false,
    });
    expect(essayWordCheck('字'.repeat(301), '字'.repeat(2501))).toMatchObject({
      abstractOver: true,
      bodyOver: true,
    });
  });

  it('项目卡与论文 CRUD、自评、AI 占位透明且不落库、数据隔离', () => {
    const { db, admin, member } = setup();
    const card = createProjectCard(db, admin.id, {
      title: '订单平台重构', industry: '零售', role: '架构师', techStack: 'Java/Redis',
    });
    expect(listProjectCards(db, member.id)).toHaveLength(0);

    const created = createEssay(db, admin.id, {
      title: '论高可用', topic: '论系统架构设计中的高可用保障',
      abstract: '摘要内容', body: '正文内容', projectCardId: card.id,
    });
    expect('ok' in created && created.ok).toBe(true);
    const essayId = 'ok' in created ? (created.essay.id as number) : 0;

    // 越权引用他人项目卡拒绝
    expect(
      createEssay(db, member.id, { title: 'x', projectCardId: card.id }),
    ).toEqual({ error: 'project_card_not_found', status: 400 });
    // 他人改不了我的论文
    expect(updateEssay(db, member.id, essayId, { title: '篡改' })).toEqual({
      error: 'not_found',
      status: 404,
    });

    expect(addEssaySelfReview(db, admin.id, essayId, { score: 52, comment: '量化不足' }))
      .toEqual({ ok: true });
    expect(addEssaySelfReview(db, admin.id, essayId, { score: 80 })).toEqual({
      error: 'score_out_of_range',
      status: 400,
    });

    const ai = essayAiReviewPlaceholder(db, admin.id, essayId);
    expect(ai).toMatchObject({ available: false, mock: true });
    const reviews = db
      .prepare("SELECT COUNT(*) AS n FROM essay_reviews WHERE kind = 'ai'")
      .get() as { n: number };
    expect(reviews.n).toBe(0);

    expect(listEssays(db, admin.id)).toHaveLength(1);
    expect(listEssays(db, member.id)).toHaveLength(0);
    expect(listEssays(db, admin.id)[0].reviews).toHaveLength(1);
  });
});

describe('真题卷', () => {
  it('种子真题按年份自动组卷，新增真题并入对应年份且不下发答案', () => {
    const { db, admin } = setup();
    // 内容包含 2020 下—2025 下共 8 期真题，自动组卷。
    expect(listPapers(db)).toHaveLength(8);
    const insert = db.prepare(
      `INSERT INTO questions
         (stem, options_json, answer_json, explanation, provenance, review_status,
          exam_year, exam_session, subject)
       VALUES (?, '["甲","乙"]', '["A"]', '解析', 'past_exam', 'approved', 2023, 'autumn', 'comprehensive')`,
    );
    insert.run('真题一');
    insert.run('真题二');
    db.prepare(
      `INSERT INTO questions (stem, provenance, review_status, exam_year, exam_session)
       VALUES ('待审核真题', 'past_exam', 'pending', 2023, 'autumn')`,
    ).run();

    const papers = listPapers(db);
    expect(papers).toHaveLength(8);
    const paper2023 = papers.find((p) => p.id === 'virtual-2023-autumn-comprehensive');
    // 种子 2023 下已审核真题 73 道 + 新增 2 道（待审核题不计入）。
    expect(paper2023).toMatchObject({ questionCount: 75, virtual: true });
    const detail = paperDetail(db, admin.id, paper2023!.id);
    expect(detail?.questions).toHaveLength(75);
    expect(detail?.questions[0]).not.toHaveProperty('answer');
    expect(paperDetail(db, admin.id, 'virtual-2020-spring-comprehensive')).toBeNull();
  });
});

describe('M3 API 冒烟', () => {
  it('开考→保存→交卷→复盘，重复交卷 409', async () => {
    const config: AppConfig = {
      mode: 'local', host: '127.0.0.1', port: 8080,
      dbPath: ':memory:', cookieSecure: false,
    };
    const db = openDatabase(':memory:');
    const app = createApp({ db, config });
    const call = (method: string, path: string, body?: unknown, cookie?: string) =>
      app.request(path, {
        method,
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const bootstrap = await call('POST', '/api/auth/bootstrap', {
      username: 'lutao', password: 'password-1',
    });
    const cookie = (bootstrap.headers.get('set-cookie') ?? '').match(/archlab_session=[^;]+/)![0];

    const started = await call('POST', '/api/simulations', { subject: 'comprehensive' }, cookie);
    expect(started.status).toBe(201);
    const { simulation } = (await started.json()) as {
      simulation: { id: number; items: { id: number }[]; questionCount: number };
    };
    expect(simulation.questionCount).toBe(75);

    const saved = await call(
      'PUT', `/api/simulations/${simulation.id}/answers`,
      { answers: [{ itemId: simulation.items[0].id, selected: ['A'] }] }, cookie,
    );
    expect(saved.status).toBe(200);

    const submitted = await call('POST', `/api/simulations/${simulation.id}/submit`, {}, cookie);
    expect(submitted.status).toBe(200);
    const again = await call('POST', `/api/simulations/${simulation.id}/submit`, {}, cookie);
    expect(again.status).toBe(409);

    const cases = await call('GET', '/api/cases', undefined, cookie);
    expect(cases.status).toBe(200);
    const papers = await call('GET', '/api/papers', undefined, cookie);
    expect(((await papers.json()) as { papers: unknown[] }).papers).toHaveLength(8);
    const meta = await call('GET', '/api/essays/meta', undefined, cookie);
    expect(meta.status).toBe(200);
  });
});

// #103：数据库快照、旧客户端兼容、真实期限自动交卷。
describe('模考计时快照', () => {
  it('三科开考保存实际时长，active/detail/list 一致，放弃后全新时长', () => {
    const { db, admin, member } = setup();
    for (const [subject, duration] of [['comprehensive', 240], ['case', 75], ['essay', 120]] as const) {
      const sim = startSimulation(db, admin.id, subject, { durationMinutes: duration });
      expect(sim.durationMinutes).toBe(duration);
      expect(activeSimulation(db, admin.id)?.durationMinutes).toBe(duration);
      expect(getSimulation(db, admin.id, sim.id)?.durationMinutes).toBe(duration);
      expect(listSimulations(db, admin.id)[0].durationMinutes).toBe(duration);
      expect(activeSimulation(db, member.id)).toBeNull();
      expect(abandonSimulation(db, admin.id, sim.id)).toEqual({ ok: true });
    }
    expect(startSimulation(db, admin.id, 'comprehensive', { durationMinutes: 15 }).durationMinutes).toBe(15);
    db.close();
  });

  it('早于真实截止自动交卷拒绝，不改变草稿；到期后仅交一次并正确判分', () => {
    const { db, admin } = setup();
    const sim = startSimulation(db, admin.id, 'comprehensive', { durationMinutes: 240 });
    const first = sim.items[0];
    const correct = JSON.parse((db.prepare('SELECT answer_json FROM simulation_items WHERE id=?').get(first.id) as { answer_json:string }).answer_json) as string[];
    expect(saveSimulationAnswers(db, admin.id, sim.id, [{ itemId: first.id, selected: correct }])).toHaveProperty('ok', true);
    db.prepare("UPDATE simulations SET started_at=datetime('now','-60 minutes') WHERE id=?").run(sim.id);
    expect(submitSimulation(db, admin.id, sim.id, [{ itemId: first.id, selected: [] }], true)).toEqual({ error:'timer_not_expired',status:409 });
    expect(getSimulation(db, admin.id, sim.id)?.items[0].selected).toEqual(correct);
    expect(activeSimulation(db, admin.id)?.id).toBe(sim.id);
    db.prepare("UPDATE simulations SET started_at=datetime('now','-241 minutes') WHERE id=?").run(sim.id);
    const submitted = submitSimulation(db, admin.id, sim.id, [], true);
    expect(submitted).toHaveProperty('ok', true);
    if ('ok' in submitted) expect(submitted.view.score).toBe(1);
    expect(submitSimulation(db, admin.id, sim.id, [], true)).toEqual({error:'already_submitted',status:409});
    expect((db.prepare("SELECT COUNT(*) AS n FROM attempts WHERE user_id=? AND source='simulation'").get(admin.id) as {n:number}).n).toBe(1);
    db.close();
  });

  it('旧客户端未传时长：不猜测、拒绝新自动交卷，手动交卷继续兼容', () => {
    const { db, admin } = setup();
    const sim = startSimulation(db, admin.id, 'case');
    expect(sim.durationMinutes).toBeNull();
    expect(submitSimulation(db, admin.id, sim.id, [], true)).toEqual({error:'timer_unavailable',status:409});
    expect(submitSimulation(db, admin.id, sim.id)).toHaveProperty('ok', true);
    db.close();
  });

  it('真实 v30 迁移到 v33 保留已答草稿与旧卷，重复升级幂等', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec("CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
    for (const migration of MIGRATIONS.filter(m => m.version <= 30)) {
      db.transaction(() => {
        db.exec(migration.sql);
        db.prepare('INSERT INTO schema_migrations(version,name) VALUES (?,?)').run(migration.version,migration.name);
      })();
    }
    const user = createUser(db, {username:'legacy-timer',password:'password-1',role:'admin'});
    const simId = Number(db.prepare("INSERT INTO simulations(user_id,subject,title,question_count,max_score) VALUES (?,'essay','旧卷',1,75)").run(user.id).lastInsertRowid);
    db.prepare("INSERT INTO simulation_items(simulation_id,position,kind,prompt_snapshot,answer_text,self_score,max_score) VALUES (?,1,'essay','旧题','旧草稿',50,75)").run(simId);
    expect(runMigrations(db)).toEqual([31, 32, 33, 34, 35, 36]); // v32/v34/v35 #114停出、v33 #112兼容字段、v36 #140隔离
    expect(runMigrations(db)).toEqual([]);
    const old = getSimulation(db,user.id,simId)!;
    expect(old.durationMinutes).toBeNull();
    expect(old.items[0].answerText).toBe('旧草稿');
    expect(old.items[0].selfScore).toBe(50);
    expect(submitSimulation(db,user.id,simId,[],true)).toEqual({error:'timer_unavailable',status:409});
    expect(submitSimulation(db,user.id,simId)).toHaveProperty('ok',true);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });

  it('HTTP 路由拒绝非法时长，开考/恢复/列表持久化值，提前自动交卷拒绝', async () => {
    const config: AppConfig = {mode:'local',host:'127.0.0.1',port:8080,dbPath:':memory:',cookieSecure:false};
    const db = openDatabase(':memory:');
    const app = createApp({db,config});
    const call = (method:string,path:string,body?:unknown,cookie?:string) => app.request(path,{
      method,headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body:body===undefined?undefined:JSON.stringify(body),
    });
    const bootstrap=await call('POST','/api/auth/bootstrap',{username:'timer-api',password:'password-1'});
    const cookie=(bootstrap.headers.get('set-cookie')??'').match(/archlab_session=[^;]+/)![0];
    for(const durationMinutes of [0,601,1.5,'90']) {
      expect((await call('POST','/api/simulations',{subject:'essay',durationMinutes},cookie)).status).toBe(400);
    }
    const started=await call('POST','/api/simulations',{subject:'essay',durationMinutes:240},cookie);
    expect(started.status).toBe(201);
    const {simulation}=await started.json() as {simulation:{id:number;durationMinutes:number}};
    expect(simulation.durationMinutes).toBe(240);
    expect(await (await call('GET','/api/simulations/active',undefined,cookie)).json()).toMatchObject({simulation:{id:simulation.id,durationMinutes:240}});
    expect(await (await call('GET','/api/simulations',undefined,cookie)).json()).toMatchObject({simulations:[{id:simulation.id,durationMinutes:240}]});
    expect((await call('POST',`/api/simulations/${simulation.id}/submit`,{auto:true},cookie)).status).toBe(409);
    expect((await call('POST',`/api/simulations/${simulation.id}/submit`,{},cookie)).status).toBe(200);
    db.close();
  });
  it('HTTP 交卷拒绝畸形 JSON，保留草稿与进行中状态；真正空 body 手动交卷仍兼容', async () => {
    const config: AppConfig = {mode:'local',host:'127.0.0.1',port:8080,dbPath:':memory:',cookieSecure:false};
    const db = openDatabase(':memory:');
    const app = createApp({db,config});
    const call = (method:string,path:string,body?:string,cookie?:string) => app.request(path,{
      method,headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body,
    });
    const bootstrap = await call('POST','/api/auth/bootstrap',JSON.stringify({username:'submit-json',password:'password-1'}));
    const cookie = (bootstrap.headers.get('set-cookie')??'').match(/archlab_session=[^;]+/)![0];
    const started = await call('POST','/api/simulations',JSON.stringify({subject:'comprehensive',durationMinutes:240}),cookie);
    expect(started.status).toBe(201);
    const {simulation} = await started.json() as {simulation:{id:number;items:{id:number}[]}};
    const itemId = simulation.items[0].id;
    const saved = await call('PUT',`/api/simulations/${simulation.id}/answers`,JSON.stringify({answers:[{itemId,selected:['A']}]}),cookie);
    expect(saved.status).toBe(200);
    const before = db.prepare('SELECT status, score, submitted_at FROM simulations WHERE id = ?').get(simulation.id);
    const draftBefore = db.prepare('SELECT * FROM simulation_items WHERE simulation_id = ? ORDER BY id').all(simulation.id);
    const attemptsBefore = (db.prepare('SELECT COUNT(*) n FROM attempts').get() as {n:number}).n;
    for (const raw of ['{not json','{"auto":true,"answers":[',' ','null','[]']) {
      const rejected = await call('POST',`/api/simulations/${simulation.id}/submit`,raw,cookie);
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toEqual({error:'invalid_input'});
      expect(db.prepare('SELECT status, score, submitted_at FROM simulations WHERE id = ?').get(simulation.id)).toEqual(before);
      expect(db.prepare('SELECT * FROM simulation_items WHERE simulation_id = ? ORDER BY id').all(simulation.id)).toEqual(draftBefore);
      expect((db.prepare('SELECT COUNT(*) n FROM attempts').get() as {n:number}).n).toBe(attemptsBefore);
    }
    expect((await call('POST',`/api/simulations/${simulation.id}/submit`,JSON.stringify({auto:true}),cookie)).status).toBe(409);
    const manual = await call('POST',`/api/simulations/${simulation.id}/submit`,undefined,cookie);
    expect(manual.status).toBe(200);
    const result = await manual.json() as {simulation:{status:string;items:{id:number;selected:string[]}[]}};
    expect(result.simulation.status).toBe('submitted');
    expect(result.simulation.items.find(i=>i.id===itemId)?.selected).toEqual(['A']);
    expect((db.prepare('SELECT COUNT(*) n FROM attempts').get() as {n:number}).n).toBe(attemptsBefore+1);
    db.close();
  });

});
