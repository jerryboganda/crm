import type Stripe from 'stripe';
import { scoped } from '../../db.ts';
import { asking, stripeClient } from '../stripe.ts';
import { asNobody } from './common.ts';
import { settleLater } from './ledger.ts';

/** What happened to one event: applied, left alone, or set aside for a person to look at. */
type Outcome = {
  result: 'applied' | 'ignored' | 'quarantined';
  why?: string;
  order?: string;
  business?: string;
  amount?: number;
  currency?: string;
};

export const noteEvent = async (event: Stripe.Event) =>
  (
    await asNobody((tx) =>
      tx.query<{ fresh: boolean }>('select note_billing_event($1,$2,to_timestamp($3)) fresh', [
        event.id,
        event.type,
        event.created,
      ]),
    )
  ).rows[0].fresh;

export const settleEvent = (id: string, outcome: Outcome) =>
  asNobody((tx) =>
    tx.query('select settle_billing_event($1,$2,$3,$4,$5,$6,$7)', [
      id,
      outcome.result,
      outcome.why ?? null,
      outcome.order ?? null,
      outcome.business ?? null,
      outcome.amount ?? null,
      outcome.currency ?? null,
    ]),
  );

type Named = {
  business: string;
  currency: string;
  due: number;
  cancelled: boolean;
  expires_at: Date;
  fulfilled: boolean;
  settled: number;
};
const orderCalled = async (ref: string) =>
  (await asNobody((tx) => tx.query<Named>('select * from platform_order_named($1)', [ref]))).rows[0];

/** Told that a payment page was finished. The page is read again, so an old or forged event adds nothing. */
async function checkout(event: Stripe.Event, ref: string, id: string): Promise<Outcome> {
  const order = await orderCalled(ref);
  if (!order) return { result: 'quarantined', why: 'unknownOrder', order: ref };
  // The order is paid to the service's own account. A connected account is somebody else's money.
  if (event.account) return { result: 'quarantined', why: 'mismatch', order: ref };
  const session = await asking(() => stripeClient().checkout.sessions.retrieve(id));
  const currency = session.currency?.toUpperCase() ?? '';
  const amount = session.amount_total ?? 0;
  const about = { order: ref, business: order.business, amount, currency: currency || undefined };
  if (session.metadata?.crm_order !== ref || session.mode !== 'payment')
    return { ...about, result: 'quarantined', why: 'mismatch' };
  if (session.payment_status !== 'paid') return { ...about, result: 'ignored', why: 'notPaidYet' };
  if (currency !== order.currency || amount !== order.due)
    return { ...about, result: 'quarantined', why: 'mismatch' };
  const intent =
    typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  const invoice = typeof session.invoice === 'string' ? session.invoice : (session.invoice?.id ?? null);
  const { rows } = await asNobody((tx) =>
    tx.query<{ added: boolean }>(
      'select record_card_payment($1,$2,$3,$4,$5,$6,(to_timestamp($7))::date) added',
      [ref, intent ?? session.id, invoice, null, amount, currency, event.created],
    ),
  );
  // A refund or dispute may have been reported before the payment itself, so the charge is read as it stands now.
  if (intent) {
    const { latest_charge: charge } = await asking(() =>
      stripeClient().paymentIntents.retrieve(intent, { expand: ['latest_charge'] }),
    );
    if (charge && typeof charge !== 'string' && (charge.amount_refunded || charge.disputed))
      await asNobody((tx) =>
        tx.query('select note_card_reversal($1,$2,$3,$4)', [
          intent,
          charge.amount_refunded,
          charge.disputed,
          false,
        ]),
      );
  }
  // Money for an order that was called off or ran out is kept on record and looked at by a person.
  const stale = order.cancelled || (!order.fulfilled && order.expires_at.getTime() <= Date.now());
  const twice = rows[0].added && order.settled > 0;
  await asNobody((tx) => tx.query('select wake_platform_operations($1)', [order.business]));
  if (rows[0].added) await settleFor(ref);
  return stale
    ? { ...about, result: 'quarantined', why: 'orderClosed' }
    : twice
      ? { ...about, result: 'quarantined', why: 'overpaid' }
      : { ...about, result: 'applied', why: rows[0].added ? undefined : 'alreadyRecorded' };
}

/**
 * Only an order that was carried out has an agreed period to bring up to date. Before that the business may not exist,
 * and the operation that waits for the money reads it itself.
 */
async function settleFor(ref: string) {
  const order = await orderCalled(ref);
  if (order?.fulfilled) await scoped('', order.business, (tx) => settleLater(tx, order.business, ref));
}

async function reversal(intent: string, givenBack: number | null, disputed: boolean, closed: boolean) {
  const { rows } = await asNobody((tx) =>
    tx.query<{ business: string | null; ref: string | null }>(
      'select note_card_reversal($1,$2,$3,$4) business,platform_order_paid($1) ref',
      [intent, givenBack, disputed, closed],
    ),
  );
  const { business, ref } = rows[0];
  if (!business || !ref) return { result: 'ignored', why: 'notAnOrder' } satisfies Outcome;
  await settleFor(ref);
  return { result: 'applied', business, order: ref } satisfies Outcome;
}

/** The events that concern an approved order. Nothing else about subscriptions is decided here. */
export async function orderEvent(event: Stripe.Event): Promise<Outcome | null> {
  const object = event.data.object as unknown as Record<string, unknown>;
  const intent = typeof object.payment_intent === 'string' ? object.payment_intent : null;
  const ref = (object.metadata as { crm_order?: string } | null)?.crm_order;
  if (
    event.type === 'checkout.session.completed' ||
    event.type === 'checkout.session.async_payment_succeeded'
  )
    return ref ? checkout(event, ref, String(object.id)) : null;
  if (event.type === 'charge.refunded' && intent)
    return reversal(intent, Number(object.amount_refunded), false, false);
  if (event.type === 'charge.dispute.created' && intent) return reversal(intent, null, true, false);
  if (event.type === 'charge.dispute.closed' && intent)
    // A dispute the bank decided for the payer takes the money back; one that was won leaves it.
    return reversal(intent, object.status === 'lost' ? Number(object.amount) : null, true, true);
  return null;
}
