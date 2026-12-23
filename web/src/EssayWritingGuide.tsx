// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useState } from 'react';
import {
  ESSAY_SECTIONS, beginGuidedEssayBody, essayCharacterCount,
  parseGuidedEssayBody, replaceEssaySection,
} from './essayWritingGuide.js';
import './essay-writing-guide.css';

interface Props {
  body: string;
  abstract: string;
  onBodyChange: (body: string) => void;
}

/** 正文仍以父表单 body 为唯一数据源；切换视图不重写已有正文。 */
export function EssayWritingGuide({ body, abstract, onBodyChange }: Props) {
  const [mode, setMode] = useState<'free' | 'guided'>(() => parseGuidedEssayBody(body) ? 'guided' : 'free');
  const [preview, setPreview] = useState(false);
  const sections = parseGuidedEssayBody(body);
  const showingGuide = mode === 'guided' && sections !== null;
  const canGuide = body === '' || sections !== null;
  const total = essayCharacterCount(body);
  const begin = () => {
    const next = beginGuidedEssayBody(body);
    if (next === null) return;
    if (next !== body) onBodyChange(next);
    setMode('guided');
  };
  return (
    <section className="essay-guide" aria-label="论文正文编辑">
      <div className="essay-guide-head">
        <div>
          <h4>正文（{total}/2500{total > 2500 && '，已超限'}）</h4>
          <p className="muted">分段建议为自编练习辅助，正文建议约2000–2500字，题面要求优先。不是官方评分。</p>
        </div>
        <div className="essay-guide-modes" role="group" aria-label="正文写作模式">
          <button type="button" className={!showingGuide ? '' : 'ghost'} aria-pressed={!showingGuide}
            onClick={() => setMode('free')}>自由写作</button>
          <button type="button" className={showingGuide ? '' : 'ghost'} aria-pressed={showingGuide}
            disabled={!canGuide} onClick={begin}>分段写作向导</button>
        </div>
      </div>
      {!canGuide && (
        <p className="muted" role="status">当前正文不符合完整向导标题结构，已保留原文并使用自由写作；不会自动切分或覆盖旧稿。可在空白新稿使用向导。</p>
      )}
      {showingGuide && sections ? (
        <>
          <p className="muted">按真实项目素材写作。摘要仍在上方编辑；标题与五段正文一并保存，整体字数包含正文标题。</p>
          <div className="essay-guide-progress" aria-label="分段进度">
            {ESSAY_SECTIONS.map((section, i) => {
              const count = essayCharacterCount(sections[i] ?? '');
              return <span key={section.title} className="essay-guide-chip" data-done={count > 0}>
                第{i + 1}段 · {count > 0 ? '已填写' : '待填写'}
              </span>;
            })}
          </div>
          {ESSAY_SECTIONS.map((section, i) => {
            const count = essayCharacterCount(sections[i] ?? '');
            return <div className="essay-guide-section" key={section.title}>
              <label>
                <span className="essay-guide-section-title">{section.title}</span>
                <span className="essay-guide-count">{count} 字 / 建议 {section.min}–{section.max} 字{count > section.max ? '（超出建议）' : ''}</span>
                <span className="muted essay-guide-prompt">{section.prompt}</span>
                <textarea className="exam-text" rows={i === 2 ? 8 : 4} value={sections[i] ?? ''}
                  aria-label={'第' + (i + 1) + '段' + section.title}
                  onChange={(e) => {
                    const next = replaceEssaySection(body, i, e.target.value);
                    if (!parseGuidedEssayBody(next)) setMode('free');
                    onBodyChange(next);
                  }} />
              </label>
            </div>;
          })}
        </>
      ) : (
        <label>
          正文
          <textarea className="exam-text" rows={16} value={body}
            onChange={(e) => onBodyChange(e.target.value)} />
        </label>
      )}
      <button type="button" className="ghost small" aria-expanded={preview}
        onClick={() => setPreview((open) => !open)}>{preview ? '收起全文预览' : '预览组合全文'}</button>
      {preview && (
        <article className="essay-guide-preview" aria-label="论文全文预览">
          <h4>摘要 · {essayCharacterCount(abstract)} 字</h4>
          <pre>{abstract || '尚未填写摘要'}</pre>
          <h4>正文 · {total} 字</h4>
          <pre>{body || '尚未填写正文'}</pre>
          <p className="muted">当前表单的只读预览，不会保存或评分。请使用下方原有保存按钮。</p>
        </article>
      )}
    </section>
  );
}
