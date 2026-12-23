// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db} from '../db/database.js';
import { enqueueWrongQuestion, gradeAnswer, updateMastery} from './learning.js';

/**
* M3 考试闭环领域逻辑：全真模拟三科、案例演练、论文、真题卷。
*
* 防刷分原则：
* - 开考即把题目快照绑定落库（simulation_items），交卷只认绑定题目；
* - 交卷校验归属、题型字段、重复题，重复交卷拒绝（409）；
* - 分数由服务端计算并封顶：综合每题 1 分、案例每题 25 分、论文 75 分，
* 总分封顶 75，客户端传入的分数只作自评分且逐题封顶；
* - 交卷前不下发答案/解析/参考要点，交卷后才揭示复盘。
* 个人数据全部按 user_id 隔离；题库/案例材料共享只读。
*/

export type Subject = 'comprehensive' | 'case' | 'essay';
export const SUBJECT_LABELS: Record<Subject, string> = {
comprehensive: '综合知识',
case: '案例分析',
essay: '论文',
};
export const MAX_SCORE = 75;
export const COMPREHENSIVE_QUESTIONS = 75;
export const CASE_QUESTIONS = 3;
export const CASE_POINTS_EACH = 25;

/** 综合知识组卷的知识域权重（架构设计为核心，基础学科均衡覆盖）。 */
export const DOMAIN_WEIGHTS: Record<string, number> = {
architecture: 22,
databases: 10,
'computer-systems': 9,
'software-engineering': 9,
'operating-systems': 6,
networks: 6,
security: 6,
'emerging-tech': 8,
'design-patterns': 6,
'project-management': 7,
};

/**
* 配额分配纯函数：按权重比例分配 total，单域不超过可用题量，
* 余量按权重从高到低补足；可用总量不足时返回实际可分配数（降级）。
*/
export function allocateQuota(
domains: { slug: string; available: number; weight: number}[],
total: number,
): Map<string, number> {
const quota = new Map<string, number>();
const weightSum = domains.reduce((s, d) => s + Math.max(0, d.weight), 0) || 1;
let assigned = 0;
for (const d of domains) {
const want = Math.floor((total * Math.max(0, d.weight)) / weightSum);
const take = Math.min(want, d.available);
quota.set(d.slug, take);
assigned += take;
}
// 余量（取整误差 + 某域题量不足）按权重降序轮转补足。
const sorted = [...domains].sort((a, b) => b.weight - a.weight);
let guard = 0;
while (assigned < total && guard++ < total * 4 + 100) {
let progressed = false;
for (const d of sorted) {
if (assigned >= total) break;
if ((quota.get(d.slug)?? 0) < d.available) {
quota.set(d.slug, (quota.get(d.slug)?? 0) + 1);
assigned += 1;
progressed = true;
}
}
if (!progressed) break;
}
return quota;
}

export const ERROR_TAGS = [
'审题偏差',
'概念不清',
'方案不完整',
'缺少量化',
'条理混乱',
'时间不够',
'答非所问',
'遗漏子问题',
] as const;

export const ESSAY_TOPICS = [
'论系统架构设计中的高可用保障',
'论分布式系统的一致性设计',
'论微服务架构的拆分与治理',
'论系统性能优化的方法与实践',
'论数据架构设计与数据治理',
'论云原生架构的落地实践',
'论系统安全架构设计',
'论架构演进与遗留系统改造',
'论大模型应用中的幻觉治理',
'论检索增强生成（RAG）系统的架构设计',
'论数据湖与湖仓一体架构设计',
'论智能运维（AIOps）体系的构建',
] as const;

/** 论文结构训练模板（自写）。 */
export const ESSAY_TEMPLATES = [
{
key: 'standard',
name: '标准四段式',
sections: [
{ title: '摘要', guide: '300 字内：项目背景、本人角色、核心方案与效果，一段写完。'},
{ title: '项目背景与需求', guide: '业务规模、约束条件、架构要解决的核心问题，带量化指标。'},
{ title: '架构设计与关键决策', guide: '总体架构、关键选型及取舍理由，结合理论说明为什么这样选。'},
{ title: '实施过程与问题处理', guide: '落地步骤、遇到的典型问题、如何定位与解决。'},
{ title: '效果评估与总结', guide: '量化效果（性能/可用性/成本）、不足与改进方向。'},
],
},
{
key: 'problem-driven',
name: '问题驱动式',
sections: [
{ title: '摘要', guide: '先抛核心矛盾，再给解法与结果。'},
{ title: '问题与挑战', guide: '列 2-3 个真实架构难题，说明不用新方案的代价。'},
{ title: '方案设计', guide: '逐个问题对应方案，写清原理与备选方案对比。'},
{ title: '落地与验证', guide: '灰度、压测、监控与回滚，数据证明有效。'},
{ title: '反思', guide: '方案边界、后续演进方向。'},
],
},
] as const;

/**
 * #142 主题级训练 rubric（自编练习自评锚，非官方评分）：独立模块
 * essay-rubrics.ts，此处转出供路由/测试统一引用；ESSAY_TOPICS 本身不变。
 */
export {
  ESSAY_TOPIC_RUBRICS,
  ESSAY_RUBRIC_DISCLAIMER,
  essayRubricForTopic,
  type EssayTopicRubric,
} from './essay-rubrics.js';

/** 字数检测纯函数：按非空白字符计数（中文论文口径）。 */
export function countWords(text: string): number {
return [...text.replace(/\s+/g, '')].length;
}

export function essayWordCheck(abstract: string, body: string) {
const abstractCount = countWords(abstract);
const bodyCount = countWords(body);
return {
abstractCount,
abstractLimit: 300,
abstractOver: abstractCount > 300,
bodyCount,
bodyLimit: 2500,
bodyOver: bodyCount > 2500,
};
}

// ---------------------------------------------------------------- 模拟考

interface SimRow {
id: number;
user_id: number;
subject: Subject;
status: string;
score: number | null;
max_score: number;
correct_count: number | null;
question_count: number;
degraded_reason: string | null;
title: string;
started_at: string;
duration_minutes: number | null;
submitted_at: string | null;
}

interface ItemRow {
id: number;
simulation_id: number;
position: number;
kind: 'choice' | 'case' | 'essay';
question_id: number | null;
case_id: number | null;
prompt_snapshot: string;
options_json: string;
answer_json: string;
explanation: string;
selected_json: string;
answer_text: string;
self_score: number | null;
score: number | null;
max_score: number;
correct: number | null;
}

export interface ExamError {
error: string;
status: number;
}

function simView(db: Db, sim: SimRow) {
const items = db
.prepare('SELECT * FROM simulation_items WHERE simulation_id =? ORDER BY position')
.all(sim.id) as unknown as ItemRow[];
const submitted = sim.status === 'submitted';
return {
id: sim.id,
subject: sim.subject,
subjectLabel: SUBJECT_LABELS[sim.subject],
title: sim.title,
status: sim.status,
score: sim.score,
maxScore: sim.max_score,
correctCount: sim.correct_count,
questionCount: sim.question_count,
degradedReason: sim.degraded_reason,
startedAt: sim.started_at,
durationMinutes: sim.duration_minutes,
serverNowMs: Date.now(),
submittedAt: sim.submitted_at,
items: items.map((item) => ({
id: item.id,
position: item.position,
kind: item.kind,
questionId: item.question_id,
caseId: item.case_id,
prompt: item.prompt_snapshot,
options: JSON.parse(item.options_json) as string[],
selected: JSON.parse(item.selected_json) as string[],
answerText: item.answer_text,
selfScore: item.self_score,
maxScore: item.max_score,
// 答案/解析/参考要点交卷后才揭示。
...(submitted
? {
answer: JSON.parse(item.answer_json) as string[],
explanation: item.explanation,
score: item.score,
correct: item.correct === null? null: item.correct === 1,
}
: {}),
})),
};
}

function getOwnedSimulation(db: Db, userId: number, id: number): SimRow | null {
const row = db
.prepare('SELECT * FROM simulations WHERE id =? AND user_id =?')
.get(id, userId) as unknown as SimRow | undefined;
return row?? null;
}

/**
* 开考：按科目组卷并把题目快照绑定落库。
* 综合知识 75 题按知识域配额抽 approved 题，题量不足明确降级；
* 案例抽 3 道 approved 案例材料；论文绑定 1 个题目。
*/
export function activeSimulation(db: Db, userId: number) {
  const row = db.prepare(
    "SELECT * FROM simulations WHERE user_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1",
  ).get(userId) as unknown as SimRow | undefined;
  return row ? simView(db, row) : null;
}
export function abandonSimulation(db: Db, userId: number, simId: number):
  { ok: true } | ExamError {
  const sim = getOwnedSimulation(db, userId, simId);
  if (!sim) return { error: 'not_found', status: 404 };
  if (sim.status !== 'in_progress') return { error: 'already_submitted', status: 409 };
  db.prepare("UPDATE simulations SET status = 'abandoned' WHERE id = ? AND user_id = ?")
    .run(simId, userId);
  return { ok: true };
}
export function startSimulation(
db: Db,
userId: number,
subject: Subject,
options: { essayTopic?: string; durationMinutes?: number} = {},
) {
  // 旧客户端不传时长，不能猜测其本机配置；新客户端在开考时一次性提交。
  const duration = options.durationMinutes ?? null;
  if (duration !== null && (!Number.isInteger(duration) || duration < 1 || duration > 600)) {
    return { error: 'invalid_duration', status: 400 } as never;
  }
  const active = activeSimulation(db, userId);
  if (active) return { error: 'simulation_in_progress', status: 409, simulation: active } as never;
const run = db.transaction(() => {
let degradedReason: string | null = null;
const info = db
.prepare(
`INSERT INTO simulations (user_id, subject, title, duration_minutes) VALUES (?,?,?,?)`,
)
.run(userId, subject, `${SUBJECT_LABELS[subject]}全真模拟`, duration);
const simId = Number(info.lastInsertRowid);
const insertItem = db.prepare(
`INSERT INTO simulation_items
(simulation_id, position, kind, question_id, case_id, prompt_snapshot,
options_json, answer_json, explanation, max_score)
VALUES (?,?,?,?,?,?,?,?,?,?)`,
);
let position = 0;

if (subject === 'comprehensive') {
const domainRows = db
.prepare(
`SELECT d.slug,
(SELECT COUNT(*) FROM questions q
JOIN knowledge_points kp ON kp.id = q.kp_id
WHERE kp.domain_id = d.id AND q.review_status = 'approved' AND q.retired = 0
AND q.subject = 'comprehensive') AS available
FROM knowledge_domains d ORDER BY d.sort_order`,
)
.all() as { slug: string; available: number}[];
const quota = allocateQuota(
domainRows.map((d) => ({
slug: d.slug,
available: d.available,
weight: DOMAIN_WEIGHTS[d.slug]?? 5,
})),
COMPREHENSIVE_QUESTIONS,
);
const picked: Record<string, unknown>[] = [];
const pickedIds = new Set<number>();
for (const [slug, count] of quota) {
if (count <= 0) continue;
const rows = db
.prepare(
`SELECT q.* FROM questions q
JOIN knowledge_points kp ON kp.id = q.kp_id
JOIN knowledge_domains d ON d.id = kp.domain_id
WHERE d.slug =? AND q.review_status = 'approved' AND q.retired = 0
AND q.subject = 'comprehensive'
ORDER BY RANDOM() LIMIT?`,
)
.all(slug, count) as Record<string, unknown>[];
for (const row of rows) {
picked.push(row);
pickedIds.add(row.id as number);
}
}
// 无知识点归属或配额外余量补足（仍只用 approved 题）。
if (picked.length < COMPREHENSIVE_QUESTIONS) {
const extra = db
.prepare(
`SELECT * FROM questions
WHERE review_status = 'approved' AND retired = 0 AND subject = 'comprehensive'
ORDER BY RANDOM() LIMIT?`,
)
.all(COMPREHENSIVE_QUESTIONS) as Record<string, unknown>[];
for (const row of extra) {
if (picked.length >= COMPREHENSIVE_QUESTIONS) break;
if (pickedIds.has(row.id as number)) continue;
picked.push(row);
pickedIds.add(row.id as number);
}
}
if (picked.length < COMPREHENSIVE_QUESTIONS) {
degradedReason = `已审核综合知识题仅 ${picked.length} 道，不足 ${COMPREHENSIVE_QUESTIONS} 道，本卷按 ${picked.length} 道降级组卷，满分按题量计。导入并审核更多题目后可组满卷。`;
}
for (const row of picked) {
insertItem.run(
simId, ++position, 'choice', row.id, null, row.stem,
row.options_json, row.answer_json, row.explanation, 1,
);
}
} else if (subject === 'case') {
const cases = db
.prepare(
`SELECT * FROM case_materials WHERE review_status = 'approved'
ORDER BY RANDOM() LIMIT?`,
)
.all(CASE_QUESTIONS) as Record<string, unknown>[];
if (cases.length < CASE_QUESTIONS) {
degradedReason = `已审核案例材料仅 ${cases.length} 道，不足 ${CASE_QUESTIONS} 道，本卷降级。`;
}
for (const cs of cases) {
const subQuestions = JSON.parse(cs.questions_json as string) as {
prompt: string; reference: string; points: number;
}[];
const prompt = `\n${cs.scenario_md}\n\n` +
subQuestions.map((q, i) => `问题${i + 1}（${q.points}分）：${q.prompt}`).join('\n');
const reference = subQuestions
.map((q, i) => `问题${i + 1}参考要点：${q.reference}`)
.join('\n');
insertItem.run(
simId, ++position, 'case', null, cs.id, prompt,
'[]', '[]', reference, CASE_POINTS_EACH,
);
}
} else {
const topic =
options.essayTopic && (ESSAY_TOPICS as readonly string[]).includes(options.essayTopic)
? options.essayTopic
: ESSAY_TOPICS[Math.floor(Math.random() * ESSAY_TOPICS.length)];
insertItem.run(
simId, ++position, 'essay', null, null,
`${topic}\n\n要求：摘要不超过 300 字，正文不超过 2500 字。结合你参与过的项目，论述架构设计过程、关键决策与效果。`,
'[]', '[]',
'参考结构：摘要—项目背景与需求—架构设计与关键决策—实施过程与问题处理—效果评估与总结。评分关注：切题、理论结合实践、量化效果、条理。',
MAX_SCORE,
);
}

db.prepare(
`UPDATE simulations SET question_count =?, max_score =?, degraded_reason =?
WHERE id =?`,
).run(
position,
subject === 'comprehensive'? position: MAX_SCORE,
degradedReason,
simId,
);
return simId;
});
const simId = run();
return simView(db, getOwnedSimulation(db, userId, simId)!);
}

export interface AnswerInput {
itemId: number;
selected?: string[];
answerText?: string;
selfScore?: number;
}

/**
* 校验并保存作答（草稿或交卷共用）。
* 拒绝：重复题、非本卷题（越权）、题型字段不匹配、非法选项、自评分超上限。
*/
function validateAndSaveAnswers(
db: Db,
sim: SimRow,
answers: AnswerInput[],
): ExamError | null {
const seen = new Set<number>();
for (const a of answers) {
if (seen.has(a.itemId)) return { error: 'duplicate_item', status: 400};
seen.add(a.itemId);
}
const items = db
.prepare('SELECT * FROM simulation_items WHERE simulation_id =?')
.all(sim.id) as unknown as ItemRow[];
const byId = new Map(items.map((i) => [i.id, i]));
for (const a of answers) {
const item = byId.get(a.itemId);
if (!item) return { error: 'item_not_in_paper', status: 400};
if (item.kind === 'choice') {
if (a.answerText!== undefined && a.answerText!== '') {
return { error: 'kind_mismatch', status: 400};
}
const options = JSON.parse(item.options_json) as string[];
const selected = a.selected?? [];
const letters = options.map((_, i) => String.fromCharCode(65 + i));
if (selected.some((s) =>!letters.includes(s.trim().toUpperCase()))) {
return { error: 'invalid_option', status: 400};
}
if (new Set(selected.map((s) => s.toUpperCase())).size!== selected.length) {
return { error: 'duplicate_option', status: 400};
}
} else {
if (a.selected!== undefined && a.selected.length > 0) {
return { error: 'kind_mismatch', status: 400};
}
if (
a.selfScore!== undefined &&
(!Number.isFinite(a.selfScore) || a.selfScore < 0 || a.selfScore > item.max_score)
) {
return { error: 'self_score_out_of_range', status: 400};
}
}
}
const update = db.prepare(
`UPDATE simulation_items
SET selected_json =?, answer_text =?, self_score =?
WHERE id =? AND simulation_id =?`,
);
for (const a of answers) {
const item = byId.get(a.itemId)!;
update.run(
JSON.stringify((a.selected?? []).map((s) => s.trim().toUpperCase())),
(a.answerText?? item.answer_text).slice(0, 20000),
a.selfScore?? item.self_score,
a.itemId,
sim.id,
);
}
return null;
}

/** 分段提交草稿：只能改自己的进行中试卷。 */
export function saveSimulationAnswers(
db: Db,
userId: number,
simId: number,
answers: AnswerInput[],
): { ok: true; view: ReturnType<typeof simView>} | ExamError {
const sim = getOwnedSimulation(db, userId, simId);
if (!sim) return { error: 'not_found', status: 404};
if (sim.status!== 'in_progress') return { error: 'already_submitted', status: 409};
const err = db.transaction(() => validateAndSaveAnswers(db, sim, answers))();
if (err) return err;
return { ok: true, view: simView(db, sim)};
}

/**
* 交卷：服务端判分并封顶，重复交卷拒绝。
* 综合按绑定快照答案判分；案例/论文按自评分逐题封顶；
* 选择题答题记录落 attempts（source=simulation）。
*/
export function submitSimulation(
db: Db,
userId: number,
simId: number,
answers: AnswerInput[] = [],
auto = false,
): { ok: true; view: ReturnType<typeof simView>} | ExamError {
const sim = getOwnedSimulation(db, userId, simId);
if (!sim) return { error: 'not_found', status: 404};
if (sim.status!== 'in_progress') return { error: 'already_submitted', status: 409};

// 新客户端自动交卷必须有可信快照且服务端时间已到。旧客户端手动接口保持兼容。
if (auto) {
  if (sim.duration_minutes === null) return { error: 'timer_unavailable', status: 409 };
  const deadline = db.prepare(`SELECT CAST(strftime('%s', started_at, '+' || duration_minutes || ' minutes') AS INTEGER) AS ts
    FROM simulations WHERE id = ?`).get(simId) as { ts: number | null };
  if (deadline.ts === null) return { error: 'timer_unavailable', status: 409 };
  if (Date.now() < deadline.ts * 1000) return { error: 'timer_not_expired', status: 409 };
}
const run = db.transaction((): ExamError | null => {
if (answers.length > 0) {
const err = validateAndSaveAnswers(db, sim, answers);
if (err) return err;
}
const items = db
.prepare('SELECT * FROM simulation_items WHERE simulation_id =? ORDER BY position')
.all(sim.id) as unknown as ItemRow[];
let total = 0;
let correctCount = 0;
const updateItem = db.prepare(
'UPDATE simulation_items SET score =?, correct =? WHERE id =?',
);
for (const item of items) {
if (item.kind === 'choice') {
const selected = JSON.parse(item.selected_json) as string[];
const answer = JSON.parse(item.answer_json) as string[];
const correct = selected.length > 0 && gradeAnswer(selected, answer);
const score = correct? item.max_score: 0;
if (correct) correctCount += 1;
total += score;
updateItem.run(score, correct? 1: 0, item.id);
if (item.question_id && selected.length > 0) {
// 按原快照计卷面分，但升级后停用的题不再写入学习数据。
const qrow = db.prepare('SELECT * FROM questions WHERE id = ? AND retired = 0').get(item.question_id) as any;
if (qrow) {
db.prepare(
`INSERT INTO attempts (user_id, question_id, selected_json, correct, source)
VALUES (?,?,?,?, 'simulation')`,
).run(userId, item.question_id, item.selected_json, correct? 1: 0);
  updateMastery(db, userId, qrow.kp_id, correct);
  if (!correct) enqueueWrongQuestion(db, userId, qrow);
}
}
} else {
const score = Math.max(0, Math.min(item.max_score, item.self_score?? 0));
total += score;
updateItem.run(score, null, item.id);
}
}
total = Math.min(sim.max_score, MAX_SCORE, total);
const updated = db
.prepare(
`UPDATE simulations
SET status = 'submitted', score =?, correct_count =?,
submitted_at = datetime('now')
WHERE id =? AND user_id =? AND status = 'in_progress'`,
)
.run(total, sim.subject === 'comprehensive'? correctCount: null, sim.id, userId);
if (updated.changes === 0) return { error: 'already_submitted', status: 409};
return null;
});
const err = run();
if (err) return err;
return { ok: true, view: simView(db, getOwnedSimulation(db, userId, simId)!)};
}

export function getSimulation(db: Db, userId: number, simId: number) {
const sim = getOwnedSimulation(db, userId, simId);
return sim? simView(db, sim): null;
}

export function listSimulations(db: Db, userId: number) {
const rows = db
.prepare(
`SELECT id, subject, title, status, score, max_score, correct_count,
question_count, degraded_reason, started_at, submitted_at, duration_minutes
FROM simulations WHERE user_id =? ORDER BY id DESC LIMIT 50`,
)
.all(userId) as Record<string, unknown>[];
return rows.map((r) => ({
id: r.id,
subject: r.subject,
subjectLabel: SUBJECT_LABELS[r.subject as Subject],
title: r.title,
status: r.status,
score: r.score,
maxScore: r.max_score,
correctCount: r.correct_count,
questionCount: r.question_count,
degradedReason: r.degraded_reason,
startedAt: r.started_at,
durationMinutes: r.duration_minutes,
submittedAt: r.submitted_at,
}));
}

// ---------------------------------------------------------------- 案例演练

export function listCases(db: Db, userId: number) {
const rows = db
.prepare(
`SELECT c.id, c.title, c.scenario_md, c.questions_json, c.provenance,
kp.name AS kp_name,
(SELECT COUNT(*) FROM case_drills d
WHERE d.case_id = c.id AND d.user_id = @userId AND d.self_reviewed = 1) AS my_drills,
(SELECT MAX(d.self_score) FROM case_drills d
WHERE d.case_id = c.id AND d.user_id = @userId AND d.self_reviewed = 1) AS my_best
FROM case_materials c
LEFT JOIN knowledge_points kp ON kp.id = c.kp_id
WHERE c.review_status = 'approved'
ORDER BY c.id`,
)
.all({ userId}) as Record<string, unknown>[];
return rows.map((r) => {
const subQuestions = JSON.parse(r.questions_json as string) as {
prompt: string; points: number;
}[];
return {
id: r.id,
title: r.title,
scenario: r.scenario_md,
kpName: r.kp_name,
provenance: r.provenance,
// 演练前不下发参考要点，提交自评后揭示。
questions: subQuestions.map((q) => ({ prompt: q.prompt, points: q.points})),
maxScore: subQuestions.reduce((s, q) => s + q.points, 0),
myDrills: r.my_drills,
myBest: r.my_best,
};
});
}

export function submitCaseDrill(
db: Db,
userId: number,
input: {
caseId: number;
answers: string[];
// #112 两阶段：不带 selfScore = 先提交作答、未自评；带分 = 旧客户端一次提交。
selfScore?: number;
errorTags?: string[];
note?: string;
},
): { ok: true; drillId: number; maxScore: number; reference: string[]; selfReviewed: boolean} | ExamError {
const cs = db
.prepare("SELECT * FROM case_materials WHERE id =? AND review_status = 'approved'")
.get(input.caseId) as Record<string, unknown> | undefined;
if (!cs) return { error: 'not_found', status: 404};
const subQuestions = JSON.parse(cs.questions_json as string) as {
prompt: string; reference: string; points: number;
}[];
const maxScore = subQuestions.reduce((s, q) => s + q.points, 0);
const selfReviewed = input.selfScore !== undefined;
if (selfReviewed && (!Number.isFinite(input.selfScore) || input.selfScore! < 0 || input.selfScore! > maxScore)) {
return { error: 'self_score_out_of_range', status: 400};
}
const rawTags = input.errorTags ?? [];
const tags = [...new Set(rawTags)].filter((t) =>
(ERROR_TAGS as readonly string[]).includes(t),
);
if (tags.length!== new Set(rawTags).size) {
return { error: 'invalid_error_tag', status: 400};
}
const info = db
.prepare(
`INSERT INTO case_drills
(user_id, case_id, answers_json, self_score, max_score, error_tags_json, note, self_reviewed)
VALUES (?,?,?,?,?,?,?,?)`,
)
.run(
userId,
input.caseId,
JSON.stringify(input.answers.map((a) => a.slice(0, 8000))),
selfReviewed ? input.selfScore : 0,
maxScore,
JSON.stringify(selfReviewed ? tags : []),
(input.note?? '').slice(0, 1000),
selfReviewed ? 1 : 0,
);
return {
ok: true,
drillId: Number(info.lastInsertRowid),
maxScore,
reference: subQuestions.map((q) => q.reference),
selfReviewed,
};
}

/** 案例自评汇总：次数、平均得分率、错因分布（按用户隔离）。 */
export function caseDrillSummary(db: Db, userId: number) {
const rows = db
.prepare(
`SELECT d.*, c.title AS case_title FROM case_drills d
JOIN case_materials c ON c.id = d.case_id
WHERE d.user_id =? AND d.self_reviewed = 1 ORDER BY d.id DESC`,
)
.all(userId) as Record<string, unknown>[];
const tagCounts = new Map<string, number>();
let scoreSum = 0;
let maxSum = 0;
for (const r of rows) {
scoreSum += r.self_score as number;
maxSum += r.max_score as number;
for (const tag of JSON.parse(r.error_tags_json as string) as string[]) {
tagCounts.set(tag, (tagCounts.get(tag)?? 0) + 1);
}
}
return {
totalDrills: rows.length,
averageScoreRate: maxSum > 0? scoreSum / maxSum: null,
errorTags: [...tagCounts.entries()]
.map(([tag, count]) => ({ tag, count}))
.sort((a, b) => b.count - a.count),
recent: rows.slice(0, 10).map((r) => ({
id: r.id,
caseId: r.case_id,
caseTitle: r.case_title,
selfScore: r.self_score,
maxScore: r.max_score,
errorTags: JSON.parse(r.error_tags_json as string) as string[],
note: r.note,
createdAt: r.created_at,
})),
};
}

/**
 * #112 两阶段第二步：为未自评演练保存自评与漏点标签。
 * 仅本人、仅未自评记录可写；已自评再写 409 不覆盖，他人记录 404。
 */
export function selfReviewCaseDrill(
db: Db,
userId: number,
drillId: number,
input: { selfScore: number; errorTags?: string[]},
): { ok: true; drillId: number} | ExamError {
const drill = db
.prepare('SELECT * FROM case_drills WHERE id =? AND user_id =?')
.get(drillId, userId) as Record<string, unknown> | undefined;
if (!drill) return { error: 'not_found', status: 404};
if (drill.self_reviewed === 1) return { error: 'already_self_reviewed', status: 409};
const maxScore = drill.max_score as number;
if (!Number.isFinite(input.selfScore) || input.selfScore < 0 || input.selfScore > maxScore) {
return { error: 'self_score_out_of_range', status: 400};
}
const rawTags = input.errorTags ?? [];
const tags = [...new Set(rawTags)].filter((t) =>
(ERROR_TAGS as readonly string[]).includes(t),
);
if (tags.length!== new Set(rawTags).size) {
return { error: 'invalid_error_tag', status: 400};
}
const updated = db
.prepare(
`UPDATE case_drills SET self_score =?, error_tags_json =?, self_reviewed = 1
WHERE id =? AND user_id =? AND self_reviewed = 0`,
)
.run(input.selfScore, JSON.stringify(tags), drillId, userId);
if (updated.changes === 0) return { error: 'already_self_reviewed', status: 409};
return { ok: true, drillId};
}

// ---------------------------------------------------------------- 论文

export interface ProjectCardInput {
title: string;
industry?: string;
scale?: string;
role?: string;
techStack?: string;
highlights?: string;
challenges?: string;
metrics?: string;
}

function projectCardView(r: Record<string, unknown>) {
return {
id: r.id,
title: r.title,
industry: r.industry,
scale: r.scale,
role: r.role,
techStack: r.tech_stack,
highlights: r.highlights,
challenges: r.challenges,
metrics: r.metrics,
createdAt: r.created_at,
updatedAt: r.updated_at,
};
}

export function listProjectCards(db: Db, userId: number) {
const rows = db
.prepare('SELECT * FROM project_cards WHERE user_id =? ORDER BY updated_at DESC, id DESC')
.all(userId) as Record<string, unknown>[];
return rows.map(projectCardView);
}

export function createProjectCard(db: Db, userId: number, input: ProjectCardInput) {
const info = db
.prepare(
`INSERT INTO project_cards
(user_id, title, industry, scale, role, tech_stack, highlights, challenges, metrics)
VALUES (?,?,?,?,?,?,?,?,?)`,
)
.run(
userId, input.title.slice(0, 200), input.industry?? '', input.scale?? '',
input.role?? '', input.techStack?? '', input.highlights?? '',
input.challenges?? '', input.metrics?? '',
);
const row = db
.prepare('SELECT * FROM project_cards WHERE id =? AND user_id =?')
.get(Number(info.lastInsertRowid), userId) as Record<string, unknown>;
return projectCardView(row);
}

export function updateProjectCard(
db: Db,
userId: number,
id: number,
input: ProjectCardInput,
) {
const updated = db
.prepare(
`UPDATE project_cards
SET title =?, industry =?, scale =?, role =?, tech_stack =?,
highlights =?, challenges =?, metrics =?, updated_at = datetime('now')
WHERE id =? AND user_id =?`,
)
.run(
input.title.slice(0, 200), input.industry?? '', input.scale?? '',
input.role?? '', input.techStack?? '', input.highlights?? '',
input.challenges?? '', input.metrics?? '', id, userId,
);
if (updated.changes === 0) return null;
const row = db
.prepare('SELECT * FROM project_cards WHERE id =? AND user_id =?')
.get(id, userId) as Record<string, unknown>;
return projectCardView(row);
}

export function deleteProjectCard(db: Db, userId: number, id: number): boolean {
return (
db.prepare('DELETE FROM project_cards WHERE id =? AND user_id =?').run(id, userId)
.changes > 0
);
}

export interface EssayInput {
title: string;
topic?: string;
outline?: string;
abstract?: string;
body?: string;
projectCardId?: number | null;
status?: 'draft' | 'finished';
}

function essayView(db: Db, r: Record<string, unknown>) {
const reviews = db
.prepare(
`SELECT id, kind, score, comment, created_at FROM essay_reviews
WHERE essay_id =? ORDER BY id DESC`,
)
.all(r.id) as Record<string, unknown>[];
return {
id: r.id,
title: r.title,
topic: r.topic,
outline: (r.outline as string | undefined) ?? '',
abstract: r.abstract,
body: r.body,
projectCardId: r.project_card_id,
status: r.status,
wordCheck: essayWordCheck(r.abstract as string, r.body as string),
reviews: reviews.map((v) => ({
id: v.id, kind: v.kind, score: v.score, comment: v.comment, createdAt: v.created_at,
})),
createdAt: r.created_at,
updatedAt: r.updated_at,
};
}

function ownedProjectCardId(db: Db, userId: number, id?: number | null): number | null | undefined {
if (id === undefined || id === null) return null;
const row = db
.prepare('SELECT id FROM project_cards WHERE id =? AND user_id =?')
.get(id, userId);
return row? id: undefined; // undefined 表示越权/不存在
}

export function listEssays(db: Db, userId: number) {
const rows = db
.prepare('SELECT * FROM essays WHERE user_id =? ORDER BY updated_at DESC, id DESC')
.all(userId) as Record<string, unknown>[];
return rows.map((r) => essayView(db, r));
}

export function createEssay(
db: Db,
userId: number,
input: EssayInput,
): { ok: true; essay: ReturnType<typeof essayView>} | ExamError {
const cardId = ownedProjectCardId(db, userId, input.projectCardId);
if (cardId === undefined) return { error: 'project_card_not_found', status: 400};
const info = db
.prepare(
`INSERT INTO essays (user_id, title, topic, outline, abstract, body, project_card_id, status)
VALUES (?,?,?,?,?,?,?,?)`,
)
.run(
userId, input.title.slice(0, 200), input.topic?? '',
(input.outline?? '').slice(0, 8000),
(input.abstract?? '').slice(0, 5000), (input.body?? '').slice(0, 30000),
cardId, input.status?? 'draft',
);
const row = db
.prepare('SELECT * FROM essays WHERE id =? AND user_id =?')
.get(Number(info.lastInsertRowid), userId) as Record<string, unknown>;
return { ok: true, essay: essayView(db, row)};
}

export function updateEssay(
db: Db,
userId: number,
id: number,
input: EssayInput,
): { ok: true; essay: ReturnType<typeof essayView>} | ExamError {
const cardId = ownedProjectCardId(db, userId, input.projectCardId);
if (cardId === undefined) return { error: 'project_card_not_found', status: 400};
const updated = db
.prepare(
`UPDATE essays
SET title =?, topic =?, outline = COALESCE(?, outline), abstract =?, body =?,
project_card_id =?, status =?, updated_at = datetime('now')
WHERE id =? AND user_id =?`,
)
.run(
input.title.slice(0, 200), input.topic?? '',
// 旧客户端不带 outline 保留原值；显式空串才清空。
input.outline === undefined ? null : input.outline.slice(0, 8000),
(input.abstract?? '').slice(0, 5000), (input.body?? '').slice(0, 30000),
cardId, input.status?? 'draft', id, userId,
);
if (updated.changes === 0) return { error: 'not_found', status: 404};
const row = db
.prepare('SELECT * FROM essays WHERE id =? AND user_id =?')
.get(id, userId) as Record<string, unknown>;
return { ok: true, essay: essayView(db, row)};
}

export function deleteEssay(db: Db, userId: number, id: number): boolean {
return db.prepare('DELETE FROM essays WHERE id =? AND user_id =?').run(id, userId).changes > 0;
}

export function addEssaySelfReview(
db: Db,
userId: number,
essayId: number,
input: { score: number; comment?: string},
): { ok: true} | ExamError {
const essay = db
.prepare('SELECT id FROM essays WHERE id =? AND user_id =?')
.get(essayId, userId);
if (!essay) return { error: 'not_found', status: 404};
if (!Number.isFinite(input.score) || input.score < 0 || input.score > MAX_SCORE) {
return { error: 'score_out_of_range', status: 400};
}
db.prepare(
`INSERT INTO essay_reviews (essay_id, user_id, kind, score, comment)
VALUES (?,?, 'self',?,?)`,
).run(essayId, userId, input.score, (input.comment?? '').slice(0, 2000));
return { ok: true};
}

/** @deprecated M3 占位，M5 已由 aiEssayReview 接入真实模型；保留供旧测试引用。 */
export function essayAiReviewPlaceholder(db: Db, userId: number, essayId: number) {
const essay = db
.prepare('SELECT id FROM essays WHERE id =? AND user_id =?')
.get(essayId, userId);
if (!essay) return null;
return {
available: false,
mock: true,
message: 'AI 批改尚未接入（M5），本次未生成批改结果，也未保存任何记录。可先使用自评与结构模板自查。',
};
}

// ---------------------------------------------------------------- 真题卷

export interface PaperSummary {
id: string;
title: string;
subject: string;
examYear: number | null;
examSession: string | null;
questionCount: number;
virtual: boolean;
}

/**
* 真题卷列表：显式 papers + 已导入真题按年份/上下半年自动组卷（虚拟卷）。
* 只统计 approved 且未停用（retired=0）题，与 paperDetail 下发口径一致；无数据时返回空列表（前端空状态）。
* 虚拟卷 id 中 any 表示未标场次（exam_session IS NULL），不是全年卷，详情只含未标场次题。
*/
export function listPapers(db: Db): PaperSummary[] {
const explicit = db
.prepare(
`SELECT p.*, COUNT(q.id) AS question_count
FROM papers p
LEFT JOIN paper_questions pq ON pq.paper_id = p.id
LEFT JOIN questions q ON q.id = pq.question_id
AND q.review_status = 'approved' AND q.retired = 0
GROUP BY p.id ORDER BY p.exam_year DESC, p.id DESC`,
)
.all() as Record<string, unknown>[];
const virtual = db
.prepare(
`SELECT exam_year, exam_session, subject, COUNT(*) AS question_count
FROM questions
WHERE provenance = 'past_exam' AND review_status = 'approved' AND retired = 0
AND exam_year IS NOT NULL
AND id NOT IN (SELECT question_id FROM paper_questions)
GROUP BY exam_year, exam_session, subject
ORDER BY exam_year DESC, exam_session DESC`,
)
.all() as Record<string, unknown>[];
const sessionLabel = (s: unknown) => (s === 'spring'? '上半年': s === 'autumn'? '下半年': '');
return [
...explicit.map((r) => ({
id: String(r.id),
title: r.title as string,
subject: r.subject as string,
examYear: (r.exam_year as number | null)?? null,
examSession: (r.exam_session as string | null)?? null,
questionCount: r.question_count as number,
virtual: false,
})),
...virtual.map((r) => ({
id: `virtual-${r.exam_year}-${r.exam_session?? 'any'}-${r.subject}`,
title: `${r.exam_year}年${sessionLabel(r.exam_session)}${SUBJECT_LABELS[r.subject as Subject]?? ''}真题`,
subject: r.subject as string,
examYear: r.exam_year as number,
examSession: (r.exam_session as string | null)?? null,
questionCount: r.question_count as number,
virtual: true,
})),
];
}

/** 按卷刷题/单题查看：不下发答案，作答走既有判分接口揭示。 */
export function paperDetail(db: Db, userId: number, paperId: string) {
let title = '';
let rows: Record<string, unknown>[] = [];
const select = `
SELECT q.id, q.stem, q.options_json, q.subject, q.qtype, q.provenance,
q.exam_year, q.exam_session, q.image_ref, kp.name AS kp_name,
EXISTS (SELECT 1 FROM bookmarks b
WHERE b.user_id = @userId AND b.question_id = q.id) AS bookmarked
FROM questions q LEFT JOIN knowledge_points kp ON kp.id = q.kp_id`;
if (paperId.startsWith('virtual-')) {
const match = /^virtual-(\d{4})-(spring|autumn|any)-(\w+)$/.exec(paperId);
if (!match) return null;
const [, year, session, subject] = match;
title = `${year}年${session === 'spring'? '上半年': session === 'autumn'? '下半年': ''}真题`;
rows = db
.prepare(
`${select}
WHERE q.provenance = 'past_exam' AND q.review_status = 'approved' AND q.retired = 0
AND q.exam_year = @year AND q.subject = @subject
AND ((@session = 'any' AND q.exam_session IS NULL) OR q.exam_session = @session)
AND q.id NOT IN (SELECT question_id FROM paper_questions)
ORDER BY q.id`,
)
.all({ userId, year: Number(year), session, subject}) as Record<string, unknown>[];
if (rows.length === 0) return null;
} else {
const id = Number(paperId);
if (!Number.isInteger(id)) return null;
const paper = db.prepare('SELECT * FROM papers WHERE id =?').get(id) as
| Record<string, unknown>
| undefined;
if (!paper) return null;
title = paper.title as string;
rows = db
.prepare(
`${select}
JOIN paper_questions pq ON pq.question_id = q.id AND pq.paper_id = @paperId
WHERE q.review_status = 'approved' AND q.retired = 0
ORDER BY pq.position, q.id`,
)
.all({ userId, paperId: id}) as Record<string, unknown>[];
}
return {
id: paperId,
title,
questions: rows.map((r, i) => ({
id: r.id,
position: i + 1,
stem: r.stem,
options: JSON.parse(r.options_json as string) as string[],
subject: r.subject,
qtype: r.qtype,
provenance: r.provenance,
examYear: r.exam_year,
examSession: r.exam_session,
imageRef: r.image_ref,
kpName: r.kp_name,
bookmarked: r.bookmarked === 1,
})),
};
}
