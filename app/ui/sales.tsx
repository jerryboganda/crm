'use client';

import Link from 'next/link';
import type { SalesOverview } from '../../src/sales';
import { OrderName } from './claims';
import { useRecord } from './data';
import { Skeleton } from './empty';
import { LoadFault } from './load-fault';
import { MoneyThread } from './money-thread';
import { PanelHead } from './panel-head';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';

const shown = 5;

/** The money this person may see, from the same figures as the sales page, with the newest paid orders. */
export function Sales() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const { value, error, retry } = useRecord<SalesOverview>('/api/sales?view=list');
  const settled = snapshot.orders.filter((order) => order.settled_at).slice(0, shown);
  return (
    <section className="panel today-sales" aria-label={t.sales}>
      <PanelHead icon="sales" title={t.sales}>
        <Link className="line-link" href="/sales">
          {t.openSales}
        </Link>
      </PanelHead>
      {error && <LoadFault label={t.loadError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={3} label={t.loading} />}
      {value && <MoneyThread overview={value} />}
      {settled.length > 0 && (
        <ul className="lines">
          {settled.map((order) => (
            <li key={order.ref} className="line">
              <span>
                <strong>
                  <bdi>{order.name}</bdi>
                </strong>
                <br />
                <span className="small muted">
                  {date(String(order.settled_at))} · <OrderName order={order} />
                </span>
              </span>
              <bdi>{money(order.amount - order.refunded, order.currency)}</bdi>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
