'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { currencyDigits, minorUnits } from '../../src/money';
import { can } from '../../src/permissions';
import type { Order } from '../../src/records';
import type { en } from '../language';
import { useCheckout } from './checkout';
import { ClaimState, OrderName } from './claims';
import { instantOf, localOf, zoneName } from './clock';
import { CopyButton } from './copy-field';
import { Fold } from './fold';
import { Icon, type IconName } from './icons';
import { OrderOwner } from './order-owner';
import { fill, usePreferences, useText } from './preferences';
import { Refused } from './refused';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';

export const paymentMethods: Record<string, keyof typeof en> = {
  bank: 'payBank',
  cash: 'payCash',
  card: 'payCard',
  wallet: 'payWallet',
  other: 'payOther',
};

/** Writes about money, then shows what the server made of it. */
export function useSell() {
  const { post, refresh, run, notify } = useWorkspace();
  return (action: object, notice: keyof typeof en = 'saved') =>
    run(async () => {
      await post('/api/sales', action);
      await refresh();
      notify(notice);
    });
}

type Sure = { separate?: true; repeated?: true };
/** Writes a payment down. One that looks like another is asked about first, because only a person can tell them apart. */
export function usePayment() {
  const t = useText();
  const { post, refresh, run, notify, ask } = useWorkspace();
  return (actionFor: (sure: Sure) => object, notice: keyof typeof en = 'saved') =>
    run(async () => {
      const sure: Sure = {};
      for (;;)
        try {
          await post('/api/sales', actionFor(sure));
          break;
        } catch (error) {
          if (!(error instanceof Refused)) throw error;
          if (error.message === 'matchingOnline' && !sure.separate) {
            if (!(await ask({ title: t.twoPayments, confirm: t.countBoth }))) return;
            sure.separate = true;
          } else if (error.message === 'referenceElsewhere' && !sure.repeated) {
            const method = t[paymentMethods[error.about ?? 'other']];
            if (!(await ask({ title: fill(t.sameReference, { method }), confirm: t.countBoth }))) return;
            sure.repeated = true;
          } else throw error;
        }
      await refresh();
      notify(notice);
    });
}

/** How far an order got, line by line. */
export function useOrderFacts() {
  const t = useText();
  const { active } = useWorkspace();
  const { date, money } = useFormats(active.time_zone);
  return (order: Order): { text: string; late?: boolean }[] => {
    const access = active.completion_stage === 'Active' && !order.needs_dispatch;
    const facts: { text: string; late?: boolean }[] = [];
    const add = (label: string, at: string | null, late = false) => {
      if (at) facts.push({ text: fill(label, { time: date(at) }), late });
    };
    if (order.status === 'awaiting') {
      if (!order.sent_at) facts.push({ text: t.notSent });
      else add(Date.parse(order.expires_at) > Date.now() ? t.waitsUntil : t.offerEnded, order.expires_at);
      add(t.openedPage, order.opened_at);
      const { recorded } = order;
      if (recorded)
        facts.push({
          text: fill(recorded.state === 'waiting' ? t.recordWaiting : t.recordRefused, {
            reference: recorded.reference,
            reason: recorded.reason ?? '',
          }),
        });
      return facts;
    }
    add(t.paidAt, order.settled_at);
    if (order.refunded > 0)
      facts.push({ text: fill(t.refundedAmount, { amount: money(order.refunded, order.currency) }) });
    if (order.late) add(access ? t.accessDue : t.deliveryDue, order.access_due_at, true);
    add(t.sentOut, order.dispatched_at);
    if (order.carrier || order.tracking)
      facts.push({ text: [order.carrier, order.tracking].filter(Boolean).join(' · ') });
    add(access ? t.accessSince : t.arrivedAt, order.fulfilled_at);
    if (order.access_ended_at) add(t.accessEnded, order.access_ended_at);
    else add(t.accessUntil, order.access_until);
    return facts;
  };
}

/**
 * One order: what was sold, how far it got, and the next thing a person can do about it. An erased customer has no chat.
 * `leads` where this order holds the one main step of its place.
 */
export function OrderCard({
  order,
  conversation,
  leads,
}: {
  order: Order;
  conversation: string | null;
  leads?: boolean;
}) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const checkout = useCheckout();
  const facts = useOrderFacts()(order);
  const sell = useSell();
  const readOnly = useReadOnly();
  const awaiting = order.status === 'awaiting';
  const reviews = can(active, 'verify_payments');
  const ours = !order.managed && order.refunded < order.amount && !readOnly;
  const hands = order.status === 'paid' && ours;
  const access = active.completion_stage === 'Active' && !order.needs_dispatch;
  return (
    <section className="order" aria-label={order.name}>
      <div className="deal-head">
        <strong>
          <bdi>{order.name}</bdi>
        </strong>
        <bdi>{money(order.amount, order.currency)}</bdi>
      </div>
      {order.kind !== 'initial' && (
        <p className="small muted">{order.kind === 'renewal' ? t.kindRenewal : t.kindTopUp}</p>
      )}
      <div className="order-name">
        <p className="small muted">
          <OrderName order={{ ...order, reference: null }} />
        </p>
        <CopyButton value={order.ref} text={t.copyOrder} look="icon" />
      </div>
      {order.reference && (
        <div className="order-name">
          <p className="small muted">{fill(t.orderReference, { reference: order.reference })}</p>
          <CopyButton value={order.reference} text={t.copyReference} look="icon" />
        </div>
      )}
      <ul className="small muted">
        {facts.map(({ text, late }) => (
          <li key={text} className={late ? 'is-late' : undefined}>
            {late && <Icon name="alert" size={16} />} {text}
          </li>
        ))}
        {order.deliver_to && (
          <li dir="auto">
            {t.deliverTo}: {order.deliver_to}
          </li>
        )}
      </ul>
      <ClaimState order={order} conversation={conversation} />
      <div className="row">
        {order.sent_at && (
          <button className="quiet" onClick={() => checkout.open(order.ref)}>
            <Icon name="eye" size={20} />
            {t.showCheckout}
          </button>
        )}
        {hands && !access && (!order.needs_dispatch || order.dispatched_at) && (
          <button
            className={leads ? 'primary' : 'quiet'}
            disabled={busy}
            onClick={() => void sell({ action: 'complete-order', ref: order.ref })}
          >
            <Icon name="box" size={20} />
            {t.markDelivered}
          </button>
        )}
      </div>
      {hands && access && <AccessForm order={order} leads={leads} />}
      {order.status === 'fulfilled' && access && ours && (
        <Step key={order.access_until} icon="calendar" label={t.accessChangeEnd}>
          <AccessForm order={order} />
        </Step>
      )}
      {hands && order.needs_dispatch && !order.dispatched_at && (
        <Step icon="box" label={t.markSent} leads={leads}>
          <DispatchForm order={order} />
        </Step>
      )}
      {awaiting && order.recorded?.state !== 'waiting' && !readOnly && (
        <Step icon="coins" label={t.recordPayment} leads={leads}>
          <PaymentForm order={order.ref} />
        </Step>
      )}
      {order.manual && reviews && !awaiting && order.refunded < order.amount && (
        <Step key={order.refunded} icon="undo" label={t.recordRefund}>
          <RefundForm order={order} />
        </Step>
      )}
      <OrderOwner order={order} conversation={conversation} />
    </section>
  );
}

const Step = ({
  label,
  icon,
  leads,
  children,
}: {
  label: string;
  icon: IconName;
  leads?: boolean;
  children: ReactNode;
}) => (
  <Fold label={label} icon={icon} look={leads ? 'primary' : 'quiet'}>
    {children}
  </Fold>
);

const filled = (fields: FormData, name: string) => String(fields.get(name) ?? '').trim() || undefined;

/** Turns access on, or moves the day it ends. A website that gives the access reports both by itself. */
function AccessForm({ order, leads }: { order: Order; leads?: boolean }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const sell = useSell();
  const on = order.status === 'fulfilled';
  const dayOf = (at: string | number) => localOf(at, active.time_zone).slice(0, 10);
  const [today] = useState(() => dayOf(Date.now()));
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const accessUntil = filled(new FormData(event.currentTarget), 'accessUntil');
        void sell(
          on
            ? { action: 'access-end', ref: order.ref, accessUntil: accessUntil ?? null }
            : { action: 'complete-order', ref: order.ref, accessUntil },
        );
      }}
    >
      <label>
        {t.accessLastDay}
        <input
          name="accessUntil"
          type="date"
          min={today}
          defaultValue={order.access_until ? dayOf(order.access_until) : ''}
        />
        <span className="hint">
          {t.accessLastDayHelp} {on && t.accessNoEnd}
        </span>
      </label>
      <div>
        <button className={on || leads ? 'primary' : 'quiet'} disabled={busy}>
          {on ? t.accessSaveEnd : t.markActive}
        </button>
      </div>
    </form>
  );
}

function DispatchForm({ order }: { order: Order }) {
  const t = useText();
  const { busy } = useWorkspace();
  const sell = useSell();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void sell({
          action: 'dispatch',
          ref: order.ref,
          carrier: filled(fields, 'carrier'),
          tracking: filled(fields, 'tracking'),
        });
      }}
    >
      <label>
        {t.carrier}
        <input name="carrier" maxLength={80} dir="auto" />
      </label>
      <label>
        {t.tracking}
        <input name="tracking" maxLength={200} dir="ltr" autoComplete="off" />
      </label>
      <button className="primary" disabled={busy}>
        {t.markSent}
      </button>
    </form>
  );
}

/** What is known about a payment that did not come through the website. */
export function PaymentFields() {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const [now] = useState(() => localOf(Date.now(), active.time_zone));
  return (
    <>
      <label>
        {t.paymentMethod}
        <select name="method">
          {Object.entries(paymentMethods).map(([method, label]) => (
            <option key={method} value={method}>
              {t[label]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.paymentReference}
        <input name="reference" required minLength={3} maxLength={120} dir="ltr" autoComplete="off" />
      </label>
      <label>
        {t.paymentDate}
        <input name="paidAt" type="datetime-local" required defaultValue={now} max={now} />
      </label>
      <p className="small muted">
        <bdi>{zoneName(active.time_zone, locale)}</bdi>
      </p>
    </>
  );
}

export const paymentIn = (fields: FormData, timeZone: string) => ({
  method: fields.get('method'),
  reference: filled(fields, 'reference'),
  paidAt: instantOf(String(fields.get('paidAt')), timeZone),
});

function PaymentForm({ order }: { order: string }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const record = usePayment();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void record(
          (sure) => ({
            action: 'record-payment',
            ref: order,
            ...paymentIn(fields, active.time_zone),
            note: filled(fields, 'note'),
            ...sure,
          }),
          'paymentSentToReview',
        );
      }}
    >
      <PaymentFields />
      <label>
        {t.paymentNote}
        <textarea name="note" rows={2} maxLength={1000} dir="auto" />
      </label>
      <button className="primary" disabled={busy}>
        {t.recordPayment}
      </button>
    </form>
  );
}

function RefundForm({ order }: { order: Order }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const sell = useSell();
  const [wrong, setWrong] = useState(false);
  const digits = currencyDigits(order.currency);
  const problem = `refund-${order.ref}`;
  return (
    <form
      className="stack"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const amount = minorUnits(String(fields.get('amount')), digits);
        setWrong(!amount);
        if (amount)
          void sell({
            action: 'record-refund',
            ref: order.ref,
            amount,
            reference: filled(fields, 'reference'),
            reason: filled(fields, 'reason'),
          });
      }}
    >
      <label>
        {fill(t.refundAmount, { currency: order.currency })}
        <input
          name="amount"
          required
          inputMode="decimal"
          autoComplete="off"
          onChange={() => setWrong(false)}
          aria-invalid={wrong}
          aria-describedby={wrong ? problem : undefined}
        />
      </label>
      {wrong && (
        <p id={problem} className="notice warning" role="alert">
          {fill(t.amountInvalid, { digits: count(digits) })}
        </p>
      )}
      <label>
        {t.refundReference}
        <input name="reference" required minLength={3} maxLength={120} dir="ltr" autoComplete="off" />
      </label>
      <label>
        {t.refundWhy}
        <input name="reason" required maxLength={500} dir="auto" />
      </label>
      <button className="danger" disabled={busy}>
        {t.recordRefund}
      </button>
    </form>
  );
}
