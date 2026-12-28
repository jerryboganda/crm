import type { ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/** Why nothing is here, and the one action that fills it. The thread beside it stops where the work has not begun. */
export function Empty({
  title,
  text,
  icon,
  action,
}: {
  title: ReactNode;
  text?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-mark" aria-hidden="true">
        <svg viewBox="0 0 120 48">
          <path d="M4 24 C 20 2, 36 46, 52 24" className="threadline-run" pathLength="1" />
          <path d="M52 24 C 68 2, 84 46, 116 24" className="empty-rest" />
        </svg>
        {icon && <Icon name={icon} />}
      </span>
      <div>
        <p className="empty-title">{title}</p>
        {text && <p className="muted">{text}</p>}
      </div>
      {action}
    </div>
  );
}

/** The shape of rows that are on their way. The words are for a reader that sees no shapes. */
export function Skeleton({ rows = 4, label }: { rows?: number; label: string }) {
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, at) => (
        <span key={at} aria-hidden="true">
          <i />
          <b />
        </span>
      ))}
    </div>
  );
}
