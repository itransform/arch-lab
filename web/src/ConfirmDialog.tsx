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

/** 自有模态确认（替代原生 confirm/alert/prompt）：墨绿米白、深色适配、Esc 取消、Enter 确认、焦点管理。 */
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
  const confirmRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<Element | null>(null);
  useEffect(() => {
    previousFocus.current = document.activeElement;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onSettle(false); }
      if (e.key === 'Enter') { e.preventDefault(); onSettle(true); }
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
          <button className="ghost" onClick={() => onSettle(false)}>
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
