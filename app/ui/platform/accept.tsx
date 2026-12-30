'use client';

import { useCallback, useEffect, useState } from 'react';
import { ruleNames } from '../../../src/platform/management/lists';
import { EntryFrame, EntryState, Work } from '../entry';
import { Skeleton } from '../empty';
import { fill, usePreferences, useText } from '../preferences';
import { ReceiptSheet, type Receipt } from './receipt';
import { Facts, Id, useDays, useWords } from './shared';

type Order = {
  company: string;
  order: string;
  plan: string | null;
  seats: number;
  channels: number | null;
  whatsappNumbers: number | null;
  months: number | null;
  startsOn: string;
  endsBefore: string;
  currency: string;
  amountMinor: number;
  discountMinor: number;
  taxMinor: number;
  dueMinor: number;
  paymentMethod: string | null;
  balanceDueOn: string | null;
  rules: Record<string, { en: string; ar: string }>;
};
type Seen = { acceptedAt: string | null } & (
  { kind: 'order'; shown: Order } | { kind: 'delivery'; shown: Receipt }
);

const ask = async (body: object) => {
  const response = await fetch('/api/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(response.status === 429 ? 'tooMany' : String(answer.error ?? 'unavailable'));
  return answer;
};

/** What a client reads and accepts. The secret of the link stays in the address after the `#`, which no server sees. */
export function Accept() {
  const t = useText();
  const word = useWords();
  const { date } = useDays();
  const [token, setToken] = useState('');
  const [seen, setSeen] = useState<Seen>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const secret = window.location.hash.slice(1);
    setToken(secret);
    setProblem(undefined);
    if (!secret) return setProblem('linkExpired');
    try {
      setSeen(await ask({ action: 'read', token: secret }));
    } catch (error) {
      setProblem(error instanceof Error && error.message !== 'invalid' ? error.message : 'linkExpired');
    }
  }, []);
  useEffect(() => void load(), [load]);
  const accept = async (name: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await ask({ action: 'accept', token, name });
      await load();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'unavailable');
    }
    setBusy(false);
  };

  if (!seen)
    return (
      <EntryFrame>
        {problem ? (
          <section className="panel">
            <EntryState icon="link" tone="wait" title={word(problem)}>
              {problem === 'linkExpired' && <p>{t.plLinkGone}</p>}
            </EntryState>
          </section>
        ) : (
          <Skeleton rows={6} label={t.loading} />
        )}
      </EntryFrame>
    );

  return (
    <EntryFrame
      name={seen.kind === 'order' ? seen.shown.company : seen.shown.companyName}
      width="read"
      className="accept"
    >
      <div className="stack">
        <h1>{seen.kind === 'order' ? t.plAcceptOrder : t.plAcceptDelivery}</h1>
        {seen.kind === 'order' ? <OrderTerms order={seen.shown} /> : <ReceiptSheet receipt={seen.shown} />}
        <section className="panel stack no-print">
          {seen.acceptedAt ? (
            <p role="status">{fill(t.plAcceptedDone, { date: date(seen.acceptedAt) })}</p>
          ) : (
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                void accept(String(new FormData(event.currentTarget).get('name')).trim());
              }}
            >
              <p>{t.plAcceptIntro}</p>
              <label>
                {t.plAcceptName}
                <input name="name" autoComplete="name" minLength={2} maxLength={120} required />
              </label>
              <label className="toggle">
                <input type="checkbox" required />
                {t.plAcceptTick}
              </label>
              {problem && (
                <p role="alert" className="notice warning">
                  {word(problem)}
                </p>
              )}
              <Work type="submit" className="primary wide" working={busy}>
                {t.plAcceptButton}
              </Work>
            </form>
          )}
        </section>
      </div>
    </EntryFrame>
  );
}

function OrderTerms({ order }: { order: Order }) {
  const t = useText();
  const word = useWords();
  const { locale } = usePreferences();
  const { money, day } = useDays();
  const cash = (value: number) => money(value, order.currency);
  return (
    <>
      <section className="panel stack">
        <Facts
          rows={[
            [t.plCompany, <bdi key="company">{order.company}</bdi>],
            [t.plOrderRef, <Id key="order">{order.order}</Id>],
            order.plan ? [t.plPlan, <bdi key="plan">{order.plan}</bdi>] : null,
            [
              t.plLimits,
              fill(t.plLimitsText, {
                seats: String(order.seats),
                channels: String(order.channels ?? t.plNoLimit),
                numbers: String(order.whatsappNumbers ?? t.plNoLimit),
              }),
            ],
            [t.plTerm, `${day(order.startsOn)} – ${day(order.endsBefore)}`],
            order.months ? [t.plMonths, String(order.months)] : null,
            order.amountMinor !== order.dueMinor ? [t.plAmount, cash(order.amountMinor)] : null,
            order.discountMinor ? [t.plDiscount, cash(order.discountMinor)] : null,
            order.taxMinor ? [t.plTax, cash(order.taxMinor)] : null,
            [t.plTotal, <strong key="total">{cash(order.dueMinor)}</strong>],
            order.paymentMethod ? [t.plMethod, word(`plMethod_${order.paymentMethod}`)] : null,
            order.balanceDueOn ? [t.plDue, day(order.balanceDueOn)] : null,
          ]}
        />
      </section>
      <section className="panel stack" aria-labelledby="terms">
        <h2 id="terms">{t.plRulesTitle}</h2>
        {ruleNames.map((name) => (
          <div className="stack tight" key={name}>
            <h3>{word(`plRule_${name}`)}</h3>
            <p dir="auto">{order.rules[name]?.[locale]}</p>
          </div>
        ))}
      </section>
    </>
  );
}
