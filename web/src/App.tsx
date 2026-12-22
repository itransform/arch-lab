// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, pct } from './api.js';
import { CaseView, EssayView, PapersView, SimulationView } from './ExamViews.js';
import { BankView, ImportView, ProgressView, ReviewView, UsersView } from './AdminViews.js';
import { AiSettingsView, GrowthView, InsightView, PredictionCard, type Prediction } from './AiViews.js';
import { NavIcon, type IconName } from './icons.js';
import { useConfirm } from './ConfirmDialog.js';
import { Select } from './Select.js';
import { AnswerCard, type AnswerCardItem } from './AnswerCard.js';
import {
  decideDraftAction, dueStepNote, parsePlanBudget, planForBudget, shortfallNote,
  type PlanBudget, type PlanStepKey,
} from './todayPlan.js';
import {
  caseRecordLabel, recommendCases, recommendEssays,
  type CaseRecommendationInput, type EssayRecommendation,
} from './subjectPrep.js';

type ThemePref = 'light' | 'dark' | 'system';
const THEME_KEY = 'archlab-theme';
function loadThemePref(): ThemePref {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
}
function resolveTheme(pref: ThemePref): 'light' | 'dark' {
  if (pref !== 'system') return pref;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

interface User { id: number; username: string; displayName: string; role: 'admin' | 'member'; mustChangePassword?: boolean }
interface QuizQuestion {
  id: number; stem: string; options: string[]; kpSlug: string | null; kpName: string | null;
  imageRef: string | null; bookmarked: boolean; flagged: boolean;
  badge: { text: string; unverified: boolean };
}
interface Structured { point: string; principle: string; correctWhy: string; wrongWhy: string[]; confusion: string; variantHint: string }
interface AnswerResult { correct: boolean; answer: string[]; explanation: string; structured?: Structured; sourceNote?: string; queuedForReview: boolean }
function StructuredExplanation({ result }: { result: AnswerResult }) {
  const st = result.structured;
  if (!st) return <p>{result.explanation}</p>;
  return (
    <div className="structured-explanation">
      {st.point && <p className="explain-point"><strong>考点：</strong>{st.point}</p>}
      <p><strong>原理：</strong>{st.principle}</p>
      {st.correctWhy && <p className="explain-correct"><strong>正确答案为何成立：</strong>{st.correctWhy}</p>}
      {st.wrongWhy.length > 0 && <p className="explain-wrong"><strong>为什么错：</strong>{st.wrongWhy.join('；')}</p>}
      {st.confusion && <p className="explain-contrast"><strong>易混对比：</strong>{st.confusion}</p>}
      {st.variantHint && <p className="explain-memory"><strong>记忆点：</strong>{st.variantHint}</p>}
      {result.sourceNote && (
        <p className="muted">
          {result.sourceNote.includes('AI 辅助待审核') && <span className="badge warn">解析 AI 辅助待审核</span>}{' '}
          来源：{result.sourceNote}
        </p>
      )}
    </div>
  );
}
interface KnowledgePoint {
  slug: string; name: string; abbreviation: string; domainName: string; stage: number;
  examFrequency: number; frequencyLabel: string; essence: string; mastery: number | null;
  attempts: number; studied: boolean; questionCount: number; prerequisites: string[]; ready: boolean;
  frequencyTier?: string; needsRetest?: boolean; decayedMastery?: number | null; lastVerifiedAt?: string | null;
}
interface Lesson {
  slug: string; name: string; domainName: string; stage: number; title: string;
  definition: string; why: string; examFocus: string; pitfalls: string; mnemonic: string;
  diagramRef: string | null; diagramCaption: string; studyCount: number;
  sourceNote?: string; essayOutline?: string;
  prerequisites: { slug: string; name: string }[];
}
interface ReviewCard {
  id: number; front: string; back: string; source: string; kpSlug: string | null;
  intervalDays: number; repetitions: number; lapses: number;
}
interface Dashboard {
  examDate: string | null; daysToExam: number | null; attemptsTotal: number;
  accuracy: number | null; todayAttempts: number; reviewDue: number; approvedQuestions: number;
  lessonsStudied: number; totalLessons: number; averageMastery: number | null;
  weakPoints: KnowledgePoint[]; recommended: KnowledgePoint[];
  dailyTasks: { key: string; title: string; target: number; done: boolean; progress?: number; kpSlug?: string | null }[];
  todayFlow?: { key: string; title: string; count: number; done: boolean; kpSlug?: string | null }[]; retestDue?: number;
  trend: { day: string; total: number; correct: number }[];
  prediction: Prediction;
}
type View =
  | 'dashboard' | 'quiz' | 'knowledge' | 'cards' | 'simulation' | 'case' | 'essay' | 'papers'
  | 'insight' | 'growth' | 'bank' | 'import' | 'review' | 'aisettings' | 'progress' | 'about' | 'users'
  | 'wrongreview' | 'comprehensive' | 'casesubject' | 'essaysubject' | 'report' | 'settings';
/** 旧路由兼容：旧入口自动落到新位置对应分区。 */
const LEGACY_VIEW: Partial<Record<View, View>> = {
  cards: 'wrongreview', progress: 'report', growth: 'report',
  bank: 'settings', import: 'settings', review: 'settings',
  aisettings: 'settings', users: 'settings', about: 'settings',
};


const VIEW_ROUTE: Partial<Record<View, string>> = {
  dashboard: '#/today', quiz: '#/practice', knowledge: '#/lessons', wrongreview: '#/review',
  simulation: '#/exam', comprehensive: '#/subjects/general', casesubject: '#/subjects/case',
  essaysubject: '#/subjects/essay', papers: '#/past-exam', report: '#/report', settings: '#/settings/bank',
};
const ROUTE_VIEW: Record<string, View> = Object.fromEntries(
  Object.entries(VIEW_ROUTE).map(([v, r]) => [r, v as View]),
);
ROUTE_VIEW['#/settings/ai'] = 'settings';
ROUTE_VIEW['#/settings/users'] = 'settings';
function hashQuery(): URLSearchParams {
  const q = window.location.hash.split('?')[1] ?? '';
  return new URLSearchParams(q);
}
function viewFromHash(): View {
  const hash = window.location.hash.split('?')[0];
  if (hash.startsWith('#/lessons/')) return 'knowledge';
  const legacy: Record<string, View> = { '#dashboard': 'dashboard', '#quiz': 'quiz', '#knowledge': 'knowledge' };
  return ROUTE_VIEW[hash] ?? legacy[hash] ?? 'dashboard';
}

const ERROR_CATEGORIES = ['概念不清', '原理混淆', '计算失误', '审题遗漏', '记忆遗忘', '蒙对存疑'];
function ErrorCategoryPicker({ questionId }: { questionId: number }) {
  const [picked, setPicked] = useState('');
  const pick = async (category: string) => {
    setPicked(category);
    await api(`/api/questions/${questionId}/error-category`, {
      method: 'PUT', body: JSON.stringify({ category }),
    }).catch(() => {});
  };
  return (
    <div className="toolbar" aria-label="错因分类（可选）">
      <span className="muted">错因（可选，可跳过）：</span>
      {ERROR_CATEGORIES.map((c) => (
        <button key={c} className={picked === c ? 'small' : 'ghost small'} onClick={() => void pick(c)}>{c}</button>
      ))}
      {picked && <span className="muted">已记为{picked}</span>}
    </div>
  );
}
function ErrorCategoryPanel({ go }: { go: (v: View, kp?: string, modePreset?: string) => void }) {
  const [cats, setCats] = useState<{ category: string; count: number }[]>([]);
  const [filter, setFilter] = useState('全部');
  useEffect(() => {
    void api<{ errorCategories?: { category: string; count: number }[] }>('/api/quiz/overview')
      .then((d) => setCats(d.errorCategories ?? [])).catch(() => setCats([]));
  }, []);
  const total = cats.reduce((s, c) => s + c.count, 0);
  const shown = filter === '全部' ? cats : cats.filter((c) => c.category === filter);
  const advice: Record<string, string> = {
    概念不清: '回精讲补定义', 原理混淆: '做易混对比变式', 计算失误: '限时计算专项',
    审题遗漏: '圈关键词再答', 记忆遗忘: '进记忆卡间隔复习', 蒙对存疑: '变式复测验证', 未分类: '先标错因再回炉',
  };
  return (
    <div className="panel">
      <h3>错因分布（样本 {total} 道错题）</h3>
      <div className="toolbar" role="group" aria-label="按错因筛选">
        {['全部', ...ERROR_CATEGORIES, '未分类'].map((c) => (
          <button key={c} className={filter === c ? 'small' : 'ghost small'} onClick={() => setFilter(c)}>{c}</button>
        ))}
      </div>
      <ul className="tasks">
        {shown.map((c) => (
          <li key={c.category}>
            <span>{c.category}：{c.count} 道{total > 0 ? `（${Math.round((c.count / total) * 100)}%）` : ''} · {advice[c.category] ?? ''}</span>
            {c.count > 0 && <button className="ghost small" onClick={() => go('quiz', undefined, 'wrong')}>针对性回炉</button>}
          </li>
        ))}
      </ul>
      {total === 0 && <p className="muted">暂无错题样本，答错后可标错因，这里按分布回炉。</p>}
    </div>
  );
}

function QuizView({ initialKp, initialMode, focus, username, planBudget: planBudgetProp, go }: {
  initialKp: string | null; initialMode?: string; focus: boolean; username: string;
  planBudget?: PlanBudget | null; go: (v: View, kp?: string, modePreset?: string, planBudget?: PlanBudget) => void;
}) {
  const { confirm, dialog } = useConfirm();
  const draftKey = `archlab-quiz-draft:${username}`;
  // #111：今日计划由显式参数（prop/URL plan=）传递题量与步骤，不读自主刷题偏好。
  const [planBudget, setPlanBudget] = useState<PlanBudget | null>(
    planBudgetProp ?? parsePlanBudget(hashQuery().get('plan')));
  const plan = planBudget ? planForBudget(planBudget) : null;
  const planStateKey = `archlab-today-plan:${username}`;
  const [completedSteps, setCompletedSteps] = useState<PlanStepKey[]>([]);
  const [planStartedAt, setPlanStartedAt] = useState<number | null>(null);
  const [planNote, setPlanNote] = useState('');
  const [draftPrompt, setDraftPrompt] = useState<{ count: number; kind: 'draft' | 'result' } | null>(null);
  const pendingRestore = useRef<{ kind: 'draft' | 'result'; data: Record<string, unknown> } | null>(null);
  const savePlanState = useCallback((budget: PlanBudget, steps: PlanStepKey[], startedAt: number | null) => {
    localStorage.setItem(planStateKey, JSON.stringify({
      budget, steps, startedAt, day: new Date().toDateString(),
    }));
  }, [planStateKey]);
  const markStep = useCallback((key: PlanStepKey) => {
    setCompletedSteps((prev) => {
      const next = prev.includes(key) ? prev : [...prev, key];
      if (planBudget) savePlanState(planBudget, next, planStartedAt);
      return next;
    });
  }, [planBudget, planStartedAt, savePlanState]);
  const [mode, setModeState] = useState(plan ? 'smart' : initialMode ?? hashQuery().get('mode') ?? (initialKp ? 'kp' : 'mixed'));
  const setMode = (m: string) => {
    setModeState(m);
    window.location.hash = planBudget ? `#/practice?mode=${m}&plan=${planBudget}` : `#/practice?mode=${m}`;
  };
  const [domainSlug, setDomainSlug] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [quizCount, setQuizCount] = useState(() => plan ? String(plan.count) : localStorage.getItem('archlab-session-count') ?? '10');
  const [expandedDomain, setExpandedDomain] = useState('');
  const [domains, setDomains] = useState<{ slug: string; name: string; question_count: number }[]>([]);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [practiceResults, setPracticeResults] = useState<Record<number, AnswerResult>>({});
  const [practiceSelected, setPracticeSelected] = useState<Record<number, string[]>>({});
  const [overview, setOverview] = useState<{
    domains: { slug: string; name: string; total: number; done: number; accuracy: number | null; attempts?: number }[];
    weakTop5: { slug: string; name: string; mastery: number; attempts?: number }[];
    points?: { slug: string; name: string; domainSlug: string; total: number; done: number; mastery: number; retestDue: number }[];
    reviewPriority: { dueCards: number; wrongQuestions: number };
  } | null>(null);
  useEffect(() => {
    api<typeof overview>('/api/quiz/overview').then(setOverview).catch(() => setOverview(null));
  }, []);
  // 判分后重拉 overview：右侧复习优先级/领域进度/薄弱 TOP5 与落账同步，
  // 避免练习逐题判分后停留在进页快照（#79 D2）。失败保留旧值，不清空面板。
  const refreshOverview = useCallback(() => {
    void api<typeof overview>('/api/quiz/overview').then(setOverview).catch(() => {});
  }, []);
  const [score, setScore] = useState({ right: 0, done: 0 });
  const [error, setError] = useState('');
  const [aiText, setAiText] = useState('');
  const [aiMock, setAiMock] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const startedAt = useRef(Date.now());
  const [quizMode, setQuizMode] = useState<'exam' | 'practice'>('exam');
  const [answers, setAnswers] = useState<Record<number, string[]>>({});
  const [batch, setBatch] = useState<{ correctCount: number; total: number; results: (AnswerResult & { questionId: number })[] } | null>(null);
  const [aiStatus, setAiStatus] = useState<{ configured: boolean; model: string | null; remainingToday: number | null } | null>(null);
  const batchClientId = useRef('');
  useEffect(() => {
    void api<{ quizMode: 'exam' | 'practice' }>('/api/preferences/quiz-mode').then((d) => { if (!localStorage.getItem(draftKey)) setQuizMode(d.quizMode); }).catch(() => {});
    void api<typeof aiStatus>('/api/ai/status').then(setAiStatus).catch(() => {});
    // 草稿/结果恢复统一在下方 restoredDraft 效应处理（含 #111 计划草稿提示）。
  }, []);
  const switchQuizMode = async (m: 'exam' | 'practice') => {
    if (m === quizMode) return;
    setQuizMode(m);
    try { await api('/api/preferences/quiz-mode', { method: 'PUT', body: JSON.stringify({ quizMode: m }) }); } catch { /* ignore */ }
    // 切换模式换新一组，避免同一组题在两种模式下重复计数。
    setResult(null); setBatch(null); setAnswers({}); setScore({ right: 0, done: 0 });
    void load();
  };

  const load = useCallback(async (modeOverride?: string, domainOverride?: string, kpOverride?: string, countOverride?: number) => {
    setError('');
    const effectiveMode = modeOverride ?? mode;
    const effectiveDomain = domainOverride ?? domainSlug;
    const requestedCount = countOverride ?? (plan ? plan.count : Number(quizCount));
    const params = new URLSearchParams({ mode: effectiveMode, count: String(requestedCount), source: plan ? 'all' : sourceFilter });
    if (effectiveMode === 'domain' && effectiveDomain) params.set('domainSlug', effectiveDomain);
    if ((effectiveMode === 'kp' || effectiveMode === 'variant' || effectiveMode === 'wrong') && (kpOverride ?? initialKp)) params.set('kpSlug', kpOverride ?? initialKp!);
    try {
      const data = await api<{ questions: QuizQuestion[] }>(`/api/quiz/session?${params}`);
      setQuestions(data.questions);
      setIndex(0); setSelected([]); setResult(null); setScore({ right: 0, done: 0 });
      setAnswers({}); setBatch(null); setPracticeResults({}); setPracticeSelected({});
      batchClientId.current = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.removeItem(draftKey); localStorage.removeItem(`${draftKey}:result`);
      startedAt.current = Date.now();
      if (plan) {
        setPlanNote(shortfallNote(plan.count, data.questions.length));
        const t = Date.now(); setPlanStartedAt(t); setCompletedSteps([]);
        savePlanState(plan.budget, [], t);
      }
    } catch (err) { setError(err instanceof Error ? err.message : '加载失败'); }
  }, [mode, domainSlug, initialKp, quizCount, sourceFilter, plan, savePlanState]);

  useEffect(() => { void api<{ domains: typeof domains }>('/api/domains').then((d) => setDomains(d.domains)); }, []);
  const restoredDraft = useRef(false);
  useEffect(() => {
    if (restoredDraft.current) return;
    restoredDraft.current = true;
    // 恢复今日计划进度（同日同预算才认，过期不冒充今日完成）。
    const restorePlanState = (budget: PlanBudget | null, fallbackSteps?: PlanStepKey[]) => {
      if (!budget) return;
      try {
        const st = JSON.parse(localStorage.getItem(planStateKey) ?? 'null');
        if (st && st.budget === budget && st.day === new Date().toDateString()) {
          setCompletedSteps(st.steps ?? fallbackSteps ?? []);
          setPlanStartedAt(st.startedAt ?? null);
          return;
        }
      } catch { /* 计划状态损坏则按草稿内步骤恢复 */ }
      if (fallbackSteps) setCompletedSteps(fallbackSteps);
    };
    const applyRestore = (kind: 'draft' | 'result', d: Record<string, any>) => {
      setQuestions(d.questions); setAnswers(d.answers ?? {}); setIndex(d.index ?? 0);
      setQuizMode('exam');
      if (kind === 'result') {
        setBatch(d.batch); setScore({ right: d.batch.correctCount, done: d.batch.total });
      } else {
        batchClientId.current = d.clientId ?? '';
        if (d.mode) setModeState(d.mode);
        if (d.sourceFilter) setSourceFilter(d.sourceFilter);
        if (d.domainSlug) setDomainSlug(d.domainSlug);
      }
      restorePlanState(planBudget, d.planSteps as PlanStepKey[] | undefined);
      if (!planBudget) {
        setQuizCount(String(d.questions.length));
        if (kind === 'draft') setError(`已恢复上次草稿（${d.questions.length} 题），题量与实卷一致；想另开新局点「换一组」。`);
      } else {
        setPlanNote(shortfallNote(planForBudget(planBudget).count, d.questions.length));
      }
    };
    pendingRestore.current = null;
    const tryParse = (raw: string | null) => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } };
    const resultData = tryParse(localStorage.getItem(`${draftKey}:result`));
    const draftData = tryParse(localStorage.getItem(draftKey));
    const found = resultData?.questions?.length && resultData.batch
      ? { kind: 'result' as const, data: resultData }
      : draftData?.questions?.length ? { kind: 'draft' as const, data: draftData } : null;
    const action = decideDraftAction(
      found ? { questionCount: found.data.questions.length, planBudget: parsePlanBudget(found.data.planBudget) } : null,
      planBudget);
    if (found && action === 'prompt') {
      // 旧/异预算草稿：提示继续或新开，不静默覆盖、不丢进度。
      pendingRestore.current = found;
      setDraftPrompt({ count: found.data.questions.length, kind: found.kind });
      return;
    }
    if (found && action === 'resume') { applyRestore(found.kind, found.data); return; }
    restorePlanState(planBudget);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const continueOldDraft = () => {
    const found = pendingRestore.current;
    setDraftPrompt(null); pendingRestore.current = null;
    setPlanBudget(null);
    window.location.hash = '#/practice?mode=smart';
    if (!found) { void load('smart'); return; }
    const d = found.data as Record<string, any>;
    setQuestions(d.questions); setAnswers(d.answers ?? {}); setIndex(d.index ?? 0);
    setQuizCount(String(d.questions.length)); setQuizMode('exam');
    if (found.kind === 'result') { setBatch(d.batch); setScore({ right: d.batch.correctCount, done: d.batch.total }); }
    else batchClientId.current = d.clientId ?? '';
    setError(`已继续旧局（${d.questions.length} 题），进度保留；今日计划未开局。`);
  };
  const startNewPlan = () => {
    setDraftPrompt(null); pendingRestore.current = null;
    localStorage.removeItem(draftKey); localStorage.removeItem(`${draftKey}:result`);
    if (plan) void load('smart', undefined, undefined, plan.count);
  };

  const question = questions[index];
  const submit = useCallback(async () => {
    if (!question || selected.length === 0 || result) return;
    const res = await api<AnswerResult>('/api/quiz/answer', {
      method: 'POST',
      body: JSON.stringify({
        questionId: question.id, selected,
        durationMs: Date.now() - startedAt.current,
        source: mode === 'variant' || mode === 'kp' ? 'variant' : 'practice',
      }),
    });
    setResult(res);
    if (score.done + 1 >= questions.length) markStep('quiz');
    setPracticeResults((prev) => ({ ...prev, [question.id]: res }));
    setScore((s) => ({ right: s.right + (res.correct ? 1 : 0), done: s.done + 1 }));
    refreshOverview();
  }, [question, selected, result, mode, refreshOverview]);

  const next = useCallback(() => {
    const unfinished = questions.findIndex((q, i) => i > index && !practiceResults[q.id]);
    const wrap = unfinished >= 0 ? unfinished : questions.findIndex((q) => !practiceResults[q.id]);
    const target = wrap >= 0 ? wrap : index + 1;
    setSelected(practiceSelected[questions[target]?.id] ?? []); setIndex(target); setResult(practiceResults[questions[target]?.id] ?? null); setAiText(''); setAiMock(false); setFlagOpen(false); setFlagReason('');
    startedAt.current = Date.now();
  }, [index, practiceResults, practiceSelected, questions]);
  const aiExplain = async () => {
    if (!question) return;
    setAiBusy(true);
    try {
      const res = await api<{ mock: boolean; text: string }>('/api/ai/explain', {
        method: 'POST', body: JSON.stringify({ questionId: question.id }),
      });
      setAiText(res.text); setAiMock(res.mock);
    } catch (err) {
      setAiText(err instanceof Error ? err.message : 'AI 解析失败'); setAiMock(false);
    } finally { setAiBusy(false); }
  };
  const aiTags = async () => {
    if (!question) return;
    setAiBusy(true);
    try {
      const res = await api<{ mock: boolean; tags: string[]; text: string }>('/api/ai/error-tags', {
        method: 'POST', body: JSON.stringify({ questionId: question.id }),
      });
      setAiText(res.tags.length ? `错因标签：${res.tags.join('、')}。${res.text}` : res.text); setAiMock(res.mock);
    } catch (err) {
      setAiText(err instanceof Error ? err.message : '错因分析失败'); setAiMock(false);
    } finally { setAiBusy(false); }
  };

  // 键盘刷题：1-4 / A-D 选答，Enter 提交或下一题，空格下一题。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!question) return;
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
      const key = e.key.toUpperCase();
      if (quizMode === 'exam') {
        if (!batch && (letters.includes(key) || /^[1-6]$/.test(key))) {
          const letter = /^[1-6]$/.test(key) ? letters[Number(key) - 1] : key;
          if (letters.indexOf(letter) < question.options.length) chooseExam(letter);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (batch) next();
          else if (index < questions.length - 1) setIndex(index + 1);
        }
        return;
      }
      if (!result && (letters.includes(key) || /^[1-6]$/.test(key))) {
        const letter = /^[1-6]$/.test(key) ? letters[Number(key) - 1] : key;
        if (letters.indexOf(letter) < question.options.length) { setSelected([letter]); setPracticeSelected((prev) => ({ ...prev, [question.id]: [letter] })); }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (result) next(); else void submit();
      } else if (e.key === ' ' && result) {
        e.preventDefault(); next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question, result, submit, next, quizMode, batch, index, questions, answers]);

  const answeredCount = questions.filter((q) => (answers[q.id]?.length ?? 0) > 0).length;
  const chooseExam = (letter: string) => {
    if (!question || batch) return;
    const nextAnswers = { ...answers, [question.id]: [letter] };
    setAnswers(nextAnswers); setSelected([letter]);
    localStorage.setItem(draftKey, JSON.stringify({
      questions, answers: nextAnswers, index: Math.min(index + 1, questions.length - 1),
      clientId: batchClientId.current, mode, quizCount, sourceFilter, kpSlug: initialKp, domainSlug,
      planBudget, planSteps: completedSteps,
    }));
    if (index < questions.length - 1) setTimeout(() => { setIndex(index + 1); setSelected(nextAnswers[questions[index + 1].id] ?? []); }, 180);
  };
  const submitBatch = async () => {
    const unanswered = questions.length - answeredCount;
    if (unanswered > 0 && !(await confirm({ title: '确认交卷', message: `还有 ${unanswered} 题未答（第 ${questions.map((q, i) => ((answers[q.id]?.length ?? 0) > 0 ? null : i + 1)).filter(Boolean).join('、')} 题）。交卷后不可修改，未答题目不计分，将揭示全部解析。`, confirmLabel: '交卷' }))) return;
    if (!batchClientId.current) batchClientId.current = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      const res = await api<{ correctCount: number; total: number; results: (AnswerResult & { questionId: number })[] }>(
        '/api/quiz/batch', { method: 'POST', body: JSON.stringify({
          clientId: batchClientId.current,
          answers: questions.map((q) => ({ questionId: q.id, selected: answers[q.id] ?? [] })),
        }) });
      setBatch(res); setScore({ right: res.correctCount, done: res.total }); setError('');
      refreshOverview();
      const stepsAfter = completedSteps.includes('quiz') ? completedSteps : [...completedSteps, 'quiz' as PlanStepKey];
      setCompletedSteps(stepsAfter);
      if (planBudget) savePlanState(planBudget, stepsAfter, planStartedAt);
      localStorage.setItem(`${draftKey}:result`, JSON.stringify({ questions, answers, batch: res, index, planBudget, planSteps: stepsAfter }));
      localStorage.removeItem(draftKey);
    } catch (err) {
      setError(`交卷失败：${err instanceof Error ? err.message : '网络异常'}。答案已保存在本机，点「重试交卷」不会重复计数。`);
    }
  };
  const toggleBookmark = async () => {
    if (!question) return;
    const res = await api<{ bookmarked: boolean }>(`/api/questions/${question.id}/bookmark`, {
      method: 'PUT', body: JSON.stringify({ bookmarked: !question.bookmarked }),
    });
    setQuestions((qs) => qs.map((q) => (q.id === question.id ? { ...q, bookmarked: res.bookmarked } : q)));
  };
  const flag = async () => {
    if (!question) return;
    await api(`/api/questions/${question.id}/flag`, {
      method: 'POST', body: JSON.stringify({ reason: flagReason }),
    });
    setQuestions((qs) => qs.map((q) => (q.id === question.id ? { ...q, flagged: true } : q)));
    setFlagOpen(false); setFlagReason('');
  };

  const jumpTo = (i: number) => {
    setIndex(i);
    setAiText(''); setAiMock(false); setFlagOpen(false);
    if (quizMode === 'exam') {
      setSelected(answers[questions[i]?.id] ?? []);
    } else {
      const r = practiceResults[questions[i]?.id];
      setResult(r ?? null);
      setSelected(practiceSelected[questions[i]?.id] ?? []);
    }
    startedAt.current = Date.now();
  };
  const cardItems: AnswerCardItem[] = questions.map((q) => {
    if (quizMode === 'exam') {
      if (batch) {
        const r = batch.results.find((x) => x.questionId === q.id);
        return { state: (answers[q.id]?.length ?? 0) === 0 ? 'unanswered' as const : r && r.correct ? 'correct' as const : 'wrong' as const, bookmarked: q.bookmarked };
      }
      return { state: (answers[q.id]?.length ?? 0) > 0 ? 'answered' as const : 'unanswered' as const, bookmarked: q.bookmarked };
    }
    const r = practiceResults[q.id];
    if (r) return { state: r.correct ? 'correct' as const : 'wrong' as const, bookmarked: q.bookmarked };
    return { state: (practiceSelected[q.id]?.length ?? 0) > 0 ? 'answered' as const : 'unanswered' as const, bookmarked: q.bookmarked };
  });
  const dueCards = overview?.reviewPriority.dueCards;
  const nextStep = plan?.steps.find((st) => !completedSteps.includes(st.key)
    && !(st.key === 'due' && dueCards === 0));
  const elapsedMin = planStartedAt ? Math.max(0, Math.round((Date.now() - planStartedAt) / 60000)) : null;
  return (
    <section>
      {dialog}
      {draftPrompt && plan && (
        <div className="panel" role="alertdialog" aria-label="旧草稿提示">
          <h2>有一局未完成的旧{draftPrompt.kind === 'result' ? '结果' : '草稿'}（{draftPrompt.count} 题）</h2>
          <p>继续旧局将保留进度；新开 {plan.budget} 分钟今日计划（约 {plan.count} 题）将放弃这局旧草稿。不会静默覆盖，请选择：</p>
          <div className="toolbar">
            <button onClick={continueOldDraft}>继续旧局（{draftPrompt.count} 题）</button>
            <button className="ghost" onClick={startNewPlan}>新开 {plan.budget} 分钟计划（约 {plan.count} 题）</button>
          </div>
        </div>
      )}
      {plan && !draftPrompt && (
        <div className="panel" aria-label="今日学习计划">
          <h2>今日学习计划 · {plan.budget} 分钟</h2>
          <p className="muted">
            系统推荐计划，预计用时非硬性限时：超时不自动交卷，可跳过或继续。
            {elapsedMin !== null && ` 已用约 ${elapsedMin} 分钟（自开局真实计时）。`}
            {` 已完成步骤 ${completedSteps.length}/${plan.steps.length}，下一步：${nextStep ? nextStep.title : '计划步骤已走完'}。`}
          </p>
          <ol className="tasks">
            {plan.steps.map((st) => (
              <li key={st.key}>
                <span>
                  {completedSteps.includes(st.key) ? '✓' : '○'} {st.title}（预计约 {st.estMinutes} 分钟）
                  {st.key === 'due' && ` · ${dueCards === undefined ? '到期情况加载中' : dueStepNote(dueCards)}`}
                  {st.key === 'quiz' && ` · 已答 ${answeredCount}/${questions.length} 题（计划约 ${plan.count} 题）`}
                </span>
                {st.key === 'wrong' && (
                  <button className="ghost small" onClick={() => { markStep('wrong'); go('wrongreview'); }}>去错题回顾</button>
                )}
                {st.key === 'lesson' && (
                  <button className="ghost small" onClick={() => { markStep('lesson'); go('knowledge'); }}>去精讲 / 复述</button>
                )}
                {st.key === 'due' && dueCards !== undefined && dueCards > 0 && (
                  <button className="ghost small" onClick={() => go('wrongreview')}>先清到期卡</button>
                )}
              </li>
            ))}
          </ol>
          {planNote && <p className="hint">{planNote}</p>}
        </div>
      )}
      {!plan && <p className="muted">自主刷题：自选模式、来源与题量，与今日学习计划互不影响。</p>}
      {!focus && !draftPrompt && (
        <div className="toolbar">
          {mode === 'domain' && (
            <Select value={domainSlug} ariaLabel="知识域" onChange={(v) => { setDomainSlug(v); void load('domain', v); }}
              options={[{ value: '', label: '全部知识域' },
                ...domains.map((d) => ({ value: d.slug, label: `${d.name}（${d.question_count} 题）` }))]} />
          )}
          {!plan && (
            <Select value={sourceFilter} ariaLabel="题目来源" onChange={(v) => setSourceFilter(v)}
              options={[{ value: 'all', label: '全部来源' }, { value: 'past', label: '真题' }, { value: 'variant', label: '变式题' }]} />
          )}
          {!plan && (
            <Select value={quizCount} ariaLabel="题量"
              onChange={(v) => { setQuizCount(v); localStorage.setItem('archlab-session-count', v); }}
              options={['5', '10', '20', '30'].map((n) => ({ value: n, label: `${n} 题` }))} />
          )}
          <button className="ghost" onClick={() => void load()}>{plan ? `按计划重新组卷（约 ${plan.count} 题）` : '换一组'}</button>
          <div className="segmented" role="group" aria-label="刷题模式">
            <button className={quizMode === 'exam' ? 'active' : ''} onClick={() => void switchQuizMode('exam')}>考试模式（整组交卷）</button>
            <button className={quizMode === 'practice' ? 'active' : ''} onClick={() => void switchQuizMode('practice')}>练习模式（逐题反馈）</button>
          </div>
          <span className="muted">
            {quizMode === 'exam'
              ? `已答 ${answeredCount} · 未答 ${questions.length - answeredCount}`
              : `本轮 ${score.done}/${questions.length} · 答对 ${score.right}`}
          </span>
          <span className="muted">
            AI：{aiStatus?.configured ? `已接入 ${aiStatus.model ?? ''}` : '演示模式 · 未接入模型（去 AI 设置配置）'}
          </span>
        </div>
      )}
      {!focus && !plan && !draftPrompt && (
        <div className="mode-cards layout-cards" role="group" aria-label="刷题模式选择">
          {([
            ['smart', '智能推荐', '未做 + 低掌握 + 到期回炉'],
            ['sequence', '顺序刷题', '按知识点顺序，未做优先'],
            ['wrong', '错题攻坚', '最近答错的题'],
            ['random', '随机刷题', '已审核题随机'],
          ] as [string, string, string][]).map(([m, label, desc]) => (
            <button key={m} className={mode === m ? 'mode-card active' : 'mode-card'}
              onClick={() => { setMode(m); void load(m); }}>
              <strong>{label}</strong><span className="muted">{desc}</span>
            </button>
          ))}
          <button className={mode === 'bookmark' ? 'mode-card active' : 'mode-card'} onClick={() => { setMode('bookmark'); void load('bookmark'); }}>
            <strong>我的收藏</strong><span className="muted">收藏的题集中刷</span>
          </button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {!question && questions.length > 0 && (
        <div className="panel">
          <h2>本轮完成</h2>
          <p>共 {questions.length} 题，已完成 {score.done} 题，答对 {score.right} 题。答错的题已进入记忆卡复习队列。</p>
          <button onClick={() => void load()}>再来一组</button>
        </div>
      )}
      {!question && questions.length === 0 && !error && !draftPrompt && (
        <div className="empty-state">{plan ? shortfallNote(plan.count, 0) : '该模式下暂无题目，换个模式或先去导入题库。'}</div>
      )}
      {question && (
        <div className="quiz-layout layout-three">
        {!focus && overview && (
          <aside className="domain-progress" aria-label="领域进度">
            <strong>领域进度</strong>
            {overview.domains.map((d) => (
              <div key={d.slug}>
                <button className="domain-row" aria-expanded={expandedDomain === d.slug}
                  onClick={() => { setExpandedDomain(expandedDomain === d.slug ? '' : d.slug); if (mode === 'domain' && domainSlug === d.slug) { setMode('smart'); setDomainSlug(''); void load('smart', ''); } else { setMode('domain'); setDomainSlug(d.slug); void load('domain', d.slug); } }}>
                  <span>{expandedDomain === d.slug ? '▾ ' : '▸ '}{d.name}</span>
                  <span className="muted">{d.done}/{d.total} · {d.accuracy === null ? '—' : (d.attempts ?? d.done) < 5 ? '样本少' : `${Math.round(d.accuracy * 100)}%`}</span>
                  <span className="domain-bar"><span style={{ width: `${d.total ? (d.done / d.total) * 100 : 0}%` }} /></span>
                </button>
                {expandedDomain === d.slug && (overview.points ?? []).filter((pt) => pt.domainSlug === d.slug).map((pt) => (
                  <button key={pt.slug} className="domain-row kp-row"
                    onClick={() => { setMode('kp'); void load('kp', undefined, pt.slug); }}>
                    <span>{pt.name}{pt.retestDue ? ' · 待复测' : ''}</span>
                    <span className="muted">{pt.done}/{pt.total} · 掌握度 {Math.round(pt.mastery * 100)}%</span>
                  </button>
                ))}
              </div>
            ))}
          </aside>
        )}
        <article className="panel quiz-card">
          <div className="quiz-meta">
            <span className={question.badge.unverified ? 'badge warn' : 'badge'}>{question.badge.text}</span>
            <span className="muted">{index + 1} / {questions.length}</span>
            <button className="ghost small" onClick={() => void toggleBookmark()}>
              {question.bookmarked ? '★ 已收藏' : '☆ 收藏'}
            </button>
            <button className="ghost small" onClick={() => setFlagOpen((v) => !v)} disabled={question.flagged}>
              {question.flagged ? '已标记存疑' : '答案存疑'}
            </button>
          </div>
          {flagOpen && !question.flagged && (
            <div className="toolbar">
              <input
                placeholder="存疑原因（答案/解析可能有误之处）"
                value={flagReason}
                onChange={(e) => setFlagReason(e.target.value)}
              />
              <button className="ghost" onClick={() => void flag()}>提交存疑</button>
              <button className="ghost" onClick={() => setFlagOpen(false)}>取消</button>
            </div>
          )}
          <h2 className="stem">{question.stem}</h2>
          {question.imageRef && <img className="diagram question-image" src={`/api/diagrams/${question.imageRef}`} alt="题目配图" title="点击放大/缩小" onClick={(e) => e.currentTarget.classList.toggle('zoomed')} />}
          <div className="options">
            {question.options.map((option, i) => {
              const letter = String.fromCharCode(65 + i);
              const isSelected = (quizMode === 'exam' ? (answers[question.id] ?? []) : selected).includes(letter);
              const batchResult = batch?.results.find((r) => r.questionId === question.id);
              const shown = quizMode === 'exam' ? batchResult : result;
              const isAnswer = shown?.answer.includes(letter);
              const cls = shown
                ? isAnswer ? 'option correct' : isSelected ? 'option wrong' : 'option'
                : isSelected ? 'option selected' : 'option';
              return (
                <button key={letter} className={cls} disabled={quizMode === 'exam' ? !!batch : !!result} onClick={() => quizMode === 'exam' ? chooseExam(letter) : (setSelected([letter]), setPracticeSelected((prev) => ({ ...prev, [question.id]: [letter] })))}>
                  <strong>{letter}.</strong> {option}
                </button>
              );
            })}
          </div>
          {quizMode === 'exam' && !batch ? (
            <div className="toolbar">
              <button className="ghost" disabled={index === 0} onClick={() => setIndex(index - 1)}>上一题</button>
              <button className="ghost" disabled={index >= questions.length - 1} onClick={() => setIndex(index + 1)}>下一题</button>
              <span className="muted">交卷前不显示对错，可翻回改答案；AI 解析交卷后可用。</span>
            </div>
          ) : quizMode === 'exam' && batch ? (
            <div className="result">
              <p><span className="badge">已交卷</span> 得分 {batch.correctCount}/{batch.total} · 答对 {batch.correctCount} · 答错 {batch.results.filter((r) => !r.correct && (answers[r.questionId]?.length ?? 0) > 0).length} · 未答 {batch.results.filter((r) => (answers[r.questionId]?.length ?? 0) === 0).length}。未答按答错计并揭示解析，逐题如下。</p>
              <p className="micro-feedback">{batch.correctCount === batch.total ? '全对，这一局守住了。' : batch.correctCount >= batch.total * 0.6 ? '过半了，错题解析看完再走。' : '这一局有点难，错题已进复习队列，慢慢补。'}</p>
              {(() => { const r = batch.results.find((x) => x.questionId === question.id); return r
                ? <><p>{r.correct ? '答对了。' : (answers[question.id]?.length ?? 0) === 0 ? `本题未答，正确答案 ${r.answer.join('、')}。` : `答错了，正确答案 ${r.answer.join('、')}。`}{r.queuedForReview && ' 已加入记忆卡。'}</p><StructuredExplanation result={r} />{!r.correct && <ErrorCategoryPicker questionId={question.id} />}</>
                : <p>本题未答，解析暂未返回，请点题号重试或再来一组。</p>; })()}
              <div className="toolbar">
                <button className="ghost" disabled={index === 0} onClick={() => setIndex(index - 1)}>上一题</button>
                <button className="ghost" disabled={index >= questions.length - 1} onClick={() => setIndex(index + 1)}>下一题</button>
                <button className="ghost" disabled={aiBusy} onClick={() => void aiExplain()}>{aiBusy ? '思考中…' : 'AI 解析'}</button>
                <button onClick={() => void load()}>再来一组</button>
                {questions.some((q) => (answers[q.id]?.length ?? 0) === 0) && (
                  <button className="ghost" onClick={() => setIndex(questions.findIndex((q) => (answers[q.id]?.length ?? 0) === 0))}>只补未答题</button>
                )}
              </div>
              {aiText && <div>{aiMock && <span className="badge warn">演示数据 · 未接入模型（Mock）</span>}<pre className="ai-text">{aiText}</pre></div>}
            </div>
          ) : !result ? (
            <button onClick={() => void submit()} disabled={selected.length === 0}>提交答案（Enter）</button>
          ) : (
            <div className={result.correct ? 'result ok' : 'result bad'}>
              <p>
                {result.correct ? '答对了。' : `答错了，正确答案 ${result.answer.join('、')}。`}
                {result.queuedForReview && ' 已加入记忆卡复习队列。'}
              </p>
              <StructuredExplanation result={result} />{!result.correct && <ErrorCategoryPicker questionId={question.id} />}
              <div className="toolbar">
                <button className="ghost" disabled={aiBusy} onClick={() => void aiExplain()}>
                  {aiBusy ? '思考中…' : 'AI 解析'}
                </button>
                {!result.correct && (
                  <button className="ghost" disabled={aiBusy} onClick={() => void aiTags()}>
                    AI 错因标签
                  </button>
                )}
                <button onClick={next}>下一题（Enter / 空格）</button>
              </div>
              {aiText && (
                <div className={aiMock ? 'ai-mock' : undefined}>
                  {aiMock && <span className="badge warn">演示数据 · 未接入模型（Mock）</span>}
                  <pre className="ai-text">{aiText}</pre>
                </div>
              )}
            </div>
          )}
          <p className="muted hint-keys">键盘：1-4 或 A-D 选答 · Enter 提交/下一题</p>
        </article>
        <div className="quiz-right-col">
        {!focus && overview && (
          <aside className="weak-panel" aria-label="复习优先级与薄弱考点">
            <strong>复习优先级</strong>
            <p className="muted">
              <button className="link-button" onClick={() => { setMode('smart'); void load('smart'); }}>到期记忆卡 {overview.reviewPriority.dueCards}（智能推荐回炉）</button>
              {' · '}
              <button className="link-button" onClick={() => { setMode('wrong'); void load('wrong'); }}>待攻坚错题 {overview.reviewPriority.wrongQuestions}</button>
            </p>
            <strong>薄弱考点 TOP5</strong>
            {overview.weakTop5.length === 0
              ? <p className="muted">暂无薄弱数据。同一考点累计作答 ≥5 次后，按掌握度排序出现在这里。</p>
              : (
                <ul className="tasks">
                  {overview.weakTop5.map((w) => (
                    <li key={w.slug}>
                      <button className="link-button" onClick={() => { setMode('kp'); void load('kp', undefined, w.slug); }}>
                        {w.name} · 掌握度 {Math.round(w.mastery * 100)}%{w.attempts !== undefined ? ` · 样本 ${w.attempts} 次` : ''}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </aside>
        )}
        <AnswerCard items={cardItems} current={index} onJump={jumpTo}
          extra={batch ? <p className="muted"><span className="badge">已交卷</span> 得分 {batch.correctCount}/{batch.total}</p> : undefined}
          onSubmit={quizMode === 'exam' && !batch ? () => void submitBatch() : undefined}
          submitLabel={`交卷（已答 ${answeredCount}/${questions.length}）`} />
        </div>
        </div>
      )}
    </section>
  );
}

function KnowledgeView({ onVariant }: { onVariant: (kpSlug: string) => void }) {
  const [tab, setTabState] = useState<'map' | 'path' | 'outline'>(
    (['map', 'path', 'outline'].includes(hashQuery().get('view') ?? '') ? hashQuery().get('view') : 'path') as 'map' | 'path' | 'outline');
  const setTab = (t: 'map' | 'path' | 'outline') => { setTabState(t); window.location.hash = `#/lessons?view=${t}`; };
  const [points, setPoints] = useState<KnowledgePoint[]>([]);
  const [stages, setStages] = useState<{ stage: number; name: string; points: KnowledgePoint[] }[]>([]);
  const [recommended, setRecommended] = useState<KnowledgePoint[]>([]);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [studiedMsg, setStudiedMsg] = useState('');
  const [freqFilter, setFreqFilter] = useState('all');

  const refresh = useCallback(async () => {
    const [map, path] = await Promise.all([
      api<{ points: KnowledgePoint[] }>('/api/knowledge/map'),
      api<{ stages: typeof stages; recommended: KnowledgePoint[] }>('/api/knowledge/path'),
    ]);
    setPoints(map.points); setStages(path.stages); setRecommended(path.recommended);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => { const slug = window.location.hash.match(/^#\/lessons\/(.+)$/)?.[1]; if (slug) void openLesson(decodeURIComponent(slug.split('?')[0])); }, []);
  const openLesson = async (slug: string) => { window.location.hash = `#/lessons/${slug}`;
    const data = await api<{ lesson: Lesson }>(`/api/lessons/${slug}`);
    setLesson(data.lesson); setStudiedMsg('');
  };
  const markStudied = async () => {
    if (!lesson) return;
    const res = await api<{ studyCount: number; advanced: boolean; nextReviewAt: string | null }>(
      `/api/lessons/${lesson.slug}/studied`, { method: 'POST' });
    setStudiedMsg(res.advanced
      ? `已记录学习（第 ${res.studyCount} 次），记忆卡下次复习：${res.nextReviewAt ?? ''}`
      : '今天已经学过了，排期不重复推进。去做变式题检验一下吧。');
    void refresh();
  };
  const pointCard = (p: KnowledgePoint) => (
    <button key={p.slug} className="kp-card" onClick={() => void openLesson(p.slug)}>
      <span className="kp-name">{p.studied ? '✓ ' : ''}{p.name}{' '}
        <span className={`freq freq-${p.frequencyTier ?? 'low'}`}>
          {p.frequencyTier === 'high' ? '高频' : p.frequencyTier === 'medium' ? '中频' : p.frequencyTier === 'hotspot' ? '热点' : '低频'}
        </span>
        {p.needsRetest && <span className="freq freq-medium">待复测</span>}
      </span>
      <span className="muted">
        {p.frequencyLabel} · {p.questionCount} 题 · 掌握度 {pct(p.decayedMastery ?? p.mastery)}{!p.ready && ' · 前置未学'}
      </span>
      <span className="mastery-bar"><span style={{ width: `${Math.round((p.mastery ?? 0) * 100)}%` }} /></span>
    </button>
  );

  return (
    <section>
      <div className="toolbar">
        <div className="segmented" role="tablist" aria-label="知识精讲视图">
          <button className={tab === 'path' ? 'active' : ''} onClick={() => { setTab('path'); setLesson(null); }}>学习路径</button>
          <button className={tab === 'map' ? 'active' : ''} onClick={() => { setTab('map'); setLesson(null); }}>覆盖地图</button>
          <button className={tab === 'outline' ? 'active' : ''} onClick={() => { setTab('outline'); setLesson(null); }}>大纲视图</button>
        </div>
        <Select value={freqFilter} ariaLabel="按频率筛选" onChange={setFreqFilter}
          options={[
            { value: 'all', label: '全部频率' }, { value: 'high', label: '高频' },
            { value: 'medium', label: '中频' }, { value: 'low', label: '低频' },
            { value: 'hotspot', label: '热点' },
          ]} />
        <span className="muted">图例：<span className="freq freq-high">高频</span> <span className="freq freq-medium">中频</span> <span className="freq freq-low">低频</span> <span className="freq freq-hotspot">热点</span></span>
        {recommended.length > 0 && (
          <span className="muted">推荐下一步：{recommended.map((p) => p.abbreviation || p.name).join(' → ')}</span>
        )}
      </div>
      {lesson ? (
        <article className="panel lesson layout-reading">
          <button className="ghost small" onClick={() => setLesson(null)}>← 返回列表</button>
          <h2>{lesson.title}</h2>
          <p className="muted">{lesson.domainName} · 第 {lesson.stage} 阶段</p>
          <p className="definition">{lesson.definition}</p>
          {lesson.diagramRef && (
            <figure>
              <img className="diagram" src={`/api/diagrams/${lesson.diagramRef}`} alt={lesson.diagramCaption} title="点击放大/缩小" onClick={(e) => e.currentTarget.classList.toggle('zoomed')} />
              <figcaption className="muted">{lesson.diagramCaption}</figcaption>
            </figure>
          )}
          <h3>为什么（原理）</h3><p>{lesson.why}</p>
          <h3>考试怎么考</h3><p>{lesson.examFocus}</p>
          <h3>易混对比</h3>
          <ul>{lesson.pitfalls.split('；').filter(Boolean).map((item) => <li key={item}>{item.replace('|', '：')}</li>)}</ul>
          <p className="mnemonic">口诀：{lesson.mnemonic}</p>
          {lesson.sourceNote && <p className="muted">来源标注：{lesson.sourceNote}</p>}
          {lesson.essayOutline && (
            <>
              <h3>论文提纲素材（自编）</h3>
              {lesson.essayOutline.split('\n').filter(Boolean).map((line, i) => <p key={i}>{line}</p>)}
            </>
          )}
          {lesson.prerequisites.length > 0 && (
            <p className="muted">前置知识：{lesson.prerequisites.map((p) => p.name).join('、')}</p>
          )}
          <div className="toolbar">
            <button onClick={() => void markStudied()}>学懂了，加入复习排期</button>
            <button className="ghost" onClick={() => onVariant(lesson.slug)}>做变式题检验</button>
          </div>
          {studiedMsg && <p className="hint">{studiedMsg}</p>}
        </article>
      ) : tab === 'path' ? (
        stages.map((s) => (
          <div key={s.stage} className="stage-block">
            <h3>阶段 {s.stage} · {s.name}</h3>
            <div className="kp-grid">{s.points.filter((pt) => freqFilter === 'all' || pt.frequencyTier === freqFilter).map(pointCard)}</div>
          </div>
        ))
      ) : tab === 'map' ? (
        <div className="kp-grid">{points.filter((pt) => freqFilter === 'all' || pt.frequencyTier === freqFilter).map(pointCard)}</div>
      ) : (
        <>
        <p className="muted">大纲视图按知识域盘点题量与学习进度；「题量待补/待学」是内容与进度提示，不代表已对照官方考纲全覆盖。</p>
        {[...new Set(points.map((pt) => pt.domainName))].map((domain) => {
          const inDomain = points.filter((pt) => pt.domainName === domain);
          const gaps = inDomain.filter((pt) => pt.questionCount < 6);
          const unstudied = inDomain.filter((pt) => !pt.studied);
          return (
            <div key={domain} className="stage-block">
              <h3>{domain}（{inDomain.length} 点{gaps.length > 0 ? ` · 题量待补 ${gaps.length}` : ''}{unstudied.length > 0 ? ` · 待学 ${unstudied.length}` : ''}）</h3>
              <div className="kp-grid">{inDomain.map((pt) => (
                <span key={pt.slug} className="kp-card-wrap">
                  {pointCard(pt)}
                  {pt.questionCount < 6 && <span className="freq freq-medium">题量待补</span>}
                  {!pt.studied && <span className="freq freq-low">待学</span>}
                </span>
              ))}</div>
            </div>
          );
        })}
        </>
      )}
    </section>
  );
}

function CardsView() {
  const [cards, setCards] = useState<ReviewCard[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [form, setForm] = useState({ front: '', back: '' });
  const [msg, setMsg] = useState('');
  const refresh = useCallback(async () => {
    const data = await api<{ cards: ReviewCard[] }>('/api/cards/due');
    setCards(data.cards); setIndex(0); setRevealed(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const card = cards[index];
  const grade = async (g: number) => {
    if (!card) return;
    const res = await api<{ intervalDays: number }>(`/api/cards/${card.id}/review`, {
      method: 'POST', body: JSON.stringify({ grade: g }),
    });
    setMsg(`已排期：${res.intervalDays} 天后再复习。`);
    setIndex((i) => i + 1); setRevealed(false);
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    await api('/api/cards', { method: 'POST', body: JSON.stringify(form) });
    setForm({ front: '', back: '' });
    setMsg('记忆卡已创建，进入到期队列。');
    void refresh();
  };
  return (
    <section>
      <p className="muted">到期 {cards.length} 张 · 当前第 {Math.min(index + 1, cards.length)} 张</p>
      {msg && <p className="hint">{msg}</p>}
      {card ? (
        <article className="panel">
          <p className="muted">
            来源：{card.source === 'wrong' ? '错题' : card.source === 'lesson' ? '精讲' : '手动'} ·
            已复习 {card.repetitions} 次 · 遗忘 {card.lapses} 次
          </p>
          <pre className="card-front">{card.front}</pre>
          {revealed ? (
            <>
              <pre className="card-back">{card.back}</pre>
              <div className="toolbar">
                <button onClick={() => void grade(1)}>忘了</button>
                <button className="ghost" onClick={() => void grade(3)}>模糊</button>
                <button className="ghost" onClick={() => void grade(4)}>记得</button>
                <button className="ghost" onClick={() => void grade(5)}>熟练</button>
              </div>
            </>
          ) : <button onClick={() => setRevealed(true)}>显示答案</button>}
        </article>
      ) : (
        <div className="empty-state"><h2>到期队列已清空</h2><p>答错的题和学过的精讲卡会按 SM-2 排期回到这里。</p></div>
      )}
      <form className="panel manual-card" onSubmit={create}>
        <h3>手动建卡</h3>
        <input placeholder="正面（问题）" value={form.front} onChange={(e) => setForm({ ...form, front: e.target.value })} required />
        <input placeholder="背面（答案/原理）" value={form.back} onChange={(e) => setForm({ ...form, back: e.target.value })} required />
        <button type="submit">创建记忆卡</button>
      </form>
    </section>
  );
}

function ProfileView({ user, focus, go }: { user: User; focus: boolean; go: (v: View, kp?: string, modePreset?: string) => void }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [pw, setPw] = useState({ oldPassword: '', newPassword: '' });
  const [msg, setMsg] = useState('');
  useEffect(() => { void api<Dashboard>('/api/dashboard').then(setData).catch(() => {}); }, []);
  const changePw = async () => {
    try {
      await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify(pw) });
      setMsg('密码已修改，其他设备会话与移动令牌已失效。'); setPw({ oldPassword: '', newPassword: '' });
    } catch (err) { setMsg(err instanceof Error ? err.message : '修改失败'); }
  };
  return (
    <section>
      <h2>我的</h2>
      <div className="panel">
        <p><strong>{user.displayName || user.username}</strong> · {user.role === 'admin' ? '管理员' : '成员'} · @{user.username}</p>
        {user.mustChangePassword && <p className="error">当前为临时密码，请立即在下方改密码。</p>}
        {data && <p className="muted">距考试 {data.daysToExam ?? '未设置'} 天 · 累计答题 {data.attemptsTotal} · 正确率 {pct(data.accuracy)} · 精讲覆盖 {data.lessonsStudied}/{data.totalLessons} · 到期复习 {data.reviewDue} · 平均掌握度 {pct(data.averageMastery)}</p>}
      </div>
      {data?.prediction && !focus && <PredictionCard prediction={data.prediction} />}
      {data && data.weakPoints.length > 0 && (
        <div className="panel"><h3>薄弱点</h3><ul className="tasks">
          {data.weakPoints.map((pt) => <li key={pt.slug}><span>{pt.name} · {pct(pt.decayedMastery ?? pt.mastery)}{pt.needsRetest ? ' · 待复测' : ''}</span>
            <button className="ghost small" onClick={() => go('quiz', pt.slug)}>专项刷题</button></li>)}
        </ul></div>
      )}
      {data && data.trend.length > 0 && (
        <div className="panel"><h3>近 14 天趋势</h3>
          <p className="muted">{data.trend.map((t) => `${t.day.slice(5)} ${t.correct}/${t.total}`).join(' · ')}</p></div>
      )}
      {!focus && <GrowthView />}
      <div className="panel">
        <h3>账号安全 · 改密码</h3>
        <div className="form-grid">
          <label>旧密码<input type="password" value={pw.oldPassword} onChange={(e) => setPw({ ...pw, oldPassword: e.target.value })} /></label>
          <label>新密码（至少 8 位）<input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></label>
        </div>
        <button disabled={pw.newPassword.length < 8} onClick={() => void changePw()}>修改密码</button>
        {msg && <p className="hint">{msg}</p>}
      </div>
      <h3>数据管理</h3>
      <ProgressView />
    </section>
  );
}

function WrongGroups({ go }: { go: (view: View, kpSlug?: string, modePreset?: string) => void }) {
  const [groups, setGroups] = useState<{ slug: string; name: string; wrongCount: number; lastWrongAt: string }[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  useEffect(() => {
    api<{ wrongGroups: typeof groups }>('/api/quiz/overview').then((d) => setGroups(d.wrongGroups ?? [])).catch(() => setGroups([]));
  }, []);
  if (groups.length === 0) return null;
  return (
    <div className="panel">
      <h3>错题本（按知识点分组，最近答错优先）</h3>
      <ul className="tasks">
        {groups.slice((page - 1) * pageSize, page * pageSize).map((g) => (
          <li key={g.slug}>
            <button className="ghost small" aria-expanded={!collapsed.has(g.slug)} onClick={() => setCollapsed((prev) => { const n = new Set(prev); if (n.has(g.slug)) n.delete(g.slug); else n.add(g.slug); return n; })}>{collapsed.has(g.slug) ? '展开' : '折叠'}</button>
            <span>{g.name} · 错题 {g.wrongCount} 道{collapsed.has(g.slug) ? '' : ` · 最近答错 ${g.lastWrongAt}`}</span>
            <button className="ghost small" onClick={() => go('quiz', g.slug, 'wrong')}>重做原错题</button>
            {g.slug !== 'unclassified' && <button className="ghost small" onClick={() => go('quiz', g.slug, 'kp')}>同考点拓展</button>}
          </li>
        ))}
      </ul>
      <div className="toolbar">
        <span className="muted">共 {groups.length} 组 · 第 {page}/{Math.max(1, Math.ceil(groups.length / pageSize))} 页</span>
        <Select value={String(pageSize)} ariaLabel="每页条数" onChange={(v) => { setPageSize(Number(v)); setPage(1); }}
          options={[{ value: '10', label: '每页 10 条' }, { value: '20', label: '每页 20 条' }, { value: '50', label: '每页 50 条' }]} />
        <button className="ghost small" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
        <button className="ghost small" disabled={page * pageSize >= groups.length} onClick={() => setPage(page + 1)}>下一页</button>
      </div>
    </div>
  );
}

function CreativeHome({ data, go }: { data: Dashboard; go: (v: View, kp?: string, modePreset?: string, planBudget?: PlanBudget) => void }) {
  const [minutes, setMinutes] = useState<PlanBudget>(() => parsePlanBudget(localStorage.getItem('archlab-session-minutes')) ?? 25);
  const [points, setPoints] = useState<KnowledgePoint[]>([]);
  useEffect(() => {
    void api<{ points: KnowledgePoint[] }>('/api/knowledge/map').then((d) => setPoints(d.points)).catch(() => setPoints([]));
  }, []);
  // 只记预算偏好；题量/步骤经显式计划参数传递，不写自主刷题题量偏好。
  const pick = (m: PlanBudget) => { setMinutes(m); localStorage.setItem('archlab-session-minutes', String(m)); };
  const plan = planForBudget(minutes);
  const week = data.trend.slice(-7);
  const weekTotal = week.reduce((s, t) => s + t.total, 0);
  const weekCorrect = week.reduce((s, t) => s + t.correct, 0);
  const domains = new Map<string, { total: number; studied: number }>();
  for (const p of points) {
    const d = domains.get(p.domainName) ?? { total: 0, studied: 0 };
    d.total += 1; if (p.studied) d.studied += 1;
    domains.set(p.domainName, d);
  }
  return (
    <div className="panel creative-home">
      <h3>今日学习计划</h3>
      <p className="muted">按时间预算生成系统推荐计划（预计用时，非硬性限时）；自主刷题在「刷题」页自选模式与题量，两者互不影响。</p>
      <div className="toolbar" role="group" aria-label="今日学习时间预算">
        {([10, 25, 60] as PlanBudget[]).map((m) => (
          <button key={m} className={minutes === m ? '' : 'ghost'} onClick={() => pick(m)}>{m} 分钟</button>
        ))}
        <button onClick={() => go('quiz', undefined, 'smart', minutes)}>开始 {minutes} 分钟计划（约 {plan.count} 题）</button>
      </div>
      <ol className="tasks" aria-label="今日计划步骤">
        {plan.steps.map((st) => (
          <li key={st.key}>
            <span>○ {st.title}（预计约 {st.estMinutes} 分钟）· {st.detail}
              {st.key === 'due' && ` · ${dueStepNote(data.reviewDue)}`}
            </span>
          </li>
        ))}
      </ol>
      <div className="creative-grid">
        <article>
          <h4>本局结算</h4>
          <p>今日已答 <strong>{data.todayAttempts}</strong> 题 · 累计正确率 {pct(data.accuracy)}</p>
          <p className="muted">{data.todayAttempts > 0 ? '今天已经推进了，结算记一笔。' : '还没开局，先来 10 分钟保底局。'}</p>
        </article>
        <article>
          <h4>本周节奏</h4>
          <p>近 7 天答题 <strong>{weekTotal}</strong> · 答对 {weekCorrect}</p>
          <div className="week-bars" aria-label="本周每日答题量">
            {week.map((t) => (
              <span key={t.day} title={`${t.day}：${t.correct}/${t.total}`}
                className={t.total > 0 ? 'week-bar active' : 'week-bar'}
                style={{ height: `${Math.max(12, Math.min(100, t.total * 4))}%` }} />
            ))}
          </div>
          <p className="muted">看节奏不看连击，断一天不惩罚。</p>
        </article>
        <article>
          <h4>知识版图</h4>
          <ul className="map-mini">
            {[...domains.entries()].map(([name, d]) => (
              <li key={name}><span>{name}</span><span>{d.studied}/{d.total}</span></li>
            ))}
          </ul>
          <button className="ghost small" onClick={() => go('knowledge')}>看完整版图</button>
        </article>
      </div>
    </div>
  );
}

function DashboardView({ go, focus }: { go: (view: View, kpSlug?: string, modePreset?: string, planBudget?: PlanBudget) => void; focus: boolean }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [examDate, setExamDate] = useState('');
  const refresh = useCallback(async () => {
    const d = await api<Dashboard>('/api/dashboard');
    setData(d); setExamDate(d.examDate ?? '');
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const saveExamDate = async () => {
    await api('/api/settings', { method: 'PUT', body: JSON.stringify({ examDate: examDate || null }) });
    void refresh();
  };
  if (!data) return <div className="skeleton" aria-label="加载中" />;
  const maxTrend = Math.max(1, ...data.trend.map((t) => t.total));
  return (
    <section>
      <div className="cards">
        <article>
          <h2>距考试</h2>
          <strong>{data.daysToExam === null ? '未设置' : `${data.daysToExam} 天`}</strong>
          <div className="exam-date">
            <input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
            <button className="ghost small" onClick={() => void saveExamDate()}>保存</button>
          </div>
        </article>
        <article><h2>累计答题 / 正确率</h2><strong>{data.attemptsTotal} · {pct(data.accuracy)}</strong></article>
        <article><h2>待复习记忆卡</h2><strong>{data.reviewDue}</strong></article>
        <article><h2>精讲覆盖</h2><strong>{data.lessonsStudied}/{data.totalLessons}</strong></article>
        <article><h2>平均掌握度</h2><strong>{pct(data.averageMastery)}</strong></article>
        <article><h2>已审核题目</h2><strong>{data.approvedQuestions}</strong></article>
      </div>
      {!focus && <CreativeHome data={data} go={go} />}
      <div className="panel">
        <h3>今日任务</h3>
        <ul className="tasks">
          {data.dailyTasks.map((t) => (
            <li key={t.key}>
              <span>{t.done ? '✓' : '○'} {t.title}{t.progress !== undefined && `（${t.progress}/${t.target}）`}</span>
              {t.key === 'review' && !t.done && <button className="ghost small" onClick={() => go('cards')}>去复习</button>}
              {t.key === 'lesson' && t.kpSlug && <button className="ghost small" onClick={() => go('knowledge')}>去学习</button>}
              {t.key === 'quiz' && !t.done && <button className="ghost small" onClick={() => go('quiz')}>去刷题</button>}
            </li>
          ))}
        </ul>
      </div>
      {data.prediction && !focus && (
        <div onClick={() => go('report')} role="button" tabIndex={0} aria-label="三科预估摘要，查看学习报告"
          onKeyDown={(e) => { if (e.key === 'Enter') go('report'); }}>
          <PredictionCard prediction={data.prediction} />
        </div>
      )}
      {!focus && (
        <div className="panel">
          <h3>AI 辅导与诊断</h3><p className="muted">问概念、诊断薄弱点，生成复习计划。</p>
          <p className="muted">按薄弱点生成学习建议与变式练习。</p>
          <button className="ghost small" onClick={() => go('insight')}>打开 AI 辅导与诊断</button>
        </div>
      )}
      {data.weakPoints.length > 0 && (
        <div className="panel">
          <h3>薄弱知识点</h3>
          <ul className="tasks">
            {data.weakPoints.map((p) => (
              <li key={p.slug}>
                <span>{p.name} · 掌握度 {pct(p.mastery)} · 已答 {p.attempts} 题</span>
                <button className="ghost small" onClick={() => go('quiz', p.slug)}>专项刷题</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.trend.length > 0 && (
        <div className="panel">
          <h3>近 14 天答题趋势</h3>{data.trend.length < 3 && <p className="muted">趋势点不足 3 个，暂不下趋势结论（当前 {data.trend.length} 个）。</p>}
          <div className="trend">
            {data.trend.map((t) => (
              <div key={t.day} className="trend-col" title={`${t.day}：${t.correct}/${t.total}`}>
                <div className="trend-bar" style={{ height: `${(t.total / maxTrend) * 100}%` }} />
                <span>{t.day.slice(5)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

const SUBJECT_META = {
  comprehensive: {
    title: '综合知识', predKey: 'comprehensive',
    tiers: [
      ['保底', '高频域先过一遍精讲，每域做一组整组提交，错题进记忆卡。'],
      ['进阶', '高频×薄弱交叉点专项刷题，正确率稳定后再扩到中频域。'],
      ['冲刺', '整卷模拟限时，低频域只做取舍复盘，不再开新坑。'],
    ],
    freqTitle: '考频洞察（综合域）', freqItems: null,
    selfTest: '速记自测：合上精讲，口述本域三个易混概念的区别，说不清的点专项刷题。',
  },
  case: {
    title: '案例分析', predKey: 'case',
    tiers: [
      ['保底', '先练读题四步：圈约束、找矛盾、选方案、写取舍理由。'],
      ['进阶', '按方向演练（架构风格、质量属性、数据与集成），每题写满要点再看解析。'],
      ['冲刺', '整套案例限时，练答题模板自测：要点先行、结合题干、量化指标。'],
    ],
    freqTitle: '案例方向梯队', freqItems: ['架构风格与质量属性（常考方向）','数据架构与集成','微服务与云原生','安全与可靠性'],
    selfTest: '模板自测：不看答案，先写出本题的答题骨架（问题—方案—取舍—风险），再对照解析补漏。',
  },
  essay: {
    title: '论文', predKey: 'essay',
    tiers: [
      ['保底', '备好项目卡：背景、规模、量化指标先写实，提纲能默写。'],
      ['进阶', '按主题域轮换写提纲自测卡，每篇留可复用的架构决策段落。'],
      ['冲刺', '限时整篇模拟，重点练开头结尾与决策取舍段的速度。'],
    ],
    freqTitle: '论文主题域', freqItems: ['架构风格与演进','微服务与云原生','数据治理与湖仓','安全与可靠性','智能化与大模型应用'],
    selfTest: '提纲自测：抽一个主题，10 分钟写出三级提纲与两个量化指标，写不出就回精讲补。',
  },
} as const;

interface SubjectCase extends CaseRecommendationInput { questions: unknown[] }
interface SubjectEssay { id: number; title: string; topic: string; status: string; wordCheck: { bodyCount: number } }

function SubjectPrep({ subject, go, onOpenCase, onOpenEssay }: {
  subject: keyof typeof SUBJECT_META;
  go: (v: View, kp?: string, modePreset?: string) => void;
  onOpenCase?: (caseId: number) => void;
  onOpenEssay?: (target: EssayRecommendation) => void;
}) {
  const meta = SUBJECT_META[subject];
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [points, setPoints] = useState<KnowledgePoint[]>([]);
  // 案例/论文推荐只用本科目真实数据；null=加载中，[]=明确空态（#107）。
  const [subjectCases, setSubjectCases] = useState<SubjectCase[] | null>(null);
  const [essayRecs, setEssayRecs] = useState<EssayRecommendation[] | null>(null);
  const [recLoadError, setRecLoadError] = useState(false);
  useEffect(() => {
    // 科目切换/卸载后晚响应不写回，避免上一科目推荐串到当前科目。
    let cancelled = false;
    let recSeq = 0;
    void api<Dashboard>('/api/dashboard').then((d) => { if (!cancelled) setDash(d); }).catch(() => { if (!cancelled) setDash(null); });
    void api<{ points: KnowledgePoint[] }>('/api/knowledge/map').then((d) => { if (!cancelled) setPoints(d.points); }).catch(() => { if (!cancelled) setPoints([]); });
    const loadRecs = () => {
      const seq = ++recSeq;
      const stale = () => cancelled || seq !== recSeq;
      if (subject === 'case') {
        void api<{ cases: SubjectCase[] }>('/api/cases')
          .then((d) => { if (!stale()) { setSubjectCases(d.cases); setRecLoadError(false); } })
          .catch(() => { if (!stale()) { setSubjectCases([]); setRecLoadError(true); } });
      }
      if (subject === 'essay') {
        void Promise.all([
          api<{ topics: string[] }>('/api/essays/meta'),
          api<{ essays: SubjectEssay[] }>('/api/essays'),
        ]).then(([metaRes, essayRes]) => {
          if (stale()) return;
          setEssayRecs(recommendEssays(
            metaRes.topics,
            essayRes.essays.map((e) => ({ ...e, bodyCount: e.wordCheck.bodyCount })),
          ));
          setRecLoadError(false);
        }).catch(() => { if (!stale()) { setEssayRecs([]); setRecLoadError(true); } });
      }
    };
    loadRecs();
    // 同页案例提交/论文保存后刷新推荐实际记录，避免标示过期。
    window.addEventListener('archlab:subject-recs-refresh', loadRecs);
    return () => {
      cancelled = true;
      window.removeEventListener('archlab:subject-recs-refresh', loadRecs);
    };
  }, [subject]);
  const pred = dash?.prediction.subjects.find((s) => s.subject === meta.predKey);
  const highWeak = points
    .filter((p) => p.frequencyTier === 'high' || p.frequencyTier === 'hotspot')
    .sort((a, b) => (a.decayedMastery ?? a.mastery ?? 1) - (b.decayedMastery ?? b.mastery ?? 1))
    .slice(0, 5);
  const domainFreq = new Map<string, number>();
  for (const p of points) domainFreq.set(p.domainName, (domainFreq.get(p.domainName) ?? 0) + (p.examFrequency || 0));
  const topDomains = [...domainFreq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxFreq = Math.max(1, ...topDomains.map(([, v]) => v));
  return (
    <section>
      <div className="panel">
        <h2>{meta.title}</h2>
        <p className="muted">真实水平、考频洞察、分档行动、防遗忘四区；样本不足不编造分数。</p>
      </div>
      <div className="subject-zones">
        <article className="panel subject-zone">
          <h3>我的真实水平</h3>
          {pred && pred.score !== null ? (
            <p>预估 <strong>{pred.low}–{pred.high} 分</strong>（点估计 {pred.score}，{pred.confidenceLabel}）· {pred.passOutlook}</p>
          ) : (
            <p>{pred?.suggestions[0] ?? '样本不足，先完成一组刷题或一次模拟再看。'}</p>
          )}
          <p className="muted">全站口径：累计答题 {dash?.attemptsTotal ?? '—'} · 正确率 {pct(dash?.accuracy ?? null)} · 平均掌握度 {pct(dash?.averageMastery ?? null)}</p>
          {dash && dash.weakPoints.length > 0 && (
            <p className="muted">全站薄弱点（综合知识选择题口径）{dash.weakPoints.length} 个，最弱：{dash.weakPoints[0].name}（掌握度 {pct(dash.weakPoints[0].mastery)}，已答 {dash.weakPoints[0].attempts} 题）</p>
          )}
        </article>
        <article className="panel subject-zone">
          <h3>{meta.freqTitle}</h3>
          {meta.freqItems ? (
            <>
              <ul className="tasks">{meta.freqItems.map((item) => <li key={item}><span>{item}</span></li>)}</ul>
              <p className="muted">本站暂无本科目逐年考频统计数据，以上为方向/主题域清单，不编造频率数字。</p>
            </>
          ) : topDomains.length > 0 ? (
            <ul className="freq-bars">
              {topDomains.map(([name, v]) => (
                <li key={name}><span>{name}</span><span className="freq-bar" style={{ width: `${Math.round((v / maxFreq) * 100)}%` }} /></li>
              ))}
            </ul>
          ) : <p className="muted">考频数据加载中。</p>}
          {!meta.freqItems && <p className="muted">口径：本站知识点考频标注汇总，非官方统计。</p>}
          {subject === 'case' && (
            <>
              <p>推荐案例（真实已审核案例，未练优先）：</p>
              {subjectCases === null ? (
                <p className="muted">案例加载中。</p>
              ) : subjectCases.length === 0 ? (
                <p className="muted">{recLoadError
                  ? '案例推荐加载失败，未跳转；下方案例列表与推荐使用同一数据、同样无法加载，请刷新或重新加载重试。'
                  : '暂无可练的已审核案例，不会跳转到综合选择题冒充案例训练；案例审核通过后会出现在这里。'}</p>
              ) : (
                <div className="subject-recs">
                  {recommendCases(subjectCases).map((c) => (
                    <button key={c.id} className="kp-card" onClick={() => onOpenCase?.(c.id)}>
                      <span className="kp-name">{c.title}</span>
                      <span className="muted">
                        {c.kpName ? `${c.kpName} · ` : ''}{caseRecordLabel(c)} · 点击打开该案例专项演练
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {subject === 'essay' && (
            <>
              <p>推荐论文演练（已有主题与稿件）：</p>
              {essayRecs === null ? (
                <p className="muted">论文主题加载中。</p>
              ) : essayRecs.length === 0 ? (
                <p className="muted">{recLoadError
                  ? '论文推荐加载失败，未跳转；请刷新重试，下方写作区仍可直接建稿（主题与已有稿件列表可能未加载）。'
                  : '暂无论文主题与稿件，不会跳转到综合选择题冒充论文训练；主题或稿件出现后会在这里推荐。'}</p>
              ) : (
                <div className="subject-recs">
                  {essayRecs.map((r) => (
                    <button
                      key={r.kind === 'essay' ? `essay-${r.essayId}` : `topic-${r.topic}`}
                      className="kp-card" onClick={() => onOpenEssay?.(r)}
                    >
                      <span className="kp-name">{r.label}</span>
                      <span className="muted">{r.note} · 点击定位论文写作区</span>
                    </button>
                  ))}
                </div>
              )}
              <p className="muted">论文无可信本科目掌握数据，不展示综合知识百分比冒充论文薄弱度。</p>
            </>
          )}
          {highWeak.length > 0 && (
            <>
              <p>{subject === 'comprehensive' ? '高频×薄弱优先补：' : '综合知识基础补强（选择题）：'}</p>
              {subject !== 'comprehensive' && (
                <p className="muted">以下为综合知识掌握度，不是案例/论文薄弱度；点击进入选择题刷题。</p>
              )}
              <div className="toolbar">
                {highWeak.map((p) => (
                  <button key={p.slug} className="ghost small" onClick={() => go('quiz', p.slug)}>
                    {p.name}（{p.attempts > 0 ? pct(p.decayedMastery ?? p.mastery) : '未测'}）
                  </button>
                ))}
              </div>
            </>
          )}
        </article>
        <article className="panel subject-zone">
          <h3>分档行动</h3>
          <ul className="tasks">
            {meta.tiers.map(([tier, action]) => <li key={tier}><span><strong>{tier}</strong>：{action}</span></li>)}
          </ul>
          <p className="muted">{meta.selfTest}</p>
        </article>
        <article className="panel subject-zone">
          <h3>防遗忘（全站/综合知识）</h3>
          <p>到期记忆卡 <strong>{dash?.reviewDue ?? '—'}</strong> 张 · 待复测 <strong>{dash?.retestDue ?? 0}</strong> 个知识点</p>
          <p className="muted">学新内容前先清到期复习；学过的点超过两周未验证会进待复测。到期记忆卡与变式复测为全站/综合知识口径，不冒充案例/论文专项复测。</p>
          <div className="toolbar">
            <button className="ghost small" onClick={() => go('wrongreview')}>到期复习（全站记忆卡）</button>
            <button className="ghost small" onClick={() => go('quiz', undefined, 'variant')}>综合知识变式复测（选择题）</button>
            <button className="ghost small" onClick={() => go('simulation')}>整科模拟</button>
          </div>
        </article>
      </div>
    </section>
  );
}

function SettingsHome({ user }: { user: User }) {
  const [section, setSectionState] = useState<'home' | 'bank' | 'ai' | 'users'>(() =>
    window.location.hash === '#/settings/ai' ? 'ai'
    : window.location.hash === '#/settings/users' ? 'users'
    : window.location.hash === '#/settings/bank' ? 'bank' : 'home');
  const setSection = (next: 'home' | 'bank' | 'ai' | 'users') => {
    setSectionState(next);
    if (next !== 'home') window.location.hash = `#/settings/${next}`;
  };
  const [bankTab, setBankTab] = useState<'bank' | 'import' | 'review'>('bank');
  const admin = user.role === 'admin';
  if (!admin) return <section className="panel"><h2>设置</h2><p className="muted">题库、AI 设置与用户管理仅管理员可用；改密码在学习报告账号信息区。</p></section>;
  if (section === 'ai') return <><button className="ghost small" onClick={() => setSection('home')}>← 设置</button><AiSettingsView /></>;
  if (section === 'users') return <><button className="ghost small" onClick={() => setSection('home')}>← 设置</button><UsersView /></>;
  if (section === 'bank') return (
    <>
      <button className="ghost small" onClick={() => setSection('home')}>← 设置</button>
      <div className="toolbar" role="group" aria-label="题库分区">
        <button className={bankTab === 'bank' ? '' : 'ghost'} onClick={() => setBankTab('bank')}>题库管理</button>
        <button className={bankTab === 'import' ? '' : 'ghost'} onClick={() => setBankTab('import')}>导入</button>
        <button className={bankTab === 'review' ? '' : 'ghost'} onClick={() => setBankTab('review')}>审核</button>
      </div>
      {bankTab === 'bank' && <BankView />}
      {bankTab === 'import' && <ImportView />}
      {bankTab === 'review' && <ReviewView />}
    </>
  );
  return (
    <section className="panel">
      <h2>设置</h2>
      <div className="toolbar">
        <button className="ghost" onClick={() => setSection('bank')}>题库</button>
        <button className="ghost" onClick={() => setSection('ai')}>AI 设置</button>
        <button className="ghost" onClick={() => setSection('users')}>用户管理</button>
      </div>
      <p className="muted">导入与审核在题库页内分区；改密码、备份导入与关于许可在学习报告内；深色与专注开关在顶栏。</p>
    </section>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [view, setView] = useState<View>(() => viewFromHash());
  const [routeNotice, setRouteNotice] = useState('');
  const [quizKp, setQuizKp] = useState<string | null>(null);
  const [focus, setFocus] = useState(() => localStorage.getItem('archlab-focus') === '1');
  const [error, setError] = useState('');
  const [form, setForm] = useState({ username: '', password: '', inviteCode: '' });
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [navOpen, setNavOpen] = useState(false);
  const [themePref, setThemePref] = useState<ThemePref>(loadThemePref);
  const [search, setSearch] = useState('');

  const refresh = useCallback(async () => {
    const status = await api<{ needsBootstrap: boolean }>('/api/auth/status');
    setNeedsBootstrap(status.needsBootstrap);
    try {
      const me = await api<{ user: User }>('/api/auth/me');
      setUser(me.user);
      const { settings } = await api<{ settings: Record<string, unknown> }>('/api/settings');
      if (typeof settings.focusMode === 'boolean') setFocus(settings.focusMode);
    } catch { setUser(null); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    localStorage.setItem(THEME_KEY, themePref);
    const apply = () => { document.documentElement.dataset.theme = resolveTheme(themePref); };
    apply();
    if (themePref !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [themePref]);
  useEffect(() => {
    document.title = focus ? '学习笔记' : '架构师学习台 · ArchLab';
    localStorage.setItem('archlab-focus', focus ? '1' : '0');
  }, [focus]);

  const toggleFocus = async () => {
    const next = !focus;
    setFocus(next);
    try {
      await api('/api/settings', { method: 'PUT', body: JSON.stringify({ focusMode: next }) });
    } catch { /* 本地已保存，服务端同步失败不阻塞 */ }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    try {
      if (needsBootstrap) await api('/api/auth/bootstrap', { method: 'POST', body: JSON.stringify(form) });
      else if (mode === 'register') await api('/api/auth/register', { method: 'POST', body: JSON.stringify(form) });
      else await api('/api/auth/login', { method: 'POST', body: JSON.stringify(form) });
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : '操作失败'); }
  };
  const [quizModePreset, setQuizModePreset] = useState<string | undefined>(undefined);
  const [quizPlanBudget, setQuizPlanBudget] = useState<PlanBudget | null>(() => parsePlanBudget(hashQuery().get('plan')));
  // #107：三科备考推荐定位到同页案例/论文区，hash 保持本科目，不跳综合刷题。
  const [caseOpenRequest, setCaseOpenRequest] = useState<{ caseId: number; nonce: number } | null>(null);
  const [essayOpenRequest, setEssayOpenRequest] = useState<{ target: EssayRecommendation; nonce: number } | null>(null);
  const openNonce = useRef(0);
  const logout = async () => {
    setCaseOpenRequest(null);
    setEssayOpenRequest(null);
    await api('/api/auth/logout', { method: 'POST' });
    setUser(null);
  };
  // #115 退回修复：一次性打开请求由子组件按 nonce 精确消费清空；
  // 离开本科目或换账号时清空未消费请求，重新进入不重放旧推荐。
  const consumeCaseOpenRequest = useCallback((nonce: number) => {
    setCaseOpenRequest((prev) => (prev?.nonce === nonce ? null : prev));
  }, []);
  const consumeEssayOpenRequest = useCallback((nonce: number) => {
    setEssayOpenRequest((prev) => (prev?.nonce === nonce ? null : prev));
  }, []);
  useEffect(() => {
    if (view !== 'casesubject') setCaseOpenRequest(null);
    if (view !== 'essaysubject') setEssayOpenRequest(null);
  }, [view]);
  useEffect(() => {
    setCaseOpenRequest(null);
    setEssayOpenRequest(null);
  }, [user?.id]);
  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.split('?')[0];
      const valid = hash === '' || hash in ROUTE_VIEW || hash.startsWith('#/lessons/');
      setView(viewFromHash());
      if (hash === '#/practice') setQuizPlanBudget(parsePlanBudget(hashQuery().get('plan')));
      if (!valid) setRouteNotice('链接无效，已回到今日学习。');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const go = (next: View, kpSlug?: string, modePreset?: string, planBudget?: PlanBudget) => {
    setQuizModePreset(modePreset);
    setQuizPlanBudget(planBudget ?? null);
    setQuizKp(kpSlug ?? null);
    const target = LEGACY_VIEW[next] ?? next;
    setView(target);
    const route = target === 'quiz' && planBudget
      ? `#/practice?mode=smart&plan=${planBudget}` : VIEW_ROUTE[target];
    if (route && window.location.hash !== route) window.location.hash = route;
    setNavOpen(false);
    setSearch('');
  };

  if (!user) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <h1>架构师学习台</h1>
          <p className="subtitle">ArchLab · 系统架构设计师备考工作台</p>
          {needsBootstrap && <p className="hint">首次使用：创建管理员账号。</p>}
          <form onSubmit={submit}>
            <label>用户名
              <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="username" required />
            </label>
            <label>密码
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
                autoComplete={mode === 'login' && !needsBootstrap ? 'current-password' : 'new-password'} required />
            </label>
            {!needsBootstrap && mode === 'register' && (
              <label>邀请码
                <input value={form.inviteCode} onChange={(e) => setForm({ ...form, inviteCode: e.target.value })} required />
              </label>
            )}
            {error && <p className="error">{error}</p>}
            <button type="submit">{needsBootstrap ? '创建管理员并登录' : mode === 'register' ? '注册并登录' : '登录'}</button>
          </form>
          {!needsBootstrap && (
            <button className="link-button" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
              {mode === 'login' ? '有邀请码？注册账号' : '已有账号？去登录'}
            </button>
          )}
        </section>
      </main>
    );
  }

  interface NavItem { view: View; label: string; icon: IconName }
  const navGroups: { title: string; items: NavItem[] }[] = [
    {
      title: '学习',
      items: [
        { view: 'dashboard', label: focus ? '概览' : '今日学习', icon: 'dashboard' },
      ],
    },
    {
      title: '练习',
      items: [
        { view: 'quiz', label: '刷题', icon: 'quiz' },
        { view: 'knowledge', label: '知识精讲', icon: 'knowledge' },
        { view: 'wrongreview', label: '错题复习', icon: 'cards' },
        { view: 'simulation', label: '全真模拟', icon: 'simulation' },
      ],
    },
    {
      title: '三科备考',
      items: [
        { view: 'comprehensive', label: '综合知识', icon: 'papers' },
        { view: 'casesubject', label: '案例分析', icon: 'case' },
        { view: 'essaysubject', label: '论文', icon: 'essay' },
      ],
    },
    {
      title: '资料与进度',
      items: [
        { view: 'papers', label: '真题与考点', icon: 'papers' },
        { view: 'report', label: '学习报告', icon: 'progress' },
      ],
    },
    ...(!focus
      ? [{
          title: '系统',
          items: [
            { view: 'settings' as View, label: '设置', icon: 'aisettings' as IconName },
          ],
        }]
      : []),
  ];
  const allNav = navGroups.flatMap((g) => g.items.map((item) => ({ ...item, group: g.title })));
  const current = allNav.find((item) => item.view === view);
  const searchHits = search.trim()
    ? allNav.filter((item) => item.label.includes(search.trim()) || item.group.includes(search.trim()))
    : [];
  return (
    <main className={`${focus ? 'shell focus' : 'shell'}${navOpen ? ' nav-open' : ''}`}>
      <button className="nav-backdrop" aria-label="关闭导航" onClick={() => setNavOpen(false)} />
      <aside className="sidebar">
        <div className="brand">
          <h1>{focus ? '学习笔记' : '架构师学习台'}</h1>
          {!focus && <div className="brand-sub">ARCHLAB</div>}
        </div>
        <nav aria-label="主导航">
          {navGroups.map((group) => (
            <div key={group.title} className="nav-group">
              <p className="nav-group-title">{group.title}</p>
              {group.items.map((item) => (
                <button
                  key={item.view}
                  className={view === item.view ? 'nav active' : 'nav'}
                  aria-current={view === item.view ? 'page' : undefined}
                  onClick={() => go(item.view)}
                >
                  <span className="nav-icon"><NavIcon name={item.icon} /></span>
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          {!focus && (
            <div className="who">{user.displayName || user.username}（{user.role === 'admin' ? '管理员' : '成员'}）</div>
          )}
          <div className="theme-switch" role="group" aria-label="外观主题">
            {([
              { pref: 'light', label: '浅色', icon: 'sun' },
              { pref: 'dark', label: '深色', icon: 'moon' },
              { pref: 'system', label: '跟随系统', icon: 'monitor' },
            ] as { pref: ThemePref; label: string; icon: IconName }[]).map((option) => (
              <button
                key={option.pref}
                className={themePref === option.pref ? 'theme-option active' : 'theme-option'}
                aria-pressed={themePref === option.pref}
                title={option.label}
                onClick={() => setThemePref(option.pref)}
              >
                <NavIcon name={option.icon} />
                <span>{option.label}</span>
              </button>
            ))}
          </div>
          <button className="nav" onClick={() => void toggleFocus()}>
            <span className="nav-icon"><NavIcon name="focus" /></span>
            {focus ? '退出专注模式' : '专注模式'}
          </button>
          {!focus && (
            <button className="nav" onClick={() => void logout()}>
              <span className="nav-icon"><NavIcon name="logout" /></span>
              退出登录
            </button>
          )}
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <button className="ghost small menu-button" aria-label="打开导航" onClick={() => setNavOpen(true)}><NavIcon name="menu" /></button>
          <div className="breadcrumb">
            {current && <span className="crumb-group">{current.group} / </span>}
            {view === 'insight' ? 'AI 辅导与诊断' : current?.label ?? '今日学习'}
          </div>
          {!focus && (
            <div className="topbar-search">
              <input
                placeholder="搜索功能…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="搜索功能"
              />
              {searchHits.length > 0 && (
                <div className="search-results">
                  {searchHits.map((item) => (
                    <button key={item.view} onClick={() => go(item.view)}>
                      {item.group} · {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </header>
        <div className="content">
      {user.mustChangePassword && view !== 'report' && (
        <div className="panel"><p className="error">当前为临时密码，必须先修改密码后继续使用。</p>
        <button onClick={() => go('report')}>去改密码</button></div>
      )}
      {routeNotice && <p className="hint" role="status">{routeNotice}</p>}
      {view === 'dashboard' && <DashboardView go={go} focus={focus} />}
      {view === 'quiz' && <QuizView key={`${quizKp ?? ''}-${quizModePreset ?? 'mixed'}-${quizPlanBudget ?? 'free'}`} initialKp={quizKp} initialMode={quizModePreset} focus={focus} username={user.username} planBudget={quizPlanBudget} go={go} />}
      {view === 'knowledge' && <KnowledgeView onVariant={(slug) => go('quiz', slug)} />}
      {view === 'cards' && <CardsView />}
      {view === 'simulation' && <SimulationView focus={focus} />}
      {view === 'case' && <CaseView focus={focus} />}
      {view === 'essay' && <EssayView focus={focus} />}
      {view === 'papers' && <PapersView focus={focus} />}
      {view === 'wrongreview' && (
        <section>
          <div className="panel">
            <h2>错题复习</h2>
            <p className="muted">错题本（最近答错优先）、记忆卡（到期队列，四档评分，先回忆原理后看选项）、薄弱回炉（变式验证）三区集中在这里。</p>
            <div className="toolbar" aria-label="错题复习三区">
              <button className="ghost" onClick={() => go('quiz', undefined, 'wrong')}>错题本：错题攻坚</button>
              <button className="ghost" onClick={() => go('quiz', undefined, 'variant')}>薄弱回炉：变式验证</button>
              <button className="ghost" onClick={() => go('knowledge')}>薄弱知识点精讲</button>
            </div>
            <p className="muted">复习完成率与遗忘率以到期卡清零情况为准，样本不足时不编造指标。</p>
          </div>
          <ErrorCategoryPanel go={go} />
          <WrongGroups go={go} />
          <CardsView />
        </section>
      )}
      {view === 'comprehensive' && (
        <section>
          <SubjectPrep subject="comprehensive" go={go} />
          <div className="panel">
            <div className="toolbar">
              <button onClick={() => go('quiz')}>定向刷题</button>
              <button className="ghost" onClick={() => go('papers')}>真题卷</button>
              <button className="ghost" onClick={() => go('knowledge')}>考点精讲</button>
              <button className="ghost" onClick={() => go('report')}>掌握概览</button>
            </div>
          </div>
        </section>
      )}
      {view === 'casesubject' && (
        <section>
          <SubjectPrep subject="case" go={go}
            onOpenCase={(caseId) => setCaseOpenRequest({ caseId, nonce: ++openNonce.current })} />
          <CaseView focus={focus} openRequest={caseOpenRequest}
            onConsumeOpenRequest={consumeCaseOpenRequest} />
        </section>
      )}
      {view === 'essaysubject' && (
        <section>
          <SubjectPrep subject="essay" go={go}
            onOpenEssay={(target) => setEssayOpenRequest({ target, nonce: ++openNonce.current })} />
          <div className="panel">
            <div className="toolbar">
              <button className="ghost" onClick={() => go('knowledge')}>热点提纲（精讲）</button>
            </div>
          </div>
          <EssayView focus={focus} openRequest={essayOpenRequest}
            onConsumeOpenRequest={consumeEssayOpenRequest} />
        </section>
      )}
      {view === 'report' && (
        <section>
          {!focus && (
            <div className="panel">
              <h3>AI 辅导与诊断</h3><p className="muted">问概念、诊断薄弱点，生成复习计划。</p>
              <button className="ghost small" onClick={() => go('insight')}>打开 AI 辅导与诊断</button>
            </div>
          )}
          <ProfileView user={user} focus={focus} go={go} />
          {!focus && <ErrorCategoryPanel go={go} />}
          {!focus && <GrowthView />}
          {!focus && (
            <section className="card">
              <h3>关于与许可</h3>
              <p>架构师学习台 · ArchLab V1.0.0，作者 lutao © 2026。第三方声明见 THIRD_PARTY_NOTICES.md。</p>
            </section>
          )}
        </section>
      )}
      {view === 'settings' && !focus && (
        <SettingsHome user={user} />
      )}
      {view === 'bank' && user.role === 'admin' && <BankView />}
      {view === 'import' && user.role === 'admin' && <ImportView />}
      {view === 'review' && user.role === 'admin' && <ReviewView />}
      {view === 'insight' && <InsightView />}
      {view === 'growth' && !focus && <GrowthView />}
      {view === 'aisettings' && user.role === 'admin' && !focus && <AiSettingsView />}
      {view === 'progress' && <ProfileView user={user} focus={focus} go={go} />}
      {view === 'users' && user.role === 'admin' && !focus && <UsersView />}
      {view === 'about' && !focus && (
        <section className="card">
          <h2>关于 ArchLab</h2>
          <p>架构师学习台 · ArchLab V1.0.0</p>
          <p>
            软考系统架构设计师备考工作台：以理解架构知识点原理为核心，覆盖综合知识、
            案例分析与论文三科，支持知识精讲、变式训练、SM-2 间隔复习、全真模拟、
            题源可信度审核与三科分数预测。
          </p>
          <p>作者：lutao © 2026，保留所有权利。</p>
          <p>使用说明见仓库 docs/manual.md；第三方组件声明见 THIRD_PARTY_NOTICES.md。</p>
        </section>
      )}
        </div>
        {!focus && <footer>© 2026 lutao · ArchLab V1.0.0</footer>}
      </div>
    </main>
  );
}
