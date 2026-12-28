'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { accentTokens } from '../../src/accent';
import type { PayPage } from '../../src/pay';
import type { en } from '../language';
import { CopyButton } from './copy-field';
import { EntryFrame, EntryNote, EntryState, Work, type EntryTone } from './entry';
import { Icon, type IconName } from './icons';
import { fill, useText } from './preferences';
import { useCountUp } from './rolling';
import { useFormats } from './session';
import { ThreadLine } from './thread-line';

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

/** Remembers in this tab that the customer went off to pay. */
const leftFor = (reference: string) => `crm:pay:${reference}`;

/** What a customer sees from the link in the chat: what they are buying, what it costs, and how far it has come. */
export function Pay({ page, reference }: { page: PayPage; reference: string }) {
  const t = useText();
  const router = useRouter();
  const { money, date, count } = useFormats(page.zone);
  const { title, detail } = useWords(page);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<keyof typeof en>();
  const arrived = useRef(page.state);
  const [back, setBack] = useState(false);
  const settled = page.state === 'paid' || page.state === 'done';
  const confirmed = settled && (back || arrived.current === 'open');
  const shown = useCountUp(page.amount, confirmed);
  const watching = (page.state === 'open' && page.opened) || page.state === 'paid';

  useEffect(() => {
    // Most customers pay on the other page and come back to a new load, which would find the order simply paid.
    if (!settled) return;
    try {
      if (!sessionStorage.getItem(leftFor(reference))) return;
      sessionStorage.removeItem(leftFor(reference));
      setBack(true);
    } catch {}
  }, [settled, reference]);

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
      if (response.ok) {
        const { address } = await response.json();
        try {
          sessionStorage.setItem(leftFor(reference), '1');
        } catch {
          // Without storage the return is only less festive.
        }
        return window.location.assign(address);
      }
      if (response.status === 409) router.refresh();
      setProblem(response.status === 429 ? 'tooMany' : 'payFailed');
    } catch {
      setProblem('payFailed');
    }
    setLeaving(false);
  }

  const open = page.state === 'open';
  const sale = (
    <section className="panel stack">
      {page.demo && (
        <p className="state">
          <Icon name="info" size={18} />
          {t.payDemo}
        </p>
      )}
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
        {open && (
          <p className="state">
            <Icon name="clock" size={18} />
            {fill(t.payBefore, { time: date(page.expires_at) })}
          </p>
        )}
      </div>
      {open && page.online && page.opened && (
        <EntryNote icon="clock" tone="wait">
          {t.payWaiting}
        </EntryNote>
      )}
      {open && problem && (
        <div role="alert">
          <EntryNote icon="alert" tone="danger">
            {t[problem]}
          </EntryNote>
        </div>
      )}
      {open &&
        (page.online ? (
          <div className="stack tight">
            {/* After a first visit the money may be on its way, so paying again is no longer the obvious step. */}
            <Work
              type="button"
              className={`${page.opened ? 'quiet' : 'primary'} wide pay-go`}
              working={leaving}
              onClick={() => void pay()}
            >
              {t.payNow}
            </Work>
            <p className="state pay-safe">
              <Icon name="shield" size={18} />
              {t.payLeaving}
            </p>
          </div>
        ) : (
          <p>{t.payAsk}</p>
        ))}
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
              <dd className="row">
                <bdi>{page.tracking}</bdi>
                <CopyButton value={page.tracking} name={t.payTracking} look="icon" />
              </dd>
            </>
          )}
        </dl>
      )}
    </section>
  );
  const line = <ThreadLine stage={stages[page.state]} completion={page.completion} />;
  return (
    <EntryFrame
      business={page.business}
      className={`pay ${confirmed ? 'checkout is-confirmed' : ''}`}
      style={page.business.accent ? (accentTokens(page.business.accent).tokens as CSSProperties) : undefined}
    >
      <div className="stack">
        <div role="status">
          {page.state === 'open' ? (
            <h1 dir="auto">{title}</h1>
          ) : (
            <EntryState {...looks[page.state]} title={title} dir="auto">
              {detail && <p>{detail}</p>}
            </EntryState>
          )}
        </div>
        {/* Before paying, the price is the question. Afterwards it is how far the order has come. */}
        {open ? sale : line}
        {open ? line : sale}
      </div>
    </EntryFrame>
  );
}

const looks: Record<Exclude<PayPage['state'], 'open'>, { icon: IconName; tone: EntryTone }> = {
  expired: { icon: 'clock', tone: 'wait' },
  closed: { icon: 'lock', tone: 'wait' },
  refunded: { icon: 'undo', tone: 'wait' },
  paid: { icon: 'check', tone: 'good' },
  done: { icon: 'check', tone: 'good' },
};

export function PayMissing({ problem }: { problem: 'payMissing' | 'tooMany' }) {
  const t = useText();
  return (
    <EntryFrame className="pay">
      <section className="panel">
        <EntryState icon={problem === 'payMissing' ? 'link' : 'clock'} tone="wait" title={t[problem]}>
          {problem === 'payMissing' && <p>{t.payMissingHelp}</p>}
        </EntryState>
      </section>
    </EntryFrame>
  );
}
