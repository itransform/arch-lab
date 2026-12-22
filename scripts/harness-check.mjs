// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// PR 正文表单完整性检查（#104 B 最小升级）。
//
// 只判字段齐全、实质内容与证据形状，以及正文 HEAD 与事件 head.sha 是否一致；
// 不判内容真伪、数字对错、差异范围与实际 diff 是否一致（独立测试/Codex 核）。
// harness 绿 ≠ 验收通过 ≠ 合并授权。
//
// 模式只由 GitHub draft 标志决定：草稿只警告（exit 0），正式任一字段失败 exit 1。
// 正文 / head SHA / draft 经 env 传入（PR_BODY / PR_HEAD_SHA / PR_DRAFT），
// 禁止把正文拼进 shell 命令。

export const FIELDS = [
  { n: 1, title: '关联任务与范围', min: 30, hint: '写任务号（如 #104）、目标与范围，并写「非目标：…」实质分句（写「无」须附理由）' },
  { n: 2, title: 'HEAD', min: 0, hint: '写一行 HEAD: <40位小写hex>，且须等于 PR 当前 head.sha（先推送、后回填正文）' },
  { n: 3, title: '差异范围', min: 30, hint: '写文件数（如 7 文件）或具体路径，并说明改动范围' },
  { n: 4, title: '验收项证据', min: 30, hint: '逐项写「预期 … 实际 …」并附证据（路径/命令/链接/数字）' },
  { n: 5, title: '开发自测', min: 20, hint: '写命令（如 npm test）与结果（如 202/202）；纯文档写不适用+理由+替代检查及结果' },
  { n: 6, title: '独立测试与未验证', min: 30, hint: '写独立测试具名角色+结论+证据，或未验三要素（理由/影响/补验）；未验证项列明或写无未验证+依据' },
  { n: 7, title: '回退', min: 20, hint: '写回退对象（如 revert 本 PR）与数据/迁移影响分句（无变更亦须明说）' },
  { n: 8, title: '可流转至（下一负责方）', min: 12, hint: '写具名下一负责方与待办动作；阻塞写阻塞原因+解除条件+负责方' },
];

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

function effectiveChars(text) {
  let t = stripPlaceholders(text).text;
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

const EVIDENCE = /https?:\/\/|[\w.-]+\/[\w./-]+|\b(?:npm|pnpm|yarn|node|vitest|tsc|npx)\b|\d/;
const COMMAND = /\b(?:npm|pnpm|yarn|node|vitest|tsc|npx)\b/;
const RESULT = /\d+\s*\/\s*\d+|退出码\s*[:：]?\s*0|exit\s*[:=]?\s*0|\d+\s*(?:个)?通过|通过\s*\d+/;

// 未验三要素：理由/影响/补验等词，或分号分隔的三个实质分句。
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

// 是否有未验主张（「无未验证」不算主张，另按依据分句判定；
// 单纯提及「未验证项」也不算主张，如字段 8「核对未验证项影响」）。
function unverifiedClaim(text) {
  const t = text.replace(/无未验证|没有未验证|无未验|未验证项|未验项/g, ' ');
  return /未验|无独立测试|没有独立测试/.test(t);
}

function checkField(field, text, ctx, fail) {
  const { n, title, min, hint } = field;
  const name = `${n}. ${title}`;
  if (text === undefined) {
    fail(name, 'missing', `缺标题「## ${name}」；${hint}`);
    return;
  }

  if (n === 2) return checkHead(text, ctx, fail);

  const eff = effectiveChars(text);
  if (eff < min) {
    const code = stripPlaceholders(text).found ? 'placeholder' : 'thin';
    fail(name, code, `有效字符 ${eff} < ${min}（占位词与必填关键词不计）；${hint}`);
    return; // 内容不足时不再叠加形状报错，避免噪声
  }

  // 通用：不适用必须带理由（同字段理由句 >=10 有效字符）。
  if (/不适用/.test(text) && effectiveChars(text.replace(/不适用/g, ' ')) < 10) {
    fail(name, 'placeholder', `「不适用」须带理由句（>=10 有效字符）；${hint}`);
    return;
  }
  // 通用：未验/无独立测试必须带理由、影响、补验三要素（字段 6 在下方细判）。
  if (n !== 6 && unverifiedClaim(text) && !hasUnverifiedThree(text)) {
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
    case 6: {
      const independent =
        /(测试一|测试二|独立测试|验收方|Codex|产品)/.test(text) &&
        /(带问题通过|不通过|通过)/.test(text) &&
        (EVIDENCE.test(text) || /评论|链接|报告/.test(text));
      const claim = unverifiedClaim(text);
      const three = claim && hasUnverifiedThree(text);
      const noneWithBasis =
        /无未验证|没有未验证|无未验/.test(text) &&
        effectiveChars(text.replace(/无未验证|没有未验证|无未验/g, ' ')) >= 10;
      if (!independent && !three) {
        fail(name, 'no-evidence', `须二选一：独立测试具名角色+结论+证据，或未验三要素；${hint}`);
      } else if (!three && !noneWithBasis) {
        fail(name, 'no-evidence', '未验证项须列明（理由/影响/补验），或写「无未验证」+依据分句');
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
  // 字段内第二个不同 40 位 hex 未标基线/base/旧 → 歧义。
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

// 纯函数：check(body, { headSha, draft }) -> { ok, draft, failures: [{field, code, message}] }
// draft 时 ok 恒 true（只警告），failures 仍逐字段列出供打印。
export function check(body, ctx = {}) {
  const draft = ctx.draft === true;
  const sections = parseFields(body);
  const failures = [];
  const fail = (field, code, message) => failures.push({ field, code, message });
  for (const field of FIELDS) {
    checkField(field, sections.get(`${field.n}. ${field.title}`), ctx, fail);
  }
  return { ok: draft || failures.length === 0, draft, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = check(process.env.PR_BODY ?? '', {
    headSha: process.env.PR_HEAD_SHA,
    draft: process.env.PR_DRAFT === 'true',
  });
  const lines = result.failures.map((f) => `- ${f.field}: ${f.code} ${f.message}`);
  if (result.draft) {
    console.log(
      lines.length
        ? `harness 草稿模式：只警告不失败（非交验通过、非合并授权），待补字段：\n${lines.join('\n')}`
        : 'harness 草稿模式：字段完整（仍非交验通过，转 ready 后按正式模式严格检查）',
    );
    process.exit(0);
  }
  if (lines.length) {
    console.log(`harness 表单完整性检查失败，逐字段补齐后编辑正文即可重跑（不推空提交）：\n${lines.join('\n')}`);
    process.exit(1);
  }
  console.log('harness 表单完整性检查通过（非验收结论、非合并授权）');
}
