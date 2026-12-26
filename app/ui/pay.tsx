'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { accentTokens } from '../../src/accent';
import type { PayPage } from '../../src/pay';
import type { en } from '../language';
import { fill, usePreferences, useText } from './preferences';
import { useCountUp } from './rolling';
import { useFormats } from './session';
import { ThreadLine } from './thread-line';
import { Wordmark } from './wordmark';

const stages: Record<PayPage['state'], string> = {
  open: 'Awaiting payment',
  expired: 'Offer sent',
  closed: 'Offer sent',
  paid: 'Paid',
  done: 'Active',
  refunded: 'Lost',
};

function useWords(page: PayPage): { title: string; detail?: string } {
  const t = useText();
  const access = page.completion === 'Active' && !page.delivers;
  switch (page.state) {
    case 'open':
      return { title: fill(t.payFor, { name: page.business.name }) };
    case 'expired':
      return { title: t.payExpired, detail: t.payExpiredHelp };
    case 'closed':
      return { title: t.payClosed, detail: t.payClosedHelp };
    case 'refunded':
      return { title: t.payRefunded, detail: t.payRefundedHelp };
    case 'done':
      return { title: access ? t.payActive : t.payDelivered };
    case 'paid':
      return page.dispatched_at
        ? { title: t.payShipped }
        : { title: t.payDone, detail: access ? t.payDoneAccess : t.payDoneDelivery };
  }
}

/** What a customer sees from the link in the chat: what they are buying, what it costs, and how far it has come. */
export function Pay({ page, reference }: { page: PayPage; reference: string }) {
  const t = useText();
  const router = useRouter();
  const { locale } = usePreferences();
  const { money, date, count } = useFormats(page.zone);
  const { title, detail } = useWords(page);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<keyof typeof en>();
  const arrived = useRef(page.state);
  const confirmed = arrived.current === 'open' && ['paid', 'done'].includes(page.state);
  const shown = useCountUp(page.amount, confirmed);
  const watching = (page.state === 'open' && page.opened) || page.state === 'paid';

  useEffect(() => {
    if (!watching) return;
    const look = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const timer = window.setInterval(look, 15_000);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [watching, router]);

  useEffect(() => {
    // Coming back with the browser's own button restores this page exactly as it was left, button and all.
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setLeaving(false);
      router.refresh();
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [router]);

  async function pay() {
    setLeaving(true);
    setProblem(undefined);
    try {
      const response = await fetch('/api/pay', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ref: reference, query: window.location.search.slice(0, 4000) || undefined }),
      });
      if (response.ok) return window.location.assign((await response.json()).address);
      if (response.status === 409) router.refresh();
      setProblem(response.status === 429 ? 'tooMany' : 'payFailed');
    } catch {
      setProblem('payFailed');
    }
    setLeaving(false);
  }

  return (
    <main
      className={`entry entry-single pay stack ${confirmed ? 'checkout is-confirmed' : ''}`}
      lang={locale}
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      style={page.business.accent ? (accentTokens(page.business.accent).tokens as CSSProperties) : undefined}
    >
      <header>
        <Wordmark business={page.business} named />
        <Language />
      </header>
      {page.demo && <p className="demo">{t.payDemo}</p>}
      <div role="status" className="stack tight">
        <h1 dir="auto">{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      <ThreadLine stage={stages[page.state]} completion={page.completion} />
      <section className="panel stack">
        <ul className="lines">
          {page.lines.map((line, index) => (
            <li key={index} className="line">
              <span dir="auto">
                {line.name}
                {line.quantity > 1 && <span className="muted"> × {count(line.quantity)}</span>}
              </span>
              {line.unit_amount !== null && (page.lines.length > 1 || page.delivery > 0) && (
                <bdi>{money(line.unit_amount * line.quantity, page.currency)}</bdi>
              )}
            </li>
          ))}
          {page.delivery > 0 && (
            <li className="line">
              <span>{t.payDelivery}</span>
              <bdi>{money(page.delivery, page.currency)}</bdi>
            </li>
          )}
        </ul>
        <div className="pay-total">
          <span>{t.payTotal}</span>
          <strong className="figure">
            <span className="sr-only">{money(page.amount, page.currency)}</span>
            <bdi aria-hidden="true">{money(shown, page.currency)}</bdi>
          </strong>
        </div>
        {page.state === 'open' && (
          <>
            <p className="muted">{fill(t.payBefore, { time: date(page.expires_at) })}</p>
            {page.online ? (
              <>
                <button className="primary" disabled={leaving} onClick={() => void pay()}>
                  {t.payNow}
                </button>
                <p className="small muted">{t.payLeaving}</p>
                {page.opened && <p className="small muted">{t.payWaiting}</p>}
              </>
            ) : (
              <p>{t.payAsk}</p>
            )}
            {problem && (
              <div role="alert">
                <p>{t[problem]}</p>
              </div>
            )}
          </>
        )}
        {page.dispatched_at && (page.carrier || page.tracking) && (
          <dl className="facts">
            {page.carrier && (
              <>
                <dt>{t.payCarrier}</dt>
                <dd dir="auto">{page.carrier}</dd>
              </>
            )}
            {page.tracking && (
              <>
                <dt>{t.payTracking}</dt>
                <dd>
                  <bdi>{page.tracking}</bdi>
                </dd>
              </>
            )}
          </dl>
        )}
      </section>
    </main>
  );
}

export function PayMissing({ problem }: { problem: 'payMissing' | 'tooMany' }) {
  const t = useText();
  const { locale } = usePreferences();
  return (
    <main className="entry entry-single pay stack" lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <header>
        <Wordmark />
        <Language />
      </header>
      <h1>{t[problem]}</h1>
      {problem === 'payMissing' && <p>{t.payMissingHelp}</p>}
    </main>
  );
}

function Language() {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  return (
    <button
      className="text"
      lang={locale === 'en' ? 'ar' : 'en'}
      onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}
    >
      {t.language}
    </button>
  );
}
