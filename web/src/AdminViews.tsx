// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { useConfirm } from './ConfirmDialog.js';
import { Select } from './Select.js';

/** M4 管理视图：题库管理、导入、审核（仅管理员可见）与个人进度导入导出。 */

interface BankQuestion {
  id: number;
  stem: string;
  options: string[];
  answer: string[];
  explanation: string;
  kpSlug: string | null;
  provenance: string;
  reviewStatus: string;
  retired?: boolean;
  examYear: number | null;
  examSession: string | null;
  badgeText: string;
  sourceNote?: string;
  unverified: boolean;
  openFlags: number;
}

interface ImportReport {
  batchId: number;
  total: number;
  accepted: number;
  rejected: { index: number; reason: string; stemPreview: string }[];
}

// 状态标签（#139）：approved 只表示已放行可练，不等于新标准最终核验；
// 停用记录优先展示「停用」，不按其 review_status 冒充可练/待审/存疑。
const STATUS_LABELS: Record<string, string> = {
  pending: '待审',
  approved: '可练（已放行）',
  rejected: '已驳回',
  disputed: '存疑',
};

// 筛选按 review_status 原始值过滤（含停用记录），标签须注明含停用，避免与互斥统计混淆。
const STATUS_FILTER_LABELS: Record<string, string> = {
  pending: '待审（含停用）',
  approved: '已放行（含停用）',
  rejected: '已驳回（含停用）',
  disputed: '存疑（含停用）',
};

function statusLabel(question: BankQuestion): string {
  if (question.retired) return '停用';
  return STATUS_LABELS[question.reviewStatus] ?? question.reviewStatus;
}

function QuestionRow({
  question,
  actions,
  onEdit,
}: {
  question: BankQuestion;
  actions?: React.ReactNode;
  onEdit?: () => void;
}) {
  return (
    <article className="panel bank-question">
      <div className="quiz-meta">
        <span className={question.unverified ? 'badge warn' : 'badge'}>{question.badgeText}</span>
        <span className={question.retired ? 'badge warn' : 'badge'}>{statusLabel(question)}</span>
        {question.openFlags > 0 && <span className="badge warn">存疑 {question.openFlags}</span>}
        <span className="muted">#{question.id}</span>
      </div>
      <p className="stem">{question.stem}</p>
      <ol className="bank-options">
        {question.options.map((option, i) => (
          <li key={i} className={question.answer.includes('ABCDEFGH'[i]) ? 'correct-option' : ''}>
            {'ABCDEFGH'[i]}. {option}
          </li>
        ))}
      </ol>
      <p className="muted">
        答案：{question.answer.join('')} {question.explanation && `· ${question.explanation}`}
      </p>
      {question.sourceNote && <p className="muted">来源标注：{question.sourceNote}</p>}
      <div className="toolbar">
        {actions}
        {onEdit && (
          <button className="ghost small" onClick={onEdit}>
            编辑
          </button>
        )}
      </div>
    </article>
  );
}

function EditForm({
  question,
  onDone,
}: {
  question: BankQuestion;
  onDone: () => void;
}) {
  const [answer, setAnswer] = useState(question.answer.join(''));
  const [explanation, setExplanation] = useState(question.explanation);
  const [examYear, setExamYear] = useState(question.examYear ? String(question.examYear) : '');
  const [examSession, setExamSession] = useState(question.examSession ?? '');
  const [kpSlug, setKpSlug] = useState(question.kpSlug ?? '');
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try {
      await api(`/api/admin/bank/questions/${question.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          answer,
          explanation,
          examYear: examYear ? Number(examYear) : null,
          examSession: examSession || null,
          kpSlug: kpSlug || null,
        }),
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    }
  };
  return (
    <div className="panel manual-card">
      <h3>编辑题目 #{question.id}</h3>
      <label>
        答案（字母，如 B 或 AC）
        <input value={answer} onChange={(e) => setAnswer(e.target.value.toUpperCase())} />
      </label>
      <label>
        解析
        <textarea
          className="exam-text"
          rows={3}
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
        />
      </label>
      <div className="toolbar">
        <label>
          年份
          <input
            value={examYear}
            onChange={(e) => setExamYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="如 2023"
          />
        </label>
        <label>
          上下半年
          <Select value={examSession} ariaLabel="考试场次" onChange={setExamSession}
            options={[{ value: '', label: '未标注' }, { value: 'spring', label: '上半年' },
              { value: 'autumn', label: '下半年' }]} />
        </label>
        <label>
          考点 slug
          <input value={kpSlug} onChange={(e) => setKpSlug(e.target.value)} placeholder="kp-302" />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <button onClick={() => void save()}>保存</button>
        <button className="ghost" onClick={onDone}>
          取消
        </button>
      </div>
    </div>
  );
}

export function BankView() {
  const { confirm, dialog } = useConfirm();
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<{
    byStatus: { key: string; n: number }[];
    byProvenance: { key: string; n: number }[];
    byDomain: { key: string; name: string; n: number }[];
    openFlags: number;
    exclusive: {
      playable: number;
      pending: number;
      disputed: number;
      rejected: number;
      retired: number;
      total: number;
    };
  } | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [provenance, setProvenance] = useState('');
  const [editing, setEditing] = useState<BankQuestion | null>(null);
  const [bankPage, setBankPage] = useState(1);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ stem: '', options: '', answer: '', explanation: '', provenance: 'manual' });

  const load = useCallback(async () => {
    const params = new URLSearchParams({ limit: '20', offset: String((bankPage - 1) * 20) });
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    if (provenance) params.set('provenance', provenance);
    const data = await api<{ questions: BankQuestion[]; total: number }>(
      `/api/admin/bank/questions?${params}`,
    );
    setQuestions(data.questions);
    setTotal(data.total);
    setStats(await api('/api/admin/bank/stats'));
  }, [q, status, provenance, bankPage]);
  useEffect(() => {
    void load().catch((err) => setError(err instanceof Error ? err.message : '加载失败'));
  }, [load]);

  const create = async () => {
    setError('');
    try {
      await api('/api/admin/bank/questions', {
        method: 'POST',
        body: JSON.stringify({
          stem: form.stem,
          options: form.options.split('\n').map((s) => s.trim()).filter(Boolean),
          answer: form.answer,
          explanation: form.explanation,
          provenance: form.provenance,
        }),
      });
      setForm({ stem: '', options: '', answer: '', explanation: '', provenance: 'manual' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '录入失败');
    }
  };

  const remove = async (id: number) => {
    if (!(await confirm({ title: '删除题目', message: `确定删除题目 #${id}？相关答题记录将一并删除，不可恢复。`, confirmLabel: '删除', danger: true }))) return;
    await api(`/api/admin/bank/questions/${id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <section>
      {dialog}
      <h2>题库管理</h2>
      {stats && (
        <>
          <div className="cards">
            <article>
              <h2>可练</h2>
              <strong>{stats.exclusive.playable}</strong>
            </article>
            <article>
              <h2>待审</h2>
              <strong>{stats.exclusive.pending}</strong>
            </article>
            <article>
              <h2>存疑</h2>
              <strong>{stats.exclusive.disputed}</strong>
            </article>
            <article>
              <h2>已驳回</h2>
              <strong>{stats.exclusive.rejected}</strong>
            </article>
            <article>
              <h2>停用</h2>
              <strong>{stats.exclusive.retired}</strong>
            </article>
            <article>
              <h2>总数（含停用）</h2>
              <strong>{stats.exclusive.total}</strong>
            </article>
            <article>
              <h2>未处理存疑标记</h2>
              <strong>{stats.openFlags}</strong>
            </article>
          </div>
          <p className="muted">
            可练/待审/存疑/已驳回/停用为互斥统计（停用优先，五类之和 = 总数）；
            「可练」指已放行且未停用、可进组卷，不等于新标准最终核验。
            未处理存疑标记单列，不计入题目总数。
          </p>
          <p className="muted">
            按来源（含停用）：{stats.byProvenance.map((s) => `${s.key} ${s.n}`).join(' · ')}；
            按知识域（含停用）：
            {stats.byDomain.map((s) => `${s.name} ${s.n}`).join(' · ')}
          </p>
        </>
      )}
      <div className="toolbar">
        <input placeholder="搜索题干" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={status} ariaLabel="审核状态" onChange={setStatus}
          options={[{ value: '', label: '全部状态' },
            ...Object.entries(STATUS_FILTER_LABELS).map(([value, label]) => ({ value, label }))]} />
        <Select value={provenance} ariaLabel="题目来源" onChange={setProvenance}
          options={[
            { value: '', label: '全部来源' }, { value: 'past_exam', label: '真题' },
            { value: 'import', label: '导入' }, { value: 'ai', label: 'AI 生成' },
            { value: 'manual', label: '手动录入' }, { value: 'variant', label: '自编变式' },
          ]} />
        <span className="muted">共 {total} 题 · 第 {bankPage}/{Math.max(1, Math.ceil(total / 20))} 页（每页 20）</span>
        <button className="ghost small" disabled={bankPage <= 1} onClick={() => setBankPage(bankPage - 1)}>上一页</button>
        <button className="ghost small" disabled={bankPage * 20 >= total} onClick={() => setBankPage(bankPage + 1)}>下一页</button>
      </div>
      {error && <p className="error">{error}</p>}
      {editing && (
        <EditForm
          question={editing}
          onDone={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {questions.map((question) => (
        <QuestionRow
          key={question.id}
          question={question}
          onEdit={() => setEditing(question)}
          actions={
            <button className="ghost small" onClick={() => void remove(question.id)}>
              删除
            </button>
          }
        />
      ))}
      <div className="panel manual-card">
        <h3>手动录入（AI 题将进入待审核）</h3>
        <label>
          题干
          <textarea
            className="exam-text"
            rows={3}
            value={form.stem}
            onChange={(e) => setForm({ ...form, stem: e.target.value })}
          />
        </label>
        <label>
          选项（每行一个）
          <textarea
            className="exam-text"
            rows={4}
            value={form.options}
            onChange={(e) => setForm({ ...form, options: e.target.value })}
          />
        </label>
        <div className="toolbar">
          <label>
            答案
            <input
              value={form.answer}
              onChange={(e) => setForm({ ...form, answer: e.target.value.toUpperCase() })}
            />
          </label>
          <label>
            来源
            <Select value={form.provenance} ariaLabel="来源"
              onChange={(v) => setForm({ ...form, provenance: v })}
              options={[{ value: 'manual', label: '手动录入' },
                { value: 'ai', label: 'AI 生成（待审核）' }]} />
          </label>
        </div>
        <label>
          解析
          <textarea
            className="exam-text"
            rows={2}
            value={form.explanation}
            onChange={(e) => setForm({ ...form, explanation: e.target.value })}
          />
        </label>
        <button onClick={() => void create()}>录入</button>
      </div>
    </section>
  );
}

export function ImportView() {
  const [channel, setChannel] = useState<'markdown' | 'json' | 'batch' | 'pdf'>('markdown');
  const [provenance, setProvenance] = useState('past_exam');
  const [filename, setFilename] = useState('');
  const [content, setContent] = useState('');
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onFile = async (file: File) => {
    setFilename(file.name);
    if (channel === 'pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      setChannel('pdf');
      const buffer = await file.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buffer);
      for (let i = 0; i < bytes.length; i += 8192) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      setContent(btoa(binary));
    } else {
      setContent(await file.text());
    }
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const data =
        channel === 'pdf'
          ? await api<{ report: ImportReport }>('/api/admin/import/pdf', {
              method: 'POST',
              body: JSON.stringify({ filename, dataBase64: content, provenance }),
            })
          : await api<{ report: ImportReport }>('/api/admin/import', {
              method: 'POST',
              body: JSON.stringify({ channel, content, filename, provenance }),
            });
      setReport(data.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2>题库导入</h2>
      <p className="muted">
        导入题先进入待审核，审核通过后才进组卷。文件名含年份与上下半年（如「2023年下半年真题.pdf」）会自动标注。
      </p>
      <div className="toolbar">
        <Select value={channel} ariaLabel="导入通道" onChange={(v) => setChannel(v as typeof channel)}
          options={[
            { value: 'markdown', label: 'Markdown' }, { value: 'json', label: 'JSON' },
            { value: 'batch', label: '批量文本' }, { value: 'pdf', label: 'PDF' },
          ]} />
        <Select value={provenance} ariaLabel="导入来源" onChange={setProvenance}
          options={[
            { value: 'past_exam', label: '真题' }, { value: 'import', label: '导入未验证' },
            { value: 'ai', label: 'AI 生成（待审核）' }, { value: 'manual', label: '手动整理' },
          ]} />
        <input
          type="file"
          accept={channel === 'pdf' ? '.pdf' : '.md,.json,.txt,.pdf'}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onFile(file);
          }}
        />
        {filename && <span className="muted">{filename}</span>}
      </div>
      {channel !== 'pdf' && (
        <textarea
          className="exam-text"
          rows={14}
          placeholder={
            channel === 'json'
              ? '[{"stem":"题干","options":["甲","乙"],"answer":"A","explanation":"解析"}]'
              : '## 1. 题干\nA. 选项甲\nB. 选项乙\n答案：A\n解析：……'
          }
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      )}
      {error && <p className="error">{error}</p>}
      <button disabled={busy || !content} onClick={() => void submit()}>
        {busy ? '导入中…' : '开始导入'}
      </button>
      {report && (
        <div className="panel">
          <h3>
            导入报告：共 {report.total} 题，成功 {report.accepted}，拒绝 {report.rejected.length}
          </h3>
          {report.rejected.length > 0 && (
            <ul className="tasks">
              {report.rejected.map((item) => (
                <li key={item.index}>
                  <span>
                    第 {item.index + 1} 题：{item.reason}
                    {item.stemPreview && <span className="muted">（{item.stemPreview}…）</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted">成功导入的题目在「审核」页通过后即可刷题。</p>
        </div>
      )}
    </section>
  );
}

export function ReviewView() {
  const [pending, setPending] = useState<BankQuestion[]>([]);
  const [disputed, setDisputed] = useState<BankQuestion[]>([]);
  const [flags, setFlags] = useState<
    { id: number; questionId: number; reason: string; flaggedBy: string; stem: string }[]
  >([]);
  const [editing, setEditing] = useState<BankQuestion | null>(null);
  const [bankPage, setBankPage] = useState(1);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const data = await api<{
      pending: { questions: BankQuestion[] };
      disputed: { questions: BankQuestion[] };
      flags: typeof flags;
    }>('/api/admin/review/queue');
    setPending(data.pending.questions);
    setDisputed(data.disputed.questions);
    setFlags(data.flags);
  }, []);
  useEffect(() => {
    void load().catch((err) => setError(err instanceof Error ? err.message : '加载失败'));
  }, [load]);

  const act = async (path: string, decision: 'approve' | 'reject') => {
    await api(path, { method: 'POST', body: JSON.stringify({ decision }) });
    await load();
  };

  return (
    <section>
      <h2>审核区</h2>
      {error && <p className="error">{error}</p>}
      {editing && (
        <EditForm
          question={editing}
          onDone={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      <h3>待审核（{pending.length}）</h3>
      {pending.length === 0 && <p className="muted">暂无待审核题目。</p>}
      {pending.map((question) => (
        <QuestionRow
          key={question.id}
          question={question}
          onEdit={() => setEditing(question)}
          actions={
            <>
              <button className="small" onClick={() => void act(`/api/admin/review/${question.id}`, 'approve')}>
                通过
              </button>
              <button className="ghost small" onClick={() => void act(`/api/admin/review/${question.id}`, 'reject')}>
                驳回
              </button>
            </>
          }
        />
      ))}
      <h3>存疑复核（{disputed.length}）</h3>
      {disputed.length === 0 && <p className="muted">暂无存疑题目。</p>}
      {flags.length > 0 && (
        <ul className="tasks">
          {flags.map((flag) => (
            <li key={flag.id}>
              <span>
                #{flag.questionId} {flag.flaggedBy} 标记：{flag.reason || '（未填写原因）'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {disputed.map((question) => (
        <QuestionRow
          key={question.id}
          question={question}
          onEdit={() => setEditing(question)}
          actions={
            <>
              <button
                className="small"
                onClick={() => void act(`/api/admin/review/${question.id}/resolve-dispute`, 'approve')}
              >
                复核无误，恢复组卷
              </button>
              <button
                className="ghost small"
                onClick={() => void act(`/api/admin/review/${question.id}/resolve-dispute`, 'reject')}
              >
                确认有误，下架
              </button>
            </>
          }
        />
      ))}
    </section>
  );
}

export function ProgressView() {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [payload, setPayload] = useState<unknown>(null);
  const [preview, setPreview] = useState<string>('');

  const download = async () => {
    const data = await api<unknown>('/api/progress/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'archlab-progress.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const onFile = async (file: File) => {
    setError('');
    setMessage('');
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      setPayload(parsed);
      const result = await api<{ counts: Record<string, number>; unmatchedAttempts: number }>(
        '/api/progress/import/preview',
        { method: 'POST', body: JSON.stringify(parsed) },
      );
      setPreview(
        `答题 ${result.counts.attempts} · 收藏 ${result.counts.bookmarks} · 记忆卡 ${result.counts.reviewCards} · 掌握度 ${result.counts.mastery}，其中 ${result.unmatchedAttempts} 条答题记录匹配不到题目将被跳过。导入只合并、不删除，导入前自动备份。`,
      );
    } catch (err) {
      setPayload(null);
      setPreview('');
      setError(err instanceof Error ? err.message : '文件解析失败');
    }
  };

  const apply = async () => {
    if (!payload) return;
    try {
      const result = await api<{ applied: Record<string, number> }>('/api/progress/import/apply', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMessage(
        `导入完成：答题 ${result.applied.attempts} · 收藏 ${result.applied.bookmarks} · 记忆卡 ${result.applied.reviewCards} · 跳过 ${result.applied.skipped}。`,
      );
      setPayload(null);
      setPreview('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败');
    }
  };

  return (
    <section>
      <h2>进度备份与导入</h2>
      <div className="panel manual-card">
        <p className="muted">导出答题、收藏、记忆卡、掌握度与设置；导入时先预览、自动备份、只合并不清空。</p>
        <div className="toolbar">
          <button onClick={() => void download()}>导出进度 JSON</button>
          <input
            type="file"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void onFile(file);
            }}
          />
          <button disabled={!payload} onClick={() => void apply()}>
            确认导入
          </button>
        </div>
        {preview && <p className="hint">{preview}</p>}
        {message && <p className="hint">{message}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    </section>
  );
}

interface ManagedUser { id:number; username:string; displayName:string; role:string; status:string; lastLoginAt:string|null; mustChangePassword?:boolean }
export function UsersView() {
  const { confirm, dialog } = useConfirm();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [logs, setLogs] = useState<{id:number;action:string;actor:string|null;detail:string;createdAt:string}[]>([]);
  const [msg, setMsg] = useState('');
  const refresh = useCallback(async () => {
    const [u, a] = await Promise.all([
      api<{ users: ManagedUser[] }>('/api/admin/users'),
      api<{ logs: typeof logs }>('/api/admin/audit'),
    ]);
    setUsers(u.users); setLogs(a.logs);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const patch = async (id: number, body: object) => {
    await api(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    setMsg('已更新。'); void refresh();
  };
  const reset = async (id: number, name: string) => {
    if (!(await confirm({ title: '重置密码', message: `重置 ${name} 的密码？将生成临时密码，其全部会话与移动令牌立即失效，首登强制改密。`, confirmLabel: '重置', danger: true }))) return;
    const r = await api<{ temporaryPassword: string }>(`/api/admin/users/${id}/reset-password`, { method: 'POST' });
    setMsg(`临时密码（只显示一次，请线下转交）：${r.temporaryPassword}，首登强制改密。`);
    void refresh();
  };
  const invite = async () => {
    const r = await api<{ code: string; expiresAt: string }>('/api/admin/invites', { method: 'POST', body: '{}' });
    setMsg(`邀请码（只显示一次）：${r.code}，有效期至 ${r.expiresAt}。`);
    void refresh();
  };
  return (
    <section>
      {dialog}
      <h2>用户管理（管理员）</h2>
      <p className="muted">创建同事账号、停用/启用、重置临时密码；操作记入审计。</p>
      {msg && <p className="hint">{msg}</p>}
      <div className="toolbar"><button onClick={() => void invite()}>生成邀请码</button></div>
      <div className="panel"><ul className="tasks">
        {users.map((u) => (
          <li key={u.id}>
            <span>{u.displayName || u.username} @{u.username} · {u.role === 'admin' ? '管理员' : '成员'} · {u.status === 'active' ? '启用' : '停用'}
              {u.mustChangePassword ? ' · 待改临时密码' : ''} · 最近登录 {u.lastLoginAt ?? '从未'}</span>
            <span className="toolbar">
              <Select value={u.role} ariaLabel="角色" onChange={(v) => void patch(u.id, { role: v })}
                options={[{ value: 'member', label: '成员' }, { value: 'admin', label: '管理员' }]} />
              <button className="ghost small" onClick={() => void patch(u.id, { status: u.status === 'active' ? 'disabled' : 'active' })}>
                {u.status === 'active' ? '停用' : '启用'}
              </button>
              <button className="ghost small" onClick={() => void reset(u.id, u.username)}>重置密码</button>
            </span>
          </li>
        ))}
      </ul></div>
      <div className="panel"><h3>审计记录</h3><ul className="tasks">
        {logs.slice(0, 50).map((l) => <li key={l.id}><span>{l.createdAt} · {l.actor ?? '系统'} · {l.action} {l.detail}</span></li>)}
      </ul></div>
    </section>
  );
}
