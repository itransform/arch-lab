// ArchLab Copyright (c) 2026 lutao. All rights reserved.
//
// 提交前预检 dry-run（#126）：复用 scripts/harness-check.mjs 同一校验逻辑
// （check/collectContext/identifyRisks/receiptTemplates），不重复造规则。
// 转 ready 前主控必须跑一次且通过；预检按正式（非草稿）严格口径判定，
// 线上 harness 仍严格，预检通过不替代独立测试/产品回执与 Codex 验收，
// 作者/主控不得替独立角色补签回执。
//
// 用法（离线，正文与上下文由文件注入，适合开 PR 前/草稿阶段）：
//   node scripts/harness-precheck.mjs --body pr-body.md --head <40位hex> \
//     --task 126 --pr 999 --repo itransform/arch-lab \
//     --changed-files scripts/a.mjs,tests/a.test.ts \
//     --issue-body issue.md [--comments comments.json] [--open-pulls pulls.json] \
//     [--migration-base main-migrations.ts --migration-head migrations.ts \
//      --owner 开发二 --main-sha <40位hex>]
// 必填口径（fail-closed）：离线 --changed-files 必填且非空，漏传即失败，
// 不按空变更集判低风险放行；带 --migration-base/--migration-head 时两者
// 须成对，且 --owner/--task/--main-sha 必填，缺一即失败、不误报通过。
// 用法（在线，与 workflow 相同 env，API 回读后严格判定）：
//   PR_BODY=... PR_HEAD_SHA=... PR_NUMBER=... PR_REPO=... GITHUB_TOKEN=... \
//     node scripts/harness-precheck.mjs --online
// 只打印三份回执格式：--templates-only --task 126 --head <40位hex>
// 回执发表前单条自检（只验正文结构，不验证身份、真实性或风险路径）：
//   node scripts/harness-precheck.mjs --receipt-file receipt.md --role 测试二 --task 150 \
//     --head <40位hex> --risk-level 高风险 --owner Codex
// 自检通过后由该角色本人发表，再由主控用完整 --online 预检当前 HEAD。

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  check,
  collectContext,
  identifyRisks,
  receiptTemplates,
  lintReceipt,
} from './harness-check.mjs';
import { checkMigrations } from './migration-check.mjs';

// 失败码 → 责任人（只做分派提示，判定规则全部来自 harness-check）。
// 回执评论类失败从消息中的角色标签识别槽位，精确提示到对应独立角色。
export function responsibleFor(failure) {
  const { code, message } = failure;
  const slot = message.match(/^(测试一|测试二|产品验收)回执评论/);
  if (slot) return slot[1];
  if (code === 'receipt-missing-test1' || code === 'receipt-missing-test2') {
    return code.endsWith('test1') ? '测试一' : '测试二';
  }
  if (code === 'receipt-missing-product') return '产品验收';
  if (code.startsWith('migration-')) return failure.responsible ?? '主控';
  if (code === 'changed-files-missing') return '主控';
  if (code.startsWith('owner-') || code.startsWith('api-') || code === 'draft-flag-invalid') {
    return '主控';
  }
  if (code.startsWith('risk-') || code.startsWith('receipt-') ||
      code.startsWith('blocking-') || code.startsWith('unverified-') ||
      code.startsWith('comment-')) {
    return '作者（字段 6 声明/回填）';
  }
  return '作者';
}

// 把 check() 结果格式化为可执行预检报告：当前 HEAD/任务/链接、三份真实
// 回执格式、风险识别、逐项失败（责任人 + 修复说明即 harness 原消息）。
export function formatPrecheck({ body, ctx, result, migration }) {
  const lines = [];
  const taskMatch = String(body ?? '').match(/^任务:#([1-9]\d*)\|/m);
  const task = ctx.task ?? (taskMatch ? Number(taskMatch[1]) : null);
  lines.push('== harness 提交前预检（dry-run，正式严格口径；非验收结论、非合并授权）==');
  lines.push(`当前 HEAD: ${ctx.headSha ?? '(未传入)'}`);
  lines.push(`任务: ${task ? `#${task}` : '(正文字段 1 未解析出任务号)'}`);
  if (ctx.repo && ctx.prNumber) {
    lines.push(`PR 链接: https://github.com/${ctx.repo}/pull/${ctx.prNumber}`);
  }
  if (task && ctx.repo) {
    lines.push(`任务链接: https://github.com/${ctx.repo}/issues/${task}`);
  }

  const risks = identifyRisks(body, ctx.changedFiles);
  lines.push(risks.length
    ? `风险识别: 命中高风险类别 ${risks.map((r) => `${r.category}（${r.source}）`).join('、')}；字段 6 须声明高风险并逐类列全，测试一+测试二+产品三回执`
    : '风险识别: 未命中高风险类别（正文关键词与变更路径下限均未命中）；仍以字段 6 声明与线上严格检查为准');

  if (task && /^[0-9a-f]{40}$/.test(ctx.headSha ?? '')) {
    lines.push('三份回执格式（由对应独立角色填真实结果后在草稿 PR 评论发表，作者/主控不得代签）：');
    for (const t of receiptTemplates({ task, headSha: ctx.headSha })) {
      lines.push(`--- ${t.role} ---`, t.text);
    }
  } else {
    lines.push('三份回执格式: 任务号或当前 HEAD 未就绪，先补字段 1 owner 行与字段 2 HEAD 后重跑预检打印');
  }

  const failures = [
    ...result.failures,
    ...(migration ? migration.failures.map((f) => ({ field: '迁移号', ...f })) : []),
  ];
  // 变更文件清单缺失/为空时风险识别无据：不按低风险放行（离线漏传
  // --changed-files 的 fail-open 形态），补齐真实变更路径后重跑。
  if (!Array.isArray(ctx.changedFiles) || ctx.changedFiles.length === 0) {
    failures.push({
      field: '预检参数',
      code: 'changed-files-missing',
      message: '变更文件清单未提供或为空（离线须 --changed-files <逗号分隔变更路径>）；无变更路径无法识别风险类别，不按低风险放行，补齐后重新预检',
    });
  }
  if (failures.length === 0) {
    lines.push('预检通过：与线上正式 harness 同一校验逻辑判定无失败项；转 ready 后线上仍严格复检，独立回执与 Codex 验收照常。');
  } else {
    lines.push(`预检失败 ${failures.length} 项，逐项修复后重跑（禁止作者替独立角色补签）：`);
    for (const f of failures) {
      lines.push(`- [责任人:${responsibleFor(f)}] ${f.field}: ${f.code} ${f.message}`);
    }
  }
  return { text: lines.join('\n'), ok: failures.length === 0, failures };
}

// --flag value 解析：值缺失或下一 token 是另一个 --flag 时记为 undefined，
// 使「漏传值」落入必填缺失判定，不把下一个 flag 名当值吞掉。
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--online' || argv[i] === '--templates-only') {
      args[argv[i].slice(2)] = true;
    } else if (argv[i].startsWith('--')) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        args[argv[i].slice(2)] = undefined;
      } else {
        args[argv[i].slice(2)] = next;
        i++;
      }
    }
  }
  return args;
}

function failUsage(lines) {
  console.log('harness-precheck 失败，停止交验，逐项修复后重新预检：');
  for (const line of lines) console.log(`- [责任人:主控] ${line}`);
  process.exit(2);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (Object.hasOwn(args, 'receipt-file')) {
    const allowed = ['receipt-file', 'role', 'task', 'head', 'risk-level', 'owner'];
    if (!args['receipt-file'] || Object.keys(args).some((k) => !allowed.includes(k))) {
      failUsage(['单条回执自检须指定 --receipt-file <文件>，仅接受 --role/--task/--head/--risk-level/--owner；不能混用在线或整份预检模式']);
    }
    let text;
    try {
      text = readFileSync(args['receipt-file'], 'utf8');
    } catch (error) {
      console.error('单条回执自检失败：无法读取回执文件（' + (error.code ?? '未知错误') + '）');
      process.exit(2);
    }
    const result = lintReceipt({
      text, role: args.role, task: args.task, headSha: args.head,
      riskLevel: args['risk-level'], implementer: args.owner,
    });
    if (!result.ok) {
      console.log('单条回执自检失败：以下问题由对应独立角色修正真实记录后再发表；不得代签或虚构证据：');
      for (const f of result.failures) console.log('- ' + f.code + ' ' + f.message);
      process.exit(1);
    }
    console.log('单条回执正文格式通过（不是验收结论、不是发布或合并授权）。角色本人发表回执后，主控须回读真实评论、任务/HEAD及变更路径，通过完整 --online 预检与线上严格门禁。');
    return;
  }

  if (args['templates-only']) {
    const task = Number(args.task);
    if (!task || !/^[0-9a-f]{40}$/.test(args.head ?? '')) {
      console.log('用法: --templates-only --task <任务号> --head <40位小写hex>');
      process.exit(2);
    }
    for (const t of receiptTemplates({ task, headSha: args.head })) {
      console.log(`--- ${t.role}（由${t.role}本人发表，作者不得代签）---\n${t.text}`);
    }
    console.log('填写说明：方法与结果同一行；每个未验证项目占独立一行（未验证:<项目>|理由:<理由>|影响:<影响>|补验:<补验>，各至少6有效字符），或仅填未验证:无；产品标准须至少6有效字符，证据须含真实路径/URL/命令词/数字。角色本人发表前用 --receipt-file 单条自检；主控转 ready 前仍用 --online 完整预检。');
    return;
  }

  let body;
  let ctx;
  if (args.online) {
    body = process.env.PR_BODY ?? '';
    ctx = await collectContext({ ...process.env, PR_DRAFT: 'false' });
    ctx.draft = false; // 预检恒按转 ready 后的正式严格口径判定
  } else {
    const changedFiles = args['changed-files']
      ? args['changed-files'].split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    if (!args.body || !args.head || changedFiles.length === 0) {
      const missing = [
        ...(!args.body ? ['缺少必填参数 --body <正文文件>'] : []),
        ...(!args.head ? ['缺少必填参数 --head <40位hex>'] : []),
        ...(changedFiles.length === 0
          ? ['缺少必填参数 --changed-files <逗号分隔变更路径>：无变更路径无法识别风险类别，不按低风险放行']
          : []),
      ];
      console.log('用法见文件头注释：离线须 --body <正文文件> --head <40位hex> --changed-files <变更路径>，或 --online 走 workflow 同 env');
      failUsage(missing);
    }
    body = readFileSync(args.body, 'utf8');
    const comments = args.comments ? JSON.parse(readFileSync(args.comments, 'utf8')) : {};
    const commentsById = {};
    for (const [id, entry] of Object.entries(comments)) {
      commentsById[id] = typeof entry === 'string'
        ? {
            id: Number(id),
            htmlUrl: `https://github.com/${args.repo}/pull/${args.pr}#issuecomment-${id}`,
            issueUrl: `https://api.github.com/repos/${args.repo}/issues/${args.pr}`,
            body: entry,
          }
        : entry;
    }
    ctx = {
      headSha: args.head,
      draft: false,
      repo: args.repo,
      prNumber: args.pr ? Number(args.pr) : undefined,
      task: args.task ? Number(args.task) : undefined,
      issue: args['issue-body']
        ? {
            number: Number(args.task),
            state: 'open',
            body: readFileSync(args['issue-body'], 'utf8'),
            isPullRequest: false,
          }
        : undefined,
      openPulls: args['open-pulls'] ? JSON.parse(readFileSync(args['open-pulls'], 'utf8')) : [],
      changedFiles,
      commentsById,
      apiFailures: [],
    };
  }

  let migration = null;
  if (args['migration-base'] || args['migration-head']) {
    const migrationMissing = [
      ...(!args['migration-base'] ? ['缺少必填参数 --migration-base <最新 main 迁移文件>（与 --migration-head 成对）'] : []),
      ...(!args['migration-head'] ? ['缺少必填参数 --migration-head <本分支迁移文件>（与 --migration-base 成对）'] : []),
      ...(!args.owner ? ['缺少必填参数 --owner <实现者>：迁移登记核对必填，不静默放行'] : []),
      ...(!args.task ? ['缺少必填参数 --task <任务号>：迁移登记核对必填，不静默放行'] : []),
      ...(!args['main-sha'] ? ['缺少必填参数 --main-sha <最新 main 40 位 SHA>：迁移登记基线核对必填，不静默放行'] : []),
    ];
    if (migrationMissing.length) failUsage(migrationMissing);
    migration = checkMigrations({
      baseText: readFileSync(args['migration-base'], 'utf8'),
      headText: readFileSync(args['migration-head'], 'utf8'),
      registry: JSON.parse(readFileSync(args.registry ?? 'docs/migration-reservations.json', 'utf8')),
      owner: args.owner,
      task: args.task ? Number(args.task) : undefined,
      mainSha: args['main-sha'],
    });
  }

  const result = check(body, ctx);
  const report = formatPrecheck({ body, ctx, result, migration });
  console.log(report.text);
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
