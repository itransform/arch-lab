// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, pct } from './api.js';
import {
  formatRemaining, isExpired, parseStartedAt, persistedDurationMinutes, remainingMs, resolveDurations,
  sanitizeDurationMinutes, timerLevel, type ExamSubject,
} from './examTimer.js';
import { useConfirm } from './ConfirmDialog.js';
import { Select } from './Select.js';
import { AnswerCard } from './AnswerCard.js';
import { simAnswerState, simChoiceBadge, simItemDone } from './simAnswerState.js';
import { draftPayload, encodeDraft, recoverDraft, type DraftAnswers } from './simulationDraft.js';
import {
  hasUnsavedCaseDraft, hasUnsavedEssayDraft,
  type CaseDraftSnapshot, type EssayFormSnapshot, type EssayRecommendation,
} from './subjectPrep.js';

const scrollToId = (id: string) => {
  window.setTimeout(() => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 0);
};

/**
 * M3 考试闭环前端：全真模拟三科、案例演练、论文、真题卷。
 * 专注模式下同样可用（隐藏品牌与游戏化元素由外层 shell 控制）。
 */

interface SimItem {
  id: number; position: number; kind: 'choice' | 'case' | 'essay';
  prompt: string; options: string[]; selected: string[]; answerText: string;
  selfScore: number | null; maxScore: number;
  answer?: string[]; explanation?: string; score?: number; correct?: boolean | null;
}
interface Simulation {
  id: number; subject: ExamSubject; subjectLabel: string; title: string; status: string;
  startedAt: string;
  durationMinutes?: number | null; serverNowMs?: number;
  score: number | null; maxScore: number; correctCount: number | null;
  questionCount: number; degradedReason: string | null; items: SimItem[];
}
interface SimSummary {
  id: number; subject: ExamSubject; subjectLabel: string; status: string; score: number | null; startedAt: string;
  maxScore: number; questionCount: number; durationMinutes?: number | null;
}

const DURATIONS_KEY = 'archlab-exam-durations';

function loadDurations(): Record<ExamSubject, number> {
  try {
    return resolveDurations(JSON.parse(localStorage.getItem(DURATIONS_KEY) ?? 'null'));
  } catch { return resolveDurations(null); }
}

export function SimulationView({ focus }: { focus: boolean }) {
  const [subject, setSubjectState] = useState<ExamSubject>(() => {
    const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('subject');
    return (['comprehensive', 'case', 'essay'].includes(q ?? '') ? q : 'comprehensive') as ExamSubject;
  });
  const setSubject = (next: ExamSubject) => { setSubjectState(next); window.location.hash = `#/exam?subject=${next}`; };
  const { confirm, dialog } = useConfirm();
  const itemsRef = useRef<HTMLDivElement>(null);
  const [currentItem, setCurrentItem] = useState(0);
  const [simPage, setSimPage] = useState(0);
  const [sim, setSim] = useState<Simulation | null>(null);
  const [history, setHistory] = useState<SimSummary[]>([]);
  const [answers, setAnswers] = useState<DraftAnswers>({});
  const [draftConflicts, setDraftConflicts] = useState<DraftAnswers>({});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  // 本机配置只用于新开考；恢复时只认服务端持久化的本卷时长。
  const [durations, setDurations] = useState<Record<ExamSubject, number>>(loadDurations);
  const [durationText, setDurationText] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [timerNotice, setTimerNotice] = useState('');
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const serverAnswersRef = useRef<DraftAnswers>({});
  const conflictsRef = useRef<DraftAnswers>({});
  const currentSimId = useRef(0);
  const submittingRef = useRef(0);
  const syncQueue = useRef<Promise<void>>(Promise.resolve());
  const persistDraft = useCallback((id: number) => {
    const key = `archlab-sim-draft:${id}`;
    try {
      const encoded = encodeDraft(serverAnswersRef.current, answersRef.current, conflictsRef.current);
      if (encoded === null) localStorage.removeItem(key);
      else localStorage.setItem(key, encoded);
    } catch { setError('本机草稿保存失败，请及时保存到服务器。'); }
  }, []);
  const warnedRef = useRef<{ simId: number; level: string }>({ simId: 0, level: 'normal' });
  const autoSubmittedRef = useRef(0);

  const refreshHistory = useCallback(async () => {
    const data = await api<{ simulations: SimSummary[] }>('/api/simulations');
    setHistory(data.simulations);
  }, []);

  const adopt = useCallback((simulation: Simulation) => {
    setSim(simulation);
    const serverAnswers = Object.fromEntries(simulation.items.map((i) => [
      i.id,
      {
        selected: i.selected, answerText: i.answerText,
        selfScore: i.selfScore === null ? '' : String(i.selfScore),
      },
    ]));
    currentSimId.current = simulation.id;
    serverAnswersRef.current = serverAnswers;
    let local: unknown = null;
    if (simulation.status === 'in_progress') {
      try { local = JSON.parse(localStorage.getItem(`archlab-sim-draft:${simulation.id}`) ?? 'null'); }
      catch { /* 损坏缓存不覆盖服务器数据 */ }
    }
    const recovered = recoverDraft(serverAnswers, local);
    answersRef.current = recovered.answers;
    conflictsRef.current = recovered.conflicts;
    setAnswers(recovered.answers);
    setDraftConflicts(recovered.conflicts);
    if (simulation.status === 'in_progress') persistDraft(simulation.id);
    warnedRef.current = { simId: simulation.id, level: 'normal' };
    setTimerNotice('');
    const localNow = Date.now();
    const offset = typeof simulation.serverNowMs === 'number' && Number.isFinite(simulation.serverNowMs)
      ? simulation.serverNowMs - localNow : 0;
    setClockOffsetMs(offset);
    setNow(localNow + offset);
    if (simulation.status === 'in_progress' &&
        (persistedDurationMinutes(simulation.durationMinutes) === null || !Number.isFinite(parseStartedAt(simulation.startedAt)))) {
      setTimerNotice('本卷缺少可信开考时长或时间，无法安全倒计时；请继续作答并手动交卷。');
    }
  }, [persistDraft]);

  useEffect(() => {
    void refreshHistory();
    // 刷新页面后自动恢复进行中的模拟考（含剩余时间与已存草稿）。
    void api<{ simulation: Simulation | null }>('/api/simulations/active')
      .then((d) => { if (d.simulation) adopt(d.simulation); })
      .catch(() => {});
    // /active 为服务端唯一进行中试卷，避免本地旧 ID 发起第二次恢复覆盖答案。
  }, [refreshHistory, adopt]);

  const start = async () => {
    setError(''); setMsg('');
    try {
      const data = await api<{ simulation: Simulation }>('/api/simulations', {
        method: 'POST', body: JSON.stringify({ subject, durationMinutes: durations[subject] }),
      });
      adopt(data.simulation);
    } catch (err) { setError(err instanceof Error ? err.message : '开考失败'); }
  };
  const open = async (id: number) => {
    setError('');
    try {
      const data = await api<{ simulation: Simulation }>(`/api/simulations/${id}`);
      adopt(data.simulation);
      if (data.simulation.status === 'in_progress') {
        setMsg('已恢复进行中试卷：题目、已答进度与剩余时间如下。');
      }
      // 题目区在记录列表上方，点「继续作答」后滚动定位，避免无反馈感。
      requestAnimationFrame(() => itemsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (err) {
      setError(err instanceof Error ? `打开试卷失败：${err.message}` : '打开试卷失败');
    }
  };
  const syncDraft = useCallback((targetId: number) => {
    const job = syncQueue.current.then(async () => {
      if (currentSimId.current !== targetId || submittingRef.current === targetId ||
          Object.keys(conflictsRef.current).length) return;
      const sent = draftPayload(serverAnswersRef.current, answersRef.current);
      if (!sent.length) return;
      const sentValues = Object.fromEntries(sent.map(item => [item.itemId, answersRef.current[item.itemId]]));
      await api(`/api/simulations/${targetId}/answers`, {
        method: 'PUT', body: JSON.stringify({ answers: sent }),
      });
      if (currentSimId.current === targetId) {
        // 只确认本次提交的值，后续输入和未修改的服务器答案不被整卷覆盖。
        serverAnswersRef.current = { ...serverAnswersRef.current, ...sentValues };
        persistDraft(targetId);
      }
    });
    syncQueue.current = job.catch(() => {});
    return job;
  }, [persistDraft]);
  const save = async () => {
    if (!sim || Object.keys(conflictsRef.current).length) return;
    try {
      await syncDraft(sim.id);
      setMsg('草稿已保存，可分段继续作答。');
    } catch (err) { setError(err instanceof Error ? err.message : '保存失败'); }
  };
  const doSubmit = useCallback(async (target: Simulation, auto: boolean) => {
    if (Object.keys(conflictsRef.current).length || submittingRef.current === target.id) return;
    submittingRef.current = target.id;
    try {
      await syncQueue.current;
      if (currentSimId.current !== target.id || Object.keys(conflictsRef.current).length) return;
      const data = await api<{ simulation: Simulation }>(`/api/simulations/${target.id}/submit`, {
        method: 'POST', body: JSON.stringify({ answers: draftPayload(serverAnswersRef.current, answersRef.current), auto }),
      });
      localStorage.removeItem(`archlab-sim-draft:${target.id}`);
      adopt(data.simulation);
      setTimerNotice('');
      setMsg(auto
        ? `考试时间到，已自动交卷（未答题目按空答计）：${data.simulation.score} / ${data.simulation.maxScore} 分。`
        : `已交卷：${data.simulation.score} / ${data.simulation.maxScore} 分。`);
      void refreshHistory();
    } catch (err) {
      // 自动交卷失败不反复重试，保留草稿；服务器拒绝提前/无快照交卷。
      if (auto) setTimerNotice('自动交卷未成功，请刷新核对剩余时间，或手动交卷。');
      setError(err instanceof Error ? err.message : '交卷失败');
    } finally {
      submittingRef.current = 0;
    }
  }, [adopt, refreshHistory]);
  const submit = async () => {
    if (!sim || Object.keys(conflictsRef.current).length) return;
    if (!(await confirm({ title: '确认交卷', message: `交卷后不可修改，将立即判分并揭示答案与解析。${sim ? `还有 ${sim.items.filter((it) => { const a = answers[it.id]; return !a || (a.selected.length === 0 && a.answerText.trim() === ''); }).length} 题未答（第 ${sim.items.filter((it) => { const a = answers[it.id]; return !a || (a.selected.length === 0 && a.answerText.trim() === ''); }).map((it) => it.position).join('、') || '无'} 题），未答按空答计。` : ''}`, confirmLabel: '交卷' }))) return;
    await doSubmit(sim, false);
  };

  const submitted = sim?.status === 'submitted';
  const inProgress = sim?.status === 'in_progress';
  const activeDuration = inProgress ? persistedDurationMinutes(sim?.durationMinutes) : null;
  const startedAtMs = sim ? parseStartedAt(sim.startedAt) : Number.NaN;
  const leftMs = sim && inProgress && activeDuration !== null
    ? remainingMs(startedAtMs, activeDuration, now)
    : Number.NaN;
  const level = timerLevel(leftMs);

  // 每秒刷新倒计时；剩余时间始终由开考时间戳推导，切后台/刷新不漂移。
  useEffect(() => {
    if (!sim || !inProgress || activeDuration === null) return;
    setNow(Date.now() + clockOffsetMs);
    const timer = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 1000);
    return () => window.clearInterval(timer);
  }, [sim?.id, inProgress, activeDuration, clockOffsetMs]);

  // 剩 15 / 5 分钟各提醒一次；超时自动交卷（走现有交卷接口，未答按空答，
  // 服务端判分与防重复交卷逻辑不变）。
  useEffect(() => {
    if (!sim || !inProgress || activeDuration === null || !Number.isFinite(leftMs) || Object.keys(draftConflicts).length) return;
    if (isExpired(startedAtMs, activeDuration, now)) {
      if (autoSubmittedRef.current !== sim.id) {
        autoSubmittedRef.current = sim.id;
        setTimerNotice('考试时间到，正在自动交卷…');
        void doSubmit(sim, true);
      }
      return;
    }
    if ((level === 'warning' || level === 'critical') && warnedRef.current.level !== level) {
      // 直接跳进 critical（如刷新时只剩 3 分钟）只报 critical，不补报 warning。
      warnedRef.current = { simId: sim.id, level };
      setTimerNotice(level === 'critical'
        ? '剩余时间不足 5 分钟，请尽快收尾交卷。'
        : '剩余时间不足 15 分钟，请注意答题节奏。');
    }
  }, [sim, inProgress, activeDuration, leftMs, level, startedAtMs, now, doSubmit, draftConflicts]);

  // AL-04：输入即存本机，停输入 2 秒同步服务端；失败明示可重试。
  useEffect(() => {
    if (!sim || !inProgress) return;
    persistDraft(sim.id);
    if (Object.keys(draftConflicts).length || !draftPayload(serverAnswersRef.current, answers).length) return;
    const timer = window.setTimeout(() => {
      void syncDraft(sim.id).then(() => setMsg(`草稿已保存 ${new Date().toLocaleTimeString()}`))
        .catch(() => setError('草稿同步失败，已暂存本机，点保存草稿重试。'));
    }, 2_000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, sim?.id, inProgress, draftConflicts, persistDraft, syncDraft]);

  const resolveDraftConflict = (useLocal: boolean) => {
    if (!sim || !inProgress) return;
    if (useLocal) {
      const merged = { ...answersRef.current, ...conflictsRef.current };
      answersRef.current = merged;
      setAnswers(merged);
    }
    conflictsRef.current = {};
    setDraftConflicts({});
    persistDraft(sim.id);
  };
  const changeDuration = (value: string) => {
    setDurationText(value);
    if (value.trim() === '') return; // 允许清空重输，失焦时回退到已保存值
    const next = {
      ...durations,
      [subject]: sanitizeDurationMinutes(value, durations[subject]),
    };
    setDurations(next);
    localStorage.setItem(DURATIONS_KEY, JSON.stringify(next));
  };

  const answeredCount = sim
    ? sim.items.filter((i) => {
        const a = answers[i.id];
        return a && (a.selected.length > 0 || a.answerText.trim() !== '');
      }).length
    : 0;

  return (
    <section>
      {dialog}
      {!focus && <h2>全真模拟</h2>}
      {!focus && !inProgress && (
        <div className="sim-cards" aria-label="三科联考">
          {([
            ['comprehensive', '综合知识', '75 题'],
            ['case', '案例分析', '3 题'],
            ['essay', '论文', '1 题'],
          ] as [ExamSubject, string, string][]).map(([key, label, count]) => {
            const active = history.find((h) => h.subject === key && h.status === 'in_progress');
            const last = history.find((h) => h.subject === key && h.status === 'submitted');
            const locked = inProgress && sim?.subject !== key;
            return (
              <article key={key} className="sim-card">
                <h3>{label}</h3>
                <p className="muted">{count} · 时长 {durations[key]} 分钟</p>
                <p className="muted">
                  {active ? '进行中，可继续作答' : last ? `上次成绩 ${last.score}/${last.maxScore}` : '暂无成绩'}
                  {active && (() => {
                    const minutes = persistedDurationMinutes(active.durationMinutes);
                    if (minutes === null) return ' · 无可信时长，手动交卷';
                    const left = remainingMs(parseStartedAt(active.startedAt), minutes, now);
                    return Number.isFinite(left) ? ` · 剩余 ${formatRemaining(Math.max(0, left))}` : ' · 无可信开考时间';
                  })()}
                </p>
                {active
                  ? <button onClick={() => void open(active.id)}>继续作答</button>
                  : (
                    <button disabled={locked} title={locked ? '已有其他科目进行中，交卷或放弃后才能换科' : undefined}
                      onClick={() => { setSubject(key); void (async () => {
                        try {
                          const data = await api<{ simulation: Simulation }>('/api/simulations', {
                            method: 'POST', body: JSON.stringify({ subject: key, durationMinutes: durations[key] }),
                          });
                          adopt(data.simulation);
                        } catch (err) { setError(err instanceof Error ? err.message : '开考失败'); }
                      })(); }}>
                      开始{label}
                    </button>
                  )}
                {locked && <p className="muted">已有其他科目进行中，交卷或放弃后才能换科。</p>}
              </article>
            );
          })}
        </div>
      )}
      <div className="toolbar">
        <Select value={sim && !submitted ? sim.subject : subject} disabled={inProgress} ariaLabel="模拟考科目"
          onChange={(v) => { setSubject(v as ExamSubject); setDurationText(null); }}
          options={[
            { value: 'comprehensive', label: '综合知识（75 题）' },
            { value: 'case', label: '案例分析（3 题）' },
            { value: 'essay', label: '论文（1 题）' },
          ]} />
        <label className="self-score">
          时长（分钟）
          <input
            disabled={inProgress}
            type="number" min={1} max={600} value={inProgress ? activeDuration ?? '' : durationText ?? durations[subject]}
            placeholder={inProgress && activeDuration === null ? '未知' : undefined}
            onChange={(e) => changeDuration(e.target.value)}
            onBlur={() => setDurationText(null)}
            aria-label="模拟考时长（分钟）"
          />
        </label>
        <button disabled={inProgress} onClick={() => void start()}>开始模拟考</button>
        {inProgress && sim && <span className="muted">进行中：{sim.title}，交卷或放弃后才能换科。</span>}
        {inProgress && sim && (
          <>
            <button className="ghost" disabled={Object.keys(draftConflicts).length > 0} onClick={() => void save()}>保存草稿</button>
            <button className="ghost" onClick={() => {
              void confirm({ title: '放弃本卷', message: '放弃后本卷不计分、不进三科预测，已答内容保留在记录中但不能继续作答。', confirmLabel: '放弃本卷', danger: true }).then((ok) => {
              if (!ok) return;
              void api(`/api/simulations/${sim.id}/abandon`, { method: 'POST' })
                .then(() => { setSim(null); setMsg('已放弃本卷，可重新选科开考。'); void refreshHistory(); })
                .catch((err) => setError(err instanceof Error ? err.message : '放弃失败'));
              });
            }}>放弃本卷</button>
            <span className="muted">已答 {answeredCount}/{sim.questionCount}</span>
            {Number.isFinite(leftMs) && (
              <span
                className={`exam-timer ${level}`}
                role="timer"
                aria-label={`剩余时间 ${formatRemaining(leftMs)}`}
              >
                剩余 {formatRemaining(leftMs)}
              </span>
            )}
          </>
        )}
      </div>
      {timerNotice && !submitted && (
        <p className={level === 'critical' || level === 'expired' ? 'error' : 'hint'} role="alert">
          {timerNotice}
        </p>
      )}
      {inProgress && Object.keys(draftConflicts).length > 0 && (
        <div className="error" role="alert">
          本机草稿与服务器草稿有 {Object.keys(draftConflicts).length} 题不同，已保留双方。请先选择，避免覆盖较新的答案；处理前暂停自动保存与交卷。
          <button type="button" className="ghost" onClick={() => resolveDraftConflict(false)}>保留服务器草稿</button>
          <button type="button" className="ghost" onClick={() => resolveDraftConflict(true)}>恢复本机差异草稿</button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {msg && <p className="hint">{msg}</p>}
      {sim?.degradedReason && <p className="error">{sim.degradedReason}</p>}
      {sim && (
        <div className="quiz-layout sim-layout layout-two">
        <div ref={itemsRef} className="sim-items">
          <p className="muted">
            {sim.title} · 共 {sim.questionCount} 题 · 满分 {sim.maxScore}
            {inProgress && activeDuration !== null && Number.isFinite(startedAtMs) && ` · 时长 ${activeDuration} 分钟，超时自动交卷`}
            {submitted && ` · 得分 ${sim.score}${sim.correctCount !== null ? ` · 答对 ${sim.correctCount} 题` : ''}`}
          </p>
          {sim.items.slice(simPage * 25, simPage * 25 + 25).map((item) => {
            const a = answers[item.id] ?? { selected: [], answerText: '', selfScore: '' };
            return (
              <article key={item.id} id={`sim-item-${item.position}`} className="panel quiz-card">
                <div className="quiz-meta">
                  <span className="badge">第 {item.position} 题 · {item.maxScore} 分</span>
                  {(() => {
                    const badge = simChoiceBadge({
                      submitted, kind: item.kind, done: simItemDone(a),
                      correct: item.correct, answer: item.answer,
                    });
                    return badge && (
                      <span className={badge.warn ? 'badge warn' : 'badge'}>{badge.text}</span>
                    );
                  })()}
                  {submitted && item.kind !== 'choice' && (
                    <span className="badge">自评得分 {item.score}/{item.maxScore}</span>
                  )}
                </div>
                <pre className="exam-prompt">{item.prompt}</pre>
                {item.kind === 'choice' ? (
                  <div className="options">
                    {item.options.map((option, i) => {
                      const letter = String.fromCharCode(65 + i);
                      const cls = submitted
                        ? item.answer?.includes(letter)
                          ? 'option correct'
                          : a.selected.includes(letter) ? 'option wrong' : 'option'
                        : a.selected.includes(letter) ? 'option selected' : 'option';
                      return (
                        <button
                          key={letter} className={cls} disabled={!inProgress || Object.keys(draftConflicts).length > 0}
                          onClick={() => setAnswers((prev) => ({
                            ...prev, [item.id]: { ...a, selected: [letter] },
                          }))}
                        >
                          <strong>{letter}.</strong> {option}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <textarea
                      className="exam-text" rows={item.kind === 'essay' ? 14 : 8}
                      placeholder={item.kind === 'essay' ? '在此写作（摘要+正文）' : '在此作答'}
                      value={a.answerText} disabled={!inProgress || Object.keys(draftConflicts).length > 0}
                      onChange={(e) => setAnswers((prev) => ({
                        ...prev, [item.id]: { ...a, answerText: e.target.value },
                      }))}
                    />
                    {!submitted && (
                      <label className="self-score">
                        自评分（0–{item.maxScore}，对照参考要点诚实评估）
                        <input
                          type="number" min={0} max={item.maxScore} value={a.selfScore} disabled={!inProgress || Object.keys(draftConflicts).length > 0}
                          onChange={(e) => setAnswers((prev) => ({
                            ...prev, [item.id]: { ...a, selfScore: e.target.value },
                          }))}
                        />
                      </label>
                    )}
                  </>
                )}
                {submitted && item.explanation && (
                  <div className="result"><p className="explanation">{item.explanation}</p></div>
                )}
              </article>
            );
          })}
          {sim.items.length > 25 && (
            <div className="toolbar">
              <span className="muted">分段 {simPage + 1}/{Math.ceil(sim.items.length / 25)}（每段 25 题）</span>
              <button className="ghost" disabled={simPage === 0} onClick={() => setSimPage(simPage - 1)}>上一段</button>
              <button className="ghost" disabled={(simPage + 1) * 25 >= sim.items.length} onClick={() => setSimPage(simPage + 1)}>下一段</button>
            </div>
          )}
        </div>
        <AnswerCard
          items={sim.items.map((item) => ({
            state: simAnswerState({
              submitted, kind: item.kind,
              done: simItemDone(answers[item.id]), correct: item.correct,
            }),
          }))}
          current={currentItem}
          onJump={(i) => {
            setCurrentItem(i);
            setSimPage(Math.floor(i / 25));
            document.getElementById(`sim-item-${sim.items[i].position}`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          onSubmit={inProgress && !Object.keys(draftConflicts).length ? () => void submit() : undefined}
          submitLabel="交卷"
          extra={(
            <p className="muted">
              {sim.subject === 'comprehensive' ? '综合知识' : sim.subject === 'case' ? '案例分析' : '论文'}
              {inProgress && Number.isFinite(leftMs) && ` · 剩余 ${formatRemaining(leftMs)}`}
              {submitted && ' · 已交卷（只读）'}
              {sim.status === 'abandoned' && ' · 已放弃（只读）'}
            </p>
          )}
        />
        </div>
      )}
      {history.length > 0 && (
        <div className="panel">
          <h3>模拟记录</h3>
          <ul className="tasks">
            {history.map((h) => (
              <li key={h.id}>
                <span>
                  {h.subjectLabel} · {h.questionCount} 题 ·{' '}
                  {h.status === 'submitted' ? `${h.score}/${h.maxScore} 分` : h.status === 'abandoned' ? '已放弃（不计分）' : '进行中'} · {h.startedAt}
                </span>
                <button className="ghost small" onClick={() => void open(h.id)}>
                  {h.status === 'submitted' ? '复盘' : h.status === 'abandoned' ? '查看' : '继续作答'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

interface CaseMaterial {
  id: number; title: string; scenario: string; kpName: string | null;
  questions: { prompt: string; points: number }[]; maxScore: number;
  myDrills: number; myBest: number | null;
}
interface CaseSummary {
  totalDrills: number; averageScoreRate: number | null;
  errorTags: { tag: string; count: number }[];
  recent: { id: number; caseTitle: string; selfScore: number; maxScore: number; errorTags: string[] }[];
}

export function CaseView({ focus, openRequest }: {
  focus: boolean;
  openRequest?: { caseId: number; nonce: number } | null;
}) {
  const { confirm, dialog } = useConfirm();
  const [cases, setCases] = useState<CaseMaterial[]>([]);
  const [errorTags, setErrorTags] = useState<string[]>([]);
  const [summary, setSummary] = useState<CaseSummary | null>(null);
  const [active, setActive] = useState<CaseMaterial | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [selfScore, setSelfScore] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [reference, setReference] = useState<string[] | null>(null);
  const [msg, setMsg] = useState('');
  const [aiFeedback, setAiFeedback] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [submittedDraft, setSubmittedDraft] = useState<CaseDraftSnapshot | null>(null);
  const [casesLoaded, setCasesLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const [list, sum] = await Promise.all([
      api<{ cases: CaseMaterial[]; errorTags: string[] }>('/api/cases'),
      api<CaseSummary>('/api/cases/summary'),
    ]);
    setCases(list.cases); setErrorTags(list.errorTags); setSummary(sum); setCasesLoaded(true);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const open = (cs: CaseMaterial) => {
    setActive(cs);
    setAnswers(cs.questions.map(() => ''));
    setSelfScore(''); setTags([]); setReference(null); setMsg(''); setAiFeedback('');
    setSubmittedDraft(null);
  };
  // #107：推荐卡打开对应 id 案例；已有未提交草稿先确认，不静默覆盖。
  const openById = useCallback(async (caseId: number) => {
    const target = cases.find((c) => c.id === caseId);
    if (!target) { setMsg('该案例不在已审核列表中，未跳转。'); return; }
    if (active?.id === caseId) { scrollToId('case-drill-panel'); return; }
    if (active && hasUnsavedCaseDraft({ answers, selfScore, tags, submitted: submittedDraft })) {
      const ok = await confirm({
        title: '切换案例',
        message: `当前案例「${active.title}」有未提交的案例草稿，切换到「${target.title}」将丢弃未提交内容。确定切换？`,
        confirmLabel: '丢弃并切换', cancelLabel: '留在当前案例', danger: true,
      });
      if (!ok) { scrollToId('case-drill-panel'); return; }
    }
    open(target);
    scrollToId('case-drill-panel');
  }, [cases, active, answers, selfScore, tags, submittedDraft, confirm]);
  const handledCaseNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!openRequest || handledCaseNonce.current === openRequest.nonce) return;
    if (!casesLoaded) return; // 列表未加载完，等加载后由本 effect 重跑
    handledCaseNonce.current = openRequest.nonce;
    void openById(openRequest.caseId);
  }, [openRequest, casesLoaded, openById]);
  const backToList = async () => {
    if (active && hasUnsavedCaseDraft({ answers, selfScore, tags, submitted: submittedDraft })) {
      const ok = await confirm({
        title: '返回案例列表',
        message: `当前案例「${active.title}」有未提交的案例草稿，返回列表将丢弃未提交内容。确定返回？`,
        confirmLabel: '丢弃并返回', cancelLabel: '继续作答', danger: true,
      });
      if (!ok) return;
    }
    setActive(null);
  };
  const submit = async () => {
    if (!active) return;
    try {
      const res = await api<{ reference: string[] }>(`/api/cases/${active.id}/drills`, {
        method: 'POST',
        body: JSON.stringify({ answers, selfScore: Number(selfScore || 0), errorTags: tags }),
      });
      setReference(res.reference);
      setSubmittedDraft({ answers: [...answers], selfScore, tags: [...tags] });
      setMsg('已记录本次演练，对照参考要点复盘。');
      window.dispatchEvent(new Event('archlab:subject-recs-refresh'));
      void refresh();
    } catch (err) { setMsg(err instanceof Error ? err.message : '提交失败'); }
  };

  return (
    <section id="case-drill-panel">
      {dialog}
      {!focus && <h2>案例专项演练</h2>}
      {summary && summary.totalDrills > 0 && (
        <div className="panel">
          <p>
            已演练 {summary.totalDrills} 次 · 平均得分率 {pct(summary.averageScoreRate)}
            {summary.errorTags.length > 0 &&
              ` · 主要错因：${summary.errorTags.map((t) => `${t.tag}×${t.count}`).join('、')}`}
          </p>
        </div>
      )}
      {active ? (
        <article className="panel lesson">
          <button className="ghost small" onClick={() => void backToList()}>← 返回案例列表</button>
          <h3>{active.title}</h3>
          <p className="muted">{active.kpName ?? ''} · 满分 {active.maxScore}</p>
          <p>{active.scenario}</p>
          {active.questions.map((q, i) => (
            <div key={i}>
              <h4>问题{i + 1}（{q.points} 分）：{q.prompt}</h4>
              <textarea
                className="exam-text" rows={6} value={answers[i] ?? ''}
                onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === i ? e.target.value : a)))}
                placeholder="在此作答：先结论、再方案、带量化"
              />
              {reference && <p className="mnemonic">{reference[i]}</p>}
            </div>
          ))}
          <div className="toolbar">
            <label className="self-score">
              自评分（0–{active.maxScore}）
              <input type="number" min={0} max={active.maxScore} value={selfScore}
                onChange={(e) => setSelfScore(e.target.value)} />
            </label>
          </div>
          <div className="toolbar">
            <span className="muted">错因分类：</span>
            {errorTags.map((tag) => (
              <button
                key={tag} className={tags.includes(tag) ? 'small' : 'ghost small'}
                onClick={() => setTags((prev) =>
                  prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag])}
              >
                {tag}
              </button>
            ))}
          </div>
          <div className="toolbar">
            <button onClick={() => void submit()}>提交自评并看参考要点</button>
            {reference && (
              <button
                className="ghost" disabled={aiBusy}
                onClick={() => void (async () => {
                  setAiBusy(true);
                  try {
                    const res = await api<{ mock: boolean; score: number | null; text: string }>(
                      `/api/cases/${active.id}/ai-feedback`,
                      { method: 'POST', body: JSON.stringify({}) },
                    );
                    setAiFeedback(
                      (res.score !== null ? `AI 评分 ${res.score}/${active.maxScore}\n` : '') + res.text,
                    );
                  } catch (err) {
                    setAiFeedback(err instanceof Error ? err.message : 'AI 对照失败');
                  } finally { setAiBusy(false); }
                })()}
              >
                {aiBusy ? '对照中…' : 'AI 要点对照'}
              </button>
            )}
          </div>
          {msg && <p className="hint">{msg}</p>}
          {aiFeedback && <pre className="ai-text">{aiFeedback}</pre>}
        </article>
      ) : (
        <div className="kp-grid">
          {cases.map((cs) => (
            <button key={cs.id} className="kp-card" onClick={() => open(cs)}>
              <span className="kp-name">{cs.title}</span>
              <span className="muted">
                {cs.kpName ?? ''} · {cs.questions.length} 问 · 满分 {cs.maxScore}
                {cs.myDrills > 0 && ` · 已练 ${cs.myDrills} 次 · 最高 ${cs.myBest}`}
              </span>
            </button>
          ))}
          {cases.length === 0 && <p className="muted">暂无案例材料。</p>}
        </div>
      )}
    </section>
  );
}

interface ProjectCard {
  id: number; title: string; industry: string; scale: string; role: string;
  techStack: string; highlights: string; challenges: string; metrics: string;
}
interface Essay {
  id: number; title: string; topic: string; abstract: string; body: string;
  projectCardId: number | null; status: string;
  wordCheck: { abstractCount: number; abstractOver: boolean; bodyCount: number; bodyOver: boolean };
  reviews: { id: number; kind: string; score: number; comment: string }[];
}

export function EssayView({ focus, openRequest }: {
  focus: boolean;
  openRequest?: { target: EssayRecommendation; nonce: number } | null;
}) {
  const { confirm, dialog } = useConfirm();
  const [cards, setCards] = useState<ProjectCard[]>([]);
  const [essays, setEssays] = useState<Essay[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [templates, setTemplates] = useState<{ key: string; name: string; sections: { title: string; guide: string }[] }[]>([]);
  const [cardForm, setCardForm] = useState({ title: '', industry: '', scale: '', role: '', techStack: '', highlights: '', challenges: '', metrics: '' });
  const [essayForm, setEssayForm] = useState<{ id: number | null; title: string; topic: string; abstract: string; body: string; projectCardId: string }>(
    { id: null, title: '', topic: '', abstract: '', body: '', projectCardId: '' },
  );
  const [selfScore, setSelfScore] = useState('');
  const [msg, setMsg] = useState('');
  const emptyEssayForm: EssayFormSnapshot = { id: null, title: '', topic: '', abstract: '', body: '', projectCardId: '' };
  const [essayBaseline, setEssayBaseline] = useState<EssayFormSnapshot>(emptyEssayForm);
  const [essaysLoaded, setEssaysLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const [c, e, meta] = await Promise.all([
      api<{ cards: ProjectCard[] }>('/api/project-cards'),
      api<{ essays: Essay[] }>('/api/essays'),
      api<{ topics: string[]; templates: typeof templates }>('/api/essays/meta'),
    ]);
    setCards(c.cards); setEssays(e.essays); setTopics(meta.topics); setTemplates(meta.templates); setEssaysLoaded(true);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const count = (t: string) => [...t.replace(/\s+/g, '')].length;
  const abstractCount = count(essayForm.abstract);
  const bodyCount = count(essayForm.body);

  const saveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    await api('/api/project-cards', { method: 'POST', body: JSON.stringify(cardForm) });
    setCardForm({ title: '', industry: '', scale: '', role: '', techStack: '', highlights: '', challenges: '', metrics: '' });
    setMsg('项目卡已保存，写论文时可引用其中的量化指标。');
    void refresh();
  };
  const saveEssay = async () => {
    const payload = {
      title: essayForm.title || essayForm.topic || '未命名论文',
      topic: essayForm.topic, abstract: essayForm.abstract, body: essayForm.body,
      projectCardId: essayForm.projectCardId ? Number(essayForm.projectCardId) : null,
    };
    if (essayForm.id) {
      await api(`/api/essays/${essayForm.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      setEssayBaseline({ ...essayForm });
    } else {
      const res = await api<{ essay: Essay }>('/api/essays', {
        method: 'POST', body: JSON.stringify(payload),
      });
      const saved = { ...essayForm, id: res.essay.id };
      setEssayForm(saved);
      setEssayBaseline(saved);
    }
    setMsg('论文已保存。');
    window.dispatchEvent(new Event('archlab:subject-recs-refresh'));
    void refresh();
  };
  const selfReview = async () => {
    if (!essayForm.id) { setMsg('先保存论文再自评。'); return; }
    await api(`/api/essays/${essayForm.id}/self-review`, {
      method: 'POST', body: JSON.stringify({ score: Number(selfScore || 0) }),
    });
    setMsg('自评已记录。');
    void refresh();
  };
  const aiReview = async () => {
    if (!essayForm.id) { setMsg('先保存论文。'); return; }
    try {
      const res = await api<{ mock: boolean; score: number | null; text: string }>(
        `/api/essays/${essayForm.id}/ai-review`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setMsg((res.score !== null ? `AI 批改 ${res.score}/75：` : '') + res.text);
      void refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'AI 批改失败');
    }
  };

  // #107：推荐定位论文写作区；已有未保存草稿先确认，不静默覆盖。
  const switchEssayForm = useCallback(async (next: EssayFormSnapshot, notice: string) => {
    if (hasUnsavedEssayDraft(essayForm, essayBaseline)) {
      const ok = await confirm({
        title: '切换论文',
        message: '当前有未保存的论文草稿，切换将丢弃未保存内容。确定切换？先保存可保留草稿。',
        confirmLabel: '丢弃并切换', cancelLabel: '留在当前草稿', danger: true,
      });
      if (!ok) { scrollToId('essay-writing-panel'); return; }
    }
    setEssayForm(next);
    setEssayBaseline(next);
    setMsg(notice);
    scrollToId('essay-writing-panel');
  }, [essayForm, essayBaseline, confirm]);
  const handledEssayNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!openRequest || handledEssayNonce.current === openRequest.nonce) return;
    const target = openRequest.target;
    if (target.kind === 'essay' && !essaysLoaded) return;
    handledEssayNonce.current = openRequest.nonce;
    if (target.kind === 'topic') {
      void switchEssayForm(
        { id: null, title: '', topic: target.topic, abstract: '', body: '', projectCardId: '' },
        `已按主题建稿：${target.topic}。填写摘要与正文后保存。`,
      );
    } else {
      const found = essays.find((e) => e.id === target.essayId);
      if (!found) { setMsg('该稿件不存在，未切换。'); return; }
      void switchEssayForm(
        {
          id: found.id, title: found.title, topic: found.topic, abstract: found.abstract,
          body: found.body, projectCardId: found.projectCardId ? String(found.projectCardId) : '',
        },
        `已打开草稿：${found.title || found.topic}。`,
      );
    }
  }, [openRequest, essays, essaysLoaded, switchEssayForm]);

  return (
    <section>
      {dialog}
      {!focus && <h2>论文训练</h2>}
      {msg && <p className="hint">{msg}</p>}
      <div className="panel">
        <h3>结构模板（自写）</h3>
        {templates.map((t) => (
          <details key={t.key}>
            <summary>{t.name}</summary>
            <ol>
              {t.sections.map((s) => <li key={s.title}><strong>{s.title}</strong>：{s.guide}</li>)}
            </ol>
          </details>
        ))}
      </div>
      <div className="panel" id="essay-writing-panel">
        <h3>写作</h3>
        <div className="toolbar">
          <Select value={essayForm.topic} ariaLabel="论文题目" placeholder="选择论文题目"
            onChange={(v) => setEssayForm({ ...essayForm, topic: v })}
            options={[{ value: '', label: '选择论文题目' }, ...topics.map((t) => ({ value: t, label: t }))]} />
          <Select value={essayForm.projectCardId} ariaLabel="关联项目卡" placeholder="关联项目卡（可选）"
            onChange={(v) => setEssayForm({ ...essayForm, projectCardId: v })}
            options={[{ value: '', label: '关联项目卡（可选）' },
              ...cards.map((c) => ({ value: String(c.id), label: c.title }))]} />
          <input
            placeholder="论文标题" value={essayForm.title}
            onChange={(e) => setEssayForm({ ...essayForm, title: e.target.value })}
          />
        </div>
        <label>
          摘要（{abstractCount}/300{abstractCount > 300 && '，已超限'}）
          <textarea className="exam-text" rows={4} value={essayForm.abstract}
            onChange={(e) => setEssayForm({ ...essayForm, abstract: e.target.value })} />
        </label>
        <label>
          正文（{bodyCount}/2500{bodyCount > 2500 && '，已超限'}）
          <textarea className="exam-text" rows={16} value={essayForm.body}
            onChange={(e) => setEssayForm({ ...essayForm, body: e.target.value })} />
        </label>
        <div className="toolbar">
          <button onClick={() => void saveEssay()}>保存论文</button>
          <label className="self-score">
            自评分（0–75）
            <input type="number" min={0} max={75} value={selfScore} onChange={(e) => setSelfScore(e.target.value)} />
          </label>
          <button className="ghost" onClick={() => void selfReview()}>记录自评</button>
          <button className="ghost" onClick={() => void aiReview()}>AI 批改</button>
          <button className="ghost" onClick={() => void switchEssayForm(
            { id: null, title: '', topic: '', abstract: '', body: '', projectCardId: '' }, '已新建一篇。',
          )}>
            新建一篇
          </button>
        </div>
      </div>
      {essays.length > 0 && (
        <div className="panel">
          <h3>我的论文</h3>
          <ul className="tasks">
            {essays.map((e) => (
              <li key={e.id}>
                <span>
                  {e.title} · 摘要 {e.wordCheck.abstractCount} 字 · 正文 {e.wordCheck.bodyCount} 字
                  {e.reviews[0] && ` · 最近自评 ${e.reviews[0].score}`}
                </span>
                <button className="ghost small" onClick={() => void switchEssayForm({
                  id: e.id, title: e.title, topic: e.topic, abstract: e.abstract,
                  body: e.body, projectCardId: e.projectCardId ? String(e.projectCardId) : '',
                }, `已打开：${e.title || e.topic}。`)}>
                  打开编辑
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <form className="panel manual-card" onSubmit={saveCard}>
        <h3>项目卡（论文素材）</h3>
        <input placeholder="项目名称" required value={cardForm.title}
          onChange={(e) => setCardForm({ ...cardForm, title: e.target.value })} />
        <input placeholder="行业 / 业务背景" value={cardForm.industry}
          onChange={(e) => setCardForm({ ...cardForm, industry: e.target.value })} />
        <input placeholder="规模（用户量/数据量/团队）" value={cardForm.scale}
          onChange={(e) => setCardForm({ ...cardForm, scale: e.target.value })} />
        <input placeholder="本人角色" value={cardForm.role}
          onChange={(e) => setCardForm({ ...cardForm, role: e.target.value })} />
        <input placeholder="技术栈" value={cardForm.techStack}
          onChange={(e) => setCardForm({ ...cardForm, techStack: e.target.value })} />
        <input placeholder="架构亮点" value={cardForm.highlights}
          onChange={(e) => setCardForm({ ...cardForm, highlights: e.target.value })} />
        <input placeholder="关键挑战与解决" value={cardForm.challenges}
          onChange={(e) => setCardForm({ ...cardForm, challenges: e.target.value })} />
        <input placeholder="量化指标（性能/可用性/成本）" value={cardForm.metrics}
          onChange={(e) => setCardForm({ ...cardForm, metrics: e.target.value })} />
        <button type="submit">保存项目卡</button>
        {cards.length > 0 && <p className="muted">已有项目卡：{cards.map((c) => c.title).join('、')}</p>}
      </form>
    </section>
  );
}

interface PaperSummary {
  id: string; title: string; questionCount: number; virtual: boolean;
}
interface PaperQuestion {
  id: number; position: number; stem: string; options: string[];
  examYear: number | null; kpName: string | null; bookmarked: boolean;
}

export function PapersView({ focus }: { focus: boolean }) {
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [detail, setDetail] = useState<{ title: string; questions: PaperQuestion[] } | null>(null);
  const [results, setResults] = useState<Record<number, { correct: boolean; answer: string[]; explanation: string }>>({});
  const [selected, setSelected] = useState<Record<number, string>>({});

  useEffect(() => {
    void api<{ papers: PaperSummary[] }>('/api/papers').then((d) => setPapers(d.papers));
  }, []);
  const open = async (id: string) => {
    const data = await api<{ paper: { title: string; questions: PaperQuestion[] } }>(`/api/papers/${id}`);
    setDetail(data.paper); setResults({}); setSelected({});
  };
  const answer = async (q: PaperQuestion) => {
    const letter = selected[q.id];
    if (!letter) return;
    const res = await api<{ correct: boolean; answer: string[]; explanation: string }>(
      '/api/quiz/answer',
      { method: 'POST', body: JSON.stringify({ questionId: q.id, selected: [letter], source: 'practice' }) },
    );
    setResults((prev) => ({ ...prev, [q.id]: res }));
  };

  return (
    <section>
      {!focus && <h2>真题卷</h2>}
      {detail ? (
        <div>
          <button className="ghost small" onClick={() => setDetail(null)}>← 返回真题卷列表</button>
          <h3>{detail.title}（{detail.questions.length} 题）</h3>
          {detail.questions.map((q) => {
            const result = results[q.id];
            return (
              <article key={q.id} className="panel quiz-card">
                <div className="quiz-meta">
                  <span className="badge">第 {q.position} 题{q.kpName ? ` · ${q.kpName}` : ''}</span>
                </div>
                <h4 className="stem">{q.stem}</h4>
                <div className="options">
                  {q.options.map((option, i) => {
                    const letter = String.fromCharCode(65 + i);
                    const cls = result
                      ? result.answer.includes(letter)
                        ? 'option correct'
                        : selected[q.id] === letter ? 'option wrong' : 'option'
                      : selected[q.id] === letter ? 'option selected' : 'option';
                    return (
                      <button key={letter} className={cls} disabled={!!result}
                        onClick={() => setSelected((prev) => ({ ...prev, [q.id]: letter }))}>
                        <strong>{letter}.</strong> {option}
                      </button>
                    );
                  })}
                </div>
                {!result ? (
                  <button onClick={() => void answer(q)} disabled={!selected[q.id]}>提交答案</button>
                ) : (
                  <div className={result.correct ? 'result ok' : 'result bad'}>
                    <p>{result.correct ? '答对了。' : `答错了，正确答案 ${result.answer.join('、')}。`}</p>
                    <p className="explanation">{result.explanation}</p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : papers.length === 0 ? (
        <div className="panel">
          <h3>暂无真题卷</h3>
          <p className="muted">
            真题导入通道将在 M4 上线。导入并审核通过的真题会按年份自动组卷出现在这里；
            在此之前可先用变式题刷题和全真模拟练习。
          </p>
        </div>
      ) : (
        <div className="kp-grid">
          {papers.map((p) => (
            <button key={p.id} className="kp-card" onClick={() => void open(p.id)}>
              <span className="kp-name">{p.title}</span>
              <span className="muted">{p.questionCount} 题{p.virtual ? ' · 按年份自动组卷' : ''}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
