// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// PR 正文 harness 检查 v2（#119）：独立测试/产品回执强门禁与唯一任务归属。
//
// 在八固定标题字段与证据形状检查之上，字段 1 验唯一 owner 行与任务 Issue
// 声明行一致并查重同任务在途 PR；字段 6 只接受固定回执行，permalink 指向
// 本仓本 PR 评论，经 GitHub API 回读原评论逐项校验角色/任务/HEAD/结论/阻塞
// 与固定结构。旧「独立测试主张 OR 未验三要素」二选一已废除：无回执时写
// 理由/影响/补验不能替代回执，「带问题通过」等模糊结论一律不算通过。
//
// 边界：共享账号下不能证明不同模型/真实执行。本检查只验回执存在性与
// 一致性，不验评论作者身份、不验测试是否真的跑过、不验结论真伪。
// harness 绿 ≠ 验收通过 ≠ 合并授权；Codex 对当前 HEAD 的明确验收与
// 合并授权仍是独立门禁。
//
// 模式只由 GitHub draft 标志决定：草稿只警告（exit 0），ready 严格
// （任一失败 exit 1）。正文与上下文经 env 传入，禁止把正文拼进 shell；
// API host 写死 api.github.com，只发只读 GET，不跟随重定向，不抓取
// 正文/评论中的任意网址，token 永不写入日志或 failure message。

import { pathToFileURL } from 'node:url';

export const FIELDS = [
  { n: 1, title: '关联任务与范围', min: 30, hint: '写 owner 行「任务:#<任务号>|唯一实现者:<开发一|开发二|Muse|Codex>|现有在途PR:<无|#号列表>」（须与任务 Issue 声明行一致），并写目标范围与「非目标：…」实质分句' },
  { n: 2, title: 'HEAD', min: 0, hint: '写一行 HEAD: <40位小写hex>，且须等于 PR 当前 head.sha（先推送、后回填正文）' },
  { n: 3, title: '差异范围', min: 30, hint: '写文件数（如 7 文件）或具体路径，并说明改动范围' },
  { n: 4, title: '验收项证据', min: 30, hint: '逐项写「预期 … 实际 …」并附证据（路径/命令/链接/数字）' },
  { n: 5, title: '开发自测', min: 20, hint: '写命令（如 npm test）与结果（如 202/202）；纯文档写不适用+理由+替代检查及结果' },
  { n: 6, title: '独立测试与未验证', min: 0, hint: '按固定行写风险等级/实现者/测试一/测试二/产品验收回执 permalink/阻塞问题:0/未验证；先草稿开 PR，测试与产品在本 PR 评论发表固定结构回执后回填 permalink 再转 ready' },
  { n: 7, title: '回退', min: 20, hint: '写回退对象（如 revert 本 PR）与数据/迁移影响分句（无变更亦须明说）' },
  { n: 8, title: '可流转至（下一负责方）', min: 12, hint: '写具名下一负责方与待办动作；阻塞写阻塞原因+解除条件+负责方' },
];

const FIELD1 = '1. 关联任务与范围';
const FIELD6 = '6. 独立测试与未验证';
const IMPLEMENTERS = ['开发一', '开发二', 'Muse', 'Codex'];
const RISK_CATEGORIES = ['判分', '题库放行', '恢复/迁移', '计时', '认证', '草稿状态', '并发/异步交互'];

const PLACEHOLDERS = [
  /待补|待填|待定|暂无|示例/g,
  /\bTBD\b|\bTODO\b/gi,
  /\bxxx+\b/gi,
  /…|\.\.\./g,
  /(?<![\u4e00-\u9fff])略(?![\u4e00-\u9fff])/g,
];

// 剥除必填关键词后计量，防关键词堆砌凑字数。
const KEYWORDS = [
  '关联任务与范围', '差异范围', '验收项证据', '开发自测', '独立测试与未验证',
  '可流转至', '下一负责方', '非目标', '不适用', '未验证', '未验', '全量',
  '预期', '实际', '回退', 'HEAD',
];

function stripPlaceholders(text) {
  let out = text;
  let found = false;
  for (const re of PLACEHOLDERS) {
    if (re.test(out)) found = true;
    re.lastIndex = 0;
    out = out.replace(re, ' ');
  }
  return { text: out, found };
}

function hasPlaceholder(text) {
  return stripPlaceholders(text).found;
}

function effectiveChars(text) {
  let t = stripPlaceholders(String(text ?? '')).text;
  for (const k of KEYWORDS) t = t.split(k).join(' ');
  const m = t.match(/[0-9A-Za-z\u4e00-\u9fff]/g);
  return m ? m.length : 0;
}

// 按固定二级标题切分；先剥 HTML 注释（模板指引不算正文）。
function parseFields(body) {
  const clean = String(body ?? '').replace(/<!--[\s\S]*?-->/g, ' ');
  const sections = new Map();
  const headingRe = /^##\s+(\d+)\.\s*(.+?)\s*$/gm;
  const heads = [...clean.matchAll(headingRe)];
  for (let i = 0; i < heads.length; i++) {
    const start = heads[i].index + heads[i][0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index : clean.length;
    const key = `${heads[i][1]}. ${heads[i][2].trim()}`;
    if (!sections.has(key)) sections.set(key, clean.slice(start, end));
  }
  return sections;
}

function linesOf(text) {
  return String(text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

const EVIDENCE = /https?:\/\/|[\w.-]+\/[\w./-]+|\b(?:npm|pnpm|yarn|node|vitest|tsc|npx)\b|\d/;
const COMMAND = /\b(?:npm|pnpm|yarn|node|vitest|tsc|npx)\b/;
const RESULT = /\d+\s*\/\s*\d+|退出码\s*[:：]?\s*0|exit\s*[:=]?\s*0|\d+\s*(?:个)?通过|通过\s*\d+/;

// 未验三要素：理由/影响/补验等词，或分号分隔的三个实质分句。
// 仅用于字段 6 之外的旧形状规则；字段 6 已改固定回执，未验不能替代回执。
function hasUnverifiedThree(text) {
  const labelled =
    /(理由|原因)/.test(text) && /影响/.test(text) && /(补验|下一步|补测|时机)/.test(text);
  if (labelled) return true;
  const clauses = text
    .split(/[；;]/)
    .map((c) => c.trim())
    .filter((c) => effectiveChars(c) >= 6);
  return clauses.length >= 3;
}

function unverifiedClaim(text) {
  const t = text.replace(/无未验证|没有未验证|无未验|未验证项|未验项/g, ' ');
  return /未验|无独立测试|没有独立测试/.test(t);
}

// ---------- 字段 1：唯一 owner 行（规格 §1） ----------

// 候选行：以「任务:#」开头（中文冒号形态也认作候选，以便报 owner-format
// 并给出期望格式，而不是误报缺失）。
const OWNER_CANDIDATE = /^任务[:：]#/;
const OWNER_LOOSE = /^任务:#([1-9]\d*)\|唯一实现者:([^|]+)\|现有在途PR:(.+)$/;
const OWNER_EXPECTED =
  '期望整行格式「任务:#<任务号>|唯一实现者:<开发一|开发二|Muse|Codex>|现有在途PR:<无|#号,#号>」（半角冒号/竖线/逗号、无空格）';

function ownerCandidates(text) {
  return linesOf(text).filter((l) => OWNER_CANDIDATE.test(l));
}

// 解析字段 1 owner 行。返回 { task, impl, inflight, inflightValid, implValid }
// 或 null（缺失/多行/格式错时无权威任务号）；失败经 fail 逐项点名。
function parseOwner(text, ctx, fail) {
  const candidates = ownerCandidates(text);
  if (candidates.length === 0) {
    fail(FIELD1, 'owner-missing', `字段 1 缺 owner 行；${OWNER_EXPECTED}，且任务 Issue 正文须先有声明行「任务:#<任务号>|唯一实现者:<实现者>」`);
    return null;
  }
  if (candidates.length > 1) {
    fail(FIELD1, 'owner-ambiguous', `字段 1 出现 ${candidates.length} 行 owner 行候选（${candidates.join('；')}），只保留一行；${OWNER_EXPECTED}`);
    return null;
  }
  const line = candidates[0];
  const m = line.match(OWNER_LOOSE);
  if (!m) {
    fail(FIELD1, 'owner-format', `owner 行格式错误，实际「${line}」；${OWNER_EXPECTED}`);
    return null;
  }
  const task = Number(m[1]);
  const impl = m[2];
  const implValid = IMPLEMENTERS.includes(impl);
  if (!implValid) {
    fail(FIELD1, 'owner-enum', `唯一实现者实际「${impl}」不在枚举 {开发一, 开发二, Muse, Codex} 内（产品/测试/创意/UI 不是实现者）；${OWNER_EXPECTED}`);
  }
  let inflight = [];
  let inflightValid = true;
  const inflightRaw = m[3];
  if (inflightRaw !== '无') {
    if (!/^#[1-9]\d*(,#[1-9]\d*)*$/.test(inflightRaw)) {
      inflightValid = false;
      fail(FIELD1, 'owner-inflight-format', `现有在途PR 实际「${inflightRaw}」格式错误；期望「无」或升序无重复的 PR 号列表（如 #118,#120，半角逗号、无空格）`);
    } else {
      inflight = inflightRaw.split(',').map((s) => Number(s.slice(1)));
      const ascending = inflight.every((v, i) => i === 0 || v > inflight[i - 1]);
      if (!ascending) {
        inflightValid = false;
        fail(FIELD1, 'owner-inflight-format', `现有在途PR 实际「${inflightRaw}」未升序或有重复；期望升序无重复列表（如 #118,#120）`);
      } else if (ctx.prNumber !== undefined && inflight.includes(ctx.prNumber)) {
        inflightValid = false;
        fail(FIELD1, 'owner-inflight-self', `现有在途PR 实际「${inflightRaw}」包含本 PR 自身 #${ctx.prNumber}；只列其他同任务在途 PR，无则写「无」`);
      }
    }
  }
  return { task, impl, implValid, inflight, inflightValid, raw: line };
}

// 任务 Issue 声明行与 PR owner 行一致性（规格 §1.2）。
function checkIssue(owner, ctx, fail) {
  if (!owner) return;
  const issue = ctx.issue;
  if (issue === undefined) return; // api-context-missing 已另报
  if (issue === null) {
    if (!ctx.apiFailures?.length) {
      fail('API 回读', 'api-context-missing', `任务 Issue #${owner.task} 未回读（issue 为空且无 API 失败记录）；期望经 API 回读声明行后判定，不静默放行`);
    }
    return;
  }
  if (issue.isPullRequest) {
    fail(FIELD1, 'owner-task-is-pr', `任务号 #${owner.task} 实际是 PR 不是 Issue；期望指向任务 Issue 并在其正文写声明行「任务:#${owner.task}|唯一实现者:<实现者>」`);
    return;
  }
  if (issue.state === 'closed') {
    fail(FIELD1, 'owner-task-closed', `任务 Issue #${owner.task} 已关闭；期望重开该 Issue 或新建任务并写声明行后再交验`);
  }
  const clean = String(issue.body ?? '').replace(/<!--[\s\S]*?-->/g, ' ');
  const candidates = linesOf(clean).filter((l) => OWNER_CANDIDATE.test(l));
  if (candidates.length === 0) {
    fail(FIELD1, 'owner-issue-undeclared', `任务 Issue #${owner.task} 正文缺声明行（散文不算声明）；在 Issue 正文补一行「任务:#${owner.task}|唯一实现者:<开发一|开发二|Muse|Codex>」`);
    return;
  }
  if (candidates.length > 1) {
    fail(FIELD1, 'owner-issue-ambiguous', `任务 Issue #${owner.task} 正文出现 ${candidates.length} 行声明行候选（${candidates.join('；')}），只保留一行「任务:#${owner.task}|唯一实现者:<实现者>」`);
    return;
  }
  const m = candidates[0].match(/^任务:#([1-9]\d*)\|唯一实现者:([^|]+)$/);
  if (!m || !IMPLEMENTERS.includes(m[2])) {
    fail(FIELD1, 'owner-issue-format', `任务 Issue #${owner.task} 声明行格式错误，实际「${candidates[0]}」；期望两段式「任务:#${owner.task}|唯一实现者:<开发一|开发二|Muse|Codex>」（不要把 PR 三段式整行抄进 Issue，删第三段）`);
    return;
  }
  const declaredTask = Number(m[1]);
  const declaredImpl = m[2];
  if (declaredTask !== issue.number) {
    fail(FIELD1, 'owner-issue-task-mismatch', `Issue 声明行任务号 #${declaredTask} 与 Issue 编号 #${issue.number} 不一致；期望声明行任务号与 Issue 编号相同`);
    return;
  }
  if (!owner.implValid) return; // owner-enum 已报，不叠加同根因
  if (owner.task !== issue.number || owner.impl !== declaredImpl) {
    fail(FIELD1, 'owner-mismatch', `PR owner 行与 Issue 声明不一致：Issue 声明「任务:#${issue.number}|唯一实现者:${declaredImpl}」，PR 实际「任务:#${owner.task}|唯一实现者:${owner.impl}」；期望两者任务号与唯一实现者完全相同，改 PR owner 行或先在 Issue 更正声明`);
  }
}

// 同任务在途 PR 查重（规格 §1.4）：声明是如实义务，不是豁免开关。
function checkDuplicate(owner, ctx, fail) {
  if (!owner || !Array.isArray(ctx.openPulls)) return;
  const same = [];
  for (const pr of ctx.openPulls) {
    if (!pr || pr.number === ctx.prNumber) continue;
    const section = parseFields(pr.body ?? '').get(FIELD1);
    if (section === undefined) continue;
    const hit = ownerCandidates(section).some((l) => {
      const m = l.match(/^任务:#([1-9]\d*)\|/);
      return m && Number(m[1]) === owner.task;
    });
    if (hit) same.push(pr.number);
  }
  same.sort((a, b) => a - b);
  if (same.length > 0) {
    fail(FIELD1, 'duplicate-task-pr', `任务 #${owner.task} 已有同任务在途 PR ${same.map((n) => `#${n}`).join('、')}；期望关闭/合并其一，或拆分新任务号后重开（声明现有在途PR 不豁免）`);
  }
  if (owner.inflightValid) {
    const declared = owner.inflight;
    const equal = declared.length === same.length && declared.every((v, i) => v === same[i]);
    if (!equal) {
      fail(FIELD1, 'owner-inflight-mismatch', `现有在途PR 声明与 API 实查不一致：声明「${declared.length ? declared.map((n) => `#${n}`).join(',') : '无'}」，实查同任务在途「${same.length ? same.map((n) => `#${n}`).join(',') : '无'}」；期望如实声明，且唯一能通过的组合是声明「无」且实查为空`);
    }
  }
}

// ---------- 字段 6：固定回执语法（规格 §2） ----------

const RISK_LINE = new RegExp(
  `^风险等级:(高风险|低风险|纯文档)\\|类别:(无|(${RISK_CATEGORIES.join('|')})(,(${RISK_CATEGORIES.join('|')}))*)$`,
);
const RECEIPT_LINE = /^(测试一|测试二|产品验收):结论([^|]+)\|HEAD=([^|]+)\|回执=(\S+)$/;
const RECEIPT_EXPECTED =
  '期望固定行「<测试一|测试二|产品验收>:结论通过|HEAD=<40位小写hex>|回执=<本PR评论permalink>」';

// 解析字段 6 固定行。返回 { level, categories, riskValid, implementer,
// receipts: Map<role, {head, permalink, id}>, test2Na }；逐项失败经 fail 点名。
function parseField6(text, ctx, fail) {
  const out = {
    level: null,
    categories: [],
    riskValid: false,
    implementer: null,
    receipts: new Map(),
    test2Na: false,
  };
  const seen = new Map(); // kind -> count
  let maxOrder = -1;
  const orderOf = (kind) =>
    ({ risk: 0, implementer: 1, 测试一: 2, 测试二: 3, 产品验收: 4, blocking: 5, unverified: 6 })[kind];
  const noteOrder = (kind, line) => {
    const idx = orderOf(kind);
    if (idx < maxOrder) {
      fail(FIELD6, 'receipt-order', `字段 6 行序错乱：「${line}」出现在更靠后的固定行之后；期望顺序 风险等级→实现者→测试一→测试二→产品验收→阻塞问题→未验证`);
    } else {
      maxOrder = idx;
    }
  };

  const unverifiedLines = [];
  for (const line of linesOf(text)) {
    let kind = null;
    if (line.startsWith('风险等级:')) kind = 'risk';
    else if (line.startsWith('实现者:')) kind = 'implementer';
    else if (line.startsWith('测试一:')) kind = '测试一';
    else if (line.startsWith('测试二:')) kind = '测试二';
    else if (line.startsWith('产品验收:')) kind = '产品验收';
    else if (line.startsWith('阻塞问题:')) kind = 'blocking';
    else if (line.startsWith('未验证:') || line.startsWith('- 非阻塞:')) kind = 'unverified';

    if (kind === null) {
      fail(FIELD6, 'receipt-format', `字段 6 只允许固定行，自由文字行「${line}」不算证据；${RECEIPT_EXPECTED}，未验理由/影响/补验不能替代回执`);
      continue;
    }
    const count = (seen.get(kind) ?? 0) + 1;
    seen.set(kind, count);
    const isReceiptRole = kind === '测试一' || kind === '测试二' || kind === '产品验收';
    if (count > 1 && kind !== 'unverified') {
      if (isReceiptRole) {
        fail(FIELD6, 'receipt-duplicate-role', `字段 6 角色「${kind}」出现 ${count} 行（「${line}」），每类恰一行；测试一与测试二必须是两个不同角色行`);
      } else if (kind === 'risk') {
        fail(FIELD6, 'risk-format', `风险行重复出现（「${line}」），只保留一行「风险等级:<高风险|低风险|纯文档>|类别:<无|类别列表>」`);
      } else if (kind === 'blocking') {
        fail(FIELD6, 'blocking-format', `阻塞行重复出现（「${line}」），只保留一行「阻塞问题:0」`);
      } else {
        fail(FIELD6, 'receipt-format', `字段 6「${kind}」行重复出现（「${line}」），每类恰一行`);
      }
      continue;
    }
    noteOrder(kind, line);

    if (kind === 'risk') {
      const m = line.match(RISK_LINE);
      const levelGuess = line.match(/^风险等级:(高风险|低风险|纯文档)\|/);
      if (levelGuess) out.level = levelGuess[1];
      if (!m) {
        fail(FIELD6, 'risk-format', `风险行格式错误，实际「${line}」；期望「风险等级:<高风险|低风险|纯文档>|类别:<无|${RISK_CATEGORIES.join('/')}>」，高风险类别不得为无，低风险/纯文档类别必须为无`);
      } else {
        out.level = m[1];
        out.categories = m[2] === '无' ? [] : m[2].split(',');
        const dup = out.categories.length !== new Set(out.categories).size;
        if (dup) {
          fail(FIELD6, 'risk-format', `风险行类别重复，实际「${line}」；类别列表内不得重复`);
        } else if (out.level === '高风险' && m[2] === '无') {
          fail(FIELD6, 'risk-format', `高风险类别不得为「无」，实际「${line}」；写明命中的高风险类别（${RISK_CATEGORIES.join('/')}）`);
        } else if (out.level !== '高风险' && m[2] !== '无') {
          fail(FIELD6, 'risk-format', `${out.level}类别必须为「无」，实际「${line}」；带高风险类别须改声明高风险并补双独立测试`);
        } else {
          out.riskValid = true;
        }
      }
    } else if (kind === 'implementer') {
      const value = line.slice('实现者:'.length);
      if (!IMPLEMENTERS.includes(value)) {
        fail(FIELD6, 'receipt-format', `实现者行实际「${line}」不在枚举 {开发一, 开发二, Muse, Codex} 内；期望「实现者:<与任务声明相同的实现者>」`);
      } else {
        out.implementer = value;
      }
    } else if (isReceiptRole) {
      parseReceiptLine(kind, line, ctx, out, fail);
    } else if (kind === 'blocking') {
      if (line === '阻塞问题:0') {
        // 通过
      } else if (/^阻塞问题:[1-9]\d*$/.test(line)) {
        fail(FIELD6, 'blocking-nonzero', `阻塞问题实际「${line.slice('阻塞问题:'.length)}」，期望 0；阻塞清零后改判明确通过，遗留非阻塞项转入未验证明细`);
      } else {
        fail(FIELD6, 'blocking-format', `阻塞行格式错误，实际「${line}」；只接受精确行「阻塞问题:0」`);
      }
    } else if (kind === 'unverified') {
      unverifiedLines.push(line);
    }
  }

  if (!seen.has('risk')) {
    fail(FIELD6, 'risk-missing', `字段 6 缺风险行；期望首行「风险等级:<高风险|低风险|纯文档>|类别:<无|类别列表>」`);
  }
  if (!seen.has('implementer')) {
    fail(FIELD6, 'receipt-implementer-missing', `字段 6 缺实现者行；期望「实现者:<与任务声明相同的实现者>」`);
  }
  if (!seen.has('测试一')) {
    fail(FIELD6, 'receipt-missing-test1', `字段 6 缺测试一回执行；${RECEIPT_EXPECTED}（纯文档由独立审阅回执填充测试一槽位）`);
  }
  if (!seen.has('测试二')) {
    fail(FIELD6, 'receipt-missing-test2', `字段 6 缺测试二行；高风险须测试二回执，低风险/纯文档写「测试二:不适用|理由:<低风险|纯文档>」或附真实回执`);
  }
  if (!seen.has('产品验收')) {
    fail(FIELD6, 'receipt-missing-product', `字段 6 缺产品验收回执行（任何风险等级都必需）；${RECEIPT_EXPECTED}`);
  }
  if (!seen.has('blocking')) {
    fail(FIELD6, 'blocking-missing', `字段 6 缺阻塞行；只接受精确行「阻塞问题:0」`);
  }
  checkUnverifiedSegment(unverifiedLines, fail);

  // 评论 ID 两两不同（同一评论不能同时充当测试与产品）。
  const byId = new Map();
  for (const [role, r] of out.receipts) {
    if (!r.id) continue;
    if (byId.has(r.id)) {
      fail(FIELD6, 'receipt-duplicate-id', `回执评论 ID ${r.id} 被「${byId.get(r.id)}」与「${role}」共用；期望三条回执各指向不同评论，作者不自批、测试与产品不共用`);
    } else {
      byId.set(r.id, role);
    }
  }
  return out;
}

function parseReceiptLine(role, line, ctx, out, fail) {
  if (line.startsWith(`${role}:不适用`)) {
    if (role !== '测试二') {
      fail(FIELD6, 'receipt-format', `${role}不接受不适用行，实际「${line}」；${RECEIPT_EXPECTED}`);
      return;
    }
    const na = line.match(/^测试二:不适用\|理由:(低风险|纯文档)$/);
    if (!na) {
      fail(FIELD6, 'receipt-format', `测试二不适用行格式错误，实际「${line}」；只接受「测试二:不适用|理由:低风险」或「测试二:不适用|理由:纯文档」`);
      return;
    }
    if (out.level === '高风险') {
      fail(FIELD6, 'receipt-missing-test2', `高风险必须有测试二回执，不适用行「${line}」不算；补测试二固定结构回执评论后回填 permalink`);
      return;
    }
    if ((out.level === '低风险' && na[1] !== '低风险') || (out.level === '纯文档' && na[1] !== '纯文档')) {
      fail(FIELD6, 'receipt-format', `测试二不适用理由与风险等级不符：风险等级「${out.level}」，实际「${line}」；期望理由与等级相同`);
      return;
    }
    out.test2Na = true;
    return;
  }

  const m = line.match(RECEIPT_LINE);
  if (!m || m[1] !== role) {
    fail(FIELD6, 'receipt-format', `${role}回执行格式错误，实际「${line}」；${RECEIPT_EXPECTED}`);
    return;
  }
  const [, , conclusion, head, permalink] = m;
  if (conclusion !== '通过') {
    fail(FIELD6, 'receipt-conclusion', `${role}结论实际「${conclusion}」，只接受精确值「通过」；「不通过/带问题通过/未验/待补证」一律不算通过，遗留问题清零或转非阻塞未验证并由产品回执背书后改判通过`);
  }
  if (!/^[0-9a-f]{40}$/.test(head)) {
    fail(FIELD6, 'receipt-head-format', `${role}回执 HEAD 实际「${head}」不是 40 位小写 hex；期望当前 HEAD ${ctx.headSha ?? '(未传入)'}`);
  } else if (/^[0-9a-f]{40}$/.test(ctx.headSha ?? '') && head !== ctx.headSha) {
    fail(FIELD6, 'receipt-head-mismatch', `${role}回执 HEAD=${head} 与当前 HEAD=${ctx.headSha} 不一致（旧回执）；新提交后须重新独立测试/验收并回填新回执，不推空提交`);
  }
  const id = parsePermalink(role, permalink, ctx, fail);
  out.receipts.set(role, { head, permalink, id });
}

// Permalink 只解析评论 ID，永不作为请求 URL 抓取（规格 §5.1）。
function parsePermalink(role, permalink, ctx, fail) {
  if (ctx.repo === undefined || ctx.prNumber === undefined) return null; // api-context-missing 已另报
  const prefix = `https://github.com/${ctx.repo}/pull/${ctx.prNumber}#issuecomment-`;
  if (permalink.startsWith(prefix)) {
    const rest = permalink.slice(prefix.length);
    if (/^[1-9]\d*$/.test(rest)) return rest;
    fail(FIELD6, 'receipt-permalink-format', `${role}回执 permalink 实际「${permalink}」评论 ID 段不合法；期望「${prefix}<无前导零正整数>」，无尾斜杠/query/其他 fragment`);
    return null;
  }
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+#issuecomment-[1-9]\d*$/.test(permalink)) {
    fail(FIELD6, 'receipt-permalink-scope', `${role}回执 permalink 实际「${permalink}」指向其他仓库或 PR；期望本仓本 PR 前缀「${prefix}<评论ID>」`);
    return null;
  }
  fail(FIELD6, 'receipt-permalink-format', `${role}回执 permalink 实际「${permalink}」不是本 PR issuecomment permalink；期望「${prefix}<评论ID>」（https、小写 host，不接受 review 链接/纯 ID/短链）`);
  return null;
}

// 未验证另段（规格 §2.5）：非阻塞未验四要素齐全不误拒，回执/阻塞不可降级延期。
function checkUnverifiedSegment(lines, fail) {
  if (lines.length === 0) {
    fail(FIELD6, 'unverified-missing', `字段 6 缺未验证段（必须显式表态）；写「未验证:无」或头行「未验证:」后跟明细「- 非阻塞:<项目>|理由:<理由>|影响:<影响>|补验:<补验方或时机>」`);
    return;
  }
  const noneLines = lines.filter((l) => l === '未验证:无');
  const headLines = lines.filter((l) => l === '未验证:');
  const details = lines.filter((l) => l.startsWith('- 非阻塞:'));
  const other = lines.filter((l) => l !== '未验证:无' && l !== '未验证:' && !l.startsWith('- 非阻塞:'));
  for (const l of other) {
    fail(FIELD6, 'unverified-format', `未验证段格式错误，实际「${l}」；只接受「未验证:无」或头行「未验证:」加明细行「- 非阻塞:<项目>|理由:<理由>|影响:<影响>|补验:<补验方或时机>」`);
  }
  if (noneLines.length > 1) {
    fail(FIELD6, 'unverified-format', `「未验证:无」重复出现 ${noneLines.length} 次，只保留一行`);
  }
  if (noneLines.length > 0 && (headLines.length > 0 || details.length > 0)) {
    fail(FIELD6, 'unverified-format', `「未验证:无」与未验证明细同时出现；二选一：无未验证写一行，有未验证删「无」只留头行加明细`);
    return;
  }
  if (noneLines.length === 1 && details.length === 0 && headLines.length === 0) return;
  if (details.length === 0) {
    if (headLines.length > 0) {
      fail(FIELD6, 'unverified-incomplete', `未验证头行后无明细；补至少一条「- 非阻塞:<项目>|理由:<理由>|影响:<影响>|补验:<补验方或时机>」，或改写「未验证:无」`);
    }
    return;
  }
  if (headLines.length === 0 && noneLines.length === 0) {
    fail(FIELD6, 'unverified-format', `未验证明细缺头行「未验证:」；明细前加头行，或无未验证改写「未验证:无」`);
  }
  for (const line of details) {
    const m = line.match(/^- 非阻塞:([^|]*)\|理由:([^|]*)\|影响:([^|]*)\|补验:([^|]*)$/);
    if (!m) {
      const missing = ['理由', '影响', '补验'].filter((k) => !line.includes(`|${k}:`));
      fail(FIELD6, 'unverified-incomplete', `未验证明细要素不全，实际「${line}」，缺${missing.length ? missing.join('/') : '固定分隔'}；期望「- 非阻塞:<项目>|理由:<理由>|影响:<影响>|补验:<补验方或时机>」四要素齐全`);
      continue;
    }
    const [item, reason, impact, recheck] = [m[1], m[2], m[3], m[4]];
    if (/(独立测试|测试一|测试二|产品验收|回执|阻塞)/.test(item)) {
      fail(FIELD6, 'unverified-blocking-scope', `未验证项目「${item}」属门禁本身，回执与阻塞不可降级为非阻塞未验证延期；补齐回执/清零阻塞后再交验`);
    }
    const parts = [['项目', item], ['理由', reason], ['影响', impact], ['补验', recheck]];
    for (const [name, value] of parts) {
      if (hasPlaceholder(value)) {
        fail(FIELD6, 'unverified-placeholder', `未验证明细「${item}」的${name}含占位词，实际「${value}」；写实质内容（占位词不计字数）`);
      } else if (effectiveChars(value) < 6) {
        fail(FIELD6, 'unverified-incomplete', `未验证明细「${item}」的${name}有效字符 ${effectiveChars(value)} < 6，实际「${value}」；四要素每值至少 6 有效字符`);
      }
    }
  }
}

// ---------- 风险分类下限（规格 §3） ----------

const RISK_RULES = [
  ['判分', /判分|评分|得分计算|答案判定/i, /(scoring|grading|judge)/i],
  ['题库放行', /放行|reviewStatus|题库审核|disputed/i, /(question-bank|seed-questions)/i],
  ['恢复/迁移', /数据库迁移|schema\s*变更|旧库升级|数据恢复|备份恢复|migration/i, /(migrations?\/|schema)/i],
  ['计时', /计时|倒计时|自动交卷|timer|deadline/i, /(timer|countdown)/i],
  ['认证', /认证|登录|鉴权|令牌|session|密码/i, /(auth|login|session)/i],
  ['草稿状态', /草稿状态|草稿恢复|自动保存|暂存/i, /(draft)/i],
  ['并发/异步交互', /并发|竞态|幂等|异步|重复提交|连点|race/i, null],
];

// 真实 ArchLab 路径映射（Codex #120 预核查 P1）：正文措辞可避开关键词，
// 路径下限必须覆盖题源/种子、restore/ops、模考/案例论文大文件与 harness
// 门禁本身；混合大文件（App/ExamViews）保守多类别，不得靠删关键词降级。
// 纯样式（web/src/styles.css）与普通文案文件不在此列，低风险正常通过。
const PATH_RISK_RULES = [
  // 题源与题库管理：content/*.json 为题目/案例/知识点种子数据
  ['题库放行', /(^|\/)content\/.*\.json$|(^|\/)src\/domain\/(bank|offline-source)\.ts$|(^|\/)src\/content\/|(^|\/)src\/server\/bank-routes\.ts$|(^|\/)scripts\/import-past-exam\.mjs$|(^|\/)src\/cli\.ts$|(^|\/)web\/src\/AdminViews\.tsx$|seed/i],
  // 恢复/迁移：ops 含整库恢复校验，种子写入与旧库迁移同属数据面
  ['恢复/迁移', /(^|\/)src\/domain\/(ops|legacy-migrate)\.ts$|(^|\/)src\/db\/(migrations|database)\.ts$|(^|\/)scripts\/migrate-legacy\.ts$|(^|\/)src\/cli\.ts$|seed/i],
  // 判分：模考/案例判分与三科预测评分
  ['判分', /(^|\/)src\/domain\/(exam|prediction|learning|sm2)\.ts$|(^|\/)src\/server\/(exam|learning)-routes\.ts$|(^|\/)web\/src\/simAnswerState\.ts$/i],
  // 计时：模考计时/自动交卷在 ExamViews 与 exam 域
  ['计时', /(^|\/)web\/src\/ExamViews\.tsx$|(^|\/)src\/domain\/exam\.ts$|(^|\/)src\/server\/exam-routes\.ts$/i],
  // 认证：令牌与用户管理
  ['认证', /(^|\/)src\/domain\/(tokens|users)\.ts$|(^|\/)src\/(cli\.ts|server\/(app|config)\.ts|mcp\/server\.ts)$/i],
  // 草稿状态：案例/论文草稿（ExamViews/App/subjectPrep）与 harness 草稿门禁本身
  ['草稿状态', /(^|\/)web\/src\/(App|ExamViews)\.tsx$|(^|\/)web\/src\/(subjectPrep|simAnswerState)\.ts$|(^|\/)scripts\/harness-check\.mjs$|(^|\/)\.github\/workflows\/[^/]+\.yml$|(^|\/)tests\/harness-check(-v2)?\.test\.ts$/i],
  // 并发/异步交互：晚响应/重复提交守卫所在的混合大文件与请求层
  ['并发/异步交互', /(^|\/)web\/src\/(App|ExamViews|AiViews)\.tsx$|(^|\/)web\/src\/(api|subjectPrep|simAnswerState)\.ts$|(^|\/)src\/server\/(ai-routes|app)\.ts$|(^|\/)src\/domain\/ai\.ts$|(^|\/)src\/mcp\/server\.ts$/i],
];

function riskHits(sections, ctx) {
  const hits = new Map(); // category -> source
  for (const n of [1, 3, 4, 5]) {
    const title = FIELDS[n - 1].title;
    const text = sections.get(`${n}. ${title}`) ?? '';
    // 剥否定分句，避免「非目标：不碰模考计时」误触发；只作用于扫描副本。
    const scanned = text.replace(/(非目标|不改|不碰|不动|不涉及|无关|未修改|未改)[^。；;\n]*/g, ' ');
    for (const [category, textRe] of RISK_RULES) {
      if (!hits.has(category) && textRe.test(scanned)) hits.set(category, `字段 ${n}`);
    }
  }
  if (Array.isArray(ctx.changedFiles)) {
    for (const path of ctx.changedFiles) {
      if (/\.(md|txt)$/i.test(String(path))) continue; // 文档路径不触发路径下限
      for (const [category, , pathRe] of RISK_RULES) {
        if (pathRe && !hits.has(category) && pathRe.test(String(path))) {
          hits.set(category, `路径 ${path}`);
        }
      }
      for (const [category, pathRe] of PATH_RISK_RULES) {
        if (!hits.has(category) && pathRe.test(String(path))) {
          hits.set(category, `路径 ${path}`);
        }
      }
    }
  }
  return hits;
}

// ---------- 提交前预检复用入口（#126，同一校验逻辑，不另造规则） ----------

// 风险识别：与 check() 内部风险下限共用 riskHits/parseFields，预检只负责
// 把命中类别与来源提前打印给主控，判定仍以 check() 的失败码为准。
export function identifyRisks(body, changedFiles) {
  const hits = riskHits(parseFields(body), { changedFiles });
  return [...hits.entries()].map(([category, source]) => ({ category, source }));
}

// 三份真实回执格式（与 checkComment 校验的固定结构同源）：头行填入当前
// 任务号与 HEAD，证据类字段留尖括号占位，须由对应独立角色填真实结果后
// 在草稿 PR 评论发表；作者/主控不得替独立角色补签，占位原文送检必失败。
export function receiptTemplates({ task, headSha }) {
  const test = (role) => [
    `[${role}回执] 任务:#${task}|HEAD=${headSha}|结论:通过|阻塞问题:0`,
    '范围:<本次核对范围，至少 10 有效字符>',
    '方法:命令:<命令>|结果:<含数字或通过的结果>',
    '预期:<预期，至少 6 有效字符>',
    '实际:<实测结果，不得与预期完全相同>',
    '证据:<URL/路径/命令词/数字之一，至少 6 有效字符>',
    '未验证:无',
    '下一步:<下一负责方与动作>',
  ].join('\n');
  return [
    { role: '测试一', text: test('测试一') },
    { role: '测试二', text: test('测试二') },
    {
      role: '产品验收',
      text: [
        `[产品验收回执] 任务:#${task}|HEAD=${headSha}|结论:通过|阻塞问题:0`,
        '验收项1:<验收标准>|证据:<证据>|结果:通过',
        '未验证:无',
        '最终结论:通过',
        '下一步:<下一负责方与动作>',
      ].join('\n'),
    },
  ];
}

function checkRiskFloor(parsed, sections, ctx, fail) {
  if (!parsed.riskValid || !parsed.level) return;
  if (parsed.level === '纯文档') {
    if (!Array.isArray(ctx.changedFiles)) return; // api-context-missing 已另报
    const docRe = /(^|\/)[^/]+\.(md|txt)$/i;
    const nonDoc = ctx.changedFiles.filter((p) => !docRe.test(String(p)));
    if (ctx.changedFiles.length === 0) {
      fail(FIELD6, 'risk-doconly-files', `声明纯文档但变更文件为空；空 PR 不得借纯文档过关，改声明低/高风险并补测试回执`);
    } else if (nonDoc.length > 0) {
      fail(FIELD6, 'risk-doconly-files', `声明纯文档但变更含非文档路径 ${nonDoc.join('、')}；改声明低/高风险并补测试回执（纯文档全部变更须为 .md/.txt）`);
    }
    return;
  }
  const hits = riskHits(sections, ctx);
  const describe = (cats) => cats.map((c) => `${c}（${hits.get(c)}）`).join('、');
  if (parsed.level === '低风险' && hits.size > 0) {
    fail(FIELD6, 'risk-underdeclared', `声明低风险但命中高风险类别 ${describe([...hits.keys()])}；改声明高风险并补测试二回执，确属误命中改写为否定分句后编辑正文重跑，不得删关键词掩盖真实高风险`);
  }
  if (parsed.level === '高风险') {
    const missing = [...hits.keys()].filter((c) => !parsed.categories.includes(c));
    if (missing.length > 0) {
      fail(FIELD6, 'risk-category-missing', `高风险类别漏报 ${describe(missing)}，声明类别「${parsed.categories.join(',')}」；补齐漏报类别（双独立测试照常）`);
    }
  }
}

// ---------- 回执评论正文固定结构（规格 §4） ----------

const COMMENT_HEADER = /^\[([^\]]+)回执\] 任务:#([1-9]\d*)\|HEAD=([^|]+)\|结论:([^|]+)\|阻塞问题:(\S+)$/;

// 校验一条回执评论。slot 为字段 6 槽位角色；level 决定独立审阅/逐文件回读可用性。
function checkComment(slot, entry, owner, parsed, ctx, fail) {
  const label = `${slot}回执评论`;
  if (String(entry.id) !== String(entry.expectedId) ||
      entry.htmlUrl !== entry.expectedPermalink ||
      entry.issueUrl !== `https://api.github.com/repos/${ctx.repo}/issues/${ctx.prNumber}`) {
    fail(FIELD6, 'comment-scope', `${label}归属不符：返回 id=${entry.id}、html_url=${entry.htmlUrl}、issue_url=${entry.issueUrl}；期望 id=${entry.expectedId} 且 html_url 与字段 6 permalink 整串相等、issue_url 指向本 PR`);
  }
  checkCommentBody(slot, entry.body, owner, parsed, ctx, fail);
}

// #150：本地 lint 与线上评论正文共用一套校验；线上归属/API 校验仍在 checkComment。
function checkCommentBody(slot, body, owner, parsed, ctx, fail) {
  const label = `${slot}回执评论`;
  if (typeof body !== 'string' || body.trim() === '') {
    fail(FIELD6, 'comment-empty', `${label}正文为空；期望固定结构回执（角色头行 + 必填行），在草稿 PR 上重新发表回执评论后回填 permalink`);
    return;
  }
  const lines = linesOf(body);
  const headerLines = lines.filter((l) => COMMENT_HEADER.test(l));
  if (headerLines.length > 1) {
    fail(FIELD6, 'comment-header-ambiguous', `${label}角色头行出现 ${headerLines.length} 次；只保留首行一条角色头`);
  }
  const header = lines[0]?.match(COMMENT_HEADER);
  if (!header) {
    fail(FIELD6, 'comment-header-missing', `${label}首个非空行不是角色头，实际「${lines[0] ?? '(空)'}」；期望「[${slot === '产品验收' ? '产品验收' : slot}回执] 任务:#<任务号>|HEAD=<当前HEAD>|结论:通过|阻塞问题:0」`);
  } else {
    const [, role, task, head, conclusion, blocking] = header;
    const allowed =
      slot === '产品验收' ? ['产品验收']
      : slot === '测试一' && parsed.level === '纯文档' ? ['测试一', '独立审阅']
      : [slot];
    if (IMPLEMENTERS.includes(role) || (parsed.implementer && role === parsed.implementer)) {
      fail(FIELD6, 'receipt-role-author', `${label}角色头实际「[${role}回执]」是实现者角色，作者不自批；期望由${allowed.join('/')}发表回执`);
    } else if (!allowed.includes(role)) {
      fail(FIELD6, 'comment-role-mismatch', `${label}角色头实际「[${role}回执]」与槽位不符；期望「[${allowed.join(' 或 ')}回执]」${slot === '测试一' && parsed.level !== '纯文档' ? '（独立审阅仅限纯文档测试一槽位）' : ''}`);
    }
    if (owner && Number(task) !== owner.task) {
      fail(FIELD6, 'comment-task-mismatch', `${label}头任务号 #${task} 与权威任务号 #${owner.task} 不一致；期望回执针对本任务重新发表`);
    }
    if (!/^[0-9a-f]{40}$/.test(head) || head !== ctx.headSha) {
      fail(FIELD6, 'comment-head-mismatch', `${label}头 HEAD=${head} 与当前 HEAD=${ctx.headSha ?? '(未传入)'} 不一致；新提交后须按当前 HEAD 重新测试/验收并发表新回执`);
    }
    if (conclusion !== '通过') {
      fail(FIELD6, 'comment-conclusion', `${label}头结论实际「${conclusion}」，只接受「通过」；带问题通过/不通过/未验不算通过`);
    }
    if (blocking !== '0') {
      fail(FIELD6, 'comment-blocking', `${label}头阻塞问题实际「${blocking}」，期望 0；阻塞清零后重新发表回执`);
    }
  }
  for (const line of lines) {
    if (/^结论[:：](不通过|带问题通过|未验|待补证)/.test(line) || /^阻塞问题[:：][1-9]\d*/.test(line)) {
      fail(FIELD6, 'comment-conclusion-conflict', `${label}正文含冲突行「${line}」与头行通过矛盾；删除冲突行或按真实结论重新发表回执`);
    }
  }
  if (slot === '产品验收') checkProductComment(lines, label, fail);
  else checkTestComment(lines, label, parsed, fail);
}

// 单条本地回执预检，不虚构 API 归属信息，不证明执行真实性；完整线上门禁仍必需。
export function lintReceipt({ text, role, task, headSha, riskLevel, implementer } = {}) {
  const failures = [];
  const fail = (field, code, message) => failures.push({ field, code, message });
  if (!['测试一', '测试二', '产品验收'].includes(role)) {
    fail(FIELD6, 'receipt-lint-context', '缺少或无效 --role（测试一/测试二/产品验收；纯文档独立审阅用测试一槽位）');
  }
  if (!/^[1-9]\d*$/.test(String(task ?? '')) || !Number.isSafeInteger(Number(task))) {
    fail(FIELD6, 'receipt-lint-context', '缺少或无效 --task（正整数任务号）');
  }
  if (typeof headSha !== 'string' || !/^[0-9a-f]{40}$/.test(headSha)) {
    fail(FIELD6, 'receipt-lint-context', '缺少或无效 --head（当前40位小写hex）');
  }
  if (!['高风险', '低风险', '纯文档'].includes(riskLevel)) {
    fail(FIELD6, 'receipt-lint-context', '缺少或无效 --risk-level（高风险/低风险/纯文档）');
  }
  if (!IMPLEMENTERS.includes(implementer)) {
    fail(FIELD6, 'receipt-lint-context', '缺少或无效 --owner（开发一/开发二/Muse/Codex）');
  }
  if (!failures.length) {
    checkCommentBody(role, text, { task: Number(task) }, { level: riskLevel, implementer }, { headSha }, fail);
  }
  return { ok: failures.length === 0, failures };
}

function singleLine(lines, prefix, label, fail, { min = 6 } = {}) {
  const found = lines.filter((l) => l.startsWith(prefix));
  if (found.length === 0) {
    fail(FIELD6, 'comment-line-missing', `${label}缺必填行「${prefix}<文本>」；按固定结构补齐后重新发表回执`);
    return null;
  }
  if (found.length > 1) {
    fail(FIELD6, 'comment-duplicate-line', `${label}「${prefix}」行出现 ${found.length} 次，每行恰一行；删除重复行后重新发表回执`);
  }
  const value = found[0].slice(prefix.length);
  if (effectiveChars(value) < min) {
    fail(FIELD6, 'comment-line-thin', `${label}「${prefix}」行有效字符 ${effectiveChars(value)} < ${min}，实际「${found[0]}」；写实质内容`);
  }
  return value;
}

function checkCommentUnverified(lines, label, fail) {
  const found = lines.filter((l) => l.startsWith('未验证:'));
  if (found.length === 0) {
    fail(FIELD6, 'comment-line-missing', `${label}缺必填行「未验证:无」或未验证明细行；显式表态后重新发表回执`);
    return;
  }
  const none = found.filter((l) => l === '未验证:无');
  const details = found.filter((l) => l !== '未验证:无');
  if (none.length > 0 && details.length > 0) {
    fail(FIELD6, 'comment-unverified-format', `${label}「未验证:无」与未验证明细同时出现；二选一后重新发表回执`);
    return;
  }
  for (const line of details) {
    const m = line.match(/^未验证:([^|]+)\|理由:([^|]+)\|影响:([^|]+)\|补验:([^|]+)$/);
    if (!m || [m[1], m[2], m[3], m[4]].some((v) => effectiveChars(v) < 6)) {
      fail(FIELD6, 'comment-unverified-format', `${label}未验证明细格式错误，实际「${line}」；期望「未验证:<项目>|理由:<理由>|影响:<影响>|补验:<补验>」四要素每值至少 6 有效字符`);
    }
  }
}

function checkTestComment(lines, label, parsed, fail) {
  singleLine(lines, '范围:', label, fail, { min: 10 });
  const methodLines = lines.filter((l) => l.startsWith('方法:'));
  if (methodLines.length === 0) {
    fail(FIELD6, 'comment-line-missing', `${label}缺必填行「方法:<命令/真实点击/逐文件回读>:…|结果:…」；补齐后重新发表回执`);
  } else {
    if (methodLines.length > 1) {
      fail(FIELD6, 'comment-duplicate-line', `${label}「方法:」行出现 ${methodLines.length} 次，每行恰一行`);
    }
    checkMethod(methodLines[0], label, parsed, fail);
  }
  const expected = singleLine(lines, '预期:', label, fail);
  const actual = singleLine(lines, '实际:', label, fail);
  if (expected !== null && actual !== null && expected.trim() === actual.trim()) {
    fail(FIELD6, 'comment-expected-actual-same', `${label}预期与实际完全相同「${expected.trim()}」；实际须写实测结果，不得复制预期`);
  }
  const evidence = singleLine(lines, '证据:', label, fail);
  if (evidence !== null && effectiveChars(evidence) >= 6 && !EVIDENCE.test(evidence)) {
    fail(FIELD6, 'comment-evidence', `${label}证据行缺证据 token，实际「证据:${evidence}」；附 URL/含斜杠路径/命令词/数字之一`);
  }
  checkCommentUnverified(lines, label, fail);
  singleLine(lines, '下一步:', label, fail);
}

function checkMethod(line, label, parsed, fail) {
  const cmd = line.match(/^方法:命令:(.+)\|结果:(.+)$/);
  if (cmd) {
    // Python 接受明确的脚本或 -c/-m 调用，而不是在描述里提到 python。
    // 例如 python3 check.py；前面可有其它命令/分号；实际执行仍由独立验收者确认。
    const pythonInvocation = /(?:^|[;；]|&&|\|\|)\s*(?:[^\s;；&|]+\/)?python(?:3(?:\.\d+)?)?(?:\.exe)?\s+(?:-(?:c|m)\s+\S+|[^\s;；&|]+\.py(?=$|[\s;；&|]))/;
    const commandPresent = /(npm|pnpm|node|npx|tsc|vitest|git|curl)/i.test(cmd[1]) || pythonInvocation.test(cmd[1]);
    if (!commandPresent || !(/\d/.test(cmd[2]) || cmd[2].includes('通过'))) {
      fail(FIELD6, 'comment-method', `${label}方法行命令式不合格，实际「${line}」；命令段须含命令词（npm/pnpm/node/npx/tsc/vitest/git/curl）或明确 Python 调用（如 python3 check.py、python -m unittest），结果段须含数字或「通过」`);
    }
    return;
  }
  const click = line.match(/^方法:真实点击:(.+)\|结果:(.+)$/);
  if (click) {
    if (effectiveChars(click[1]) < 10 || effectiveChars(click[2]) < 4) {
      fail(FIELD6, 'comment-method', `${label}方法行真实点击式不合格，实际「${line}」；步骤至少 10 有效字符、结果至少 4 有效字符`);
    }
    return;
  }
  const read = line.match(/^方法:逐文件回读:(.+)\|结果:(.+)$/);
  if (read) {
    if (parsed.level !== '纯文档') {
      fail(FIELD6, 'comment-method', `${label}方法行逐文件回读仅纯文档/独立审阅可用，当前风险等级「${parsed.level ?? '未声明'}」；改用命令或真实点击实测后重新发表回执`);
    }
    return;
  }
  fail(FIELD6, 'comment-method', `${label}方法行格式错误，实际「${line}」；期望「方法:命令:<命令>|结果:<结果>」或「方法:真实点击:<步骤>|结果:<结果>」${parsed.level === '纯文档' ? '或「方法:逐文件回读:<范围>|结果:<结果>」' : ''}`);
}

function checkProductComment(lines, label, fail) {
  const items = lines.filter((l) => /^验收项/.test(l));
  if (items.length === 0) {
    fail(FIELD6, 'comment-item-missing', `${label}缺验收项行；至少一条「验收项1:<验收标准>|证据:<证据>|结果:通过」逐项给证据`);
  }
  const numbers = [];
  for (const line of items) {
    const m = line.match(/^验收项(\d+):(.+)\|证据:(.+)\|结果:(.+)$/);
    if (!m) {
      fail(FIELD6, 'comment-item-conclusion', `${label}验收项行格式错误，实际「${line}」；期望「验收项<序号>:<验收标准>|证据:<证据>|结果:通过」`);
      continue;
    }
    const n = Number(m[1]);
    numbers.push(n);
    if (effectiveChars(m[2]) < 6) {
      fail(FIELD6, 'comment-line-thin', `${label}验收项${n} 标准有效字符 ${effectiveChars(m[2])} < 6，实际「${m[2]}」；写可观察的验收标准`);
    }
    if (effectiveChars(m[3]) < 6 || !EVIDENCE.test(m[3])) {
      fail(FIELD6, 'comment-evidence', `${label}验收项${n} 证据不合格，实际「${m[3]}」；证据至少 6 有效字符且含 URL/路径/命令词/数字之一`);
    }
    if (m[4] !== '通过') {
      fail(FIELD6, 'comment-item-conclusion', `${label}验收项${n} 结果实际「${m[4]}」，只接受「通过」；不通过/带问题通过/未验须修复或清零后重新验收`);
    }
  }
  if (numbers.length > 0 && !numbers.every((v, i) => v === i + 1)) {
    fail(FIELD6, 'comment-item-sequence', `${label}验收项序号实际「${numbers.join(',')}」；期望从 1 起连续无跳号无重复`);
  }
  checkCommentUnverified(lines, label, fail);
  const finals = lines.filter((l) => l.startsWith('最终结论:'));
  if (finals.length === 0) {
    fail(FIELD6, 'comment-final-missing', `${label}缺「最终结论:通过」行；补齐后重新发表产品验收回执`);
  } else if (finals.length > 1) {
    fail(FIELD6, 'comment-duplicate-line', `${label}「最终结论:」行出现 ${finals.length} 次，恰一行`);
  } else if (finals[0] !== '最终结论:通过') {
    fail(FIELD6, 'comment-final-conclusion', `${label}最终结论实际「${finals[0].slice('最终结论:'.length)}」，只接受「通过」；带问题通过不算通过`);
  }
  singleLine(lines, '下一步:', label, fail);
}

// 回读评论并逐条校验；commentsById[id] 为 null 表示已尝试回读但失败，
// 原因已在 apiFailures，不叠加同根因。
function checkReceiptComments(parsed, owner, ctx, fail) {
  if (ctx.commentsById === undefined) return; // api-context-missing 已另报
  const hasApiContextMissing = (ctx.apiFailures ?? []).some((f) => f.code === 'api-context-missing');
  for (const [role, receipt] of parsed.receipts) {
    if (!receipt.id) continue;
    const entry = ctx.commentsById[receipt.id];
    if (entry === null) {
      if (!ctx.apiFailures?.length) {
        fail('API 回读', 'api-context-missing', `${role}回执评论 ${receipt.id} 未回读（为空且无 API 失败记录）；期望经 API 回读原评论后判定，不静默放行`);
      }
      continue;
    }
    if (entry === undefined) {
      if (!hasApiContextMissing) {
        fail('API 回读', 'api-context-missing', `${role}回执评论 ${receipt.id} 未提供回读结果；期望经 API 回读原评论后判定，不按空集放行`);
      }
      continue;
    }
    checkComment(role, { ...entry, expectedId: receipt.id, expectedPermalink: receipt.permalink }, owner, parsed, ctx, fail);
  }
}

// ---------- 旧字段形状规则（字段 1 原有规则、2/3/4/5/7/8 保留） ----------

function checkHead(text, ctx, fail) {
  const name = '2. HEAD';
  const hint = FIELDS[1].hint;
  const lines = [...text.matchAll(/^.*HEAD\s*[:：]\s*(\S+).*$/gim)];
  if (lines.length === 0) {
    fail(name, 'sha-missing', `缺「HEAD: <40位小写hex>」行；${hint}`);
    return;
  }
  const values = [...new Set(lines.map((m) => m[1]))];
  if (values.length > 1) {
    fail(name, 'sha-ambiguous', `出现多个不同 HEAD 值（${values.join('、')}），只保留当前 HEAD 一行`);
    return;
  }
  const sha = values[0];
  if (!/^[0-9a-f]{40}$/.test(sha)) {
    fail(name, 'sha-format', `正文 HEAD「${sha}」不是 40 位小写 hex（短 SHA/非 hex 不接受）；事件 HEAD=${ctx.headSha ?? '(未传入)'}`);
    return;
  }
  for (const line of text.split('\n')) {
    for (const tok of line.match(/\b[0-9a-f]{40}\b/g) ?? []) {
      if (tok !== sha && !/(基线|base|旧)/i.test(line)) {
        fail(name, 'sha-ambiguous', `字段内另有未标注的 SHA ${tok}；历史/基线 SHA 请标「基线/base/旧」`);
        return;
      }
    }
  }
  if (!ctx.headSha || !/^[0-9a-f]{40}$/.test(ctx.headSha)) {
    fail(name, 'sha-no-event', '未传入事件 head.sha（PR_HEAD_SHA），无法核对正文 HEAD，拒绝静默放行');
    return;
  }
  if (sha !== ctx.headSha) {
    fail(
      name,
      'sha-mismatch',
      `正文 HEAD=${sha} 与事件 HEAD=${ctx.headSha} 不一致（旧/编造 SHA）；先推送、后编辑正文回填当前 HEAD，edited 事件自动重跑，不推空提交`,
    );
  }
}

// 字段 3/4/5/7/8 与字段 1 原有规则。字段 1/6 的新规则在 check() 中另行逐项判定，
// 不因本函数提前返回而吞项。
function checkLegacyField(field, text, fail) {
  const { n, title, min, hint } = field;
  const name = `${n}. ${title}`;
  if (text === undefined) return; // missing 已在 check() 报
  const eff = effectiveChars(text);
  if (eff < min) {
    const code = stripPlaceholders(text).found ? 'placeholder' : 'thin';
    fail(name, code, `有效字符 ${eff} < ${min}（占位词与必填关键词不计）；${hint}`);
    return;
  }
  if (/不适用/.test(text) && effectiveChars(text.replace(/不适用/g, ' ')) < 10) {
    fail(name, 'placeholder', `「不适用」须带理由句（>=10 有效字符）；${hint}`);
    return;
  }
  if (unverifiedClaim(text) && !hasUnverifiedThree(text)) {
    fail(name, 'no-evidence', '「未验/无独立测试」须同时写理由、影响、补验方或时机');
    return;
  }
  switch (n) {
    case 1: {
      if (!/#\d+/.test(text)) fail(name, 'no-evidence', `缺任务号（#数字）；${hint}`);
      const m = text.match(/非目标\s*[:：]?\s*([^。；;\n]*)/);
      if (!m || effectiveChars(m[1]) < 6) {
        fail(name, 'no-evidence', `「非目标」后须有实质分句（写「无」须附理由）；${hint}`);
      }
      break;
    }
    case 3: {
      if (!/\d+\s*文件/.test(text) && !/[\w.-]+\/[\w./-]+/.test(text)) {
        fail(name, 'no-evidence', `须写文件数或至少一个路径；${hint}`);
      }
      break;
    }
    case 4: {
      if (!/预期/.test(text) || !/实际/.test(text) || !EVIDENCE.test(text)) {
        fail(name, 'no-evidence', `须有含「预期」与「实际」的条目及证据 token；${hint}`);
      }
      break;
    }
    case 5: {
      const normal = COMMAND.test(text) && RESULT.test(text);
      const docOnly =
        /不适用/.test(text) && /替代/.test(text) && (RESULT.test(text) || /\d|通过|核对/.test(text));
      if (!normal && !docOnly) {
        fail(name, 'no-evidence', `须写命令+结果，或不适用+理由+替代检查及结果；${hint}`);
      }
      break;
    }
    case 7: {
      const object =
        /revert\s*(?:本|该|此)?\s*(?:PR|提交|分支|commit)/i.test(text) ||
        /回滚到|恢复到|恢复旧|恢复上一|关闭\s*\S{0,12}开关|关开关|停用\s*\S+/.test(text);
      const impact = /(数据|迁移|schema|历史|存量)/i.test(text);
      if (!object || !impact) {
        fail(name, 'no-evidence', `须写回退对象与数据/迁移影响分句；${hint}`);
      }
      break;
    }
    case 8: {
      const party = /(Codex|测试一|测试二|产品|负责人|验收方|开发一|开发二|用户)/.test(text);
      const action = /(验收|复核|测试|验证|合并|确认|定版|处理|修复|补验|拍板|关闭|领取)/.test(text);
      const blocked = /阻塞/.test(text) && /解除/.test(text) && party;
      if ((!party || !action) && !blocked) {
        fail(name, 'no-evidence', `须写具名下一负责方与待办动作；${hint}`);
      }
      break;
    }
  }
}

// 纯函数：check(body, ctx) -> { ok, draft, failures: [{field, code, message}] }
// ctx = { headSha, draft, repo, prNumber, issue, openPulls, changedFiles,
//         commentsById, apiFailures }（规格 §5.5）。API 字段为 undefined 表示
// 未提供，按 api-context-missing 报错，不得当作空集放行；显式空数组/空对象
// 才是「查过且为空」。draft 时 ok 恒 true（只警告），failures 仍逐项列出。
export function check(body, ctx = {}) {
  const draft = ctx.draft === true;
  const sections = parseFields(body);
  const failures = [];
  const fail = (field, code, message) => failures.push({ field, code, message });
  const apiFailures = Array.isArray(ctx.apiFailures) ? ctx.apiFailures : [];
  const hasApiContextMissing = apiFailures.some((f) => f.code === 'api-context-missing');

  // API 上下文完整性：未提供（undefined）不按空集放行。
  for (const [key, label] of [
    ['repo', '仓库（PR_REPO）'],
    ['prNumber', 'PR 号（PR_NUMBER）'],
    ['openPulls', '同任务在途 PR 列表'],
    ['changedFiles', '变更文件路径列表'],
    ['commentsById', '回执评论回读结果'],
  ]) {
    if (ctx[key] === undefined && !hasApiContextMissing) {
      fail('API 回读', 'api-context-missing', `${label}未提供（ctx.${key} 为 undefined）；期望经 API 回读后判定，不按空集静默放行`);
    }
  }
  if (ctx.issue === undefined && !hasApiContextMissing) {
    fail('API 回读', 'api-context-missing', '任务 Issue 回读结果未提供（ctx.issue 为 undefined）；期望经 API 回读声明行后判定，不静默放行');
  }

  for (const field of FIELDS) {
    const text = sections.get(`${field.n}. ${field.title}`);
    if (text === undefined) {
      fail(`${field.n}. ${field.title}`, 'missing', `缺标题「## ${field.n}. ${field.title}」；${field.hint}`);
    }
  }

  // 字段 1：原有规则 + owner 行 + Issue 声明一致 + 在途查重。
  const field1Text = sections.get(FIELD1) ?? '';
  checkLegacyField(FIELDS[0], sections.get(FIELD1), fail);
  const owner = parseOwner(field1Text, ctx, fail);
  checkIssue(owner, ctx, fail);
  checkDuplicate(owner, ctx, fail);

  // 字段 2 与 3/4/5/7/8 旧规则。
  if (sections.get('2. HEAD') !== undefined) checkHead(sections.get('2. HEAD'), ctx, fail);
  for (const n of [3, 4, 5, 7, 8]) {
    checkLegacyField(FIELDS[n - 1], sections.get(`${n}. ${FIELDS[n - 1].title}`), fail);
  }

  // 字段 6：固定回执解析 + 实现者一致 + 风险下限 + 评论回读校验。
  const parsed = parseField6(sections.get(FIELD6) ?? '', ctx, fail);
  if (owner?.implValid && parsed.implementer) {
    if (owner.impl === 'Codex' && parsed.implementer !== 'Codex') {
      fail(FIELD6, 'owner-codex-implementer', `任务声明唯一实现者为 Codex，字段 6 实现者行实际「${parsed.implementer}」；Codex 任务只能由 Codex 实现，Claude 侧角色只承担独立测试与产品验收`);
    } else if (owner.impl !== 'Codex' && parsed.implementer !== owner.impl) {
      fail(FIELD6, 'receipt-implementer-mismatch', `字段 6 实现者行实际「${parsed.implementer}」与任务声明「${owner.impl}」不一致；期望实现者行与 Issue 声明/PR owner 行完全相同`);
    }
  }
  checkRiskFloor(parsed, sections, ctx, fail);
  checkReceiptComments(parsed, owner, ctx, fail);

  // API 失败并入清单，field 映射写死（规格 §5.5）。
  for (const f of apiFailures) {
    const field = f.code.startsWith('owner-') ? FIELD1
      : f.code.startsWith('comment-') ? FIELD6
      : 'API 回读';
    fail(field, f.code, f.message);
  }

  return { ok: draft || failures.length === 0, draft, failures };
}

// ---------- API 适配层（规格 §5.2–§5.5） ----------

// 先本地解析正文，得出权威任务号与合法 permalink 的评论 ID 集；
// 本地解析失败（无任务号/无合法 permalink）不发对应请求，只报本地失败码。
function localTargets(body, repo, prNumber) {
  const sections = parseFields(body);
  let task = null;
  const candidates = ownerCandidates(sections.get(FIELD1) ?? '');
  if (candidates.length === 1) {
    const m = candidates[0].match(OWNER_LOOSE);
    if (m) task = Number(m[1]);
  }
  const commentIds = [];
  for (const line of linesOf(sections.get(FIELD6) ?? '')) {
    const m = line.match(RECEIPT_LINE);
    if (!m) continue;
    const prefix = `https://github.com/${repo}/pull/${prNumber}#issuecomment-`;
    if (m[4].startsWith(prefix)) {
      const rest = m[4].slice(prefix.length);
      if (/^[1-9]\d*$/.test(rest) && !commentIds.includes(rest)) commentIds.push(rest);
    }
  }
  return { task, commentIds };
}

// 单次只读 GET：固定 host 由调用方以校验过的整数/仓库名拼装，不跟随
// 重定向，超时 10 秒，不重试。失败按规格 §5.4 分类，message 不含 token
// 与响应正文。返回 { payload } 或 { failure: {code, message} }。
async function apiGet(url, kind, token, fetchImpl, notFoundCode) {
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'archlab-harness',
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return { failure: { code: 'api-network', message: `${kind}回读网络失败（fetch 抛错/超时/重定向被拒）；编辑正文重跑恢复，无 API 证据不静默放行` } };
  }
  const status = res?.status;
  if (status === 401 || (status === 403 && res.headers?.get?.('x-ratelimit-remaining') !== '0')) {
    return { failure: { code: 'api-unauthorized', message: `${kind}回读被拒（HTTP ${status}）；检查 workflow 只读权限（contents/pull-requests/issues: read）后编辑正文重跑` } };
  }
  if (status === 429 || (status === 403 && res.headers?.get?.('x-ratelimit-remaining') === '0')) {
    return { failure: { code: 'api-rate-limited', message: `${kind}回读被限流（HTTP ${status}）；稍后编辑正文重跑，无 API 证据不静默放行` } };
  }
  if (status === 404) {
    return { failure: { code: notFoundCode, message: `${kind}不存在（HTTP 404）；核对任务号/回执 permalink 指向的评论后编辑正文重跑` } };
  }
  if (typeof status === 'number' && status >= 500) {
    return { failure: { code: 'api-server-error', message: `${kind}回读服务端错误（HTTP ${status}）；编辑正文重跑恢复，无 API 证据不静默放行` } };
  }
  if (typeof status !== 'number' || status < 200 || status >= 300) {
    return { failure: { code: 'api-invalid-response', message: `${kind}回读响应异常（HTTP ${status ?? '未知'}）；编辑正文重跑，无 API 证据不静默放行` } };
  }
  try {
    return { payload: await res.json() };
  } catch {
    return { failure: { code: 'api-invalid-response', message: `${kind}回读返回非 JSON；编辑正文重跑，无 API 证据不静默放行` } };
  }
}

function invalidShape(kind) {
  return { code: 'api-invalid-response', message: `${kind}回读 JSON 形状与端点契约不符（缺关键字段）；编辑正文重跑，无 API 证据不静默放行` };
}

// 分页拉取数组端点：page 自拼递增，返回长度 <100 即止，超上限报
// api-incomplete 不静默截断。失败返回 { failure }，调用方置空数组。
async function apiGetPaged(baseUrl, query, kind, maxPages, token, fetchImpl) {
  const items = [];
  for (let page = 1; page <= maxPages; page++) {
    const { payload, failure } = await apiGet(
      `${baseUrl}?${query}per_page=100&page=${page}`,
      kind, token, fetchImpl, 'api-not-found',
    );
    if (failure) return { failure };
    if (!Array.isArray(payload)) return { failure: invalidShape(kind) };
    items.push(...payload);
    if (payload.length < 100) return { items };
  }
  return { failure: { code: 'api-incomplete', message: `${kind}分页超过上限 ${maxPages} 页，未完整回读；不静默截断放行，缩小在途规模或联系维护者后编辑正文重跑` } };
}

// CLI 适配层：env 校验 → 本地解析 → 固定端点请求 → ctx 映射。
// env 全部经 workflow 传入；不读取任何 API base URL 覆盖 env，host 写死。
export async function collectContext(env, fetchImpl = fetch) {
  const apiFailures = [];
  const body = typeof env?.PR_BODY === 'string' ? env.PR_BODY : '';
  const headSha = env?.PR_HEAD_SHA;

  let draft = false;
  if (env?.PR_DRAFT === 'true') draft = true;
  else if (env?.PR_DRAFT === 'false') draft = false;
  else {
    apiFailures.push({ code: 'draft-flag-invalid', message: `PR_DRAFT 实际「${env?.PR_DRAFT ?? '(缺失)'}」只接受精确 true/false；按 ready 严格处理（fail closed）` });
  }

  const prNumberValid = /^[1-9]\d*$/.test(env?.PR_NUMBER ?? '');
  const repoValid = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env?.PR_REPO ?? '');
  const tokenValid = typeof env?.GITHUB_TOKEN === 'string' && env.GITHUB_TOKEN !== '';
  if (!prNumberValid) {
    apiFailures.push({ code: 'api-context-missing', message: 'PR_NUMBER 缺失或非法（期望正整数）；workflow 须经 env 传入 github.event.pull_request.number，无 API 证据不静默放行' });
  }
  if (!repoValid) {
    apiFailures.push({ code: 'api-context-missing', message: 'PR_REPO 缺失或非法（期望 owner/repo）；workflow 须经 env 传入 github.repository，无 API 证据不静默放行' });
  }
  if (!tokenValid) {
    apiFailures.push({ code: 'api-context-missing', message: 'GITHUB_TOKEN 缺失；workflow 须经 env 传入 github.token（只读权限），无鉴权不发请求、不静默放行' });
  }

  const ctx = {
    headSha,
    draft,
    repo: repoValid ? env.PR_REPO : undefined,
    prNumber: prNumberValid ? Number(env.PR_NUMBER) : undefined,
    issue: null,
    openPulls: [],
    changedFiles: [],
    commentsById: {},
    apiFailures,
  };
  if (!prNumberValid || !repoValid || !tokenValid) return ctx;

  const repo = env.PR_REPO;
  const prNumber = Number(env.PR_NUMBER);
  const token = env.GITHUB_TOKEN;
  const { task, commentIds } = localTargets(body, repo, prNumber);

  if (task !== null) {
    const { payload, failure } = await apiGet(
      `https://api.github.com/repos/${repo}/issues/${task}`,
      `任务 Issue #${task}`, token, fetchImpl, 'owner-issue-not-found',
    );
    if (failure) {
      apiFailures.push(failure);
    } else if (!payload || typeof payload !== 'object' || !Number.isInteger(payload.number) ||
               typeof payload.state !== 'string' || !('body' in payload)) {
      apiFailures.push(invalidShape(`任务 Issue #${task}`));
    } else {
      ctx.issue = {
        number: payload.number,
        state: payload.state,
        body: typeof payload.body === 'string' ? payload.body : '',
        isPullRequest: 'pull_request' in payload,
      };
    }
  }

  const pulls = await apiGetPaged(
    `https://api.github.com/repos/${repo}/pulls`, 'state=open&', '同任务在途 PR 列表', 10, token, fetchImpl,
  );
  if (pulls.failure) {
    apiFailures.push(pulls.failure);
    ctx.openPulls = [];
  } else if (pulls.items.some((p) => !p || !Number.isInteger(p.number))) {
    apiFailures.push(invalidShape('同任务在途 PR 列表'));
    ctx.openPulls = [];
  } else {
    ctx.openPulls = pulls.items.map((p) => ({
      number: p.number,
      draft: p.draft === true,
      body: typeof p.body === 'string' ? p.body : '',
    }));
  }

  const files = await apiGetPaged(
    `https://api.github.com/repos/${repo}/pulls/${prNumber}/files`, '', '变更文件列表', 30, token, fetchImpl,
  );
  if (files.failure) {
    apiFailures.push(files.failure);
    ctx.changedFiles = [];
  } else if (files.items.some((f) => !f || typeof f.filename !== 'string')) {
    apiFailures.push(invalidShape('变更文件列表'));
    ctx.changedFiles = [];
  } else {
    ctx.changedFiles = files.items.map((f) => f.filename);
  }

  for (const id of commentIds) {
    const { payload, failure } = await apiGet(
      `https://api.github.com/repos/${repo}/issues/comments/${id}`,
      `回执评论 ${id}`, token, fetchImpl, 'comment-not-found',
    );
    if (failure) {
      apiFailures.push(failure);
      ctx.commentsById[id] = null;
    } else if (!payload || typeof payload !== 'object' || !Number.isInteger(payload.id) ||
               typeof payload.html_url !== 'string' || typeof payload.issue_url !== 'string' ||
               typeof payload.body !== 'string') {
      apiFailures.push(invalidShape(`回执评论 ${id}`));
      ctx.commentsById[id] = null;
    } else {
      ctx.commentsById[id] = {
        id: payload.id,
        htmlUrl: payload.html_url,
        issueUrl: payload.issue_url,
        body: payload.body,
      };
    }
  }
  return ctx;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ctx = await collectContext(process.env);
  const result = check(process.env.PR_BODY ?? '', ctx);
  const lines = result.failures.map((f) => `- ${f.field}: ${f.code} ${f.message}`);
  if (result.draft) {
    console.log(
      lines.length
        ? `harness 草稿模式：只警告不失败（非交验通过、非验收结论、非合并授权），待补项：\n${lines.join('\n')}`
        : 'harness 草稿模式：字段与回执完整（仍非交验通过、非验收结论、非合并授权，转 ready 后严格检查）',
    );
    process.exit(0);
  }
  if (lines.length) {
    console.log(`harness 表单与回执检查失败，逐项补齐后编辑正文即可重跑（不推空提交）：\n${lines.join('\n')}`);
    process.exit(1);
  }
  console.log('harness 表单与回执检查通过（非验收结论、非合并授权）');
}
