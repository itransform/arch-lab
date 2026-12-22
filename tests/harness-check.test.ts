// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// #104 B harness 单测，#119 v2 同步：ctx 升级为完整注入契约、字段 1 owner
// 行、字段 6 固定回执；旧「未验三要素替代独立测试」等冲突正例改必红。
// 逐编号 adversarial fixtures 见 tests/harness-check-v2.test.ts（161 例）。
// 文件名用 .test.ts：vitest 配置 include 为 tests/**/*.test.ts，.mjs 不会被拾取。

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-ignore scripts 为无类型 .mjs，vitest 转译不做类型检查
import { check } from '../scripts/harness-check.mjs';

const HEAD = 'dece03c441c69ac151a72bd04babbe6c40fd21f0';
const OLD = '13f4181833c82f5a55d03bcab4c68ca379c0a31b';
const FAKE = 'deadbeef'.repeat(5);
const REPO = 'itransform/arch-lab';
const PR = 999;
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

const permalink = (id: number) => `https://github.com/${REPO}/pull/${PR}#issuecomment-${id}`;

function testComment(role: string, task: number, head: string): string {
  return [
    `[${role}回执] 任务:#${task}|HEAD=${head}|结论:通过|阻塞问题:0`,
    '范围:本批全部变更文件与对应单测用例逐项核对',
    '方法:命令:npm test tests/harness-check.test.ts|结果:全部用例通过 88/88',
    '预期:固定回执齐全时检查整体通过',
    '实际:送检结果与逐项核对记录完全一致',
    '证据:tests/harness-check.test.ts 输出 88/88',
    '未验证:无',
    '下一步:产品验收后交 Codex 复核当前版本',
  ].join('\n');
}

function productComment(task: number, head: string): string {
  return [
    `[产品验收回执] 任务:#${task}|HEAD=${head}|结论:通过|阻塞问题:0`,
    '验收项1:固定回执门禁逐项核对完整无缺项|证据:tests/harness-check.test.ts 88/88|结果:通过',
    '未验证:无',
    '最终结论:通过',
    '下一步:交 Codex 对当前版本做最终验收',
  ].join('\n');
}

function commentEntry(id: number, body: string) {
  return {
    id,
    htmlUrl: permalink(id),
    issueUrl: `https://api.github.com/repos/${REPO}/issues/${PR}`,
    body,
  };
}

// 完整 ctx（规格 §5.5）：API 字段显式提供，不按空集放行。
function makeCtx(o: Record<string, any> = {}): any {
  const task = o.task ?? 104;
  const head = o.headSha ?? HEAD;
  return {
    headSha: head,
    draft: o.draft ?? false,
    repo: REPO,
    prNumber: PR,
    issue: {
      number: task,
      state: 'open',
      body: `任务:#${task}|唯一实现者:${o.issueImpl ?? '开发一'}\n任务说明正文。`,
      isPullRequest: false,
    },
    openPulls: o.openPulls ?? [],
    changedFiles: o.changedFiles ?? [
      'scripts/harness-check.mjs',
      '.github/workflows/harness.yml',
      '.github/pull_request_template.md',
      'AGENTS.md',
      'docs/team-roles.md',
      'docs/pr-checklist.md',
      'tests/harness-check.test.ts',
    ],
    commentsById: o.commentsById ?? {
      [ID1]: commentEntry(ID1, o.test1Comment ?? testComment('测试一', task, head)),
      [ID2]: commentEntry(ID2, testComment('测试二', task, head)),
      [ID3]: commentEntry(ID3, productComment(task, head)),
    },
    apiFailures: [],
  };
}

const GOOD: Record<number, string> = {
  1: '任务:#104|唯一实现者:开发一|现有在途PR:无\n#104 harness 最小升级：八字段结构化检查、草稿警告与正式严格、edited 重触发；非目标：不改业务代码、不碰模考计时与小程序；依赖：无。',
  2: `HEAD: ${HEAD}`,
  3: '7 文件：scripts/harness-check.mjs、.github/workflows/harness.yml、.github/pull_request_template.md、AGENTS.md、docs/team-roles.md、docs/pr-checklist.md、tests/harness-check.test.ts。',
  4: '空模板送检 → 预期正式模式失败并逐字段点名，实际 8 字段全失败，证据 tests/harness-check.test.ts 空模板例；旧 SHA 送检 → 预期 sha-mismatch 并打印双值，实际与预期一致。',
  5: '本地 npm test 45 文件 202/202，typecheck 与 build 通过；CI 结果见运行链接，本地与 CI 分开记录。',
  6: [
    '风险等级:高风险|类别:草稿状态',
    '实现者:开发一',
    `测试一:结论通过|HEAD=${HEAD}|回执=${permalink(ID1)}`,
    `测试二:结论通过|HEAD=${HEAD}|回执=${permalink(ID2)}`,
    `产品验收:结论通过|HEAD=${HEAD}|回执=${permalink(ID3)}`,
    '阻塞问题:0',
    '未验证:无',
  ].join('\n'),
  7: '无数据/schema 变更；revert 本 PR 即恢复五关键词旧检查，历史 PR 正文与数据未动。',
  8: 'Codex 对当前 HEAD 验收定版，核对 dogfood 运行链接后给结论。',
};

function body(overrides: Record<number, string> = {}, omit: number[] = []): string {
  return TITLES.map((t, i) => i + 1)
    .filter((n) => !omit.includes(n))
    .map((n) => `## ${TITLES[n - 1]}\n\n${overrides[n] ?? GOOD[n]}\n`)
    .join('\n');
}

// 同字段可多条 failure，断言码数组而非 byField 映射。
function run(b: string, ctx: any = makeCtx()) {
  const r = check(b, ctx);
  return { ...r, codeList: r.failures.map((f: any) => f.code) };
}

// 旧 pr-checklist §8 示范（无 owner 行、字段 6 自由文字）：v2 下必红。
const OLD_DEMO_FIELD6 =
  '独立测试为验收方在内存 SQLite 构造可练/停用/待审/存疑/跨用户样本复算（见 #77 验收评论），与开发自测分开；真实用户库存量数字变化未验；PC/App 页面未单独枚举（同源接口）；下一步由验收方对当前 HEAD 定版。';

describe('harness-check 正例（v2 固定回执）', () => {
  it('完整正文（owner 行 + 高风险双回执 + SHA=注入 head）正式模式通过', () => {
    const r = run(body());
    expect(r.failures).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('pr-checklist §8 新示范交验单以 fixture ctx 注入回执评论通过（示范 permalink 非真实回执）', () => {
    const doc = readFileSync(new URL('../docs/pr-checklist.md', import.meta.url), 'utf8');
    const demo = doc.slice(doc.indexOf('## 1. 关联任务与范围', doc.indexOf('## 8. 示范交验单')));
    const r = run(demo, makeCtx({ task: 77, headSha: OLD, changedFiles: ['tests/retired-stats.test.ts'] }));
    expect(r.failures).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('纯文档：字段 5 不适用+替代检查 + 风险纯文档 + 独立审阅回执 + 变更全 .md 通过', () => {
    const field6 = [
      '风险等级:纯文档|类别:无',
      '实现者:开发一',
      `测试一:结论通过|HEAD=${HEAD}|回执=${permalink(ID1)}`,
      '测试二:不适用|理由:纯文档',
      `产品验收:结论通过|HEAD=${HEAD}|回执=${permalink(ID3)}`,
      '阻塞问题:0',
      '未验证:无',
    ].join('\n');
    const review = [
      `[独立审阅回执] 任务:#104|HEAD=${HEAD}|结论:通过|阻塞问题:0`,
      '范围:本批全部变更文档与对应清单文案逐项核对',
      '方法:逐文件回读:docs/pr-checklist.md 与 docs/team-roles.md 全文|结果:两份文档口径一致无冲突',
      '预期:固定回执齐全时检查整体通过',
      '实际:送检结果与逐项核对记录完全一致',
      '证据:docs/pr-checklist.md 回读记录 2/2',
      '未验证:无',
      '下一步:产品验收后交 Codex 复核当前版本',
    ].join('\n');
    const r = run(
      body({
        3: '2 文件：docs/pr-checklist.md、docs/team-roles.md，只同步两份规范文案口径。',
        4: '两份文档口径核对 → 预期固定回执表述一致共 2 处，实际两处表述一致，证据 docs/pr-checklist.md 回读记录。',
        5: '不适用全量测试：纯文档变更无代码路径，替代检查为逐文件回读与链接核对，结果 2/2 文档口径一致。',
        6: field6,
      }),
      makeCtx({ changedFiles: ['docs/pr-checklist.md', 'docs/team-roles.md'], test1Comment: review }),
    );
    expect(r.failures).toEqual([]);
  });

  it('字段 2 带标注基线 SHA 通过', () => {
    const r = run(body({ 2: `HEAD: ${HEAD}\n基线 base：${OLD}` }));
    expect(r.failures).toEqual([]);
  });
});

describe('harness-check 旧逻辑废除（必红）', () => {
  it('未验三要素齐全但无独立测试回执必红（旧 OR 逻辑废除）', () => {
    const r = run(body({
      6: '无独立测试：理由是本批为文档口径同步，影响限于文案一致性，补验由验收方回读四份文档承担，下一步验收方定版。',
    }));
    expect(r.ok).toBe(false);
    expect(r.codeList.some((c: string) => c === 'risk-missing' || c === 'receipt-format')).toBe(true);
  });

  it('旧示范字段 6 自由文字必红', () => {
    const r = run(body({ 6: OLD_DEMO_FIELD6 }));
    expect(r.ok).toBe(false);
    expect(r.codeList.some((c: string) => c === 'risk-missing' || c === 'receipt-format')).toBe(true);
  });

  it('无 owner 行必红（owner-missing）', () => {
    const r = run(body({
      1: '#104 harness 最小升级：八字段结构化检查、草稿警告与正式严格；非目标：不改业务代码、不碰模考计时与小程序；依赖：无。',
    }));
    expect(r.codeList).toContain('owner-missing');
  });
});

describe('harness-check 反例（正式模式失败且原因码对）', () => {
  it('PR 模板原文失败且逐字段点名 8 字段', () => {
    const tpl = readFileSync(new URL('../.github/pull_request_template.md', import.meta.url), 'utf8');
    const r = run(tpl);
    expect(r.ok).toBe(false);
    expect([...new Set(r.failures.map((f: any) => f.field))].sort()).toEqual([...TITLES].sort());
  });

  it('只堆五关键词失败（8 字段 missing）', () => {
    const r = run('HEAD 全量 未验证 回退 可流转至');
    expect(r.ok).toBe(false);
    expect(r.codeList.filter((c: string) => c === 'missing')).toHaveLength(8);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('逐字段缺失：删字段 %i 报 missing（字段 1/6 另报 owner/risk/receipt 码）', (n) => {
    const r = run(body({}, [n]));
    expect(r.ok).toBe(false);
    expect(r.failures.some((f: any) => f.field === TITLES[n - 1] && f.code === 'missing')).toBe(true);
    if (n === 1) expect(r.codeList).toContain('owner-missing');
    if (n === 6) expect(r.codeList).toContain('risk-missing');
  });

  it.each([1, 3, 4, 5, 7, 8])('逐字段纯占位：字段 %i 写「待补」报 placeholder', (n) => {
    const r = run(body({ [n]: '待补' }));
    expect(r.ok).toBe(false);
    expect(r.failures.some((f: any) => f.field === TITLES[n - 1] && f.code === 'placeholder')).toBe(true);
  });

  it('字段 1 纯占位另报 owner-missing；字段 6 纯占位改报固定行码', () => {
    expect(run(body({ 1: '待补' })).codeList).toContain('owner-missing');
    const r6 = run(body({ 6: '待补' }));
    expect(r6.codeList).toContain('receipt-format');
    expect(r6.codeList).not.toContain('placeholder');
  });

  it('字段 2 纯占位失败（sha-missing）', () => {
    expect(run(body({ 2: '待补' })).codeList).toContain('sha-missing');
  });

  it('不适用无理由失败（字段 5 旧规则保留）', () => {
    const r = run(body({ 5: '不适用' }));
    expect(r.ok).toBe(false);
    expect(r.failures.some((f: any) => f.field === '5. 开发自测')).toBe(true);
  });

  it('短 SHA 失败（sha-format）', () => {
    expect(run(body({ 2: `HEAD: ${HEAD.slice(0, 7)}` })).codeList).toContain('sha-format');
  });

  it('大写 SHA 失败（sha-format，规格要求小写）', () => {
    expect(run(body({ 2: `HEAD: ${HEAD.toUpperCase()}` })).codeList).toContain('sha-format');
  });

  it('编造 40 位 hex 失败（sha-mismatch，打印双值）', () => {
    const r = run(body({ 2: `HEAD: ${FAKE}` }));
    expect(r.codeList).toContain('sha-mismatch');
    const msg = r.failures.find((f: any) => f.code === 'sha-mismatch').message;
    expect(msg).toContain(FAKE);
    expect(msg).toContain(HEAD);
  });

  it('旧 SHA（≠事件 head）失败（sha-mismatch）', () => {
    expect(run(body({ 2: `HEAD: ${OLD}` })).codeList).toContain('sha-mismatch');
  });

  it('字段 2 双 SHA 未标注失败（sha-ambiguous）', () => {
    expect(run(body({ 2: `HEAD: ${HEAD}\n另一提交 ${OLD}` })).codeList).toContain('sha-ambiguous');
  });

  it('未传入事件 head.sha 显式失败，不静默放行', () => {
    const ctx = makeCtx();
    delete ctx.headSha;
    expect(run(body(), ctx).codeList).toContain('sha-no-event');
  });

  it('标题改名视为缺失', () => {
    const r = run(body().replace('## 7. 回退', '## 7. 回滚方案'));
    expect(r.failures.some((f: any) => f.field === '7. 回退' && f.code === 'missing')).toBe(true);
  });

  it('回退只写「无」失败；独立测试只写「同上」失败；可流转至「待定」失败', () => {
    expect(run(body({ 7: '无' })).ok).toBe(false);
    const same = run(body({ 6: '独立测试：同上' }));
    expect(same.ok).toBe(false);
    expect(same.codeList).toContain('receipt-format');
    expect(run(body({ 8: '待定' })).ok).toBe(false);
  });
});

describe('harness-check 草稿/正式模式与 CLI', () => {
  it('同一残缺正文 draft 通过且警告非空、正式失败，清单一致', () => {
    const incomplete = '## 1. 关联任务与范围\n\n待补\n';
    const d = run(incomplete, makeCtx({ draft: true }));
    expect(d.ok).toBe(true);
    expect(d.failures.length).toBeGreaterThan(0);
    const ready = run(incomplete, makeCtx({ draft: false }));
    expect(ready.ok).toBe(false);
    expect([...d.codeList].sort()).toEqual([...ready.codeList].sort());
  });

  const script = new URL('../scripts/harness-check.mjs', import.meta.url).pathname;
  // 故意不给 GITHUB_TOKEN：CLI 不得打真实网络，api-context-missing 入清单。
  // 正式完整 exit 0 需 API 回读回执，绿路径由 v2 fixtures 的 stub 覆盖。
  const runCli = (b: string, draft: boolean) =>
    spawnSync('node', [script], {
      env: {
        PATH: process.env.PATH ?? '',
        PR_BODY: b,
        PR_HEAD_SHA: HEAD,
        PR_DRAFT: String(draft),
        PR_NUMBER: String(PR),
        PR_REPO: REPO,
      },
      encoding: 'utf8',
    });

  it('CLI：正式残缺 exit 1、草稿残缺 exit 0 且文案含非合并授权', () => {
    expect(runCli('待补', false).status).toBe(1);
    const d = runCli('待补', true);
    expect(d.status).toBe(0);
    expect(d.stdout).toContain('草稿模式');
    expect(d.stdout).toContain('非合并授权');
    expect(d.stdout).toContain('api-context-missing');
  });
});

describe('workflow 守卫（防回归删事件/扩权限）', () => {
  const yml = readFileSync(new URL('../.github/workflows/harness.yml', import.meta.url), 'utf8');

  it('types 含 edited/ready_for_review/converted_to_draft', () => {
    for (const t of ['opened', 'synchronize', 'reopened', 'edited', 'ready_for_review', 'converted_to_draft']) {
      expect(yml).toContain(t);
    }
  });

  it('env 六项齐全、三项只读权限、无 write、无 pull_request_target、concurrency 取消过期运行', () => {
    expect(yml).toContain('PR_BODY: ${{ github.event.pull_request.body }}');
    expect(yml).toContain('PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}');
    expect(yml).toContain('PR_DRAFT: ${{ github.event.pull_request.draft }}');
    expect(yml).toContain('PR_NUMBER: ${{ github.event.pull_request.number }}');
    expect(yml).toContain('PR_REPO: ${{ github.repository }}');
    expect(yml).toContain('GITHUB_TOKEN: ${{ github.token }}');
    expect(yml).toContain('contents: read');
    expect(yml).toContain('pull-requests: read');
    expect(yml).toContain('issues: read');
    expect(yml).not.toMatch(/:\s*write\b/);
    expect(yml).toContain('cancel-in-progress: true');
    expect(yml).not.toContain('pull_request_target');
  });
});
