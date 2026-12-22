// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// #119 Harness v2 adversarial fixtures（测试二先行，开发按此实现）。
// 口径唯一来源：#119 产品规格 §1–§7 与附录 A 失败码全集。
// 覆盖 §7 用例 A1–E4：每个反例断言具体失败码，不只断言 ok=false。
// 全部经 check(body, ctx) 纯函数与 collectContext(env, stubFetch) 注入，
// 不打真实网络；HEAD / 评论 ID / token 均为合成值。
// harness 绿 ≠ 验收通过 ≠ 合并授权；本文件不证明独立性或真实执行。

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-ignore scripts 为无类型 .mjs，vitest 转译不做类型检查
import { check, collectContext } from '../scripts/harness-check.mjs';

const HEAD = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OLD_HEAD = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const NEW_HEAD = 'cccccccccccccccccccccccccccccccccccccccc';
const REPO = 'itransform/arch-lab';
const PR = 999;
const TASK = 119;
const TOKEN = 'stub-token-must-never-appear-in-messages';
const ID1 = 1111111111;
const ID2 = 2222222222;
const ID3 = 3333333333;

const TITLES = [
  '1. 关联任务与范围',
  '2. HEAD',
  '3. 差异范围',
  '4. 验收项证据',
  '5. 开发自测',
  '6. 独立测试与未验证',
  '7. 回退',
  '8. 可流转至（下一负责方）',
];

const permalink = (id: number, pr = PR, repo = REPO) =>
  `https://github.com/${repo}/pull/${pr}#issuecomment-${id}`;
const issueUrl = (pr = PR) => `https://api.github.com/repos/${REPO}/issues/${pr}`;

// ---------- 回执评论构造（规格 §4 固定结构） ----------

type Opts = Record<string, any>;

function testComment(role = '测试一', o: Opts = {}): string {
  const lines: (string | null)[] = [
    o.header === null
      ? null
      : `[${o.headerRole ?? role}回执] 任务:#${o.task ?? TASK}|HEAD=${o.head ?? HEAD}|结论:${o.conclusion ?? '通过'}|阻塞问题:${o.blocking ?? '0'}`,
    o.scope === null ? null : `范围:${o.scope ?? '本批全部变更文件与对应单测用例逐项核对'}`,
    o.method === null
      ? null
      : `方法:${o.method ?? '命令:npm test tests/harness-check-v2.test.ts|结果:全部 88 个用例通过'}`,
    o.expected === null ? null : `预期:${o.expected ?? '固定回执齐全时检查整体通过'}`,
    o.actual === null ? null : `实际:${o.actual ?? '送检结果与逐项核对记录完全一致'}`,
    o.evidence === null ? null : `证据:${o.evidence ?? 'tests/harness-check-v2.test.ts 输出 88/88'}`,
    ...(o.unverified ?? ['未验证:无']),
    o.next === null ? null : `下一步:${o.next ?? '产品验收后交 Codex 复核当前版本'}`,
    ...(o.extra ?? []),
  ];
  return lines.filter((l): l is string => l !== null).join('\n');
}

function productComment(o: Opts = {}): string {
  const items = o.items ?? [
    '验收项1:固定回执门禁逐项核对完整无缺项|证据:tests/harness-check-v2.test.ts 88/88|结果:通过',
    '验收项2:草稿只警告与正式严格两种模式|证据:本评论所指运行记录 2 段|结果:通过',
  ];
  const lines: (string | null)[] = [
    o.header === null
      ? null
      : `[${o.headerRole ?? '产品验收'}回执] 任务:#${o.task ?? TASK}|HEAD=${o.head ?? HEAD}|结论:${o.conclusion ?? '通过'}|阻塞问题:${o.blocking ?? '0'}`,
    ...items,
    ...(o.unverified ?? ['未验证:无']),
    o.final === null ? null : `最终结论:${o.final ?? '通过'}`,
    o.next === null ? null : `下一步:${o.next ?? '交 Codex 对当前版本做最终验收'}`,
    ...(o.extra ?? []),
  ];
  return lines.filter((l): l is string => l !== null).join('\n');
}

function commentEntry(id: number, body: string, o: Opts = {}) {
  return {
    id: o.id ?? id,
    htmlUrl: o.htmlUrl ?? permalink(id),
    issueUrl: o.issueUrl ?? issueUrl(),
    body,
  };
}

// ---------- 字段 6 构造（规格 §2 固定行） ----------

function receiptLine(role: string, o: Opts = {}): string {
  const id = o.id ?? (role === '测试一' ? ID1 : role === '测试二' ? ID2 : ID3);
  return `${role}:结论${o.conclusion ?? '通过'}|HEAD=${o.head ?? HEAD}|回执=${o.permalink ?? permalink(id)}`;
}

function field6(o: Opts = {}): string {
  if (typeof o.raw === 'string') return o.raw;
  const lines: (string | null)[] = [
    o.risk === null ? null : (o.risk ?? '风险等级:高风险|类别:草稿状态'),
    o.implementer === null ? null : `实现者:${o.implementer ?? '开发一'}`,
    o.test1 === null ? null : (o.test1 ?? receiptLine('测试一', o.test1Opts)),
    o.test2 === null ? null : (o.test2 ?? receiptLine('测试二', o.test2Opts)),
    o.product === null ? null : (o.product ?? receiptLine('产品验收', o.productOpts)),
    o.blocking === null ? null : (o.blocking ?? '阻塞问题:0'),
    ...(o.unverified ?? ['未验证:无']),
    ...(o.extra ?? []),
  ];
  const kept = lines.filter((l): l is string => l !== null);
  if (o.swapTest12) {
    const i = kept.findIndex((l) => l.startsWith('测试一:'));
    const j = kept.findIndex((l) => l.startsWith('测试二:'));
    [kept[i], kept[j]] = [kept[j], kept[i]];
  }
  return kept.join('\n');
}

const LOW = { risk: '风险等级:低风险|类别:无', test2: '测试二:不适用|理由:低风险' };
const DOC = { risk: '风险等级:纯文档|类别:无', test2: '测试二:不适用|理由:纯文档' };

// ---------- PR 正文构造（字段 1/3/4/5 默认无风险关键词命中） ----------

function ownerLine(o: Opts = {}): string {
  return `任务:#${o.task ?? TASK}|唯一实现者:${o.impl ?? '开发一'}|现有在途PR:${o.inflight ?? '无'}`;
}

function makeBody(o: Opts = {}): string {
  const fields: Record<number, string> = {
    1:
      o.field1 ??
      `${ownerLine(o.owner)}\n#119 固定回执门禁与唯一任务归属，八字段结构保持不变；非目标：不改业务页面与题库内容，依赖无。`,
    2: o.field2 ?? `HEAD: ${o.head ?? HEAD}`,
    3:
      o.field3 ??
      '3 文件：scripts/harness-check.mjs、tests/harness-check-v2.test.ts、docs/pr-checklist.md，只改检查脚本与对应单测和清单文案。',
    4:
      o.field4 ??
      '草稿状态下缺回执送检 → 预期只警告不失败，实际警告清单逐项列出 6 项，证据 tests/harness-check-v2.test.ts 草稿例输出。',
    5: o.field5 ?? '本地 npm test tests/harness-check-v2.test.ts 结果 88/88，typecheck 通过，退出码 0。',
    6: o.field6 ?? field6(o.f6),
    7: o.field7 ?? '无数据/schema 变更；revert 本 PR 即恢复旧检查，历史数据未动。',
    8: o.field8 ?? 'Codex 对当前 HEAD 验收定版，核对回执链接后给结论。',
  };
  return TITLES.map((t, i) => i + 1)
    .filter((n) => !(o.omit ?? []).includes(n))
    .map((n) => `## ${TITLES[n - 1]}\n\n${fields[n]}\n`)
    .join('\n');
}

// 低风险正文：字段 4 不得含高风险关键词（默认字段 4 含「草稿状态」）。
const LOW_FIELD4 =
  '示例页文案核对 → 预期标题显示新文案共 12 字，实际标题显示新文案且计数 12，证据 tests/example.test.ts 首例输出。';
const lowBody = (o: Opts = {}) => makeBody({ field4: LOW_FIELD4, f6: LOW, ...o });

// ---------- ctx 构造（规格 §5.5 注入契约） ----------

function makeCtx(o: Opts = {}): any {
  const commentsById: Record<number, any> = {
    [ID1]: commentEntry(ID1, o.test1Comment ?? testComment('测试一', o.test1CommentOpts)),
    [ID2]: commentEntry(ID2, o.test2Comment ?? testComment('测试二', o.test2CommentOpts)),
    [ID3]: commentEntry(ID3, o.productComment ?? productComment(o.productCommentOpts)),
    ...(o.comments ?? {}),
  };
  for (const id of o.dropComments ?? []) delete commentsById[id];
  return {
    headSha: o.headSha ?? HEAD,
    draft: o.draft ?? false,
    repo: o.repo ?? REPO,
    prNumber: o.prNumber ?? PR,
    issue:
      o.issue !== undefined
        ? o.issue
        : {
            number: o.issueNumber ?? TASK,
            state: o.issueState ?? 'open',
            body: o.issueBody ?? `任务:#${TASK}|唯一实现者:${o.issueImpl ?? '开发一'}\n任务说明正文。`,
            isPullRequest: o.isPullRequest ?? false,
          },
    openPulls: o.openPulls ?? [],
    changedFiles: o.changedFiles ?? ['scripts/harness-check.mjs', 'tests/harness-check-v2.test.ts'],
    commentsById: o.commentsById ?? commentsById,
    apiFailures: o.apiFailures ?? [],
  };
}

const codes = (r: any): string[] => r.failures.map((f: any) => f.code);
function expectPass(r: any) {
  expect(r.failures).toEqual([]);
  expect(r.ok).toBe(true);
}
function expectCodes(r: any, ...expected: string[]) {
  expect(r.ok).toBe(false);
  for (const c of expected) expect(codes(r)).toContain(c);
}
function expectNoCodes(r: any, ...absent: string[]) {
  for (const c of absent) expect(codes(r)).not.toContain(c);
}
const run = (body: string, ctx: any = makeCtx()) => check(body, ctx);

// ---------- A. 历史正文回归 ----------

// A1/A2 原文：2026-12-22 经 GitHub 只读回读 itransform/arch-lab PR #115 / #118
// 正文逐字存入（verbatim 字符串常量，禁止改写）；抓取时 HEAD 分别为
// 521e1806d02c10fa63096aacfed8ec229b34243a / 6a13b77863ee46f490ce569bd695fa74972ad08d。
// 两者字段 6 均明写「独立测试未验」+ 理由/影响/补验，旧 OR 逻辑放行，v2 必红。
const PR115_HEAD = '521e1806d02c10fa63096aacfed8ec229b34243a';
const PR118_HEAD = '6a13b77863ee46f490ce569bd695fa74972ad08d';
const PR115_BODY = "## 1. 关联任务与范围\n\n关联 #107（关联 #79）。目标：修复三科备考中案例/论文推荐按钮误跳综合选择题、通用掌握度冒充本科目薄弱。综合维持高频×薄弱知识点选择题跳转；案例页推荐真实已审核案例（未练优先、实际记录注明非官方分数、样本不足标示），点卡同页打开对应 id 案例专项演练；论文页用已有主题与个人稿件推荐建稿/续写定位写作区，不展示假百分比；保留的全站补强明确标注综合知识基础补强（选择题），防遗忘明确全站/综合知识口径；案例与论文草稿切换前确认，不静默覆盖。非目标：不改题库与审核状态、不改预测计分与模拟考、不新增题目、不重构三科整页、不做内容审题专项。本轮整批回应 Codex 14:22 三项退回与独立测试退回 2 项 P2：论文保存晚响应丢输入/重复建稿、案例提交与 AI 晚回执串案例、旧 openRequest 跨挂载重放、加载失败文案误导与 refresh 未捕获异常。\n\n## 2. HEAD\n\nHEAD: 521e1806d02c10fa63096aacfed8ec229b34243a\n基线 main: c0f141a7c9acd6029137a59bce6cadfbb7c124a4\n旧退回提交：691ddfa562c0f6557f4411d153507a432fcc16a4\n\n## 3. 差异范围\n\n5 文件：web/src/App.tsx（SubjectPrep 分科推荐与口径标注、打开请求状态提升与按 nonce 精确消费清空、离开科目/换账号/登出清空、案例推荐失败文案改属实）、web/src/ExamViews.tsx（CaseView/EssayView 接收并消费打开请求、草稿确认、定位滚动、保存后刷新推荐、论文保存防重复与晚响应只补 id、案例提交/AI 代次守卫、Case/Essay refresh 捕获异常与失败态区别空态）、web/src/subjectPrep.ts（新增推荐排序与草稿判定纯函数）、web/src/styles.css（推荐卡一列网格）、tests/subject-prep-107.test.ts（22 个用例）。无服务端、题库、迁移与依赖变更。\n\n## 4. 验收项证据\n\n- 综合回归：操作合成账号进入综合知识点击高频×薄弱知识点，预期跳选择题对应知识点，实际 hash 变为 #/practice，证据为本地浏览器点击脚本记录与 general-1366 截图，独立测试正常路径 27/27 亦复核通过。\n- 案例推荐：操作进入案例分析点击推荐卡，预期 hash 保持案例科目且打开该案例，实际 hash 为 #/subjects/case 且打开对应案例作答区，证据为点击脚本记录与 case-1366、case-open-1366 截图及独立测试复核；推荐标示未练与样本不足，已练记录显示已练次数与最高自评并注明非官方分数。\n- 论文推荐：操作进入论文点击按主题建稿，预期定位论文写作区建稿，实际 hash 保持 #/subjects/essay 且提示已按主题建稿，证据为点击脚本记录与 essay-1366、essay-open-1366 截图及独立测试复核；页面明示不展示综合知识百分比冒充论文薄弱度。\n- 空态：操作拦截接口返回空案例与空主题稿件，预期明确空态且不伪造推荐不跳转，实际显示暂无可练的已审核案例与暂无论文主题与稿件，证据为 case-empty-1366、essay-empty-1366 截图与独立测试复核。\n- 草稿保护：操作案例作答中点击另一推荐卡、论文正文未保存时点击另一推荐，预期弹出确认且取消后草稿保留，实际两处均弹未提交或未保存草稿确认，取消后草稿原文保留，证据为点击脚本记录与 case-draft-dialog-1366 截图及独立测试复核。\n- 口径标注：预期全站补强与防遗忘一眼可识别为综合选择题口径，实际案例页显示综合知识基础补强（选择题）与不是案例/论文薄弱度说明、防遗忘（全站/综合知识）与综合知识变式复测（选择题），证据为 case-1920 截图。\n- 退回 1 论文保存：预期延迟 POST 期间追加输入不丢、重复点击不建两份、切换后晚响应不覆盖，实际实现为保存快照 baseline、响应只补 id 合并当前表单、essaySavingRef 防重复、保存中拦截切换、代次守卫晚响应，证据为 tests/subject-prep-107.test.ts 静态守卫用例，浏览器延迟探针待独立测试复验。\n- 退回 2 案例晚回执：预期案例 A 延迟提交/AI 返回不显示到案例 B，实际实现为 caseGenRef 代次守卫、submitBusyRef 防重复、历史照常刷新，证据为同文件静态守卫用例，浏览器延迟探针待独立测试复验。\n- 退回 3 与独立测试 P2-1 打开请求重放：预期点击或取消后离开再返回不自动打开案例、不预置论文主题、换账号不重放、再点同一卡可正常打开，实际实现为子组件执行前按 nonce 精确清空父级请求、App 离开科目/换账号/登出清空未消费请求，证据为同文件静态守卫用例，导航离开返回探针待独立测试复验。\n- 独立测试 P2-2 加载失败：预期接口 500 时失败态区别空态、无 console error、请求不悬置、案例失败文案属实，实际实现为 Case/Essay refresh 内部 try/catch、caseLoadError/essayLoadError 失败横幅带重新加载、finally 置 loaded 消费待处理请求、案例推荐失败文案改为下方案例列表与推荐使用同一数据同样无法加载，证据为同文件新增 4 个回归用例，500 拦截探针待独立测试复验。\n\n- 对抗性自查同类入口：预期论文页项目卡保存、自评与 AI 批改、案例 AI、列表与推荐刷新不出现同类丢输入/重复提交/旧响应覆盖，实际实现为 cardSavingRef 与快照保存（晚响应不清空保存期间新输入）、reviewBusyRef 防自评/AI 重复且与保存互斥、案例 aiBusyRef、Case/Essay/SubjectPrep 刷新序号守卫旧响应不覆盖新刷新、加载失败时打开推荐提示属实不误报不存在，证据为同文件新增 5 个守卫用例，浏览器探针待独立测试复验。\n\n## 5. 开发自测\n\n环境为本地 Node 合成数据库账号，不含真实用户记录，本机多路并行负载高。命令与结果分开记录：先失败复现：旧 HEAD 代码配新回归测试专项 7 失败/10 通过；修复后专项 npx vitest run tests/subject-prep-107.test.ts 为 22/22 通过；npm test 全量 61 文件 365/365 通过；npm run typecheck 退出码 0；npm run build 退出码 0（vite built，41 modules）。上一 HEAD 浏览器自测 21 项与空态 3 项、独立测试正常路径 27/27 为既有证据，本轮新 HEAD 浏览器延迟与 500 探针未由作者自验，待独立测试复验。CI 与 harness 结果以本 PR 当前 HEAD 的 GitHub 检查为准，开发自测不替代独立测试。\n\n## 6. 独立测试与未验证\n\n独立测试未验（本轮新 HEAD）：理由为本 PR 由开发一唯一实现并自测，作者不自批，独立测试须由主聊天另派测试一与测试二执行；影响为延迟保存、案例晚回执、离开返回不重放、500 失败态尚无独立复核结论，不能据自测合并；补验为测试一按退回清单做真实浏览器延迟 API 与导航复现、1366/1920 两档回归，测试二查 500 失败态与 console error，结论回填本 PR 评论后再送 Codex 验收。未验证项另列：真实用户账号数据未验，理由为只用合成账号，影响为真实掌握度分布下排序观感未确认，补验为独立测试用合成多状态数据复核；移动端与微信端未验，理由为本任务只处理 PC 三科备考且微信暂停新增，影响为移动端同名入口不在本批范围，补验为后续移动批次单独处理。\n\n## 7. 回退\n\n回退对象为 revert 本 PR 的提交即可恢复三科共用旧跳转；无数据与迁移变更，案例演练记录、论文稿件与历史学习数据不受回退影响，存量数据无需处理。\n\n## 8. 可流转至（下一负责方）\n\n可流转至独立测试：测试一做延迟保存、案例晚回执、离开返回不重放与综合/案例/论文正常路径浏览器复验，测试二查 500 加载失败态、console error 与文案属实；独立测试结论回填后由 Codex 对当前 HEAD 复核验收，开发一负责回应退回并修复。\n";
const PR118_BODY = "## 1. 关联任务与范围\n\n关联 #109（关联 #79/#108，独立于 #108 回归工具 PR #110 与 #107）。目标：整库恢复前严格校验候选库，迁移记录齐全却缺失必需表/字段/外键关系、含未知迁移或外键数据异常的候选在替换目标库之前被拒绝，原目标库与来源备份字节不变；合法旧版本只在隔离暂存副本上用现有迁移器升级验证，来源文件不被修改；候选或目标带未检查点 WAL/热 journal 时拒绝，防止丢页；通过校验后同目录暂存原子替换并留存当前库一致副本。非目标：不改迁移脚本、学习功能、题库与 UI，不改 #110/#107 文件，不测试真实用户库，不自验合并。\n\n## 2. HEAD\n\nHEAD: 6a13b77863ee46f490ce569bd695fa74972ad08d\n基线 main: c0f141a7c9acd6029137a59bce6cadfbb7c124a4\n\n## 3. 差异范围\n\n2 文件：src/domain/ops.ts（恢复校验与替换逻辑）、tests/backup-restore-109.test.ts（新增 12 个真实 SQLite 用例）。无迁移、依赖、题库与 UI 变更。期望 schema 不硬编码字段清单，由现有迁移在内存库真实生成参考库比对，旧库先在暂存副本迁移再比对，避免误拒合法旧版本。\n\n## 4. 验收项证据\n\n- 缺表拒绝：操作从当前库一致副本关闭外键后 DROP TABLE attempts（integrity_check 仍 ok），预期 validateBackupFile 返回 ok:false 且 restoreDatabase 抛拒绝恢复，实际两者均拒绝且原因含 attempts，目标库与来源 SHA256 不变、目录无新增 pre-restore 文件、原库 attempts 记录仍可读，证据 tests/backup-restore-109.test.ts 首例；修复前同批测试 10/12 失败（先红），修复后转绿。\n- 缺字段拒绝：操作分别 ALTER TABLE simulations DROP COLUMN duration_minutes、essays DROP COLUMN abstract，预期恢复前被拒并指明字段，实际原因分别含 simulations.duration_minutes 与 essays.abstract，目标与来源字节不变，证据同文件第 2、3 例。\n- 外键异常拒绝：操作插入指向不存在用户的 attempts 行（外键数据异常）与把 bookmarks 重建为无外键定义，预期均被拒，实际分别报外键检查失败与 bookmarks 缺少必需外键关系，证据同文件第 4、5 例。\n- 未知迁移与空库拒绝：操作插入迁移版本 999、以及无迁移记录的空 SQLite，预期拒绝且不猜测兼容，实际报未知迁移版本 999 与缺少迁移记录，证据同文件第 6、7 例。\n- WAL/journal 保护：操作给候选或目标添加非空 -wal 或 -journal，预期拒绝且文件不动，实际均抛含 WAL/journal 的可操作错误，目标字节不变且不生成 pre-restore 副本，证据同文件第 8、9 例。\n- 合法旧版本：操作用真实迁移 v1 建旧库（含用户/题目/答题记录）恢复两次，预期暂存副本迁移到当前 31 版、数据保留、来源仍为 v1 且字节不变，实际两轮均成功且来源 SHA256 不变，证据同文件第 10 例；另以探针验证 v16 中间形态（已记录 v16 但无 retired 列）可恢复并升级到 31 版。\n- 当前备份闭环与幂等：操作在线备份后修改目标再恢复两次，预期数据回到备份状态、恢复前副本留存、重复恢复幂等，实际两轮均回到备份用户与答题记录且生成 2 份 pre-restore 副本，证据同文件第 11 例；现有 tests/m6.test.ts 备份/恢复/CLI 用例继续通过。\n- 对抗探针（不入仓脚本，真实 SQLite）：缺索引 idx_attempts_user_time 被拒、缺 v31 记录但已有 duration_minutes 列时迁移验证失败被拒、迁移名称被篡改被拒、截断文件被拒、额外表/额外列不误拒、目标不存在时可恢复，实际与预期一致。\n\n## 5. 开发自测\n\n环境为本地 Node v24、隔离 mkdtemp 合成数据库，不含真实用户记录。命令与结果分开记录：修复前 npx vitest run tests/backup-restore-109.test.ts 为 2 通过 10 失败（复现）；修复后同命令 12/12 通过，tests/m6.test.ts 单独运行 5/5 通过。全量 npx vitest run --maxWorkers=2 --testTimeout=30000 为 62 文件 365/365 通过（本地工作树含在途 #107 的 10 个用例与本批新增 12 个，基线 main 口径为 60 文件 343/343，数字可对账）。npm run typecheck 退出码 0，npm run build 退出码 0。CI 与 harness 结果以本 PR 当前 HEAD 的 GitHub 检查为准，开发自测不替代独立测试。\n\n## 6. 独立测试与未验证\n\n独立测试未验：理由为本 PR 由唯一实现者完成开发自测与对抗探针，作者不自批，独立测试须由未参与实现的测试角色另行执行；影响为结构校验与 WAL 保护尚无独立复核结论，不能据自测合并；补验为测试角色按验收项用真实 SQLite 复跑缺表/缺字段/外键/未知迁移/旧版本与重复恢复，并回填本 PR 评论后再送产品验收。未验证项另列：#108 回归 PR #110 尚未合并，其 pc-release-regression 用例不在本基线内未实跑，理由为两 PR 独立交付，影响为与 #110 合并后的组合回归待合并时核对，补验为 #110 合并后在新基线复跑该用例；真实用户库与真实备份文件未验，理由为禁止在真实库做破坏性实验，影响为真实数据分布下的恢复观感未确认，补验为用户停服后用自有备份按文档演练；Windows 原子替换与真机未验，理由为本机为 Linux 隔离环境，影响为跨平台 rename 行为未实证，补验为在 Windows 环境复跑恢复用例。\n\n## 7. 回退\n\n回退对象为 revert 本 PR 的单个提交即可恢复旧校验逻辑；无数据与迁移变更，已恢复的数据库结构与学习记录不受回退影响，pre-restore 副本文件保留不自动删除。注意回退后缺结构候选被接受的 #109 风险随之恢复，须在回退说明中明示。\n\n## 8. 可流转至（下一负责方）\n\n可流转至独立测试：未参与实现的测试角色按第 4 节验收项复跑真实 SQLite 反例与旧版本恢复，产品/Codex 对当前 HEAD 复核验收；实现者负责回应退回并整批修复。合并须待独立测试与产品验收结论齐备，不自合并。\n";

function historicalCtx(prNumber: number, headSha: string, task: number, draft = false) {
  return makeCtx({
    prNumber,
    headSha,
    draft,
    issue: {
      number: task,
      state: 'open',
      body: `任务:#${task}|唯一实现者:开发一\n任务说明正文。`,
      isPullRequest: false,
    },
    commentsById: {},
  });
}

describe('A. 历史正文回归（旧正文正式必红、草稿只警告）', () => {
  it('A1 #115 原正文 ready 必红：owner-missing + 字段6 receipt-*/risk-*', () => {
    const r = run(PR115_BODY, historicalCtx(115, PR115_HEAD, 107));
    expect(r.ok).toBe(false);
    expect(codes(r)).toContain('owner-missing');
    expect(
      codes(r).some((c) => c.startsWith('receipt-') || c.startsWith('risk-')),
    ).toBe(true);
  });

  it('A2 #118 原正文 ready 必红：owner-missing + 字段6 receipt-*/risk-*', () => {
    const r = run(PR118_BODY, historicalCtx(118, PR118_HEAD, 109));
    expect(r.ok).toBe(false);
    expect(codes(r)).toContain('owner-missing');
    expect(
      codes(r).some((c) => c.startsWith('receipt-') || c.startsWith('risk-')),
    ).toBe(true);
  });

  it.each([
    ['#115', PR115_BODY, 115, PR115_HEAD, 107],
    ['#118', PR118_BODY, 118, PR118_HEAD, 109],
  ])('A3 %s 原正文 draft：ok=true 且 failures 非空、与 ready 清单一致', (_n, body, pr, head, task) => {
    const ready = run(body as string, historicalCtx(pr as number, head as string, task as number, false));
    const draft = run(body as string, historicalCtx(pr as number, head as string, task as number, true));
    expect(draft.ok).toBe(true);
    expect(draft.draft).toBe(true);
    expect(draft.failures.length).toBeGreaterThan(0);
    expect(codes(draft).sort()).toEqual(codes(ready).sort());
  });

  it('A4 旧 GOOD 字段6自由文字必红（旧 OR 逻辑废除）', () => {
    const old =
      '独立测试由测试二按反例矩阵复跑，结论通过，证据见测试报告评论；真实 GitHub 事件未验，理由是本地无事件环境，影响限于 workflow 触发形态，补验由本 PR 的 dogfood 三段运行链接承担。';
    const r = run(makeBody({ field6: old }));
    expect(r.ok).toBe(false);
    expect(codes(r).some((c) => c === 'risk-missing' || c === 'receipt-format')).toBe(true);
  });

  it('A4 pr-checklist §8 旧示范字段6必红（未验三要素不再替代回执）', () => {
    const old =
      '独立测试为验收方在内存 SQLite 构造样本复算（见 #77 验收评论），与开发自测分开；真实用户库存量数字变化未验；PC/App 页面未单独枚举（同源接口）；下一步由验收方对当前 HEAD 定版。';
    const r = run(makeBody({ field6: old }));
    expect(r.ok).toBe(false);
    expect(codes(r).some((c) => c === 'risk-missing' || c === 'receipt-format')).toBe(true);
  });
});

// ---------- B. 正常通过 ----------

describe('B. 正常通过（ok=true、failures 为空）', () => {
  it('B1 高风险完整：双测试 + 产品三回执同 HEAD 同任务', () => {
    expectPass(run(makeBody()));
  });

  it('B2 低风险：测试一 + 产品 + 测试二不适用(低风险)', () => {
    expectPass(run(lowBody(), makeCtx({ changedFiles: ['src/example.ts', 'tests/example.test.ts'] })));
  });

  it('B3 低风险自愿附测试二真实回执（ID 与他人不同）', () => {
    const body = makeBody({
      field4: LOW_FIELD4,
      f6: { risk: '风险等级:低风险|类别:无' },
    });
    expectPass(run(body, makeCtx({ changedFiles: ['src/example.ts'] })));
  });

  it('B4 纯文档：变更全 .md，测试一槽位独立审阅回执 + 逐文件回读', () => {
    const body = makeBody({
      field3: '2 文件：docs/pr-checklist.md、docs/team-roles.md，只同步两份规范文案口径。',
      field4: '两份文档口径核对 → 预期固定回执表述一致共 2 处，实际两处表述一致，证据 docs/pr-checklist.md 回读记录。',
      field5: '不适用全量测试：纯文档变更无代码路径，替代检查为逐文件回读与链接核对，结果 2/2 文档口径一致。',
      f6: DOC,
    });
    const ctx = makeCtx({
      changedFiles: ['docs/pr-checklist.md', 'docs/team-roles.md'],
      test1Comment: testComment('独立审阅', {
        method: '逐文件回读:docs/pr-checklist.md 与 docs/team-roles.md 全文|结果:两份文档口径一致无冲突',
      }),
    });
    expectPass(run(body, ctx));
  });

  it('B5 非阻塞未验证明细四要素齐全不误拒（真实设备未验）', () => {
    const body = makeBody({
      f6: {
        unverified: [
          '未验证:',
          '- 非阻塞:真实设备观感未验|理由:本机没有可用真机设备|影响:仅影响真机观感确认范围|补验:用户真机截图后由测试一复核',
        ],
      },
    });
    expectPass(run(body));
  });

  it('B6 声明高风险但关键词零命中（主动升级）双测试齐全通过', () => {
    const body = makeBody({ field4: LOW_FIELD4 });
    expectPass(run(body, makeCtx({ changedFiles: ['src/example.ts'] })));
  });

  it('B7 非目标否定分句剥除：「不碰模考计时」声明低风险通过', () => {
    const body = lowBody({
      field1: `${ownerLine()}\n#119 示例文案调整，八字段结构保持不变；非目标：不碰模考计时与小程序页面。`,
    });
    expectPass(run(body, makeCtx({ changedFiles: ['src/example.ts'] })));
  });

  it('B8 Codex owner：声明/实现者 Codex，测试与产品为 Claude 侧角色', () => {
    const body = makeBody({ owner: { impl: 'Codex' }, f6: { implementer: 'Codex' } });
    expectPass(run(body, makeCtx({ issueImpl: 'Codex' })));
  });
});

// ---------- B. 字段 6 反例 ----------

describe('B. 字段6反例（逐项必红并断言码）', () => {
  it.each(['不通过', '未验', '待补证'])('B9 结论写「%s」→ receipt-conclusion', (conclusion) => {
    const r = run(makeBody({ f6: { test1Opts: { conclusion } } }));
    expectCodes(r, 'receipt-conclusion');
    expect(r.failures.find((f: any) => f.code === 'receipt-conclusion').message).toContain(conclusion);
  });

  it('B10 带问题通过 + 阻塞问题:1 → receipt-conclusion + blocking-nonzero', () => {
    const r = run(
      makeBody({ f6: { test1Opts: { conclusion: '带问题通过' }, blocking: '阻塞问题:1' } }),
    );
    expectCodes(r, 'receipt-conclusion', 'blocking-nonzero');
  });

  it('B11 带问题通过 + 阻塞问题:0 仍不接受 → receipt-conclusion', () => {
    const r = run(makeBody({ f6: { productOpts: { conclusion: '带问题通过' } } }));
    expectCodes(r, 'receipt-conclusion');
    expectNoCodes(r, 'blocking-nonzero');
  });

  it('B12 阻塞行缺失 → blocking-missing', () => {
    expectCodes(run(makeBody({ f6: { blocking: null } })), 'blocking-missing');
  });

  it('B12 阻塞行写「阻塞问题:无」→ blocking-format', () => {
    expectCodes(run(makeBody({ f6: { blocking: '阻塞问题:无' } })), 'blocking-format');
  });

  it('B13 回执角色=作者（实现者开发一，测试一头为[开发一回执]）→ receipt-role-author', () => {
    const r = run(makeBody(), makeCtx({ test1CommentOpts: { headerRole: '开发一' } }));
    expectCodes(r, 'receipt-role-author');
  });

  it('B14 测试一与产品共用同一评论 ID → receipt-duplicate-id', () => {
    const r = run(makeBody({ f6: { productOpts: { id: ID1 } } }));
    expectCodes(r, 'receipt-duplicate-id');
  });

  it.each([
    ['旧 SHA', OLD_HEAD, 'receipt-head-mismatch'],
    ['编造 40hex', 'deadbeef'.repeat(5), 'receipt-head-mismatch'],
    ['短 SHA', HEAD.slice(0, 7), 'receipt-head-format'],
    ['大写 hex', HEAD.toUpperCase(), 'receipt-head-format'],
  ])('B15 回执 HEAD 为%s → %s', (_n, head, code) => {
    const r = run(makeBody({ f6: { test2Opts: { head } } }));
    expectCodes(r, code as string);
    if (code === 'receipt-head-mismatch') {
      const msg = r.failures.find((f: any) => f.code === code).message;
      expect(msg).toContain(head);
      expect(msg).toContain(HEAD);
    }
  });

  it('B16 缺产品验收行（高/低风险均必红）→ receipt-missing-product', () => {
    expectCodes(run(makeBody({ f6: { product: null } })), 'receipt-missing-product');
    expectCodes(run(lowBody({ f6: { ...LOW, product: null } })), 'receipt-missing-product');
  });

  it('B17 高风险缺测试二行 → receipt-missing-test2', () => {
    expectCodes(run(makeBody({ f6: { test2: null } })), 'receipt-missing-test2');
  });

  it('B17 高风险写测试二不适用行 → receipt-missing-test2', () => {
    expectCodes(
      run(makeBody({ f6: { test2: '测试二:不适用|理由:低风险' } })),
      'receipt-missing-test2',
    );
  });

  it('B18 低风险测试二不适用理由写错 → receipt-format', () => {
    const r = run(lowBody({ f6: { risk: '风险等级:低风险|类别:无', test2: '测试二:不适用|理由:纯文档' } }));
    expectCodes(r, 'receipt-format');
  });

  it('B19 字段6混入自由文字行 → receipt-format', () => {
    expectCodes(run(makeBody({ f6: { extra: ['独立测试已经做完请放心合并'] } })), 'receipt-format');
  });

  it('B19 角色行重复（两条测试一）→ receipt-duplicate-role', () => {
    const dup = field6() + '\n' + receiptLine('测试一', { id: ID2 });
    expectCodes(run(makeBody({ field6: dup })), 'receipt-duplicate-role');
  });

  it('B19 行序错乱（测试二在测试一之前）→ receipt-order', () => {
    expectCodes(run(makeBody({ f6: { swapTest12: true } })), 'receipt-order');
  });

  it('B20 未验证明细缺影响/补验 → unverified-incomplete', () => {
    const r = run(
      makeBody({
        f6: { unverified: ['未验证:', '- 非阻塞:真实设备观感未验|理由:本机没有可用真机设备'] },
      }),
    );
    expectCodes(r, 'unverified-incomplete');
  });

  it('B20 未验证明细含占位词 → unverified-placeholder', () => {
    const r = run(
      makeBody({
        f6: {
          unverified: [
            '未验证:',
            '- 非阻塞:真实设备观感未验|理由:待补真机设备说明文字|影响:仅影响真机观感确认范围|补验:用户真机截图后由测试一复核',
          ],
        },
      }),
    );
    expectCodes(r, 'unverified-placeholder');
  });

  it('B20 未验证项目为「独立测试未验」→ unverified-blocking-scope', () => {
    const r = run(
      makeBody({
        f6: {
          unverified: [
            '未验证:',
            '- 非阻塞:独立测试未验|理由:本轮没有安排独立测试角色|影响:合并前缺少独立复核结论|补验:下一轮由测试一补做复核',
          ],
        },
      }),
    );
    expectCodes(r, 'unverified-blocking-scope');
  });

  it('B21 未验证段整体缺失 → unverified-missing', () => {
    expectCodes(run(makeBody({ f6: { unverified: [] } })), 'unverified-missing');
  });

  it('B22 实现者行与声明不一致（声明开发一、行写开发二）→ receipt-implementer-mismatch', () => {
    expectCodes(run(makeBody({ f6: { implementer: '开发二' } })), 'receipt-implementer-mismatch');
  });
});

// ---------- B. Permalink 与评论反例 ----------

describe('B. Permalink 与评论反例', () => {
  it.each([
    ['其他 PR', permalink(ID1, 998)],
    ['其他仓库', permalink(ID1, PR, 'other/arch-lab')],
    ['其他 owner', permalink(ID1, PR, 'someone-else/arch-lab')],
  ])('B23 permalink 指向%s → receipt-permalink-scope', (_n, link) => {
    const r = run(makeBody({ f6: { test1Opts: { permalink: link } } }));
    expectCodes(r, 'receipt-permalink-scope');
  });

  it.each([
    ['http', `http://github.com/${REPO}/pull/${PR}#issuecomment-${ID1}`],
    ['review 链接', `https://github.com/${REPO}/pull/${PR}#discussion_r${ID1}`],
    ['纯数字 ID', String(ID1)],
    ['带 query', `${permalink(ID1)}?plain=1`],
    ['尾斜杠多 fragment', `${permalink(ID1)}/`],
    ['评论 ID 前导零', `https://github.com/${REPO}/pull/${PR}#issuecomment-0${ID1}`],
  ])('B24 permalink 为%s → receipt-permalink-format', (_n, link) => {
    const r = run(makeBody({ f6: { test1Opts: { permalink: link } } }));
    expectCodes(r, 'receipt-permalink-format');
  });

  it('B25 评论 ID 实际属于其他 PR（html_url 不符）→ comment-scope', () => {
    const ctx = makeCtx({
      comments: { [ID1]: commentEntry(ID1, testComment('测试一'), { htmlUrl: permalink(ID1, 998) }) },
    });
    expectCodes(run(makeBody(), ctx), 'comment-scope');
  });

  it('B25 评论 issue_url 不符 / 返回 id 不符 → comment-scope', () => {
    const ctx1 = makeCtx({
      comments: { [ID2]: commentEntry(ID2, testComment('测试二'), { issueUrl: issueUrl(998) }) },
    });
    expectCodes(run(makeBody(), ctx1), 'comment-scope');
    const ctx2 = makeCtx({
      comments: { [ID2]: commentEntry(ID2, testComment('测试二'), { id: ID2 + 1 }) },
    });
    expectCodes(run(makeBody(), ctx2), 'comment-scope');
  });

  it.each([
    ['缺角色头', { header: null }, 'comment-header-missing'],
    ['任务号不符', { task: 120 }, 'comment-task-mismatch'],
    ['HEAD 不符', { head: OLD_HEAD }, 'comment-head-mismatch'],
    ['头结论带问题通过', { conclusion: '带问题通过' }, 'comment-conclusion'],
    ['头结论不通过', { conclusion: '不通过' }, 'comment-conclusion'],
    ['头阻塞非零', { blocking: '2' }, 'comment-blocking'],
  ])('B27 评论%s → %s', (_n, opts, code) => {
    const r = run(makeBody(), makeCtx({ test1CommentOpts: opts }));
    expectCodes(r, code as string);
  });

  it('B27 角色头重复 → comment-header-ambiguous', () => {
    const body = testComment('测试一') + '\n' + testComment('测试一').split('\n')[0];
    expectCodes(run(makeBody(), makeCtx({ test1Comment: body })), 'comment-header-ambiguous');
  });

  it.each([
    ['缺方法行', { method: null }, 'comment-line-missing'],
    ['方法无命令词且非点击', { method: '命令:手工逐项核对页面表现|结果:表现符合预期说明' }, 'comment-method'],
    ['缺预期行', { expected: null }, 'comment-line-missing'],
    ['缺实际行', { actual: null }, 'comment-line-missing'],
    ['预期与实际完全相同', { expected: '检查整体通过无缺项', actual: '检查整体通过无缺项' }, 'comment-expected-actual-same'],
    ['证据缺 token', { evidence: '已经仔细核对完毕确认无误' }, 'comment-evidence'],
    ['范围行有效字符<10', { scope: '本批' }, 'comment-line-thin'],
  ])('B28 测试评论%s → %s', (_n, opts, code) => {
    const r = run(makeBody(), makeCtx({ test1CommentOpts: opts }));
    expectCodes(r, code as string);
  });

  it('B28 非纯文档用逐文件回读方法 → comment-method', () => {
    const r = run(
      makeBody(),
      makeCtx({
        test1CommentOpts: { method: '逐文件回读:scripts/harness-check.mjs 全文|结果:逐行核对无冲突' },
      }),
    );
    expectCodes(r, 'comment-method');
  });

  it.each([
    ['零验收项', { items: [] }, 'comment-item-missing'],
    [
      '序号跳号',
      {
        items: [
          '验收项1:固定回执门禁逐项核对完整无缺项|证据:tests/harness-check-v2.test.ts 88/88|结果:通过',
          '验收项3:草稿只警告与正式严格两种模式|证据:本评论所指运行记录 2 段|结果:通过',
        ],
      },
      'comment-item-sequence',
    ],
    [
      '某项结果不通过',
      {
        items: ['验收项1:固定回执门禁逐项核对完整无缺项|证据:tests/harness-check-v2.test.ts 88/88|结果:不通过'],
      },
      'comment-item-conclusion',
    ],
    ['缺最终结论', { final: null }, 'comment-final-missing'],
    ['最终结论带问题通过', { final: '带问题通过' }, 'comment-final-conclusion'],
  ])('B29 产品评论%s → %s', (_n, opts, code) => {
    const r = run(makeBody(), makeCtx({ productCommentOpts: opts }));
    expectCodes(r, code as string);
  });

  it('B30 评论正文埋冲突行「结论:不通过」→ comment-conclusion-conflict', () => {
    const r = run(makeBody(), makeCtx({ test2CommentOpts: { extra: ['结论:不通过'] } }));
    expectCodes(r, 'comment-conclusion-conflict');
  });

  it('B30 产品评论埋冲突行「阻塞问题:2」→ comment-conclusion-conflict', () => {
    const r = run(makeBody(), makeCtx({ productCommentOpts: { extra: ['阻塞问题:2'] } }));
    expectCodes(r, 'comment-conclusion-conflict');
  });
});

// ---------- B. 风险反例 ----------

describe('B. 风险反例（防降级规避）', () => {
  it('B31 正文写「修复登录鉴权」却声明低风险 → risk-underdeclared（认证）', () => {
    const body = lowBody({
      field4: '修复登录鉴权后核对 → 预期未授权访问被拒绝共 3 例，实际 3 例均被拒绝，证据 tests/example.test.ts 输出。',
    });
    const r = run(body, makeCtx({ changedFiles: ['src/example.ts'] }));
    expectCodes(r, 'risk-underdeclared');
    expect(r.failures.find((f: any) => f.code === 'risk-underdeclared').message).toContain('认证');
  });

  it('B32 变更路径含 migrations/ 却声明低风险 → risk-underdeclared（恢复/迁移）', () => {
    const r = run(
      lowBody(),
      makeCtx({ changedFiles: ['src/db/migrations/001_init.sql', 'tests/example.test.ts'] }),
    );
    expectCodes(r, 'risk-underdeclared');
    expect(r.failures.find((f: any) => f.code === 'risk-underdeclared').message).toContain('恢复/迁移');
  });

  it('B33 高风险类别只写判分、正文另命中计时 → risk-category-missing', () => {
    const body = makeBody({
      field4: '判分与计时核对 → 预期判分结果与计时显示一致共 4 例，实际 4 例均一致，证据 tests/example.test.ts 输出。',
      f6: { risk: '风险等级:高风险|类别:判分' },
    });
    const r = run(body, makeCtx({ changedFiles: ['src/example.ts'] }));
    expectCodes(r, 'risk-category-missing');
    expect(r.failures.find((f: any) => f.code === 'risk-category-missing').message).toContain('计时');
  });

  it('B34 声明纯文档但变更含 .ts 文件 → risk-doconly-files', () => {
    const body = makeBody({ field4: LOW_FIELD4, f6: DOC });
    const ctx = makeCtx({
      changedFiles: ['docs/pr-checklist.md', 'src/example.ts'],
      test1Comment: testComment('独立审阅', {
        method: '逐文件回读:docs/pr-checklist.md 全文|结果:文档口径一致无冲突',
      }),
    });
    const r = run(body, ctx);
    expectCodes(r, 'risk-doconly-files');
    expect(r.failures.find((f: any) => f.code === 'risk-doconly-files').message).toContain('src/example.ts');
  });

  it('B34 声明纯文档但变更文件为空 → risk-doconly-files', () => {
    const body = makeBody({ field4: LOW_FIELD4, f6: DOC });
    const ctx = makeCtx({
      changedFiles: [],
      test1Comment: testComment('独立审阅', {
        method: '逐文件回读:docs/pr-checklist.md 全文|结果:文档口径一致无冲突',
      }),
    });
    expectCodes(run(body, ctx), 'risk-doconly-files');
  });

  it('B35 风险行缺失 → risk-missing', () => {
    expectCodes(run(makeBody({ f6: { risk: null } })), 'risk-missing');
  });

  it.each([
    ['高风险类别无', '风险等级:高风险|类别:无'],
    ['低风险带类别', '风险等级:低风险|类别:判分'],
    ['类别重复', '风险等级:高风险|类别:判分,判分'],
    ['类别枚举外', '风险等级:高风险|类别:性能'],
    ['纯文档带类别', '风险等级:纯文档|类别:认证'],
  ])('B35 风险行%s → risk-format', (_n, risk) => {
    expectCodes(run(makeBody({ f6: { risk } })), 'risk-format');
  });
});

// ---------- B. Owner 反例 ----------

describe('B. Owner 反例（唯一任务归属）', () => {
  it('B36 字段1无 owner 行 → owner-missing', () => {
    const body = makeBody({
      field1: '#119 固定回执门禁与唯一任务归属，八字段结构保持不变；非目标：不改业务页面与题库内容，依赖无。',
    });
    expectCodes(run(body), 'owner-missing');
  });

  it('B36 owner 行只在 HTML 注释内 → owner-missing（注释示例不算）', () => {
    const body = makeBody({
      field1: `<!-- ${ownerLine()} -->\n#119 固定回执门禁与唯一任务归属；非目标：不改业务页面与题库内容，依赖无。`,
    });
    expectCodes(run(body), 'owner-missing');
  });

  it('B36 owner 行两行（即使相同）→ owner-ambiguous', () => {
    const body = makeBody({
      field1: `${ownerLine()}\n${ownerLine()}\n#119 固定回执门禁；非目标：不改业务页面与题库内容，依赖无。`,
    });
    expectCodes(run(body), 'owner-ambiguous');
  });

  it('B36 枚举外实现者（产品）→ owner-enum', () => {
    const body = makeBody({ owner: { impl: '产品' } });
    expectCodes(run(body), 'owner-enum');
  });

  it.each([
    ['中文冒号', '任务：#119|唯一实现者:开发一|现有在途PR:无'],
    ['含空格', '任务:#119 | 唯一实现者:开发一 | 现有在途PR:无'],
    ['缺第三段', '任务:#119|唯一实现者:开发一'],
  ])('B36 owner 行格式错（%s）→ owner-format', (_n, line) => {
    const body = makeBody({
      field1: `${line}\n#119 固定回执门禁；非目标：不改业务页面与题库内容，依赖无。`,
    });
    expectCodes(run(body), 'owner-format');
  });

  it('B37 Issue 无声明行（只有散文「由 Codex 做」）→ owner-issue-undeclared', () => {
    const r = run(makeBody(), makeCtx({ issueBody: '这个任务由 Codex 做，开发一配合。' }));
    expectCodes(r, 'owner-issue-undeclared');
  });

  it('B38 Issue 声明与 PR owner 行实现者不一致 → owner-mismatch（双值入 message）', () => {
    const r = run(makeBody(), makeCtx({ issueImpl: '开发二' }));
    expectCodes(r, 'owner-mismatch');
    const msg = r.failures.find((f: any) => f.code === 'owner-mismatch').message;
    expect(msg).toContain('开发二');
    expect(msg).toContain('开发一');
  });

  it('B39 任务号指向已关闭 Issue → owner-task-closed', () => {
    expectCodes(run(makeBody(), makeCtx({ issueState: 'closed' })), 'owner-task-closed');
  });

  it('B39 任务号指向 PR → owner-task-is-pr', () => {
    expectCodes(run(makeBody(), makeCtx({ isPullRequest: true })), 'owner-task-is-pr');
  });

  it('B40 现有在途PR声明含自身 → owner-inflight-self', () => {
    expectCodes(run(makeBody({ owner: { inflight: `#${PR}` } })), 'owner-inflight-self');
  });

  it.each(['#120,#118', '#118,#118'])('B40 现有在途PR未升序/重复（%s）→ owner-inflight-format', (inflight) => {
    expectCodes(run(makeBody({ owner: { inflight } })), 'owner-inflight-format');
  });
});

// ---------- B. API 异常（stub fetchImpl） ----------

type StubResponse = {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  json: () => Promise<any>;
  text: () => Promise<string>;
};

function stubResponse(status: number, payload: any, headers: Record<string, string> = {}): StubResponse {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => lower[name.toLowerCase()] ?? null },
    json: async () => {
      if (payload instanceof Error) throw payload;
      return payload;
    },
    text: async () => (payload instanceof Error ? 'not json' : JSON.stringify(payload)),
  };
}

const COMMENT_BODIES: Record<number, string> = {
  [ID1]: testComment('测试一'),
  [ID2]: testComment('测试二'),
  [ID3]: productComment(),
};

// 默认 stub：按固定端点返回合规 payload；handler 可逐端点覆盖/抛错。
function makeStub(handler?: (url: URL) => StubResponse | undefined) {
  const requests: { url: string; init: any }[] = [];
  const fetchImpl = async (url: string, init: any) => {
    requests.push({ url: String(url), init });
    const u = new URL(String(url));
    const override = handler?.(u);
    if (override) return override;
    if (u.pathname === `/repos/${REPO}/issues/${TASK}`) {
      return stubResponse(200, {
        number: TASK,
        state: 'open',
        body: `任务:#${TASK}|唯一实现者:开发一\n任务说明正文。`,
      });
    }
    if (u.pathname === `/repos/${REPO}/pulls`) return stubResponse(200, []);
    if (u.pathname === `/repos/${REPO}/pulls/${PR}/files`) {
      return stubResponse(200, [
        { filename: 'scripts/harness-check.mjs' },
        { filename: 'tests/harness-check-v2.test.ts' },
      ]);
    }
    const m = u.pathname.match(new RegExp(`^/repos/${REPO}/issues/comments/(\\d+)$`));
    if (m) {
      const id = Number(m[1]);
      return stubResponse(200, {
        id,
        html_url: permalink(id),
        issue_url: issueUrl(),
        body: COMMENT_BODIES[id] ?? '',
      });
    }
    return stubResponse(404, { message: 'Not Found' });
  };
  return { fetchImpl, requests };
}

function makeEnv(o: Opts = {}): Record<string, string> {
  const env: Record<string, string> = {
    PR_BODY: o.body ?? makeBody(),
    PR_HEAD_SHA: HEAD,
    PR_DRAFT: o.draft ?? 'false',
    PR_NUMBER: String(PR),
    PR_REPO: REPO,
    GITHUB_TOKEN: TOKEN,
    ...(o.env ?? {}),
  };
  for (const k of o.drop ?? []) delete env[k];
  return env;
}

async function collectAndCheck(env: Record<string, string>, fetchImpl: any) {
  const ctx = await collectContext(env, fetchImpl);
  const result = check(env.PR_BODY ?? '', ctx);
  return { ctx, result };
}
const allCodes = (ctx: any, result: any): string[] => [
  ...(ctx.apiFailures ?? []).map((f: any) => f.code),
  ...codes(result),
];

describe('B. API 异常（无 API 证据不静默放行）', () => {
  it.each([
    ['缺 GITHUB_TOKEN', { drop: ['GITHUB_TOKEN'] }],
    ['PR_NUMBER 非法', { env: { PR_NUMBER: 'abc' } }],
    ['PR_NUMBER 为 0', { env: { PR_NUMBER: '0' } }],
    ['PR_REPO 非法', { env: { PR_REPO: 'not-a-repo' } }],
  ])('B41 %s → api-context-missing 且 ready 必红', async (_n, o) => {
    const { fetchImpl } = makeStub();
    const env = makeEnv(o as Opts);
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(result.ok).toBe(false);
    expect(allCodes(ctx, result)).toContain('api-context-missing');
  });

  it('B41 缺 GITHUB_TOKEN 时不发任何请求（无鉴权不裸奔）', async () => {
    const { fetchImpl, requests } = makeStub();
    await collectContext(makeEnv({ drop: ['GITHUB_TOKEN'] }), fetchImpl);
    expect(requests).toEqual([]);
  });

  it.each([
    ['401', () => stubResponse(401, { message: 'Bad credentials' }), 'api-unauthorized'],
    ['403 非限流', () => stubResponse(403, { message: 'Forbidden' }), 'api-unauthorized'],
    ['429', () => stubResponse(429, { message: 'Too many' }), 'api-rate-limited'],
    [
      '403 且限流剩 0',
      () => stubResponse(403, { message: 'rate limit' }, { 'x-ratelimit-remaining': '0' }),
      'api-rate-limited',
    ],
    ['500', () => stubResponse(500, { message: 'Server Error' }), 'api-server-error'],
    ['非 JSON', () => stubResponse(200, new SyntaxError('bad json')), 'api-invalid-response'],
    ['形状不符（缺 body）', () => stubResponse(200, { id: ID1 }), 'api-invalid-response'],
  ])('B42 评论端点 %s → %s，ready 必红且 message 不含 token', async (_n, make, code) => {
    const { fetchImpl } = makeStub((u) =>
      u.pathname.endsWith(`/issues/comments/${ID1}`) ? (make as any)() : undefined,
    );
    const env = makeEnv();
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(result.ok).toBe(false);
    expect(allCodes(ctx, result)).toContain(code);
    const messages = [...(ctx.apiFailures ?? []), ...result.failures].map((f: any) => f.message).join('\n');
    expect(messages).not.toContain(TOKEN);
  });

  it('B42 评论端点 fetch 抛错（网络/超时/重定向被拒）→ api-network', async () => {
    const { fetchImpl } = makeStub((u) => {
      if (u.pathname.endsWith(`/issues/comments/${ID1}`)) throw new TypeError('fetch failed');
      return undefined;
    });
    const env = makeEnv();
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(result.ok).toBe(false);
    expect(allCodes(ctx, result)).toContain('api-network');
  });

  it('B26 评论已删除（API 404）→ comment-not-found', async () => {
    const { fetchImpl } = makeStub((u) =>
      u.pathname.endsWith(`/issues/comments/${ID2}`) ? stubResponse(404, { message: 'Not Found' }) : undefined,
    );
    const env = makeEnv();
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(result.ok).toBe(false);
    expect(allCodes(ctx, result)).toContain('comment-not-found');
  });

  it('B42 任务 Issue 404 → owner-issue-not-found', async () => {
    const { fetchImpl } = makeStub((u) =>
      u.pathname === `/repos/${REPO}/issues/${TASK}` ? stubResponse(404, { message: 'Not Found' }) : undefined,
    );
    const env = makeEnv();
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(result.ok).toBe(false);
    expect(allCodes(ctx, result)).toContain('owner-issue-not-found');
  });

  it('B42 在途 PR 端点 404 → api-not-found', async () => {
    const { fetchImpl } = makeStub((u) =>
      u.pathname === `/repos/${REPO}/pulls` ? stubResponse(404, { message: 'Not Found' }) : undefined,
    );
    const env = makeEnv();
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(result.ok).toBe(false);
    expect(allCodes(ctx, result)).toContain('api-not-found');
  });

  it('B42 在途 PR 分页超 10 页 → api-incomplete（不静默截断）', async () => {
    const { fetchImpl, requests } = makeStub((u) => {
      if (u.pathname === `/repos/${REPO}/pulls`) {
        const page = Number(u.searchParams.get('page') ?? '1');
        return stubResponse(
          200,
          Array.from({ length: 100 }, (_, i) => ({
            number: 10000 + page * 100 + i,
            draft: false,
            body: '',
          })),
        );
      }
      return undefined;
    });
    const env = makeEnv();
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(result.ok).toBe(false);
    expect(allCodes(ctx, result)).toContain('api-incomplete');
    expect(requests.filter((r) => new URL(r.url).pathname.endsWith('/pulls')).length).toBeLessThanOrEqual(11);
  });

  it('B42 API 失败在草稿模式只警告（ok=true、failures 含 api 码）', async () => {
    const { fetchImpl } = makeStub((u) =>
      u.pathname.endsWith(`/issues/comments/${ID1}`) ? stubResponse(500, {}) : undefined,
    );
    const env = makeEnv({ draft: 'true' });
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(result.ok).toBe(true);
    expect(allCodes(ctx, result)).toContain('api-server-error');
    expect(codes(result)).toContain('api-server-error');
  });

  it.each(['openPulls', 'changedFiles', 'commentsById', 'issue'])(
    'B43 ctx 未提供 %s（undefined）→ api-context-missing，不按空集放行',
    (key) => {
      const ctx = makeCtx();
      delete ctx[key];
      expectCodes(run(makeBody(), ctx), 'api-context-missing');
    },
  );

  it('B43 issue:null 且 apiFailures 为空 → api-context-missing', () => {
    expectCodes(run(makeBody(), makeCtx({ issue: null })), 'api-context-missing');
  });

  it('B44 stub 断言：host 固定、只 GET、正文 URL 从未被请求、token 不入 message', async () => {
    const evil = 'https://evil.example/steal-token';
    const body = makeBody({
      field4: `草稿状态下缺回执送检 → 预期只警告不失败，实际警告清单逐项列出 6 项，证据 ${evil} 与 tests/harness-check-v2.test.ts。`,
    });
    const { fetchImpl, requests } = makeStub();
    const env = makeEnv({ body, env: { GITHUB_API_URL: 'https://evil.example' } });
    const { result } = await collectAndCheck(env, fetchImpl);
    expectPass(result);
    expect(requests.length).toBeGreaterThanOrEqual(6); // issue + pulls + files + 3 评论
    for (const r of requests) {
      const u = new URL(r.url);
      expect(u.protocol).toBe('https:');
      expect(u.host).toBe('api.github.com');
      expect(r.url).not.toContain('evil.example');
      expect(r.init?.method ?? 'GET').toBe('GET');
      expect(r.init?.redirect).toBe('error');
      const headers = r.init?.headers ?? {};
      const get = (name: string) => {
        if (typeof headers.get === 'function') return headers.get(name);
        const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
        return key ? headers[key] : undefined;
      };
      expect(get('Authorization')).toBe(`Bearer ${TOKEN}`);
      expect(get('Accept')).toBe('application/vnd.github+json');
      expect(get('X-GitHub-Api-Version')).toBe('2022-11-28');
    }
    const paths = requests.map((r) => new URL(r.url).pathname);
    expect(paths).toContain(`/repos/${REPO}/issues/${TASK}`);
    expect(paths).toContain(`/repos/${REPO}/pulls`);
    expect(paths).toContain(`/repos/${REPO}/pulls/${PR}/files`);
    for (const id of [ID1, ID2, ID3]) {
      expect(paths).toContain(`/repos/${REPO}/issues/comments/${id}`);
    }
    expect(result.failures.map((f: any) => f.message).join('\n')).not.toContain(TOKEN);
  });

  it('B44 重复评论 ID 只请求一次，但 receipt-duplicate-id 照报', async () => {
    const body = makeBody({ f6: { productOpts: { id: ID1 } } });
    const { fetchImpl, requests } = makeStub();
    const env = makeEnv({ body });
    const { result } = await collectAndCheck(env, fetchImpl);
    expectCodes(result, 'receipt-duplicate-id');
    const hits = requests.filter((r) => r.url.endsWith(`/issues/comments/${ID1}`));
    expect(hits.length).toBe(1);
  });
});

// ---------- C. HEAD 生命周期 ----------

describe('C. HEAD 生命周期与 dogfood（C3 真实三段由实现 PR 实跑）', () => {
  it('C1 新 HEAD + 旧回执行与旧评论 → receipt-head-mismatch', () => {
    const body = makeBody({ head: NEW_HEAD });
    const r = run(body, makeCtx({ headSha: NEW_HEAD }));
    expectCodes(r, 'receipt-head-mismatch');
    expectNoCodes(r, 'sha-mismatch'); // 字段2已回填新 HEAD，红因只在旧回执
  });

  it('C2 同 HEAD 编辑正文补齐回执：红 → 绿，无需空提交', () => {
    const incomplete = makeBody({ f6: { product: null } });
    expectCodes(run(incomplete), 'receipt-missing-product');
    expectPass(run(makeBody()));
  });
});

// ---------- D. 唯一归属反例 ----------

describe('D. 唯一归属反例', () => {
  it('D1 #109 形态：Issue 声明 Codex，PR owner/实现者写开发一 → owner-mismatch', () => {
    const r = run(makeBody(), makeCtx({ issueImpl: 'Codex' }));
    expectCodes(r, 'owner-mismatch');
  });

  it('D1 变体：owner 行 Codex 与声明一致、字段6实现者写开发一 → owner-codex-implementer', () => {
    const body = makeBody({ owner: { impl: 'Codex' }, f6: { implementer: '开发一' } });
    expectCodes(run(body, makeCtx({ issueImpl: 'Codex' })), 'owner-codex-implementer');
  });

  it('D2 声明与实现者均为 Codex，但测试一回执头为 Codex → receipt-role-author', () => {
    const body = makeBody({ owner: { impl: 'Codex' }, f6: { implementer: 'Codex' } });
    const ctx = makeCtx({ issueImpl: 'Codex', test1CommentOpts: { headerRole: 'Codex' } });
    expectCodes(run(body, ctx), 'receipt-role-author');
  });

  const otherSameTask = {
    number: 1000,
    draft: false,
    body: `## 1. 关联任务与范围\n\n任务:#${TASK}|唯一实现者:开发二|现有在途PR:无\n另一实现尝试。\n`,
  };

  it('D3 #118 duplicate 形态：同任务在途 PR 存在且声明无 → duplicate-task-pr + owner-inflight-mismatch', () => {
    const r = run(makeBody(), makeCtx({ openPulls: [otherSameTask] }));
    expectCodes(r, 'duplicate-task-pr', 'owner-inflight-mismatch');
    expect(r.failures.find((f: any) => f.code === 'duplicate-task-pr').message).toContain('1000');
  });

  it('D4 如实声明现有在途PR仍必红（声明不豁免）→ duplicate-task-pr 且无 mismatch', () => {
    const r = run(makeBody({ owner: { inflight: '#1000' } }), makeCtx({ openPulls: [otherSameTask] }));
    expectCodes(r, 'duplicate-task-pr');
    expectNoCodes(r, 'owner-inflight-mismatch');
  });

  it('D5 另一 open PR 无 owner 行（v2 前在途旧 PR）不猜归属、通过', () => {
    const legacy = {
      number: 1001,
      draft: true,
      body: '## 1. 关联任务与范围\n\n关联 #119 旧形态正文，无 owner 行；非目标：无。\n',
    };
    expectPass(run(makeBody(), makeCtx({ openPulls: [legacy] })));
  });

  it('D5 本 PR 自身出现在 openPulls 中不计入查重', () => {
    const self = { number: PR, draft: false, body: makeBody() };
    expectPass(run(makeBody(), makeCtx({ openPulls: [self] })));
  });
});

// ---------- 规格补例 X（附录 A 其余失败码与 §5.5 契约） ----------

describe('X. 规格补例（附录A余码 / 契约细节）', () => {
  it('X1 Issue 声明行两行 → owner-issue-ambiguous', () => {
    const issueBody = `任务:#${TASK}|唯一实现者:开发一\n任务:#${TASK}|唯一实现者:开发一\n说明。`;
    expectCodes(run(makeBody(), makeCtx({ issueBody })), 'owner-issue-ambiguous');
  });

  it('X2 Issue 误抄 PR 三段式 → owner-issue-format', () => {
    const issueBody = `任务:#${TASK}|唯一实现者:开发一|现有在途PR:无\n说明。`;
    expectCodes(run(makeBody(), makeCtx({ issueBody })), 'owner-issue-format');
  });

  it('X3 Issue 声明任务号与 Issue 编号不一致 → owner-issue-task-mismatch', () => {
    const issueBody = '任务:#120|唯一实现者:开发一\n说明。';
    expectCodes(run(makeBody(), makeCtx({ issueBody })), 'owner-issue-task-mismatch');
  });

  it('X4 实现者行缺失 → receipt-implementer-missing；枚举外 → receipt-format', () => {
    expectCodes(run(makeBody({ f6: { implementer: null } })), 'receipt-implementer-missing');
    expectCodes(run(makeBody({ f6: { implementer: '产品' } })), 'receipt-format');
  });

  it('X5 低风险缺测试一 → receipt-missing-test1', () => {
    expectCodes(run(lowBody({ f6: { ...LOW, test1: null } })), 'receipt-missing-test1');
  });

  it('X6 未验证:无 与明细并存 → unverified-format；头行后无明细 → unverified-incomplete', () => {
    const both = makeBody({
      f6: {
        unverified: [
          '未验证:无',
          '- 非阻塞:真实设备观感未验|理由:本机没有可用真机设备|影响:仅影响真机观感确认范围|补验:用户真机截图后由测试一复核',
        ],
      },
    });
    expectCodes(run(both), 'unverified-format');
    expectCodes(run(makeBody({ f6: { unverified: ['未验证:'] } })), 'unverified-incomplete');
  });

  it('X7 评论正文为空 → comment-empty', () => {
    const ctx = makeCtx({ comments: { [ID1]: commentEntry(ID1, '') } });
    expectCodes(run(makeBody(), ctx), 'comment-empty');
  });

  it('X8 评论必填行重复（两行范围）→ comment-duplicate-line', () => {
    const body = testComment('测试一', { extra: ['范围:重复出现的范围说明文字内容'] });
    expectCodes(run(makeBody(), makeCtx({ test1Comment: body })), 'comment-duplicate-line');
  });

  it('X9 评论未验证:无 与明细并存 → comment-unverified-format', () => {
    const r = run(
      makeBody(),
      makeCtx({
        test1CommentOpts: {
          unverified: [
            '未验证:无',
            '未验证:真实设备观感|理由:本机没有可用真机设备|影响:仅影响真机观感确认|补验:用户真机截图后复核',
          ],
        },
      }),
    );
    expectCodes(r, 'comment-unverified-format');
  });

  it('X10 非纯文档测试一槽位为独立审阅头 → comment-role-mismatch', () => {
    const r = run(makeBody(), makeCtx({ test1CommentOpts: { headerRole: '独立审阅' } }));
    expectCodes(r, 'comment-role-mismatch');
  });

  it('X11 测试二槽位头为测试一（角色互串）→ comment-role-mismatch', () => {
    const r = run(makeBody(), makeCtx({ test2CommentOpts: { headerRole: '测试一' } }));
    expectCodes(r, 'comment-role-mismatch');
  });

  it('X12 产品头为实现者枚举（开发二）→ receipt-role-author', () => {
    const r = run(makeBody(), makeCtx({ productCommentOpts: { headerRole: '开发二' } }));
    expectCodes(r, 'receipt-role-author');
  });

  it('X13 apiFailures 并入 failures 的 field 映射（§5.5）', () => {
    const ctx = makeCtx({
      issue: null,
      apiFailures: [
        { code: 'owner-issue-not-found', message: '任务 Issue 不存在' },
        { code: 'comment-not-found', message: '回执评论不存在' },
        { code: 'api-network', message: '网络失败' },
      ],
    });
    const r = run(makeBody(), ctx);
    const byCode = Object.fromEntries(r.failures.map((f: any) => [f.code, f.field]));
    expect(byCode['owner-issue-not-found']).toBe('1. 关联任务与范围');
    expect(byCode['comment-not-found']).toBe('6. 独立测试与未验证');
    expect(byCode['api-network']).toBe('API 回读');
  });

  it('X14 PR_DRAFT 非 true/false → draft-flag-invalid 且按 ready 严格', async () => {
    const { fetchImpl } = makeStub();
    const env = makeEnv({ draft: 'yes' });
    const { ctx, result } = await collectAndCheck(env, fetchImpl);
    expect(ctx.draft).toBe(false);
    expect(result.ok).toBe(false);
    expect(allCodes(ctx, result)).toContain('draft-flag-invalid');
  });

  it('X15 同一字段多条 failure 逐项列出不吞项（缺产品+阻塞非零+未验证缺失）', () => {
    const r = run(makeBody({ f6: { product: null, blocking: '阻塞问题:3', unverified: [] } }));
    expectCodes(r, 'receipt-missing-product', 'blocking-nonzero', 'unverified-missing');
  });
});

// ---------- E. 不追溯与不增授权（静态守卫 + 旧字段回归） ----------

describe('E. 不追溯与不增授权', () => {
  const yml = readFileSync(new URL('../.github/workflows/harness.yml', import.meta.url), 'utf8');
  const scriptSrc = readFileSync(new URL('../scripts/harness-check.mjs', import.meta.url), 'utf8');

  it('E1 workflow 守卫：三项 read、无 write、无 pull_request_target、事件与 env 齐全', () => {
    expect(yml).toContain('contents: read');
    expect(yml).toContain('pull-requests: read');
    expect(yml).toContain('issues: read');
    expect(yml).not.toMatch(/:\s*write\b/);
    expect(yml).not.toContain('pull_request_target');
    for (const t of ['opened', 'synchronize', 'reopened', 'edited', 'ready_for_review', 'converted_to_draft']) {
      expect(yml).toContain(t);
    }
    for (const e of ['PR_BODY', 'PR_HEAD_SHA', 'PR_DRAFT', 'PR_NUMBER', 'PR_REPO', 'GITHUB_TOKEN']) {
      expect(yml).toContain(`${e}:`);
    }
  });

  it('E2 脚本静态守卫：无写请求、无 shell 拼接、无 API base env 读取', () => {
    expect(scriptSrc).not.toMatch(/method:\s*['"`](POST|PATCH|PUT|DELETE)/);
    expect(scriptSrc).not.toContain('GITHUB_API_URL');
    expect(scriptSrc).not.toMatch(/child_process|execSync|spawnSync/);
    expect(scriptSrc).toContain('api.github.com');
  });

  it('E3 CLI 输出守卫：绿/草稿文案含非验收非合并授权声明，草稿残缺 exit 0、正式残缺 exit 1', () => {
    expect(scriptSrc).toContain('非验收结论');
    expect(scriptSrc).toContain('非合并授权');
    const script = new URL('../scripts/harness-check.mjs', import.meta.url).pathname;
    const baseEnv = {
      PATH: process.env.PATH ?? '',
      PR_BODY: '待补',
      PR_HEAD_SHA: HEAD,
      PR_NUMBER: String(PR),
      PR_REPO: REPO,
      // 故意不给 GITHUB_TOKEN：CLI 不得打真实网络，api-context-missing 入清单
    };
    const draft = spawnSync('node', [script], {
      env: { ...baseEnv, PR_DRAFT: 'true' },
      encoding: 'utf8',
    });
    expect(draft.status).toBe(0);
    expect(draft.stdout).toContain('草稿模式');
    expect(draft.stdout).toContain('非合并授权');
    const ready = spawnSync('node', [script], {
      env: { ...baseEnv, PR_DRAFT: 'false' },
      encoding: 'utf8',
    });
    expect(ready.status).toBe(1);
  });

  it('E4 旧字段2回归：短 SHA/大写/编造/旧 SHA/双 SHA/无事件 HEAD 码不变', () => {
    expectCodes(run(makeBody({ field2: `HEAD: ${HEAD.slice(0, 7)}` })), 'sha-format');
    expectCodes(run(makeBody({ field2: `HEAD: ${HEAD.toUpperCase()}` })), 'sha-format');
    expectCodes(run(makeBody({ field2: `HEAD: ${'deadbeef'.repeat(5)}` })), 'sha-mismatch');
    expectCodes(run(makeBody({ field2: `HEAD: ${OLD_HEAD}` })), 'sha-mismatch');
    expectCodes(run(makeBody({ field2: `HEAD: ${HEAD}\n另一提交 ${OLD_HEAD}` })), 'sha-ambiguous');
    const ctx = makeCtx();
    delete ctx.headSha;
    expectCodes(run(makeBody(), ctx), 'sha-no-event');
  });

  it('E4 旧字段2带标注基线 SHA 仍通过', () => {
    expectPass(run(makeBody({ field2: `HEAD: ${HEAD}\n基线 base：${OLD_HEAD}` })));
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('E4 逐字段缺失：删字段 %i 报 missing', (n) => {
    const r = run(makeBody({ omit: [n] }));
    expect(r.ok).toBe(false);
    expect(
      r.failures.some((f: any) => f.field === TITLES[n - 1] && f.code === 'missing'),
    ).toBe(true);
  });

  it('E4 旧字段3/4/5/7/8 形状回归：占位/无证据仍红', () => {
    expect(run(makeBody({ field3: '待补' })).ok).toBe(false);
    expect(run(makeBody({ field4: '只有结论没有条目说明文字凑够长度继续补充说明' })).ok).toBe(false);
    expect(run(makeBody({ field5: '不适用' })).ok).toBe(false);
    expect(run(makeBody({ field7: '无' })).ok).toBe(false);
    expect(run(makeBody({ field8: '待定' })).ok).toBe(false);
    const renamed = run(makeBody().replace('## 7. 回退', '## 7. 回滚方案'));
    expect(
      renamed.failures.some((f: any) => f.field === '7. 回退' && f.code === 'missing'),
    ).toBe(true);
  });

  it('E4 草稿/正式同清单：残缺正文 draft ok=true 且 failures 非空、ready 必红', () => {
    const incomplete = makeBody({ f6: { product: null, blocking: '阻塞问题:1' } });
    const draft = run(incomplete, makeCtx({ draft: true }));
    const ready = run(incomplete, makeCtx({ draft: false }));
    expect(draft.ok).toBe(true);
    expect(draft.failures.length).toBeGreaterThan(0);
    expect(ready.ok).toBe(false);
    expect(codes(draft).sort()).toEqual(codes(ready).sort());
  });
});

// ---------- F. 真实路径风险下限（Codex #120 预核查 P1 反例） ----------
// 正文无高风险关键词、声明低风险（只有测试一+产品）时，真实高风险文件
// 仍须 fail risk-underdeclared，不得靠自然措辞绕过测试二。

describe('F. 真实路径风险下限（防低风险绕过测试二）', () => {
  it.each([
    ['content/questions.json', '题库放行'],
    ['content/cases.json', '题库放行'],
    ['src/domain/bank.ts', '题库放行'],
    ['web/src/AdminViews.tsx', '题库放行'],
    ['src/domain/ops.ts', '恢复/迁移'],
    ['src/domain/legacy-migrate.ts', '恢复/迁移'],
    ['src/domain/exam.ts', '判分'],
    ['src/domain/prediction.ts', '判分'],
    ['web/src/ExamViews.tsx', '计时'],
    ['src/domain/tokens.ts', '认证'],
    ['web/src/App.tsx', '草稿状态'],
    ['web/src/api.ts', '并发/异步交互'],
    ['scripts/harness-check.mjs', '草稿状态'],
    ['.github/workflows/harness.yml', '草稿状态'],
    ['tests/harness-check-v2.test.ts', '草稿状态'],
    ['src/db/migrations.ts', '恢复/迁移'],
    ['src/content/seed.ts', '题库放行'],
    ['web/src/examTimer.ts', '计时'],
    ['web/src/simulationDraft.ts', '草稿状态'],
    ['src/server/bank-routes.ts', '题库放行'],
    ['src/domain/learning.ts', '判分'],
    ['content/imports/2026.json', '题库放行'],
    ['src/cli.ts', '恢复/迁移'],
    ['src/server/app.ts', '认证'],
    ['.github/workflows/ci.yml', '草稿状态'],
  ])('F1 低风险改 %s → risk-underdeclared（%s）', (path, category) => {
    const r = run(lowBody(), makeCtx({ changedFiles: [path as string] }));
    expectCodes(r, 'risk-underdeclared');
    expect(r.failures.find((f: any) => f.code === 'risk-underdeclared').message).toContain(category);
    expect(r.failures.find((f: any) => f.code === 'risk-underdeclared').message).toContain(path);
  });

  it('F2 纯样式低风险正常通过（styles.css 不升级）', () => {
    expectPass(run(lowBody(), makeCtx({ changedFiles: ['web/src/styles.css'] })));
  });

  it('F2 文档路径不触发路径下限（auth-guide.md 低风险通过）', () => {
    expectPass(run(lowBody(), makeCtx({ changedFiles: ['docs/auth-guide.md', 'web/src/styles.css'] })));
  });

  it('F3 ExamViews 高风险类别齐全（计时,草稿状态,并发/异步交互）双测试通过', () => {
    const body = makeBody({ f6: { risk: '风险等级:高风险|类别:计时,草稿状态,并发/异步交互' } });
    expectPass(run(body, makeCtx({ changedFiles: ['web/src/ExamViews.tsx'] })));
  });

  it('F4 ExamViews 高风险只报计时 → risk-category-missing 漏报草稿/并发', () => {
    const body = makeBody({ f6: { risk: '风险等级:高风险|类别:计时' } });
    const r = run(body, makeCtx({ changedFiles: ['web/src/ExamViews.tsx'] }));
    expectCodes(r, 'risk-category-missing');
    const msg = r.failures.find((f: any) => f.code === 'risk-category-missing').message;
    expect(msg).toContain('草稿状态');
    expect(msg).toContain('并发/异步交互');
  });

  it('F5 harness 门禁本身高风险双测试回归（草稿状态）通过', () => {
    expectPass(run(makeBody(), makeCtx({
      changedFiles: ['scripts/harness-check.mjs', '.github/workflows/harness.yml', 'tests/harness-check-v2.test.ts'],
    })));
  });
});
