// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useCallback, useEffect, useState } from 'react';
import { api, pct } from './api.js';
import { useConfirm } from './ConfirmDialog.js';
import { Select } from './Select.js';

/**
 * M5 前端：AI 设置（admin）、诊断/计划/讲义、成就版图与五维画像、
 * 仪表盘三科预测卡。Mock 结果明确标注演示数据；专注模式隐藏激励视图。
 */

interface AiResult {
  mock: boolean;
  text: string;
  model?: string;
  savedId?: number;
}

function AiText({ result }: { result: AiResult }) {
  return (
    <div className={result.mock ? 'panel ai-mock' : 'panel'}>
      {result.mock && <span className="badge warn">演示数据 · 未接入模型</span>}
      {!result.mock && result.model && <span className="badge">模型 {result.model}</span>}
      <pre className="ai-text">{result.text}</pre>
    </div>
  );
}

// ---------------------------------------------------------- 三科预测卡

export interface Prediction {
  passScore: number;
  subjects: {
    subject: string;
    label: string;
    score: number | null;
    low: number;
    high: number;
    confidenceLabel: string;
    passOutlook: string;
    suggestions: string[];
  }[];
  weakestSubject: string | null;
  basis?: { updatedAt: string; distinctAnswered: number; domainsCovered: number; recentAccuracy: number | null; latestSimScore: number | null };
  note: string;
}

export function PredictionCard({ prediction }: { prediction: Prediction }) {
  return (
    <div className="panel">
      <h3>三科分数预测（满分 75，及格 {prediction.passScore}）</h3>
      {prediction.subjects.every((s) => s.score === null) && (
        <p className="muted">样本不足，暂不预测。达到各科门槛后显示区间，下方为各科差额。</p>
      )}
      <div className="prediction-grid">
        {prediction.subjects.map((s) => (
          <article key={s.subject} className="prediction-item">
            <h4>
              {s.label}
              {prediction.weakestSubject === s.subject && (
                <span className="badge warn">当前短板</span>
              )}
            </h4>
            {s.score === null ? (
              <p className="muted">未达门槛</p>
            ) : (
              <>
                <strong>{s.low} – {s.high} 分</strong>
                <p className="muted">
                  点估计 {s.score} · {s.confidenceLabel}
                </p>
                <div className="prediction-bar">
                  <span
                    style={{
                      left: `${(s.low / 75) * 100}%`,
                      width: `${Math.max(2, ((s.high - s.low) / 75) * 100)}%`,
                    }}
                  />
                  <i style={{ left: `${(prediction.passScore / 75) * 100}%` }} />
                </div>
              </>
            )}
            <p>{s.passOutlook}</p>
            {s.suggestions.filter((tip) => tip !== s.passOutlook).map((tip) => (
              <p key={tip} className="muted">{tip}</p>
            ))}
          </article>
        ))}
      </div>
      {prediction.basis && (
        <p className="muted">依据：更新 {prediction.basis.updatedAt} · 已答 {prediction.basis.distinctAnswered} 题 · 覆盖 {prediction.basis.domainsCovered} 域
          {prediction.basis.recentAccuracy !== null ? ` · 近期准确率 ${prediction.basis.recentAccuracy}%` : ''}
          {prediction.basis.latestSimScore !== null ? ` · 最近模拟 ${prediction.basis.latestSimScore} 分` : ''}</p>
      )}
      <p className="muted">{prediction.note}</p>
    </div>
  );
}

// ------------------------------------------------------ 诊断/计划/讲义

interface ArtifactSummary {
  id: number;
  kind: string;
  title: string;
  model: string;
  createdAt: string;
}

const KIND_LABELS: Record<string, string> = {
  diagnosis: '诊断报告',
  plan: '学习计划',
  lecture: '讲义',
};

export function InsightView() {
  const [status, setStatus] = useState<{ mock: boolean; model: string | null; remainingToday: number | null } | null>(null);
  const [result, setResult] = useState<AiResult | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [days, setDays] = useState(14);
  const [dailyMinutes, setDailyMinutes] = useState(60);
  const [topic, setTopic] = useState('');
  const [question, setQuestion] = useState('');

  const refresh = useCallback(async () => {
    const [s, a] = await Promise.all([
      api<typeof status>('/api/ai/status'),
      api<{ artifacts: ArtifactSummary[] }>('/api/ai/artifacts'),
    ]);
    setStatus(s);
    setArtifacts(a.artifacts);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (key: string, path: string, body?: unknown) => {
    setBusy(key);
    setError('');
    try {
      const res = await api<AiResult>(path, {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      });
      setResult(res);
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '调用失败');
    } finally {
      setBusy('');
    }
  };

  const openArtifact = async (id: number) => {
    const { artifact } = await api<{
      artifact: { title: string; bodyMd: string; model: string };
    }>(`/api/ai/artifacts/${id}`);
    setResult({ mock: false, text: artifact.bodyMd, model: artifact.model });
  };

  return (
    <section>
      <h2>AI 辅导与诊断</h2>
      {status?.mock && (
        <p className="hint">
          当前未配置模型，以下功能返回演示数据且不会保存。管理员可在 <a href="#/settings/ai">AI 设置</a> 中添加 provider 并激活。
        </p>
      )}
      {status && !status.mock && (
        <p className="muted">
          当前模型 {status.model}
          {status.remainingToday !== null && ` · 今日剩余调用 ${status.remainingToday} 次`}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <div className="panel">
        <h3>问辅导老师</h3>
        <textarea
          className="exam-text" rows={3} value={question}
          placeholder="输入你的问题…"
          onChange={(e) => setQuestion(e.target.value)}
        />
        <div className="toolbar">
          {['管道-过滤器和事件驱动有什么区别？', 'ATAM 和 CBAM 有什么区别？', '如何估算系统可用性？'].map((q) => (
            <button key={q} type="button" className="ghost" onClick={() => setQuestion(q)}>{q}</button>
          ))}
        </div>
        <button
          disabled={!question.trim() || busy !== ''}
          onClick={() => void run('tutor', '/api/ai/tutor', { message: question })}
        >
          {busy === 'tutor' ? '思考中…' : '提问'}
        </button>
      </div>
      <div className="panel">
        <h3>诊断与计划</h3>
        <div className="toolbar">
          <button disabled={busy !== ''} onClick={() => void run('diagnosis', '/api/ai/diagnosis')}>
            {busy === 'diagnosis' ? '生成中…' : '生成诊断报告'}
          </button>
          <label className="self-score">
            天数
            <input type="number" min={3} max={90} value={days}
              onChange={(e) => setDays(Number(e.target.value))} />
          </label>
          <label className="self-score">
            每天分钟
            <input type="number" min={15} max={480} value={dailyMinutes}
              onChange={(e) => setDailyMinutes(Number(e.target.value))} />
          </label>
          <button
            disabled={busy !== ''}
            onClick={() => void run('plan', '/api/ai/plan', { days, dailyMinutes })}
          >
            {busy === 'plan' ? '生成中…' : '生成学习计划'}
          </button>
        </div>
        <div className="toolbar">
          <input
            placeholder="讲义主题，如：分布式一致性" value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
          <button
            disabled={!topic.trim() || busy !== ''}
            onClick={() => void run('lecture', '/api/ai/lecture', { topic })}
          >
            {busy === 'lecture' ? '生成中…' : '生成讲义'}
          </button>
        </div>
      </div>
      {result && <AiText result={result} />}
      {artifacts.length > 0 && (
        <div className="panel">
          <h3>已保存的诊断 / 计划 / 讲义</h3>
          <ul className="tasks">
            {artifacts.map((a) => (
              <li key={a.id}>
                <span>
                  <span className="badge">{KIND_LABELS[a.kind] ?? a.kind}</span>{' '}
                  {a.title} · {a.createdAt}
                </span>
                <button className="ghost small" onClick={() => void openArtifact(a.id)}>
                  查看
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------ 成就 / 版图 / 画像

interface Gamification {
  xp: number;
  level: { level: number; title: string; progress: number; currentLevelXp: number; nextLevelXp: number };
  streakDays: number;
  achievements: {
    key: string; name: string; description: string;
    target: number; progress: number; unlocked: boolean;
  }[];
  challenges: {
    key: string; kind: string; name: string; description: string;
    target: number; progress: number; done: boolean; claimed: boolean; rewardXp: number;
  }[];
  territory: {
    domainSlug: string; domainName: string; totalPoints: number;
    studiedPoints: number; coverage: number; averageMastery: number | null; status: string;
  }[];
  profile: { key: string; name: string; score: number; sampleSize: number }[];
}

export function GrowthView() {
  const [data, setData] = useState<Gamification | null>(null);
  const [msg, setMsg] = useState('');
  const refresh = useCallback(async () => {
    setData(await api<Gamification>('/api/gamification'));
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const claim = async (key: string) => {
    try {
      const res = await api<{ rewardXp: number }>(`/api/challenges/${key}/claim`, {
        method: 'POST',
      });
      setMsg(`奖励已领取：+${res.rewardXp} 经验`);
      void refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '领取失败');
    }
  };

  if (!data) return <p className="muted">加载中…</p>;
  return (
    <section>
      <h2>成长与成就</h2><p className="muted">样本量：经验 {data.xp} · 连续 {data.streakDays} 天 · 成就 {data.achievements.length} 项（小样本时仅供参考）</p>
      {msg && <p className="hint">{msg}</p>}
      <div className="cards">
        <article>
          <h2>等级</h2>
          <strong>Lv.{data.level.level}</strong>
          <p className="muted">{data.level.title}</p>
          <span className="mastery-bar"><span style={{ width: `${data.level.progress * 100}%` }} /></span>
          <p className="muted">{data.level.currentLevelXp}/{data.level.nextLevelXp} 经验</p>
        </article>
        <article><h2>总经验</h2><strong>{data.xp}</strong></article>
        <article><h2>连续学习</h2><strong>{data.streakDays} 天</strong></article>
        <article>
          <h2>成就解锁</h2>
          <strong>
            {data.achievements.filter((a) => a.unlocked).length}/{data.achievements.length}
          </strong>
        </article>
      </div>

      <div className="panel">
        <h3>五维能力画像</h3>
        {data.profile.map((d) => (
          <div key={d.key} className="profile-row">
            <span>{d.name}</span>
            <span className="mastery-bar profile-bar">
              <span style={{ width: `${d.score}%` }} />
            </span>
            <strong>{d.score}</strong>
            <span className="muted">样本 {d.sampleSize}</span>
          </div>
        ))}
      </div>

      <div className="panel">
        <h3>挑战</h3>
        <ul className="tasks">
          {data.challenges.map((c) => (
            <li key={c.key}>
              <span>
                <span className="badge">{c.kind === 'daily' ? '每日' : '阶段'}</span>{' '}
                {c.name} · {c.progress}/{c.target} · 奖励 {c.rewardXp} 经验
              </span>
              {c.claimed ? (
                <span className="muted">已领取</span>
              ) : (
                <button
                  className="ghost small" disabled={!c.done}
                  onClick={() => void claim(c.key)}
                >
                  {c.done ? '领取奖励' : '未完成'}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="panel">
        <h3>知识版图</h3>
        <div className="kp-grid">
          {data.territory.map((t) => (
            <article key={t.domainSlug} className="territory-card">
              <strong>{t.domainName}</strong>
              <span className={t.status === '未探索' ? 'badge warn' : 'badge'}>{t.status}</span>
              <span className="muted">
                精讲 {t.studiedPoints}/{t.totalPoints} · 覆盖 {pct(t.coverage)}
              </span>
              <span className="mastery-bar">
                <span style={{ width: `${(t.averageMastery ?? 0) * 100}%` }} />
              </span>
              <span className="muted">平均掌握度 {pct(t.averageMastery)}</span>
            </article>
          ))}
        </div>
      </div>

      <div className="panel">
        <h3>成就</h3>
        <div className="kp-grid">
          {data.achievements.map((a) => (
            <article key={a.key} className={a.unlocked ? 'territory-card unlocked' : 'territory-card'}>
              <strong>{a.unlocked ? '★ ' : '☆ '}{a.name}</strong>
              <span className="muted">{a.description}</span>
              <span className="mastery-bar">
                <span style={{ width: `${(a.progress / a.target) * 100}%` }} />
              </span>
              <span className="muted">{a.progress}/{a.target}</span>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------- AI 设置（admin）

interface Provider {
  id: number;
  name: string;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyMasked: string | null;
  isActive: boolean;
  dailyQuota: number | null;
  lastTestOk: boolean | null;
  lastTestMessage: string;
}

const PRESETS = [
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
  { name: 'Moonshot', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
];

export function AiSettingsView() {
  const { confirm, dialog } = useConfirm();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [usage, setUsage] = useState<{
    byUser: { username: string; calls: number; tokens: number }[];
    byFeature: { feature: string; calls: number; tokens: number }[];
  } | null>(null);
  const [form, setForm] = useState({
    id: null as number | null,
    name: '', baseUrl: '', model: '', apiKey: '',
    dailyQuota: '50', confirmCustomHost: false,
  });
  const [models, setModels] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [kpSlug, setKpSlug] = useState('');
  const [kpOptions, setKpOptions] = useState<{ slug: string; name: string }[]>([]);
  const [genCount, setGenCount] = useState(5);
  const [genResult, setGenResult] = useState('');

  const refresh = useCallback(async () => {
    const [p, u, k] = await Promise.all([
      api<{ providers: Provider[] }>('/api/admin/llm-providers'),
      api<typeof usage>('/api/admin/llm-usage'),
      api<{ points: { slug: string; name: string }[] }>('/api/knowledge/map'),
    ]);
    setProviders(p.providers);
    setUsage(u);
    setKpOptions(k.points);
    if (!kpSlug && k.points.length) setKpSlug(k.points[0].slug);
  }, [kpSlug]);
  useEffect(() => { void refresh(); }, [refresh]);

  const save = async () => {
    setError('');
    const payload = {
      name: form.name,
      baseUrl: form.baseUrl,
      model: form.model,
      ...(form.apiKey ? { apiKey: form.apiKey } : {}),
      dailyQuota: form.dailyQuota === '' ? null : Number(form.dailyQuota),
      confirmCustomHost: form.confirmCustomHost,
    };
    try {
      if (form.id) {
        await api(`/api/admin/llm-providers/${form.id}`, {
          method: 'PUT', body: JSON.stringify(payload),
        });
      } else {
        await api('/api/admin/llm-providers', {
          method: 'POST', body: JSON.stringify(payload),
        });
      }
      setMsg('已保存。Key 加密存储，页面只显示脱敏尾号。');
      setForm({ ...form, id: null, apiKey: '' });
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    }
  };

  const act = async (path: string, method = 'POST') => {
    setError('');
    try {
      const res = await api<{ message?: string; models?: string[] }>(path, { method });
      if (res.message) setMsg(res.message);
      if (res.models) setModels(res.models);
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    }
  };

  const generate = async () => {
    setError('');
    try {
      const res = await api<{ mock: boolean; text: string }>(
        '/api/admin/ai/generate-questions',
        { method: 'POST', body: JSON.stringify({ kpSlug, count: genCount }) },
      );
      setGenResult(res.text);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成失败');
    }
  };

  return (
    <section>
      {dialog}
      <h2>AI 设置（管理员）</h2>
      <p className="muted">配置后到 <a href="#/today">今日学习</a> 的 AI 辅导与诊断入口使用；答题页解析区也可调用 AI 解析。</p>
      <p className="muted">
        统一配置模型供全体成员使用，每人每日限额防滥用。Key 以 AES-256-GCM 加密存储；
        更换域名必须重新填 Key；自定义域名需勾选确认。
      </p>
      {msg && <p className="hint">{msg}</p>}
      {error && <p className="error">{error}</p>}

      <div className="panel">
        <h3>{form.id ? '编辑 provider' : '新增 provider'}</h3>
        <div className="toolbar">
          <label>服务商
            <Select value={PRESETS.some((p) => p.name === form.name) ? form.name : '自定义'} ariaLabel="AI 服务商"
              onChange={(v) => {
                const preset = PRESETS.find((p) => p.name === v);
                if (preset) setForm({ ...form, name: preset.name, baseUrl: preset.baseUrl, model: preset.model });
                else setForm({ ...form, name: '自定义' });
              }}
              options={[...PRESETS.map((p) => ({ value: p.name, label: p.name })),
                { value: '自定义', label: '自定义' }]} />
          </label>
          <span className="muted">选通义千问自动填 DashScope 兼容地址与 qwen-plus，Key 请自填。</span>
        </div>
        <div className="form-grid">
          <label>名称
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>baseURL（OpenAI 兼容，https）
            <input value={form.baseUrl} placeholder="https://api.deepseek.com/v1"
              onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} />
          </label>
          <label>模型（可下拉点选，也可手输）
            <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
            {models.length > 0 && (
              <Select value={models.includes(form.model) ? form.model : ''} ariaLabel="模型下拉点选"
                placeholder="下拉点选已拉取模型"
                onChange={(v) => setForm({ ...form, model: v })}
                options={[{ value: '', label: '下拉点选已拉取模型' },
                  ...models.map((m) => ({ value: m, label: m }))]} />
            )}
          </label>
          <label>API Key{form.id ? '（留空表示不修改）' : ''}
            <input type="password" value={form.apiKey} autoComplete="off"
              onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
          </label>
          <label>每人每日调用限额（留空不限）
            <input type="number" min={0} value={form.dailyQuota}
              onChange={(e) => setForm({ ...form, dailyQuota: e.target.value })} />
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={form.confirmCustomHost}
              onChange={(e) => setForm({ ...form, confirmCustomHost: e.target.checked })} />
            我确认自定义域名可信（Key 将发送到该域名）
          </label>
        </div>
        <div className="toolbar">
          <button onClick={() => void save()} disabled={!form.name || !form.baseUrl || !form.model}>
            保存
          </button>
          {form.id && <button className="ghost" onClick={() => void act(`/api/admin/llm-providers/${form.id}/test`)}>测连通（测的是已保存配置）</button>}
          {form.id && <button className="ghost" onClick={() => void act(`/api/admin/llm-providers/${form.id}/models`, 'GET')}>拉模型列表</button>}
          {form.id && (
            <button className="ghost" onClick={() => setForm({
              id: null, name: '', baseUrl: '', model: '', apiKey: '',
              dailyQuota: '50', confirmCustomHost: false,
            })}>
              取消编辑
            </button>
          )}
        </div>
        {models.length > 0 && (
          <p className="muted">可用模型：{models.slice(0, 30).join('、')}</p>
        )}
      </div>

      {providers.map((p) => (
        <article key={p.id} className="panel">
          <div className="quiz-meta">
            <strong>{p.name}</strong>
            {p.isActive && <span className="badge">当前激活</span>}
            <span className="muted">{p.baseUrl} · {p.model}</span>
            <span className="muted">
              Key {p.hasKey ? p.keyMasked : '未填写'} · 限额 {p.dailyQuota ?? '不限'}/人/天
            </span>
            {p.lastTestOk !== null && (
              <span className={p.lastTestOk ? 'badge' : 'badge warn'}>
                {p.lastTestOk ? '连接正常' : '连接异常'}
              </span>
            )}
          </div>
          {p.lastTestMessage && <p className="muted">{p.lastTestMessage}</p>}
          <div className="toolbar">
            {!p.isActive && (
              <button className="ghost small" onClick={() => void act(`/api/admin/llm-providers/${p.id}/activate`)}>
                设为激活
              </button>
            )}
            <button className="ghost small" onClick={() => void act(`/api/admin/llm-providers/${p.id}/test`)}>
              连通性测试
            </button>
            <button className="ghost small" onClick={() => void act(`/api/admin/llm-providers/${p.id}/models`, 'GET')}>
              拉取模型列表
            </button>
            <button
              className="ghost small"
              onClick={() => setForm({
                id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model,
                apiKey: '', dailyQuota: p.dailyQuota === null ? '' : String(p.dailyQuota),
                confirmCustomHost: false,
              })}
            >
              编辑
            </button>
            <button
              className="ghost small"
              onClick={() => {
                void confirm({ title: '删除服务商', message: `删除 provider「${p.name}」？其加密保存的 Key 将一并删除，AI 解析将回退演示模式。`, confirmLabel: '删除', danger: true })
                  .then((ok) => { if (ok) void act(`/api/admin/llm-providers/${p.id}`, 'DELETE'); });
              }}
            >
              删除
            </button>
          </div>
        </article>
      ))}

      <div className="panel">
        <h3>AI 生成变式题（进入待审核池）</h3>
        <div className="toolbar">
          <Select value={kpSlug} ariaLabel="知识点" onChange={setKpSlug}
            options={kpOptions.map((k) => ({ value: k.slug, label: k.name }))} />
          <label className="self-score">
            数量
            <input type="number" min={1} max={10} value={genCount}
              onChange={(e) => setGenCount(Number(e.target.value))} />
          </label>
          <button onClick={() => void generate()}>生成</button>
        </div>
        {genResult && <pre className="ai-text">{genResult}</pre>}
        <p className="muted">生成题默认待审核，审核通过前不进组卷；未配置模型时为演示模式，不落库。</p>
      </div>

      {usage && (usage.byUser.length > 0 || usage.byFeature.length > 0) && (
        <div className="panel">
          <h3>近 30 天用量</h3>
          <ul className="tasks">
            {usage.byUser.map((u) => (
              <li key={u.username}>
                <span>{u.username}</span>
                <span className="muted">{u.calls} 次 · {u.tokens} tokens</span>
              </li>
            ))}
            {usage.byFeature.map((f) => (
              <li key={f.feature}>
                <span>{f.feature}</span>
                <span className="muted">{f.calls} 次 · {f.tokens} tokens</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
