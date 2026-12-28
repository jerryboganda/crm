'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { Snapshot } from '../../src/workspace';
import { Dialog } from './dialog';
import { useText } from './preferences';
import { useCountUp } from './rolling';
import { useFormats, useWorkspace } from './session';
import { ThreadLine } from './thread-line';
import { Tick } from './toolbar';

type Order = NonNullable<Snapshot['orders']>[number];

export function useCheckout() {
  const params = useSearchParams();
  const path = usePathname();
  const go = (ref?: string) => {
    const next = new URLSearchParams(params);
    if (ref) next.set('checkout', ref);
    else next.delete('checkout');
    const query = next.toString();
    window.history.replaceState(null, '', query ? `${path}?${query}` : path);
  };
  return { ref: params.get('checkout'), open: go, close: () => go() };
}

export function Checkout() {
  const { snapshot, refresh, notify } = useWorkspace();
  const { ref, close } = useCheckout();
  const order = snapshot.orders.find((row) => row.ref === ref);
  const missing = !!ref && !order;
  // The summary holds recent orders. An older one arrives once the address names it.
  useEffect(() => {
    if (!missing) return;
    void refresh()
      .then((state) => {
        if (!state?.orders?.some((row) => row.ref === ref)) notify(state ? 'recordMissing' : 'recordError');
      })
      .catch(() => notify('recordError'));
  }, [missing, ref, refresh, notify]);
  return order ? <CheckoutDialog key={order.ref} order={order} onClose={close} /> : null;
}

function CheckoutDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const t = useText();
  const { active, flags, busy, run, post, refresh, notify } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const [confirmed, setConfirmed] = useState(false);
  const amount = useCountUp(order.amount, confirmed);
  const paid = !!order.settled_at;
  return (
    <Dialog
      title={paid ? t.positive : t.checkPayment}
      onClose={onClose}
      className={`checkout ${confirmed ? 'is-confirmed' : ''}`}
    >
      <p className="checkout-item">
        {paid && <Tick size={24} />}
        <span dir="auto">{order.name}</span>
      </p>
      <p className="sum">
        <span className="sr-only">{money(order.amount, order.currency)}</span>
        <bdi aria-hidden="true">{money(amount, order.currency)}</bdi>
      </p>
      <ThreadLine stage={paid ? 'Paid' : 'Awaiting payment'} completion={active.completion_stage} />
      {flags.demo && <p className="muted small">{t.sandbox}</p>}
      <div className="row row-end">
        {/* Once it is paid, closing is all that is left to do here. */}
        <button className={paid ? 'primary' : 'quiet'} onClick={onClose}>
          {t.close}
        </button>
        {flags.demo && !paid && ['owner', 'manager'].includes(active.role) && (
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await post('/api/workspace', { action: 'sandbox-payment', ref: order.ref });
                const state = await refresh();
                const settled =
                  result.status === 'applied' ||
                  !!state?.orders?.some((row) => row.ref === order.ref && row.settled_at);
                setConfirmed(settled);
                notify(settled ? 'positive' : 'paymentPending');
              })
            }
          >
            {t.testPayment}
          </button>
        )}
      </div>
    </Dialog>
  );
}
