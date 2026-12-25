'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PlansView } from '../../src/platform/plans';
import type { en } from '../language';
import { AgreeForm, HandAccount, HandPlans } from './by-hand';
import { ConsoleFrame } from './operator';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useSession } from './session';
import { ThreadLoader } from './thread-line';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
type Act = (action: object) => Promise<boolean>;
const standings: Record<string, keyof typeof en> = {
  trial: 'opsTrials',
  active: 'opsPaying',
  grace: 'opsLate',
  restricted: 'opsEnded',
  open: 'opsEnded',
};

export function OperatorPlans() {
  const t = useText();
  const { notify, run, post } = useSession();
  const [seen, setSeen] = useState<PlansView>();
  const [failed, setFailed] = useState<'operatorDenied' | 'opsLoadError'>();
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/operator/plans', { cache: 'no-store' });
      if (!response.ok) return setFailed(response.status === 404 ? 'operatorDenied' : 'opsLoadError');
      setSeen(await response.json());
      setFailed(undefined);
    } catch {
      setFailed('opsLoadError');
    }
  }, []);
  useEffect(() => void load(), [load]);
  const act: Act = (action) =>
    run(async () => {
      await post('/api/operator/plans', action);
      notify('saved');
      await load();
    });

  return (
    <ConsoleFrame title={t.opsPlans} back>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t[failed]}</p>
          {failed === 'opsLoadError' && (
            <button className="quiet" onClick={() => void load()}>
              {t.retry}
            </button>
          )}
        </div>
      )}
      {!seen && !failed && <ThreadLoader label={t.loading} />}
      {seen && failed !== 'operatorDenied' && (
        <>
          <p className="muted">{t.opsPlansHelp}</p>
          {seen.payments !== 'live' && (
            <p className="notice warning">{seen.payments === 'off' ? t.opsPaymentsOff : t.opsPaymentsTest}</p>
          )}
          <Totals totals={seen.totals} />
          <Money view={seen} />
          <Offers view={seen} act={act} />
          <HandPlans plans={seen.plans.filter(isHand)} act={act} />
          <Accounts view={seen} act={act} />
          <Delivered view={seen} />
          <Costs view={seen} act={act} />
          <Income view={seen} />
        </>
      )}
    </ConsoleFrame>
  );
}

function Totals({ totals }: { totals: PlansView['totals'] }) {
  const t = useText();
  const { count } = useFormats(zone);
  const figures: [string, number][] = [
    [t.opsPaying, totals.paying],
    [t.opsTrials, totals.trials],
    [t.opsLate, totals.late],
    [t.opsEnded, totals.ended],
    [t.opsCancelled, totals.cancelled],
  ];
  return (
    <dl className="figures">
      {figures.map(([label, value]) => (
        <div key={label}>
          <dt className="small muted">{label}</dt>
          <dd className="figure">{count(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Money({ view: { money: rows } }: { view: PlansView }) {
  const t = useText();
  const { money } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.opsMoney}</h2>
      {!rows.length ? (
        <p className="muted">{t.opsNoMoney}</p>
      ) : (
        <>
          <div className="scroll-x" role="region" aria-label={t.opsMoney} tabIndex={0}>
            <table className="numbers">
              <thead>
                <tr>
                  {[t.repCurrency, t.opsRecurring, t.opsPaid, t.opsRefunds, t.opsCosts, t.opsMargin].map(
                    (heading) => (
                      <th scope="col" key={heading}>
                        {heading}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ currency, monthly, income, refunds, costs }) => (
                  <tr key={currency}>
                    <th scope="row">{currency}</th>
                    {[monthly, income, refunds, costs, income - refunds - costs].map((amount, index) => (
                      <td key={index}>{money(amount, currency)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">{t.opsMarginHelp}</p>
        </>
      )}
    </section>
  );
}

const isHand = ({ price_id }: PlansView['plans'][number]) => price_id.startsWith('manual:');

function Offers({ view: { plans: all, payments }, act }: { view: PlansView; act: Act }) {
  const t = useText();
  const { count, money } = useFormats(zone);
  const plans = all.filter((plan) => !isHand(plan));
  return (
    <section className="section">
      <h2>{t.opsOffers}</h2>
      {!plans.length && <p>{t.opsNoOffers}</p>}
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
                {' · '}
                {plan.offered ? t.opsOffered : t.opsWithdrawn}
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
            <details className="plan-edit">
              <summary aria-label={`${t.opsEdit}: ${plan.name}`}>{t.opsEdit}</summary>
              <PlanForm plan={plan} act={act} />
            </details>
          </li>
        ))}
      </ul>
      {payments !== 'off' && (
        <details open={!plans.length}>
          <summary>{t.opsAdd}</summary>
          <p className="muted">{t.opsAddHelp}</p>
          {!plans.length && <p>{t.opsFirstPlan}</p>}
          <PlanForm key={plans.length} act={act} />
        </details>
      )}
    </section>
  );
}

function PlanForm({ plan, act }: { plan?: PlansView['plans'][number]; act: Act }) {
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
        const text = (name: string) => String(fields.get(name) ?? '').trim() || null;
        const limit = (name: string) => (text(name) === null ? null : Number(text(name)));
        void act({
          action: 'save-plan',
          price: plan?.price_id ?? text('price'),
          messages: limit('messages'),
          aiCalls: limit('aiCalls'),
          channels: limit('channels'),
          storageMb: limit('storageMb'),
          extraMessages: text('extraMessages'),
          extraAi: text('extraAi'),
          offered: fields.has('offered'),
        });
      }}
    >
      {!plan && (
        <label>
          {t.opsPrice}
          <input
            name="price"
            required
            dir="ltr"
            pattern="\s*price_\w+\s*"
            placeholder="price_"
            autoComplete="off"
          />
        </label>
      )}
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
      <p className="small muted">{t.opsExtraHelp}</p>
      <div className="fields">
        {(
          [
            ['extraMessages', t.opsExtraMessages, plan?.extras.messages?.price],
            ['extraAi', t.opsExtraAi, plan?.extras.ai?.price],
          ] as const
        ).map(([name, label, value]) => (
          <label key={name}>
            {label}
            <input
              name={name}
              dir="ltr"
              pattern="\s*price_\w+\s*"
              placeholder="price_"
              autoComplete="off"
              defaultValue={value ?? ''}
            />
          </label>
        ))}
      </div>
      <label className="toggle">
        <input type="checkbox" name="offered" defaultChecked={plan?.offered ?? true} />
        {t.opsOfferIt}
      </label>
      <div>
        <button className="primary" disabled={busy}>
          {t.opsSavePlan}
        </button>
      </div>
    </form>
  );
}

function Accounts({ view, act }: { view: PlansView; act: Act }) {
  const { clients, plans } = view;
  const t = useText();
  const { busy, run, post } = useSession();
  const { locale } = usePreferences();
  const { count } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.opsAccounts}</h2>
      {!clients.length && <p className="muted">{t.opsNoAccounts}</p>}
      <AgreeForm view={view} act={act} />
      <ul className="lines">
        {clients.map((client) => {
          const plan = plans.find(({ price_id }) => price_id === client.price_id);
          // Agreed periods are days of the business, so they read the same here as on its own page.
          const timeZone =
            view.terms.find(({ workspace_id }) => workspace_id === client.workspace_id)?.time_zone ?? zone;
          const day = (at: string) =>
            new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone }).format(new Date(at));
          const pays = client.standing === 'active' || client.standing === 'grace';
          return (
            <li className="line line-wraps" key={client.workspace_id}>
              <div className="stack tight">
                <strong>
                  <bdi>{client.name}</bdi>
                </strong>
                <span className="small">
                  <span className={client.late_since ? 'is-late' : undefined}>
                    {
                      t[
                        pays && client.source === 'manual' && !client.late_since
                          ? 'handAccount'
                          : standings[client.standing]
                      ]
                    }
                  </span>
                  {pays && plan && (
                    <>
                      {' · '}
                      <bdi>{plan.name}</bdi>
                    </>
                  )}
                  {pays && client.seats && ` · ${fill(t.opsSeats, { count: count(client.seats) })}`}
                </span>
                <span className="small muted">
                  {client.standing === 'trial' && client.trial_ends_at
                    ? fill(t.opsUntil, { date: day(client.trial_ends_at) })
                    : client.late_since
                      ? fill(client.source === 'manual' ? t.handEndedOn : t.opsLateSince, {
                          date: day(client.late_since),
                        })
                      : client.cancel_at
                        ? fill(t.opsEnds, { date: day(client.cancel_at) })
                        : pays &&
                          client.period_end &&
                          fill(client.source === 'manual' ? t.handUntil : t.opsRenews, {
                            date: day(client.period_end),
                          })}
                </span>
              </div>
              <HandAccount key={client.period_end} view={view} client={client} act={act} />
              {client.status && client.source === 'stripe' && (
                <button
                  className="quiet"
                  disabled={busy}
                  aria-label={`${t.opsOpenStripe}: ${client.name}`}
                  onClick={() =>
                    void run(async () => {
                      const { url } = await post('/api/operator/plans', {
                        action: 'open-billing',
                        workspace: client.workspace_id,
                      });
                      location.assign(url);
                    })
                  }
                >
                  {t.opsOpenStripe}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Costs({ view: { costs, month }, act }: { view: PlansView; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const { money } = useFormats(zone);
  const monthName = useMonth();
  return (
    <section className="section">
      <h2>{t.opsCostTitle}</h2>
      <p className="muted">{t.opsCostHelp}</p>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          const currency = String(fields.get('currency'));
          const { maximumFractionDigits: digits = 2 } = new Intl.NumberFormat('en', {
            style: 'currency',
            currency,
          }).resolvedOptions();
          void act({
            action: 'save-cost',
            month: fields.get('month'),
            supplier: fields.get('supplier'),
            amount: Math.round(Number(fields.get('amount')) * 10 ** digits),
            currency,
          }).then((saved) => {
            if (saved) form.reset();
          });
        }}
      >
        <div className="fields">
          <label>
            {t.opsMonth}
            <input name="month" type="month" required defaultValue={month} />
          </label>
          <label>
            {t.opsSupplier}
            <input name="supplier" required maxLength={120} dir="auto" autoComplete="off" />
          </label>
          <label>
            {t.opsAmount}
            <input
              name="amount"
              type="number"
              inputMode="decimal"
              min={0}
              max={20_000_000}
              step="any"
              required
            />
          </label>
          <label>
            {t.repCurrency}
            <select name="currency" defaultValue="USD">
              {Intl.supportedValuesOf('currency').map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <button className="quiet" disabled={busy}>
            {t.opsSaveCost}
          </button>
        </div>
      </form>
      <ul className="lines">
        {costs.map((cost) => (
          <li className="line" key={`${cost.month} ${cost.supplier} ${cost.currency}`}>
            <span>
              <strong>
                <bdi>{cost.supplier}</bdi>
              </strong>
              <br />
              <span className="small muted">{monthName(cost.month)}</span>
            </span>
            <span>{money(cost.amount, cost.currency)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function useMonth() {
  const { locale } = usePreferences();
  return (month: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${month}-01T00:00:00Z`),
    );
}

/** Counts only. What each message cost is between a business and its own provider. */
function Delivered({ view: { messages } }: { view: PlansView }) {
  const t = useText();
  const { count } = useFormats(zone);
  const monthName = useMonth();
  return (
    <section className="section">
      <h2>{t.opsMessages}</h2>
      <p className="muted">{t.opsMessagesHelp}</p>
      {!messages.length ? (
        <p className="muted">{t.opsMessagesNone}</p>
      ) : (
        <div className="scroll-x" role="region" aria-label={t.opsMessages} tabIndex={0}>
          <table className="numbers">
            <thead>
              <tr>
                {[t.opsBusiness, t.costsDelivered, t.costsFollowups, t.opsExempt].map((heading) => (
                  <th scope="col" key={heading}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {messages.map((row) => (
                <tr key={`${row.workspace_id} ${row.month}`}>
                  <th scope="row">
                    <bdi>{row.name}</bdi>
                    <span className="hint">{monthName(row.month)}</span>
                  </th>
                  <td>{count(row.messages)}</td>
                  <td>{count(row.followups)}</td>
                  <td>{count(row.exempt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Income({ view: { income, clients } }: { view: PlansView }) {
  const t = useText();
  const { money } = useFormats(zone);
  const monthName = useMonth();
  return (
    <section className="section">
      <h2>{t.opsHistory}</h2>
      {!income.length ? (
        <p className="muted">{t.opsHistoryNone}</p>
      ) : (
        <div className="scroll-x" role="region" aria-label={t.opsHistory} tabIndex={0}>
          <table className="numbers">
            <thead>
              <tr>
                {[t.opsClient, t.opsMonth, t.invoicePaid, t.opsRefunds].map((heading) => (
                  <th scope="col" key={heading}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {income.map((row) => (
                <tr key={`${row.month} ${row.workspace_id} ${row.currency} ${row.manual}`}>
                  <th scope="row">
                    <bdi>{clients.find(({ workspace_id }) => workspace_id === row.workspace_id)?.name}</bdi>
                    {row.manual && <span className="hint">{t.handAccount}</span>}
                  </th>
                  <td>{monthName(row.month)}</td>
                  <td>{money(row.paid, row.currency)}</td>
                  <td>{money(row.refunded, row.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
