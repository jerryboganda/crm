import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { isProduction } from './config.ts';
import { ClientError } from './http.ts';
import { call } from './outbound.ts';
import { bare, taggedAddress } from './touches.ts';

/**
 * How this app and a business's own website talk to each other. docs/CONNECTOR.md explains it to the people who
 * build that side. Nothing here may name one particular business.
 */
export const checkoutRef = z.string().regex(/^[0-9a-f]{32}$/);
const identifier = z.string().trim().min(1).max(120);
const label = z.string().trim().min(1).max(140);
const minor = z.number().int().positive().max(1_000_000_000);
const money = z.string().regex(/^[A-Z]{3}$/);
const instant = z.iso.datetime({ offset: true });
const saleKind = z.enum(['initial', 'renewal', 'top_up']);
const items = z
  .object({ id: identifier, name: label.optional(), quantity: z.number().int().min(1).max(1000).default(1) })
  .array()
  .min(1)
  .max(20);

/**
 * How the customer came to the website. Only campaign tags are kept of the address, so nothing else is ever stored. A
 * visit that cannot be read is left out, because a payment counts with or without it.
 */
const visited = z
  .object({ address: z.string().max(4000).transform(taggedAddress), occurredAt: instant.optional() })
  .transform(({ address, ...rest }) => (address ? { address, ...rest } : undefined))
  .optional()
  .catch(undefined);

/**
 * The browser that paid, for a business that lets this app report its website's sales to Meta. A part that cannot be
 * read is left out as a whole, because a payment counts with or without it.
 */
const browser = z
  .object({
    address: z.string().max(4000).transform(bare).pipe(z.string()),
    userAgent: z.string().trim().min(1).max(1000),
    ip: z.union([z.ipv4(), z.ipv6()]).optional().catch(undefined),
    fbc: z
      .string()
      .regex(/^fb\.\d\.\d{10,16}\.[\w.-]{1,500}$/)
      .optional()
      .catch(undefined),
    fbp: z
      .string()
      .regex(/^fb\.\d\.\d{10,16}\.[\w.-]{1,100}$/)
      .optional()
      .catch(undefined),
    /** What the visitor answered on the website about advertising. */
    adsConsent: z.boolean().optional().catch(undefined),
  })
  .optional()
  .catch(undefined);
export type Browser = NonNullable<z.infer<typeof browser>>;

const about = { id: identifier, occurredAt: instant, ref: checkoutRef.optional() };
const order = { ...about, orderId: identifier };
const priced = { amount: minor, currency: money };
const optionalPrice = { amount: minor.optional(), currency: money.optional() };
export const merchantEvent = z.discriminatedUnion('event', [
  z.object({
    ...about,
    event: z.literal('registration'),
    account: z.object({ id: identifier, hint: label.max(120).optional() }),
    visit: visited,
    /** The single-use code from the link this app asked for. Without it nobody can say which customer this is. */
    link: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  }),
  z.object({
    ...about,
    event: z.literal('checkout'),
    orderId: identifier.optional(),
    ...optionalPrice,
    visit: visited,
  }),
  z.object({
    ...order,
    event: z.literal('payment'),
    ...priced,
    kind: saleKind.optional(),
    parentOrderId: identifier.optional(),
    visit: visited,
    browser,
    items: items.optional(),
    accessUntil: instant.optional(),
  }),
  z.object({ ...order, event: z.literal('refund'), refundId: identifier, ...priced }),
  z.object({
    ...order,
    event: z.enum(['activation', 'fulfilment']),
    ...optionalPrice,
    accessUntil: instant.optional(),
  }),
  z.object({
    ...order,
    event: z.literal('dispatch'),
    carrier: label.max(80).optional(),
    tracking: label.max(200).optional(),
  }),
  z.object({ ...order, event: z.literal('expiry') }),
  // Says only that the price list changed. The list itself is then read from the website, so a late copy of this
  // event can never bring an old price back.
  z.object({ ...about, event: z.literal('catalogue') }),
]);
export type MerchantEvent = z.infer<typeof merchantEvent>;

const offer = z.object({
  id: identifier,
  name: label,
  ...priced,
  regularAmount: minor.optional(),
  region: label.max(60).optional(),
  inclusions: label.array().max(20).default([]),
  kind: saleKind.default('initial'),
  stock: z.number().int().min(0).max(1_000_000_000).nullish(),
  needsDispatch: z.boolean().default(false),
  eligible: z.boolean().default(true),
  /** Written for staff by the website, in its own words. */
  reason: label.max(200).optional(),
  validUntil: instant.optional(),
  /** Read later and part by part, because a detail that is wrong must not take the price away. */
  attributes: z.unknown().optional(),
  validFor: z.unknown().optional(),
  links: z.unknown().optional(),
});
export type SiteOffer = z.infer<typeof offer>;

const quote = z.object({
  ...priced,
  items: z
    .object({
      id: identifier,
      name: label,
      unitAmount: minor,
      quantity: z.number().int().min(1).max(1000),
      needsDispatch: z.boolean().default(false),
    })
    .array()
    .min(1)
    .max(20),
  deliveryAmount: z.number().int().min(0).max(1_000_000_000).default(0),
  regularAmount: minor.optional(),
  region: label.max(60).optional(),
  inclusions: label.array().max(20).default([]),
  kind: saleKind.default('initial'),
  expiresAt: instant,
  checkoutUrl: z.url({ protocol: /^https$/ }).max(2000),
});
export type SiteQuote = z.infer<typeof quote>;

const accounts = z.object({
  accounts: z
    .object({ id: identifier, hint: label.max(120) })
    .array()
    .max(10),
});
const changes = z.object({
  events: z.unknown().array().max(200),
  cursor: z.string().min(1).max(500),
  more: z.boolean().default(false),
});

/** Only development may reach a website on this computer, which is how the test stand-in works. */
/** Tests answer on this machine. A live server never reaches into its own network. */
export const local = (address: string) =>
  !isProduction() && new URL(address).hostname === '127.0.0.1' ? new URL(address).origin : undefined;

export const siteAddress = z
  .url()
  .max(500)
  .transform((value) => value.replace(/\/+$/, ''))
  .refine((value) => {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' || local(value))
    );
  });
/** A payment page this app cannot ask questions of. The reference is how its payment finds the way back. */
export const paymentLink = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    if (value.split('{ref}').length !== 2) return false;
    const url = URL.parse(value.replace('{ref}', 'a'.repeat(32)).replaceAll('{amount}', '1'));
    return url?.protocol === 'https:' && !url.username && !url.host.includes('a'.repeat(32));
  });

export const signRequest = (key: string, time: string, method: string, path: string, body: string) =>
  createHmac('sha256', key).update(`${time}.${method}.${path}.${body}`).digest('hex');

const refusals: Record<string, string> = {
  ineligible: 'notEligible',
  stale: 'priceExpired',
  out_of_stock: 'outOfStock',
  unknown_item: 'missing',
};

export type Site = { endpoint: string; key: string };

/** The website is asked every time. If it does not answer, no price is given, because an old one may be wrong. */
export class SiteUnavailable extends ClientError {
  readonly reason: string;
  constructor(reason: string) {
    super(502, 'siteUnavailable');
    this.reason = reason;
  }
}

async function ask<T>(site: Site, shape: z.ZodType<T>, method: 'GET' | 'POST', path: string, body?: object) {
  const url = new URL(site.endpoint + path);
  const text = body ? JSON.stringify(body) : '';
  const time = String(Math.floor(Date.now() / 1000));
  let answer;
  try {
    answer = await call(
      url.href,
      {
        method,
        body: text,
        headers: {
          accept: 'application/json',
          'x-request-time': time,
          'x-request-signature': signRequest(site.key, time, method, url.pathname + url.search, text),
          ...(body && {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(text)),
          }),
        },
      },
      { trusted: local(site.endpoint), maximum: 2_000_000 },
    );
  } catch {
    throw new SiteUnavailable('unreachable');
  }
  let data: unknown;
  try {
    data = JSON.parse(answer.body.toString('utf8'));
  } catch {
    throw new SiteUnavailable(answer.status === 200 ? 'unreadable' : `status:${answer.status}`);
  }
  if (answer.status === 409 || answer.status === 422) {
    const code = refusals[String((data as { error?: unknown } | null)?.error)];
    if (code) throw new ClientError(409, code);
  }
  if (answer.status !== 200)
    throw new SiteUnavailable([401, 403].includes(answer.status) ? 'refused' : `status:${answer.status}`);
  const parsed = shape.safeParse(data);
  if (!parsed.success) throw new SiteUnavailable('unreadable');
  return parsed.data;
}

const search = (values: Record<string, string | null | undefined>) => {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value) query.set(name, value);
  return query.size ? `?${query}` : '';
};

/** A page of the price list. A website with more items says where the next page starts. */
const offerPage = z.object({ offers: offer.array().max(200), next: z.string().min(1).max(500).nullish() });
const offerPages = 50;

/**
 * The whole list, page by page. A list that cannot be read to its end counts as no answer, so no item is ever retired
 * for sitting on a page that was not reached.
 */
async function allOffers(at: Site, about: { account?: string | null; country?: string | null }) {
  const found = new Map<string, SiteOffer>();
  let cursor: string | null | undefined;
  for (let page = 0; page < offerPages; page++) {
    const answer = await ask(at, offerPage, 'GET', `/offers${search({ ...about, cursor })}`);
    for (const item of answer.offers) found.set(item.id, item);
    cursor = answer.next;
    if (!cursor) return [...found.values()];
  }
  throw new SiteUnavailable('unreadable');
}

/** Every call to a business's own website. Account ids are its own opaque numbers, never a phone or an address. */
export const site = {
  offers: allOffers,
  quote: (
    at: Site,
    body: {
      ref: string;
      account?: string | null;
      items: { id: string; quantity: number }[];
      returnUrl: string;
    },
  ) => ask(at, quote, 'POST', '/quotes', body),
  /** The search value travels in the body, because addresses are written to logs. */
  findAccounts: async (at: Site, by: { phone: string } | { email: string }) =>
    (await ask(at, accounts, 'POST', '/accounts/find', by)).accounts,
  linkAccount: (at: Site, body: { link: string; account?: string }) =>
    ask(at, z.object({ url: z.url({ protocol: /^https$/ }).max(2000) }), 'POST', '/accounts/link', body),
  changes: (at: Site, cursor: string | null) => ask(at, changes, 'GET', `/changes${search({ cursor })}`),
};
