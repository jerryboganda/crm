'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useText } from './preferences';
import { ThreadLoader } from './thread-line';

/** Sent by `instrumentation-client.ts` when the router starts to change page. */
export const leavingPage = 'crm:leaving';

/** On a slow line the next page takes seconds. Without this a press on a link looks ignored. */
export function Leaving() {
  const t = useText();
  const here = `${usePathname()}?${useSearchParams()}`;
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let timer = 0;
    const start = (event: Event) => {
      const next = new URL((event as CustomEvent<string>).detail, location.href);
      window.clearTimeout(timer);
      setSlow(false);
      if (`${next.pathname}?${next.searchParams}` === here) return;
      timer = window.setTimeout(() => setSlow(true), 250);
    };
    window.addEventListener(leavingPage, start);
    return () => {
      window.removeEventListener(leavingPage, start);
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [here]);

  return (
    slow && (
      <div className="leaving">
        <ThreadLoader label={t.loading} />
      </div>
    )
  );
}
