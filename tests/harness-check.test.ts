// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// #104 B harness 最小升级单测：check 纯函数表驱动 + 模板/workflow 守卫 + CLI 退出码。
// 文件名用 .test.ts：vitest 配置 include 为 tests/**/*.test.ts，.mjs 不会被拾取。

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-ignore scripts 为无类型 .mjs，vitest 转译不做类型检查
import { check } from '../scripts/harness-check.mjs';

const HEAD = 'dece03c441c69ac151a72bd04babbe6c40fd21f0';
const OLD = '13f4181833c82f5a55d03bcab4c68ca379c0a31b';
const FAKE = 'deadbeef'.repeat(5);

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

const GOOD: Record<number, string> = {
  1: '#104 harness 最小升级：八字段结构化检查、草稿警告与正式严格、edited 重触发；非目标：不改业务代码、不碰模考计时与小程序；依赖：无。',
  2: `HEAD: ${HEAD}`,
  3: '7 文件：scripts/harness-check.mjs、.github/workflows/harness.yml、.github/pull_request_template.md、AGENTS.md、docs/team-roles.md、docs/pr-checklist.md、tests/harness-check.test.ts。',
  4: '空模板送检 → 预期正式模式失败并逐字段点名，实际 8 字段全失败，证据 tests/harness-check.test.ts 空模板例；旧 SHA 送检 → 预期 sha-mismatch 并打印双值，实际与预期一致。',
  5: '本地 npm test 45 文件 202/202，typecheck 与 build 通过；CI 结果见运行链接，本地与 CI 分开记录。',
  6: '独立测试由测试二按反例矩阵复跑，结论通过，证据见测试报告评论；真实 GitHub 事件未验，理由是本地无事件环境，影响限于 workflow 触发形态，补验由本 PR 的 dogfood 三段运行链接承担。',
  7: '无数据/schema 变更；revert 本 PR 即恢复五关键词旧检查，历史 PR 正文与数据未动。',
  8: 'Codex 对当前 HEAD 验收定版，核对 dogfood 运行链接后给结论。',
};

function body(overrides: Record<number, string> = {}, omit: number[] = []): string {
  return TITLES.map((t, i) => i + 1)
    .filter((n) => !omit.includes(n))
    .map((n) => `## ${TITLES[n - 1]}\n\n${overrides[n] ?? GOOD[n]}\n`)
    .join('\n');
}

function codes(b: string, ctx: object = { headSha: HEAD, draft: false }) {
  const r = check(b, ctx);
  return { ...r, byField: Object.fromEntries(r.failures.map((f: any) => [f.field, f.code])) };
}

const DEMO = `## 1. 关联任务与范围

#77 停用题统计口径修复，六处查询加 approved+retired=0、历史保留；
非目标：不改数据、不开发小程序；依赖：无。

## 2. HEAD

HEAD: ${OLD}

## 3. 差异范围

6 文件（5 个业务文件 + tests/retired-stats.test.ts），只改停用题
统计查询与测试夹具，不动数据与页面。

## 4. 验收项证据

种子库基线后插 1 live + 4 retired/pending/disputed → 预期
approvedQuestions 只 +1，实际 762→763，证据
tests/retired-stats.test.ts 首例；预测门槛 29 live + 1 retired
独占第 5 域 → 预期不解锁，实际 distinct=29、domains=4，证据同
文件预测例。原退回意见处理：测试夹具空库假设 → 改种子库基线
差量，未改期望为 763。

## 5. 开发自测

本地 npm test 44 文件 197/197，typecheck、build 通过；CI 运行
https://github.com/itransform/arch-lab/actions/runs/50729154664
（45 文件 202/202，含合并基线口径），harness 运行
https://github.com/itransform/arch-lab/actions/runs/50729154826
输出 ok。开发自测含首例复现（修复前 1 失败、修复后 5/5）。

## 6. 独立测试与未验证

独立测试为验收方在内存 SQLite 构造可练/停用/待审/存疑/跨用户
样本复算（见 #77 验收评论），与开发自测分开；真实用户库存量
数字变化未验；PC/App 页面未单独枚举（同源接口）；下一步由
验收方对当前 HEAD 定版。

## 7. 回退

无 schema/数据变更，纯查询过滤+测试夹具；revert 本分支提交即
恢复旧口径，历史数据未动。

## 8. 可流转至（下一负责方）

验收方（Codex）对当前 HEAD 验收定版，并核对未验证项影响。
`;

describe('harness-check 正例', () => {
  it('完整正文（SHA=注入 head）正式模式通过', () => {
    const r = codes(body());
    expect(r.failures).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('pr-checklist §8 示范交验单重排版通过（示范 SHA 为事件 HEAD）', () => {
    const r = codes(DEMO, { headSha: OLD, draft: false });
    expect(r.failures).toEqual([]);
  });

  it('不适用+理由+替代检查及结果通过（纯文档）', () => {
    const r = codes(body({ 5: '不适用全量测试：纯文档变更无代码路径，替代检查为逐文件回读与链接核对，结果 3/3 文档口径一致。' }));
    expect(r.failures).toEqual([]);
  });

  it('未验三要素齐全通过（无独立测试）', () => {
    const r = codes(body({ 6: '无独立测试：理由是本批为文档口径同步，影响限于文案一致性，补验由验收方回读四份文档承担，下一步验收方定版。' }));
    expect(r.failures).toEqual([]);
  });

  it('独立测试结论 + 无未验证带依据通过', () => {
    const r = codes(body({ 6: '独立测试由测试一复跑全量，结论通过，证据 tests/harness-check.test.ts；无未验证，依据为八字段正反例与 workflow 守卫均有单测覆盖。' }));
    expect(r.failures).toEqual([]);
  });

  it('字段 2 带标注基线 SHA 通过', () => {
    const r = codes(body({ 2: `HEAD: ${HEAD}\n基线 base：${OLD}` }));
    expect(r.failures).toEqual([]);
  });
});

describe('harness-check 反例（正式模式失败且原因码对）', () => {
  it('PR 模板原文失败且逐字段点名 8 字段', () => {
    const tpl = readFileSync(new URL('../.github/pull_request_template.md', import.meta.url), 'utf8');
    const r = codes(tpl);
    expect(r.ok).toBe(false);
    expect(Object.keys(r.byField).sort()).toEqual([...TITLES].sort());
  });

  it('只堆五关键词失败（8 字段 missing）', () => {
    const r = codes('HEAD 全量 未验证 回退 可流转至');
    expect(r.ok).toBe(false);
    expect(Object.values(r.byField)).toEqual(Array(8).fill('missing'));
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('逐字段缺失：删字段 %i 只报该字段', (n) => {
    const r = codes(body({}, [n]));
    expect(r.ok).toBe(false);
    expect(r.byField).toEqual({ [TITLES[n - 1]]: 'missing' });
  });

  it.each([1, 3, 4, 5, 6, 7, 8])('逐字段纯占位：字段 %i 写「待补」失败', (n) => {
    const r = codes(body({ [n]: '待补' }));
    expect(r.ok).toBe(false);
    expect(r.byField[TITLES[n - 1]]).toBe('placeholder');
  });

  it('字段 2 纯占位失败（sha-missing）', () => {
    const r = codes(body({ 2: '待补' }));
    expect(r.byField['2. HEAD']).toBe('sha-missing');
  });

  it('不适用无理由失败', () => {
    const r = codes(body({ 5: '不适用' }));
    expect(r.ok).toBe(false);
    expect(r.byField['5. 开发自测']).toBeDefined();
  });

  it('未验缺影响/补验失败', () => {
    const r = codes(body({ 6: '独立测试由测试二复跑，结论通过，证据见报告评论；真机未验，理由是没有可用设备。' }));
    expect(r.byField['6. 独立测试与未验证']).toBe('no-evidence');
  });

  it('短 SHA 失败（sha-format）', () => {
    const r = codes(body({ 2: `HEAD: ${HEAD.slice(0, 7)}` }));
    expect(r.byField['2. HEAD']).toBe('sha-format');
  });

  it('大写 SHA 失败（sha-format，规格要求小写）', () => {
    const r = codes(body({ 2: `HEAD: ${HEAD.toUpperCase()}` }));
    expect(r.byField['2. HEAD']).toBe('sha-format');
  });

  it('编造 40 位 hex 失败（sha-mismatch，打印双值）', () => {
    const r = codes(body({ 2: `HEAD: ${FAKE}` }));
    expect(r.byField['2. HEAD']).toBe('sha-mismatch');
    const msg = r.failures.find((f: any) => f.field === '2. HEAD').message;
    expect(msg).toContain(FAKE);
    expect(msg).toContain(HEAD);
  });

  it('旧 SHA（≠事件 head）失败（sha-mismatch）', () => {
    const r = codes(body({ 2: `HEAD: ${OLD}` }));
    expect(r.byField['2. HEAD']).toBe('sha-mismatch');
  });

  it('字段 2 双 SHA 未标注失败（sha-ambiguous）', () => {
    const r = codes(body({ 2: `HEAD: ${HEAD}\n另一提交 ${OLD}` }));
    expect(r.byField['2. HEAD']).toBe('sha-ambiguous');
  });

  it('未传入事件 head.sha 显式失败，不静默放行', () => {
    const r = codes(body(), { draft: false });
    expect(r.byField['2. HEAD']).toBe('sha-no-event');
  });

  it('标题改名视为缺失', () => {
    const r = codes(body().replace('## 7. 回退', '## 7. 回滚方案'));
    expect(r.byField['7. 回退']).toBe('missing');
  });

  it('回退只写「无」失败；独立测试只写「同上」失败；可流转至「待定」失败', () => {
    expect(codes(body({ 7: '无' })).ok).toBe(false);
    expect(codes(body({ 6: '独立测试：同上' })).ok).toBe(false);
    expect(codes(body({ 8: '待定' })).ok).toBe(false);
  });
});

describe('harness-check 草稿/正式模式与 CLI', () => {
  it('同一残缺正文 draft 通过且警告非空、正式失败', () => {
    const incomplete = '## 1. 关联任务与范围\n\n待补\n';
    const d = codes(incomplete, { headSha: HEAD, draft: true });
    expect(d.ok).toBe(true);
    expect(d.failures.length).toBeGreaterThan(0);
    expect(codes(incomplete, { headSha: HEAD, draft: false }).ok).toBe(false);
  });

  const script = new URL('../scripts/harness-check.mjs', import.meta.url).pathname;
  const runCli = (b: string, draft: boolean) =>
    spawnSync('node', [script], {
      env: { ...process.env, PR_BODY: b, PR_HEAD_SHA: HEAD, PR_DRAFT: String(draft) },
      encoding: 'utf8',
    });

  it('CLI：正式残缺 exit 1、草稿残缺 exit 0、正式完整 exit 0', () => {
    expect(runCli('待补', false).status).toBe(1);
    const d = runCli('待补', true);
    expect(d.status).toBe(0);
    expect(d.stdout).toContain('草稿模式');
    const ok = runCli(body(), false);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('非验收结论');
  });
});

describe('workflow 守卫（防回归删事件）', () => {
  const yml = readFileSync(new URL('../.github/workflows/harness.yml', import.meta.url), 'utf8');

  it('types 含 edited/ready_for_review/converted_to_draft', () => {
    for (const t of ['opened', 'synchronize', 'reopened', 'edited', 'ready_for_review', 'converted_to_draft']) {
      expect(yml).toContain(t);
    }
  });

  it('正文/head/draft 经 env 传入，contents:read，concurrency 取消过期运行', () => {
    expect(yml).toContain('PR_BODY: ${{ github.event.pull_request.body }}');
    expect(yml).toContain('PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}');
    expect(yml).toContain('PR_DRAFT: ${{ github.event.pull_request.draft }}');
    expect(yml).toContain('contents: read');
    expect(yml).toContain('cancel-in-progress: true');
    expect(yml).not.toContain('pull_request_target');
  });
});
