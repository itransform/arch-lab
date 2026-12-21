// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { ApiError, MobileApi, newClientId, normalizeServerUrl } from './api.js';
import { isNative, prefGet, prefRemove, prefSet, secureGet, secureRemove, secureSet } from './storage.js';

/**
 * 安卓端刷题 MVP：今日 / 刷题 / 记忆卡 / 设置（关于·设备·主题·低调模式）。
 * 在线优先 + 断点续答：本轮题目、已选、已判结果本地持久化，杀进程可恢复；
 * 提交带客户端幂等 ID，弱网重试不重复计数。AI Key 只在服务端，App 内无录入入口。
 */
export const APP_VERSION = '1.0.0';

interface User { id: number; username: string; displayName: string; role: string; mustChangePassword?: boolean }
interface WeakPoint { slug: string; name: string; mastery: number | null; decayedMastery?: number | null; attempts: number; frequencyTier?: string; needsRetest?: boolean }
interface PredictionSubject {
  subject: string; label: string; score: number | null; low: number; high: number;
  confidenceLabel: string;
}
interface Dashboard {
  todayAttempts: number; todayCorrect: number; reviewDue: number;
  attemptsTotal?: number; accuracy?: number | null; lessonsStudied?: number; totalLessons?: number;
  averageMastery?: number | null; daysToExam?: number | null;
  todayFlow?: { key: string; title: string; count: number; done: boolean }[];
  weakPoints: WeakPoint[];
  prediction: { subjects: PredictionSubject[]; passScore: number };
}
interface QuizQuestion {
  id: number; qtype: string; stem: string; options: string[];
  kpSlug: string | null; kpName: string | null; imageRef: string | null;
  bookmarked: boolean; flagged: boolean;
  badge: { text: string; unverified: boolean };
}
interface AnswerResult {
  correct: boolean; answer: string[]; explanation: string; sourceNote?: string; queuedForReview: boolean;
  structured?: { point: string; principle: string; correctWhy: string; wrongWhy: string[]; confusion: string; variantHint: string };
}
interface QuizSession {
  mode: string; count: number; domainSlug: string; kpSlug: string | null; kpName: string | null;
  questions: QuizQuestion[]; index: number;
  selected: Record<number, string[]>;
  results: Record<number, AnswerResult>;
  clientIds: Record<number, string>;
  finished: boolean;
  quizMode?: 'exam' | 'practice'; batchClientId?: string; submitted?: boolean;
}
interface ReviewCard { id: number; front: string; back: string; source: string; repetitions: number; lapses: number }
interface Device {
  id: number; deviceName: string; createdAt: string; lastUsedAt: string | null;
  expiresAt: string; revokedAt: string | null; current: boolean;
}

type View = 'today' | 'quiz' | 'cards' | 'settings' | 'report' | 'more' | 'lesson' | 'simulation' | 'wrong';
type ThemePref = 'light' | 'dark' | 'system';

const MODES = [
  { value: 'mixed', label: '混合刷题' },
  { value: 'domain', label: '按知识域' },
  { value: 'wrong', label: '错题重做' },
  { value: 'bookmark', label: '我的收藏' },
  { value: 'variant', label: '知识点变式' },
  { value: 'retest', label: '混合复测' },
] as const;

const sessionKey = (server: string, username: string) => `quiz:${server}:${username}`;
const dashKey = (server: string, username: string) => `dash:${server}:${username}`;

export default function MobileApp() {
  const [ready, setReady] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>('today');
  const [moreOpen, setMoreOpen] = useState(false);
  const [lowKey, setLowKey] = useState(false);
  const [theme, setTheme] = useState<ThemePref>('system');
  const [offline, setOffline] = useState(!navigator.onLine);
  const [notice, setNotice] = useState('');

  const api = useMemo(() => new MobileApi(serverUrl, token), [serverUrl, token]);

  // ---- 启动：恢复服务器地址/主题/低调模式/令牌，令牌有效则免登 ----
  useEffect(() => {
    (async () => {
      const [server, savedTheme, savedLow, savedToken, savedUser] = await Promise.all([
        prefGet<string>('serverUrl'),
        prefGet<ThemePref>('theme'),
        prefGet<boolean>('lowKey'),
        secureGet('mobileToken'),
        prefGet<User>('user'),
      ]);
      if (server) setServerUrl(server);
      if (savedTheme) setTheme(savedTheme);
      if (savedLow) setLowKey(true);
      if (server && savedToken) {
        setToken(savedToken);
        if (savedUser) setUser(savedUser);
        try {
          const me = await new MobileApi(server, savedToken).request<{ user: User }>('/api/auth/me');
          setUser(me.user);
          await prefSet('user', me.user);
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            // 过期/吊销回登录页，但保留本地未提交进度（断点按用户名存）。
            setToken(null);
            setUser(null);
            await secureRemove('mobileToken');
            setNotice('登录已过期或设备已被吊销，请重新登录；未完成的一轮已保留。');
          }
          // 网络失败：保留缓存用户与今日数据离线查看，不强制登出。
        }
      }
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' ||
        (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    document.title = lowKey ? '学习笔记' : 'ArchLab';
  }, [lowKey]);

  // ---- 安卓返回键：子页回今日页，今日页退出 ----
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    if (!isNative()) return;
    const handle = CapacitorApp.addListener('backButton', () => {
      const closeDrawer = (window as unknown as { __archlabCloseDrawer?: () => boolean }).__archlabCloseDrawer;
      if (closeDrawer?.()) return;
      if (viewRef.current !== 'today') setView('today');
      else void CapacitorApp.exitApp();
    });
    return () => { void handle.then((h) => h.remove()); };
  }, []);

  const onLogin = async (server: string, newToken: string, newUser: User) => {
    setServerUrl(server);
    setToken(newToken);
    setUser(newUser);
    setView('today');
    await Promise.all([
      prefSet('serverUrl', server),
      prefSet('user', newUser),
      secureSet('mobileToken', newToken),
    ]);
  };

  const onLogout = async () => {
    try {
      await api.request('/api/mobile/logout', { method: 'POST' });
    } catch { /* 离线时本地照样清，令牌到期/桌面吊销兜底 */ }
    if (user) {
      await Promise.all([
        prefRemove(sessionKey(serverUrl, user.username)),
        prefRemove(dashKey(serverUrl, user.username)),
      ]);
    }
    await Promise.all([secureRemove('mobileToken'), prefRemove('user')]);
    setToken(null);
    setUser(null);
    setView('today');
  };

  const onUnauthorized = useCallback(async () => {
    setToken(null);
    setUser(null);
    await secureRemove('mobileToken');
    setNotice('登录已过期或设备已被吊销，请重新登录；未完成的一轮已保留。');
  }, []);

  if (!ready) return <div className="m-splash">加载中…</div>;
  if (!user || !token) {
    return (
      <LoginView
        initialServer={serverUrl}
        notice={notice}
        onLogin={onLogin}
      />
    );
  }

  return (
    <div className="m-shell">
      <header className="m-topbar">
        <strong>{lowKey ? '学习笔记' : 'ArchLab'}</strong>
        <span className="m-muted">{user.displayName || user.username}</span>
      </header>
      {user.mustChangePassword && view !== 'settings' && <div className="m-offline">当前为临时密码，请到「我的」修改密码后继续使用。</div>}
      {offline && <div className="m-offline">当前离线：可看缓存与本轮题目，组卷/判分/AI 需联网。</div>}
      <main className="m-main">
        {view === 'today' && (
          <TodayView
            api={api} serverUrl={serverUrl} user={user} lowKey={lowKey}
            goQuiz={(kpSlug, kpName) => {
              sessionStorage.setItem('archlab-pending-kp', JSON.stringify({ kpSlug, kpName }));
              setView('quiz');
            }}
            goCards={() => setView('cards')}
            goLesson={() => setView('lesson')}
            goContinue={() => setView('quiz')}
            onUnauthorized={onUnauthorized}
          />
        )}
        {view === 'quiz' && (
          <QuizView api={api} serverUrl={serverUrl} user={user} onUnauthorized={onUnauthorized} />
        )}
        {view === 'cards' && <CardsView api={api} onUnauthorized={onUnauthorized} />}
        {(view === 'lesson' || view === 'simulation' || view === 'wrong') && (
          <MobileExtra api={api} section={view} goQuiz={(modePreset, kpSlug) => {
            sessionStorage.setItem('archlab-preset-mode', modePreset);
            if (kpSlug) sessionStorage.setItem('archlab-pending-kp', JSON.stringify({ kpSlug, kpName: kpSlug }));
            setView('quiz');
          }} />
        )}
        {view === 'report' && (
          <section className="m-panel">
            <h2>学习报告</h2>
            <p className="m-muted">三科预估区间与置信、薄弱知识点与倒计时在今日页同源呈现（样本不足不预测）；完整趋势与成就在 PC 学习报告，数据同账号同步。</p>
            <MobileExtra api={api} section="report" goQuiz={() => setView('quiz')} />
            <button className="m-primary m-block" onClick={() => setView('today')}>看今日摘要</button>
            <button className="m-ghost m-block" onClick={() => setView('settings')}>账号与改密码</button>
          </section>
        )}
        {view === 'settings' && (
          <SettingsView
            api={api} serverUrl={serverUrl} user={user}
            lowKey={lowKey}
            onLowKey={(v) => { setLowKey(v); void prefSet('lowKey', v); }}
            theme={theme}
            onTheme={(v) => { setTheme(v); void prefSet('theme', v); }}
            onLogout={onLogout}
            onServerChange={async (server) => {
              await Promise.all([
                prefSet('serverUrl', server), secureRemove('mobileToken'), prefRemove('user'),
              ]);
              setServerUrl(server);
              setToken(null);
              setUser(null);
            }}
          />
        )}
      </main>
      <nav className="m-tabbar">
        {([
          ['today', lowKey ? '概览' : '今日学习'],
          ['quiz', '刷题'],
          ['cards', '错题复习'],
          ['report', '学习报告'],
        ] as [View, string][]).map(([v, label]) => (
          <button key={v} className={view === v ? 'm-tab active' : 'm-tab'} onClick={() => setView(v)}>
            {label}
          </button>
        ))}
        <button className="m-tab" onClick={() => setMoreOpen(true)}>更多</button>
      </nav>
      {moreOpen && (
        <div className="m-drawer-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="m-drawer" role="dialog" aria-modal="true" aria-label="更多"
            onClick={(e) => e.stopPropagation()}>
            <div className="m-row"><strong>更多</strong>
              <button className="m-ghost" onClick={() => setMoreOpen(false)}>关闭</button></div>
            <p className="m-muted">AI 配置与题库管理为 PC 为主，App 只读状态与改密码。</p>
            <button className="m-ghost m-block" onClick={() => { setMoreOpen(false); setView('lesson'); }}>知识精讲</button>
            <button className="m-ghost m-block" onClick={() => { setMoreOpen(false); setView('simulation'); }}>全真模拟三科大卡</button>
            <button className="m-ghost m-block" onClick={() => { setMoreOpen(false); setView('wrong'); }}>错题本分组</button>
            <button className="m-ghost m-block" onClick={() => { setMoreOpen(false); setView('settings'); }}>设置（只读状态/改密码）</button>
            <button className="m-ghost m-block" onClick={() => { setMoreOpen(false); void onLogout(); }}>退出登录</button>
          </div>
        </div>
      )}
    </div>
  );
}


function MobileExtra({ api, section, goQuiz }: {
  api: MobileApi; section: string; goQuiz: (mode: string, kpSlug?: string) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [detail, setDetail] = useState<any>(null);
  const [simPaper, setSimPaper] = useState<any>(null);
  const [simAnswers, setSimAnswers] = useState<Record<number, string[]>>({});
  const [simTexts, setSimTexts] = useState<Record<number, string>>({});
  const [confirmAction, setConfirmAction] = useState<'submit' | 'abandon' | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const path = section === 'simulation' ? '/api/simulations'
      : section === 'lesson' ? '/api/knowledge/map'
      : section === 'report' ? '/api/dashboard' : '/api/quiz/overview';
    api.request<any>(path).then(setData).catch(() => setData(null));
  }, [section]);
  if (!data) return <section className="m-panel"><p className="m-muted">加载中…</p></section>;
  if (section === 'simulation') {
    const sims = data.simulations ?? [];
    return (
      <section className="m-panel"><h2>全真模拟三科大卡</h2>
        {(['comprehensive', 'case', 'essay'] as const).map((key, i) => {
          const label = ['综合知识（75 题）', '案例分析（3 题）', '论文（1 题）'][i];
          const active = sims.find((x: any) => x.subject === key && x.status === 'in_progress');
          const last = sims.find((x: any) => x.subject === key && x.status === 'submitted');
          const locked = sims.some((x: any) => x.status === 'in_progress' && x.subject !== key);
          const snap = Number(localStorage.getItem(`archlab-exam-timer-${active?.id}`)); const mins = Number.isFinite(snap) && snap > 0 ? snap : [150, 90, 120][i]; const left = active ? Math.max(0, Math.round((new Date(active.startedAt.replace(' ', 'T') + 'Z').getTime() + mins * 60000 - Date.now()) / 60000)) : null;
          return (
            <div key={key} className="m-row static"><span>{label}</span>
              <span className="m-muted">{active ? `进行中 · 剩余约 ${left} 分钟` : last ? `上次 ${last.score}/${last.maxScore}` : '暂无成绩'}{locked ? ' · 其他科进行中已锁定' : ''}</span>
            </div>
          );
        })}
        {sims.map((x: any) => (
          <div key={x.id} className="m-row static"><span>{x.subjectLabel} · {x.status === 'abandoned' ? '已放弃（不计分）' : x.status}</span>
            <span className="m-muted">{x.score == null ? '' : `${x.score}/${x.maxScore}`}</span></div>
        ))}
        {(['comprehensive', 'case', 'essay'] as const).map((key) => (
          <button key={key} className="m-primary m-block" onClick={() => {
            const active = sims.find((x: any) => x.subject === key && x.status === 'in_progress');
            const req = active ? api.request<any>(`/api/simulations/${active.id}`)
              : api.request<any>('/api/simulations', { method: 'POST', body: JSON.stringify({ subject: key }) });
            void req.then((d) => { setSimPaper(d.simulation);
              setSimAnswers(Object.fromEntries((d.simulation.items ?? []).map((i: any) => [i.id, i.selected ?? []])));
              setSimTexts(Object.fromEntries((d.simulation.items ?? []).map((i: any) => [i.id, i.answerText ?? ''])));
              if (!localStorage.getItem(`archlab-exam-timer-${d.simulation.id}`)) localStorage.setItem(`archlab-exam-timer-${d.simulation.id}`, String([150, 90, 120][['comprehensive', 'case', 'essay'].indexOf(key)]));
            })
              .catch((e: any) => setNotice(e?.message ?? '开考失败'));
          }}>{key === 'comprehensive' ? '综合知识' : key === 'case' ? '案例分析' : '论文'} 开始/继续作答</button>
        ))}
        {notice && <p className="m-muted" role="status">{notice}</p>}
        {simPaper && (
          <div aria-label="模拟考作答区">
            <h3>{simPaper.title}（App 内作答，已答 {Object.values(simAnswers).filter((v) => v.length).length + Object.values(simTexts).filter((v) => v.trim()).length}/{simPaper.items?.length ?? 0}）</h3>
            {(simPaper.items ?? []).slice(0, 75).map((item: any, idx: number) => (
              <div key={item.id} className="m-panel">
                <p>{idx + 1}. {item.stem}</p>
                {(item.options ?? []).map((opt: any) => (
                  <button key={opt.key} className="m-row" onClick={() => setSimAnswers({ ...simAnswers, [item.id]: [opt.key] })}>
                    {opt.key}. {opt.text}{(simAnswers[item.id] ?? []).includes(opt.key) ? ' ✓' : ''}
                  </button>
                ))}
                <textarea aria-label="文本作答" value={simTexts[item.id] ?? ''} rows={4}
                  placeholder="案例/论文文本作答"
                  onChange={(e) => setSimTexts({ ...simTexts, [item.id]: e.target.value })} />
                <p className="m-muted">字数 {(simTexts[item.id] ?? '').length}</p>
              </div>
            ))}
            <button className="m-ghost m-block" onClick={() => { void api.request<any>(`/api/simulations/${simPaper.id}/answers`, { method: 'PUT', body: JSON.stringify({ answers: Object.entries(simAnswers).map(([itemId, selected]) => ({ itemId: Number(itemId), selected, answerText: simTexts[Number(itemId)] ?? '' })) }) }).then(() => setNotice('草稿已保存')); }}>保存草稿</button>
            <button className="m-primary m-block" onClick={() => setConfirmAction('submit')}>交卷</button>
            <button className="m-ghost m-block" onClick={() => setConfirmAction('abandon')}>放弃本卷</button>
            {confirmAction && (
              <div className="m-drawer-backdrop" role="dialog" aria-modal="true" aria-label="确认操作">
                <div className="m-drawer">
                  <p>{confirmAction === 'submit' ? '交卷后不可修改，将立即判分。' : '放弃后本卷不计分，不能继续作答。'}</p>
                  <button autoFocus className="m-ghost m-block" onClick={() => setConfirmAction(null)}>取消</button>
                  <button className="m-primary m-block" onClick={() => {
                    const action = confirmAction; setConfirmAction(null);
                    if (action === 'submit') {
                      void api.request<any>(`/api/simulations/${simPaper.id}/submit`, { method: 'POST', body: JSON.stringify({ answers: (simPaper.items ?? []).map((i: any) => ({ itemId: i.id, selected: simAnswers[i.id] ?? [], answerText: simTexts[i.id] ?? '' })) }) })
                        .then((d) => setNotice(`已交卷 ${d.simulation.score}/${d.simulation.maxScore}`));
                    } else {
                      void api.request<any>(`/api/simulations/${simPaper.id}/abandon`, { method: 'POST' })
                        .then(() => { setSimPaper(null); setNotice('已放弃本卷（不计分）'); });
                    }
                  }}>{confirmAction === 'submit' ? '确认交卷' : '确认放弃'}</button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
  if (section === 'lesson') {
    const points = data.points ?? data.knowledgePoints ?? [];
    return (
      <section className="m-panel"><h2>知识精讲</h2>
<p className="m-muted">覆盖地图/大纲分区：频率徽标、已学标记与掌握度；覆盖缺口如实标注，不冒充全覆盖。</p>
        {detail && (
          <article aria-label="精讲详情页">
            <h3>{detail.title}</h3>
            <p className="m-muted">{detail.frequencyTier ?? ''} · 掌握度 {Math.round((detail.mastery ?? 0) * 100)}% · {detail.studied ? '已学' : '未学'}</p>
            <p>{detail.definition}</p><h4>为什么（原理）</h4><p>{detail.why}</p>
            <h4>考试怎么考</h4><p>{detail.examFocus}</p>
            {detail.diagramRef && <img src={`/api/diagrams/${detail.diagramRef}`} alt={detail.diagramCaption ?? ''} style={{ maxWidth: '100%' }} />}
            <button className="m-ghost m-block" onClick={() => { void api.request<any>(`/api/lessons/${detail.slug}/studied`, { method: 'POST' }).then(() => setDetail({ ...detail, studied: true })); }}>标记已学</button>
            <button className="m-primary m-block" onClick={() => goQuiz('kp', detail.slug)}>定向刷题</button>
          </article>
        )}
        {points.slice(0, 60).map((pt: any) => (
          <button key={pt.slug} className="m-row" onClick={() => { void api.request<any>(`/api/lessons/${pt.slug}`).then((d) => setDetail({ ...d.lesson, slug: pt.slug, mastery: pt.mastery, frequencyTier: pt.frequencyTier })); }}>
            <span>{pt.name} · {pt.frequencyTier ?? ''}</span>
            <span className="m-muted">掌握度 {Math.round((pt.mastery ?? 0) * 100)}%</span>
          </button>
        ))}
      </section>
    );
  }
  if (section === 'report') {
    return (
      <div>
        <h3>三科预估详情</h3>
        {data.prediction?.basis && <p className="m-muted">依据：更新 {data.prediction.basis.updatedAt} · 已答 {data.prediction.basis.distinctAnswered} 题 · 覆盖 {data.prediction.basis.domainsCovered} 域{data.prediction.basis.recentAccuracy !== null ? ` · 近期准确率 ${data.prediction.basis.recentAccuracy}%` : ''}{data.prediction.basis.latestSimScore !== null ? ` · 最近模拟 ${data.prediction.basis.latestSimScore} 分` : ''}</p>}
        {(data.prediction?.subjects ?? []).map((sub: any) => (
          <div key={sub.subject} className="m-row static"><span>{sub.label}</span>
            <span className="m-muted">{sub.score === null ? '样本不足，暂不预测' : `${sub.low}–${sub.high} 分 · ${sub.confidenceLabel} · 样本 ${sub.sampleSize ?? '—'}`}</span>
          </div>
        ))}
        <p className="m-muted">答题统计 {data.attemptsTotal ?? 0} 题 · 准确率 {data.accuracy == null ? '—' : `${Math.round(data.accuracy * 100)}%`} · 薄弱点 {(data.weakPoints ?? []).length} 个</p>
        <h3>近14天趋势</h3>
        {(data.trend ?? []).map((t: any) => <div key={t.day ?? t.date} className="m-row static"><span>{t.day ?? t.date}</span><span className="m-muted">{t.attempts ?? t.count ?? 0} 题</span></div>)}
        <h3>成就画像</h3>
        <p className="m-muted">精讲覆盖 {data.lessonsStudied ?? 0}/{data.totalLessons ?? 0} · 平均掌握度 {data.averageMastery == null ? '—' : `${Math.round(data.averageMastery * 100)}%`}</p>
        <button className="m-ghost m-block" onClick={() => { void api.request<any>('/api/progress/export').then((d) => {
          const blob = new Blob([JSON.stringify(d)], { type: 'application/json' });
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
          a.download = 'archlab-backup.json'; a.click(); setNotice('备份文件已导出');
        }); }}>导出备份文件</button>
        <label className="m-ghost m-block">导入备份文件
          <input type="file" accept="application/json" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return;
            void f.text().then(async (t) => { const payload = JSON.parse(t);
              await api.request<any>('/api/progress/import/preview', { method: 'POST', body: JSON.stringify(payload) });
              await api.request<any>('/api/progress/import/apply', { method: 'POST', body: JSON.stringify(payload) });
              setNotice('备份已导入（经完整性校验）'); }).catch(() => setNotice('导入失败：文件不完整或校验未通过')); }} />
        </label>
        {notice && <p className="m-muted" role="status">{notice}</p>}
      </div>
    );
  }
  const groups = data.wrongGroups ?? [];
  const domains = data.domains ?? [];
  const weak = data.weakTop5 ?? [];
  const points = data.points ?? [];
  return (
    <section className="m-panel"><h2>错题本（按知识点分组）</h2>
      {groups.map((g: any) => (
        <button key={g.slug} className="m-row" onClick={() => goQuiz('kp', g.slug)}>
          <span>{g.name} · 错题 {g.wrongCount} 道</span><span className="m-muted">最近答错 {g.lastWrongAt}</span>
        </button>
      ))}
      <button className="m-primary m-block" onClick={() => goQuiz('wrong')}>错题攻坚（预设）</button>
      <button className="m-ghost m-block" onClick={() => goQuiz('variant')}>薄弱回炉：变式验证（预设）</button>
      <h3>领域进度横滑条</h3>
      <div style={{ display: 'flex', overflowX: 'auto', gap: 8 }}>
        {domains.map((d: any) => (
          <span key={d.slug} className="m-muted">{d.name} {d.done}/{d.total} · {d.accuracy === null ? '—' : `${Math.round(d.accuracy * 100)}%`}</span>
        ))}
      </div>
      <h3>薄弱 TOP5</h3>
      {weak.length === 0 && <p className="m-muted">暂无薄弱数据，先刷一组题。</p>}
      {weak.map((w: any) => (
        <button key={w.slug} className="m-row" onClick={() => goQuiz('kp', w.slug)}>
          <span>{w.name}</span><span className="m-muted">掌握度 {Math.round(w.mastery * 100)}%</span>
        </button>
      ))}
      <h3>域内展开知识点</h3>
      {points.slice(0, 60).map((pt: any) => (
        <button key={pt.slug} className="m-row" onClick={() => goQuiz('kp', pt.slug)}>
          <span>{pt.name}{pt.retestDue ? ' · 待复测' : ''}</span>
          <span className="m-muted">{pt.done}/{pt.total} · {Math.round(pt.mastery * 100)}%</span>
        </button>
      ))}
    </section>
  );
}

// ------------------------------------------------------------------ 登录
function LoginView({
  initialServer, notice, onLogin,
}: {
  initialServer: string;
  notice: string;
  onLogin: (server: string, token: string, user: User) => Promise<void>;
}) {
  const [server, setServer] = useState(initialServer);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);
  const normalized = normalizeServerUrl(server);
  const isHttp = normalized.startsWith('http://');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const probe = new MobileApi(normalized, null);
      const health = await probe.health().catch(() => null);
      if (!health || health.app !== 'archlab') {
        throw new ApiError(0, 'bad_server', '该地址不是 ArchLab 服务器，或服务器未启动，请检查地址与端口。');
      }
      const res = await probe.request<{ user: User; token: string }>('/api/mobile/login', {
        method: 'POST',
        body: JSON.stringify({ username, password, deviceName: 'ArchLab Android' }),
      });
      await onLogin(normalized, res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请重试。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="m-login">
      <h1>ArchLab</h1>
      <p className="m-muted">架构师学习台 · 安卓刷题</p>
      <form onSubmit={submit}>
        <label>
          服务器地址
          <input
            value={server} onChange={(e) => setServer(e.target.value)}
            placeholder="如 http://192.168.1.10:8080 或 https://example.com"
            inputMode="url" autoCapitalize="none" required
          />
        </label>
        {isHttp && (
          <p className="m-warn">明文传输警告：HTTP 地址下密码与令牌以明文传输，仅建议局域网临时使用；正式使用请走 HTTPS。</p>
        )}
        <label>
          用户名
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" required />
        </label>
        <label>
          密码
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="m-error">{error}</p>}
        <button className="m-primary" type="submit" disabled={busy}>
          {busy ? '登录中…' : '登录'}
        </button>
        <p className="m-muted">账号由桌面端邀请创建，App 内不提供注册。</p>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ 今日
function TodayView({
  api, serverUrl, user, lowKey, goQuiz, goCards, goLesson, goContinue, onUnauthorized,
}: {
  api: MobileApi; serverUrl: string; user: User; lowKey: boolean;
  goQuiz: (kpSlug: string, kpName: string) => void;
  goCards: () => void; goLesson: () => void; goContinue: () => void;
  onUnauthorized: () => Promise<void>;
}) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [cached, setCached] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const [savedDash, savedSession] = await Promise.all([
        prefGet<Dashboard>(dashKey(serverUrl, user.username)),
        prefGet<QuizSession>(sessionKey(serverUrl, user.username)),
      ]);
      if (savedDash) { setData(savedDash); setCached(true); }
      setHasSession(!!savedSession && !savedSession.finished && savedSession.questions.length > 0);
      try {
        const fresh = await api.request<Dashboard>('/api/dashboard');
        setData(fresh);
        setCached(false);
        await prefSet(dashKey(serverUrl, user.username), fresh);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) await onUnauthorized();
        else if (!savedDash) setError(err instanceof Error ? err.message : '加载失败');
      }
    })();
  }, [api, serverUrl, user.username, onUnauthorized]);

  if (!data) return <p className="m-muted">{error || '加载中…'}</p>;
  return (
    <section>
      {cached && <p className="m-warn">离线缓存数据，联网后自动刷新。</p>}
      <div className="m-cards">
        <article><strong>{data.todayAttempts}</strong><span>今日已答</span></article>
        <article><strong>{data.todayCorrect}</strong><span>今日答对</span></article>
        <article><strong>{data.reviewDue}</strong><span>到期记忆卡</span></article>
      </div>
      {hasSession && (
        <button className="m-primary m-block" onClick={goContinue}>继续未完成的一轮</button>
      )}
      {data.todayFlow && (
        <div className="m-panel">
          <strong>今日防遗忘流程</strong>
          <p className="m-muted">{data.todayFlow.map((f) => `${f.done ? '✓' : '○'} ${f.title}（${f.count}）`).join(' → ')}</p>
          <button className="m-ghost m-block" onClick={goCards}>1 到期复习</button>
          <button className="m-ghost m-block" onClick={() => { sessionStorage.setItem('archlab-preset-mode', 'wrong'); goContinue(); }}>2 错题/薄弱回炉（预设错题攻坚）</button>
          <button className="m-ghost m-block" onClick={goLesson}>3 新精讲（直达精讲页）</button>
          <button className="m-ghost m-block" onClick={() => { sessionStorage.setItem('archlab-preset-mode', 'smart'); goContinue(); }}>4 混合复测（预设智能推荐）</button>
          {data.reviewDue > 0 && <p className="m-muted">到期复习未清零，建议先复习再学新内容（不硬锁）。</p>}
        </div>
      )}
      <button className="m-ghost m-block" onClick={goCards}>
        复习到期记忆卡（{data.reviewDue} 张）
      </button>
      <h2>薄弱知识点</h2>
      {data.weakPoints.length === 0 && <p className="m-muted">暂无数据，先刷一组题。</p>}
      {data.weakPoints.map((p) => (
        <button key={p.slug} className="m-row" onClick={() => goQuiz(p.slug, p.name)}>
          <span>{p.name}{' '}
            <span className={`m-freq m-freq-${p.frequencyTier ?? 'low'}`}>
              {p.frequencyTier === 'high' ? '高频' : p.frequencyTier === 'medium' ? '中频' : p.frequencyTier === 'hotspot' ? '热点' : '低频'}
            </span>{p.needsRetest ? ' 待复测' : ''}
          </span>
          <span className="m-muted">
            掌握度 {(p.decayedMastery ?? p.mastery) === null ? '—' : `${Math.round((p.decayedMastery ?? p.mastery)! * 100)}%`} · 已答 {p.attempts}
          </span>
        </button>
      ))}
      {!lowKey && (
        <>
          <h2>三科预估（只读）</h2>
          {data.prediction.subjects.map((s) => (
            <div key={s.subject} className="m-row static">
              <span>{s.label}</span>
              <span className="m-muted">
                {s.score === null
                  ? '样本不足，暂不预测'
                  : `${s.low}–${s.high} 分（点估计 ${s.score}，${s.confidenceLabel}）`}
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ 刷题

/** 自有下拉（与 PC 同风格，替代原生 select，触控 ≥48px）。 */
function MobileSelect({ value, options, onChange, ariaLabel }: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: Event) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('touchstart', onDoc);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('touchstart', onDoc);
    };
  }, [open ]);
  return (
    <div className="m-select-wrap" ref={wrapRef}>
      <button type="button" className="m-select-btn" aria-haspopup="listbox" aria-expanded={open}
        aria-label={ariaLabel} onClick={() => setOpen((v) => !v)}>
        <span>{selected?.label ?? value}</span><span aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul className="m-select-list" role="listbox" aria-label={ariaLabel}>
          {options.map((o) => (
            <li key={o.value}>
              <button type="button" role="option" aria-selected={o.value === value}
                className={o.value === value ? 'm-select-item selected' : 'm-select-item'}
                onClick={() => { onChange(o.value); setOpen(false); }}>
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function QuizView({
  api, serverUrl, user, onUnauthorized,
}: {
  api: MobileApi; serverUrl: string; user: User;
  onUnauthorized: () => Promise<void>;
}) {
  const [session, setSession] = useState<QuizSession | null>(null);
  const [mode, setMode] = useState<string>(() => sessionStorage.getItem('archlab-preset-mode') ?? 'mixed');
  const [overview, setOverview] = useState<any>(null);
  const [expandedDomain, setExpandedDomain] = useState('');
  useEffect(() => { api.request<any>('/api/quiz/overview').then(setOverview).catch(() => setOverview(null)); }, []);
  // 判分后重拉 overview，与 PC 同口径（#79 D2）：领域进度/薄弱 TOP5 不停留在进页快照。
  const refreshOverview = useCallback(() => {
    void api.request<any>('/api/quiz/overview').then(setOverview).catch(() => {});
  }, [api]);
  const [count, setCount] = useState(10);
  const [domainSlug, setDomainSlug] = useState('');
  const [domains, setDomains] = useState<{ slug: string; name: string; question_count: number }[]>([]);
  const [kp, setKp] = useState<{ kpSlug: string; kpName: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiText, setAiText] = useState('');
  const [aiMock, setAiMock] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('');
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState<number | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [diagramUrl, setDiagramUrl] = useState<string | null>(null);
  const startedAt = useRef(Date.now());
  const [quizMode, setQuizMode] = useState<'exam' | 'practice'>('exam');
  const [aiStatus, setAiStatus] = useState<{ configured: boolean; model: string | null; remainingToday: number | null } | null>(null);
  useEffect(() => {
    void api.request<{ quizMode: 'exam' | 'practice' }>('/api/preferences/quiz-mode')
      .then((d) => setQuizMode(d.quizMode)).catch(() => {});
    void api.request<typeof aiStatus>('/api/ai/status').then(setAiStatus).catch(() => {});
  }, [api]);
  const switchQuizMode = async (m: 'exam' | 'practice') => {
    setQuizMode(m);
    try { await api.request('/api/preferences/quiz-mode', { method: 'PUT', body: JSON.stringify({ quizMode: m }) }); } catch { /* 离线保留本地选择 */ }
  };

  const persist = useCallback(async (s: QuizSession | null) => {
    setSession(s);
    if (s) await prefSet(sessionKey(serverUrl, user.username), s);
    else await prefRemove(sessionKey(serverUrl, user.username));
  }, [serverUrl, user.username]);

  useEffect(() => {
    (async () => {
      const pending = sessionStorage.getItem('archlab-pending-kp');
      if (pending) {
        sessionStorage.removeItem('archlab-pending-kp');
        const parsed = JSON.parse(pending) as { kpSlug: string; kpName: string };
        setKp(parsed);
        setMode('variant');
      }
      const saved = await prefGet<QuizSession>(sessionKey(serverUrl, user.username));
      if (saved && saved.questions.length > 0 && !pending) setSession(saved);
      try {
        const data = await api.request<{ domains: typeof domains }>('/api/domains');
        setDomains(data.domains);
      } catch { /* 离线时知识域列表为空，组卷会明确提示需联网 */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const w = window as unknown as { __archlabCloseDrawer?: () => boolean };
    w.__archlabCloseDrawer = () => {
      if (cardOpen) { setCardOpen(false); return true; }
      return false;
    };
    return () => { w.__archlabCloseDrawer = undefined; };
  }, [cardOpen]);
  const question = session?.questions[session.index];
  const result = question ? session?.results[question.id] : undefined;
  const selected = question ? (session?.selected[question.id] ?? []) : [];

  useEffect(() => {
    setAiText('');
    setAiMock(false);
    setFlagOpen(false);
    setFlagReason('');
    startedAt.current = Date.now();
    let revoked: string | null = null;
    if (question?.imageRef) {
      api.diagramUrl(question.imageRef)
        .then((url) => { revoked = url; setDiagramUrl(url); })
        .catch(() => setDiagramUrl(null));
    } else {
      setDiagramUrl(null);
    }
    return () => { if (revoked) URL.revokeObjectURL(revoked); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question?.id]);

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      const params = new URLSearchParams({ mode, count: String(count) });
      if (mode === 'domain' && domainSlug) params.set('domainSlug', domainSlug);
      if ((mode === 'variant' || mode === 'kp') && kp) params.set('kpSlug', kp.kpSlug);
      const data = await api.request<{ questions: QuizQuestion[] }>(`/api/quiz/session?${params}`);
      if (data.questions.length === 0) {
        setError('该模式下暂无可组卷题目（待审核/存疑题不进组卷）。');
        return;
      }
      await persist({
        mode, count, domainSlug,
        kpSlug: kp?.kpSlug ?? null, kpName: kp?.kpName ?? null,
        questions: data.questions, index: 0, selected: {}, results: {}, clientIds: {},
        finished: false, quizMode, batchClientId: newClientId(), submitted: false,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await onUnauthorized();
      else setError(err instanceof ApiError && err.code === 'network'
        ? '组卷需联网，请检查网络后重试。'
        : err instanceof Error ? err.message : '组卷失败');
    } finally {
      setBusy(false);
    }
  };

  const choose = async (letter: string) => {
    if (!session || !question || (result && (session.quizMode ?? quizMode) !== 'exam') || session.submitted) return;
    const multi = question.qtype === 'multiple';
    const nextSelected = multi
      ? (selected.includes(letter) ? selected.filter((x) => x !== letter) : [...selected, letter])
      : [letter];
    const exam = (session.quizMode ?? quizMode) === 'exam' && !session.submitted;
    await persist({
      ...session,
      selected: { ...session.selected, [question.id]: nextSelected },
      index: exam && question.qtype !== 'multiple'
        ? Math.min(session.index + 1, session.questions.length - 1) : session.index,
    });
  };
  const submitBatch = async (confirmed = false) => {
    if (!session) return;
    const answered = session.questions.filter((q) => (session.selected[q.id]?.length ?? 0) > 0).length;
    const unanswered = session.questions.length - answered;
    if (unanswered > 0 && !confirmed) { setConfirmSubmit(unanswered); return; }
    setConfirmSubmit(null);
    setBusy(true); setError('');
    try {
      const res = await api.request<{ results: (AnswerResult & { questionId: number })[] }>(
        '/api/quiz/batch', { method: 'POST', body: JSON.stringify({
          clientId: session.batchClientId ?? newClientId(),
          answers: session.questions.map((q) => ({ questionId: q.id, selected: session.selected[q.id] ?? [] })),
        }) });
      await persist({
        ...session, submitted: true, index: 0,
        results: Object.fromEntries(res.results.map((r) => [r.questionId, r])),
      });
      refreshOverview();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await onUnauthorized();
      else setError('交卷失败，答案已保存在本机；联网后重试交卷，不会重复计数。');
    } finally { setBusy(false); }
  };

  const submit = async () => {
    if (!session || !question || selected.length === 0 || result) return;
    setBusy(true);
    setError('');
    const clientId = session.clientIds[question.id] ?? newClientId();
    const withClient = { ...session, clientIds: { ...session.clientIds, [question.id]: clientId } };
    await persist(withClient);
    try {
      const res = await api.request<AnswerResult>('/api/quiz/answer', {
        method: 'POST',
        body: JSON.stringify({
          questionId: question.id, selected,
          durationMs: Date.now() - startedAt.current,
          source: session.mode === 'variant' ? 'variant'
            : session.mode === 'wrong' ? 'wrong'
            : session.mode === 'bookmark' ? 'bookmark' : 'practice',
          clientId,
        }),
      });
      await persist({ ...withClient, results: { ...withClient.results, [question.id]: res } });
      refreshOverview();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await onUnauthorized();
      else setError('提交失败，已停留在当前题；联网后点“重试提交”，不会重复计数。');
    } finally {
      setBusy(false);
    }
  };

  const next = async () => {
    if (!session) return;
    const index = session.index + 1;
    await persist({ ...session, index, finished: index >= session.questions.length });
  };

  const setBookmark = async () => {
    if (!session || !question) return;
    const target = !question.bookmarked;
    try {
      const res = await api.request<{ bookmarked: boolean }>(
        `/api/questions/${question.id}/bookmark`,
        { method: 'PUT', body: JSON.stringify({ bookmarked: target }) },
      );
      await persist({
        ...session,
        questions: session.questions.map((q) =>
          q.id === question.id ? { ...q, bookmarked: res.bookmarked } : q),
      });
    } catch {
      setError('收藏失败，请联网后重试。');
    }
  };

  const flag = async () => {
    if (!session || !question) return;
    try {
      await api.request(`/api/questions/${question.id}/flag`, {
        method: 'POST', body: JSON.stringify({ reason: flagReason }),
      });
      await persist({
        ...session,
        questions: session.questions.map((q) =>
          q.id === question.id ? { ...q, flagged: true } : q),
      });
      setFlagOpen(false);
    } catch {
      setError('存疑提交失败，请联网后重试。');
    }
  };

  const aiCall = async (kind: 'explain' | 'error-tags') => {
    if (!question) return;
    setBusy(true);
    try {
      const res = await api.request<{ mock: boolean; text: string; tags?: string[] }>(
        `/api/ai/${kind}`,
        { method: 'POST', body: JSON.stringify({ questionId: question.id }) },
      );
      setAiMock(res.mock);
      setAiText(res.tags?.length ? `错因标签：${res.tags.join('、')}。${res.text}` : res.text);
    } catch (err) {
      setAiMock(false);
      setAiText(err instanceof Error ? err.message : 'AI 功能需联网或已达今日限额。');
    } finally {
      setBusy(false);
    }
  };

  if (!session || session.finished) {
    const done = session ? Object.keys(session.results).length : 0;
    const right = session ? Object.values(session.results).filter((r) => r.correct).length : 0;
    return (
      <section>
        {session?.finished && (
          <div className="m-panel">
            <h2>本轮小结</h2>
            <p>共 {done} 题，答对 {right} 题。答错的题已进入记忆卡复习队列。</p>
          </div>
        )}
        <h2>开始刷题</h2>
        {kp && mode === 'variant' && <p className="m-muted">知识点：{kp.kpName}（变式题）</p>}
        <div className="m-chiprow">
          {MODES.map((m) => (
            <button
              key={m.value}
              className={mode === m.value ? 'm-chip active' : 'm-chip'}
              onClick={() => setMode(m.value)}
            >
              {m.label}
            </button>
          ))}
        </div>
{overview && (
          <div aria-label="刷题页领域进度横滑条与薄弱TOP5">
            <div style={{ display: 'flex', overflowX: 'auto', gap: 8 }}>
              {(overview.domains ?? []).map((d: any) => (
                <button key={d.slug} className="m-chip" aria-expanded={expandedDomain === d.slug}
                  onClick={() => setExpandedDomain(expandedDomain === d.slug ? '' : d.slug)}>
                  {d.name} {d.done}/{d.total} · {d.accuracy === null ? '—' : `${Math.round(d.accuracy * 100)}%`}
                </button>
              ))}
            </div>
            {expandedDomain && (overview.points ?? []).filter((pt: any) => pt.domainSlug === expandedDomain).map((pt: any) => (
              <button key={pt.slug} className="m-row" onClick={() => { sessionStorage.setItem('archlab-pending-kp', JSON.stringify({ kpSlug: pt.slug, kpName: pt.name })); setMode('kp'); }}>
                <span>{pt.name}{pt.retestDue ? ' · 待复测' : ''}</span>
                <span className="m-muted">{pt.done}/{pt.total} · 掌握度 {Math.round(pt.mastery * 100)}%</span>
              </button>
            ))}
            <strong>薄弱 TOP5</strong>
            {(overview.weakTop5 ?? []).map((w: any) => (
              <button key={w.slug} className="m-row" onClick={() => { sessionStorage.setItem('archlab-pending-kp', JSON.stringify({ kpSlug: w.slug, kpName: w.name })); setMode('kp'); }}>
                <span>{w.name}</span><span className="m-muted">{Math.round(w.mastery * 100)}%</span>
              </button>
            ))}
          </div>
        )}
        {mode === 'domain' && (
          <MobileSelect value={domainSlug} ariaLabel="知识域" onChange={setDomainSlug}
            options={[{ value: '', label: '全部知识域' },
              ...domains.map((d) => ({ value: d.slug, label: `${d.name}（${d.question_count} 题）` }))]} />
        )}
        {mode === 'variant' && !kp && (
          <p className="m-muted">从今日页点击薄弱知识点进入该知识点变式；未选择时出全部变式题。</p>
        )}
        <div className="m-chiprow">
          <button className={quizMode === 'exam' ? 'm-chip active' : 'm-chip'} onClick={() => void switchQuizMode('exam')}>考试模式（整组交卷）</button>
          <button className={quizMode === 'practice' ? 'm-chip active' : 'm-chip'} onClick={() => void switchQuizMode('practice')}>练习模式（逐题反馈）</button>
        </div>
        <p className="m-muted">AI：{aiStatus?.configured ? `已接入 ${aiStatus.model ?? ''}（今日剩余 ${aiStatus.remainingToday ?? '不限'}）` : '演示模式 · 未接入模型，请在桌面端 AI 设置配置'}</p>
        <div className="m-chiprow">
          {[5, 10, 20].map((n) => (
            <button key={n} className={count === n ? 'm-chip active' : 'm-chip'} onClick={() => setCount(n)}>
              {n} 题
            </button>
          ))}
        </div>
        {error && <p className="m-error">{error}</p>}
        <button className="m-primary m-block" disabled={busy} onClick={() => void start()}>
          {busy ? '组卷中…' : session?.finished ? '再来一组' : '开始'}
        </button>
      </section>
    );
  }

  if (!question) return <p className="m-muted">加载中…</p>;
  const doneCount = Object.keys(session.results).length;
  const examMode = (session.quizMode ?? quizMode) === 'exam';
  const answeredCount = session.questions.filter((q) => (session.selected[q.id]?.length ?? 0) > 0).length;
  const shownResult = examMode && !session.submitted ? undefined : result;
  return (
    <section>
      {confirmSubmit !== null && (
        <div className="m-modal-backdrop" onClick={() => setConfirmSubmit(null)}>
          <div className="m-modal-card" role="alertdialog" aria-modal="true" aria-label="确认交卷" onClick={(e) => e.stopPropagation()}>
            <h3>确认交卷</h3>
            <p>还有 {confirmSubmit} 题未答。交卷后不可修改，未答题目不计分，将揭示全部解析。</p>
            <div className="m-row">
              <button className="m-ghost" onClick={() => setConfirmSubmit(null)}>取消</button>
              <button className="m-primary" onClick={() => void submitBatch(true)}>交卷</button>
            </div>
          </div>
        </div>
      )}
      <div className="m-meta">
        <span className={question.badge.unverified ? 'm-badge warn' : 'm-badge'}>{question.badge.text}</span>
        <span className="m-muted">{session.index + 1} / {session.questions.length} · 已答 {doneCount}</span>
      </div>
      <div className="m-actions">
        <button className="m-ghost" onClick={() => void setBookmark()}>
          {question.bookmarked ? '★ 已收藏' : '☆ 收藏'}
        </button>
        <button className="m-ghost" disabled={question.flagged} onClick={() => setFlagOpen((v) => !v)}>
          {question.flagged ? '已标记存疑' : '答案存疑'}
        </button>
        <button className="m-ghost" onClick={() => void persist(null)}>放弃本轮</button>
      </div>
      {flagOpen && !question.flagged && (
        <div className="m-panel">
          <textarea
            value={flagReason} onChange={(e) => setFlagReason(e.target.value)}
            placeholder="存疑原因（答案/解析可能有误之处）" rows={3}
          />
          <button className="m-primary m-block" onClick={() => void flag()}>提交存疑（该题将退出组卷）</button>
        </div>
      )}
      <h2 className="m-stem">{question.stem}</h2>
      {question.qtype === 'multiple' && <p className="m-muted">多选题，可选多个。</p>}
      {diagramUrl && (
        <button className="m-diagram" onClick={() => setZoomUrl(diagramUrl)}>
          <img src={diagramUrl} alt="题目配图（点击放大）" />
        </button>
      )}
      {zoomUrl && (
        <div className="m-zoom" onClick={() => setZoomUrl(null)}>
          <img src={zoomUrl} alt="题目配图放大" />
        </div>
      )}
      <div className="m-options">
        {question.options.map((option, i) => {
          const letter = String.fromCharCode(65 + i);
          const isSelected = selected.includes(letter);
          const isAnswer = shownResult?.answer.includes(letter);
          const cls = shownResult
            ? isAnswer ? 'm-option correct' : isSelected ? 'm-option wrong' : 'm-option'
            : isSelected ? 'm-option selected' : 'm-option';
          return (
            <button key={letter} className={cls} disabled={examMode ? !!session.submitted : !!result} onClick={() => void choose(letter)}>
              <strong>{letter}.</strong> {option}
            </button>
          );
        })}
      </div>
      {error && <p className="m-error">{error}</p>}
      {examMode && !session.submitted ? (
        <div>
          <p className="m-muted">已答 {answeredCount} · 未答 {session.questions.length - answeredCount}。交卷前不显示对错，可翻回改答案，AI 解析交卷后可用。</p>
          <div className="m-actions">
            <button className="m-ghost" disabled={session.index === 0}
              onClick={() => void persist({ ...session, index: session.index - 1 })}>上一题</button>
            <button className="m-ghost" disabled={session.index >= session.questions.length - 1}
              onClick={() => void persist({ ...session, index: session.index + 1 })}>下一题</button>
          </div>
          <button className="m-primary m-block" disabled={busy} onClick={() => void submitBatch()}>
            {busy ? '交卷中…' : error ? '重试交卷' : `交卷（已答 ${answeredCount}/${session.questions.length}）`}
          </button>
        </div>
      ) : examMode && session.submitted && !result ? (
        <div className="m-result"><p>本题未答。</p>
          <div className="m-actions">
            <button className="m-ghost" disabled={session.index === 0} onClick={() => void persist({ ...session, index: session.index - 1 })}>上一题</button>
            <button className="m-ghost" disabled={session.index >= session.questions.length - 1} onClick={() => void persist({ ...session, index: session.index + 1 })}>下一题</button>
            <button className="m-primary" onClick={() => void persist({ ...session, finished: true })}>查看小结</button>
          </div>
        </div>
      ) : !result ? (
        <button className="m-primary m-block" disabled={busy || selected.length === 0} onClick={() => void submit()}>
          {busy ? '提交中…' : error ? '重试提交' : '提交答案'}
        </button>
      ) : (
        <div className={result.correct ? 'm-result ok' : 'm-result bad'}>
          <p>
            {result.correct ? '答对了。' : `答错了，正确答案 ${result.answer.join('、')}。`}
            {result.queuedForReview && ' 已加入记忆卡复习队列。'}
          </p>
          {result.structured ? (
            <div>
              {result.structured.point && <p><strong>考点：</strong>{result.structured.point}</p>}
              <p><strong>原理：</strong>{result.structured.principle}</p>
              {result.structured.wrongWhy.length > 0 && <p><strong>逐项错因：</strong>{result.structured.wrongWhy.join('；')}</p>}
              {result.structured.confusion && <p><strong>易混点：</strong>{result.structured.confusion}</p>}
            </div>
          ) : <p>{result.explanation}</p>}
          {result.sourceNote && (
            <p className="m-muted">
              {result.sourceNote.includes('AI 辅助待审核') && <span className="m-badge warn">解析 AI 辅助待审核</span>}{' '}
              来源：{result.sourceNote}
            </p>
          )}
          <div className="m-actions">
            <button className="m-ghost" disabled={busy} onClick={() => void aiCall('explain')}>AI 解析</button>
            {!result.correct && (
              <button className="m-ghost" disabled={busy} onClick={() => void aiCall('error-tags')}>AI 错因</button>
            )}
          </div>
          {aiText && (
            <div className={aiMock ? 'm-panel ai-mock' : 'm-panel'}>
              {aiMock && <span className="m-badge warn">演示数据 · 未接入模型（Mock）</span>}
              <pre className="m-ai">{aiText}</pre>
            </div>
          )}
          {examMode ? (
            <div className="m-actions">
              <button className="m-ghost" disabled={session.index === 0} onClick={() => void persist({ ...session, index: session.index - 1 })}>上一题</button>
              <button className="m-ghost" disabled={session.index >= session.questions.length - 1} onClick={() => void persist({ ...session, index: session.index + 1 })}>下一题</button>
              <button className="m-primary" onClick={() => void persist({ ...session, finished: true })}>查看小结</button>
            </div>
          ) : (
            <button className="m-primary m-block" onClick={() => void next()}>
              {session.index + 1 >= session.questions.length ? '查看小结' : '下一题'}
            </button>
          )}
        </div>
      )}
      <div className="m-answer-bar">
        <span>已答 {answeredCount}/{session.questions.length}</span>
        <div className="m-answer-progress"><span style={{ width: `${(answeredCount / session.questions.length) * 100}%` }} /></div>
        <button className="m-ghost" onClick={() => setCardOpen(true)}>答题卡</button>
      </div>
      {cardOpen && (
        <div className="m-drawer-backdrop" onClick={() => setCardOpen(false)}>
          <div className="m-drawer" role="dialog" aria-modal="true" aria-label="答题卡"
            onClick={(e) => e.stopPropagation()}>
            <div className="m-row">
              <strong>答题卡</strong>
              <span className="m-muted">已答 {answeredCount}/{session.questions.length}</span>
              <button className="m-ghost" onClick={() => setCardOpen(false)}>关闭</button>
            </div>
            <div className="m-answer-grid">
              {session.questions.map((q, i) => {
                const r = session.results[q.id];
                const done = (session.selected[q.id]?.length ?? 0) > 0;
                const state = examMode && !session.submitted
                  ? (done ? 'answered' : 'unanswered')
                  : r ? (r.correct ? 'correct' : 'wrong') : done && session.submitted ? 'wrong' : 'unanswered';
                const label = state === 'answered' ? '已答' : state === 'correct' ? '答对' : state === 'wrong' ? '答错' : '未答';
                return (
                  <button key={q.id} type="button"
                    className={`m-answer-cell ${state}${i === session.index ? ' current' : ''}`}
                    aria-label={`第 ${i + 1} 题，${label}${q.bookmarked ? '，已收藏' : ''}`}
                    aria-current={i === session.index ? 'true' : undefined}
                    onClick={() => { void persist({ ...session, index: i }); setCardOpen(false); }}>
                    {i + 1}
                    {(state === 'answered' || state === 'correct') && <span className="m-answer-mark">✓</span>}
                    {state === 'wrong' && <span className="m-answer-mark">✗</span>}
                    {q.bookmarked && <span className="m-answer-bookmark">★</span>}
                  </button>
                );
              })}
            </div>
            <p className="m-muted">未答 · 已答✓ · 答对 · 答错✗ · ★收藏</p>
            {examMode && !session.submitted && (
              <button className="m-primary m-block" disabled={busy}
                onClick={() => { setCardOpen(false); void submitBatch(); }}>
                交卷（已答 {answeredCount}/{session.questions.length}）
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ 记忆卡
function CardsView({ api, onUnauthorized }: { api: MobileApi; onUnauthorized: () => Promise<void> }) {
  const [cards, setCards] = useState<ReviewCard[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const clientIds = useRef<Record<number, string>>({});

  const refresh = useCallback(async () => {
    try {
      const data = await api.request<{ cards: ReviewCard[] }>('/api/cards/due?limit=100');
      setCards(data.cards);
      setIndex(0);
      setRevealed(false);
      setError('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await onUnauthorized();
      else setError('记忆卡需联网加载，请检查网络后重试。');
    }
  }, [api, onUnauthorized]);

  useEffect(() => { void refresh(); }, [refresh]);

  const card = cards[index];
  const grade = async (g: number) => {
    if (!card) return;
    setBusy(true);
    const clientId = clientIds.current[card.id] ?? newClientId();
    clientIds.current[card.id] = clientId;
    try {
      const res = await api.request<{ intervalDays: number }>(`/api/cards/${card.id}/review`, {
        method: 'POST', body: JSON.stringify({ grade: g, clientId }),
      });
      setMsg(`已排期：${res.intervalDays} 天后再复习。剩余 ${cards.length - index - 1} 张。`);
      setIndex((i) => i + 1);
      setRevealed(false);
      setError('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await onUnauthorized();
      else setError('评分提交失败，停留在当前卡；联网后重试不会重复推进排期。');
    } finally {
      setBusy(false);
    }
  };

  if (error && cards.length === 0) {
    return (
      <section>
        <p className="m-error">{error}</p>
        <button className="m-primary m-block" onClick={() => void refresh()}>重试</button>
      </section>
    );
  }
  if (!card) {
    return (
      <section className="m-panel">
        <h2>到期队列已清空</h2>
        <p>答错的题和学过的精讲卡会按 SM-2 排期回到这里。</p>
        {msg && <p className="m-muted">{msg}</p>}
      </section>
    );
  }
  return (
    <section>
      <p className="m-muted">剩余 {cards.length - index} 张 · 第 {index + 1} / {cards.length} 张</p>
      {msg && <p className="m-hint">{msg}</p>}
      {error && <p className="m-error">{error}</p>}
      <article className="m-panel">
        <p className="m-muted">
          来源：{card.source === 'wrong' ? '错题' : card.source === 'lesson' ? '精讲' : '手动'}
          {' · '}已复习 {card.repetitions} 次 · 遗忘 {card.lapses} 次
        </p>
        <pre className="m-card-text">{card.front}</pre>
        {revealed ? (
          <>
            <pre className="m-card-text back">{card.back}</pre>
            <div className="m-grade-row">
              <button disabled={busy} onClick={() => void grade(1)}>忘了</button>
              <button disabled={busy} onClick={() => void grade(3)}>模糊</button>
              <button disabled={busy} onClick={() => void grade(4)}>记得</button>
              <button disabled={busy} onClick={() => void grade(5)}>熟练</button>
            </div>
          </>
        ) : (
          <button className="m-primary m-block" onClick={() => setRevealed(true)}>翻卡看答案</button>
        )}
      </article>
    </section>
  );
}

function ChangePassword({ api, must }: { api: MobileApi; must: boolean }) {
  const [form, setForm] = useState({ oldPassword: '', newPassword: '' });
  const [msg, setMsg] = useState('');
  const submit = async () => {
    try {
      await api.request('/api/auth/change-password', { method: 'POST', body: JSON.stringify(form) });
      setMsg('密码已修改，其他设备会话与移动令牌已失效（本机需重新登录时按提示操作）。');
      setForm({ oldPassword: '', newPassword: '' });
    } catch (err) { setMsg(err instanceof Error ? err.message : '修改失败'); }
  };
  return (
    <div className="m-panel">
      <strong>改密码</strong>
      {must && <p className="m-error">当前为临时密码，必须先修改密码后继续使用。</p>}
      <label>旧密码<input type="password" value={form.oldPassword} onChange={(e) => setForm({ ...form, oldPassword: e.target.value })} /></label>
      <label>新密码（至少 8 位）<input type="password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} /></label>
      <button className="m-primary m-block" disabled={form.newPassword.length < 8} onClick={() => void submit()}>修改密码</button>
      {msg && <p className="m-muted">{msg}</p>}
    </div>
  );
}
function ProfileSummary({ api, user, lowKey }: { api: MobileApi; user: User; lowKey: boolean }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [ai, setAi] = useState<{ configured: boolean; model: string | null; remainingToday: number | null } | null>(null);
  useEffect(() => {
    void api.request<Dashboard>('/api/dashboard').then(setData).catch(() => {});
    void api.request<typeof ai>('/api/ai/status').then(setAi).catch(() => {});
  }, [api]);
  return (
    <div className="m-panel">
      <p><strong>{user.displayName || user.username}</strong> · {user.role === 'admin' ? '管理员' : '成员'}</p>
      {data && <p className="m-muted">
        距考试 {data.daysToExam ?? '未设置'} 天 · 累计答题 {data.attemptsTotal ?? 0} ·
        正确率 {data.accuracy == null ? '—' : `${Math.round(data.accuracy * 100)}%`} ·
        精讲 {data.lessonsStudied ?? 0}/{data.totalLessons ?? 0} · 到期复习 {data.reviewDue}
      </p>}
      {!lowKey && data?.prediction.subjects.map((sub) => (
        <p key={sub.subject} className="m-muted">{sub.label}预估：{sub.score === null ? '样本不足' : `${sub.low}–${sub.high} 分（点估计 ${sub.score}）`}</p>
      ))}
      <p className="m-muted">AI（只读）：{ai?.configured ? `已接入 ${ai.model ?? ''}，今日剩余 ${ai.remainingToday ?? '不限'}` : '演示模式 · 未接入模型，请在桌面端配置'}</p>
    </div>
  );
}

// ------------------------------------------------------------------ 设置/关于
function SettingsView({
  api, serverUrl, user, lowKey, onLowKey, theme, onTheme, onLogout, onServerChange,
}: {
  api: MobileApi; serverUrl: string; user: User;
  lowKey: boolean; onLowKey: (v: boolean) => void;
  theme: ThemePref; onTheme: (v: ThemePref) => void;
  onLogout: () => Promise<void>;
  onServerChange: (server: string) => Promise<void>;
}) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [server, setServer] = useState(serverUrl);
  const [msg, setMsg] = useState('');

  const refreshDevices = useCallback(async () => {
    try {
      const data = await api.request<{ devices: Device[] }>('/api/mobile/devices');
      setDevices(data.devices);
    } catch {
      setMsg('设备列表需联网加载。');
    }
  }, [api]);

  useEffect(() => { void refreshDevices(); }, [refreshDevices]);

  return (
    <section>
      <h2>我的</h2>
      <ProfileSummary api={api} user={user} lowKey={lowKey} />
      <ChangePassword api={api} must={!!user.mustChangePassword} />
      <h2>设置</h2>
      <div className="m-row static"><span>账号</span><span className="m-muted">{user.username}</span></div>
      <div className="m-row static"><span>服务器</span><span className="m-muted">{serverUrl}</span></div>
      {serverUrl.startsWith('http://') && (
        <p className="m-warn">当前为 HTTP 明文传输，仅建议局域网临时使用；正式使用请切换 HTTPS。</p>
      )}
      <label>
        更换服务器地址（需重新登录）
        <input value={server} onChange={(e) => setServer(e.target.value)} inputMode="url" autoCapitalize="none" />
      </label>
      <button
        className="m-ghost m-block"
        onClick={() => void onServerChange(normalizeServerUrl(server))}
      >
        保存并重新登录
      </button>

      <h2>外观</h2>
      <div className="m-chiprow">
        {([['light', '浅色'], ['dark', '深色'], ['system', '跟随系统']] as [ThemePref, string][]).map(
          ([v, label]) => (
            <button key={v} className={theme === v ? 'm-chip active' : 'm-chip'} onClick={() => onTheme(v)}>
              {label}
            </button>
          ),
        )}
      </div>
      <button className="m-row" onClick={() => onLowKey(!lowKey)}>
        <span>低调模式（隐藏成就与预估分，标题中性化）</span>
        <span className="m-muted">{lowKey ? '已开启' : '已关闭'}</span>
      </button>

      <h2>登录设备</h2>
      {msg && <p className="m-muted">{msg}</p>}
      {devices.map((d) => (
        <div key={d.id} className="m-row static">
          <span>
            {d.deviceName}{d.current ? '（本机）' : ''}
            <br />
            <span className="m-muted">
              {d.revokedAt ? '已吊销' : `有效至 ${d.expiresAt.slice(0, 10)}`}
            </span>
          </span>
          {!d.revokedAt && !d.current && (
            <button
              className="m-ghost"
              onClick={async () => {
                await api.request(`/api/mobile/devices/${d.id}`, { method: 'DELETE' });
                await refreshDevices();
              }}
            >
              吊销
            </button>
          )}
        </div>
      ))}

      <h2>关于</h2>
      <div className="m-panel">
        <p>ArchLab V{APP_VERSION} · 作者 lutao © 2026，保留所有权利。</p>
        <p>
          历年真题题库来自开源仓库 Zhang-986/ruankao-architect-practice，
          上游 derived from wujiaming88/awesome-ruankao，按 CC BY-SA 4.0
          （署名—相同方式共享）发布；真题版权归原出题方所有，仅供个人学习交流。
        </p>
        <p>
          第三方组件：Capacitor（MIT，Ionic）、React（MIT，Meta）等，
          完整声明见仓库 THIRD_PARTY_NOTICES.md。AI Key 只保存在服务端，
          本 App 不收集、不保存任何模型密钥。
        </p>
      </div>
      <button className="m-danger m-block" onClick={() => void onLogout()}>
        退出登录（吊销本机令牌并清除本地个人数据）
      </button>
    </section>
  );
}
