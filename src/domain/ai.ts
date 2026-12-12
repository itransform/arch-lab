// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import {
createCipheriv,
createDecipheriv,
createHash,
randomBytes,
} from 'node:crypto';
import type { Db} from '../db/database.js';
import { validateQuestion} from './bank.js';
import { ERROR_TAGS, essayWordCheck} from './exam.js';
import { dashboard, knowledgePoints} from './learning.js';

/**
* M5 AI 集成：多 provider（OpenAI 兼容）统一由 admin 配置，成员共用并受
* 每用户每日限额约束。安全原则：
* - API Key 以 AES-256-GCM 加密落库，接口只回脱敏展示，永不回明文；
* - baseURL 校验：默认只允许 https 公网地址，私网/本机/元数据地址拦截，
* 已知厂商域名在白名单内，自定义域名须管理员显式确认；
* - 更换 provider 域名必须重新填写 Key，防止已存 Key 被带往新地址；
* - 未配置模型时返回明确标注的演示（Mock）结果且不落库，真实调用失败
* 明确报错，绝不把演示数据冒充真实结果保存。
* 提示词全部为本项目自写。个人产物/用量全部按 user_id 隔离。
*/

export type FetchImpl = typeof fetch;

export interface AiOptions {
/** ARCHLAB_SECRET；未提供时自动生成并持久化到 system_settings。 */
secret?: string;
/** 允许 baseURL 指向本机/私网（本地模型服务），默认禁止。 */
allowLocal?: boolean;
fetchImpl?: FetchImpl;
timeoutMs?: number;
}

export interface AiError {
error: string;
message: string;
status: number;
}

const err = (error: string, message: string, status = 400): AiError => ({
error,
message,
status,
});

// ------------------------------------------------------------- Key 加密

function resolveSecret(db: Db, provided?: string): string {
if (provided && provided.length >= 8) return provided;
const row = db
.prepare("SELECT value_json FROM system_settings WHERE key = 'llm_key_secret'")
.get() as { value_json: string} | undefined;
if (row) return JSON.parse(row.value_json) as string;
const generated = randomBytes(32).toString('hex');
db.prepare(
"INSERT OR IGNORE INTO system_settings (key, value_json) VALUES ('llm_key_secret',?)",
).run(JSON.stringify(generated));
const stored = db
.prepare("SELECT value_json FROM system_settings WHERE key = 'llm_key_secret'")
.get() as { value_json: string};
return JSON.parse(stored.value_json) as string;
}

function keyMaterial(secret: string): Buffer {
return createHash('sha256').update(`archlab-llm-key:${secret}`).digest();
}

/** AES-256-GCM 加密，格式 v1.<iv>.<tag>.<cipher>（base64url）。 */
export function encryptApiKey(plain: string, secret: string): string {
const iv = randomBytes(12);
const cipher = createCipheriv('aes-256-gcm', keyMaterial(secret), iv);
const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
const tag = cipher.getAuthTag();
return ['v1', iv.toString('base64url'), tag.toString('base64url'), body.toString('base64url')].join('.');
}

export function decryptApiKey(cipherText: string, secret: string): string | null {
try {
const [version, iv, tag, body] = cipherText.split('.');
if (version!== 'v1' ||!iv ||!tag ||!body) return null;
const decipher = createDecipheriv(
'aes-256-gcm',
keyMaterial(secret),
Buffer.from(iv, 'base64url'),
);
decipher.setAuthTag(Buffer.from(tag, 'base64url'));
return Buffer.concat([
decipher.update(Buffer.from(body, 'base64url')),
decipher.final(),
]).toString('utf8');
} catch {
return null;
}
}

/** 脱敏展示：只保留末 4 位。 */
export function maskApiKey(plain: string | null): string | null {
if (!plain) return null;
return plain.length <= 4? '••••': `••••${plain.slice(-4)}`;
}

// ---------------------------------------------------------- baseURL 校验

/** 已知 OpenAI 兼容厂商域名白名单（精确主机名）。 */
export const KNOWN_LLM_HOSTS = new Set([
'api.openai.com',
'api.deepseek.com',
'dashscope.aliyuncs.com',
'open.bigmodel.cn',
'api.moonshot.cn',
'api.siliconflow.cn',
'ark.cn-beijing.volces.com',
'api.lingyiwanwu.com',
'api.minimax.chat',
'generativelanguage.googleapis.com',
'openrouter.ai',
'api.groq.com',
'api.together.xyz',
'api.mistral.ai',
'api.x.ai',
]);

function isPrivateHost(hostname: string): boolean {
const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
if (
host === 'localhost' ||
host.endsWith('.local') ||
host.endsWith('.internal') ||
host === '::1' ||
host === '0.0.0.0' ||
// fc/fd/fe80 是 IPv6 前缀,只对含冒号的 IPv6 字面量生效,
// 否则会误伤 fccloud.example.com 之类普通域名。
(host.includes(':') &&
(host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')))
) {
return true;
}
const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
if (v4) {
const [a, b] = [Number(v4[1]), Number(v4[2])];
if (a === 10 || a === 127 || a === 0) return true;
if (a === 172 && b >= 16 && b <= 31) return true;
if (a === 192 && b === 168) return true;
if (a === 169 && b === 254) return true; // 含云元数据 169.254.169.254
if (a === 100 && b >= 64 && b <= 127) return true;
}
return false;
}

export type BaseUrlResult =
| { ok: true; url: string; host: string; known: boolean}
| { ok: false; error: string; message: string};

/**
* 校验 LLM baseURL：防 Key 外带与 SSRF。
* - 必须 https（allowLocal 时本机 http 可放行）；
* - 禁止 URL 内嵌账号密码、禁止私网/本机/元数据地址；
* - 白名单外域名须管理员显式确认（confirmCustomHost）。
*/
export function validateBaseUrl(
raw: string,
opts: { allowLocal?: boolean; confirmCustomHost?: boolean} = {},
): BaseUrlResult {
let parsed: URL;
try {
parsed = new URL(raw.trim());
} catch {
return { ok: false, error: 'invalid_base_url', message: 'baseURL 不是合法 URL。'};
}
if (parsed.search || parsed.hash) {
return { ok: false, error: 'invalid_base_url', message: 'baseURL 不得包含查询参数或锚点。'};
}
if (parsed.username || parsed.password) {
return { ok: false, error: 'invalid_base_url', message: 'baseURL 不得内嵌账号密码。'};
}
const host = parsed.hostname.toLowerCase();
const priv = isPrivateHost(host);
if (priv &&!opts.allowLocal) {
return {
ok: false,
error: 'private_base_url',
message: 'baseURL 指向本机/私网地址，已拦截。如需本地模型服务，请设置 ARCHLAB_ALLOW_LOCAL_LLM=1。',
};
}
if (parsed.protocol!== 'https:' &&!(opts.allowLocal && priv && parsed.protocol === 'http:')) {
return { ok: false, error: 'insecure_base_url', message: 'baseURL 必须使用 https。'};
}
const known = KNOWN_LLM_HOSTS.has(host);
if (!known &&!priv &&!opts.confirmCustomHost) {
return {
ok: false,
error: 'custom_host_unconfirmed',
message: `域名 ${host} 不在已知厂商白名单内。确认这是可信的模型服务地址后再保存（Key 将发送到该域名）。`,
};
}
const url = parsed.toString().replace(/\/+$/, '');
return { ok: true, url, host, known};
}

// ------------------------------------------------------------- Provider

interface ProviderRow {
id: number;
owner_user_id: number | null;
name: string;
base_url: string;
model: string;
api_key_cipher: string | null;
is_active: number;
daily_quota: number | null;
last_test_at: string | null;
last_test_ok: number | null;
last_test_message: string;
created_at: string;
updated_at: string;
}

export interface ProviderInput {
name: string;
baseUrl: string;
model: string;
apiKey?: string;
dailyQuota?: number | null;
confirmCustomHost?: boolean;
}

function providerView(db: Db, row: ProviderRow, secret?: string) {
const plain = row.api_key_cipher
? decryptApiKey(row.api_key_cipher, resolveSecret(db, secret))
: null;
return {
id: row.id,
name: row.name,
baseUrl: row.base_url,
model: row.model,
hasKey: Boolean(row.api_key_cipher),
keyMasked: row.api_key_cipher
? (maskApiKey(plain)?? '已保存（无法解密，请重新填写）')
: null,
isActive: row.is_active === 1,
dailyQuota: row.daily_quota,
lastTestAt: row.last_test_at,
lastTestOk: row.last_test_ok === null? null: row.last_test_ok === 1,
lastTestMessage: row.last_test_message,
createdAt: row.created_at,
updatedAt: row.updated_at,
};
}

export function listProviders(db: Db, opts: AiOptions = {}) {
const rows = db
.prepare('SELECT * FROM llm_providers ORDER BY is_active DESC, id')
.all() as ProviderRow[];
return rows.map((r) => providerView(db, r, opts.secret));
}

function getProviderRow(db: Db, id: number): ProviderRow | undefined {
return db.prepare('SELECT * FROM llm_providers WHERE id =?').get(id) as
| ProviderRow
| undefined;
}

export function createProvider(
db: Db,
adminId: number,
input: ProviderInput,
opts: AiOptions = {},
): { ok: true; provider: ReturnType<typeof providerView>} | AiError {
const checked = validateBaseUrl(input.baseUrl, {
allowLocal: opts.allowLocal,
confirmCustomHost: input.confirmCustomHost,
});
if (!checked.ok) return err(checked.error, checked.message);
const secret = resolveSecret(db, opts.secret);
const info = db
.prepare(
`INSERT INTO llm_providers
(owner_user_id, name, base_url, model, api_key_cipher, daily_quota)
VALUES (?,?,?,?,?,?)`,
)
.run(
adminId,
input.name.trim().slice(0, 80),
checked.url,
input.model.trim().slice(0, 120),
input.apiKey?.trim()? encryptApiKey(input.apiKey.trim(), secret): null,
input.dailyQuota === undefined? 50: input.dailyQuota,
);
const row = getProviderRow(db, Number(info.lastInsertRowid))!;
return { ok: true, provider: providerView(db, row, opts.secret)};
}

export function updateProvider(
db: Db,
id: number,
input: ProviderInput,
opts: AiOptions = {},
): { ok: true; provider: ReturnType<typeof providerView>} | AiError {
const existing = getProviderRow(db, id);
if (!existing) return err('not_found', 'provider 不存在。', 404);
const oldHost = new URL(existing.base_url).hostname.toLowerCase();
const checked = validateBaseUrl(input.baseUrl, {
allowLocal: opts.allowLocal,
// 域名未变时不重复要求确认；新域名走完整校验。
confirmCustomHost: input.confirmCustomHost || undefined,
});
if (!checked.ok) {
// 域名未变且仅因白名单确认被拦时放行（保存时已确认过）。
let newHost = '';
try {
newHost = new URL(input.baseUrl.trim()).hostname.toLowerCase();
} catch { /* 交给上面的错误 */}
if (!(checked.error === 'custom_host_unconfirmed' && newHost === oldHost)) {
return err(checked.error, checked.message);
}
}
const finalUrl = checked.ok? checked.url: input.baseUrl.trim().replace(/\/+$/, '');
const finalHost = new URL(finalUrl).hostname.toLowerCase();
const newKey = input.apiKey?.trim();
if (finalHost!== oldHost && existing.api_key_cipher &&!newKey) {
return err(
'key_reentry_required',
'更换服务域名必须重新填写 API Key，防止已保存的 Key 被带往新地址。',
);
}
const secret = resolveSecret(db, opts.secret);
db.prepare(
`UPDATE llm_providers
SET name =?, base_url =?, model =?,
api_key_cipher = CASE WHEN? IS NOT NULL THEN? ELSE api_key_cipher END,
daily_quota =?, updated_at = datetime('now')
WHERE id =?`,
).run(
input.name.trim().slice(0, 80),
finalUrl,
input.model.trim().slice(0, 120),
newKey? 'set': null,
newKey? encryptApiKey(newKey, secret): null,
input.dailyQuota === undefined? existing.daily_quota: input.dailyQuota,
id,
);
return { ok: true, provider: providerView(db, getProviderRow(db, id)!, opts.secret)};
}

export function deleteProvider(db: Db, id: number): boolean {
return db.prepare('DELETE FROM llm_providers WHERE id =?').run(id).changes > 0;
}

export function activateProvider(db: Db, id: number): boolean {
if (!getProviderRow(db, id)) return false;
db.transaction(() => {
db.prepare('UPDATE llm_providers SET is_active = 0').run();
db.prepare("UPDATE llm_providers SET is_active = 1, updated_at = datetime('now') WHERE id =?").run(id);
})();
return true;
}

function activeProvider(db: Db): ProviderRow | undefined {
return db
.prepare('SELECT * FROM llm_providers WHERE is_active = 1 ORDER BY id LIMIT 1')
.get() as ProviderRow | undefined;
}

// --------------------------------------------------------------- 用量限额

export function usageToday(db: Db, userId: number, providerId?: number): number {
const row = providerId
? (db
.prepare(
`SELECT COUNT(*) AS n FROM ai_usage
WHERE user_id =? AND provider_id =? AND date(created_at) = date('now')`,
)
.get(userId, providerId) as { n: number})
: (db
.prepare(
`SELECT COUNT(*) AS n FROM ai_usage
WHERE user_id =? AND date(created_at) = date('now')`,
)
.get(userId) as { n: number});
return row.n;
}

export function aiStatus(db: Db, userId: number) {
const provider = activeProvider(db);
const configured = Boolean(provider && provider.api_key_cipher && provider.model);
const quota = provider?.daily_quota?? null;
const used = provider? usageToday(db, userId, provider.id): 0;
return {
configured,
mock:!configured,
providerName: provider?.name?? null,
model: provider?.model?? null,
dailyQuota: quota,
usedToday: used,
remainingToday: quota === null? null: Math.max(0, quota - used),
};
}

export function usageSummary(db: Db) {
const byUser = db
.prepare(
`SELECT u.username, COUNT(*) AS calls,
COALESCE(SUM(a.total_tokens), 0) AS tokens,
SUM(CASE WHEN a.success = 1 THEN 1 ELSE 0 END) AS ok_calls
FROM ai_usage a JOIN users u ON u.id = a.user_id
WHERE a.created_at >= datetime('now', '-30 days')
GROUP BY a.user_id ORDER BY calls DESC`,
)
.all();
const byFeature = db
.prepare(
`SELECT feature, COUNT(*) AS calls,
COALESCE(SUM(total_tokens), 0) AS tokens,
SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) AS ok_calls
FROM ai_usage WHERE created_at >= datetime('now', '-30 days')
GROUP BY feature ORDER BY calls DESC`,
)
.all();
const recent = db
.prepare(
`SELECT a.id, u.username, a.feature, a.model, a.total_tokens, a.success,
a.error, a.created_at
FROM ai_usage a JOIN users u ON u.id = a.user_id
ORDER BY a.id DESC LIMIT 50`,
)
.all();
return { byUser, byFeature, recent};
}

// ------------------------------------------------------------- 模型调用

export interface ChatMessage {
role: 'system' | 'user' | 'assistant';
content: string;
}

export type ChatResult =
| {
status: 'ok';
text: string;
providerId: number;
providerName: string;
model: string;
usage: { promptTokens: number; completionTokens: number; totalTokens: number};
}
| { status: 'mock'; reason: string}
| { status: 'error'; error: string; message: string; httpStatus: number};

async function fetchWithTimeout(
fetchImpl: FetchImpl,
url: string,
init: RequestInit,
timeoutMs: number,
): Promise<Response> {
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), timeoutMs);
try {
return await fetchImpl(url, {...init, signal: controller.signal});
} finally {
clearTimeout(timer);
}
}

function recordUsage(
db: Db,
input: {
userId: number;
providerId: number;
feature: string;
model: string;
promptTokens?: number;
completionTokens?: number;
totalTokens?: number;
success: boolean;
error?: string;
},
): void {
db.prepare(
`INSERT INTO ai_usage
(user_id, provider_id, feature, model, prompt_tokens, completion_tokens,
total_tokens, success, error)
VALUES (?,?,?,?,?,?,?,?,?)`,
).run(
input.userId,
input.providerId,
input.feature,
input.model,
input.promptTokens?? 0,
input.completionTokens?? 0,
input.totalTokens?? 0,
input.success? 1: 0,
(input.error?? '').slice(0, 500),
);
}

/**
* 统一聊天调用：无可用模型返回 mock 信号（由功能层生成演示结果且不落库）；
* 超限额/调用失败返回 error（明确报错，不降级冒充）。
*/
export async function chat(
db: Db,
userId: number,
feature: string,
messages: ChatMessage[],
opts: AiOptions & { temperature?: number; maxTokens?: number} = {},
): Promise<ChatResult> {
const provider = activeProvider(db);
if (!provider ||!provider.api_key_cipher ||!provider.model) {
return { status: 'mock', reason: '尚未配置可用的模型（管理员可在 AI 设置中添加并激活 provider）。'};
}
// 调用前再校验一次 baseURL，防止历史数据/手改库绕过保存校验。
const checked = validateBaseUrl(provider.base_url, {
allowLocal: opts.allowLocal,
confirmCustomHost: true,
});
if (!checked.ok) {
return { status: 'error', error: checked.error, message: checked.message, httpStatus: 500};
}
const quota = provider.daily_quota;
if (quota!== null && usageToday(db, userId, provider.id) >= quota) {
return {
status: 'error',
httpStatus: 429,
error: 'quota_exceeded',
message: `今日 AI 调用已达限额（${quota} 次/人/天），请明天再试或联系管理员调整。`,
};
}
const apiKey = decryptApiKey(provider.api_key_cipher, resolveSecret(db, opts.secret));
if (!apiKey) {
return {
status: 'error',
httpStatus: 500,
error: 'key_decrypt_failed',
message: 'API Key 无法解密（加密密钥可能已变更），请管理员重新填写 Key。',
};
}
const fetchImpl = opts.fetchImpl?? fetch;
try {
const res = await fetchWithTimeout(
fetchImpl,
`${checked.url}/chat/completions`,
{
method: 'POST',
headers: {
'content-type': 'application/json',
authorization: `Bearer ${apiKey}`,
},
body: JSON.stringify({
model: provider.model,
messages,
temperature: opts.temperature?? 0.4,
max_tokens: opts.maxTokens?? 2000,
}),
},
opts.timeoutMs?? 60000,
);
if (!res.ok) {
const detail = (await res.text().catch(() => '')).slice(0, 300);
recordUsage(db, {
userId, providerId: provider.id, feature, model: provider.model,
success: false, error: `HTTP ${res.status} ${detail}`,
});
return {
status: 'error',
httpStatus: 502,
error: 'provider_error',
message: `模型服务返回 HTTP ${res.status}，请检查模型名与 Key 是否有效。`,
};
}
const data = (await res.json()) as {
choices?: { message?: { content?: string}}[];
usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number};
};
const text = data.choices?.[0]?.message?.content?.trim()?? '';
const usage = {
promptTokens: data.usage?.prompt_tokens?? 0,
completionTokens: data.usage?.completion_tokens?? 0,
totalTokens: data.usage?.total_tokens?? 0,
};
recordUsage(db, {
userId, providerId: provider.id, feature, model: provider.model,
...usage, success: text.length > 0,
error: text? '': 'empty_response',
});
if (!text) {
return { status: 'error', error: 'empty_response', message: '模型返回了空内容，请重试。', httpStatus: 502};
}
return {
status: 'ok', text, providerId: provider.id,
providerName: provider.name, model: provider.model, usage,
};
} catch (e) {
const message = e instanceof Error? e.message: String(e);
recordUsage(db, {
userId, providerId: provider.id, feature, model: provider.model,
success: false, error: message,
});
return {
status: 'error',
httpStatus: 502,
error: 'provider_unreachable',
message: `无法连接模型服务（${message.slice(0, 120)}），请检查网络与 baseURL。`,
};
}
}

/** 拉取模型列表（GET /models），管理员配置时使用，不计用户限额。 */
export async function fetchModels(
db: Db,
providerId: number,
opts: AiOptions = {},
): Promise<{ ok: true; models: string[]} | AiError> {
const provider = getProviderRow(db, providerId);
if (!provider) return err('not_found', 'provider 不存在。', 404);
const checked = validateBaseUrl(provider.base_url, {
allowLocal: opts.allowLocal,
confirmCustomHost: true,
});
if (!checked.ok) return err(checked.error, checked.message);
const apiKey = provider.api_key_cipher
? decryptApiKey(provider.api_key_cipher, resolveSecret(db, opts.secret))
: null;
if (!apiKey) return err('no_key', '尚未填写 API Key（或 Key 无法解密）。');
try {
const res = await fetchWithTimeout(
opts.fetchImpl?? fetch,
`${checked.url}/models`,
{ headers: { authorization: `Bearer ${apiKey}`}},
opts.timeoutMs?? 30000,
);
if (!res.ok) return err('provider_error', `模型服务返回 HTTP ${res.status}。`, 502);
const data = (await res.json()) as { data?: { id?: string}[]};
const models = (data.data?? [])
.map((m) => m.id)
.filter((id): id is string => typeof id === 'string')
.sort();
return { ok: true, models};
} catch (e) {
return err('provider_unreachable', `无法连接模型服务：${e instanceof Error? e.message: e}`, 502);
}
}

/** 连通性测试：拉模型列表并确认配置模型可用（不在列表中也提示但不判死）。 */
export async function testProvider(
db: Db,
providerId: number,
opts: AiOptions = {},
): Promise<{ ok: boolean; message: string; models?: string[]}> {
const provider = getProviderRow(db, providerId);
if (!provider) return { ok: false, message: 'provider 不存在。'};
const result = await fetchModels(db, providerId, opts);
const ok = 'models' in result;
const message = ok
? result.models.includes(provider.model)
? `连接正常，模型 ${provider.model} 可用（共 ${result.models.length} 个模型）。`
: `连接正常，但模型列表中未找到 ${provider.model}（共 ${result.models.length} 个），请核对模型名。`
: result.message;
db.prepare(
`UPDATE llm_providers
SET last_test_at = datetime('now'), last_test_ok =?, last_test_message =?,
updated_at = datetime('now')
WHERE id =?`,
).run(ok? 1: 0, message.slice(0, 500), providerId);
return ok? { ok, message, models: result.models}: { ok, message};
}

// ------------------------------------------------------------ 提示词（自写）

const SYSTEM_TUTOR =
'你是软考高级系统架构设计师的备考辅导老师。讲解时先讲清原理与为什么，再指出考试中的易混点和判断抓手，最后给一个可迁移的记忆锚点。用简体中文，条理分明，不编造不存在的真题出处；不确定的地方明确说不确定。';

const MOCK_BANNER = '\u3010演示数据 · 未接入模型\u3011以下为占位示例，不会保存为真实结果。配置模型后将生成真实内容。\n\n';

function extractJson<T>(text: string): T | null {
const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
const candidate = fenced? fenced[1]: text;
const start = candidate.search(/[[{]/);
if (start < 0) return null;
const end = Math.max(candidate.lastIndexOf(']'), candidate.lastIndexOf('}'));
if (end <= start) return null;
try {
return JSON.parse(candidate.slice(start, end + 1)) as T;
} catch {
return null;
}
}

export interface AiFeatureResult {
mock: boolean;
text: string;
model?: string;
savedId?: number;
}

type FeatureOutcome = AiFeatureResult | AiError;
const isAiError = (r: FeatureOutcome): r is AiError => 'error' in r;
export { isAiError};

// ------------------------------------------------------------- AI 解析/辅导

export async function aiExplain(
db: Db,
userId: number,
questionId: number,
opts: AiOptions = {},
): Promise<FeatureOutcome> {
const q = db
.prepare(
`SELECT q.*, kp.name AS kp_name FROM questions q
LEFT JOIN knowledge_points kp ON kp.id = q.kp_id WHERE q.id =?`,
)
.get(questionId) as Record<string, unknown> | undefined;
if (!q) return err('not_found', '题目不存在。', 404);
const attempt = db
.prepare(
`SELECT selected_json, correct FROM attempts
WHERE user_id =? AND question_id =? ORDER BY id DESC LIMIT 1`,
)
.get(userId, questionId) as { selected_json: string; correct: number} | undefined;
if (!attempt) {
return err('not_attempted', '先作答这道题，再查看 AI 解析（避免提前泄露答案）。', 403);
}
const options = JSON.parse(q.options_json as string) as string[];
const answer = JSON.parse(q.answer_json as string) as string[];
const selected = JSON.parse(attempt.selected_json) as string[];
const result = await chat(db, userId, 'explain', [
{ role: 'system', content: SYSTEM_TUTOR},
{
role: 'user',
content:
`请解析这道题。\n考点：${q.kp_name?? '未标注'}\n题干：${q.stem}\n` +
options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n') +
`\n正确答案：${answer.join('、')}；我的选择：${selected.join('、')}（${attempt.correct? '答对': '答错'}）。\n` +
`已有解析：${q.explanation || '无'}\n` +
'请输出：1) 这题考的原理是什么；2) 为什么正确答案成立、其他选项错在哪；3) 换个问法时如何识别同类题；4) 一句记忆锚点。',
},
], opts);
if (result.status === 'error') return err(result.error, result.message, result.httpStatus);
if (result.status === 'mock') {
return {
mock: true,
text: MOCK_BANNER +
`本题考点：${q.kp_name?? '未标注'}。正确答案 ${answer.join('、')}。\n` +
`已有解析：${q.explanation || '暂无解析，建议先看对应精讲卡。'}\n` +
'接入模型后，这里会结合你的选择讲清原理、干扰项错因与变式识别方法。',
};
}
return { mock: false, text: result.text, model: result.model};
}

export async function aiTutor(
db: Db,
userId: number,
input: { message: string; kpSlug?: string},
opts: AiOptions = {},
): Promise<FeatureOutcome> {
let context = '';
if (input.kpSlug) {
const kp = db
.prepare(
`SELECT kp.name, kp.essence, l.definition, l.why_md, l.pitfalls_md
FROM knowledge_points kp LEFT JOIN lessons l ON l.kp_id = kp.id
WHERE kp.slug =?`,
)
.get(input.kpSlug) as Record<string, string> | undefined;
if (kp) {
context = `\n相关知识点：${kp.name}。${kp.essence?? ''}\n精讲要点：${kp.definition?? ''}\n原理：${kp.why_md?? ''}\n易混点：${kp.pitfalls_md?? ''}`;
}
}
const result = await chat(db, userId, 'tutor', [
{ role: 'system', content: SYSTEM_TUTOR},
{ role: 'user', content: `${input.message.slice(0, 4000)}${context}`},
], opts);
if (result.status === 'error') return err(result.error, result.message, result.httpStatus);
if (result.status === 'mock') {
return {
mock: true,
text: MOCK_BANNER + '接入模型后，这里会针对你的问题做原理讲解与易混点对比。当前可先查看知识精讲对应卡片。',
};
}
return { mock: false, text: result.text, model: result.model};
}

// --------------------------------------------------------------- 错因标签

export const CHOICE_ERROR_TAGS = [
'概念不清',
'审题偏差',
'记忆混淆',
'计算失误',
'选项干扰',
'原理未理解',
] as const;

export async function aiErrorTags(
db: Db,
userId: number,
questionId: number,
opts: AiOptions = {},
): Promise<{ mock: boolean; tags: string[]; text: string} | AiError> {
const attempt = db
.prepare(
`SELECT a.id, a.selected_json, a.correct, q.stem, q.options_json,
q.answer_json, q.explanation
FROM attempts a JOIN questions q ON q.id = a.question_id
WHERE a.user_id =? AND a.question_id =? ORDER BY a.id DESC LIMIT 1`,
)
.get(userId, questionId) as Record<string, unknown> | undefined;
if (!attempt) return err('not_attempted', '尚无这道题的作答记录。', 403);
if (attempt.correct === 1) return { mock: false, tags: [], text: '最近一次已答对，无需错因标签。'};
const options = JSON.parse(attempt.options_json as string) as string[];
const result = await chat(db, userId, 'error-tags', [
{ role: 'system', content: '你是备考错因分析助手，只输出 JSON，不输出其他文字。'},
{
role: 'user',
content:
`题目：${attempt.stem}\n` +
options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n') +
`\n正确答案：${JSON.parse(attempt.answer_json as string).join('、')}；考生选择：${JSON.parse(attempt.selected_json as string).join('、')}。解析：${attempt.explanation || '无'}\n` +
`从这些标签中选 1-2 个最贴合的错因：${CHOICE_ERROR_TAGS.join('、')}。` +
'输出 JSON：{"tags":["标签"],"reason":"一句话说明"}',
},
], opts);
if (result.status === 'error') return err(result.error, result.message, result.httpStatus);
if (result.status === 'mock') {
return { mock: true, tags: [], text: MOCK_BANNER + '接入模型后将自动分类错因并写入作答记录；演示模式不写入。'};
}
const parsed = extractJson<{ tags?: string[]; reason?: string}>(result.text);
const tags = [...new Set(parsed?.tags?? [])].filter((t) =>
(CHOICE_ERROR_TAGS as readonly string[]).includes(t),
).slice(0, 2);
if (tags.length === 0) {
return err('parse_failed', '模型返回的错因标签无法解析，请重试。', 502);
}
db.prepare('UPDATE attempts SET error_tags_json =? WHERE id =? AND user_id =?')
.run(JSON.stringify(tags), attempt.id, userId);
return { mock: false, tags, text: parsed?.reason?? ''};
}

// ------------------------------------------------------------- AI 生成题

export async function aiGenerateQuestions(
db: Db,
adminId: number,
input: { kpSlug: string; count?: number},
opts: AiOptions = {},
): Promise<
| { mock: boolean; inserted: number; rejected: number; questions: unknown[]; text: string}
| AiError
> {
const kp = db
.prepare(
`SELECT kp.id, kp.slug, kp.name, kp.essence, l.definition, l.pitfalls_md
FROM knowledge_points kp LEFT JOIN lessons l ON l.kp_id = kp.id
WHERE kp.slug =?`,
)
.get(input.kpSlug) as Record<string, unknown> | undefined;
if (!kp) return err('not_found', '知识点不存在。', 404);
const count = Math.max(1, Math.min(10, input.count?? 5));
const result = await chat(db, adminId, 'generate-questions', [
{
role: 'system',
content:
'你是软考系统架构设计师命题助手。只输出 JSON 数组，不输出其他文字。题目必须考查原理理解而非死记硬背，干扰项要 貌似合理且能用原理排除；解析要讲清为什么。',
},
{
role: 'user',
content:
`围绕知识点「${kp.name}」生成 ${count} 道单选题。\n要点：${kp.essence}\n定义：${kp.definition?? ''}\n易混点：${kp.pitfalls_md?? ''}\n` +
'每题格式：{"stem":"题干","options":["选项A","选项B","选项C","选项D"],"answer":"A","explanation":"解析：原理+干扰项错因"}。' +
'答案分布尽量均匀，不要全部选 A。',
},
], {...opts, temperature: 0.7, maxTokens: 4000});
if (result.status === 'error') return err(result.error, result.message, result.httpStatus);
if (result.status === 'mock') {
return {
mock: true,
inserted: 0,
rejected: 0,
questions: [],
text: MOCK_BANNER + `接入模型后将围绕「${kp.name}」生成变式题并进入待审核池；演示模式不生成、不落库。`,
};
}
const list = extractJson<Record<string, unknown>[]>(result.text);
if (!Array.isArray(list)) {
return err('parse_failed', '模型返回内容无法解析为题目数组，未写入任何题目。', 502);
}
let inserted = 0;
let rejected = 0;
const insertedQuestions: unknown[] = [];
const insert = db.prepare(
`INSERT INTO questions
(subject, qtype, stem, options_json, answer_json, explanation, kp_id,
provenance, review_status, source_note, created_by)
VALUES ('comprehensive', 'single',?,?,?,?,?, 'ai', 'pending',?,?)`,
);
db.transaction(() => {
for (const raw of list.slice(0, count)) {
const validated = validateQuestion({...raw, kpSlug: kp.slug as string});
if (!validated.ok) {
rejected += 1;
continue;
}
const q = validated.question;
const info = insert.run(
q.stem,
JSON.stringify(q.options),
JSON.stringify(q.answer),
q.explanation,
kp.id,
`AI 生成（${result.model}），待审核`,
adminId,
);
inserted += 1;
insertedQuestions.push({ id: Number(info.lastInsertRowid), stem: q.stem});
}
})();
return {
mock: false,
inserted,
rejected,
questions: insertedQuestions,
text: `已生成 ${inserted} 道题进入待审核池（校验拒绝 ${rejected} 道）。审核通过前不会进入组卷。`,
};
}

// ------------------------------------------------- 诊断 / 计划 / 讲义产物

function learnerContext(db: Db, userId: number): string {
const dash = dashboard(db, userId);
const points = knowledgePoints(db, userId);
const weak = points
.filter((p) => p.attempts > 0)
.sort((a, b) => (a.mastery?? 0) - (b.mastery?? 0))
.slice(0, 8)
.map((p) => `${p.name}（掌握度 ${Math.round((p.mastery?? 0) * 100)}%，已答 ${p.attempts}）`)
.join('；');
const unstudied = points.filter((p) =>!p.studied).slice(0, 10).map((p) => p.name).join('、');
const sims = db
.prepare(
`SELECT subject, score, max_score FROM simulations
WHERE user_id =? AND status = 'submitted' ORDER BY id DESC LIMIT 6`,
)
.all(userId) as { subject: string; score: number; max_score: number}[];
const tagRows = db
.prepare(
`SELECT error_tags_json FROM attempts
WHERE user_id =? AND correct = 0 AND error_tags_json!= '[]'
ORDER BY id DESC LIMIT 100`,
)
.all(userId) as { error_tags_json: string}[];
const tagCounts = new Map<string, number>();
for (const r of tagRows) {
for (const t of JSON.parse(r.error_tags_json) as string[]) {
tagCounts.set(t, (tagCounts.get(t)?? 0) + 1);
}
}
return [
`距考试：${dash.daysToExam === null? '未设置': `${dash.daysToExam} 天`}`,
`累计答题 ${dash.attemptsTotal}，正确率 ${dash.accuracy === null? '暂无': `${Math.round(dash.accuracy * 100)}%`}`,
`精讲覆盖 ${dash.lessonsStudied}/${dash.totalLessons}，平均掌握度 ${dash.averageMastery === null? '暂无': `${Math.round(dash.averageMastery * 100)}%`}`,
`薄弱知识点：${weak || '暂无足够数据'}`,
`未学知识点（部分）：${unstudied || '已全部学过'}`,
`近期模拟考：${sims.length? sims.map((s) => `${s.subject} ${s.score}/${s.max_score}`).join('；'): '暂无'}`,
`错因分布：${tagCounts.size? [...tagCounts.entries()].map(([t, n]) => `${t}×${n}`).join('、'): '暂无标注'}`,
].join('\n');
}

async function generateArtifact(
db: Db,
userId: number,
kind: 'diagnosis' | 'plan' | 'lecture',
title: string,
prompt: string,
mockText: string,
opts: AiOptions,
): Promise<FeatureOutcome> {
const result = await chat(db, userId, kind, [
{ role: 'system', content: SYSTEM_TUTOR},
{ role: 'user', content: prompt},
], {...opts, maxTokens: 4000});
if (result.status === 'error') return err(result.error, result.message, result.httpStatus);
if (result.status === 'mock') return { mock: true, text: MOCK_BANNER + mockText};
const info = db
.prepare(
`INSERT INTO ai_artifacts (user_id, kind, title, body_md, provider_id, model)
VALUES (?,?,?,?,?,?)`,
)
.run(userId, kind, title.slice(0, 200), result.text, result.providerId, result.model);
const savedId = Number(info.lastInsertRowid);
if (kind === 'plan') {
db.prepare('INSERT INTO plans (user_id, title, body_json) VALUES (?,?,?)')
.run(userId, title.slice(0, 200), JSON.stringify({ artifactId: savedId, bodyMd: result.text}));
}
return { mock: false, text: result.text, model: result.model, savedId};
}

export function aiDiagnosis(db: Db, userId: number, opts: AiOptions = {}) {
return generateArtifact(
db, userId, 'diagnosis', '学习诊断报告',
`根据以下学习数据写一份诊断报告：先总评当前水平与最大风险，再按优先级列短板及成因，最后给未来两周可执行的补强动作（每天可完成的那种）。数据不足时明确指出，不要编造。\n\n${learnerContext(db, userId)}`,
'接入模型后将基于你的答题、掌握度、模拟考与错因数据生成诊断报告并保存。',
opts,
);
}

export function aiPlan(
db: Db,
userId: number,
input: { days?: number; dailyMinutes?: number} = {},
opts: AiOptions = {},
) {
const days = Math.max(3, Math.min(90, input.days?? 14));
const minutes = Math.max(15, Math.min(480, input.dailyMinutes?? 60));
return generateArtifact(
db, userId, 'plan', `${days} 天学习计划`,
`为我制定 ${days} 天学习计划，每天约 ${minutes} 分钟。按五阶段路径（基础底座→架构核心→数据与分布式→工程实践→案例论文冲刺）安排，优先补薄弱点，穿插记忆卡复习与模拟考；每天写清学什么、刷什么、验收标准。用表格或分日清单。\n\n我的现状：\n${learnerContext(db, userId)}`,
`接入模型后将生成 ${days} 天分日计划并保存到「我的计划」。`,
opts,
);
}

export function aiLecture(
db: Db,
userId: number,
input: { kpSlug?: string; topic?: string},
opts: AiOptions = {},
) {
let title = input.topic?.trim() || '专题讲义';
let context = '';
if (input.kpSlug) {
const kp = db
.prepare(
`SELECT kp.name, kp.essence, l.definition, l.why_md, l.exam_focus_md, l.pitfalls_md
FROM knowledge_points kp LEFT JOIN lessons l ON l.kp_id = kp.id
WHERE kp.slug =?`,
)
.get(input.kpSlug) as Record<string, string> | undefined;
if (!kp) return Promise.resolve(err('not_found', '知识点不存在。', 404));
title = `${kp.name}讲义`;
context = `\n已有精讲要点：${kp.essence}\n定义：${kp.definition?? ''}\n原理：${kp.why_md?? ''}\n考点：${kp.exam_focus_md?? ''}\n易混点：${kp.pitfalls_md?? ''}`;
}
if (!input.kpSlug &&!input.topic?.trim()) {
return Promise.resolve(err('invalid_input', '请指定知识点或讲义主题。'));
}
return generateArtifact(
db, userId, 'lecture', title,
`写一份「${title}」讲义：结构为 核心概念→工作原理→典型场景与取舍→考试问法与易混对比→自测小题（附答案）。讲清为什么，不堆术语。${context}`,
`接入模型后将生成「${title}」并保存。`,
opts,
);
}

export function listArtifacts(db: Db, userId: number, kind?: string) {
const rows = kind
? (db
.prepare(
`SELECT id, kind, title, model, created_at FROM ai_artifacts
WHERE user_id =? AND kind =? ORDER BY id DESC LIMIT 50`,
)
.all(userId, kind) as Record<string, unknown>[])
: (db
.prepare(
`SELECT id, kind, title, model, created_at FROM ai_artifacts
WHERE user_id =? ORDER BY id DESC LIMIT 50`,
)
.all(userId) as Record<string, unknown>[]);
return rows.map((r) => ({
id: r.id, kind: r.kind, title: r.title, model: r.model, createdAt: r.created_at,
}));
}

export function getArtifact(db: Db, userId: number, id: number) {
const row = db
.prepare('SELECT * FROM ai_artifacts WHERE id =? AND user_id =?')
.get(id, userId) as Record<string, unknown> | undefined;
if (!row) return null;
return {
id: row.id, kind: row.kind, title: row.title, bodyMd: row.body_md,
model: row.model, createdAt: row.created_at,
};
}

// ------------------------------------------- 论文 AI 批改 / 案例要点对照

export async function aiEssayReview(
db: Db,
userId: number,
essayId: number,
opts: AiOptions = {},
): Promise<{ mock: boolean; score: number | null; text: string; model?: string} | AiError> {
const essay = db
.prepare('SELECT * FROM essays WHERE id =? AND user_id =?')
.get(essayId, userId) as Record<string, unknown> | undefined;
if (!essay) return err('not_found', '论文不存在。', 404);
const check = essayWordCheck(essay.abstract as string, essay.body as string);
const result = await chat(db, userId, 'essay-review', [
{
role: 'system',
content:
'你是软考系统架构设计师论文阅卷老师。按 75 分制评分：选题契合与摘要（15）、项目真实性与本人角色（15）、架构方案与理论结合（25）、实施与问题处理（10）、效果量化与总结（10）。只输出 JSON。',
},
{
role: 'user',
content:
`题目：${essay.topic || essay.title}\n摘要（${check.abstractCount} 字）：${essay.abstract}\n正文（${check.bodyCount} 字）：${(essay.body as string).slice(0, 12000)}\n` +
'输出 JSON：{"score":总分,"comment":"分项点评：每项得分理由、主要扣分点、改稿建议，300-600字"}',
},
], {...opts, maxTokens: 3000});
if (result.status === 'error') return err(result.error, result.message, result.httpStatus);
if (result.status === 'mock') {
return {
mock: true,
score: null,
text: MOCK_BANNER + '接入模型后将按 75 分制批改并保存批改记录；演示模式不打分、不落库。可先用自评与结构模板自查。',
};
}
const parsed = extractJson<{ score?: number; comment?: string}>(result.text);
const score = typeof parsed?.score === 'number'
? Math.max(0, Math.min(75, parsed.score))
: null;
const comment = parsed?.comment?.trim() || result.text;
db.prepare(
`INSERT INTO essay_reviews (essay_id, user_id, kind, score, comment)
VALUES (?,?, 'ai',?,?)`,
).run(essayId, userId, score, comment.slice(0, 8000));
return { mock: false, score, text: comment, model: result.model};
}

export async function aiCaseFeedback(
db: Db,
userId: number,
caseId: number,
input: { drillId?: number} = {},
opts: AiOptions = {},
): Promise<{ mock: boolean; score: number | null; text: string; model?: string} | AiError> {
const cs = db
.prepare("SELECT * FROM case_materials WHERE id =? AND review_status = 'approved'")
.get(caseId) as Record<string, unknown> | undefined;
if (!cs) return err('not_found', '案例不存在。', 404);
const drill = input.drillId
? (db
.prepare('SELECT * FROM case_drills WHERE id =? AND user_id =? AND case_id =?')
.get(input.drillId, userId, caseId) as Record<string, unknown> | undefined)
: (db
.prepare(
'SELECT * FROM case_drills WHERE user_id =? AND case_id =? ORDER BY id DESC LIMIT 1',
)
.get(userId, caseId) as Record<string, unknown> | undefined);
if (!drill) {
return err('not_attempted', '先完成一次案例演练并自评，再查看 AI 要点对照（避免提前泄露参考要点）。', 403);
}
const subQuestions = JSON.parse(cs.questions_json as string) as {
prompt: string; reference: string; points: number;
}[];
const answers = JSON.parse(drill.answers_json as string) as string[];
const maxScore = subQuestions.reduce((s, q) => s + q.points, 0);
const result = await chat(db, userId, 'case-feedback', [
{
role: 'system',
content:
'你是软考案例分析阅卷老师。逐子问题对照参考要点给分并指出遗漏与答偏之处，最后归纳错因。只输出 JSON。',
},
{
role: 'user',
content:
`案例：${cs.title}\n背景：${(cs.scenario_md as string).slice(0, 4000)}\n` +
subQuestions.map((q, i) =>
`子问题${i + 1}（${q.points}分）：${q.prompt}\n参考要点：${q.reference}\n考生作答：${(answers[i]?? '').slice(0, 3000) || '（未作答）'}`,
).join('\n\n') +
`\n错因标签只能从这些里选：${ERROR_TAGS.join('、')}。` +
`\n输出 JSON：{"score":总分(满分${maxScore}),"comment":"逐题点评与改进建议","errorTags":["标签"]}`,
},
], {...opts, maxTokens: 3000});
if (result.status === 'error') return err(result.error, result.message, result.httpStatus);
if (result.status === 'mock') {
return {
mock: true,
score: null,
text: MOCK_BANNER + '接入模型后将逐题对照参考要点评分并保存反馈；演示模式不打分、不落库。',
};
}
const parsed = extractJson<{ score?: number; comment?: string; errorTags?: string[]}>(result.text);
const score = typeof parsed?.score === 'number'
? Math.max(0, Math.min(maxScore, parsed.score))
: null;
const comment = parsed?.comment?.trim() || result.text;
const tags = [...new Set(parsed?.errorTags?? [])].filter((t) =>
(ERROR_TAGS as readonly string[]).includes(t),
);
const text = tags.length? `${comment}\n\n错因标签：${tags.join('、')}`: comment;
db.prepare(
`INSERT INTO case_ai_feedback (user_id, case_id, drill_id, score, feedback_md, model)
VALUES (?,?,?,?,?,?)`,
).run(userId, caseId, drill.id, score, text.slice(0, 8000), result.model);
return { mock: false, score, text, model: result.model};
}
