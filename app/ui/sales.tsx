'use client';

import { useText } from './preferences';
import { Rolling } from './rolling';
import { useFormats, useWorkspace } from './session';

export function Sales() {
  const t = useText();
  const { active, snapshot, busy, run } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const { summary, orders } = snapshot;
  const settled = orders.filter((order) => order.settled_at);
  return (
    <section className="section" aria-label={t.sales}>
      <h2>{t.sales}</h2>
      {settled.length === 0 ? (
        <p className="muted">{t.noSalesHelp}</p>
      ) : (
        <>
          <div className="figures">
            <div>
              <span className="muted small">{t.paid}</span>
              <span className="figure">
                <Rolling value={summary.sales} />
              </span>
            </div>
            {summary.net.map(({ currency, amount }) => (
              <div key={currency}>
                <span className="muted small">{t.net}</span>
                <bdi className="figure">{money(amount, currency)}</bdi>
              </div>
            ))}
          </div>
          <ul className="lines">
            {settled.map((order) => (
              <li key={order.ref} className="line">
                <span>
                  {order.name}
                  <br />
                  <span className="small muted">{date(String(order.settled_at))}</span>
                </span>
                <bdi>{money(order.amount - order.refunded, order.currency)}</bdi>
              </li>
            ))}
          </ul>
        </>
      )}
      {active.role === 'owner' && (
        <button
          className="quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const response = await fetch('/api/exports/sales', {
                method: 'POST',
                headers: { 'x-workspace': active.id },
              });
              if (!response.ok) throw new Error((await response.json()).error);
              const address = URL.createObjectURL(await response.blob());
              const link = document.createElement('a');
              link.href = address;
              link.download = 'settled-sales.csv';
              link.click();
              window.setTimeout(() => URL.revokeObjectURL(address), 1000);
            })
          }
        >
          {t.exportSales}
        </button>
      )}
    </section>
  );
}
