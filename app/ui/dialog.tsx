'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useText } from './preferences';

export type Question = { title: string; detail?: string; confirm: string; answer: (value: boolean) => void };

export function Dialog({
  title,
  onClose,
  className = '',
  children,
}: {
  title: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = box.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={box}
      className={`dialog ${className}`}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-body stack">
        <h2 id={heading}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({ question }: { question?: Question }) {
  const t = useText();
  if (!question) return null;
  return (
    <Dialog title={question.title} onClose={() => question.answer(false)}>
      {question.detail && <p>{question.detail}</p>}
      <div className="row row-end">
        <button className="quiet" autoFocus onClick={() => question.answer(false)}>
          {t.cancel}
        </button>
        <button className="danger" onClick={() => question.answer(true)}>
          {question.confirm}
        </button>
      </div>
    </Dialog>
  );
}
