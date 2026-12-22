// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// 数据库迁移号分配检查（#126）：提交前与最新 main 比较，拦同号不同 SQL、
// 改已发布迁移、版本不连续与过期冲突基线。轻量规则：主控分派涉及迁移的
// 任务时先在 docs/migration-reservations.json 登记唯一版本号与 owner/任务/
// 当前 main SHA，共享迁移文件的分支串行合入；未登记者不得自抢新号。
// 本脚本只读比较两份 migrations.ts 文本与登记表，不改任何文件、
// 不连接数据库；非迁移 PR（迁移清单与 main 一致）直接通过、无须登记。

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ENTRY_RE =
  /version:\s*(\d+)\s*,\s*name:\s*'([^']*)'\s*,\s*(?:\/\/[^\n]*\n\s*)*sql:\s*`([\s\S]*?)`/g;

// 解析 migrations.ts 的迁移清单。解析条数与 version 数字出现次数不一致
// 时 fail closed（格式超出本脚本认知时不静默放行，交主控人工核对）。
export function parseMigrations(text, label) {
  const entries = [...String(text ?? '').matchAll(ENTRY_RE)].map((m) => ({
    version: Number(m[1]),
    name: m[2],
    sql: m[3].trim(),
  }));
  const declared = [...String(text ?? '').matchAll(/version:\s*\d+/g)].length;
  const failures = [];
  if (entries.length !== declared) {
    failures.push({
      code: 'migration-parse',
      responsible: '主控',
      message: `${label} 迁移清单解析 ${entries.length}/${declared} 条，存在本脚本不认识的写法；期望每条为 {version:<数字>,name:'<名>',sql:\`<SQL>\`}，人工核对后再交验，不静默放行`,
    });
  }
  return { entries, failures };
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

  // 版本唯一且自 1 连续：缺号意味着漏合并或基线过期。
  const headMax = head.entries.length ? Math.max(...headMap.keys()) : 0;
  for (let v = 1; v <= headMax; v++) {
    if (!headMap.has(v)) {
      fail('migration-version-gap', '迁移 owner',
        `本分支迁移版本缺 v${v}（现有最大 v${headMax}，版本须自 1 连续）；先并入最新 main 补齐缺号，或把新迁移改到 v${baseMax + 1} 并重新登记，停止交验`);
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

  // 登记表校验：唯一版本号、owner/任务一致、基线 SHA 不过期。
  const reservations = Array.isArray(registry?.reservations) ? registry.reservations : null;
  if (reservations === null) {
    fail('migration-registry-invalid', '主控',
      '迁移登记表格式错误：期望 docs/migration-reservations.json 为 {"reservations":[{version,owner,task,baseMainSha,status}]}；修复登记表后重新预检');
    return { ok: false, failures, baseMax, newVersions };
  }
  const reservedBy = new Map();
  for (const r of reservations) {
    if (!Number.isInteger(r?.version) || !r?.owner || !Number.isInteger(r?.task)) {
      fail('migration-registry-invalid', '主控',
        `迁移登记条目不完整：${JSON.stringify(r)}；每条须含 version/owner/task/baseMainSha/status`);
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

  // 非迁移 PR：无新版本即通过，不要求登记。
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

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[++i];
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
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
    task: args.task ? Number(args.task) : undefined,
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
