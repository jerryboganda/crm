'use client';

import Link from 'next/link';
import type { SalesOverview } from '../../src/sales';
import { OrderName } from './claims';
import { useRecord } from './data';
import { MoneyThread } from './money-thread';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const shown = 5;

/** The money this person may see, from the same figures as the sales page, with the newest paid orders. */
export function Sales() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const { value, error, retry } = useRecord<SalesOverview>('/api/sales?view=list');
  const settled = snapshot.orders.filter((order) => order.settled_at).slice(0, shown);
  return (
    <section className="section" aria-label={t.sales}>
      <h2>{t.sales}</h2>
      {error && (
        <div role="alert" className="row">
          <p>{t.loadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && <MoneyThread overview={value} />}
      {settled.length > 0 && (
        <ul className="lines">
          {settled.map((order) => (
            <li key={order.ref} className="line">
              <span>
                {order.name}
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
      <div>
        <Link className="line-link" href="/sales">
          {t.openSales}
        </Link>
      </div>
    </section>
  );
}
