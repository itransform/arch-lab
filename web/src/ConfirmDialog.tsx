// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useEffect, useRef, useState } from 'react';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

/** 自有模态确认（替代原生 confirm/alert/prompt）：墨绿米白、深色适配、Esc 取消、默认聚焦取消、Tab 焦点陷阱。 */
export function useConfirm() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const confirm = (req: ConfirmRequest) =>
    new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setRequest(req);
    });
  const settle = (ok: boolean) => {
    setRequest(null);
    resolver.current?.(ok);
    resolver.current = null;
  };
  const dialog = request ? (
    <ConfirmDialog request={request} onSettle={settle} />
  ) : null;
  return { confirm, dialog };
}

function ConfirmDialog({ request, onSettle }: {
  request: ConfirmRequest;
  onSettle: (ok: boolean) => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<Element | null>(null);
  useEffect(() => {
    previousFocus.current = document.activeElement;
    // 默认聚焦安全选项「取消」，危险操作不落在确认按钮上，防误按 Enter/空格执行。
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onSettle(false); }
      if (e.key === 'Tab') {
        // 焦点陷阱：Tab/Shift+Tab 只在弹窗两个按钮间循环。
        e.preventDefault();
        const buttons = [cancelRef.current, confirmRef.current].filter(Boolean) as HTMLButtonElement[];
        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.shiftKey
          ? buttons[(idx <= 0 ? buttons.length : idx) - 1]
          : buttons[(idx + 1) % buttons.length];
        next?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (previousFocus.current instanceof HTMLElement) previousFocus.current.focus();
    };
  }, [onSettle]);
  return (
    <div className="modal-backdrop" onClick={() => onSettle(false)}>
      <div
        className="modal-card" role="alertdialog" aria-modal="true"
        aria-label={request.title} onClick={(e) => e.stopPropagation()}
      >
        <h3>{request.title}</h3>
        <p>{request.message}</p>
        <div className="toolbar modal-actions">
          <button ref={cancelRef} className="ghost" onClick={() => onSettle(false)}>
            {request.cancelLabel ?? '取消'}
          </button>
          <button
            ref={confirmRef}
            className={request.danger ? 'danger' : ''}
            onClick={() => onSettle(true)}
          >
            {request.confirmLabel ?? '确认'}
          </button>
        </div>
      </div>
    </div>
  );
}
