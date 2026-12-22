// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useEffect, useRef } from 'react';

export type AnswerState = 'unanswered' | 'answered' | 'correct' | 'wrong';
export interface AnswerCardItem {
  state: AnswerState;
  bookmarked?: boolean;
}

const STATE_LABEL: Record<AnswerState, string> = {
  unanswered: '未答', answered: '已答', correct: '答对', wrong: '答错',
};

/** 答题卡：题号网格四态双编码（颜色+符号）、计数、进度条、图例、交卷。PC 刷题/模拟考共用，App 二期可复用口径。 */
export function AnswerCard({ items, current, onJump, jumpDisabled, onSubmit, submitLabel, submitDisabled, extra }: {
  items: AnswerCardItem[];
  current: number;
  onJump: (index: number) => void;
  /** 判分/交卷在途时禁止跳题（与 onJump 守卫叠加，按钮层先禁用）。 */
  jumpDisabled?: boolean;
  onSubmit?: () => void;
  submitLabel?: string;
  submitDisabled?: boolean;
  extra?: React.ReactNode;
}) {
  const answered = items.filter((i) => i.state !== 'unanswered').length;
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gridRef.current
      ?.querySelector(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <aside className="answer-card" aria-label="答题卡">
      <div className="answer-card-head">
        <strong>答题卡</strong>
        <span className="muted">已答 {answered}/{items.length}</span>
      </div>
      {extra}
      <div className="answer-progress" role="progressbar" aria-valuenow={answered} aria-valuemax={items.length}>
        <span style={{ width: `${items.length ? (answered / items.length) * 100 : 0}%` }} />
      </div>
      <div className="answer-grid" ref={gridRef}>
        {items.map((item, i) => (
          <button
            key={i} type="button" data-index={i}
            className={`answer-cell ${item.state}${i === current ? ' current' : ''}`}
            aria-label={`第 ${i + 1} 题，${STATE_LABEL[item.state]}${item.bookmarked ? '，已收藏' : ''}`}
            aria-current={i === current ? 'true' : undefined}
            disabled={jumpDisabled}
            onClick={() => onJump(i)}
          >
            {i + 1}
            {item.state === 'answered' && <span className="answer-mark" aria-hidden="true">✓</span>}
            {item.state === 'correct' && <span className="answer-mark" aria-hidden="true">✓</span>}
            {item.state === 'wrong' && <span className="answer-mark" aria-hidden="true">✗</span>}
            {item.bookmarked && <span className="answer-bookmark" aria-hidden="true">★</span>}
          </button>
        ))}
      </div>
      <div className="answer-legend muted">
        <span><i className="legend-dot unanswered" />未答</span>
        <span><i className="legend-dot answered" />已答✓</span>
        <span><i className="legend-dot correct" />答对</span>
        <span><i className="legend-dot wrong" />答错✗</span>
        <span>★收藏</span>
      </div>
      {onSubmit && (
        <button className="answer-submit" disabled={submitDisabled} onClick={onSubmit}>{submitLabel ?? '交卷'}</button>
      )}
    </aside>
  );
}
