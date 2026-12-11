// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { homedir } from 'node:os';
import { join } from 'node:path';

export type RunMode = 'local' | 'public';

export interface AppConfig {
  mode: RunMode;
  host: string;
  port: number;
  dbPath: string;
  /** 公网模式下 cookie 是否带 Secure（HTTPS 反代后开启）。 */
  cookieSecure: boolean;
  /** 首次启动自动创建管理员（仅当 users 为空时生效）。 */
  bootstrapAdmin?: { username: string; password: string };
  /** LLM API Key 加密密钥（ARCHLAB_SECRET）；未设置时自动生成并存 system_settings。 */
  llmSecret?: string;
  /** 允许把 LLM baseURL 指向本机（本地模型如 Ollama）；默认禁止私网/本机防 SSRF 与 Key 外带。 */
  allowLocalLlm?: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const mode: RunMode = env.ARCHLAB_MODE === 'public' ? 'public' : 'local';
  const adminPassword = env.ARCHLAB_ADMIN_PASSWORD?.trim();
  return {
    mode,
    host: env.ARCHLAB_HOST ?? (mode === 'public' ? '0.0.0.0' : '127.0.0.1'),
    port: Number(env.ARCHLAB_PORT ?? 8080),
    dbPath: env.ARCHLAB_DB_PATH ?? join(homedir(), '.archlab', 'archlab.db'),
    cookieSecure: env.ARCHLAB_COOKIE_SECURE === '1',
    bootstrapAdmin: adminPassword
      ? { username: env.ARCHLAB_ADMIN_USERNAME?.trim() || 'admin', password: adminPassword }
      : undefined,
    llmSecret: env.ARCHLAB_SECRET?.trim() || undefined,
    allowLocalLlm: env.ARCHLAB_ALLOW_LOCAL_LLM === '1',
  };
}

/**
 * 启动前校验。公网模式下若系统尚无任何用户、又没有提供管理员初始化密码，
 * 拒绝启动——避免公网裸奔或被陌生人抢先初始化为管理员。
 */
export function assertCanStart(config: AppConfig, userCount: number): void {
  if (config.mode === 'public' && !config.llmSecret) {
    throw new Error(
      '公网模式拒绝启动：未设置 ARCHLAB_SECRET。' +
        '该密钥用于加密 LLM API Key，公网部署必须显式设置（随机长字符串，妥善保管，丢失后已存 Key 无法解密）。',
    );
  }
  if (config.mode === 'public' && userCount === 0 && !config.bootstrapAdmin) {
    throw new Error(
      '公网模式拒绝启动：尚无管理员账号，且未设置 ARCHLAB_ADMIN_PASSWORD。' +
        '请先在本地初始化管理员，或设置 ARCHLAB_ADMIN_USERNAME / ARCHLAB_ADMIN_PASSWORD 后再启动。',
    );
  }
  if (config.bootstrapAdmin && config.bootstrapAdmin.password.length < 8) {
    throw new Error('管理员初始化密码至少 8 位。');
  }
}
