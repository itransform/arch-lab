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
import { submitConfirmMessage } from './submitConfirm.js';
import {
  caseDirections, caseDraftKey, caseDraftPrefix, caseRecordLabel, filterCases,
  filterEssayTopics, hasUnsavedCaseDraft, hasUnsavedEssayDraft, parseCaseDraft,
  pickEssayTopic, CASE_DIRECTION_UNLABELED,
  type CaseEntryRequest, type CaseLocalDraft, type CasePracticeStatus,
  type EssayEntryRequest, type EssayFormSnapshot, type EssayTopicStatus,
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
    const unansweredPositions = sim.items
      .filter((it) => { const a = answers[it.id]; return !a || (a.selected.length === 0 && a.answerText.trim() === ''); })
      .map((it) => it.position);
    if (!(await confirm({ title: '确认交卷', message: submitConfirmMessage(unansweredPositions), confirmLabel: '交卷' }))) return;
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
  provenance?: string;
  questions: { prompt: string; points: number }[]; maxScore: number;
  myDrills: number; myBest: number | null;
}
interface CaseSummary {
  totalDrills: number; averageScoreRate: number | null;
  errorTags: { tag: string; count: number }[];
  recent: { id: number; caseTitle: string; selfScore: number; maxScore: number; errorTags: string[] }[];
}

export function CaseView({ focus, userId, openRequest, onConsumeOpenRequest }: {
  focus: boolean;
  userId?: number;
  openRequest?: (CaseEntryRequest & { nonce: number }) | null;
  onConsumeOpenRequest?: (nonce: number) => void;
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
  // #112 两阶段：answering 只作答；review 对照参考要点后自评；done 已记录。
  const [stage, setStage] = useState<'answering' | 'review' | 'done'>('answering');
  const [drillId, setDrillId] = useState<number | null>(null);
  const [direction, setDirection] = useState('all');
  const [practiceStatus, setPracticeStatus] = useState<CasePracticeStatus>('all');
  const [draftCaseIds, setDraftCaseIds] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState('');
  const [aiFeedback, setAiFeedback] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [casesLoaded, setCasesLoaded] = useState(false);
  const [caseLoadError, setCaseLoadError] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  // #115 退回修复：提交/AI 晚响应守卫。每次打开/返回递增代次，晚响应只在
  // 仍停留在同一案例（代次未变）时才展示结果，绝不串到另一案例。
  const caseGenRef = useRef(0);
  const submitBusyRef = useRef(false);
  const aiBusyRef = useRef(false);
  const caseRefreshSeqRef = useRef(0);

  const readDrafts = useCallback((): CaseLocalDraft[] => {
    if (!userId) return [];
    const out: CaseLocalDraft[] = [];
    try {
      const prefix = caseDraftPrefix(userId);
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        const draft = parseCaseDraft(localStorage.getItem(key));
        if (draft) out.push(draft);
      }
    } catch { /* 本机存储不可用时按无草稿处理，保存时会明示失败 */ }
    return out;
  }, [userId]);
  const syncDraftIds = useCallback(() => {
    setDraftCaseIds(new Set(readDrafts().map((d) => d.caseId)));
  }, [readDrafts]);
  useEffect(() => { syncDraftIds(); }, [syncDraftIds]);

  const persistDraft = useCallback((draft: CaseLocalDraft): boolean => {
    if (!userId) return false;
    try {
      localStorage.setItem(caseDraftKey(userId, draft.caseId), JSON.stringify(draft));
      syncDraftIds();
      window.dispatchEvent(new Event('archlab:case-draft-refresh'));
      return true;
    } catch {
      setMsg('草稿保存到本机失败（浏览器存储不可用），作答未中断；刷新或离开将丢失未提交内容。');
      return false;
    }
  }, [userId, syncDraftIds]);
  const clearDraft = useCallback((caseId: number) => {
    if (!userId) return;
    try { localStorage.removeItem(caseDraftKey(userId, caseId)); } catch { /* 忽略 */ }
    syncDraftIds();
    window.dispatchEvent(new Event('archlab:case-draft-refresh'));
  }, [userId, syncDraftIds]);

  // #115 独立测试退回：加载失败与空态分离。refresh 内部捕获异常（500 不产生
  // 未捕获 rejection/console error），失败保留已有列表并明示失败态；finally
  // 置 loaded，使待处理 openRequest 被消费而非悬置，离开返回不重放。
  const refresh = useCallback(async () => {
    const seq = ++caseRefreshSeqRef.current;
    try {
      const [list, sum] = await Promise.all([
        api<{ cases: CaseMaterial[]; errorTags: string[] }>('/api/cases'),
        api<CaseSummary>('/api/cases/summary'),
      ]);
      if (caseRefreshSeqRef.current !== seq) return; // 旧响应不覆盖新刷新
      setCases(list.cases); setErrorTags(list.errorTags); setSummary(sum);
      setCaseLoadError(false);
    } catch {
      if (caseRefreshSeqRef.current === seq) setCaseLoadError(true);
    } finally {
      if (caseRefreshSeqRef.current === seq) setCasesLoaded(true);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const open = useCallback((cs: CaseMaterial) => {
    caseGenRef.current += 1;
    const draft = readDrafts().find((d) => d.caseId === cs.id) ?? null;
    setActive(cs);
    setAnswers(cs.questions.map((_, i) => draft?.answers[i] ?? ''));
    setSelfScore(draft?.selfScore ?? '');
    setTags(draft?.tags ?? []);
    setReference(draft?.stage === 'review' ? draft.reference : null);
    setStage(draft?.stage ?? 'answering');
    setDrillId(draft?.stage === 'review' ? draft.drillId : null);
    setAiFeedback('');
    setMsg(draft
      ? (draft.stage === 'review'
        ? '已恢复本机草稿（对照阶段）：参考要点已揭示，保存自评后记录落库。草稿保存在本机浏览器。'
        : '已恢复本机草稿，继续作答。草稿保存在本机浏览器。')
      : '');
  }, [readDrafts]);

  const hasUnsaved = useCallback((): boolean => {
    if (!active || stage === 'done') return false;
    if (stage === 'review') return true; // 自评未保存
    return hasUnsavedCaseDraft({ answers, selfScore: '', tags: [], submitted: null });
  }, [active, stage, answers]);

  const confirmDiscard = useCallback(async (actionLabel: string): Promise<boolean> => {
    if (!active || !hasUnsaved()) return true;
    const ok = await confirm({
      title: actionLabel,
      message: stage === 'review'
        ? `当前案例「${active.title}」已提交作答但自评未保存，${actionLabel}将丢弃本机草稿与未保存自评（已提交作答记录保留、不计入统计）。确定？`
        : `当前案例「${active.title}」有未提交的案例草稿，${actionLabel}将丢弃未提交内容。确定？`,
      confirmLabel: '丢弃并继续', cancelLabel: '留在当前案例', danger: true,
    });
    if (ok) clearDraft(active.id);
    return ok;
  }, [active, hasUnsaved, stage, confirm, clearDraft]);

  // #107/#112：推荐/入口打开对应 id 案例；已有未提交草稿先确认，不静默覆盖。
  const openById = useCallback(async (caseId: number) => {
    const target = cases.find((c) => c.id === caseId);
    if (!target) {
      setMsg(caseLoadError
        ? '案例列表加载失败，无法打开推荐案例，请重新加载后再试。'
        : '该案例不在已审核列表中，未跳转。草稿对应案例可能已下架，可在页首入口清除草稿。');
      scrollToId('case-drill-panel');
      return;
    }
    if (active?.id === caseId) { scrollToId('case-drill-panel'); return; }
    if (!(await confirmDiscard('切换案例'))) { scrollToId('case-drill-panel'); return; }
    open(target);
    scrollToId('case-drill-panel');
    document.getElementById('case-drill-heading')?.focus();
  }, [cases, active, confirmDiscard, open, caseLoadError]);

  const showList = useCallback(async () => {
    if (active && !(await confirmDiscard('返回案例列表'))) {
      scrollToId('case-drill-panel');
      return;
    }
    caseGenRef.current += 1;
    setActive(null);
    scrollToId('case-list-heading');
    document.getElementById('case-list-heading')?.focus();
  }, [active, confirmDiscard]);

  const handledCaseNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!openRequest || handledCaseNonce.current === openRequest.nonce) return;
    if (!casesLoaded) return; // 列表未加载完，等加载后由本 effect 重跑
    handledCaseNonce.current = openRequest.nonce;
    // 一次性请求：执行前先按 nonce 精确清空父级请求，取消切换/离开重进不重放。
    onConsumeOpenRequest?.(openRequest.nonce);
    if (openRequest.showList) void showList();
    else if (openRequest.caseId) void openById(openRequest.caseId);
  }, [openRequest, casesLoaded, openById, showList, onConsumeOpenRequest]);

  const updateAnswers = (next: string[]) => {
    setAnswers(next);
    if (active && stage === 'answering') {
      if (next.every((a) => a.trim() === '')) { clearDraft(active.id); return; }
      persistDraft({
        v: 1, caseId: active.id, title: active.title, answers: next,
        stage: 'answering', drillId: null, reference: null,
        selfScore: '', tags: [], updatedAt: Date.now(),
      });
    }
  };
  const updateSelfReview = (score: string, nextTags: string[]) => {
    setSelfScore(score);
    setTags(nextTags);
    if (active && stage === 'review' && drillId && reference) {
      persistDraft({
        v: 1, caseId: active.id, title: active.title, answers,
        stage: 'review', drillId, reference,
        selfScore: score, tags: nextTags, updatedAt: Date.now(),
      });
    }
  };

  const submitAnswers = async () => {
    if (!active || stage !== 'answering' || submitBusyRef.current || aiBusyRef.current) return;
    if (answers.every((a) => a.trim() === '')) {
      const ok = await confirm({
        title: '尚未作答',
        message: '尚未作答，提交后将直接看到参考要点。确定提交？',
        confirmLabel: '直接看参考要点', cancelLabel: '继续作答',
      });
      if (!ok) return;
    }
    const caseId = active.id;
    const title = active.title;
    const gen = caseGenRef.current;
    const snapshot = [...answers];
    submitBusyRef.current = true;
    setSubmitBusy(true);
    try {
      const res = await api<{ drillId: number; reference: string[] }>(`/api/cases/${caseId}/drills`, {
        method: 'POST',
        body: JSON.stringify({ answers: snapshot }),
      });
      window.dispatchEvent(new Event('archlab:subject-recs-refresh'));
      if (caseGenRef.current !== gen) return;
      setReference(res.reference);
      setDrillId(res.drillId);
      setStage('review');
      persistDraft({
        v: 1, caseId, title, answers: snapshot, stage: 'review',
        drillId: res.drillId, reference: res.reference,
        selfScore: '', tags: [], updatedAt: Date.now(),
      });
      setMsg('已提交作答。逐问对照参考要点（得分点）后，再填自评与本次漏点自查；自评为本人记录，非官方评分。');
    } catch (err) {
      if (caseGenRef.current === gen) {
        setMsg(err instanceof Error ? err.message : '提交失败');
      }
    } finally {
      submitBusyRef.current = false;
      setSubmitBusy(false);
    }
  };

  const saveSelfReview = async () => {
    if (!active || stage !== 'review' || !drillId || submitBusyRef.current || aiBusyRef.current) return;
    const score = Number(selfScore);
    if (selfScore.trim() === '' || !Number.isFinite(score) || score < 0 || score > active.maxScore) {
      setMsg(`自评分须在 0–${active.maxScore} 之间，尚未保存记录。`);
      return;
    }
    const caseId = active.id;
    const gen = caseGenRef.current;
    submitBusyRef.current = true;
    setSubmitBusy(true);
    try {
      await api(`/api/cases/drills/${drillId}/self-review`, {
        method: 'PATCH',
        body: JSON.stringify({ selfScore: score, errorTags: tags }),
      });
      clearDraft(caseId);
      window.dispatchEvent(new Event('archlab:subject-recs-refresh'));
      void refresh();
      if (caseGenRef.current !== gen) return;
      setStage('done');
      setMsg('自评记录已保存（本人记录，非官方评分），汇总与推荐已刷新，本机草稿已清除。');
    } catch (err) {
      if (caseGenRef.current === gen) {
        setMsg(err instanceof Error ? `自评保存失败：${err.message}` : '自评保存失败，请重试。');
      }
    } finally {
      submitBusyRef.current = false;
      setSubmitBusy(false);
    }
  };

  const aiFeedbackForActive = async () => {
    if (!active || aiBusyRef.current || submitBusyRef.current) return;
    const caseId = active.id;
    const maxScore = active.maxScore;
    const gen = caseGenRef.current;
    aiBusyRef.current = true;
    setAiBusy(true);
    try {
      const res = await api<{ mock: boolean; score: number | null; text: string }>(
        `/api/cases/${caseId}/ai-feedback`,
        { method: 'POST', body: JSON.stringify(drillId ? { drillId } : {}) },
      );
      if (caseGenRef.current !== gen) return;
      setAiFeedback(
        (res.score !== null ? `AI 评分 ${res.score}/${maxScore}\n` : '') + res.text,
      );
    } catch (err) {
      if (caseGenRef.current === gen) {
        setAiFeedback(err instanceof Error ? err.message : 'AI 对照失败');
      }
    } finally { aiBusyRef.current = false; setAiBusy(false); }
  };

  const filtered = filterCases(cases, direction, practiceStatus);
  const directions = caseDirections(cases);

  return (
    <section id="case-drill-panel">
      {dialog}
      {!focus && <h2 id="case-drill-heading" tabIndex={-1}>案例专项演练</h2>}
      {caseLoadError && (
        <p className="error" role="alert">
          案例列表加载失败，未能确认是否有可练案例（不是暂无案例）。
          <button className="ghost small" onClick={() => void refresh()}>重新加载</button>
        </p>
      )}
      {summary && summary.totalDrills > 0 && (
        <div className="panel">
          <p>
            已自评演练 {summary.totalDrills} 次 · 平均得分率 {pct(summary.averageScoreRate)}
            {summary.errorTags.length > 0 &&
              ` · 主要漏点：${summary.errorTags.map((t) => `${t.tag}×${t.count}`).join('、')}`}
          </p>
        </div>
      )}
      {active ? (
        <article className="panel lesson">
          <button className="ghost small" onClick={() => void showList()}>← 返回案例列表</button>
          <h3>{active.title}</h3>
          <p className="muted">
            {active.kpName ?? CASE_DIRECTION_UNLABELED} · {active.questions.length} 问 · 满分 {active.maxScore}
            {' · '}{caseRecordLabel(active)}
            {active.provenance === 'manual' && ' · 自写训练案例（非真题）'}
          </p>
          <p className="muted">草稿保存在本机浏览器，换设备不互通。</p>
          <p>{active.scenario}</p>
          {active.questions.map((q, i) => (
            <div key={i}>
              <h4>问题{i + 1}（{q.points} 分）：{q.prompt}</h4>
              <textarea
                className="exam-text" rows={6} value={answers[i] ?? ''}
                readOnly={stage !== 'answering'}
                onChange={(e) => updateAnswers(answers.map((a, j) => (j === i ? e.target.value : a)))}
                placeholder="在此作答：先结论、再方案、带量化"
              />
              {stage !== 'answering' && reference && (
                <p className="mnemonic">参考要点（得分点）：{reference[i]}</p>
              )}
            </div>
          ))}
          {stage === 'answering' && (
            <div className="toolbar">
              <button disabled={submitBusy || aiBusy} onClick={() => void submitAnswers()}>
                {submitBusy ? '提交中…' : '提交作答并看参考要点'}
              </button>
              <span className="muted">提交前不显示参考要点、自评分与漏点标签；部分问未答也可提交。</span>
            </div>
          )}
          {stage !== 'answering' && (
            <>
              <div className="toolbar">
                <label className="self-score">
                  自评分（0–{active.maxScore}，非官方评分）
                  <input type="number" min={0} max={active.maxScore} value={selfScore}
                    disabled={stage === 'done'}
                    onChange={(e) => updateSelfReview(e.target.value, tags)} />
                </label>
              </div>
              <div className="toolbar">
                <span className="muted">本次漏点自查：</span>
                {errorTags.map((tag) => (
                  <button
                    key={tag} className={tags.includes(tag) ? 'small' : 'ghost small'}
                    disabled={stage === 'done'}
                    onClick={() => updateSelfReview(
                      selfScore,
                      tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag],
                    )}
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <div className="toolbar">
                {stage === 'review' && (
                  <button disabled={submitBusy || aiBusy} onClick={() => void saveSelfReview()}>
                    {submitBusy ? '保存中…' : '保存自评记录'}
                  </button>
                )}
                <button
                  className="ghost" disabled={aiBusy || submitBusy}
                  onClick={() => void aiFeedbackForActive()}
                >
                  {aiBusy ? '对照中…' : 'AI 要点对照'}
                </button>
                {stage === 'done' && (
                  <>
                    <button className="ghost" onClick={() => open(active)}>同题再练一题</button>
                    <button className="ghost" onClick={() => void showList()}>返回案例列表</button>
                  </>
                )}
              </div>
            </>
          )}
          {msg && <p className="hint">{msg}</p>}
          {aiFeedback && <pre className="ai-text">{aiFeedback}</pre>}
        </article>
      ) : (
        <>
          <h3 id="case-list-heading" tabIndex={-1}>案例题库选择</h3>
          {msg && <p className="hint">{msg}</p>}
          <div className="toolbar subject-filter">
            <Select value={direction} ariaLabel="案例方向筛选" placeholder="全部方向"
              onChange={setDirection}
              options={[{ value: 'all', label: '全部方向' },
                ...directions.map((d) => ({ value: d, label: d }))]} />
            <Select value={practiceStatus} ariaLabel="案例练习状态筛选" placeholder="全部状态"
              onChange={(v) => setPracticeStatus(v as CasePracticeStatus)}
              options={[
                { value: 'all', label: '全部状态' },
                { value: 'new', label: '未练' },
                { value: 'practiced', label: '已练' },
              ]} />
            {(direction !== 'all' || practiceStatus !== 'all') && (
              <button className="ghost small" onClick={() => { setDirection('all'); setPracticeStatus('all'); }}>
                清除筛选
              </button>
            )}
          </div>
          <div className="kp-grid">
            {filtered.map((cs) => (
              <button key={cs.id} className="kp-card" onClick={() => open(cs)}>
                <span className="kp-name">{cs.title}</span>
                <span className="muted">
                  {cs.kpName ?? CASE_DIRECTION_UNLABELED} · {cs.questions.length} 问 · 满分 {cs.maxScore}
                  {' · '}{caseRecordLabel(cs)}
                  {cs.provenance === 'manual' && ' · 自写训练案例（非真题）'}
                  {draftCaseIds.has(cs.id) && ' · 有本机草稿'}
                </span>
              </button>
            ))}
          </div>
          {cases.length === 0 ? (
            <p className="muted">{caseLoadError
              ? '案例加载失败，暂无法显示案例列表，请重新加载。'
              : !casesLoaded
                ? '案例加载中。'
                : '暂无案例材料。暂无可练的已审核案例，不会跳转到综合选择题冒充案例训练；案例审核通过后会出现在这里。'}</p>
          ) : filtered.length === 0 && (
            <p className="muted">
              当前筛选下没有案例，换个方向/状态试试。
              <button className="ghost small" onClick={() => { setDirection('all'); setPracticeStatus('all'); }}>
                清除筛选
              </button>
            </p>
          )}
        </>
      )}
    </section>
  );
}
interface ProjectCard {
  id: number; title: string; industry: string; scale: string; role: string;
  techStack: string; highlights: string; challenges: string; metrics: string;
}
interface Essay {
  id: number; title: string; topic: string; outline?: string;
  abstract: string; body: string;
  projectCardId: number | null; status: string;
  wordCheck: { abstractCount: number; abstractOver: boolean; bodyCount: number; bodyOver: boolean };
  reviews: { id: number; kind: string; score: number; comment: string }[];
}

// #142 主题级训练 rubric（/api/essays/meta 新增兼容字段；旧 API 无此字段时为空）。
interface EssayTopicRubric {
  topic: string; kpSlug: string | null; status: 'ready' | 'pending';
  scopeNote: string | null; trainingPrompt: string | null;
  outline: { title: string; guide: string }[];
  scoringAnchors: { key: string; title: string; points: number; high: string; medium: string; low: string }[];
  alternatives: string[]; fatalMisconceptions: string[];
  sources: { claim: string; citation: string; locator: string; url: string | null }[];
}

export function EssayView({ focus, openRequest, onConsumeOpenRequest }: {
  focus: boolean;
  openRequest?: (EssayEntryRequest & { nonce: number }) | null;
  onConsumeOpenRequest?: (nonce: number) => void;
}) {
  const { confirm, dialog } = useConfirm();
  const [cards, setCards] = useState<ProjectCard[]>([]);
  const [essays, setEssays] = useState<Essay[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [templates, setTemplates] = useState<{ key: string; name: string; sections: { title: string; guide: string }[] }[]>([]);
  const [topicRubrics, setTopicRubrics] = useState<EssayTopicRubric[]>([]);
  const [rubricDisclaimer, setRubricDisclaimer] = useState('');
  const [cardForm, setCardForm] = useState({ title: '', industry: '', scale: '', role: '', techStack: '', highlights: '', challenges: '', metrics: '' });
  const emptyEssayForm: EssayFormSnapshot = {
    id: null, title: '', topic: '', outline: '', abstract: '', body: '', projectCardId: '',
  };
  const [essayForm, setEssayForm] = useState<EssayFormSnapshot>(emptyEssayForm);
  const [selfScore, setSelfScore] = useState('');
  const [msg, setMsg] = useState('');
  const [essayBaseline, setEssayBaseline] = useState<EssayFormSnapshot>(emptyEssayForm);
  const [essaysLoaded, setEssaysLoaded] = useState(false);
  const [essayLoadError, setEssayLoadError] = useState(false);
  const [essaySaving, setEssaySaving] = useState(false);
  // #112 短提纲：主题筛选/抽取、参考结构折叠、预计 10 分钟已用时长（非硬限时）。
  const [topicKeyword, setTopicKeyword] = useState('');
  const [topicStatus, setTopicStatus] = useState<EssayTopicStatus>('all');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [outlineStartedAt, setOutlineStartedAt] = useState<number | null>(null);
  const [outlineElapsedSec, setOutlineElapsedSec] = useState(0);
  useEffect(() => {
    if (!outlineStartedAt) return;
    const tick = () => setOutlineElapsedSec(
      Math.max(0, Math.floor((Date.now() - outlineStartedAt) / 1000)),
    );
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [outlineStartedAt]);
  // #115 退回修复：保存代次守卫。切换稿件递增代次，保存晚响应只合并
  // 仍属同一草稿的表单（只补 id、保留保存期间新输入），不覆盖已切换目标。
  const essayGenRef = useRef(0);
  const essaySavingRef = useRef(false);
  const essayRefreshSeqRef = useRef(0);
  const [cardSaving, setCardSaving] = useState(false);
  const cardSavingRef = useRef(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const reviewBusyRef = useRef(false);

  // #115 独立测试退回：同案例侧，加载失败与空态分离、内部捕获异常
  // （500 不产生未捕获 rejection/console error），失败保留已有数据并明示；
  // finally 置 loaded，使待处理 openRequest 被消费而非悬置。
  const refresh = useCallback(async () => {
    const seq = ++essayRefreshSeqRef.current;
    try {
      const [c, e, meta] = await Promise.all([
        api<{ cards: ProjectCard[] }>('/api/project-cards'),
        api<{ essays: Essay[] }>('/api/essays'),
        api<{ topics: string[]; templates: typeof templates; topicRubrics?: EssayTopicRubric[]; rubricDisclaimer?: string }>('/api/essays/meta'),
      ]);
      if (essayRefreshSeqRef.current !== seq) return; // 旧响应不覆盖新刷新
      setCards(c.cards); setEssays(e.essays); setTopics(meta.topics); setTemplates(meta.templates);
      setTopicRubrics(meta.topicRubrics ?? []); setRubricDisclaimer(meta.rubricDisclaimer ?? '');
      setEssayLoadError(false);
    } catch {
      if (essayRefreshSeqRef.current === seq) setEssayLoadError(true);
    } finally {
      if (essayRefreshSeqRef.current === seq) setEssaysLoaded(true);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const count = (t: string) => [...t.replace(/\s+/g, '')].length;
  const abstractCount = count(essayForm.abstract);
  const bodyCount = count(essayForm.body);
  const outlineCount = count(essayForm.outline ?? '');

  const saveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cardSavingRef.current) return; // 防重复提交建两张项目卡
    const snapshot = { ...cardForm };
    cardSavingRef.current = true;
    setCardSaving(true);
    try {
      await api('/api/project-cards', { method: 'POST', body: JSON.stringify(snapshot) });
      // 保存期间继续编辑的新输入不被晚响应清空；未改动才清空表单。
      setCardForm((f) => (JSON.stringify(f) === JSON.stringify(snapshot)
        ? { title: '', industry: '', scale: '', role: '', techStack: '', highlights: '', challenges: '', metrics: '' }
        : f));
      setMsg('项目卡已保存，写论文时可引用其中的量化指标。');
      void refresh();
    } catch (err) {
      setMsg(err instanceof Error ? `项目卡保存失败：${err.message}` : '项目卡保存失败，请重试。');
    } finally {
      cardSavingRef.current = false;
      setCardSaving(false);
    }
  };
  const saveEssay = async (notice = '论文已保存。') => {
    if (essaySavingRef.current || reviewBusyRef.current) return;
    const snapshot: EssayFormSnapshot = { ...essayForm };
    const gen = essayGenRef.current;
    const payload = {
      title: snapshot.title || snapshot.topic || '未命名论文',
      topic: snapshot.topic, outline: snapshot.outline ?? '',
      abstract: snapshot.abstract, body: snapshot.body,
      projectCardId: snapshot.projectCardId ? Number(snapshot.projectCardId) : null,
    };
    essaySavingRef.current = true;
    setEssaySaving(true);
    try {
      let savedId = snapshot.id;
      if (snapshot.id) {
        await api(`/api/essays/${snapshot.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        const res = await api<{ essay: Essay }>('/api/essays', {
          method: 'POST', body: JSON.stringify(payload),
        });
        savedId = res.essay.id;
      }
      window.dispatchEvent(new Event('archlab:subject-recs-refresh'));
      void refresh();
      if (essayGenRef.current !== gen) return;
      // baseline 是实际已保存快照；表单只补 id，保存期间继续输入的新内容保留，
      // 且相对 baseline 仍算未保存，下一次保存提示正确。
      setEssayBaseline({ ...snapshot, id: savedId });
      setEssayForm((f) => ({ ...f, id: savedId }));
      setMsg(notice);
    } catch (err) {
      if (essayGenRef.current === gen) {
        setMsg(err instanceof Error ? `保存失败：${err.message}` : '保存失败，请重试。');
      }
    } finally {
      essaySavingRef.current = false;
      setEssaySaving(false);
    }
  };
  const saveOutline = async () => {
    if (!essayForm.topic) {
      setMsg('先选择或抽取一个主题，再保存提纲。');
      scrollToId('essay-outline-panel');
      return;
    }
    await saveEssay('提纲已保存，刷新后可恢复；继续整篇写作时同一稿件保留提纲。');
  };
  const selfReview = async () => {
    if (!essayForm.id) { setMsg('先保存论文再自评。'); return; }
    if (reviewBusyRef.current || essaySavingRef.current) return;
    const essayId = essayForm.id;
    const gen = essayGenRef.current;
    reviewBusyRef.current = true;
    setReviewBusy(true);
    try {
      await api(`/api/essays/${essayId}/self-review`, {
        method: 'POST', body: JSON.stringify({ score: Number(selfScore || 0) }),
      });
      void refresh();
      if (essayGenRef.current === gen) setMsg('自评已记录（本人记录，非官方评分）。');
    } catch (err) {
      if (essayGenRef.current === gen) {
        setMsg(err instanceof Error ? `自评记录失败：${err.message}` : '自评记录失败，请重试。');
      }
    } finally {
      reviewBusyRef.current = false;
      setReviewBusy(false);
    }
  };
  const aiReview = async () => {
    if (!essayForm.id) { setMsg('先保存论文。'); return; }
    if (reviewBusyRef.current || essaySavingRef.current) return;
    const essayId = essayForm.id;
    const gen = essayGenRef.current;
    reviewBusyRef.current = true;
    setReviewBusy(true);
    try {
      const res = await api<{ mock: boolean; score: number | null; text: string }>(
        `/api/essays/${essayId}/ai-review`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      void refresh();
      // AI 晚响应只展示在仍打开的同一稿件上，不串到已切换目标。
      if (essayGenRef.current === gen) {
        setMsg((res.score !== null ? `AI 批改 ${res.score}/75：` : '') + res.text);
      }
    } catch (err) {
      if (essayGenRef.current === gen) {
        setMsg(err instanceof Error ? err.message : 'AI 批改失败');
      }
    } finally {
      reviewBusyRef.current = false;
      setReviewBusy(false);
    }
  };

  // #107/#112：推荐/入口定位；已有未保存草稿先确认，不静默覆盖。
  const switchEssayForm = useCallback(async (
    next: EssayFormSnapshot,
    notice: string,
    scrollId = 'essay-writing-panel',
  ): Promise<boolean> => {
    if (essaySavingRef.current) {
      setMsg('正在保存论文，保存完成后再切换，避免晚响应覆盖新草稿。');
      scrollToId(scrollId);
      return false;
    }
    if (hasUnsavedEssayDraft(essayForm, essayBaseline)) {
      const ok = await confirm({
        title: '切换论文',
        message: '当前有未保存的论文草稿，切换将丢弃未保存内容。确定切换？先保存可保留草稿。',
        confirmLabel: '丢弃并切换', cancelLabel: '留在当前草稿', danger: true,
      });
      if (!ok) { scrollToId(scrollId); return false; }
    }
    essayGenRef.current += 1;
    setEssayForm(next);
    setEssayBaseline(next);
    setMsg(notice);
    scrollToId(scrollId);
    return true;
  }, [essayForm, essayBaseline, confirm]);

  const startOutlineWithTopic = useCallback(async (topic: string) => {
    if (topic === essayForm.topic && (essayForm.id || (essayForm.outline ?? '').trim())) {
      setMsg(`当前已是主题：${topic}，继续写提纲即可。`);
      scrollToId('essay-outline-panel');
      return;
    }
    const ok = await switchEssayForm(
      { id: null, title: '', topic, outline: '', abstract: '', body: '', projectCardId: '' },
      `已抽取主题：${topic}。预计 10 分钟列提纲，保存提纲后才落库。`,
      'essay-outline-panel',
    );
    if (ok) {
      setOutlineStartedAt(Date.now());
      setOutlineElapsedSec(0);
      document.getElementById('essay-outline-heading')?.focus();
    }
  }, [switchEssayForm, essayForm.topic, essayForm.id, essayForm.outline]);

  const drawTopic = useCallback(async () => {
    const topic = pickEssayTopic(topics, essayForm.topic);
    if (!topic) {
      setMsg(essayLoadError
        ? '论文主题加载失败，未能确认是否有主题（不是暂无主题），请重新加载。'
        : '暂无论文主题，不会跳转到综合选择题冒充论文训练；下方仍可直接建稿写整篇。');
      return;
    }
    await startOutlineWithTopic(topic);
    if (topics.length === 1) setMsg(`仅有 1 个主题，随机抽取允许重复：${topic}。预计 10 分钟列提纲。`);
  }, [topics, essayForm.topic, essayLoadError, startOutlineWithTopic]);

  const essaySnapshot = useCallback((e: Essay): EssayFormSnapshot => ({
    id: e.id, title: e.title, topic: e.topic, outline: e.outline ?? '',
    abstract: e.abstract, body: e.body,
    projectCardId: e.projectCardId ? String(e.projectCardId) : '',
  }), []);

  const handledEssayNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!openRequest || handledEssayNonce.current === openRequest.nonce) return;
    const target = openRequest;
    if (target.kind === 'essay' && !essaysLoaded) return;
    if ((target.kind === 'outline-start') && !essaysLoaded) return;
    handledEssayNonce.current = openRequest.nonce;
    // 一次性请求：执行前先按 nonce 精确清空父级请求，取消切换/离开重进不重放。
    onConsumeOpenRequest?.(openRequest.nonce);
    if (target.kind === 'topic-select') {
      scrollToId('essay-outline-panel');
      document.getElementById('essay-topic-keyword')?.focus();
    } else if (target.kind === 'outline-start') {
      void drawTopic();
    } else if (target.kind === 'topic') {
      void switchEssayForm(
        { id: null, title: '', topic: target.topic, outline: '', abstract: '', body: '', projectCardId: '' },
        `已按主题建稿：${target.topic}。填写摘要与正文后保存。`,
      );
    } else {
      const found = essays.find((e) => e.id === target.essayId);
      if (!found) {
        setMsg(essayLoadError
          ? '稿件列表加载失败，无法打开推荐草稿，请重新加载后再试。'
          : '该稿件不存在，未切换。');
        return;
      }
      // 有提纲先看提纲；无提纲且正文多时定位写作区。
      const scrollId = (found.outline ?? '').trim() && found.wordCheck.bodyCount < 300
        ? 'essay-outline-panel' : 'essay-writing-panel';
      void switchEssayForm(
        essaySnapshot(found),
        `已打开草稿：${found.title || found.topic}。`,
        scrollId,
      );
    }
  }, [openRequest, essays, essaysLoaded, switchEssayForm, drawTopic, essaySnapshot,
    onConsumeOpenRequest, essayLoadError]);

  // #142：按当前表单 topic 精确匹配，切换主题即换 rubric，不串主题；
  // 历史/未知 topic 无匹配时保留原文、只提示待补充，不强制变更稿件。
  const currentRubric = topicRubrics.find((r) => r.topic === essayForm.topic) ?? null;
  const writtenTopics = new Set(essays.map((e) => e.topic).filter(Boolean));
  const filteredTopics = filterEssayTopics(topics, writtenTopics, topicKeyword, topicStatus);
  const outlineDisabled = topics.length === 0;

  return (
    <section>
      {dialog}
      {!focus && <h2>论文训练</h2>}
      {essayLoadError && (
        <p className="error" role="alert">
          论文主题、稿件与项目卡加载失败，未能确认是否已有稿件（不是暂无稿件）；
          下方写作区仍可建稿，保存前请重新加载确认。
          <button className="ghost small" onClick={() => void refresh()}>重新加载</button>
        </p>
      )}
      {msg && <p className="hint">{msg}</p>}
      <div className="panel" id="essay-outline-panel">
        <h3 id="essay-outline-heading" tabIndex={-1}>短提纲练习（预计 10 分钟）</h3>
        <p className="muted">
          本站主题为自写训练主题，非真题题干；写作要求按下方参考结构自查。
          预计用时非硬限时：不自动提交、不锁输入、超时不丢弃。
          {outlineStartedAt && ` 已用 ${Math.floor(outlineElapsedSec / 60)} 分 ${outlineElapsedSec % 60} 秒。`}
        </p>
        {outlineDisabled && essaysLoaded && !essayLoadError && (
          <p className="muted">暂无论文主题，不会跳转到综合选择题冒充论文训练；下方仍可直接建稿写整篇。</p>
        )}
        <div className="toolbar subject-filter">
          <input
            id="essay-topic-keyword" placeholder="筛选主题关键词" value={topicKeyword}
            onChange={(e) => setTopicKeyword(e.target.value)} aria-label="论文主题关键词筛选"
          />
          <Select value={topicStatus} ariaLabel="论文主题状态筛选" placeholder="全部主题"
            onChange={(v) => setTopicStatus(v as EssayTopicStatus)}
            options={[
              { value: 'all', label: '全部主题' },
              { value: 'unwritten', label: '未写过' },
              { value: 'written', label: '已有稿件' },
            ]} />
          <button className="ghost" disabled={outlineDisabled || essaySaving}
            onClick={() => void drawTopic()}>
            随机抽一个
          </button>
          {(topicKeyword || topicStatus !== 'all') && (
            <button className="ghost small"
              onClick={() => { setTopicKeyword(''); setTopicStatus('all'); }}>
              清除筛选
            </button>
          )}
        </div>
        {filteredTopics.length > 0 ? (
          <div className="toolbar subject-topic-list">
            {filteredTopics.map((t) => (
              <button key={t} className={essayForm.topic === t ? 'small' : 'ghost small'}
                disabled={essaySaving}
                onClick={() => void startOutlineWithTopic(t)}>
                {t}{writtenTopics.has(t) ? '（已有稿件）' : ''}
              </button>
            ))}
          </div>
        ) : topics.length > 0 && (
          <p className="muted">
            没有符合筛选的主题。
            <button className="ghost small"
              onClick={() => { setTopicKeyword(''); setTopicStatus('all'); }}>
              清除筛选
            </button>
          </p>
        )}
        <p>
          当前主题：<strong>{essayForm.topic || '尚未选择'}</strong>
          {essayForm.id ? ' · 已关联保存的稿件' : ' · 未保存，保存提纲后建稿'}
        </p>
        {essayForm.topic && (
          <div className="panel" aria-label="主题训练问法与评分锚">
            {currentRubric?.status === 'ready' ? (
              <>
                <h4>主题训练问法与 75 分自评锚{currentRubric.kpSlug ? `（${currentRubric.kpSlug}）` : ''}</h4>
                {currentRubric.scopeNote && <p className="muted">{currentRubric.scopeNote}</p>}
                <p>{currentRubric.trainingPrompt}</p>
                {rubricDisclaimer && <p className="muted">{rubricDisclaimer}</p>}
                <details open>
                  <summary>建议提纲（摘要/背景/本人职责/问题约束/架构选择与权衡/实施验证/反思）</summary>
                  <ol>
                    {currentRubric.outline.map((sec) => (
                      <li key={sec.title}><strong>{sec.title}</strong>：{sec.guide}</li>
                    ))}
                  </ol>
                </details>
                <details open>
                  <summary>75 分自评锚（分项合计 {currentRubric.scoringAnchors.reduce((sum, a) => sum + a.points, 0)} 分）</summary>
                  <ul>
                    {currentRubric.scoringAnchors.map((a) => (
                      <li key={a.key}>
                        <strong>{a.title}（{a.points} 分）</strong>
                        <br />高：{a.high}
                        <br />中：{a.medium}
                        <br />低：{a.low}
                      </li>
                    ))}
                  </ul>
                </details>
                <details>
                  <summary>合理替代组织方式（选任一不扣分）</summary>
                  <ul>{currentRubric.alternatives.map((alt) => <li key={alt}>{alt}</li>)}</ul>
                </details>
                <details>
                  <summary>致命误解（自查）</summary>
                  <ul>{currentRubric.fatalMisconceptions.map((m) => <li key={m}>{m}</li>)}</ul>
                </details>
                <details>
                  <summary>可核原始来源</summary>
                  <ul>
                    {currentRubric.sources.map((src) => (
                      <li key={src.claim}>
                        {src.claim}——{src.citation}，{src.locator}
                        {src.url && <>（<a href={src.url} target="_blank" rel="noreferrer">原文</a>）</>}
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            ) : (
              <p className="muted">
                本主题的训练问法与评分锚待补充（尚未深改，不冒充已验）；
                可先用下方参考结构列提纲，历史稿件主题保持不变。
              </p>
            )}
          </div>
        )}
        <label>
          提纲要点（{outlineCount} 字）
          <textarea
            className="exam-text" rows={7} value={essayForm.outline ?? ''}
            placeholder="论点与项目素材；关键架构决策与取舍；量化指标；段落骨架"
            onChange={(e) => {
              if (!outlineStartedAt) setOutlineStartedAt(Date.now());
              setEssayForm((f) => ({ ...f, outline: e.target.value }));
            }}
          />
        </label>
        <div className="toolbar">
          <button disabled={essaySaving || (outlineDisabled && !essayForm.topic)} onClick={() => void saveOutline()}>
            {essaySaving ? '保存中…' : '保存提纲'}
          </button>
          <button className="ghost" onClick={() => {
            if (!(essayForm.outline ?? '').trim()) {
              setMsg('建议先写要点再对照参考结构。');
            }
            setTemplatesOpen((v) => !v);
          }}>
            {templatesOpen ? '收起参考结构' : '对照参考结构'}
          </button>
          <button className="ghost" onClick={() => {
            scrollToId('essay-writing-panel');
            document.getElementById('essay-writing-heading')?.focus();
          }}>
            继续整篇写作
          </button>
        </div>
        {templatesOpen && (
          <div>
            <p className="muted">自写结构模板，非真题范文/官方要求。逐段核对提纲是否覆盖：</p>
            {templates.map((t) => (
              <details key={t.key} open>
                <summary>{t.name}</summary>
                <ol>
                  {t.sections.map((s) => <li key={s.title}><strong>{s.title}</strong>：{s.guide}</li>)}
                </ol>
              </details>
            ))}
          </div>
        )}
      </div>
      <div className="panel" id="essay-writing-panel">
        <h3 id="essay-writing-heading" tabIndex={-1}>写作</h3>
        <details>
          <summary>本稿提纲（与短提纲区同一份，{outlineCount} 字）</summary>
          <textarea
            className="exam-text" rows={5} value={essayForm.outline ?? ''}
            placeholder="论点与项目素材；关键架构决策与取舍；量化指标；段落骨架"
            onChange={(e) => setEssayForm((f) => ({ ...f, outline: e.target.value }))}
          />
        </details>
        <div className="toolbar">
          <Select value={essayForm.topic} ariaLabel="论文题目" placeholder="选择论文题目"
            onChange={(v) => setEssayForm((f) => ({ ...f, topic: v }))}
            options={[{ value: '', label: '选择论文题目' }, ...topics.map((t) => ({ value: t, label: t }))]} />
          <Select value={essayForm.projectCardId} ariaLabel="关联项目卡" placeholder="关联项目卡（可选）"
            onChange={(v) => setEssayForm((f) => ({ ...f, projectCardId: v }))}
            options={[{ value: '', label: '关联项目卡（可选）' },
              ...cards.map((c) => ({ value: String(c.id), label: c.title }))]} />
          <input
            placeholder="论文标题" value={essayForm.title}
            onChange={(e) => setEssayForm((f) => ({ ...f, title: e.target.value }))}
          />
        </div>
        <label>
          摘要（{abstractCount}/300{abstractCount > 300 && '，已超限'}）
          <textarea className="exam-text" rows={4} value={essayForm.abstract}
            onChange={(e) => setEssayForm((f) => ({ ...f, abstract: e.target.value }))} />
        </label>
        <label>
          正文（{bodyCount}/2500{bodyCount > 2500 && '，已超限'}）
          <textarea className="exam-text" rows={16} value={essayForm.body}
            onChange={(e) => setEssayForm((f) => ({ ...f, body: e.target.value }))} />
        </label>
        <div className="toolbar">
          <button disabled={essaySaving} onClick={() => void saveEssay()}>
            {essaySaving ? '保存中…' : '保存论文'}
          </button>
          <label className="self-score">
            自评分（0–75，非官方评分）
            <input type="number" min={0} max={75} value={selfScore} onChange={(e) => setSelfScore(e.target.value)} />
          </label>
          <button className="ghost" disabled={essaySaving || reviewBusy} onClick={() => void selfReview()}>{reviewBusy ? '处理中…' : '记录自评'}</button>
          <button className="ghost" disabled={essaySaving || reviewBusy} onClick={() => void aiReview()}>{reviewBusy ? '处理中…' : 'AI 批改'}</button>
          <button className="ghost" disabled={essaySaving} onClick={() => void switchEssayForm(
            { id: null, title: '', topic: '', outline: '', abstract: '', body: '', projectCardId: '' }, '已新建一篇。',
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
                  {e.title} · {e.topic} · 提纲 {count(e.outline ?? '')} 字
                  {' · '}摘要 {e.wordCheck.abstractCount} 字 · 正文 {e.wordCheck.bodyCount} 字
                  {e.reviews[0] && ` · 最近自评 ${e.reviews[0].score}`}
                </span>
                <button className="ghost small" disabled={essaySaving} onClick={() => void switchEssayForm(
                  essaySnapshot(e), `已打开：${e.title || e.topic}。`,
                )}>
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
          onChange={(e) => setCardForm((f) => ({ ...f, title: e.target.value }))} />
        <input placeholder="行业 / 业务背景" value={cardForm.industry}
          onChange={(e) => setCardForm((f) => ({ ...f, industry: e.target.value }))} />
        <input placeholder="规模（用户量/数据量/团队）" value={cardForm.scale}
          onChange={(e) => setCardForm((f) => ({ ...f, scale: e.target.value }))} />
        <input placeholder="本人角色" value={cardForm.role}
          onChange={(e) => setCardForm((f) => ({ ...f, role: e.target.value }))} />
        <input placeholder="技术栈" value={cardForm.techStack}
          onChange={(e) => setCardForm((f) => ({ ...f, techStack: e.target.value }))} />
        <input placeholder="架构亮点" value={cardForm.highlights}
          onChange={(e) => setCardForm((f) => ({ ...f, highlights: e.target.value }))} />
        <input placeholder="关键挑战与解决" value={cardForm.challenges}
          onChange={(e) => setCardForm((f) => ({ ...f, challenges: e.target.value }))} />
        <input placeholder="量化指标（性能/可用性/成本）" value={cardForm.metrics}
          onChange={(e) => setCardForm((f) => ({ ...f, metrics: e.target.value }))} />
        <button type="submit" disabled={cardSaving}>{cardSaving ? '保存中…' : '保存项目卡'}</button>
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
