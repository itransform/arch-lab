// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useEffect, useRef, useState } from 'react';

export interface SelectOption { value: string; label: string }

/**
 * 自有下拉组件（替代原生 select，展开列表不再是浏览器原生样式）：
 * 墨绿米白、深色适配、选中/悬停态、键盘上下+Enter+Esc、点击外部关闭、焦点管理。
 */
export function Select({ value, options, onChange, disabled, ariaLabel, placeholder }: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
    setHighlight(Math.max(0, options.findIndex((o) => o.value === value)));
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, options, value]);

  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
    buttonRef.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault(); setOpen(true); return;
    }
    if (!open) return;
    if (e.key === 'Tab') { setOpen(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); buttonRef.current?.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => Math.min(h + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (options[highlight]) choose(options[highlight].value);
    }
  };
  return (
    <div className="arch-select" ref={rootRef}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <button
        ref={buttonRef} type="button" className="arch-select-btn" disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)} onKeyDown={onKey}
      >
        <span>{selected?.label ?? placeholder ?? value}</span>
        <span className="arch-select-arrow" aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul className="arch-select-list" role="listbox" aria-label={ariaLabel} ref={listRef}>
          {options.map((o, i) => (
            <li key={o.value}>
              <button
                type="button" role="option" tabIndex={-1} aria-selected={o.value === value}
                className={`arch-select-item${o.value === value ? ' selected' : ''}${i === highlight ? ' highlight' : ''}`}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => choose(o.value)}
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
