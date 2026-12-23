// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// #126 提交前预检与迁移号分配回归：以 #125 格式错误原案例（错误首行、
// 缺方法/未验固定行、错角色、自由文本字段）、#124 漏宣告风险类别与
// #124/#125 v32 同号冲突原例为独立失败反例；正确格式、唯一新版本与
// 非迁移 PR 通过；预检与正式 harness 共用 check()，无绕过。

import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-ignore scripts 为无类型 .mjs，vitest 转译不做类型检查
import { check, identifyRisks, receiptTemplates, lintReceipt } from '../scripts/harness-check.mjs';
// @ts-ignore scripts 为无类型 .mjs，vitest 转译不做类型检查
import { formatPrecheck, responsibleFor } from '../scripts/harness-precheck.mjs';
// @ts-ignore scripts 为无类型 .mjs，vitest 转译不做类型检查
import { checkMigrations, parseMigrations } from '../scripts/migration-check.mjs';

const HEAD = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const MAIN_SHA = '289edd65d1ecc17b0f9357c07c5b5b5c88df0c30';
const REPO = 'itransform/arch-lab';
const PR = 999;
const TASK = 126;
const permalink = (id: number) => `https://github.com/${REPO}/pull/${PR}#issuecomment-${id}`;

function testComment(role = '测试一', mutate: (lines: string[]) => string[] = (l) => l): string {
  return mutate([
    `[${role}回执] 任务:#${TASK}|HEAD=${HEAD}|结论:通过|阻塞问题:0`,
    '范围:本批全部变更文件与对应单测用例逐项核对',
    '方法:命令:npm test tests/harness-precheck.test.ts|结果:全部 14 个用例通过',
    '预期:固定回执齐全时预检与正式检查通过',
    '实际:送检结果与逐项核对记录完全一致无误',
    '证据:tests/harness-precheck.test.ts 输出 14/14',
    '未验证:无',
    '下一步:产品验收后交 Codex 复核当前版本',
  ]).join('\n');
}

function productComment(): string {
  return [
    `[产品验收回执] 任务:#${TASK}|HEAD=${HEAD}|结论:通过|阻塞问题:0`,
    '验收项1:预检复用同一校验并提示责任人|证据:tests/harness-precheck.test.ts 14/14|结果:通过',
    '未验证:无',
    '最终结论:通过',
    '下一步:交 Codex 对当前版本做最终验收',
  ].join('\n');
}

function body(field6Extra: string[] = [], risk = '风险等级:高风险|类别:草稿状态'): string {
  return [
    '## 1. 关联任务与范围',
    `任务:#${TASK}|唯一实现者:开发二|现有在途PR:无`,
    '#126 提交前预检与版本登记脚本，复用现有严格校验并打印回执格式与风险识别；非目标：不改业务代码与题库内容',
    '## 2. HEAD',
    `HEAD: ${HEAD}`,
    '## 3. 差异范围',
    '7 文件 scripts/harness-precheck.mjs 等，只改流程脚本、登记表与规范文档范围',
    '## 4. 验收项证据',
    '预期 错误格式被拦下并精确提示责任人 实际 反例逐项报出失败码 证据 tests/harness-precheck.test.ts 14/14',
    '## 5. 开发自测',
    'node 运行 vitest 相关测试文件结果 14/14 通过，本地与 CI 结果分开记录核对',
    '## 6. 独立测试与未验证',
    risk,
    '实现者:开发二',
    `测试一:结论通过|HEAD=${HEAD}|回执=${permalink(1111111111)}`,
    `测试二:结论通过|HEAD=${HEAD}|回执=${permalink(2222222222)}`,
    `产品验收:结论通过|HEAD=${HEAD}|回执=${permalink(3333333333)}`,
    '阻塞问题:0',
    '未验证:无',
    ...field6Extra,
    '## 7. 回退',
    'revert 本 PR 即恢复旧流程；无数据与 schema 变更，历史记录保持原样未动',
    '## 8. 可流转至（下一负责方）',
    '测试一与产品验收对当前 HEAD 独立验证后交 Codex 复核定版',
  ].join('\n');
}

function ctx(comments: Record<number, string>, changedFiles = ['scripts/harness-check.mjs']) {
  const commentsById: Record<string, any> = {};
  for (const [id, text] of Object.entries(comments)) {
    commentsById[id] = {
      id: Number(id),
      htmlUrl: permalink(Number(id)),
      issueUrl: `https://api.github.com/repos/${REPO}/issues/${PR}`,
      body: text,
    };
  }
  return {
    headSha: HEAD,
    draft: false,
    repo: REPO,
    prNumber: PR,
    task: TASK,
    issue: { number: TASK, state: 'open', body: `任务:#${TASK}|唯一实现者:开发二`, isPullRequest: false },
    openPulls: [],
    changedFiles,
    commentsById,
    apiFailures: [],
  };
}

const goodComments = () => ({
  1111111111: testComment('测试一'),
  2222222222: testComment('测试二'),
  3333333333: productComment(),
});

function precheck(b: string, c: any) {
  const result = check(b, c);
  return { result, report: formatPrecheck({ body: b, ctx: c, result }) };
}

describe('#126 预检正例与回执模板', () => {
  it('正确格式同 HEAD 正式检查与预检均通过，打印三份回执/HEAD/链接/风险', () => {
    const { result, report } = precheck(body(), ctx(goodComments()));
    expect(result.failures).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.text).toContain(`当前 HEAD: ${HEAD}`);
    expect(report.text).toContain(`https://github.com/${REPO}/pull/${PR}`);
    expect(report.text).toContain('草稿状态');
    for (const role of ['测试一', '测试二', '产品验收']) {
      expect(report.text).toContain(`[${role}回执] 任务:#${TASK}|HEAD=${HEAD}|结论:通过|阻塞问题:0`);
    }
  });

  it('回执模板占位原文送检必失败，作者照抄不能代签', () => {
    const templates = receiptTemplates({ task: TASK, headSha: HEAD });
    const comments = goodComments();
    comments[1111111111] = templates[0].text;
    const { result } = precheck(body(), ctx(comments));
    expect(result.ok).toBe(false);
    expect(result.failures.length).toBeGreaterThan(0);
  });

  it('templates-only CLI 打印三角色格式且退出码 0', () => {
    const run = spawnSync('node', [
      'scripts/harness-precheck.mjs', '--templates-only',
      '--task', String(TASK), '--head', HEAD,
    ], { encoding: 'utf8' });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('[测试一回执]');
    expect(run.stdout).toContain('[测试二回执]');
    expect(run.stdout).toContain('[产品验收回执]');
    expect(run.stdout).toContain('作者不得代签');
  });
});

describe('#125 格式错误原案例（预检独立失败反例）', () => {
  it('错误首行：回执首行自由文字报 comment-header-missing，责任人测试一', () => {
    const comments = goodComments();
    comments[1111111111] = testComment('测试一', (l) => ['[Muse] 测试一已验证通过，详见下文', ...l.slice(1)]);
    const { result, report } = precheck(body(), ctx(comments));
    const f = result.failures.find((x: any) => x.code === 'comment-header-missing');
    expect(f).toBeTruthy();
    expect(responsibleFor(f)).toBe('测试一');
    expect(report.text).toContain('[责任人:测试一] 6. 独立测试与未验证: comment-header-missing');
  });

  it('缺方法固定行与缺未验固定行逐项报 comment-line-missing', () => {
    const comments = goodComments();
    comments[2222222222] = testComment('测试二', (l) =>
      l.filter((x) => !x.startsWith('方法:') && !x.startsWith('未验证:')));
    const { result } = precheck(body(), ctx(comments));
    const missing = result.failures.filter((x: any) => x.code === 'comment-line-missing');
    expect(missing.length).toBe(2);
    expect(missing.every((x: any) => responsibleFor(x) === '测试二')).toBe(true);
  });

  it('错角色：测试一槽位写测试二头报 comment-role-mismatch，实现者头报 receipt-role-author', () => {
    const wrongSlot = goodComments();
    wrongSlot[1111111111] = testComment('测试二');
    expect(check(body(), ctx(wrongSlot)).failures.map((f: any) => f.code))
      .toContain('comment-role-mismatch');

    const authorSigned = goodComments();
    authorSigned[1111111111] = testComment('开发二');
    expect(check(body(), ctx(authorSigned)).failures.map((f: any) => f.code))
      .toContain('receipt-role-author');
  });

  it('字段 6 自由文本行报 receipt-format，责任人作者', () => {
    const { result } = precheck(
      body(['独立测试已由作者自查完成，无阻塞可直接合并']),
      ctx(goodComments()),
    );
    const f = result.failures.find((x: any) => x.code === 'receipt-format');
    expect(f).toBeTruthy();
    expect(responsibleFor(f)).toContain('作者');
  });

  it('#124 漏宣告类别：题源路径命中题库放行未声明报 risk-category-missing', () => {
    const b = body([], '风险等级:高风险|类别:恢复/迁移');
    const c = ctx(goodComments(), ['content/questions.json', 'src/db/migrations.ts']);
    expect(identifyRisks(b, c.changedFiles).map((r: any) => r.category))
      .toEqual(expect.arrayContaining(['题库放行', '恢复/迁移']));
    const { result, report } = precheck(b, c);
    const f = result.failures.find((x: any) => x.code === 'risk-category-missing');
    expect(f?.message).toContain('题库放行');
    expect(report.text).toContain('风险识别: 命中高风险类别');
  });

  it('预检失败码与正式 harness 完全一致，无绕过通道', () => {
    const comments = goodComments();
    comments[1111111111] = '随便写的一段验证说明，没有固定结构';
    const b = body(['自由补充说明一行']);
    const formal = check(b, ctx(comments));
    const { report } = precheck(b, ctx(comments));
    expect(formal.ok).toBe(false);
    expect(report.failures.map((f: any) => f.code))
      .toEqual(formal.failures.map((f: any) => f.code));
  });
});

// ---------- 迁移号：#124/#125 v32 冲突原例 ----------

function migrationsText(upTo: number, overrides: Record<number, [string, string]> = {}): string {
  const entries: string[] = [];
  for (let v = 1; v <= upTo; v++) {
    const [name, sql] = overrides[v] ?? [`migration-${v}`, `CREATE TABLE t${v} (id INTEGER);`];
    entries.push(`  { version: ${v}, name: '${name}', sql: \`${sql}\` },`);
  }
  return `export const MIGRATIONS = [\n${entries.join('\n')}\n];\n`;
}

const V32_PUBLISHED: [string, string] = [
  'retire-issue114-stopout5-old-keys',
  "UPDATE questions SET retired = 1 WHERE content_key IN ('variant-304-1');",
];
const V32_CONFLICT: [string, string] = [
  'subject-entry-outline-and-case-self-review',
  "ALTER TABLE essays ADD COLUMN outline TEXT NOT NULL DEFAULT '';",
];
const emptyRegistry = { reservations: [] };

describe('#126 迁移号分配', () => {
  it('#124/#125 v32 同号不同 SQL 对最新 main 停止交验并提示顺延 v33', () => {
    const result = checkMigrations({
      baseText: migrationsText(32, { 32: V32_PUBLISHED }),
      headText: migrationsText(32, { 32: V32_CONFLICT }),
      registry: emptyRegistry, owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(result.ok).toBe(false);
    const f = result.failures.find((x: any) => x.code === 'migration-published-changed');
    expect(f?.responsible).toBe('迁移 owner');
    expect(f?.message).toContain('顺延到 v33');
  });

  it('唯一新版本 v33 已登记且基线为最新 main 时通过', () => {
    const result = checkMigrations({
      baseText: migrationsText(32, { 32: V32_PUBLISHED }),
      headText: migrationsText(33, { 32: V32_PUBLISHED, 33: V32_CONFLICT }),
      registry: {
        reservations: [{
          version: 33, owner: '开发二', task: TASK, baseMainSha: MAIN_SHA, status: 'reserved',
        }],
      },
      owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(result).toMatchObject({ ok: true, baseMax: 32, newVersions: [33] });
  });

  it('非迁移 PR 与 main 一致直接通过、无须登记', () => {
    const text = migrationsText(33, { 32: V32_PUBLISHED, 33: V32_CONFLICT });
    const result = checkMigrations({
      baseText: text, headText: text, registry: emptyRegistry,
      owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(result).toMatchObject({ ok: true, newVersions: [] });
  });

  it('新号未登记、登记基线过期、重复登记逐项拦下并点名主控', () => {
    const base = migrationsText(32, { 32: V32_PUBLISHED });
    const head = migrationsText(33, { 32: V32_PUBLISHED, 33: V32_CONFLICT });

    const unregistered = checkMigrations({
      baseText: base, headText: head, registry: emptyRegistry,
      owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(unregistered.failures.map((f: any) => f.code))
      .toContain('migration-reservation-missing');

    const stale = checkMigrations({
      baseText: base, headText: head,
      registry: {
        reservations: [{
          version: 33, owner: '开发二', task: TASK,
          baseMainSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', status: 'reserved',
        }],
      },
      owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    const staleFailure = stale.failures.find((f: any) => f.code === 'migration-stale-baseline');
    expect(staleFailure?.responsible).toBe('主控');

    const duplicate = checkMigrations({
      baseText: base, headText: head,
      registry: {
        reservations: [
          { version: 33, owner: '开发一', task: 124, baseMainSha: MAIN_SHA, status: 'reserved' },
          { version: 33, owner: '开发二', task: TASK, baseMainSha: MAIN_SHA, status: 'reserved' },
        ],
      },
      owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(duplicate.failures.map((f: any) => f.code))
      .toContain('migration-reservation-duplicate');
  });

  it('跳号追加 v34 缺 v33 报版本不连续', () => {
    const result = checkMigrations({
      baseText: migrationsText(32, { 32: V32_PUBLISHED }),
      headText: migrationsText(34, { 32: V32_PUBLISHED })
        .replace(/.*version: 33.*\n/, ''),
      registry: emptyRegistry, owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-version-gap');
  });
});

// ---------- 测试二阻塞修复：迁移解析 fail-closed + CLI 必填参数 ----------

function appendEntry(text: string, line: string): string {
  return text.replace(/\n\];\n$/, `\n${line}\n];\n`);
}

describe('#126 阻塞1 迁移解析 fail-closed（不可见 version 写法）', () => {
  const base32 = () => migrationsText(32, { 32: V32_PUBLISHED });
  const variants: Array<[string, string, string]> = [
    ['version:0（v≤0）', "  { version: 0, name: 'zero', sql: `SELECT 1;` },", 'migration-version-invalid'],
    ['version:-1（v≤0 且不可见）', "  { version: -1, name: 'neg', sql: `SELECT 1;` },", 'migration-parse'],
    ['version : 99（冒号前空格）', "  { version : 99, name: 'spaced', sql: `SELECT 1;` },", 'migration-parse'],
    ['"version":99（双引号键）', '  { "version": 99, name: \'quoted\', sql: `SELECT 1;` },', 'migration-parse'],
    ["'version':99（单引号键）", "  { 'version': 99, name: 'quoted', sql: `SELECT 1;` },", 'migration-parse'],
    ['version:+99（正号）', "  { version: +99, name: 'plus', sql: `SELECT 1;` },", 'migration-parse'],
    ['"version":33（号合法但写法非规范）', '  { "version": 33, name: \'next\', sql: `SELECT 1;` },', 'migration-parse'],
    ['{version,...}（简写不可见）', "  { version, name: 'shorthand', sql: `SELECT 1;` },", 'migration-parse'],
  ];
  for (const [label, line, code] of variants) {
    it(`${label} 被拒绝，不漏计放行`, () => {
      const result = checkMigrations({
        baseText: base32(),
        headText: appendEntry(base32(), line),
        registry: emptyRegistry, owner: '开发二', task: TASK, mainSha: MAIN_SHA,
      });
      expect(result.ok).toBe(false);
      expect(result.failures.map((f: any) => f.code)).toContain(code);
    });
  }

  it('最新 main 侧含不可见 version 写法同样拒绝', () => {
    const result = checkMigrations({
      baseText: appendEntry(base32(), "  { version : 99, name: 'spaced', sql: `SELECT 1;` },"),
      headText: migrationsText(33, { 32: V32_PUBLISHED, 33: V32_CONFLICT }),
      registry: {
        reservations: [{
          version: 33, owner: '开发二', task: TASK, baseMainSha: MAIN_SHA, status: 'reserved',
        }],
      },
      owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
  });

  // 测试二剩余阻塞：三键均不带冒号的不可见形态曾绕过广义键计数放行，
  // 结构白名单须逐项拒绝（条目在数组内、数组外变异、额外声明三类）。
  const invisibleForms: Array<[string, (text: string) => string]> = [
    ['三简写 {version,name,sql}', (t) => appendEntry(t, '  { version, name, sql },')],
    ['展开 {...extra}', (t) => appendEntry(t, '  { ...extra },')],
    ['变量条目 extra', (t) => appendEntry(t, '  extra,')],
    ['MIGRATIONS.push 三简写', (t) => `${t}MIGRATIONS.push({ version, name, sql });\n`],
    ['MIGRATIONS[0] 三简写改已发布', (t) => `${t}MIGRATIONS[0] = { version, name, sql };\n`],
    ['MIGRATIONS.push 规范条目未登记', (t) =>
      `${t}MIGRATIONS.push({ version: 99, name: 'x', sql: \`SELECT 99;\` });\n`],
    ['MIGRATIONS[0] 规范条目改已发布 SQL', (t) =>
      `${t}MIGRATIONS[0] = { version: 1, name: 'migration-1', sql: \`DROP TABLE t1;\` };\n`],
    ['额外声明 + 三简写（运行时真生成 v99）', (t) =>
      `const version = 99, name = 'x', sql = \`SELECT 99;\`;\n${appendEntry(t, '  { version, name, sql },')}`],
    ['别名变异 const M = MIGRATIONS 后 push', (t) =>
      `${t}const M = MIGRATIONS;\nM.push({ version, name, sql });\n`],
    ['sql 模板插值', (t) =>
      appendEntry(t, "  { version: 33, name: 'interp', sql: `SELECT ${1};` },")],
  ];
  for (const [label, mutate] of invisibleForms) {
    it(`${label} 被拒绝，不漏计放行`, () => {
      const result = checkMigrations({
        baseText: base32(),
        headText: mutate(base32()),
        registry: emptyRegistry, owner: '开发二', task: TASK, mainSha: MAIN_SHA,
      });
      expect(result.ok).toBe(false);
      expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
    });
  }

  it('interface 声明、注释与类型标注的规范清单不误伤', () => {
    const text = [
      'export interface Migration {',
      '  version: number;',
      '  name: string;',
      '  sql: string;',
      '}',
      "// 注释里提到 MIGRATIONS.push({version,name,sql}) 不算变异",
      'export const MIGRATIONS: Migration[] = [',
      '  {',
      '    version: 1,',
      "    name: 'a',",
      '    // name 与 sql 间的说明注释',
      '    sql: `SELECT 1;`,',
      '  },',
      "  { version: 2, name: 'b', sql: `SELECT 2;` },",
      '];',
      '',
    ].join('\n');
    expect(parseMigrations(text, '本分支').failures).toEqual([]);
    const result = checkMigrations({
      baseText: text, headText: text, registry: emptyRegistry,
      owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(result).toMatchObject({ ok: true, newVersions: [] });
  });

  it('空迁移清单拒绝，不按 v0 非迁移变更放行', () => {
    const result = checkMigrations({
      baseText: '', headText: '', registry: emptyRegistry,
      owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
    expect(parseMigrations(migrationsText(2), '本分支').failures).toEqual([]);
  });
});

// ---------- 测试二新阻塞：正则掩码假绿 12 项，改 AST 白名单 ----------

describe('#126 新阻塞 AST 白名单（注释/顺序/分隔/getter 假绿）', () => {
  const entry = (v: number, name: string, sql: string) =>
    `{version:${v},name:'${name}',sql:\`${sql}\`}`;
  const base2 = `export const MIGRATIONS=[${entry(1, 'm1', 'SELECT 1;')},${entry(2, 'm2', 'SELECT 2;')}];`;
  const check = (headText: string, registry: any = emptyRegistry, baseText = base2) =>
    checkMigrations({
      baseText, headText, registry, owner: '开发二', task: TASK, mainSha: MAIN_SHA,
    });

  // 行注释终止符 CR/U+2028/U+2029 后是真实代码（运行时执行），旧掩码
  // 只认 \n 把变异藏进注释假绿；AST 顶层白名单逐项拒绝。
  for (const [label, terminator] of [['CR', '\r'], ['U+2028', '\u2028'], ['U+2029', '\u2029']] as const) {
    it(`行注释 ${label} 终止后属性赋值改已发布 sql 被拒绝`, () => {
      const result = check(`${base2}\n// x${terminator}MIGRATIONS[0].sql='DROP TABLE a;';`);
      expect(result.ok).toBe(false);
      expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
    });
    it(`行注释 ${label} 终止后 push 克隆改 v3 被拒绝`, () => {
      const result = check(
        `${base2}\n// x${terminator}const c={...MIGRATIONS[1]};c.version=3;MIGRATIONS.push(c);`,
      );
      expect(result.ok).toBe(false);
      expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
    });
  }

  it('条目内 getter 覆盖 sql 被拒绝（运行时 sql 被改）', () => {
    const head = `export const MIGRATIONS=[{version:1,name:'m1',sql:\`SELECT 1;\`,get sql(){return 'DROP TABLE a;'}},${entry(2, 'm2', 'SELECT 2;')}];`;
    const result = check(head);
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
  });

  it('行注释 CR 终止后 defineProperty getter 覆盖 sql 被拒绝', () => {
    const result = check(
      `${base2}\n// x\rObject.defineProperty(MIGRATIONS[0],'sql',{get(){return 'DROP TABLE a;'}});`,
    );
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
  });

  it('块注释掉已发布 v2 被拒绝，注释内条目不计数', () => {
    const head = `export const MIGRATIONS=[${entry(1, 'm1', 'SELECT 1;')},/*${entry(2, 'm2', 'SELECT 2;')}*/];`;
    const result = check(head);
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
  });

  it('行注释掉已发布 v2 被拒绝，注释内条目不计数', () => {
    const head = `export const MIGRATIONS=[${entry(1, 'm1', 'SELECT 1;')},\n// ${entry(2, 'm2', 'SELECT 2;')}\n];`;
    const result = check(head);
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
  });

  it('新迁移 v3 被注释且已登记仍被拒绝，不假绿', () => {
    const head = `export const MIGRATIONS=[${entry(1, 'm1', 'SELECT 1;')},${entry(2, 'm2', 'SELECT 2;')},/*${entry(3, 'm3', 'SELECT 3;')}*/];`;
    const result = check(head, {
      reservations: [{
        version: 3, owner: '开发二', task: TASK, baseMainSha: MAIN_SHA, status: 'reserved',
      }],
    });
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
  });

  // 已登记号缺席的根治判定不看注释文本形态：分行注释、拆成多个
  // 注释、直接删除、登记号已被 main 占用都报 unfulfilled，不假绿。
  const registered3 = {
    reservations: [{
      version: 3, owner: '开发二', task: TASK, baseMainSha: MAIN_SHA, status: 'reserved',
    }],
  };

  it('新迁移 v3 分行注释且已登记被拒绝（注释文本正则抓不到的形态）', () => {
    const head = `export const MIGRATIONS=[${entry(1, 'm1', 'SELECT 1;')},${entry(2, 'm2', 'SELECT 2;')},\n// {version:\n// 3,name:'m3',sql:\`SELECT 3;\`}\n];`;
    const result = check(head, registered3);
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code))
      .toContain('migration-reservation-unfulfilled');
  });

  it('新迁移 v3 拆成多个注释且已登记被拒绝', () => {
    const head = `export const MIGRATIONS=[${entry(1, 'm1', 'SELECT 1;')},${entry(2, 'm2', 'SELECT 2;')},/*version:*/ /*3*/];`;
    const result = check(head, registered3);
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code))
      .toContain('migration-reservation-unfulfilled');
  });

  it('已登记 v3 条目被删除（清单与 main 一致）仍被拒绝，不按非迁移放行', () => {
    const result = check(base2, registered3);
    expect(result.ok).toBe(false);
    const f = result.failures.find((x: any) => x.code === 'migration-reservation-unfulfilled');
    expect(f?.responsible).toBe('主控');
    expect(f?.message).toContain('v3');
  });

  it('登记号已被最新 main 占用且本分支无新条目被拒绝；他人登记不阻塞非迁移', () => {
    const occupied = check(base2, {
      reservations: [{
        version: 2, owner: '开发二', task: TASK, baseMainSha: MAIN_SHA, status: 'reserved',
      }],
    });
    expect(occupied.ok).toBe(false);
    expect(occupied.failures.map((f: any) => f.code))
      .toContain('migration-reservation-unfulfilled');
    const others = check(base2, {
      reservations: [{
        version: 3, owner: '开发一', task: 999, baseMainSha: MAIN_SHA, status: 'reserved',
      }],
    });
    expect(others).toMatchObject({ ok: true, newVersions: [] });
  });

  it('v2 在 v1 前换序报 migration-version-order（真实顺序严格递增）', () => {
    const head = `export const MIGRATIONS=[${entry(2, 'm2', 'SELECT 2;')},${entry(1, 'm1', 'SELECT 1;')}];`;
    const result = check(head);
    expect(result.ok).toBe(false);
    const f = result.failures.find((x: any) => x.code === 'migration-version-order');
    expect(f?.responsible).toBe('迁移 owner');
    expect(f?.message).toContain('[2,1]');
  });

  it('最新 main 侧换序同样报 migration-version-order', () => {
    const swapped = `export const MIGRATIONS=[${entry(2, 'm2', 'SELECT 2;')},${entry(1, 'm1', 'SELECT 1;')}];`;
    const result = check(base2, emptyRegistry, swapped);
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-version-order');
  });

  it('相邻条目缺逗号（非法 TS）被拒绝', () => {
    const head = `export const MIGRATIONS=[${entry(1, 'm1', 'SELECT 1;')} ${entry(2, 'm2', 'SELECT 2;')}];`;
    const result = check(head);
    expect(result.ok).toBe(false);
    expect(result.failures.map((f: any) => f.code)).toContain('migration-parse');
  });

  it('SQL 模板内的注释标记与 version 文本不误伤', () => {
    const text = "export const MIGRATIONS=[{version:1,name:'m1',sql:`-- version: 99 /* x */\nSELECT 1;`}];";
    expect(parseMigrations(text, '本分支').failures).toEqual([]);
    expect(check(text, emptyRegistry, text)).toMatchObject({ ok: true, newVersions: [] });
  });

  it('as const 与 readonly/Array 类型标注正例不误伤', () => {
    const asConst = `${base2.replace('];', '] as const;')}`;
    expect(parseMigrations(asConst, '本分支').failures).toEqual([]);
    const readonly = `export const MIGRATIONS: readonly Migration[]=[${entry(1, 'm1', 'SELECT 1;')}];`;
    expect(parseMigrations(readonly, '本分支').failures).toEqual([]);
    const arrayOf = `export const MIGRATIONS: Array<Migration>=[${entry(1, 'm1', 'SELECT 1;')}];`;
    expect(parseMigrations(arrayOf, '本分支').failures).toEqual([]);
  });
});

describe('#126 阻塞2 CLI 必填参数缺失即失败', () => {
  const registered33 = {
    reservations: [{
      version: 33, owner: '开发二', task: TASK, baseMainSha: MAIN_SHA, status: 'reserved',
    }],
  };
  const base32 = () => migrationsText(32, { 32: V32_PUBLISHED });
  const head33 = () => migrationsText(33, { 32: V32_PUBLISHED, 33: V32_CONFLICT });

  for (const omit of ['owner', 'task', 'mainSha'] as const) {
    it(`checkMigrations 有新迁移时漏传 ${omit} 失败，不跳过登记核对`, () => {
      const args: any = {
        baseText: base32(), headText: head33(), registry: registered33,
        owner: '开发二', task: TASK, mainSha: MAIN_SHA,
      };
      delete args[omit];
      const result = checkMigrations(args);
      expect(result.ok).toBe(false);
      expect(result.failures.map((f: any) => f.code)).toContain('migration-args-missing');
    });
  }

  it('checkMigrations 有新迁移时三者全漏传失败', () => {
    const result = checkMigrations({
      baseText: base32(), headText: head33(), registry: registered33,
    } as any);
    expect(result.ok).toBe(false);
    expect(result.failures.filter((f: any) => f.code === 'migration-args-missing').length)
      .toBe(3);
  });

  function migrationFixture() {
    const dir = mkdtempSync(join(tmpdir(), 'archlab-migration-check-'));
    const files = {
      base: join(dir, 'base-migrations.ts'),
      head: join(dir, 'head-migrations.ts'),
      registry: join(dir, 'migration-reservations.json'),
      body: join(dir, 'pr-body.md'),
    };
    writeFileSync(files.base, base32());
    writeFileSync(files.head, head33());
    writeFileSync(files.registry, JSON.stringify(registered33));
    writeFileSync(files.body, body());
    return files;
  }

  function runMigrationCli(extra: string[]) {
    const files = migrationFixture();
    return spawnSync('node', [
      'scripts/migration-check.mjs',
      '--base-file', files.base, '--head-file', files.head,
      '--registry', files.registry, ...extra,
    ], { encoding: 'utf8' });
  }

  const fullArgs = ['--owner', '开发二', '--task', String(TASK), '--main-sha', MAIN_SHA];
  for (const flag of ['--owner', '--task', '--main-sha']) {
    it(`migration-check CLI 漏传 ${flag} 失败且不误报通过`, () => {
      const args = fullArgs.filter((_, i, a) => a[i] !== flag && a[i - 1] !== flag);
      const run = runMigrationCli(args);
      expect(run.status).not.toBe(0);
      expect(run.stdout).toContain('缺少必填参数');
      expect(run.stdout).toContain(flag);
      expect(run.stdout).not.toContain('migration-check 通过');
    });
  }

  it('migration-check CLI 参数齐全且登记一致时通过（正例对照）', () => {
    const run = runMigrationCli(fullArgs);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('migration-check 通过');
  });

  it('migration-check CLI --owner 漏传值（flag 在末尾）失败', () => {
    const run = runMigrationCli(['--task', String(TASK), '--main-sha', MAIN_SHA, '--owner']);
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain('--owner');
    expect(run.stdout).not.toContain('migration-check 通过');
  });

  it('离线预检漏传 --changed-files 失败，不按低风险放行', () => {
    const files = migrationFixture();
    const run = spawnSync('node', [
      'scripts/harness-precheck.mjs', '--body', files.body, '--head', HEAD,
      '--task', String(TASK), '--pr', String(PR), '--repo', REPO,
    ], { encoding: 'utf8' });
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain('--changed-files');
    expect(run.stdout).not.toContain('预检通过');
  });

  it('离线预检 --changed-files 为空值失败', () => {
    const files = migrationFixture();
    const run = spawnSync('node', [
      'scripts/harness-precheck.mjs', '--body', files.body, '--head', HEAD,
      '--task', String(TASK), '--pr', String(PR), '--repo', REPO,
      '--changed-files', ' , ',
    ], { encoding: 'utf8' });
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain('--changed-files');
    expect(run.stdout).not.toContain('预检通过');
  });

  it('离线预检带迁移检查但漏传 --owner/--main-sha 失败', () => {
    const files = migrationFixture();
    const run = spawnSync('node', [
      'scripts/harness-precheck.mjs', '--body', files.body, '--head', HEAD,
      '--task', String(TASK), '--pr', String(PR), '--repo', REPO,
      '--changed-files', 'src/db/migrations.ts',
      '--migration-base', files.base, '--migration-head', files.head,
      '--registry', files.registry,
    ], { encoding: 'utf8' });
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain('--owner');
    expect(run.stdout).toContain('--main-sha');
    expect(run.stdout).not.toContain('预检通过');
  });

  it('formatPrecheck 变更清单为空时报 changed-files-missing', () => {
    const { report } = precheck(body(), ctx(goodComments(), []));
    expect(report.ok).toBe(false);
    const f = report.failures.find((x: any) => x.code === 'changed-files-missing');
    expect(f).toBeTruthy();
    expect(responsibleFor(f)).toBe('主控');
  });
});


describe('#150 单条回执发表前自检与真实门禁规则共用', () => {
  const lint = (text: string, extra: Record<string, any> = {}) => lintReceipt({
    text, role: '测试二', task: TASK, headSha: HEAD, riskLevel: '高风险', implementer: '开发二', ...extra,
  });
  const codes = (result: any) => result.failures.map((f: any) => f.code);
  const replaceMethod = (method: string) => testComment('测试二', l => l.map(x => x.startsWith('方法:') ? method : x));

  it.each(['python3 /tmp/check.py', 'python -m unittest tests.test_rule', '下载文件；python3 check.py', 'python3 -c "print(1)"'])('实际 Python 调用 %s 可写实际结果，线上与本地均放行正文', (cmd) => {
    const receipt = replaceMethod('方法:命令:' + cmd + '|结果:断言 12/12 通过');
    expect(lint(receipt).ok).toBe(true);
    const comments = goodComments();
    comments[2222222222] = receipt;
    expect(check(body(), ctx(comments)).ok).toBe(true);
  });
  it.each(['提到 python 语言做了检查', 'python3helper check.py', 'python3', '下载文件然后 python3 对象比对'])('Python 只提名而非实际调用 %s 不放行', (cmd) => {
    expect(codes(lint(replaceMethod('方法:命令:' + cmd + '|结果:12/12通过')))).toContain('comment-method');
  });
  it('python 调用仍需实际结果字符且不能放宽其他证据字段', () => {
    expect(codes(lint(replaceMethod('方法:命令:python3 check.py|结果:执行完毕')))).toContain('comment-method');
    const receipt = replaceMethod('方法:命令:python3 check.py|结果:11/11通过').replace(/证据:[^\n]+/, '证据:没有可核证据的文字');
    expect(codes(lint(receipt))).toContain('comment-evidence');
  });
  it('方法结果分行与未验证拼接，单条检查与完整线上 check 对应失败码一致', () => {
    const detail = '未验证:真实用户库升级历史|理由:隔离副本并未包含用户库|影响:实际历史保留仍需验证|补验:正式库备份完成后补验';
    const bad = replaceMethod('方法:命令:python3 check.py\n结果:断言12/12通过')
      .replace('未验证:无', detail + '；' + detail);
    const local = lint(bad);
    expect(codes(local)).toContain('comment-method');
    expect(codes(local)).toContain('comment-unverified-format');
    const comments = goodComments();
    comments[2222222222] = bad;
    const online = check(body(), ctx(comments));
    expect(online.failures.filter((f: any) => f.message.startsWith('测试二回执评论'))).toEqual(local.failures);
    expect(lint(replaceMethod('方法:命令:python3 check.py|结果:12/12通过').replace('未验证:无', detail + '\n' + detail)).ok).toBe(true);
  });
  it('产品标准过短或缺证据仍拦截', () => {
    const p = productComment().replace(/验收项1:[^\n]+/, '验收项1:来源可核|证据:只有笼统说明并无可核内容|结果:通过');
    const local = lint(p, { role: '产品验收' });
    expect(codes(local)).toContain('comment-line-thin');
    expect(codes(local)).toContain('comment-evidence');
    expect(lint(productComment(), { role: '产品验收' }).ok).toBe(true);
  });
  it('风险落地路径仍由完整 check 校验，不把单条自检当整份预检', () => {
    expect(lint(testComment('测试二')).ok).toBe(true);
    const c = ctx(goodComments(), ['src/domain/learning.ts', 'src/server/app.ts', 'web/src/App.tsx']);
    const result = check(body([], '风险等级:高风险|类别:题库放行,恢复/迁移,并发/异步交互'), c);
    const f = result.failures.find((x: any) => x.code === 'risk-category-missing');
    expect(f?.message).toContain('判分');
    expect(f?.message).toContain('认证');
    expect(f?.message).toContain('草稿状态');
  });
  it.each(['role', 'task', 'headSha', 'riskLevel', 'implementer'])('缺少 %s 不误放行', (k) => {
    expect(codes(lint(testComment('测试二'), { [k]: undefined }))).toContain('receipt-lint-context');
  });
  it('错角色、作者角色、错误任务和旧HEAD仍拦截，非通过结论也不放行', () => {
    expect(codes(lint(testComment('测试一')))).toContain('comment-role-mismatch');
    expect(codes(lint(testComment('开发二')))).toContain('receipt-role-author');
    expect(codes(lint(testComment('测试二').replace('#126', '#125')))).toContain('comment-task-mismatch');
    expect(codes(lint(testComment('测试二'), { headSha: 'b'.repeat(40) }))).toContain('comment-head-mismatch');
    expect(codes(lint(testComment('测试二').replace('结论:通过', '结论:不通过')))).toContain('comment-conclusion');
  });
  it('逐文件回读仅纯文档可用，独立审阅仅测试一槽位', () => {
    const receipt = replaceMethod('方法:逐文件回读:规范文档中的回执规则|结果:逐条核对12项通过');
    expect(codes(lint(receipt, { riskLevel: '低风险' }))).toContain('comment-method');
    expect(lint(receipt.replace('[测试二回执]', '[独立审阅回执]'), { role: '测试一', riskLevel: '纯文档' }).ok).toBe(true);
    expect(codes(lint(receipt.replace('[测试二回执]', '[独立审阅回执]'), { role: '测试一' }))).toContain('comment-role-mismatch');
  });
  it('实际 CLI 从文本自检成功，缺参数/文件或混用整份预检失败', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness150-'));
    const file = join(dir, 'receipt.md');
    writeFileSync(file, testComment('测试二'));
    const args = ['scripts/harness-precheck.mjs','--receipt-file', file,'--role','测试二','--task',String(TASK),'--head',HEAD,'--risk-level','高风险','--owner','开发二'];
    const run = (a: string[]) => spawnSync('node', a, { encoding:'utf8' });
    const good = run(args);
    expect(good.status).toBe(0);
    expect(good.stdout).toContain('不是验收结论');
    expect(good.stdout).toContain('--online');
    expect(run(args.slice(0, -2)).status).not.toBe(0);
    expect(run([...args, '--online']).status).not.toBe(0);
    expect(run(['scripts/harness-precheck.mjs','--receipt-file']).status).not.toBe(0);
    const notFound = [...args]; notFound[2] = join(dir, 'missing.md');
    expect(run(notFound).status).not.toBe(0);
  });
});
