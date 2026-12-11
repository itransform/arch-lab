// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { openDatabase } from '../db/database.js';
import { seedContent } from '../content/seed.js';
import { userForApiToken } from '../domain/tokens.js';
import { loadConfig } from '../server/config.js';
import { createMcpServer } from './server.js';

/**
 * MCP stdio 入口。鉴权：环境变量 ARCHLAB_MCP_TOKEN（个人 API 令牌，
 * 用 CLI `archlab token create` 生成），数据只属于令牌所属用户。
 * 注意 stdout 是 MCP 协议通道，日志一律走 stderr。
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(config.dbPath);
  seedContent(db);
  const user = userForApiToken(db, process.env.ARCHLAB_MCP_TOKEN);
  if (!user) {
    console.error(
      'ArchLab MCP 启动失败：ARCHLAB_MCP_TOKEN 缺失、无效或已被吊销。' +
        '请先用 CLI 生成令牌：archlab token create --username <用户名> --name mcp',
    );
    process.exit(1);
  }
  const server = createMcpServer(db, user);
  await server.connect(new StdioServerTransport());
  console.error(`ArchLab MCP 已启动（用户 ${user.username}，数据库 ${config.dbPath}）`);
}

main().catch((err) => {
  console.error('ArchLab MCP 启动失败：', err);
  process.exit(1);
});
