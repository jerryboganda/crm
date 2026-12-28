'use client';

import { useState } from 'react';
import type { PlansView } from '../../src/platform/plans';
import type { en } from '../language';
import { CurrencyOptions } from './currency-options';
import { Fold } from './fold';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useSession } from './session';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
type Act = (action: object) => Promise<boolean>;
type Term = PlansView['terms'][number];
export type HandPlan = { id: string; name: string; currency: string; seat_minor: number; every: string };
const methods = ['bank', 'cash', 'card', 'online', 'other'] as const;
export const methodNames: Record<(typeof methods)[number], keyof typeof en> = {
  bank: 'payBank',
  cash: 'payCash',
  card: 'payCard',
  online: 'payOnline',
  other: 'payOther',
};
export const today = () => new Intl.DateTimeFormat('en-CA', { dateStyle: 'short' }).format();
const digitsOf = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
/** What somebody typed, in the smallest unit of the currency. */
export const minorOf = (value: unknown, currency: string) =>
  Math.round(Number(value) * 10 ** digitsOf(currency));

const paidOf = (fields: FormData) => ({
  on: fields.get('on'),
  method: fields.get('method'),
  reference: String(fields.get('reference') ?? ''),
});

const zeros = (minor: number, currency: string) =>
  (minor / 10 ** digitsOf(currency)).toFixed(digitsOf(currency));

function PaymentFields({ term }: { term?: Term }) {
  const t = useText();
  return (
    <div className="fields">
      <label>
        {t.payOn}
        <input name="on" type="date" required max={today()} defaultValue={term?.paid_on ?? today()} />
      </label>
      <label>
        {t.payHow}
        <select name="method" defaultValue={term?.method ?? 'bank'}>
          {methods.map((method) => (
            <option key={method} value={method}>
              {t[methodNames[method]]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.payReference}
        <input
          name="reference"
          maxLength={120}
          dir="auto"
          autoComplete="off"
          defaultValue={term?.reference ?? ''}
        />
      </label>
    </div>
  );
}

function PaidAlready() {
  const t = useText();
  const [paid, setPaid] = useState(false);
  return (
    <>
      <label className="toggle">
        <input
          type="checkbox"
          name="paid"
          checked={paid}
          onChange={(event) => setPaid(event.target.checked)}
        />
        {t.payAlready}
      </label>
      {paid && <PaymentFields />}
    </>
  );
}

/** One agreed period: which plan, for how many people, from when, for how long and for how much. */
export function AgreementFields({ plans, plan }: { plans: HandPlan[]; plan: HandPlan }) {
  const t = useText();
  const [chosen, setChosen] = useState(plan.id);
  const [months, setMonths] = useState(plan.every === 'year' ? '12' : '1');
  const [seats, setSeats] = useState('3');
  const { money } = useFormats(zone);
  const current = plans.find(({ id }) => id === chosen) ?? plan;
  const usual = (current.seat_minor * Number(seats) * Number(months)) / (current.every === 'year' ? 12 : 1);
  return (
    <>
      <div className="fields">
        {plans.length > 1 && (
          <label>
            {t.plan}
            <select name="plan" value={chosen} onChange={(event) => setChosen(event.target.value)}>
              {plans.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {plans.length === 1 && <input type="hidden" name="plan" value={plan.id} />}
        <Seats value={seats} onChange={setSeats} />
        <label>
          {t.handStart}
          <input name="start" type="date" required max={today()} defaultValue={today()} />
        </label>
        <Months value={months} onChange={setMonths} />
        <Amount currency={current.currency} usual={usual} />
      </div>
      {usual > 0 && Number.isFinite(usual) && (
        <p className="small muted">
          {fill(t.handUsual, { amount: money(Math.round(usual), current.currency) })}
        </p>
      )}
      <PaidAlready />
    </>
  );
}

function Seats({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useText();
  return (
    <label>
      {t.handSeats}
      <input
        name="agreedSeats"
        type="number"
        inputMode="numeric"
        min={1}
        max={1000}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function Months({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useText();
  return (
    <label>
      {t.handMonths}
      <input
        name="months"
        type="number"
        inputMode="numeric"
        min={1}
        max={36}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function Amount({ currency, usual }: { currency: string; usual: number }) {
  const t = useText();
  const { locale } = usePreferences();
  const digits = digitsOf(currency);
  return (
    <label>
      {fill(t.handAmount, {
        currency: new Intl.DisplayNames(locale, { type: 'currency' }).of(currency) ?? currency,
      })}
      <input
        name="amount"
        type="number"
        inputMode="decimal"
        min={0}
        max={20_000_000}
        step={1 / 10 ** digits}
        required
        placeholder={usual > 0 ? zeros(usual, currency) : undefined}
      />
    </label>
  );
}

export function agreementOf(fields: FormData, plans: HandPlan[]) {
  const plan = plans.find(({ id }) => id === fields.get('plan'))!;
  return {
    plan: plan.id,
    seats: Number(fields.get('agreedSeats')),
    start: fields.get('start'),
    months: Number(fields.get('months')),
    amount: minorOf(fields.get('amount'), plan.currency),
    paid: fields.has('paid') ? paidOf(fields) : null,
  };
}

/** The plans that nobody can buy by card, kept apart from those with a price in Stripe. */
export function HandPlans({ plans, act }: { plans: PlansView['plans']; act: Act }) {
  const t = useText();
  const { count, money } = useFormats(zone);
  return (
    <section className="panel-part stack">
      <h2>{t.handPlans}</h2>
      <p className="muted">{t.handPlansHelp}</p>
      <ul className="lines">
        {plans.map((plan) => (
          <li className="line line-wraps" key={plan.id}>
            <div className="stack tight">
              <strong>
                <bdi>{plan.name}</bdi>
              </strong>
              <span className="small">
                {fill(plan.every === 'year' ? t.planPerYear : t.planPerMonth, {
                  price: money(plan.seat_minor, plan.currency),
                })}
              </span>
              <span className="small muted">
                {[
                  plan.messages
                    ? fill(t.planHasMessages, { count: count(plan.messages) })
                    : t.planAnyMessages,
                  plan.ai_calls === null ? t.planAnyAi : fill(t.planHasAi, { count: count(plan.ai_calls) }),
                  plan.channels
                    ? fill(t.planHasChannels, { count: count(plan.channels) })
                    : t.planAnyChannels,
                ].join(' · ')}
              </span>
            </div>
            <Fold icon="edit" className="plan-edit" label={<Named label={t.handEdit} name={plan.name} />}>
              <HandPlanForm plan={plan} act={act} />
            </Fold>
          </li>
        ))}
      </ul>
      <Fold icon="plus" label={t.handAdd}>
        <HandPlanForm key={plans.length} act={act} />
      </Fold>
    </section>
  );
}

/** The words on a button, and for a screen reader also whose button it is. */
export function Named({ label, name }: { label: string; name: string }) {
  return (
    <span>
      {label}
      <span className="sr-only">: {name}</span>
    </span>
  );
}

function HandPlanForm({ plan, act }: { plan?: PlansView['plans'][number]; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const limits = [
    ['messages', t.opsLimitMessages, plan?.messages, 1],
    ['aiCalls', t.opsLimitAi, plan?.ai_calls, 0],
    ['channels', t.opsLimitChannels, plan?.channels, 1],
    ['storageMb', t.opsLimitStorage, plan?.storage_mb, 1],
  ] as const;
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const limit = (name: string) => (fields.get(name) === '' ? null : Number(fields.get(name)));
        const currency = plan?.currency ?? String(fields.get('currency'));
        void act({
          action: 'save-hand-plan',
          plan: plan?.id ?? null,
          name: fields.get('name'),
          currency,
          seat: minorOf(fields.get('seat'), currency),
          every: fields.get('every'),
          messages: limit('messages'),
          aiCalls: limit('aiCalls'),
          channels: limit('channels'),
          storageMb: limit('storageMb'),
        });
      }}
    >
      <div className="fields">
        <label>
          {t.handName}
          <input
            name="name"
            required
            maxLength={200}
            dir="auto"
            autoComplete="off"
            defaultValue={plan?.name}
          />
        </label>
        <label>
          {t.handSeatPrice}
          <input
            name="seat"
            type="number"
            inputMode="decimal"
            min={0}
            max={20_000_000}
            step="any"
            required
            defaultValue={plan ? plan.seat_minor / 10 ** digitsOf(plan.currency) : ''}
          />
        </label>
        <label>
          {t.handCurrency}
          <select name="currency" defaultValue={plan?.currency ?? 'USD'} disabled={!!plan}>
            <CurrencyOptions />
          </select>
        </label>
        <label>
          {t.handEvery}
          <select name="every" defaultValue={plan?.every ?? 'month'}>
            <option value="month">{t.planMonthly}</option>
            <option value="year">{t.planYearly}</option>
          </select>
        </label>
      </div>
      <p className="small muted">{t.opsLimitHelp}</p>
      <div className="fields">
        {limits.map(([name, label, value, least]) => (
          <label key={name}>
            {label}
            <input
              name={name}
              type="number"
              inputMode="numeric"
              min={least}
              max={100_000_000}
              step={1}
              defaultValue={value ?? ''}
            />
          </label>
        ))}
      </div>
      <div>
        <button className="quiet" disabled={busy}>
          {t.opsSavePlan}
        </button>
      </div>
    </form>
  );
}

/** Puts a business on an agreed plan. The one it is on by hand ends when the new one starts. */
export function AgreeForm({ view, act }: { view: PlansView; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  // One id for each agreement, so a lost answer that is asked for again counts no second payment.
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const plans = view.plans.filter(({ price_id }) => price_id.startsWith('manual:'));
  if (!plans.length || !view.businesses.length) return null;
  return (
    <Fold icon="plus" label={t.handAgree}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          void act({
            action: 'agree-plan',
            request,
            workspace: fields.get('workspace'),
            ...agreementOf(fields, plans),
          }).then((saved) => {
            if (!saved) return;
            setRequest(crypto.randomUUID());
            form.closest('details')!.open = false;
          });
        }}
      >
        <p className="muted">{t.handAgreeHelp}</p>
        <label>
          {t.opsClient}
          <select name="workspace">
            {view.businesses.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <AgreementFields plans={plans} plan={plans[0]} />
        <div>
          <button className="primary" disabled={busy}>
            {t.handAgree}
          </button>
        </div>
      </form>
    </Fold>
  );
}

/** Renewing, payments, ending and the history of one business on an agreed plan. */
export function HandAccount({
  view,
  client,
  act,
}: {
  view: PlansView;
  client: PlansView['clients'][number];
  act: Act;
}) {
  const t = useText();
  const { busy, ask } = useSession();
  const terms = view.terms.filter(({ workspace_id }) => workspace_id === client.workspace_id);
  const [months, setMonths] = useState(String(client.months ?? 1));
  const [seats, setSeats] = useState(String(client.seats ?? 1));
  const runs = client.source === 'manual' && client.status === 'active';
  if (!terms.length) return null;
  const named = (label: string) => `${label}: ${client.name}`;
  const acts = `account-${client.workspace_id}`;
  const end = (when: 'now' | 'period') =>
    void ask({
      title: when === 'now' ? t.handEndNowAsk : t.handEndAsk,
      detail: when === 'now' ? t.handEndNowHelp : t.handEndHelp,
      confirm: when === 'now' ? t.handEndNow : t.handEnd,
    }).then((agreed) => {
      if (agreed) void act({ action: 'end-plan', workspace: client.workspace_id, when });
    });
  return (
    <>
      {runs && client.period_end && (
        <Fold icon="refresh" name={acts} label={<Named label={t.handRenew} name={client.name} />}>
          <form
            className="stack"
            key={client.period_end}
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              void act({
                action: 'renew-plan',
                workspace: client.workspace_id,
                seats: Number(seats),
                months: Number(fields.get('months')),
                amount: minorOf(fields.get('amount'), client.currency!),
                from: client.period_end,
                paid: fields.has('paid') ? paidOf(fields) : null,
              });
            }}
          >
            <p className="muted">{t.handRenewHelp}</p>
            <div className="fields">
              <Seats value={seats} onChange={setSeats} />
              <Months value={months} onChange={setMonths} />
              <Amount
                currency={client.currency!}
                usual={
                  ((client.amount ?? 0) * Number(months) * Number(seats)) /
                  ((client.months ?? 1) * (client.seats ?? 1))
                }
              />
            </div>
            <PaidAlready />
            <div>
              <button className="primary" disabled={busy}>
                {t.handRenew}
              </button>
            </div>
          </form>
        </Fold>
      )}
      <Fold icon="history" name={acts} label={<Named label={t.handHistory} name={client.name} />}>
        <ul className="lines">
          {terms.map((term) => (
            <li className="line line-wraps" key={term.id}>
              <TermLine term={term} zone={term.time_zone} />
              <details>
                <summary aria-label={`${term.paid_on ? t.payCorrect : t.payRecord}: ${term.plan_name}`}>
                  {term.paid_on ? t.payCorrect : t.payRecord}
                </summary>
                <form
                  className="stack"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void act({
                      action: 'record-payment',
                      workspace: client.workspace_id,
                      term: term.id,
                      ...paidOf(new FormData(event.currentTarget)),
                    });
                  }}
                >
                  <PaymentFields term={term} />
                  <div>
                    <button className="quiet" disabled={busy}>
                      {t.paySave}
                    </button>
                  </div>
                </form>
              </details>
              {term.paid_on && term.amount > 0 && (
                <details>
                  <summary aria-label={`${t.payRefund}: ${term.plan_name}`}>{t.payRefund}</summary>
                  <form
                    className="stack"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void act({
                        action: 'record-refund',
                        workspace: client.workspace_id,
                        term: term.id,
                        amount: minorOf(new FormData(event.currentTarget).get('refund'), term.currency),
                      });
                    }}
                  >
                    <p className="muted">{t.payRefundHelp}</p>
                    <div className="fields">
                      <label>
                        {fill(t.refundAmount, { currency: term.currency })}
                        <input
                          name="refund"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={zeros(term.amount, term.currency)}
                          step={1 / 10 ** digitsOf(term.currency)}
                          required
                          defaultValue={term.refunded ? zeros(term.refunded, term.currency) : ''}
                        />
                      </label>
                    </div>
                    <div>
                      <button className="quiet" disabled={busy}>
                        {t.payRefund}
                      </button>
                    </div>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
        {runs && (
          <div className="panel-end">
            {!client.cancel_at && (
              <button
                className="quiet"
                disabled={busy}
                aria-label={named(t.handEnd)}
                onClick={() => end('period')}
              >
                {t.handEnd}
              </button>
            )}
            <button
              className="danger"
              disabled={busy}
              aria-label={named(t.handEndNow)}
              onClick={() => end('now')}
            >
              {t.handEndNow}
            </button>
          </div>
        )}
      </Fold>
    </>
  );
}

/** One agreed period in words, as the operator and the owner both read it. */
export function TermLine({ term, zone }: { term: Omit<Term, 'workspace_id' | 'time_zone'>; zone: string }) {
  const t = useText();
  const { locale } = usePreferences();
  const { money, count } = useFormats(zone);
  const day = (at: string, timeZone = zone) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone }).format(new Date(at));
  return (
    <span className="stack tight">
      <strong>
        <bdi>{term.plan_name}</bdi>
        {' · '}
        {money(term.amount, term.currency)}
      </strong>
      <span className="small">
        {fill(t.planUseDates, { from: day(term.starts_at), to: day(term.ends_at) })}
        {' · '}
        {fill(t.opsSeats, { count: count(term.seats) })}
      </span>
      <span className={`small ${term.paid_on ? 'muted' : 'is-late'}`}>
        {term.paid_on && term.method
          ? fill(t.termPaid, { date: day(term.paid_on, 'UTC'), method: t[methodNames[term.method]] })
          : t.invoiceOpen}
        {term.reference && (
          <>
            {' · '}
            <bdi>{term.reference}</bdi>
          </>
        )}
        {term.refunded > 0 &&
          ` · ${fill(t.invoiceRefunded, { amount: money(term.refunded, term.currency) })}`}
        {term.ended_at && ` · ${fill(t.handEnded, { date: day(term.ended_at) })}`}
      </span>
    </span>
  );
}
