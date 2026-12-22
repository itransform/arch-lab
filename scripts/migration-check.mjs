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
// fail-closed 口径（测试二三轮阻塞、连退根因修复）：迁移文件用项目已有
// TypeScript 编译器 AST 严格白名单解析，不再用正则匹配+掩码（正则先于
// 注释掩码匹配会把注释内条目计数，行注释掩码只认 \n 会漏 CR/U+2028/
// U+2029 终止后的真实变异代码，排序后判连续会放行真实顺序篡改）。
// 文件只许可选 Migration interface + 唯一 `export const MIGRATIONS`
// 数组声明；条目只许普通对象字面量三个固定字段
// {version:<正整数>,name:'<名>',sql:`<SQL>`}（键序固定、冒号紧贴键名、
// name 单引号、sql 无插值模板）；语法诊断非空、注释内含条目样文本
// （version:<数字>）、getter/简写/展开/变量条目、push/下标/属性赋值等
// 变异与一切额外声明一律拒绝。真实元素顺序须严格 [1,2,...]，运行时
// 按数组顺序执行，不先排序再判连续。typescript 为既有 devDependency，
// 未安装依赖时脚本直接失败退出，不静默放行。

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const SHA_RE = /^[0-9a-f]{40}$/;
const ENTRY_FIELDS = ['version', 'name', 'sql'];

function isExportOnly(node) {
  const modifiers = node.modifiers ?? [];
  return modifiers.length === 1 && modifiers[0].kind === ts.SyntaxKind.ExportKeyword;
}

function isExactIdentifier(node, text) {
  // getText 逐字比对：转义标识符（如 versio\u006e）不算规范写法。
  return ts.isIdentifier(node) && node.getText() === text;
}

function isMigrationTypeRef(node) {
  return (
    ts.isTypeReferenceNode(node) &&
    isExactIdentifier(node.typeName, 'Migration') &&
    !node.typeArguments?.length
  );
}

// 类型标注只许 Migration[] / readonly Migration[] / Array<Migration> /
// ReadonlyArray<Migration>（与旧结构白名单口径一致，不扩大）。
function isAllowedTypeAnnotation(node) {
  if (!node) return true;
  if (ts.isArrayTypeNode(node)) return isMigrationTypeRef(node.elementType);
  if (
    ts.isTypeOperatorNode(node) &&
    node.operator === ts.SyntaxKind.ReadonlyKeyword &&
    ts.isArrayTypeNode(node.type)
  ) {
    return isMigrationTypeRef(node.type.elementType);
  }
  return (
    ts.isTypeReferenceNode(node) &&
    (isExactIdentifier(node.typeName, 'Array') ||
      isExactIdentifier(node.typeName, 'ReadonlyArray')) &&
    node.typeArguments?.length === 1 &&
    isMigrationTypeRef(node.typeArguments[0])
  );
}

function validateInterface(node, problems) {
  const expected = [
    ['version', ts.SyntaxKind.NumberKeyword],
    ['name', ts.SyntaxKind.StringKeyword],
    ['sql', ts.SyntaxKind.StringKeyword],
  ];
  const ok =
    isExportOnly(node) &&
    isExactIdentifier(node.name, 'Migration') &&
    !node.typeParameters?.length &&
    !node.heritageClauses?.length &&
    node.members.length === expected.length &&
    node.members.every((member, i) => {
      const [field, typeKind] = expected[i];
      return (
        ts.isPropertySignature(member) &&
        isExactIdentifier(member.name, field) &&
        !member.modifiers?.length &&
        !member.questionToken &&
        !member.initializer &&
        member.type?.kind === typeKind
      );
    });
  if (!ok) {
    problems.push(
      'Migration interface 不是规范形态（只许 export interface Migration { version: number; name: string; sql: string }）',
    );
  }
}

// 注释内条目样文本（version:<数字>）一律拒绝：注释掉的已发布/新迁移
// 不得计数，也不得以「已登记但被注释」假绿。用 TS 词法扫描取真实注释
// token，SQL 模板与字符串内的注释标记不是 JS 注释、不误伤；行注释的
// CR/U+2028/U+2029 终止由词法器按语言规则处理，不靠正则猜测。
function hasCommentedEntry(source) {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    source,
  );
  let token = scanner.scan();
  while (token !== ts.SyntaxKind.EndOfFileToken) {
    if (
      (token === ts.SyntaxKind.SingleLineCommentTrivia ||
        token === ts.SyntaxKind.MultiLineCommentTrivia) &&
      /\bversion\s*:\s*[+-]?\d/.test(scanner.getTokenText())
    ) {
      return true;
    }
    token = scanner.scan();
  }
  return false;
}

function parseEntry(element, source, problems) {
  if (!ts.isObjectLiteralExpression(element) || element.properties.length !== 3) {
    problems.push('数组元素不是三字段普通对象字面量（简写/展开/变量/getter 等非规范条目）');
    return null;
  }
  const values = {};
  for (let i = 0; i < ENTRY_FIELDS.length; i++) {
    const field = ENTRY_FIELDS[i];
    const prop = element.properties[i];
    if (
      !ts.isPropertyAssignment(prop) ||
      !isExactIdentifier(prop.name, field) ||
      source[prop.name.end] !== ':'
    ) {
      problems.push(
        `条目第 ${i + 1} 字段不是规范 ${field}: 写法（键序固定、冒号紧贴键名，拒绝引号键/空格冒号/getter/简写）`,
      );
      return null;
    }
    const init = prop.initializer;
    if (field === 'version') {
      // getText 为原文：NumericLiteral.text 是规范化值，0x1/1.0/1_0
      // 都会变成十进制文本，必须按原文拒绝非规范写法。
      if (!ts.isNumericLiteral(init) || !/^(0|[1-9]\d*)$/.test(init.getText())) {
        problems.push('version 不是规范十进制整数（拒绝 -1/+99/小数/十六进制/分隔符）');
        return null;
      }
      values.version = Number(init.getText());
    } else if (field === 'name') {
      if (!ts.isStringLiteral(init) || source[init.getStart()] !== "'") {
        problems.push("name 不是单引号字符串字面量");
        return null;
      }
      values.name = init.text;
    } else {
      if (!ts.isNoSubstitutionTemplateLiteral(init)) {
        problems.push('sql 不是无插值模板字面量（拒绝 ${} 插值/拼接/变量）');
        return null;
      }
      values.sql = init.text.trim();
    }
  }
  return values;
}

// 解析 migrations.ts 的迁移清单（AST 严格白名单）。任一偏离（语法错误
// 如相邻条目缺逗号、注释内条目、非规范条目、变异/额外声明、清单为空）
// fail closed；v≤0 单独报 migration-version-invalid。
export function parseMigrations(text, label) {
  const source = String(text ?? '');
  const problems = [];
  const entries = [];
  const sourceFile = ts.createSourceFile(
    'migrations.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  if (sourceFile.parseDiagnostics.length) {
    const first = sourceFile.parseDiagnostics[0];
    problems.push(
      `语法诊断 ${sourceFile.parseDiagnostics.length} 项（首项：${ts.flattenDiagnosticMessageText(first.messageText, ' ')}）`,
    );
  }
  if (hasCommentedEntry(source)) {
    problems.push('注释内含 version:<数字> 条目样文本（注释掉的迁移不计数、不得假绿，删除或改写注释）');
  }

  const statements = sourceFile.statements;
  let arrayLiteral = null;
  const shapeOk =
    (statements.length === 1 && ts.isVariableStatement(statements[0])) ||
    (statements.length === 2 &&
      ts.isInterfaceDeclaration(statements[0]) &&
      ts.isVariableStatement(statements[1]));
  if (!shapeOk) {
    problems.push(
      '文件顶层不是「可选 Migration interface + 唯一 export const MIGRATIONS 数组」（push/下标/属性赋值、别名、额外声明/导入/导出一律拒绝）',
    );
  } else {
    if (statements.length === 2) validateInterface(statements[0], problems);
    const statement = statements[statements.length - 1];
    const declarations = statement.declarationList.declarations;
    const declaration = declarations.length === 1 ? declarations[0] : null;
    if (
      !isExportOnly(statement) ||
      statement.declarationList.flags !== ts.NodeFlags.Const ||
      !declaration ||
      !isExactIdentifier(declaration.name, 'MIGRATIONS') ||
      !isAllowedTypeAnnotation(declaration.type) ||
      !declaration.initializer
    ) {
      problems.push('MIGRATIONS 不是规范 export const 声明（唯一声明、类型标注只许 Migration 数组形态）');
    } else if (ts.isArrayLiteralExpression(declaration.initializer)) {
      arrayLiteral = declaration.initializer;
    } else if (
      ts.isAsExpression(declaration.initializer) &&
      ts.isArrayLiteralExpression(declaration.initializer.expression) &&
      ts.isTypeReferenceNode(declaration.initializer.type) &&
      isExactIdentifier(declaration.initializer.type.typeName, 'const')
    ) {
      arrayLiteral = declaration.initializer.expression;
    } else {
      problems.push('MIGRATIONS 初值不是数组字面量（只许 [...] 或 [...] as const）');
    }
  }

  if (arrayLiteral) {
    for (const element of arrayLiteral.elements) {
      const entry = parseEntry(element, source, problems);
      if (entry) entries.push(entry);
    }
  }
  if (entries.length === 0) problems.push('迁移清单为空');

  const failures = [];
  if (problems.length) {
    failures.push({
      code: 'migration-parse',
      responsible: '主控',
      message: `${label} 迁移清单 AST 白名单解析不通过：${[...new Set(problems)].join('；')}。期望文件只含 Migration interface 与 MIGRATIONS 数组、每条为 {version:<正整数>,name:'<名>',sql:\`<SQL>\`} 且真实顺序 [1,2,...]（拒绝 version:0/-1、version : 99、"version":99、三简写 {version,name,sql}、展开 {...extra}、变量条目、getter、注释内条目、缺逗号、MIGRATIONS.push/下标/属性赋值等非规范形态），人工核对后再交验，不静默放行`,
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

  // 真实顺序：运行时按数组顺序执行而非按 version 排序，版本集合连续
  // 但元素顺序不是 [1,2,...]（如 v2 在 v1 前）一律拒绝，不先 sort
  // 再判连续。缺号/重复已由上方两项报告，此处只报纯顺序篡改。
  for (const [label, entries] of [['最新 main', base.entries], ['本分支', head.entries]]) {
    const sorted = entries.map((e) => e.version).sort((a, b) => a - b);
    const contiguous = sorted.every((v, i) => v === i + 1);
    if (contiguous && entries.some((e, i) => e.version !== i + 1)) {
      fail('migration-version-order', '迁移 owner',
        `${label} 迁移真实顺序为 [${entries.map((e) => e.version).join(',')}]，不是 [1,2,...] 严格递增；运行时按数组顺序执行，已发布顺序不得改动、新号只许尾部追加，恢复顺序后重新交验，停止交验`);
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

  // 本任务已登记的号必须真实出现在本分支新迁移中：登记了却缺席
  // （条目被注释——含分行注释/拆成多个注释等注释文本正则抓不到的
  // 形态——、被删除、或登记号已被最新 main 占用）一律停止交验，
  // 不按非迁移变更假绿。此判定只看登记与真实条目的对应关系，
  // 不依赖注释文本形态。其他任务的登记不阻塞本任务的非迁移变更。
  if (task) {
    for (const r of reservedBy.values()) {
      if (r.task === task && !newVersions.includes(r.version)) {
        fail('migration-reservation-unfulfilled', '主控',
          `迁移 v${r.version} 已为本任务 #${task}（owner「${r.owner}」）登记，但本分支真实迁移清单中没有该新版本（条目被注释/删除，或登记号已被最新 main 最大号 v${baseMax} 占用）；恢复真实条目，或先并入最新 main 顺延新号并由主控重新登记，停止交验`);
      }
    }
  }

  // 非迁移 PR：无新版本且本任务无未兑现登记即通过，不要求登记
  // （CLI 必填参数仍由 CLI 层把关）。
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
