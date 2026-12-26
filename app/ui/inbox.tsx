'use client';

import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import type { Queue } from '../../src/inbox';
import { Availability } from './notices';
import { fill, usePreferences, useText } from './preferences';
import { InboxQueue, isQueue, queueLabels } from './queue';
import { inboxPlace, useWorkspace } from './session';

export function useQueue(): Queue {
  const asked = useSearchParams().get('queue');
  return isQueue(asked) ? asked : 'all';
}

export function InboxFrame({ children }: { children: ReactNode }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot } = useWorkspace();
  const { id } = useParams<{ id?: string }>();
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const queue = useQueue();
  const counts = snapshot.counts;
  const number = new Intl.NumberFormat(locale);

  const show = (next: Queue) => router.replace(next === 'all' ? path : `${path}?queue=${next}`);

  useEffect(() => {
    sessionStorage.setItem(inboxPlace, params.size ? `${path}?${params}` : path);
  }, [path, params]);

  if (active.role === 'finance') return <SalesOnly />;
  return (
    <div className={`inbox ${id ? 'has-open' : ''}`}>
      <section className="inbox-list" aria-label={t.inbox}>
        <h1>{t.inbox}</h1>
        <div className="inbox-now">
          {counts &&
            (counts.unanswered > 0 ? (
              <Link href={`${path}?queue=unanswered`} replace>
                {fill(t.needReply, { count: number.format(counts.unanswered) })}
              </Link>
            ) : (
              <p className="muted">{t.caughtUp}</p>
            ))}
          <Availability />
        </div>
        {!!snapshot.comments?.waiting && (
          <Link href="/comments" className="line-link phone-only">
            {fill(t.commentsWaiting, { count: number.format(snapshot.comments.waiting) })}
          </Link>
        )}
        <label>
          {t.queue}
          <select value={queue} onChange={(event) => show(event.target.value as Queue)}>
            {(Object.keys(queueLabels) as Queue[]).map((name) => (
              <option key={name} value={name}>
                {t[queueLabels[name]]}
                {name !== 'all' && name !== 'leads' && counts ? ` (${number.format(counts[name])})` : ''}
              </option>
            ))}
          </select>
        </label>
        <InboxQueue queue={queue} open={id} deal={params.get('deal')} onQueue={show} />
      </section>
      <div className="inbox-main">{children}</div>
    </div>
  );
}

export function InboxEmpty() {
  const t = useText();
  return (
    <section className="inbox-empty">
      <h2>{t.choose}</h2>
      <p className="muted">{t.conversationHelp}</p>
    </section>
  );
}

/** Finance reads confirmed sales only, whatever address they open. */
export function SalesOnly() {
  const t = useText();
  return (
    <section className="panel stack">
      <h1>{t.recordMissing}</h1>
      <p>{t.financeToday}</p>
      <p>
        <Link href="/today">{t.goToday}</Link>
      </p>
    </section>
  );
}
