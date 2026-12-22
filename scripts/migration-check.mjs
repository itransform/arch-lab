// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// 数据库迁移号分配检查（#126）：提交前与最新 main 比较，拦同号不同 SQL、
// 改已发布迁移、版本不连续与过期冲突基线。轻量规则：主控分派涉及迁移的
// 任务时先在 docs/migration-reservations.json 登记唯一版本号与 owner/任务/
// 当前 main SHA，共享迁移文件的分支串行合入；未登记者不得自抢新号。
// 本脚本只读比较两份 migrations.ts 文本与登记表，不改任何文件、
// 不连接数据库；非迁移 PR（迁移清单与 main 一致）无须登记，但 CLI 的
// --owner/--task/--main-sha 仍为必填，缺失或非法即失败、不误报通过。
//
// fail-closed 口径（测试二阻塞修复）：迁移条目只接受规范写法
// {version:<正整数>,name:'<名>',sql:`<SQL>`}。version:0/-1（v≤0）、
// version : 99（冒号前空格）、"version":99（引号键）等不可见/非规范
// version 写法一律拒绝，不静默漏计放行；name/sql 键的非规范写法同理。
// 结构白名单（测试二剩余阻塞）：掩码全部规范条目后，文件剩余文本只许
// Migration interface 声明与 `export const MIGRATIONS ... = [ ... ];`
// 脚手架（数组内只许逗号/空白/注释）；三简写 {version,name,sql}、展开
// {...extra}、变量条目 extra、MIGRATIONS.push(...)、MIGRATIONS[0]={...}
// 改已发布、别名/额外声明等一切非规范形态一律拒绝，不靠键计数猜测。

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// 规范条目（完整对象字面量）：键序固定 version→name→sql，冒号紧贴键名，
// name 单引号、sql 模板字面量；token 间只许空白与注释（真实清单 v31–v33
// 在 name 与 sql 间有行注释）。任一偏离（简写、展开、引号键、空格冒号、
// 多余字段、字段换序、sql 插值）都不匹配，落入下方结构白名单拒绝。
const GAP = String.raw`(?:\s|\/\/[^\n]*(?:\n|$)|/\*[\s\S]*?\*/)*`;
const ENTRY_RE = new RegExp(
  String.raw`\{${GAP}version:${GAP}(\d+)${GAP},${GAP}name:${GAP}'([^']*)'${GAP},${GAP}sql:${GAP}\`([^\`]*)\`${GAP},?${GAP}\}`,
  'g',
);

// 掩码规范条目后剩余文本的唯一合法形态：可选 Migration interface 声明 +
// MIGRATIONS 数组声明，数组内只剩逗号/空白（注释已掩码），其后只许
// 可选 `as const` 与分号。push/下标赋值/别名/额外声明/变量条目等任何
// 其它代码都使整文件不匹配，fail closed 交人工核对。
const SCAFFOLD_RE = new RegExp(
  String.raw`^\s*(?:export\s+interface\s+Migration\s*\{\s*version\s*:\s*number\s*;\s*name\s*:\s*string\s*;\s*sql\s*:\s*string\s*;?\s*\}\s*)?export\s+const\s+MIGRATIONS\s*(?::\s*(?:readonly\s+)?(?:Migration\[\]|Array<Migration>)\s*)?=\s*\[[\s,]*\]\s*(?:as\s+const\s*)?;?\s*$`,
);

// 掩码注释（保留长度与换行）：左到右单遍扫描，注释内引号不触发字符串
// 判定；规范条目已先行掩码，故剩余文本出现引号/反引号即非脚手架字符串，
// 由调用方拒绝（防字符串内藏注释标记掩盖真实代码的绕过）。
function maskComments(text) {
  const chars = [...text];
  let hasString = false;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === '/' && chars[i + 1] === '/') {
      while (i < chars.length && chars[i] !== '\n') chars[i++] = ' ';
      i--;
    } else if (chars[i] === '/' && chars[i + 1] === '*') {
      chars[i] = chars[i + 1] = ' ';
      i += 2;
      while (i < chars.length && !(chars[i] === '*' && chars[i + 1] === '/')) {
        if (chars[i] !== '\n') chars[i] = ' ';
        i++;
      }
      if (i < chars.length) chars[i] = chars[i + 1] = ' ';
      i++;
    } else if (chars[i] === "'" || chars[i] === '"' || chars[i] === '`') {
      hasString = true;
    }
  }
  return { masked: chars.join(''), hasString };
}

// 广义「version 键带数字值」计数：规范键、引号键（"version"/'version'/
// `version`）、计算键（['version']）、冒号前后空格或块注释、正负号数字
// 都计入。接口声明 version: number 值非数字，不计入。与规范条目数不一致
// 即存在本脚本不认识（不可见）的写法，fail closed。
const KEY_GAP = String.raw`(?:\s|\/\*[\s\S]*?\*\/)*`;
const DECLARED_VERSION_RE = new RegExp(
  String.raw`(?:\[\s*["'\`]version["'\`]\s*\]|["'\`]version["'\`]|\bversion\b)${KEY_GAP}:${KEY_GAP}[+-]?\d`,
  'g',
);
// name/sql 键广义计数：条目即使把 version 写成简写/计算键等不可见形态，
// 其 name/sql 仍会被计到，与规范条目数不一致即拒绝。
const DECLARED_NAME_RE = new RegExp(
  String.raw`(?:\[\s*["'\`]name["'\`]\s*\]|["'\`]name["'\`]|\bname\b)${KEY_GAP}:${KEY_GAP}["'\`]`,
  'g',
);
const DECLARED_SQL_RE = new RegExp(
  String.raw`(?:\[\s*["'\`]sql["'\`]\s*\]|["'\`]sql["'\`]|\bsql\b)${KEY_GAP}:${KEY_GAP}["'\`]`,
  'g',
);

const SHA_RE = /^[0-9a-f]{40}$/;

// 解析 migrations.ts 的迁移清单。结构白名单不符（非规范条目/变异代码）、
// 规范条目数与广义 version/name/sql 键出现次数任一不一致、清单为空、
// 或出现 v≤0 时 fail closed（格式超出本脚本认知时不静默放行，交主控
// 人工核对）。
export function parseMigrations(text, label) {
  const source = String(text ?? '');
  const matches = [...source.matchAll(ENTRY_RE)];
  const entries = matches.map((m) => ({
    version: Number(m[1]),
    name: m[2],
    sql: m[3].trim(),
  }));
  const declaredVersion = [...source.matchAll(DECLARED_VERSION_RE)].length;
  const declaredName = [...source.matchAll(DECLARED_NAME_RE)].length;
  const declaredSql = [...source.matchAll(DECLARED_SQL_RE)].length;
  const failures = [];
  // 结构白名单：掩码规范条目（sql 含 ${ 插值的条目不掩码、必被拒绝，
  // 运行时拼出的 SQL 不是静态已发布文本）与注释后，剩余文本须恰为
  // interface + MIGRATIONS 数组脚手架，且不得残留任何字符串字面量。
  const residue = [...source];
  for (const m of matches) {
    if (m[3].includes('${')) continue;
    for (let i = m.index; i < m.index + m[0].length; i++) {
      if (residue[i] !== '\n') residue[i] = ' ';
    }
  }
  const { masked, hasString } = maskComments(residue.join(''));
  const scaffoldOk = !hasString && SCAFFOLD_RE.test(masked);
  if (
    entries.length === 0 ||
    !scaffoldOk ||
    entries.length !== declaredVersion ||
    entries.length !== declaredName ||
    entries.length !== declaredSql
  ) {
    failures.push({
      code: 'migration-parse',
      responsible: '主控',
      message: `${label} 迁移清单解析 ${entries.length} 条，广义键计数 version=${declaredVersion}/name=${declaredName}/sql=${declaredSql}，结构白名单${scaffoldOk ? '通过' : '不通过'}，存在本脚本不认识的写法或清单为空；期望文件只含 Migration interface 与 MIGRATIONS 数组、每条为 {version:<正整数>,name:'<名>',sql:\`<SQL>\`}（拒绝 version:0/-1、version : 99、"version":99、三简写 {version,name,sql}、展开 {...extra}、变量条目、MIGRATIONS.push/下标赋值等非规范形态），人工核对后再交验，不静默放行`,
    });
  }
  for (const e of entries) {
    if (!Number.isSafeInteger(e.version) || e.version <= 0) {
      failures.push({
        code: 'migration-version-invalid',
        responsible: '迁移 owner',
        message: `${label} 迁移版本 v${e.version}「${e.name}」非法：版本号须为正整数（v≥1，自 1 连续）；删除该条或改到主控登记的正整数新号后重新交验，停止交验`,
      });
    }
  }
  return { entries, failures };
}

// 必填参数校验：有新迁移时 owner/task/mainSha 缺一即失败（不按「未提供
// 就跳过一致性核对」放行）；已提供但非法（空 owner、非正整数 task、
// 非 40 位小写 hex mainSha）同样失败。CLI 层另对三者做无条件必填。
function argFailures({ owner, task, mainSha }, required) {
  const failures = [];
  const fail = (message) =>
    failures.push({ code: 'migration-args-missing', responsible: '主控', message });
  if (owner === undefined || owner === null || String(owner).trim() === '') {
    if (required) fail('缺少必填参数 --owner <实现者>：无法核对迁移登记 owner，不静默放行；补齐 --owner/--task/--main-sha 后重新预检');
  }
  if (task === undefined || task === null || task === '') {
    if (required) fail('缺少必填参数 --task <任务号>：无法核对迁移登记任务，不静默放行；补齐 --owner/--task/--main-sha 后重新预检');
  } else if (!Number.isInteger(task) || task <= 0) {
    fail(`参数 --task「${task}」非法：须为正整数任务号；修正后重新预检`);
  }
  if (mainSha === undefined || mainSha === null || mainSha === '') {
    if (required) fail('缺少必填参数 --main-sha <最新 main 40 位 SHA>：无法核对登记基线是否过期，不静默放行；补齐 --owner/--task/--main-sha 后重新预检');
  } else if (!SHA_RE.test(String(mainSha))) {
    fail(`参数 --main-sha「${mainSha}」非法：须为最新 main 的 40 位小写 hex SHA；修正后重新预检`);
  }
  return failures;
}

// 纯函数：checkMigrations({baseText, headText, registry, owner, task, mainSha})
// baseText 须为最新 main 的 src/db/migrations.ts，headText 为本分支版本。
// 返回 { ok, failures: [{code, responsible, message}], baseMax, newVersions }。
export function checkMigrations({ baseText, headText, registry, owner, task, mainSha }) {
  const failures = [];
  const fail = (code, responsible, message) => failures.push({ code, responsible, message });
  const base = parseMigrations(baseText, '最新 main');
  const head = parseMigrations(headText, '本分支');
  failures.push(...base.failures, ...head.failures);
  if (failures.length) return { ok: false, failures, baseMax: null, newVersions: [] };

  const byVersion = (entries) => new Map(entries.map((e) => [e.version, e]));
  const baseMap = byVersion(base.entries);
  const headMap = byVersion(head.entries);
  const baseMax = base.entries.length ? Math.max(...baseMap.keys()) : 0;

  // 本分支内同号重复（两条同 version 并存）。
  const seen = new Set();
  for (const e of head.entries) {
    if (seen.has(e.version)) {
      fail('migration-duplicate-version', '迁移 owner',
        `本分支迁移版本 v${e.version} 出现两次（同号冲突）；只保留主控登记的那一条，另一条顺延到下一个未登记号并重新登记后交验`);
    }
    seen.add(e.version);
  }

  // 版本唯一且自 1 连续：缺号意味着漏合并或基线过期。只扫描已解析的
  // 唯一版本号找首个缺口，不按最大号逐个迭代（防超大版本号拖死检查）。
  const headVersions = [...headMap.keys()].sort((a, b) => a - b);
  const headMax = headVersions.length ? headVersions[headVersions.length - 1] : 0;
  for (let i = 0; i < headVersions.length; i++) {
    if (headVersions[i] !== i + 1) {
      fail('migration-version-gap', '迁移 owner',
        `本分支迁移版本缺 v${i + 1}（现有最大 v${headMax}，版本须自 1 连续）；先并入最新 main 补齐缺号，或把新迁移改到 v${baseMax + 1} 并重新登记，停止交验`);
      break;
    }
  }

  // 已发布迁移保持原样：同号不同 name/SQL 即 #124/#125 v32 冲突形态，
  // 说明分支基线过期或擅自改了已发布版本，一律停止交验。
  for (const [version, published] of baseMap) {
    const mine = headMap.get(version);
    if (!mine) {
      fail('migration-published-missing', '迁移 owner',
        `已发布迁移 v${version}「${published.name}」在本分支缺失；恢复最新 main 原样后重新交验，不得删除已发布迁移`);
    } else if (mine.name !== published.name || mine.sql !== published.sql) {
      fail('migration-published-changed', '迁移 owner',
        `迁移 v${version} 与最新 main 已发布版本不一致：main 为「${published.name}」，本分支为「${mine.name}」${mine.name === published.name ? '（同名不同 SQL）' : ''}；这是过期冲突基线或擅自改已发布版本——先并入最新 main，把本分支新迁移顺延到 v${baseMax + 1} 并由主控重新登记，停止交验`);
    }
  }

  const newVersions = [...headMap.keys()].filter((v) => v > baseMax).sort((a, b) => a - b);
  // 新号须紧接 main 最大号连续追加，跳号说明抢了未登记的号或漏了并行批次。
  newVersions.forEach((v, i) => {
    if (v !== baseMax + 1 + i) {
      fail('migration-version-gap', '迁移 owner',
        `新迁移 v${v} 未紧接最新 main 最大号 v${baseMax} 连续追加（期望 v${baseMax + 1 + i}）；向主控确认登记号后改号，停止交验`);
    }
  });

  // 有新迁移时 owner/task/mainSha 为必填：缺失即失败，不跳过登记一致性
  // 核对误报通过；已提供但非法同样失败（非迁移变更也拦非法值）。
  failures.push(...argFailures({ owner, task, mainSha }, newVersions.length > 0));

  // 登记表校验：唯一版本号、owner/任务一致、基线 SHA 不过期。
  const reservations = Array.isArray(registry?.reservations) ? registry.reservations : null;
  if (reservations === null) {
    fail('migration-registry-invalid', '主控',
      '迁移登记表格式错误：期望 docs/migration-reservations.json 为 {"reservations":[{version,owner,task,baseMainSha,status}]}；修复登记表后重新预检');
    return { ok: false, failures, baseMax, newVersions };
  }
  const reservedBy = new Map();
  for (const r of reservations) {
    if (
      !Number.isInteger(r?.version) || r.version <= 0 ||
      !r?.owner || String(r.owner).trim() === '' ||
      !Number.isInteger(r?.task) || r.task <= 0 ||
      !SHA_RE.test(String(r?.baseMainSha ?? '')) ||
      (r?.status !== 'reserved' && r?.status !== 'merged')
    ) {
      fail('migration-registry-invalid', '主控',
        `迁移登记条目不完整或非法：${JSON.stringify(r)}；每条须含正整数 version/owner/正整数 task/40 位 baseMainSha/status(reserved|merged)`);
      continue;
    }
    if (r.status === 'merged') continue;
    if (reservedBy.has(r.version)) {
      const other = reservedBy.get(r.version);
      fail('migration-reservation-duplicate', '主控',
        `迁移 v${r.version} 被重复登记（#${other.task} ${other.owner} 与 #${r.task} ${r.owner}）；主控只保留一个 owner，另一任务顺延新号，共享迁移文件串行合入`);
    } else {
      reservedBy.set(r.version, r);
    }
  }

  // 非迁移 PR：无新版本即通过，不要求登记（CLI 必填参数仍由 CLI 层把关）。
  for (const v of newVersions) {
    const r = reservedBy.get(v);
    if (!r) {
      fail('migration-reservation-missing', '主控',
        `新迁移 v${v} 未在 docs/migration-reservations.json 登记；主控先登记唯一版本号与 owner/任务/当前 main SHA 再交验，禁止并发抢号`);
      continue;
    }
    if (owner && r.owner !== owner) {
      fail('migration-reservation-owner', '主控',
        `迁移 v${v} 登记 owner 为「${r.owner}」，与本任务 owner「${owner}」不一致；由登记 owner 串行合入，或主控改登记后重新预检`);
    }
    if (task && r.task !== task) {
      fail('migration-reservation-owner', '主控',
        `迁移 v${v} 登记任务为 #${r.task}，与本任务 #${task} 不一致；主控核对登记后重新预检`);
    }
    if (mainSha && r.baseMainSha !== mainSha) {
      fail('migration-stale-baseline', '主控',
        `迁移 v${v} 登记基线 ${r.baseMainSha ?? '(缺失)'} 与最新 main ${mainSha} 不一致（过期冲突基线）；并入最新 main、确认 v${v} 仍未被占用后由主控更新登记基线，停止交验`);
    }
  }

  return { ok: failures.length === 0, failures, baseMax, newVersions };
}

function readRef(ref) {
  return execFileSync('git', ['show', `${ref}:src/db/migrations.ts`], { encoding: 'utf8' });
}

// --flag value 解析：值缺失或下一 token 是另一个 --flag 时记为 undefined，
// 使「漏传值」落入必填缺失判定，不把下一个 flag 名当值吞掉。
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      args[argv[i].slice(2)] = undefined;
    } else {
      args[argv[i].slice(2)] = next;
      i++;
    }
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  // CLI 必填：--owner/--task/--main-sha 缺一或非法即失败（退出码 2），
  // 非迁移变更也不例外，禁止漏传参数误报「通过」。
  const task = args.task === undefined ? undefined : Number(args.task);
  const missing = argFailures(
    { owner: args.owner, task, mainSha: args['main-sha'] },
    true,
  );
  if (missing.length) {
    console.log('migration-check 失败，停止交验，逐项修复后重新预检：');
    for (const f of missing) {
      console.log(`- [责任人:${f.responsible}] ${f.code} ${f.message}`);
    }
    console.log('用法: node scripts/migration-check.mjs --base-ref origin/main --head-ref HEAD --owner <实现者> --task <任务号> --main-sha <最新 main 40 位 SHA>');
    process.exit(2);
  }
  const baseText = args['base-file']
    ? readFileSync(args['base-file'], 'utf8')
    : readRef(args['base-ref'] ?? 'origin/main');
  const headText = args['head-file']
    ? readFileSync(args['head-file'], 'utf8')
    : readRef(args['head-ref'] ?? 'HEAD');
  const registry = JSON.parse(
    readFileSync(args.registry ?? 'docs/migration-reservations.json', 'utf8'),
  );
  const result = checkMigrations({
    baseText,
    headText,
    registry,
    owner: args.owner,
    task,
    mainSha: args['main-sha'],
  });
  if (result.ok) {
    console.log(
      result.newVersions.length
        ? `migration-check 通过：新迁移 ${result.newVersions.map((v) => `v${v}`).join('、')} 紧接 main 最大号 v${result.baseMax} 且登记一致（非验收结论）`
        : `migration-check 通过：非迁移变更，迁移清单与 main 一致（最大号 v${result.baseMax}，无须登记）`,
    );
  } else {
    console.log('migration-check 失败，停止交验，逐项修复后重新预检：');
    for (const f of result.failures) {
      console.log(`- [责任人:${f.responsible}] ${f.code} ${f.message}`);
    }
    process.exit(1);
  }
}
