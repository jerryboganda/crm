'use client';

import * as m from 'motion/react-m';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { BillingView, ChangePreview } from '../../src/billing';
import type { en } from '../language';
import { useRecord } from './data';
import { TermLine } from './by-hand';
import { Skeleton } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { Prompt } from './prompt';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { Meter, State } from './toolbar';

type Offer = BillingView['plans'][number];
type Measure = BillingView['use'][number]['measure'];
const names: Record<Measure, keyof typeof en> = { messages: 'planMessagesUsed', ai: 'planAiUsed' };
const each: Record<Measure, keyof typeof en> = { messages: 'planEachMessage', ai: 'planEachAi' };
const extraNames: Record<Measure, keyof typeof en> = { messages: 'planMoreMessages', ai: 'planMoreAi' };

function useDay() {
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: active.time_zone });
  return (at: string | Date) => format.format(new Date(at));
}

/** One unit of extra use can cost less than the smallest coin. */
function useUnitPrice() {
  const { locale } = usePreferences();
  return (unit: string, currency: string) => {
    const { maximumFractionDigits: digits = 2 } = new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions();
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 6 }).format(
      +unit / 10 ** digits,
    );
  };
}

function usePlan() {
  const { active, run, post, notify } = useWorkspace();
  const { value, error, retry } = useRecord<BillingView>('/api/billing');
  const change = (action: object, done: () => void = () => notify('saved')) =>
    run(async () => {
      try {
        await post('/api/billing', action);
        done();
      } finally {
        retry();
      }
    });
  /** The provider's own page takes the card. This app never sees it. */
  const leave = (action: object) =>
    run(async () => {
      const { url } = await post('/api/billing', action);
      location.assign(url);
    });
  return { active, value, error, retry, change, leave };
}
type Actions = Pick<ReturnType<typeof usePlan>, 'change' | 'leave'>;

export function PlanPage() {
  const t = useText();
  const { value, error, retry, change, leave } = usePlan();
  const router = useRouter();
  const paid = useSearchParams().get('paid') === '1';
  const asked = useRef(false);
  const { notify } = useWorkspace();
  useEffect(() => {
    if (!paid || asked.current) return;
    asked.current = true;
    void change({ action: 'refresh' }, () => notify('planThanks')).then(() =>
      router.replace('/settings/plan', { scroll: false }),
    );
  });
  return (
    <Page title={t.plan} note={value?.payments === 'test' ? t.planTest : undefined}>
      {error && <LoadFault label={t.planLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={5} label={t.loading} />}
      {value && (
        <>
          <Standing view={value} leave={leave} change={change} />
          <Use view={value} />
          <Choose view={value} change={change} leave={leave} />
          <Extra view={value} change={change} />
          <Terms view={value} />
          <Invoices view={value} leave={leave} />
          <Leaving view={value} change={change} />
        </>
      )}
    </Page>
  );
}

/** Agreed with the service and still running. Nothing about it can be changed from here. */
const byHand = ({ subscription, standing }: BillingView) =>
  !!subscription?.byHand && (standing === 'active' || standing === 'grace');
const live = ({ subscription }: BillingView) =>
  !subscription?.byHand && ['trialing', 'active', 'past_due'].includes(subscription?.status ?? '');
const chosen = ({ plans, subscription }: BillingView) => plans.find(({ id }) => id === subscription?.plan);

function Standing({ view, leave, change }: { view: BillingView } & Actions) {
  const t = useText();
  const day = useDay();
  const { active, busy } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const { standing, subscription, trial, seatsUsed, seatLimit } = view;
  const plan = chosen(view);
  const until = subscription?.cancelAt;
  const agreed = byHand(view);
  const sold = view.plans.some(({ offered }) => offered);
  const [title, detail] =
    standing === 'restricted'
      ? view.terms.length > 0 && !sold
        ? [t.handEndedTitle, t.handEndedHelp]
        : [t.planEndedTitle, t.planEndedHelp]
      : standing === 'grace'
        ? agreed
          ? [t.handLate, fill(t.handLateHelp, { date: day(subscription!.graceUntil!) })]
          : [t.planLate, fill(t.planLateHelp, { date: day(subscription!.graceUntil!) })]
        : until
          ? [fill(t.planEndsOn, { date: day(until) }), agreed ? t.handEndsHelp : t.planEndsHelp]
          : standing === 'active'
            ? [plan?.name ?? t.plan, agreed ? t.handHelp : null]
            : standing === 'trial'
              ? [
                  fill(t.planTrialUntil, { date: day(trial!.endsAt) }),
                  sold ? t.planTrialHelp : t.planTrialFree,
                ]
              : [t.planOpenTitle, t.planOpenHelp];
  const urgent = standing === 'restricted' || standing === 'grace';
  return (
    <section className="panel stack plan-standing">
      <PanelHead
        icon={urgent ? 'alert' : until ? 'clock' : 'card'}
        tone={standing === 'restricted' ? 'danger' : standing === 'grace' ? 'signal' : ''}
        title={<bdi>{title}</bdi>}
      />
      {detail && <p>{detail}</p>}
      <dl className="figures">
        <div>
          <dt className="small muted">{t.planSeats}</dt>
          <dd className="figure">
            {seatLimit === null || standing === 'restricted'
              ? count(seatsUsed)
              : fill(t.planOf, { used: count(seatsUsed), all: count(seatLimit) })}
          </dd>
        </div>
        {plan && live(view) && (
          <div>
            <dt className="small muted">{plan.every === 'year' ? t.planYearly : t.planMonthly}</dt>
            <dd className="figure">{money(plan.seat_minor * (subscription?.seats ?? 0), plan.currency)}</dd>
          </div>
        )}
        {agreed && !until && subscription?.periodEnd && (
          <div>
            <dt className="small muted">{t.handPaidUntil}</dt>
            <dd className="figure">{day(subscription.periodEnd)}</dd>
          </div>
        )}
        {live(view) && !urgent && !until && subscription?.periodEnd && (
          <div>
            <dt className="small muted">
              {subscription.status === 'trialing' ? t.planFirstPayment : t.planRenews}
            </dt>
            <dd className="figure">{day(subscription.periodEnd)}</dd>
          </div>
        )}
      </dl>
      {view.caps?.seats != null && !agreed && (
        <p className="small muted">{fill(t.planSetSeats, { count: count(view.caps.seats) })}</p>
      )}
      {subscription && !subscription.byHand && (
        <div className="row">
          {until && live(view) && (
            <button className="primary" disabled={busy} onClick={() => void change({ action: 'resume' })}>
              {t.planResume}
            </button>
          )}
          <button
            className={standing === 'grace' ? 'primary' : 'quiet'}
            disabled={busy}
            onClick={() => void leave({ action: 'portal' })}
          >
            <Icon name="card" size={20} />
            {t.planCard}
          </button>
        </div>
      )}
    </section>
  );
}

function Use({ view }: { view: BillingView }) {
  const t = useText();
  const day = useDay();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const plan = chosen(view);
  const size = (bytes: number) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(
      bytes / 1_048_576,
    );
  const rows = [
    ...view.use.map(({ measure, used, allowance, payable, cost, spent, forecast }) => ({
      name: t[names[measure]],
      used,
      allowance,
      text: count(used),
      all: allowance === null ? null : count(allowance),
      notes: [
        payable > 0 &&
          plan &&
          fill(t.planExtraSoFar, { count: count(payable), cost: money(cost, plan.currency) }),
        spent
          ? t[measure === 'messages' ? 'planMessagesSpent' : 'planAiSpent']
          : !!forecast && fill(t.planForecast, { count: count(forecast), date: day(view.window.end) }),
      ],
      late: spent,
    })),
    {
      name: t.channelsTitle,
      used: view.channels.used,
      allowance: view.channels.allowance,
      text: count(view.channels.used),
      all: view.channels.allowance === null ? null : count(view.channels.allowance),
      notes: [],
      late: false,
    },
    ...(view.numbers.allowance === null
      ? []
      : [
          {
            name: t.bizNumbers,
            used: view.numbers.used,
            allowance: view.numbers.allowance,
            text: count(view.numbers.used),
            all: count(view.numbers.allowance),
            notes: [],
            late: false,
          },
        ]),
    {
      name: t.planStorage,
      used: view.storage.used,
      allowance: view.storage.allowance,
      text: size(view.storage.used),
      all: view.storage.allowance === null ? null : size(view.storage.allowance),
      notes: [
        view.storage.allowance !== null && view.storage.used >= view.storage.allowance && t.planStorageSpent,
      ],
      late: view.storage.allowance !== null && view.storage.used >= view.storage.allowance,
    },
  ];
  return (
    <section className="panel stack">
      <PanelHead icon="gauge" title={t.planUse}>
        <p className="muted small">
          {fill(t.planUseDates, { from: day(view.window.start), to: day(view.window.end) })}
        </p>
      </PanelHead>
      <dl className="plan-use">
        {rows.map(({ name, used, allowance, text, all, notes, late }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              <span className="pair-line">
                <strong>{all === null ? text : fill(t.planOf, { used: text, all })}</strong>
                {allowance === null && view.plans.length > 0 && (
                  <span className="small muted">{t.planNoLimit}</span>
                )}
              </span>
              {allowance !== null && <Meter used={used} limit={Math.max(1, allowance)} label={name} />}
              {notes.filter(Boolean).map((note) =>
                late ? (
                  <State tone="bad" key={String(note)}>
                    {note}
                  </State>
                ) : (
                  <span key={String(note)} className="small muted">
                    {note}
                  </span>
                ),
              )}
            </dd>
          </div>
        ))}
      </dl>
      {(view.detail.tokens > 0 || view.detail.audio_seconds > 0) && (
        <p className="small muted">
          {fill(t.planAiDetail, {
            tokens: count(view.detail.tokens),
            minutes: count(Math.ceil(view.detail.audio_seconds / 60)),
          })}
        </p>
      )}
    </section>
  );
}

/** Seats and plan together, with what they come to while they are being chosen. */
function Choose({ view, change, leave }: { view: BillingView } & Actions) {
  const t = useText();
  const day = useDay();
  const { active, busy, run, post } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const current = chosen(view);
  // An agreed plan that is over cannot be bought again here.
  const offers = view.plans.filter(
    ({ offered, id }) => offered || (id === current?.id && !view.subscription?.byHand),
  );
  const [plan, setPlan] = useState((offers.find(({ id }) => id === current?.id) ?? offers[0])?.id);
  const [seats, setSeats] = useState(
    String(view.subscription?.seats ?? Math.max(view.seatsUsed, view.seatLimit ?? 1)),
  );
  const [preview, setPreview] = useState<ChangePreview>();
  const offer = offers.find(({ id }) => id === plan);
  const number = Number(seats);
  const most = Math.min(100, view.caps?.seats ?? 100);
  const valid = Number.isInteger(number) && number >= view.seatsUsed && number <= most;
  const running = live(view);
  const same = running && plan === current?.id && number === view.subscription?.seats;
  const every = (one: Offer) => (one.every === 'year' ? t.planPerYear : t.planPerMonth);

  if (byHand(view)) return null;
  if (!offers.length || view.payments === 'off') return <TrialSeats view={view} change={change} />;
  if (running && view.subscription?.cancelAt) return null;
  return (
    <section className="panel stack split-frame">
      <PanelHead icon="dials" title={running ? t.planChange : t.planChoose} />
      <form
        className="split"
        onSubmit={(event) => {
          event.preventDefault();
          if (!running) return void leave({ action: 'checkout', plan, seats: number });
          void run(async () =>
            setPreview(await post('/api/billing', { action: 'preview', plan, seats: number })),
          );
        }}
      >
        <div className="stack">
          <fieldset className="choices offers">
            <legend>{t.plan}</legend>
            {offers.map((one) => (
              <label className="choice" key={one.id}>
                <input
                  type="radio"
                  name="plan"
                  value={one.id}
                  checked={plan === one.id}
                  onChange={() => {
                    setPlan(one.id);
                    setPreview(undefined);
                  }}
                />
                <span>
                  <span className="pair-line">
                    <strong>
                      <bdi>{one.name}</bdi>
                    </strong>{' '}
                    <strong>{fill(every(one), { price: money(one.seat_minor, one.currency) })}</strong>
                  </span>{' '}
                  <span className="hint">
                    {[
                      one.messages
                        ? fill(t.planHasMessages, { count: count(one.messages) })
                        : t.planAnyMessages,
                      one.ai_calls === null ? t.planAnyAi : fill(t.planHasAi, { count: count(one.ai_calls) }),
                      one.channels
                        ? fill(t.planHasChannels, { count: count(one.channels) })
                        : t.planAnyChannels,
                    ].join(' · ')}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="fields">
            <label>
              {t.planSeats}
              <input
                type="number"
                name="seats"
                inputMode="numeric"
                min={view.seatsUsed}
                max={most}
                step={1}
                required
                value={seats}
                onChange={(event) => {
                  setSeats(event.target.value);
                  setPreview(undefined);
                }}
              />
            </label>
          </div>
        </div>
        <div className="stack tight bill">
          <p aria-live="polite">
            {offer && valid && (
              <m.strong
                key={`${offer.id} ${number}`}
                className="plan-sum"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
              >
                {fill(offer.every === 'year' ? t.planSumYear : t.planSumMonth, {
                  amount: money(offer.seat_minor * number, offer.currency),
                })}
              </m.strong>
            )}
          </p>
          {!running && (
            <p className="small muted">{view.trial?.status === 'active' ? t.planPayTrial : t.planPayNow}</p>
          )}
          {!preview && (
            <button className="primary" disabled={busy || !valid || same}>
              {running ? t.planSeeCost : t.planPay}
            </button>
          )}
          {preview && (
            <m.div
              className="stack tight"
              role="status"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22 }}
            >
              <p>
                <strong>
                  {preview.due > 0
                    ? fill(t.planDueNow, { amount: money(preview.due, preview.currency) })
                    : t.planNothingNow}
                </strong>
              </p>
              <p className="small">
                {[
                  preview.credit > 0 &&
                    fill(t.planCredit, { amount: money(preview.credit, preview.currency) }),
                  preview.renewsAt
                    ? fill(t.planThen, {
                        amount: money(preview.renewal, preview.currency),
                        date: day(preview.renewsAt),
                      })
                    : fill(preview.every === 'year' ? t.planThenYearly : t.planThenMonthly, {
                        amount: money(preview.renewal, preview.currency),
                      }),
                ]
                  .filter(Boolean)
                  .join(' ')}
              </p>
              <div className="row">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void change({
                      action: 'change',
                      plan,
                      seats: number,
                      at: preview.at,
                      due: preview.due,
                    }).then(() => setPreview(undefined))
                  }
                >
                  {preview.due > 0
                    ? fill(t.planPayAmount, { amount: money(preview.due, preview.currency) })
                    : t.planConfirm}
                </button>
                <button type="button" className="quiet" disabled={busy} onClick={() => setPreview(undefined)}>
                  {t.cancel}
                </button>
              </div>
            </m.div>
          )}
        </div>
      </form>
      {!running && view.trial && <TrialSeats view={view} change={change} />}
    </section>
  );
}

/** Seats while nobody pays for them. */
function TrialSeats({ view, change }: { view: BillingView; change: Actions['change'] }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const { trial, seatsUsed } = view;
  if (live(view) || view.standing === 'restricted' || view.caps?.seats != null) return null;
  // Where no plan is on offer nobody needs one, and a trial would only take seats away.
  if (!trial && !view.plans.some(({ offered }) => offered)) return null;
  return (
    <form
      className="trial-seats"
      key={trial?.seatLimit ?? 'none'}
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await change({
            action: trial ? 'seat-limit' : 'start',
            seatLimit: Number(fields.get('seatLimit')),
          });
        })
      }
    >
      <div className="fields">
        <label>
          {t.planTrialSeats}
          <input
            name="seatLimit"
            type="number"
            inputMode="numeric"
            min={seatsUsed}
            max={100}
            step={1}
            required
            defaultValue={trial?.seatLimit ?? Math.max(3, seatsUsed)}
          />
        </label>
        <div>
          {trial ? (
            <Save className="quiet">{t.planSaveSeats}</Save>
          ) : (
            <button className="quiet" disabled={busy}>
              {t.planStartTrial}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

function Extra({ view, change }: { view: BillingView; change: Actions['change'] }) {
  const t = useText();
  const price = useUnitPrice();
  const { locale } = usePreferences();
  const { active, submit } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const plan = chosen(view);
  const { subscription } = view;
  const offered = Object.entries(plan?.extras ?? {}) as [Measure, string][];
  const [on, setOn] = useState<Measure[]>(subscription?.extras ?? []);
  if (!live(view) || !plan || !offered.length) return null;
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency: plan.currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  const guess = (measure: Measure, unit: string) => {
    const { forecast, allowance } = view.use.find((one) => one.measure === measure)!;
    if (forecast === null) return t.planGuessLater;
    const beyond = Math.max(0, forecast - (allowance ?? forecast));
    return beyond
      ? fill(t.planGuess, { count: count(beyond), cost: money(Math.round(beyond * +unit), plan.currency) })
      : t.planGuessNone;
  };
  return (
    <section className="panel stack">
      <div className="stack tight">
        <PanelHead icon="plus" title={t.planExtra} />
        <p className="muted">{t.planExtraHelp}</p>
      </div>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const cap = Math.round(Number(fields.get('cap')) * 10 ** digits);
            await change({ action: 'extras', measures: on, cap: on.length ? cap : null });
          })
        }
      >
        <fieldset className="stack">
          <legend className="sr-only">{t.planExtra}</legend>
          {offered.map(([measure, unit]) => (
            <label className="is-switch ends-switch" key={measure}>
              <input
                type="checkbox"
                checked={on.includes(measure)}
                onChange={(event) =>
                  setOn(event.target.checked ? [...on, measure] : on.filter((one) => one !== measure))
                }
              />
              <span>
                {t[extraNames[measure]]}
                <span className="hint">{fill(t[each[measure]], { price: price(unit, plan.currency) })}</span>
                <span className="hint">{guess(measure, unit)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {on.length > 0 && (
          <div className="fields">
            <label>
              {fill(t.planCap, {
                currency:
                  new Intl.DisplayNames(locale, { type: 'currency' }).of(plan.currency) ?? plan.currency,
              })}
              <input
                name="cap"
                type="number"
                inputMode="decimal"
                min={1}
                max={100_000}
                step={1 / 10 ** digits}
                required
                defaultValue={subscription?.extraCap ? subscription.extraCap / 10 ** digits : ''}
              />
              <span className="hint">{t.planCapHelp}</span>
            </label>
          </div>
        )}
        <div>
          <Save className="quiet">{t.planSaveExtra}</Save>
        </div>
      </form>
    </section>
  );
}

/** Every period that was agreed with the service, and how each was paid. */
function Terms({ view: { terms } }: { view: BillingView }) {
  const t = useText();
  const { active } = useWorkspace();
  if (!terms.length) return null;
  return (
    <section className="panel stack">
      <PanelHead icon="history" title={t.handHistory} />
      <ul className="lines">
        {terms.map((term) => (
          <li className="line" key={term.id}>
            <TermLine term={term} zone={active.time_zone} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const states: Record<string, keyof typeof en> = {
  paid: 'invoicePaid',
  open: 'invoiceOpen',
  void: 'invoiceVoid',
  uncollectible: 'invoiceOpen',
};

function Invoices({ view: { invoices }, leave }: { view: BillingView; leave: Actions['leave'] }) {
  const t = useText();
  const day = useDay();
  const { active, busy } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  if (!invoices.length) return null;
  return (
    <section className="panel stack">
      <PanelHead icon="note" title={t.invoices} />
      <ul className="lines">
        {invoices.map((invoice) => {
          const name = invoice.number ?? day(invoice.created_at);
          return (
            <li className="line line-wraps" key={invoice.id}>
              <span className="stack tight">
                <strong>{money(invoice.total, invoice.currency)}</strong>
                <span className="small muted">
                  {t[states[invoice.status] ?? 'invoiceOpen']}
                  {invoice.refunded > 0 &&
                    ` · ${fill(t.invoiceRefunded, { amount: money(invoice.refunded, invoice.currency) })}`}
                  {' · '}
                  <bdi>{day(invoice.created_at)}</bdi>
                  {invoice.number && (
                    <>
                      {' · '}
                      <bdi>{invoice.number}</bdi>
                    </>
                  )}
                </span>
              </span>
              <button
                className="quiet"
                disabled={busy}
                aria-label={`${t.invoiceOpenPage}: ${name}`}
                onClick={() => void leave({ action: 'invoice', id: invoice.id })}
              >
                <Icon name="open" size={20} />
                {t.invoiceOpenPage}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Leaving({ view, change }: { view: BillingView; change: Actions['change'] }) {
  const t = useText();
  const day = useDay();
  const { ask, busy } = useWorkspace();
  const { subscription } = view;
  if (!live(view) || subscription?.cancelAt) return null;
  const date = subscription?.periodEnd ? day(subscription.periodEnd) : '';
  return (
    <section className="panel stack">
      <PanelHead icon="close" title={t.planStop} />
      <p className="muted">{fill(t.planStopHelp, { date })}</p>
      <div>
        <button
          className="danger"
          disabled={busy}
          onClick={() =>
            void ask({
              title: t.planStopAsk,
              detail: fill(t.planStopHelp, { date }),
              confirm: t.planStop,
            }).then((agreed) => {
              if (agreed) void change({ action: 'cancel' });
            })
          }
        >
          {t.planStop}
        </button>
      </div>
    </section>
  );
}

/** Tells owners on Today when the plan needs them, and says nothing when it does not. */
export function PlanPrompt() {
  const t = useText();
  const day = useDay();
  const { plan } = useWorkspace().snapshot;
  if (!plan) return null;
  const date = plan.until ? day(plan.until) : '';
  const [title, detail] =
    plan.standing === 'ending'
      ? [fill(t.planEndsOn, { date }), t.handEndingHelp]
      : plan.standing === 'grace'
        ? plan.byHand
          ? [t.handLate, fill(t.handLateHelp, { date })]
          : [t.planLate, fill(t.planLateHelp, { date })]
        : plan.standing === 'trial'
          ? [fill(t.planTrialUntil, { date }), t.planTrialHelp]
          : plan.byHand
            ? [t.handEndedTitle, t.handEndedHelp]
            : [t.planEndedTitle, t.planEndedHelp];
  return (
    <Prompt href="/settings/plan" icon="card" title={title}>
      <span>{detail}</span>
    </Prompt>
  );
}
