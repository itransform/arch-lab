// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync } from 'node:fs';
import { openDatabase } from '../db/database.js';
import { countUsers } from '../domain/users.js';
import { createApp } from './app.js';
import { assertCanStart, loadConfig } from './config.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
assertCanStart(config, countUsers(db));

const app = createApp({ db, config });

// 生产构建后由后端直接托管前端静态文件；开发时前端走 Vite。
if (existsSync('dist-web/index.html')) {
  app.use('/*', serveStatic({ root: './dist-web' }));
  app.get('*', serveStatic({ path: './dist-web/index.html' }));
}

serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
  console.log(
    `ArchLab 已启动：http://${config.host}:${info.port}（模式 ${config.mode}，数据库 ${config.dbPath}）`,
  );
});
