// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useCallback, useEffect, useState } from 'react';
import { api, pct } from './api.js';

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
  id: number; subject: string; subjectLabel: string; title: string; status: string;
  score: number | null; maxScore: number; correctCount: number | null;
  questionCount: number; degradedReason: string | null; items: SimItem[];
}
interface SimSummary {
  id: number; subjectLabel: string; status: string; score: number | null;
  maxScore: number; questionCount: number; startedAt: string;
}

export function SimulationView({ focus }: { focus: boolean }) {
  const [subject, setSubject] = useState('comprehensive');
  const [sim, setSim] = useState<Simulation | null>(null);
  const [history, setHistory] = useState<SimSummary[]>([]);
  const [answers, setAnswers] = useState<Record<number, { selected: string[]; answerText: string; selfScore: string }>>({});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const refreshHistory = useCallback(async () => {
    const data = await api<{ simulations: SimSummary[] }>('/api/simulations');
    setHistory(data.simulations);
  }, []);
  useEffect(() => { void refreshHistory(); }, [refreshHistory]);

  const start = async () => {
    setError(''); setMsg('');
    try {
      const data = await api<{ simulation: Simulation }>('/api/simulations', {
        method: 'POST', body: JSON.stringify({ subject }),
      });
      setSim(data.simulation);
      setAnswers(Object.fromEntries(data.simulation.items.map((i) => [
        i.id, { selected: i.selected, answerText: i.answerText, selfScore: '' },
      ])));
    } catch (err) { setError(err instanceof Error ? err.message : '开考失败'); }
  };
  const open = async (id: number) => {
    const data = await api<{ simulation: Simulation }>(`/api/simulations/${id}`);
    setSim(data.simulation);
    setAnswers(Object.fromEntries(data.simulation.items.map((i) => [
      i.id,
      {
        selected: i.selected, answerText: i.answerText,
        selfScore: i.selfScore === null ? '' : String(i.selfScore),
      },
    ])));
  };
  const payload = () =>
    Object.entries(answers).map(([itemId, a]) => ({
      itemId: Number(itemId),
      selected: a.selected,
      answerText: a.answerText,
      ...(a.selfScore !== '' ? { selfScore: Number(a.selfScore) } : {}),
    }));
  const save = async () => {
    if (!sim) return;
    try {
      await api(`/api/simulations/${sim.id}/answers`, {
        method: 'PUT', body: JSON.stringify({ answers: payload() }),
      });
      setMsg('草稿已保存，可分段继续作答。');
    } catch (err) { setError(err instanceof Error ? err.message : '保存失败'); }
  };
  const submit = async () => {
    if (!sim || !window.confirm('确认交卷？交卷后不可修改，将揭示答案与解析。')) return;
    try {
      const data = await api<{ simulation: Simulation }>(`/api/simulations/${sim.id}/submit`, {
        method: 'POST', body: JSON.stringify({ answers: payload() }),
      });
      setSim(data.simulation);
      setMsg(`已交卷：${data.simulation.score} / ${data.simulation.maxScore} 分。`);
      void refreshHistory();
    } catch (err) { setError(err instanceof Error ? err.message : '交卷失败'); }
  };
  const submitted = sim?.status === 'submitted';
  const answeredCount = sim
    ? sim.items.filter((i) => {
        const a = answers[i.id];
        return a && (a.selected.length > 0 || a.answerText.trim() !== '');
      }).length
    : 0;

  return (
    <section>
      {!focus && <h2>全真模拟</h2>}
      <div className="toolbar">
        <select value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="comprehensive">综合知识（75 题）</option>
          <option value="case">案例分析（3 题）</option>
          <option value="essay">论文（1 题）</option>
        </select>
        <button onClick={() => void start()}>开始模拟考</button>
        {sim && !submitted && (
          <>
            <button className="ghost" onClick={() => void save()}>保存草稿</button>
            <button onClick={() => void submit()}>交卷</button>
            <span className="muted">已答 {answeredCount}/{sim.questionCount}</span>
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {msg && <p className="hint">{msg}</p>}
      {sim?.degradedReason && <p className="error">{sim.degradedReason}</p>}
      {sim && (
        <div>
          <p className="muted">
            {sim.title} · 共 {sim.questionCount} 题 · 满分 {sim.maxScore}
            {submitted && ` · 得分 ${sim.score}${sim.correctCount !== null ? ` · 答对 ${sim.correctCount} 题` : ''}`}
          </p>
          {sim.items.map((item) => {
            const a = answers[item.id] ?? { selected: [], answerText: '', selfScore: '' };
            return (
              <article key={item.id} className="panel quiz-card">
                <div className="quiz-meta">
                  <span className="badge">第 {item.position} 题 · {item.maxScore} 分</span>
                  {submitted && item.kind === 'choice' && (
                    <span className={item.correct ? 'badge' : 'badge warn'}>
                      {item.correct ? '答对' : `答错，正确答案 ${item.answer?.join('、')}`}
                    </span>
                  )}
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
                          key={letter} className={cls} disabled={submitted}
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
                      value={a.answerText} disabled={submitted}
                      onChange={(e) => setAnswers((prev) => ({
                        ...prev, [item.id]: { ...a, answerText: e.target.value },
                      }))}
                    />
                    {!submitted && (
                      <label className="self-score">
                        自评分（0–{item.maxScore}，对照参考要点诚实评估）
                        <input
                          type="number" min={0} max={item.maxScore} value={a.selfScore}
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
                  {h.status === 'submitted' ? `${h.score}/${h.maxScore} 分` : '进行中'} · {h.startedAt}
                </span>
                <button className="ghost small" onClick={() => void open(h.id)}>
                  {h.status === 'submitted' ? '复盘' : '继续作答'}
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

export function CaseView({ focus }: { focus: boolean }) {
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

  const refresh = useCallback(async () => {
    const [list, sum] = await Promise.all([
      api<{ cases: CaseMaterial[]; errorTags: string[] }>('/api/cases'),
      api<CaseSummary>('/api/cases/summary'),
    ]);
    setCases(list.cases); setErrorTags(list.errorTags); setSummary(sum);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const open = (cs: CaseMaterial) => {
    setActive(cs);
    setAnswers(cs.questions.map(() => ''));
    setSelfScore(''); setTags([]); setReference(null); setMsg(''); setAiFeedback('');
  };
  const submit = async () => {
    if (!active) return;
    try {
      const res = await api<{ reference: string[] }>(`/api/cases/${active.id}/drills`, {
        method: 'POST',
        body: JSON.stringify({ answers, selfScore: Number(selfScore || 0), errorTags: tags }),
      });
      setReference(res.reference);
      setMsg('已记录本次演练，对照参考要点复盘。');
      void refresh();
    } catch (err) { setMsg(err instanceof Error ? err.message : '提交失败'); }
  };

  return (
    <section>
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
          <button className="ghost small" onClick={() => setActive(null)}>← 返回案例列表</button>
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

export function EssayView({ focus }: { focus: boolean }) {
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

  const refresh = useCallback(async () => {
    const [c, e, meta] = await Promise.all([
      api<{ cards: ProjectCard[] }>('/api/project-cards'),
      api<{ essays: Essay[] }>('/api/essays'),
      api<{ topics: string[]; templates: typeof templates }>('/api/essays/meta'),
    ]);
    setCards(c.cards); setEssays(e.essays); setTopics(meta.topics); setTemplates(meta.templates);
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
    } else {
      const res = await api<{ essay: Essay }>('/api/essays', {
        method: 'POST', body: JSON.stringify(payload),
      });
      setEssayForm((f) => ({ ...f, id: res.essay.id }));
    }
    setMsg('论文已保存。');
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

  return (
    <section>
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
      <div className="panel">
        <h3>写作</h3>
        <div className="toolbar">
          <select value={essayForm.topic} onChange={(e) => setEssayForm({ ...essayForm, topic: e.target.value })}>
            <option value="">选择论文题目</option>
            {topics.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select value={essayForm.projectCardId} onChange={(e) => setEssayForm({ ...essayForm, projectCardId: e.target.value })}>
            <option value="">关联项目卡（可选）</option>
            {cards.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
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
          <button className="ghost" onClick={() => setEssayForm({ id: null, title: '', topic: '', abstract: '', body: '', projectCardId: '' })}>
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
                <button className="ghost small" onClick={() => setEssayForm({
                  id: e.id, title: e.title, topic: e.topic, abstract: e.abstract,
                  body: e.body, projectCardId: e.projectCardId ? String(e.projectCardId) : '',
                })}>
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
