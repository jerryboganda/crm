'use client';

import type { Money, SalesOverview } from '../../src/sales';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadStroke } from './thread-line';

/** Money on its way in, one line per currency, drawn as far as the money has come. */
export function MoneyThread({ overview }: { overview: SalesOverview }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const access = active.completion_stage === 'Active';
  const { money, confirmed, waiting } = overview;
  if (!money.length) return <p className="muted">{t.noMoney}</p>;
  return (
    <section className="money" aria-label={t.received}>
      {money.map((row) => (
        <Currency key={row.currency} row={row} />
      ))}
      {confirmed + waiting > 0 && (
        <dl className="money-counts">
          <div>
            <dt>{access ? t.accessOn : t.goodsArrived}</dt>
            <dd>{count(confirmed)}</dd>
          </div>
          {waiting > 0 && (
            <div className="unowned">
              <dt>{access ? t.waitingAccess : t.waitingDelivery}</dt>
              <dd>{count(waiting)}</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}

function Currency({ row }: { row: Money }) {
  const t = useText();
  const { active } = useWorkspace();
  const { money, count } = useFormats(active.time_zone);
  const steps = [
    {
      label: t.openOffers,
      amount: row.pipeline,
      note: fill(t.opportunityCount, { count: count(row.pipelineDeals) }),
      on: row.pipelineDeals > 0,
    },
    {
      label: t.awaiting,
      amount: row.pending,
      note: fill(t.opportunityCount, { count: count(row.pendingDeals) }),
      on: row.pendingDeals > 0,
    },
    {
      label: t.received,
      amount: row.gross - row.refunds,
      note: [
        fill(t.orderCount, { count: count(row.orders) }),
        ...(row.refunds > 0 ? [fill(t.afterRefunds, { amount: money(row.refunds, row.currency) })] : []),
      ].join(' · '),
      on: row.orders > 0,
    },
  ];
  const reached = [0.03, 0.5, 1][steps.findLastIndex(({ on }) => on)] ?? 0;
  return (
    <div className="money-run">
      <div className="threadline">
        <ThreadStroke reached={reached} />
      </div>
      <dl className="money-steps">
        {steps.map(({ label, amount, note, on }) => (
          <div key={label} className={on ? undefined : 'muted'}>
            <dt>{label}</dt>
            <dd>
              <bdi className="money-sum">{money(amount, row.currency)}</bdi>
            </dd>
            <dd className="small muted">{note}</dd>
          </div>
        ))}
      </dl>
      {row.renewals + row.topUps > 0 && (
        <dl className="money-counts">
          {(
            [
              [t.firstOrders, row.initial],
              [t.renewals, row.renewals],
              [t.topUps, row.topUps],
            ] as const
          ).map(([label, total]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{count(total)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
