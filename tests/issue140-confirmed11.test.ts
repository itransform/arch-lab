// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadContentPacks, seedContent } from '../src/content/seed.js';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { bankStats, listBankQuestions, reviewQuestion } from '../src/domain/bank.js';
import {
  getSimulation,
  listPapers,
  paperDetail,
  startSimulation,
  submitSimulation,
} from '../src/domain/exam.js';
import {
  answerQuestion,
  createManualCard,
  dashboard,
  dueCards,
  quizOverview,
  quizSession,
  reviewCard,
  submitQuizBatch,
} from '../src/domain/learning.js';

// #140 首批确证隔离 11 道争议真题（Codex 门禁 7981980722 批准实施）：
// 内容包改标 disputed+retired、迁移 v36 停用存量行，2025秋66 待证不并入，
// 11 道变式 pending 保持未放行。作者自测，不替代独立测试与 Codex 终验。
const KEYS = [
  'past-2025-autumn-35',
  'past-2025-autumn-43',
  'past-2025-spring-16',
  'past-2025-spring-30',
  'past-2025-spring-42',
  'past-2025-spring-58',
  'past-2025-spring-60',
  'past-2025-spring-75',
  'past-2024-spring-5',
  'past-2024-spring-64',
  'past-2025-spring-72',
];
const ANSWERS: Record<string, string> = {
  'past-2025-autumn-35': 'C',
  'past-2025-autumn-43': 'C',
  'past-2025-spring-16': 'B',
  'past-2025-spring-30': 'D',
  'past-2025-spring-42': 'C',
  'past-2025-spring-58': 'B',
  'past-2025-spring-60': 'A',
  'past-2025-spring-75': 'A',
  'past-2024-spring-5': 'D',
  'past-2024-spring-64': 'D',
  'past-2025-spring-72': 'B',
};
const CORE16: Record<string, string> = {
  'past-2025-autumn-35': '33a7b2c2404c1103',
  'past-2025-autumn-43': 'c422db86bfdf2153',
  'past-2025-spring-16': '7a4eaac160a2ce56',
  'past-2025-spring-30': 'f5adba33e3110e5f',
  'past-2025-spring-42': '4e0d80ecceff7a8e',
  'past-2025-spring-58': 'f7dfbcf0425059c5',
  'past-2025-spring-60': '0ebc05d14ae177cc',
  'past-2025-spring-75': '3ad86a6eb2699409',
  'past-2024-spring-5': '21a812b3b9f5eddd',
  'past-2024-spring-64': 'd9dae8800adfdda8',
  'past-2025-spring-72': '911c4d0ab5a8d340',
};
const ph = KEYS.map(() => '?').join(',');
const count = (db: ReturnType<typeof openDatabase>, where: string) =>
  (db.prepare(`SELECT COUNT(*) c FROM questions WHERE ${where}`).get() as { c: number }).c;

describe('#140 确证隔离11 内容包', () => {
  it('11项 disputed+retired+原因标注、题面/原标答 core hash 不变，66 待证不并入', () => {
    const packs = loadContentPacks();
    const byKey = new Map(packs.pastExam.questions.map((q) => [q.contentKey, q]));
    expect(packs.pastExam.questions).toHaveLength(526);
    expect(packs.pastExam.attribution.counts).toMatchObject({ approved: 481, disputed: 45 });
    for (const key of KEYS) {
      const q = byKey.get(key) as any;
      expect(q, key).toBeTruthy();
      expect(q.reviewStatus, key).toBe('disputed');
      expect(q.retired, key).toBe(true);
      expect(q.answer, key).toEqual([ANSWERS[key]]);
      expect(q.sourceNote, key).toContain('#140确证隔离（');
      const core = {
        answer: q.answer,
        contentKey: q.contentKey,
        options: q.options,
        stem: q.stem,
      };
      const hash = createHash('sha256')
        .update(JSON.stringify(core))
        .digest('hex')
        .slice(0, 16);
      expect(hash, key).toBe(CORE16[key]);
    }
    const pending66 = byKey.get('past-2025-autumn-66') as any;
    expect(pending66.reviewStatus).toBe('approved');
    expect(pending66.retired).toBeUndefined();
    expect(pending66.answer).toEqual(['C']);
    // 11 道变式 pending 与本批无关、保持未放行
    expect(packs.questions.questions.filter((q) => q.reviewStatus === 'pending')).toHaveLength(11);
  });

  it('迁移登记：v35 改 merged、v36 登记 #140（合并前 reserved、合并后可改 merged）', () => {
    const reg = JSON.parse(readFileSync('docs/migration-reservations.json', 'utf8'));
    expect(reg.reservations).toContainEqual(
      expect.objectContaining({ version: 35, task: 114, status: 'merged' }),
    );
    const v36 = reg.reservations.find((r: any) => r.version === 36);
    expect(v36).toMatchObject({
      owner: 'Muse',
      task: 140,
      baseMainSha: '69e18fac7d9e452d3093fe304d1d8953ed95f6a3',
    });
    // 本 PR 合并前须 reserved，合并后登记可更新 merged，断言不死锁单一状态。
    expect(['reserved', 'merged']).toContain(v36.status);
  });
});

describe('#140 确证隔离11 全新库与真实入口', () => {
  it('计数880=824可练+11pending+45disputed，抽取/真题卷/模拟/单题/批量全排除', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    expect(count(db, '1=1')).toBe(880);
    expect(count(db, "review_status='approved' AND retired=0")).toBe(824);
    expect(count(db, "review_status='pending'")).toBe(11);
    expect(count(db, "review_status='disputed'")).toBe(45);
    expect(count(db, 'retired=1')).toBe(11);
    // #139 互斥口径与 #140 并集：停用优先单计，byStatus 含停用不双计。
    const stats = bankStats(db);
    expect(stats.exclusive).toEqual({
      playable: 824, pending: 11, disputed: 34, rejected: 0, retired: 11, total: 880,
    });
    expect(new Map(stats.byStatus.map((r) => [r.key, r.n])).get('disputed')).toBe(45);
    const ids = KEYS.map(
      (k) => (db.prepare('SELECT id FROM questions WHERE content_key=?').get(k) as any).id,
    );
    // 错题/收藏历史在场也不进 wrong/bookmark 抽取
    db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',0)`).run(ids[0]);
    db.prepare('INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)').run(ids[0]);
    for (const mode of ['mixed', 'random', 'sequence', 'smart', 'wrong', 'bookmark'] as const) {
      const got = quizSession(db, 1, { mode, count: 50 }).map((q) => q.id);
      for (const id of ids) expect(got, `${mode} ${id}`).not.toContain(id);
    }
    expect(quizOverview(db, 1).reviewPriority.wrongQuestions).toBe(0);
    // 真题卷：列表计数与详情一致且不含隔离题
    for (const paper of listPapers(db)) {
      const detail = paperDetail(db, 1, paper.id);
      expect(detail?.questions.length, paper.id).toBe(paper.questionCount);
      for (const q of detail?.questions ?? []) expect(ids).not.toContain(q.id);
    }
    // 模拟抽取不含隔离题
    const sim = startSimulation(db, 1, 'comprehensive') as any;
    expect(sim.items.length).toBeGreaterThan(0);
    for (const item of sim.items) expect(ids).not.toContain(item.questionId);
    // 单题与批量提交全拒且不落 attempts
    for (const id of ids) {
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] })).toBeNull();
    }
    const batch = submitQuizBatch(db, 1, {
      clientId: 'issue140-fresh',
      answers: ids.map((questionId) => ({ questionId, selected: ['A'] })),
    });
    expect(batch.total).toBe(0);
    expect(
      (db.prepare('SELECT COUNT(*) c FROM attempts WHERE user_id=1').get() as any).c,
    ).toBe(1);
    db.close();
  });

  it('题库管理可识别：retired 标记+已停用徽标+sourceNote 原因，approve 不复活', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const bank = listBankQuestions(db, { provenance: 'past_exam', status: 'disputed', limit: 200 });
    const rows = bank.questions.filter((q) => q.sourceNote.includes('#140确证隔离'));
    expect(rows).toHaveLength(11);
    for (const q of rows) {
      expect(q.retired).toBe(true);
      expect(q.badgeText).toContain('已停用');
    }
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    const reviewed = reviewQuestion(db, rows[0].id, 'approve');
    expect(reviewed?.reviewStatus).toBe('approved');
    expect(reviewed?.retired).toBe(true);
    expect(answerQuestion(db, 1, { questionId: rows[0].id, selected: ['A'] })).toBeNull();
    db.close();
  });
});

describe('#140 确证隔离11 合成旧库升级', () => {
  it('v36 停用存量行、历史/已交卷保留、人工编辑保护、幂等与动态对账', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    // 还原 v36 前存量形态：11 项 approved/未停用/无隔离标记，
    // 其中 1 道人工编辑、1 道已驳回。
    db.prepare(
      `UPDATE questions SET review_status='approved', retired=0,
         source_note=substr(source_note,1,instr(source_note,'；#140确证隔离')-1)
       WHERE content_key IN (${ph})`,
    ).run(...KEYS);
    db.prepare(
      `UPDATE questions SET manually_edited=1, explanation='人工解析保留'
       WHERE content_key='past-2025-autumn-35'`,
    ).run();
    db.prepare(
      `UPDATE questions SET review_status='rejected' WHERE content_key='past-2025-spring-72'`,
    ).run();
    const idOf = (k: string) =>
      (db.prepare('SELECT id FROM questions WHERE content_key=?').get(k) as any).id;
    const ids = KEYS.map(idOf);
    for (const id of ids) {
      db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["A"]',0)`).run(id);
      db.prepare('INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)').run(id);
      db.prepare(
        `INSERT INTO review_cards(user_id,question_id,front,back,next_review_at)
         VALUES(1,?,'f','b','2030-01-01')`,
      ).run(id);
    }
    // 已交卷快照（含隔离题旧答案与分数）与进行中卷各一份
    const mkSim = (status: string, score: number | null) => {
      const simId = Number(
        db
          .prepare(
            `INSERT INTO simulations(user_id,subject,title,status,score,max_score,question_count)
             VALUES(1,'comprehensive','旧卷',?,?,1,1)`,
          )
          .run(status, score).lastInsertRowid,
      );
      const q = db
        .prepare('SELECT * FROM questions WHERE content_key=?')
        .get('past-2025-autumn-35') as any;
      db.prepare(
        `INSERT INTO simulation_items(simulation_id,position,kind,question_id,prompt_snapshot,
           options_json,answer_json,explanation,selected_json,score,max_score,correct)
         VALUES(?,1,'choice',?,?,?,?,?,'["C"]',?,1,?)`,
      ).run(
        simId, q.id, q.stem, q.options_json, q.answer_json, q.explanation,
        status === 'submitted' ? 1 : null, status === 'submitted' ? 1 : null,
      );
      return simId;
    };
    const submittedId = mkSim('submitted', 1);
    const inProgressId = mkSim('in_progress', null);

    db.prepare('DELETE FROM schema_migrations WHERE version=36').run();
    expect(runMigrations(db)).toEqual([36]);
    expect(runMigrations(db)).toEqual([]);
    seedContent(db);
    seedContent(db);

    for (const key of KEYS) {
      const row = db
        .prepare('SELECT review_status,retired,source_note,answer_json FROM questions WHERE content_key=?')
        .get(key) as any;
      expect(row.retired, key).toBe(1);
      expect(JSON.parse(row.answer_json), key).toEqual([ANSWERS[key]]);
      expect(row.source_note.split('#140确证隔离').length - 1, key).toBe(1);
    }
    const get = (k: string) =>
      db.prepare('SELECT review_status,explanation FROM questions WHERE content_key=?').get(k) as any;
    expect(get('past-2025-autumn-35')).toEqual({
      review_status: 'approved', // 人工编辑状态不覆盖
      explanation: '人工解析保留',
    });
    expect(get('past-2025-spring-72').review_status).toBe('rejected');
    expect(get('past-2025-spring-16').review_status).toBe('disputed');
    // 动态对账：总数不变，可练 824；disputed 45-人工1-驳回1=43，退役不重复计数
    expect(count(db, '1=1')).toBe(880);
    expect(count(db, "review_status='approved' AND retired=0")).toBe(824);
    expect(count(db, "review_status='pending'")).toBe(11);
    expect(count(db, "review_status='disputed'")).toBe(43);
    expect(count(db, 'retired=1')).toBe(11);
    // 历史保留
    expect((db.prepare('SELECT COUNT(*) c FROM attempts WHERE user_id=1').get() as any).c).toBe(11);
    expect((db.prepare('SELECT COUNT(*) c FROM bookmarks WHERE user_id=1').get() as any).c).toBe(11);
    expect((db.prepare('SELECT COUNT(*) c FROM review_cards WHERE user_id=1').get() as any).c).toBe(11);
    // 已交卷仍可看旧答案、分数不变
    const submitted = getSimulation(db, 1, submittedId) as any;
    expect(submitted.score).toBe(1);
    expect(submitted.items[0].answer).toEqual(['C']);
    expect(submitted.items[0].selected).toEqual(['C']);
    // 进行中卷按快照计分，但不新增学习记录
    const done = submitSimulation(db, 1, inProgressId) as any;
    expect(done.ok).toBe(true);
    expect(done.view.score).toBe(1);
    expect((db.prepare('SELECT COUNT(*) c FROM attempts WHERE user_id=1').get() as any).c).toBe(11);
    // 单题/批量提交全拒
    for (const id of ids) {
      expect(answerQuestion(db, 1, { questionId: id, selected: ['A'] })).toBeNull();
    }
    const batch = submitQuizBatch(db, 1, {
      clientId: 'issue140-upgrade',
      answers: ids.map((questionId) => ({ questionId, selected: ['A'] })),
    });
    expect(batch.total).toBe(0);
    db.close();
  });
});

describe('#140 退役题记忆卡入口（Codex 退回 P0）', () => {
  it('旧库答错生成到期卡→v36 后 due/overview/dashboard 排除、直达评分拒绝且快照保留，正常与 NULL 卡不受影响', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
    // 还原 v36 前形态：本批一题仍 approved/未停用，旧库真实答错入队。
    db.prepare(
      `UPDATE questions SET review_status='approved', retired=0,
         source_note=substr(source_note,1,instr(source_note,'；#140确证隔离')-1)
       WHERE content_key='past-2025-autumn-35'`,
    ).run();
    const retiredQ = db
      .prepare("SELECT id, stem FROM questions WHERE content_key='past-2025-autumn-35'")
      .get() as any;
    const wrong = answerQuestion(db, 1, { questionId: retiredQ.id, selected: ['A'] });
    expect(wrong?.correct).toBe(false); // 原标答 C，答错触发 enqueueWrongQuestion
    db.prepare('INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)').run(retiredQ.id);
    const retiredCard = db
      .prepare('SELECT * FROM review_cards WHERE user_id=1 AND question_id=?')
      .get(retiredQ.id) as any;
    expect(retiredCard).toBeTruthy();
    expect(retiredCard.source).toBe('wrong');
    expect(retiredCard.back).toContain('答案：C'); // 缓存旧错误标答，正是须停出的内容

    // 正常可练题卡（真实答错入队）+ 手工/精讲 NULL 卡，均到期。
    const normalQ = db
      .prepare(
        `SELECT id, answer_json FROM questions
         WHERE review_status='approved' AND retired=0 AND content_key NOT IN (${ph})
         ORDER BY id LIMIT 1`,
      )
      .get(...KEYS) as any;
    const normalAnswer = JSON.parse(normalQ.answer_json) as string[];
    const wrongPick = ['A', 'B', 'C', 'D'].find((x) => !normalAnswer.includes(x))!;
    expect(answerQuestion(db, 1, { questionId: normalQ.id, selected: [wrongPick] })?.correct)
      .toBe(false);
    const normalCard = db
      .prepare('SELECT * FROM review_cards WHERE user_id=1 AND question_id=?')
      .get(normalQ.id) as any;
    const manualCard = createManualCard(db, 1, { front: '手工卡', back: '手工答案' });
    const lessonCardId = Number(
      db
        .prepare(
          `INSERT INTO review_cards(user_id,question_id,front,back,source)
           VALUES(1,NULL,'精讲卡','精讲答案','lesson')`,
        )
        .run().lastInsertRowid,
    );
    // 旧退役题同口径：retired=2 / -1 的关联卡也须排除（非本批 11 题）。
    const legacyIds: number[] = [];
    for (const retiredVal of [2, -1]) {
      const q = db
        .prepare(
          `SELECT id, stem FROM questions WHERE review_status='approved' AND retired=0
             AND id NOT IN (?,?) ORDER BY id LIMIT 1`,
        )
        .get(retiredQ.id, normalQ.id) as any;
      db.prepare('UPDATE questions SET retired=? WHERE id=?').run(retiredVal, q.id);
      const cid = Number(
        db
          .prepare(
            `INSERT INTO review_cards(user_id,question_id,front,back,source,card_key)
             VALUES(1,?,'旧退役卡','旧答案','wrong',?)`,
          )
          .run(q.id, `q:${q.id}`).lastInsertRowid,
      );
      legacyIds.push(cid);
      // 题库管理识别：retired 2/-1 不得误标可练，徽标含已停用。
      const listed = listBankQuestions(db, { q: String(q.stem).slice(0, 12), limit: 200 })
        .questions.find((r) => r.id === q.id);
      expect(listed?.retired, `retired=${retiredVal}`).toBe(true);
      expect(listed?.badgeText).toContain('已停用');
    }
    db.prepare(
      "UPDATE review_cards SET next_review_at=datetime('now','-1 day') WHERE user_id=1",
    ).run();
    // 前置：v36 前退役卡确实在到期队列（复现成立）。
    expect(dueCards(db, 1, 200).map((c) => c.id)).toContain(retiredCard.id);

    db.prepare('DELETE FROM schema_migrations WHERE version=36').run();
    expect(runMigrations(db)).toEqual([36]);
    seedContent(db);
    expect(
      (db.prepare('SELECT retired FROM questions WHERE id=?').get(retiredQ.id) as any).retired,
    ).toBe(1);

    // 到期选择与对应计数统一排除关联已停用题；正常/NULL 卡继续可练。
    const dueIds = dueCards(db, 1, 200).map((c) => c.id);
    expect(dueIds).not.toContain(retiredCard.id);
    for (const id of legacyIds) expect(dueIds).not.toContain(id);
    expect(dueIds).toEqual(
      expect.arrayContaining([normalCard.id, manualCard.id, lessonCardId]),
    );
    expect(quizOverview(db, 1).reviewPriority.dueCards).toBe(3);
    const dash = dashboard(db, 1);
    expect(dash.reviewDue).toBe(3);
    expect(dash.todayFlow.find((t) => t.key === 'review')?.count).toBe(3);
    expect(dash.dailyTasks.find((t) => t.key === 'review')?.target).toBe(3);

    // 快照取 v36+seed 后、评分前：seed 会回填 kp_id，与评分写卡无关。
    const snapshot = db.prepare('SELECT * FROM review_cards WHERE id=?').get(retiredCard.id);
    const legacySnapshots = legacyIds.map((id) =>
      db.prepare('SELECT * FROM review_cards WHERE id=?').get(id),
    );
    // 直达评分拒绝且不写卡（含幂等 clientId 路径），快照逐字保留。
    expect(reviewCard(db, 1, retiredCard.id, 5)).toBeNull();
    expect(reviewCard(db, 1, retiredCard.id, 5, 'issue140-retired-card')).toBeNull();
    legacyIds.forEach((id, i) => {
      expect(reviewCard(db, 1, id, 5)).toBeNull();
      expect(db.prepare('SELECT * FROM review_cards WHERE id=?').get(id))
        .toEqual(legacySnapshots[i]);
    });
    expect(db.prepare('SELECT * FROM review_cards WHERE id=?').get(retiredCard.id))
      .toEqual(snapshot);
    // 历史不删不改判：作答与收藏保留。
    expect(
      (db.prepare('SELECT COUNT(*) c FROM attempts WHERE user_id=1 AND question_id=?')
        .get(retiredQ.id) as any).c,
    ).toBe(1);
    expect(
      (db.prepare('SELECT COUNT(*) c FROM bookmarks WHERE user_id=1 AND question_id=?')
        .get(retiredQ.id) as any).c,
    ).toBe(1);
    // 正常题卡与 NULL 手工卡仍可评分。
    expect(reviewCard(db, 1, normalCard.id, 4)).not.toBeNull();
    expect(reviewCard(db, 1, manualCard.id, 4)).not.toBeNull();
    expect(reviewCard(db, 1, lessonCardId, 4)).not.toBeNull();
    db.close();
  });
});
