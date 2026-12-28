'use client';

import { useRouter } from 'next/navigation';
import type { InboxRow } from '../../src/inbox';
import { load } from './data';
import { Icon } from './icons';
import { useText } from './preferences';
import { conversationLink } from './queue';
import { useWorkspace } from './session';

/** Leads on to whoever has waited longest. It asks for them only when it is pressed. */
export function NextWaiting({
  id,
  waits,
  className = '',
}: {
  id: string;
  waits: boolean;
  className?: string;
}) {
  const t = useText();
  const router = useRouter();
  const { active, snapshot, cache, busy, run, notify } = useWorkspace();
  // The open chat counts too while its own customer waits.
  if ((snapshot.counts?.unanswered ?? 0) <= (waits ? 1 : 0)) return null;
  return (
    <button
      type="button"
      className={`quiet ${className}`}
      disabled={busy}
      title={t.nextWaiting}
      onClick={() =>
        void run(async () => {
          const { rows } = await load<{ rows: InboxRow[] }>('/api/inbox?queue=unanswered', active.id);
          const next = rows.find(({ conversation }) => conversation !== id);
          if (!next) return notify('caughtUp');
          cache.set(`name:${next.conversation}`, next.name);
          router.push(conversationLink(next.conversation));
        })
      }
    >
      <span>{t.nextWaiting}</span>
      <Icon name="arrow" size={18} />
    </button>
  );
}
