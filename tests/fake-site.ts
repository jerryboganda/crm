import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { MerchantEvent, SiteOffer } from '../src/connector';

type Account = { id: string; hint: string; phone?: string; email?: string };

/** A business website that follows docs/CONNECTOR.md, with its own prices, accounts and orders. */
export async function fakeSite(port = 0) {
  const { signRequest } = await import('../src/connector');
  const state = {
    key: '',
    down: false,
    offers: [] as (Partial<SiteOffer> & Pick<SiteOffer, 'id' | 'name' | 'amount' | 'currency'>)[],
    /** What one account may buy, by item id. An account without an entry gets the open list. */
    refused: new Map<string, Record<string, string>>(),
    /** One account's own prices, by item id. */
    own: new Map<string, Record<string, number>>(),
    /** How many items one page of the list holds. */
    page: 200,
    /** The price first given under each reference. */
    given: new Map<string, number>(),
    accounts: [] as Account[],
    events: [] as (MerchantEvent | object)[],
    links: [] as { link: string; account?: string }[],
    quotes: [] as { ref: string; account?: string | null; returnUrl: string }[],
    calls: [] as string[],
    quoteFor: 3_600_000,
  };
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const raw = Buffer.concat(parts).toString();
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const url = new URL(request.url!, 'http://site.test');
    state.calls.push(`${request.method} ${request.url}`);
    if (state.down) return reply(503, { error: 'down' });
    const time = String(request.headers['x-request-time']);
    const given = Buffer.from(String(request.headers['x-request-signature']), 'hex');
    const wanted = Buffer.from(signRequest(state.key, time, request.method!, request.url!, raw), 'hex');
    if (
      given.length !== wanted.length ||
      !timingSafeEqual(given, wanted) ||
      Math.abs(Date.now() / 1000 - +time) > 300
    )
      return reply(401, { error: 'signature' });
    const body = raw ? JSON.parse(raw) : {};
    const path = url.pathname.replace(/^\/crm/, '');
    const forAccount = (account?: string | null) =>
      state.offers.map((offer) => {
        const reason = account ? state.refused.get(account)?.[offer.id] : undefined;
        const amount = (account && state.own.get(account)?.[offer.id]) || offer.amount;
        return reason ? { ...offer, amount, eligible: false, reason } : { ...offer, amount };
      });
    if (path === '/offers') {
      const all = forAccount(url.searchParams.get('account'));
      const from = Number(url.searchParams.get('cursor') ?? 0);
      const to = from + state.page;
      return reply(200, { offers: all.slice(from, to), ...(to < all.length && { next: String(to) }) });
    }
    if (path === '/quotes') {
      const offers = forAccount(body.account);
      const lines = body.items.map((item: { id: string; quantity: number }) => ({
        quantity: item.quantity,
        offer: offers.find(({ id }) => id === item.id),
      }));
      if (lines.some(({ offer }: any) => !offer)) return reply(422, { error: 'unknown_item' });
      if (lines.some(({ offer }: any) => offer.eligible === false))
        return reply(409, { error: 'ineligible' });
      if (lines.some(({ offer }: any) => offer.validUntil && Date.parse(offer.validUntil) <= Date.now()))
        return reply(409, { error: 'stale' });
      const total = lines.reduce((sum: number, line: any) => sum + line.offer.amount * line.quantity, 0);
      // Asked again with a reference it knows, a website gives the same price or says that it no longer holds.
      if ((state.given.get(body.ref) ?? total) !== total) return reply(409, { error: 'stale' });
      state.given.set(body.ref, total);
      state.quotes.push(body);
      const [{ offer }] = lines;
      return reply(200, {
        amount: total,
        currency: offer.currency,
        regularAmount: offer.regularAmount,
        region: offer.region,
        inclusions: offer.inclusions,
        kind: offer.kind,
        items: lines.map((line: any) => ({
          id: line.offer.id,
          name: line.offer.name,
          unitAmount: line.offer.amount,
          quantity: line.quantity,
        })),
        expiresAt: new Date(Date.now() + state.quoteFor).toISOString(),
        checkoutUrl: `https://shop.example.test/checkout/${body.ref}`,
      });
    }
    if (path === '/accounts/find')
      return reply(200, {
        accounts: state.accounts
          .filter(({ phone, email }) => (body.phone ? phone === body.phone : email === body.email))
          .map(({ id, hint }) => ({ id, hint })),
      });
    if (path === '/accounts/link') {
      state.links.push(body);
      return reply(200, { url: `https://shop.example.test/link/${body.link}` });
    }
    if (path === '/changes') {
      const from = Number(url.searchParams.get('cursor') ?? 0);
      const events = state.events.slice(from, from + 2);
      return reply(200, {
        events,
        cursor: String(from + events.length),
        more: from + events.length < state.events.length,
      });
    }
    return reply(404, { error: 'path' });
  });
  // A test may pause for longer than the five seconds after which the server would hang up between two requests.
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return Object.assign(state, {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/crm`,
    stop: () => new Promise((resolve) => server.close(resolve)),
  });
}
