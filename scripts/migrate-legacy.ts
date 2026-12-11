// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
/**
 * legacy 数据迁移脚本入口（等同 CLI `archlab migrate-legacy`）。
 * 用法：pnpm tsx scripts/migrate-legacy.ts <旧库路径> --username <名> [--dry-run]
 * 只读打开旧库；先 --dry-run 看对账报告，确认后再正式迁移（可重复运行，幂等）。
 */
import { runCli } from '../src/cli.js';

runCli(['migrate-legacy', ...process.argv.slice(2)]).then((code) => process.exit(code));
