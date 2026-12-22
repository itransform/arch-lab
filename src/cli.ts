#!/usr/bin/env node
// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { openDatabase, type Db } from './db/database.js';
import { seedContent } from './content/seed.js';
import {
  importQuestions,
  parseJsonQuestions,
  parsePdfQuestions,
  parseTextQuestions,
  type ImportChannel,
  type Provenance,
} from './domain/bank.js';
import { migrateLegacy } from './domain/legacy-migrate.js';
import {
  applyOfflineImport,
  parseOfflineSource,
  previewOfflineImport,
} from './domain/offline-source.js';
import { backupDatabase, restoreDatabase } from './domain/ops.js';
import { createApiToken, listApiTokens, revokeApiToken } from './domain/tokens.js';
import { createInvite, createUser, listUsers, type Role } from './domain/users.js';
import { loadConfig } from './server/config.js';

/**
 * ArchLab 命令行：启动服务、整库备份/恢复、用户与邀请管理、
 * 个人 API 令牌（MCP 鉴权）、题库文件导入、legacy 数据迁移。
 * 数据库路径与服务一致（ARCHLAB_DB_PATH，默认 ~/.archlab/archlab.db）。
 */

const HELP = `ArchLab CLI（作者 lutao，V1.0.0）

用法：archlab <命令> [选项]

  start                              启动 Web 服务（等同 pnpm start）
  backup [--out <路径>]              整库备份（默认 ./backups/archlab-<时间>.db）
  restore <备份文件>                 恢复整库（先停服；自动留存当前库副本）
  users list                         列出用户
  users create --username <名> --password <密码> [--role admin|member] [--display-name <名>]
  users invite [--role admin|member] 生成邀请码（7 天有效）
  token create --username <名> [--name <备注>]   生成个人 API 令牌（MCP 用，只显示一次）
  token list --username <名>         列出令牌（不含明文）
  token revoke --username <名> --id <令牌ID>
  import <文件> --username <管理员> [--provenance past_exam|import|ai|manual]
                                     导入题库（.json/.md/.txt/.pdf，进待审核区）
  offline-import <本地文件> --username <管理员> [--apply]
                                     题源离线适配：默认只预览（联网关），--apply 才显式导入待审区
  migrate-legacy <旧库路径> --username <名> [--dry-run]
                                     只读迁移 legacy 数据并输出对账报告
  help                               显示本帮助
`;

function parseArgs(argv: string[]): { positional: string[]; flags: Map<string, string> } {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) flags.set(arg.slice(2, eq), arg.slice(eq + 1));
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        flags.set(arg.slice(2), argv[i + 1]);
        i += 1;
      } else flags.set(arg.slice(2), '1');
    } else positional.push(arg);
  }
  return { positional, flags };
}

function requireFlag(flags: Map<string, string>, name: string): string {
  const value = flags.get(name);
  if (!value) throw new Error(`缺少必填选项 --${name}`);
  return value;
}

function userByUsername(db: Db, username: string) {
  const user = listUsers(db).find((u) => u.username === username);
  if (!user) throw new Error(`用户不存在：${username}`);
  return user;
}

export async function runCli(argv: string[]): Promise<number> {
  const [command, sub, ...rest] = argv;
  const config = loadConfig();
  try {
    if (!command || command === 'help' || command === '--help') {
      console.log(HELP);
      return 0;
    }
    if (command === 'start') {
      await import('./server/index.js');
      return 0;
    }
    if (command === 'backup') {
      const { flags } = parseArgs(argv.slice(1));
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const out = flags.get('out') ?? join('backups', `archlab-${stamp}.db`);
      const result = await backupDatabase(config.dbPath, out);
      console.log(`备份完成：${result.path}（${result.bytes} 字节）`);
      return 0;
    }
    if (command === 'restore') {
      if (!sub) throw new Error('用法：archlab restore <备份文件>（请先停服）');
      const result = restoreDatabase(sub, config.dbPath);
      console.log(`恢复完成：${result.dbPath}`);
      if (result.previousBackup) console.log(`恢复前的库已留存：${result.previousBackup}`);
      return 0;
    }

    const db = openDatabase(config.dbPath);
    try {
      seedContent(db);
      if (command === 'users') {
        const { flags } = parseArgs(rest);
        if (sub === 'list') {
          for (const u of listUsers(db)) {
            console.log(`#${u.id} ${u.username}（${u.role}，${u.status}）${u.displayName}`);
          }
          return 0;
        }
        if (sub === 'create') {
          const role = (flags.get('role') ?? 'member') as Role;
          if (role !== 'admin' && role !== 'member') throw new Error('--role 只能是 admin/member');
          const password = requireFlag(flags, 'password');
          if (password.length < 8) throw new Error('密码至少 8 位');
          const user = createUser(db, {
            username: requireFlag(flags, 'username'),
            password,
            displayName: flags.get('display-name'),
            role,
          });
          console.log(`用户已创建：#${user.id} ${user.username}（${user.role}）`);
          return 0;
        }
        if (sub === 'invite') {
          const admin = listUsers(db).find((u) => u.role === 'admin' && u.status === 'active');
          if (!admin) throw new Error('尚无管理员，请先创建管理员');
          const role = (flags.get('role') ?? 'member') as Role;
          const invite = createInvite(db, { createdBy: admin.id, role });
          console.log(`邀请码：${invite.code}（角色 ${role}，有效期至 ${invite.expiresAt}）`);
          return 0;
        }
        throw new Error('用法：archlab users list|create|invite');
      }
      if (command === 'token') {
        const { flags } = parseArgs(rest);
        const user = userByUsername(db, requireFlag(flags, 'username'));
        if (sub === 'create') {
          const { token, info } = createApiToken(db, user.id, flags.get('name') ?? 'cli');
          console.log(`令牌已创建（#${info.id}，${info.name}），只显示一次，请妥善保管：`);
          console.log(token);
          console.log('MCP 使用：ARCHLAB_MCP_TOKEN=<令牌> node dist/mcp/index.js');
          return 0;
        }
        if (sub === 'list') {
          for (const t of listApiTokens(db, user.id)) {
            console.log(
              `#${t.id} ${t.name} 创建 ${t.createdAt} 最近使用 ${t.lastUsedAt ?? '—'}${t.revokedAt ? ` 已吊销 ${t.revokedAt}` : ''}`,
            );
          }
          return 0;
        }
        if (sub === 'revoke') {
          const ok = revokeApiToken(db, user.id, Number(requireFlag(flags, 'id')));
          console.log(ok ? '令牌已吊销' : '令牌不存在或已吊销');
          return ok ? 0 : 1;
        }
        throw new Error('用法：archlab token create|list|revoke');
      }
      if (command === 'import') {
        const { positional, flags } = parseArgs(argv.slice(1));
        const file = positional[0];
        if (!file) throw new Error('用法：archlab import <文件> --username <管理员>');
        const admin = userByUsername(db, requireFlag(flags, 'username'));
        if (admin.role !== 'admin') throw new Error('题库导入仅管理员可执行');
        const provenance = (flags.get('provenance') ?? 'import') as Provenance;
        const lower = file.toLowerCase();
        let channel: ImportChannel;
        let rawList;
        if (lower.endsWith('.pdf')) {
          channel = 'pdf';
          rawList = await parsePdfQuestions(new Uint8Array(readFileSync(file)));
        } else if (lower.endsWith('.json')) {
          channel = 'json';
          rawList = parseJsonQuestions(readFileSync(file, 'utf8'));
        } else if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
          channel = 'markdown';
          rawList = parseTextQuestions(readFileSync(file, 'utf8'));
        } else {
          channel = 'batch';
          rawList = parseTextQuestions(readFileSync(file, 'utf8'));
        }
        const report = importQuestions(db, admin.id, {
          channel,
          filename: basename(file),
          provenance,
          rawList,
        });
        console.log(
          `导入完成：共 ${report.total} 题，接受 ${report.accepted}（待审核），拒绝 ${report.rejected.length}`,
        );
        for (const r of report.rejected) {
          console.log(`  拒绝 #${r.index + 1}：${r.reason}（${r.stemPreview}…）`);
        }
        return 0;
      }
      if (command === 'offline-import') {
        const { positional, flags } = parseArgs(argv.slice(1));
        const file = positional[0];
        if (!file) throw new Error('用法：archlab offline-import <本地文件> --username <管理员> [--apply]');
        if (flags.has('network')) {
          throw new Error('联网默认关闭：未确认授权不得发请求；本命令只处理本地文件');
        }
        const admin = userByUsername(db, requireFlag(flags, 'username'));
        if (admin.role !== 'admin') throw new Error('题源离线导入仅管理员可执行');
        const parsed = parseOfflineSource(readFileSync(file, 'utf8'));
        const report = flags.has('apply')
          ? applyOfflineImport(db, admin.id, parsed)
          : { ...previewOfflineImport(db, parsed), applied: false, insertedQuestions: 0, insertedCases: 0 };
        const c = report.counts;
        console.log(
          `离线${report.applied ? '导入' : '预览'}：来源链接 ${c.sourceLinks}，解析材料 ${c.parsedMaterials}，` +
            `子问 ${c.subQuestions}，待审新增 ${c.pendingNew}，可练新增 ${c.playableNew}，` +
            `重复 ${c.duplicates}，冲突 ${c.conflicts}，残缺 ${c.incomplete}，` +
            `跳过资格 ${c.skippedQualification}，待确认 ${c.needsConfirmation}，` +
            `只预览 ${c.previewOnly}，解析失败 ${c.parseFailures}`,
        );
        if (report.applied) {
          console.log(`已写入待审：综合题 ${report.insertedQuestions}，案例材料 ${report.insertedCases}`);
        }
        return 0;
      }
      if (command === 'migrate-legacy') {
        const { positional, flags } = parseArgs(argv.slice(1));
        const legacyPath = positional[0];
        if (!legacyPath) {
          throw new Error('用法：archlab migrate-legacy <旧库路径> --username <名> [--dry-run]');
        }
        const user = userByUsername(db, requireFlag(flags, 'username'));
        const report = migrateLegacy(db, legacyPath, user.id, {
          dryRun: flags.has('dry-run'),
        });
        console.log(report.dryRun ? '演练对账报告（未写入）：' : '迁移对账报告：');
        for (const [name, c] of Object.entries(report.categories)) {
          console.log(
            `  ${name}：迁移 ${c.migrated}，已存在 ${c.already}，跳过 ${c.skipped}`,
          );
        }
        console.log(
          `  聚合快照（种子/变式题不迁明细）：${report.snapshot.questions} 题，` +
            `答题 ${report.snapshot.attempts}，答对 ${report.snapshot.correct}`,
        );
        for (const warning of report.warnings) console.log(`  提醒：${warning}`);
        return 0;
      }
      console.error(`未知命令：${command}\n\n${HELP}`);
      return 1;
    } finally {
      db.close();
    }
  } catch (err) {
    console.error(`错误：${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

const invokedDirectly = process.argv[1]?.endsWith('cli.js') || process.argv[1]?.endsWith('cli.ts');
if (invokedDirectly) {
  runCli(process.argv.slice(2)).then((code) => {
    if (code !== 0) process.exit(code);
  });
}
