import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import Stripe from 'stripe';

export const fakeKeys = { key: 'sk_test_local_only', secret: 'whsec_local_only' };

const now = () => Math.floor(Date.now() / 1000);
/** Turns `items[0][price]=x` into nested values, which is how the library sends everything. */
function parse(raw: string) {
  const body: Record<string, any> = {};
  for (const [path, value] of new URLSearchParams(raw)) {
    const keys = path.replaceAll(']', '').split('[');
    let place = body;
    keys.forEach((key, index) => {
      if (index === keys.length - 1) place[key] = value;
      else place = place[key] ??= {};
    });
  }
  return body;
}
const values = (list?: Record<string, any>) => Object.values(list ?? {});

/** Stands in for the payment provider: hosted pages, renewals, failures, refunds and metered use. Nothing is charged. */
export async function fakeStripe(port = 0) {
  let count = 0;
  let last = 0;
  /** Two invoices in one second would have no order. */
  const stamp = () => (last = Math.max(last + 1, now()));
  const next = (kind: string) => `${kind}_${++count}${Math.random().toString(36).slice(2, 8)}`;
  const state = {
    prices: new Map<string, any>(),
    meters: new Map<string, any>(),
    customers: new Map<string, any>(),
    sessions: new Map<string, any>(),
    subscriptions: new Map<string, any>(),
    invoices: new Map<string, any>(),
    charges: new Map<string, any>(),
    events: [] as { identifier: string; event_name: string; value: number; timestamp: number }[],
    calls: [] as string[],
    /** The next payment is refused. */
    declines: false,
    down: false,
    /** Loses the answer after the work was done. */
    drops: '' as string,
  };
  const month = 30 * 86_400;
  const price = (
    id: string,
    minor: number,
    name = 'Core',
    every: 'month' | 'year' = 'month',
    extra: object = {},
  ) =>
    state.prices.set(id, {
      id,
      object: 'price',
      active: true,
      billing_scheme: 'per_unit',
      currency: 'gbp',
      livemode: false,
      unit_amount: minor,
      unit_amount_decimal: String(minor),
      transform_quantity: null,
      product: { id: 'prod_core', object: 'product', name },
      recurring: { interval: every, interval_count: 1, usage_type: 'licensed', meter: null },
      ...extra,
    });
  const metered = (id: string, event: string, unit: string, every: 'month' | 'year' = 'month') => {
    const meter = `mtr_${event}`;
    state.meters.set(meter, {
      id: meter,
      object: 'billing.meter',
      status: 'active',
      event_name: event,
      default_aggregation: { formula: 'sum' },
      customer_mapping: { type: 'by_id', event_payload_key: 'stripe_customer_id' },
      value_settings: { event_payload_key: 'value' },
    });
    price(id, 0, 'Extra', every, {
      unit_amount: null,
      unit_amount_decimal: unit,
      recurring: { interval: every, interval_count: 1, usage_type: 'metered', meter },
    });
  };
  const item = (priceId: string, quantity = 1, start = now()) => {
    const found = state.prices.get(priceId)!;
    const length = found.recurring.interval === 'year' ? 365 * 86_400 : month;
    return {
      id: next('si'),
      object: 'subscription_item',
      price: found,
      ...(found.recurring.usage_type === 'licensed' && { quantity }),
      current_period_start: start,
      current_period_end: start + length,
    };
  };
  const seat = (subscription: any) =>
    subscription.items.data.find((one: any) => one.price.recurring.usage_type === 'licensed');
  function bill(subscription: any, amount: number, declined = state.declines) {
    const id = next('in');
    const intent = next('pi');
    if (!declined && amount > 0)
      state.charges.set(next('ch'), {
        object: 'charge',
        customer: subscription.customer,
        payment_intent: intent,
        amount,
        amount_refunded: 0,
      });
    const invoice = {
      id,
      object: 'invoice',
      number: `TEST-${count}`,
      customer: subscription.customer,
      status: declined ? 'open' : 'paid',
      currency: 'gbp',
      total: amount,
      amount_due: amount,
      amount_paid: declined ? 0 : amount,
      created: stamp(),
      hosted_invoice_url: `https://invoice.example.test/${id}`,
      payments: { object: 'list', data: [{ payment: { type: 'payment_intent', payment_intent: intent } }] },
      parent: { type: 'subscription_details', subscription_details: { subscription: subscription.id } },
    };
    state.invoices.set(id, invoice);
    return invoice;
  }
  /** What a change of seats or plan costs for the rest of the period. */
  function cost(subscription: any, items: any[], at: number) {
    const old = seat(subscription);
    const wanted = items.find((one) => one.id === old.id && !one.deleted) ?? {};
    const to = state.prices.get(wanted.price ?? old.price.id)!;
    const quantity = Number(wanted.quantity ?? old.quantity);
    const left = (old.current_period_end - at) / (old.current_period_end - old.current_period_start);
    const back = -Math.round(old.price.unit_amount * old.quantity * left);
    const longer = to.recurring.interval !== old.price.recurring.interval;
    return { back, more: Math.round(to.unit_amount * quantity * (longer ? 1 : left)), to, quantity, longer };
  }

  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const body = parse(Buffer.concat(parts).toString());
    const url = new URL(request.url!, 'http://stripe.test');
    const [, , kind, id, verb] = url.pathname.split('/');
    const line = `${request.method} ${url.pathname}`;
    state.calls.push(line);
    const reply = (status: number, value: unknown) => {
      if (state.drops && line.includes(state.drops)) {
        state.drops = '';
        return request.socket.destroy();
      }
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(value));
    };
    const fail = (status: number, error: object) => reply(status, { error });
    const list = (all: Iterable<any>, fits: (one: any) => boolean = () => true) =>
      reply(200, {
        object: 'list',
        has_more: false,
        data: [...all]
          .filter((one) => one.customer === url.searchParams.get('customer') && fits(one))
          .reverse(),
      });
    if (state.down) return fail(500, { type: 'api_error', message: 'down' });
    if (request.headers.authorization !== `Bearer ${fakeKeys.key}`)
      return fail(401, { type: 'invalid_request_error', message: 'key' });
    const missing = () =>
      fail(404, { type: 'invalid_request_error', code: 'resource_missing', message: 'missing' });
    if (kind === 'prices') return state.prices.has(id) ? reply(200, state.prices.get(id)) : missing();
    if (kind === 'billing' && id === 'meters')
      return state.meters.has(verb) ? reply(200, state.meters.get(verb)) : missing();
    if (kind === 'billing' && id === 'meter_events') {
      if (state.events.some(({ identifier }) => identifier === body.identifier))
        return fail(400, {
          type: 'invalid_request_error',
          message: `An event already exists with identifier ${body.identifier}.`,
        });
      state.events.push({
        identifier: body.identifier,
        event_name: body.event_name,
        value: Number(body.payload.value),
        timestamp: Number(body.timestamp),
      });
      return reply(200, { object: 'billing.meter_event', ...body });
    }
    if (kind === 'customers') {
      const customer = { id: next('cus'), object: 'customer', livemode: false, ...body };
      state.customers.set(customer.id, customer);
      return reply(200, customer);
    }
    if (kind === 'checkout') {
      const [, , , , session, act] = url.pathname.split('/');
      if (request.method === 'GET')
        return session
          ? state.sessions.has(session)
            ? reply(200, state.sessions.get(session))
            : missing()
          : list(state.sessions.values(), ({ status }) => status === 'open');
      if (act === 'expire') {
        state.sessions.get(session).status = 'expired';
        return reply(200, state.sessions.get(session));
      }
      const made = { id: next('cs'), object: 'checkout.session', status: 'open', ...body } as any;
      made.url = `https://checkout.example.test/${made.id}`;
      state.sessions.set(made.id, made);
      return reply(200, made);
    }
    if (kind === 'payment_intents') {
      const charge = [...state.charges.values()].find((one) => one.payment_intent === id);
      return charge ? reply(200, { id, object: 'payment_intent', latest_charge: charge }) : missing();
    }
    if (kind === 'billing_portal') return reply(200, { url: `https://portal.example.test/${body.customer}` });
    if (kind === 'charges') return list(state.charges.values());
    if (kind === 'invoices') {
      if (id === 'create_preview') {
        const subscription = state.subscriptions.get(body.subscription);
        const details = body.subscription_details;
        const { back, more } = cost(subscription, values(details.items), Number(details.proration_date));
        const proration = { parent: { subscription_item_details: { proration: true } } };
        return reply(200, {
          object: 'invoice',
          amount_due: Math.max(0, back + more),
          currency: 'gbp',
          lines: {
            object: 'list',
            data: [
              { amount: back, ...proration },
              { amount: more, ...proration },
            ],
          },
        });
      }
      if (!id) return list(state.invoices.values());
      return state.invoices.has(id) ? reply(200, state.invoices.get(id)) : missing();
    }
    if (kind === 'subscriptions') {
      if (!id) return list(state.subscriptions.values());
      const subscription = state.subscriptions.get(id);
      if (!subscription) return missing();
      if (request.method === 'POST') {
        const items = values(body.items);
        const changes = items.some((one) => one.id && !one.deleted);
        if (changes) {
          const { back, more, to, quantity, longer } = cost(subscription, items, Number(body.proration_date));
          if (body.proration_behavior === 'always_invoice') {
            if (state.declines)
              return fail(402, { type: 'card_error', code: 'card_declined', message: 'declined' });
            bill(subscription, Math.max(0, back + more));
          }
          const own = seat(subscription);
          Object.assign(own, { price: to, quantity });
          if (longer)
            Object.assign(own, { current_period_start: now(), current_period_end: now() + 365 * 86_400 });
        }
        for (const one of items)
          if (one.deleted)
            subscription.items.data = subscription.items.data.filter((kept: any) => kept.id !== one.id);
          else if (!one.id) subscription.items.data.push(item(one.price));
        if ('cancel_at' in body)
          subscription.cancel_at = body.cancel_at ? seat(subscription).current_period_end : null;
      }
      return reply(200, subscription);
    }
    missing();
  });
  // A test may pause for longer than the five seconds after which the server would hang up between two requests.
  server.keepAliveTimeout = 0;
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const signer = new Stripe(fakeKeys.key);
  const only = (customer: string) =>
    [...state.subscriptions.values()].filter((one) => one.customer === customer).at(-1);

  return {
    state,
    address,
    price,
    metered,
    close: () => new Promise((done) => server.close(done)),
    /** Somebody fills in the hosted page. */
    pay(session: string) {
      const made = state.sessions.get(session);
      if (made.status !== 'open') throw new Error('This payment page is closed');
      made.status = 'complete';
      const line = made.line_items[0];
      // A page for one payment, such as an order, makes no subscription.
      if (made.mode === 'payment') {
        const amount = Number(line.price_data.unit_amount) * Number(line.quantity);
        const intent = next('pi');
        state.charges.set(next('ch'), {
          object: 'charge',
          payment_intent: intent,
          amount,
          amount_refunded: 0,
          disputed: false,
          metadata: made.metadata,
        });
        Object.assign(made, {
          payment_status: 'paid',
          amount_total: amount,
          currency: line.price_data.currency,
          payment_intent: intent,
        });
        return made;
      }
      const trialing = made.subscription_data?.trial_end;
      const subscription = {
        id: next('sub'),
        object: 'subscription',
        customer: made.customer,
        status: trialing ? 'trialing' : 'active',
        created: stamp(),
        cancel_at: null as number | null,
        cancel_at_period_end: false,
        ended_at: null as number | null,
        items: { object: 'list', data: [item(line.price, Number(line.quantity))] },
      };
      if (trialing) subscription.items.data[0].current_period_end = Number(trialing);
      state.subscriptions.set(subscription.id, subscription);
      bill(
        subscription,
        trialing ? 0 : state.prices.get(line.price).unit_amount * Number(line.quantity),
        false,
      );
      return subscription;
    },
    /** The period ends: the subscription is cancelled if asked, and otherwise billed again. */
    renew(customer: string) {
      const subscription = only(customer);
      const own = seat(subscription);
      if (subscription.cancel_at) {
        Object.assign(subscription, { status: 'canceled', ended_at: now() });
        return subscription;
      }
      Object.assign(own, { current_period_start: now(), current_period_end: now() + month });
      bill(subscription, own.price.unit_amount * own.quantity);
      subscription.status = state.declines ? 'past_due' : 'active';
      return subscription;
    },
    /** The provider tries the card again and it works. */
    recover(customer: string) {
      const invoice = [...state.invoices.values()].filter((one) => one.customer === customer).at(-1);
      Object.assign(invoice, { status: 'paid', amount_paid: invoice.total });
      const intent = invoice.payments.data[0].payment.payment_intent;
      state.charges.set(next('ch'), {
        object: 'charge',
        customer,
        payment_intent: intent,
        amount: invoice.total,
        amount_refunded: 0,
      });
      only(customer).status = 'active';
    },
    refund(invoice: string, amount: number) {
      const intent = state.invoices.get(invoice).payments.data[0].payment.payment_intent;
      const charge = [...state.charges.values()].find((one) => one.payment_intent === intent);
      charge.amount_refunded += amount;
    },
    /** A signed event as the provider would post it. */
    event(type: string, object: object, { secret = fakeKeys.secret, livemode = false, account = '' } = {}) {
      const payload = JSON.stringify({
        id: next('evt'),
        object: 'event',
        type,
        livemode,
        created: now(),
        ...(account && { account }),
        data: { object },
      });
      return { payload, signature: signer.webhooks.generateTestHeaderString({ payload, secret }) };
    },
  };
}
export type FakeStripe = Awaited<ReturnType<typeof fakeStripe>>;
