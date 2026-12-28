'use client';

import { Icon } from './icons';
import { useText } from './preferences';

/** Something could not be loaded. That is not the same as an empty list, so it never looks like one. */
export function LoadFault({ label, onRetry }: { label: string; onRetry: () => void }) {
  const t = useText();
  return (
    <div role="alert" className="panel fault">
      <Icon name="alert" />
      <p>{label}</p>
      <div>
        <button type="button" className="quiet" onClick={onRetry}>
          {t.retry}
        </button>
      </div>
    </div>
  );
}
