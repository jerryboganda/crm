'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { EntryFrame, EntryState } from './ui/entry';
import { useText } from './ui/preferences';

/** Nothing here waits for the animation bundle, which may be the part that did not arrive. */
export default function PageError({ error }: { error: unknown; retry: () => void }) {
  const t = useText();
  // A customer has no drafts on this device and no workspace to go back to.
  const outside = /^\/(pay|unsubscribe)\//.test(usePathname());
  useEffect(() => console.error(error), [error]);
  return (
    <EntryFrame>
      <section className="panel stack" role="alert">
        <EntryState icon="alert" tone="danger" title={t.crashed}>
          <p>{outside ? t.unavailable : t.crashedHelp}</p>
        </EntryState>
        <button className="primary wide" onClick={() => window.location.reload()}>
          {t.reload}
        </button>
        {!outside && (
          // A full load, because the client router may be what broke.
          <a className="button quiet" href="/today">
            {t.goToday}
          </a>
        )}
      </section>
    </EntryFrame>
  );
}
