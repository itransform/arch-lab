// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/** 安卓端 API 客户端：服务器地址可配，令牌走 Authorization 头（不用 Cookie）。 */
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const ERROR_MESSAGES: Record<string, string> = {
  unauthorized: '登录已过期或设备已被吊销，请重新登录。',
  invalid_credentials: '用户名或密码不正确。',
  locked: '登录失败次数过多，已临时锁定，请 15 分钟后再试。',
  disabled: '该账号已被停用，请联系管理员。',
  invalid_input: '输入不完整或格式不正确。',
  not_found: '内容不存在或已被移除。',
  mobile_scope_forbidden: '该功能请在桌面端使用。',
};

export function normalizeServerUrl(raw: string): string {
  let url = raw.trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '');
}

export class MobileApi {
  constructor(
    public serverUrl: string,
    public token: string | null,
  ) {}

  async request<T>(path: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${this.serverUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
          ...(init.headers ?? {}),
        },
      });
    } catch {
      throw new ApiError(0, 'network', '连不上服务器，请检查网络与服务器地址后重试。');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      const code = body.error ?? `http_${res.status}`;
      throw new ApiError(
        res.status,
        code,
        body.message ?? ERROR_MESSAGES[code] ?? `服务器返回 ${res.status}，请稍后重试。`,
      );
    }
    return res.json() as Promise<T>;
  }

  /** 配图需带令牌拉取后转 blob URL（<img> 无法带 Authorization 头）。 */
  async diagramUrl(file: string): Promise<string> {
    const res = await fetch(`${this.serverUrl}/api/diagrams/${file}`, {
      headers: this.token ? { authorization: `Bearer ${this.token}` } : {},
    });
    if (!res.ok) throw new ApiError(res.status, 'diagram', '配图加载失败。');
    return URL.createObjectURL(await res.blob());
  }

  async health(): Promise<{ ok: boolean; app: string; version: string }> {
    return this.request('/api/health', {}, 8000);
  }
}

export const newClientId = () =>
  `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
