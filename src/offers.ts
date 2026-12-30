import { z } from 'zod';
import { accountsOf } from './accounts.ts';
import { audit, inScope, membership, worksInbox } from './access.ts';
import { site as ask, type SiteOffer, type SiteQuote } from './connector.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { type ContactField, fieldsOf } from './custom-fields.ts';
import { limit } from './limits.ts';
import { newRef } from './orders.ts';
import { homeOf } from './places.ts';
import {
  attributesInUse,
  coveredField,
  type Details,
  inUse,
  noDetails,
  type ProductAttribute,
  siteDetails,
} from './product-attributes.ts';
import { type Advice, recommend } from './recommend.ts';
import { commerceOf } from './site.ts';

const highest = 1_000_000_000;
export const quoteAction = z
  .object({
    action: z.literal('quote'),
    opportunity: uuid,
    /** Shorthand for one of one item. */
    product: uuid.optional(),
    items: z
      .object({ product: uuid, quantity: z.number().int().min(1).max(1000) })
      .array()
      .min(1)
      .max(20)
      .optional(),
    account: uuid.optional(),
    delivery: z.number().int().min(0).max(highest).optional(),
    deliverTo: z.string().trim().min(1).max(500).optional(),
  })
  .refine(({ product, items }) => !product !== !items);

export function allowOpen(stage: string, reopen = false) {
  if (['Paid', 'Active', 'Fulfilled'].includes(stage) || (stage === 'Lost' && !reopen))
    throw new ClientError(409, 'closed');
}

export async function requireOpportunity(tx: Transaction, id: string) {
  const { rows } = await tx.query<{
    stage: string;
    stage_id: string;
    intent: string | null;
    excluded_as: string | null;
    sales_owner: string | null;
    assignee: string | null;
    conversation_id: string;
    contact_id: string;
    /** When it came to this stage, with every digit the database keeps. */
    since: string;
  }>(
    `select p.stage,p.stage_id,p.intent,p.excluded_as,p.sales_owner,c.assignee,p.conversation_id,c.contact_id,
       p.stage_changed_at::text since
     from opportunities p join conversations c
       on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
     where p.id=$1 and ${inScope('c')} for update of p`,
    [id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: id });
  return rows[0];
}

export type Offer = Details & {
  product: string;
  sku: string;
  name: string;
  amount: number;
  currency: string;
  regular_amount: number | null;
  /** What anybody pays, when a website priced this item differently for the chosen account. */
  general_amount?: number | null;
  region: string | null;
  inclusions: string[];
  stock: number | null;
  needs_dispatch: boolean;
  /** Null when it can be offered now. */
  blocked: string | null;
  reason: string | null;
  until: string | null;
  /** The version of the business's own list. A website keeps its own, so its answer is kept as a reading instead. */
  version?: number;
};
export type OfferList = {
  /** Where these prices come from, and when they were read there. */
  from: 'catalogue' | 'site';
  checked_at: string;
  accounts: { id: string; hint: string | null }[];
  account: string | null;
  /** What the website said to this customer, as it was kept. */
  reading?: string | null;
  offers: Offer[];
  /** What suits this customer, for a business that says something about its items. */
  fit?: {
    attributes: ProductAttribute[];
    /** The customer fields that decide, with what this customer has in them. */
    fields: ContactField[];
    advice: Advice;
  };
};

/** Keeps a copy of the website's items, so offers can be counted and filtered here. The website keeps the prices. */
export async function mirrorOffers(
  tx: Transaction,
  workspace: string,
  integration: string,
  offers: SiteOffer[],
  complete: boolean,
) {
  const attributes = await attributesInUse(tx, true);
  const { rows: before } = await tx.query<
    Details & { sku: string; id: string; amount: number; currency: string }
  >(
    `select sku,id,amount,currency,attributes,valid_for,link_en,link_ar from products
     where sku=any($1::text[]) order by sku for update`,
    [offers.map(({ id }) => id)],
  );
  const held = new Map(before.map(({ sku, id, amount, currency, ...details }) => [sku, details]));
  const read = new Map(
    offers.map((item) => [item.id, siteDetails(attributes, held.get(item.id) ?? noDetails, item)]),
  );
  const rows = offers.map((item) => ({
    ...read.get(item.id)!.details,
    site_sets: read.get(item.id)!.sets,
    sku: item.id,
    name: item.name,
    amount: item.amount,
    currency: item.currency,
    needs_dispatch: item.needsDispatch,
    inclusions: item.inclusions,
    price_until: item.validUntil ?? null,
  }));
  await tx.query(
    `insert into products (workspace_id,id,sku,name,amount,currency,needs_dispatch,inclusions,price_until,source_id,
       attributes,valid_for,link_en,link_ar,site_sets)
     select $1,gen_random_uuid(),r.sku,r.name,r.amount,r.currency,r.needs_dispatch,r.inclusions,r.price_until,$2,
       r.attributes,r.valid_for,r.link_en,r.link_ar,r.site_sets
     from jsonb_to_recordset($3::jsonb) r(sku text,name text,amount int,currency text,needs_dispatch boolean,
       inclusions text[],price_until timestamptz,attributes jsonb,valid_for text,link_en text,link_ar text,site_sets text[])
     on conflict (workspace_id,sku) do update set name=excluded.name,amount=excluded.amount,currency=excluded.currency,
       needs_dispatch=excluded.needs_dispatch,inclusions=excluded.inclusions,price_until=excluded.price_until,
       attributes=excluded.attributes,valid_for=excluded.valid_for,link_en=excluded.link_en,link_ar=excluded.link_ar,
       site_sets=excluded.site_sets,source_id=excluded.source_id,stock=null,active=true,updated_at=now()
     where $4::boolean or products.source_id is distinct from excluded.source_id`,
    [workspace, integration, JSON.stringify(rows), complete],
  );
  // A price list for one account may leave out items other customers can buy, so only a full list retires anything.
  if (complete) {
    const { rows: retired } = await tx.query<{ id: string }>(
      `update products set active=false,updated_at=now() where active and source_id=$1 and sku<>all($2::text[])
       returning id`,
      [integration, rows.map(({ sku }) => sku)],
    );
    const now = new Map(offers.map((item) => [item.id, item]));
    const repriced = before.filter(({ sku, amount, currency }) => {
      const item = now.get(sku)!;
      return item.amount !== amount || item.currency !== currency;
    });
    await endUnsent(
      tx,
      [...retired, ...repriced].map(({ id }) => id),
    );
  }
  return read;
}

/** A website offer that was not sent yet ends when its item's public price moves, so nobody sends the old one. */
const endUnsent = async (tx: Transaction, products: string[]) => {
  if (!products.length) return;
  await tx.query(
    `update quotes q set expires_at=now() from orders o
     where (o.workspace_id,o.quote_id)=(q.workspace_id,q.id) and o.status='awaiting' and o.sent_at is null
       and q.source_id is not null and q.expires_at>now() and exists (select 1 from quote_lines l
         where (l.workspace_id,l.quote_id)=(q.workspace_id,q.id) and l.product_id=any($1::uuid[]))`,
    [products],
  );
};

export function listOffers(
  actor: string,
  workspace: string,
  about: { conversation: string; account?: string | null },
) {
  uuid.parse(workspace);
  uuid.parse(about.conversation);
  return readOffers(actor, workspace, about);
}

/** What anybody is offered today, for a trial or an answer to a comment. With no actor the app itself asks. */
export const publicOffers = (actor: string, workspace: string) => readOffers(actor, workspace, {});

/** The offers of the moment for one chat, read by the app itself so a reply just sent can be compared with them. */
export const offersNow = (workspace: string, conversation: string) =>
  readOffers('', workspace, { conversation });

async function readOffers(
  actor: string,
  workspace: string,
  about: { conversation?: string; account?: string | null },
): Promise<OfferList> {
  const at = new Date().toISOString();
  const known = await scoped(
    actor,
    workspace,
    async (tx) => {
      if (!actor) await tx.query("select set_config('crm.scope','all',true)");
      else if (!worksInbox((await membership(tx, workspace, actor)).role))
        throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{
        contact_id: string | null;
        country: string | null;
        fields: ContactField[];
        today: string;
      }>(
        `select c.contact_id,p.country,${fieldsOf('p')} fields,to_char(now() at time zone w.time_zone,'YYYY-MM-DD') today
         from workspaces w left join conversations c on c.workspace_id=w.id and c.id=$2 and ${inScope('c')}
           left join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id) where w.id=$1`,
        [workspace, about.conversation ?? null],
      );
      const [customer] = rows;
      if (about.conversation && !customer.contact_id)
        throw new ClientError(404, 'missing', { subject: about.conversation });
      const suits = {
        attributes: await attributesInUse(tx),
        until: await coveredField(tx),
        fields: customer.fields,
        today: customer.today,
      };
      const commerce = await commerceOf(tx, workspace);
      if (commerce?.site)
        return {
          suits,
          commerce: { id: commerce.id, site: commerce.site },
          country: customer.country,
          accounts: customer.contact_id ? await accountsOf(tx, customer.contact_id) : [],
        };
      const { rows: products } = await tx.query<Offer>(
        `select id product,sku,name,amount,currency,null::int regular_amount,null::text region,inclusions,stock,
           needs_dispatch,case when price_until<=now() then 'priceExpired' when stock=0 then 'outOfStock' end blocked,
           null::text reason,price_until until,attributes,valid_for,link_en,link_ar,
           (select max(v.version) from product_versions v where (v.workspace_id,v.product_id)=(products.workspace_id,products.id)) "version"
         from products where active and source_id is null order by amount,id`,
      );
      return { suits, products };
    },
    'offers.view',
  );
  if (known.products)
    return {
      ...{ from: 'catalogue', checked_at: at, accounts: [], account: null },
      ...fitting(known.products, known.suits),
    };
  const { commerce, country, accounts, suits } = known;
  const chosen = about.account
    ? accounts.find(({ id }) => id === about.account)
    : accounts.length === 1
      ? accounts[0]
      : undefined;
  if (about.account && !chosen) throw new ClientError(404, 'missing');
  if (actor) await limit('lookup', actor);
  // Staff who price for one account also read what everybody else pays, so the difference shows before it goes out.
  const [offers, open] = await Promise.all([
    ask.offers(commerce.site, { account: chosen?.external_id, country }),
    actor && chosen ? ask.offers(commerce.site, { country }).catch(() => []) : [],
  ]);
  const general = new Map(open.map((item) => [item.id, item]));
  const { ids, read, reading } = await scoped('', workspace, async (tx) => {
    // The public list goes in first, so an item met for the first time never takes one account's price as its own.
    if (open.length) await mirrorOffers(tx, workspace, commerce.id, open, false);
    const read = await mirrorOffers(tx, workspace, commerce.id, offers, false);
    const { rows } = await tx.query<{ id: string; sku: string }>(
      'select id,sku from products where source_id=$1 and sku=any($2::text[])',
      [commerce.id, offers.map(({ id }) => id)],
    );
    return {
      read,
      ids: new Map(rows.map(({ id, sku }) => [sku, id])),
      reading: about.conversation
        ? await keepReading(tx, workspace, about.conversation, chosen?.id ?? null, offers)
        : null,
    };
  });
  return {
    from: 'site',
    checked_at: at,
    accounts: accounts.map(({ id, hint }) => ({ id, hint })),
    account: chosen?.id ?? null,
    reading,
    ...fitting(
      offers.map((item) => ({
        ...read.get(item.id)!.details,
        product: ids.get(item.id)!,
        sku: item.id,
        name: item.name,
        amount: item.amount,
        currency: item.currency,
        regular_amount: item.regularAmount ?? null,
        general_amount:
          general.has(item.id) && general.get(item.id)!.amount !== item.amount
            ? general.get(item.id)!.amount
            : null,
        region: item.region ?? null,
        inclusions: item.inclusions,
        stock: item.stock ?? null,
        needs_dispatch: item.needsDispatch,
        blocked: !item.eligible
          ? 'notEligible'
          : item.validUntil && Date.parse(item.validUntil) <= Date.now()
            ? 'priceExpired'
            : item.stock === 0
              ? 'outOfStock'
              : null,
        reason: item.reason ?? null,
        until: item.validUntil ?? null,
      })),
      suits,
    ),
  };
}

type Suits = { attributes: ProductAttribute[]; fields: ContactField[]; until: string | null; today: string };
/** Adds what suits this customer. A business that says nothing about its items sees its offers as they are. */
function fitting(offers: Offer[], { attributes, fields, until, today }: Suits) {
  if (!attributes.length && !until) return { offers };
  const known = Object.fromEntries(fields.map(({ id, value }) => [id, value]));
  return {
    offers: offers.map((offer) => inUse(attributes, offer)),
    fit: {
      attributes,
      fields: fields.filter(({ id }) => id === until || attributes.some(({ field }) => field === id)),
      advice: recommend(offers, { attributes, fields, known, until, today }),
    },
  };
}

/** Keeps what the website said and for how long, because its price for this customer may differ from the public one. */
async function keepReading(
  tx: Transaction,
  workspace: string,
  conversation: string,
  account: string | null,
  offers: SiteOffer[],
) {
  const said = JSON.stringify(offers);
  const same = await tx.query<{ id: string }>(
    `update offer_readings set same_until=now() where id=(select id from offer_readings where conversation_id=$1
       and account_id is not distinct from $2::uuid order by read_at desc limit 1) and offers=$3::jsonb returning id`,
    [conversation, account, said],
  );
  if (same.rows[0]) return same.rows[0].id;
  const { rows } = await tx.query<{ id: string }>(
    'insert into offer_readings (workspace_id,conversation_id,account_id,offers) values ($1,$2,$3,$4) returning id',
    [workspace, conversation, account, said],
  );
  return rows[0].id;
}

const titled = (lines: { name: string; quantity: number }[]) =>
  lines
    .map(({ name, quantity }) => (quantity > 1 ? `${name} × ${quantity}` : name))
    .join(', ')
    .slice(0, 500);

type Line = {
  product: string | null;
  sku: string;
  name: string;
  unit: number;
  quantity: number;
  dispatch: boolean;
};
type Priced = {
  ref: string;
  lines: Line[];
  amount: number;
  currency: string;
  delivery: number;
  expires: Date;
  deliverTo?: string;
  integration?: string;
  account?: string;
  terms?: SiteQuote;
};

async function insertQuote(
  tx: Transaction,
  workspace: string,
  actor: string,
  opportunity: string,
  conversation: string,
  offer: Priced,
) {
  const id = crypto.randomUUID();
  const { terms } = offer;
  const name = titled(offer.lines);
  await tx.query(
    `insert into quotes (workspace_id,id,opportunity_id,name,amount,currency,kind,delivery_amount,deliver_to,
       regular_amount,region,inclusions,source_id,checkout_url,expires_at,account_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      workspace,
      id,
      opportunity,
      name,
      offer.amount,
      offer.currency,
      terms?.kind ?? 'initial',
      offer.delivery,
      offer.deliverTo ?? null,
      terms?.regularAmount ?? null,
      terms?.region ?? null,
      terms?.inclusions ?? [],
      offer.integration ?? null,
      terms?.checkoutUrl ?? null,
      offer.expires,
      offer.account ?? null,
    ],
  );
  for (const [index, line] of offer.lines.entries())
    await tx.query(
      `insert into quote_lines (workspace_id,quote_id,position,product_id,sku,name,unit_amount,quantity,needs_dispatch)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [workspace, id, index + 1, line.product, line.sku, line.name, line.unit, line.quantity, line.dispatch],
    );
  // The first visit on record is what brought this customer, whoever closes the sale later.
  await tx.query(
    `insert into orders (workspace_id,ref,quote_id,touch_id) values ($1,$2,$3,
       (select id from touches where conversation_id=$4 order by occurred_at,id limit 1))`,
    [workspace, offer.ref, id, conversation],
  );
  await audit(tx, workspace, actor || 'system', 'quote.checked', id, {
    after: { amount: offer.amount, currency: offer.currency },
  });
  return {
    id,
    ref: offer.ref,
    offer: { name, amount: offer.amount, currency: offer.currency },
    url: `${await homeOf(tx)}/pay/${offer.ref}`,
  };
}

/** Prices an offer. A business with a website has its site do it, and an answer that never comes gives no offer. */
export async function prepareOffer(
  /** Empty for the agent, which works for the business itself. */
  actor: string,
  workspace: string,
  action: z.infer<typeof quoteAction>,
) {
  uuid.parse(workspace);
  const allow = async (tx: Transaction) => {
    if (!actor) await tx.query("select set_config('crm.scope','all',true)");
    else if (!worksInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
  };
  const items = action.items ?? [{ product: action.product!, quantity: 1 }];
  if (new Set(items.map(({ product }) => product)).size !== items.length)
    throw new ClientError(400, 'invalid');
  const ref = newRef();
  const first = await scoped(
    actor,
    workspace,
    async (tx) => {
      await allow(tx);
      const deal = await requireOpportunity(tx, action.opportunity);
      allowOpen(deal.stage);
      const commerce = await commerceOf(tx, workspace);
      const { rows } = await tx.query<{
        id: string;
        sku: string;
        name: string;
        amount: number;
        currency: string;
        stock: number | null;
        needs_dispatch: boolean;
        price_until: Date | null;
      }>(
        `select id,sku,name,amount,currency,stock,needs_dispatch,price_until from products
         where id=any($1::uuid[]) and active and source_id is not distinct from $2 for share`,
        [items.map(({ product }) => product), commerce?.site ? commerce.id : null],
      );
      const chosen = items.map(({ product, quantity }) => {
        const row = rows.find(({ id }) => id === product);
        if (!row) throw new ClientError(404, 'missing');
        return { ...row, quantity };
      });
      if (commerce?.site) {
        const accounts = await accountsOf(tx, deal.contact_id);
        const account = action.account
          ? accounts.find(({ id }) => id === action.account)
          : accounts.length === 1
            ? accounts[0]
            : undefined;
        if ((action.account && !account) || (!account && accounts.length > 1))
          throw new ClientError(409, 'chooseAccount');
        return {
          at: { id: commerce.id, site: commerce.site },
          account: account?.external_id,
          accountId: account?.id,
          items: chosen.map(({ sku, quantity }) => ({ id: sku, quantity })),
          home: await homeOf(tx),
        };
      }
      const [{ currency }] = chosen;
      if (chosen.some((row) => row.currency !== currency)) throw new ClientError(409, 'mixedCurrencies');
      const expired = chosen.some(({ price_until: until }) => until && until.getTime() <= Date.now());
      if (expired) throw new ClientError(409, 'priceExpired');
      if (chosen.some(({ stock, quantity }) => stock !== null && stock < quantity))
        throw new ClientError(409, 'outOfStock');
      const delivery = action.delivery ?? 0;
      const amount = chosen.reduce((sum, row) => sum + row.amount * row.quantity, delivery);
      if (amount > highest) throw new ClientError(400, 'invalid');
      const ends = [Date.now() + 86_400_000, ...chosen.flatMap(({ price_until: u }) => (u ? [+u] : []))];
      return {
        made: await insertQuote(tx, workspace, actor, action.opportunity, deal.conversation_id, {
          ref,
          amount,
          currency,
          delivery,
          deliverTo: action.deliverTo,
          expires: new Date(Math.min(...ends)),
          lines: chosen.map((row) => ({
            product: row.id,
            sku: row.sku,
            name: row.name,
            unit: row.amount,
            quantity: row.quantity,
            dispatch: row.needs_dispatch,
          })),
        }),
      };
    },
    'quote',
  );
  if (first.made) return first.made;
  if (actor) await limit('lookup', actor);
  const terms = await ask.quote(first.at.site, {
    ref,
    account: first.account,
    items: first.items,
    returnUrl: `${first.home}/pay/${ref}`,
  });
  if (Date.parse(terms.expiresAt) <= Date.now()) throw new ClientError(409, 'priceExpired');
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await allow(tx);
      const deal = await requireOpportunity(tx, action.opportunity);
      allowOpen(deal.stage);
      const { rows } = await tx.query<{ id: string; sku: string }>(
        'select id,sku from products where source_id=$1 and sku=any($2::text[])',
        [first.at.id, terms.items.map(({ id }) => id)],
      );
      return insertQuote(tx, workspace, actor, action.opportunity, deal.conversation_id, {
        ref,
        amount: terms.amount,
        currency: terms.currency,
        delivery: terms.deliveryAmount,
        deliverTo: action.deliverTo,
        expires: new Date(terms.expiresAt),
        integration: first.at.id,
        account: first.accountId,
        terms,
        lines: terms.items.map((item) => ({
          product: rows.find(({ sku }) => sku === item.id)?.id ?? null,
          sku: item.id,
          name: item.name,
          unit: item.unitAmount,
          quantity: item.quantity,
          dispatch: item.needsDispatch,
        })),
      });
    },
    'quote',
  );
}

/** The offer of one such item that this sale already has, while it can still be paid at the price of today. */
export async function standingOffer(tx: Transaction, opportunity: string, now: Offer) {
  const { rows } = await tx.query<{ id: string; ref: string; name: string }>(
    `select q.id,o.ref,q.name from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
     where q.opportunity_id=$1 and o.status='awaiting' and q.expires_at>now()+interval '10 minutes'
       and q.delivery_amount=0 and q.amount=$3 and q.currency=$4
       and (select array_agg(l.product_id) from quote_lines l
         where (l.workspace_id,l.quote_id)=(q.workspace_id,q.id) and l.quantity=1)=array[$2::uuid]
       and (select count(*) from quote_lines l where (l.workspace_id,l.quote_id)=(q.workspace_id,q.id))=1
     order by o.sent_at desc nulls last,q.expires_at desc limit 1`,
    [opportunity, now.product, now.amount, now.currency],
  );
  if (!rows[0]) return null;
  const { id, ref, name } = rows[0];
  return {
    ...{ id, ref, url: `${await homeOf(tx)}/pay/${ref}` },
    offer: { name, amount: now.amount, currency: now.currency },
  };
}

/** A price or stock count that moved after the offer was prepared must not reach the customer as if it still held. */
export async function requireCurrent(tx: Transaction, quote: string) {
  const { rows } = await tx.query<{ changed: boolean; short: boolean }>(
    `select bool_or(p.amount<>l.unit_amount or p.currency<>q.currency or not p.active) changed,
       coalesce(bool_or(p.stock<l.quantity),false) short
     from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
       join quote_lines l on (l.workspace_id,l.quote_id)=(q.workspace_id,q.id)
       join products p on (p.workspace_id,p.id)=(l.workspace_id,l.product_id)
     where q.id=$1 and q.source_id is null and o.sent_at is null`,
    [quote],
  );
  if (rows[0]?.changed) throw new ClientError(409, 'priceChanged');
  if (rows[0]?.short) throw new ClientError(409, 'outOfStock');
}

/**
 * Marks one offer of a chat as sent, at the moment its payment page goes to the customer. It is refused when the offer has
 * ended or when a price or the stock has moved. The sale belongs to `owner`, or to nobody while the agent sells alone.
 */
export async function sendOffer(tx: Transaction, conversation: string, ref: string, owner: string | null) {
  const { rows } = await tx.query<{ opportunity_id: string; quote_id: string }>(
    `select p.id opportunity_id,q.id quote_id from orders o join quotes q on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
       join opportunities p on (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
     where o.ref=$1 and p.conversation_id=$2 and o.status='awaiting' and q.expires_at>now()
       and p.stage not in ('Lost','Paid','Active','Fulfilled') for update of p`,
    [ref, conversation],
  );
  if (!rows[0]) throw new ClientError(409, 'invalidQuote');
  await requireCurrent(tx, rows[0].quote_id);
  await tx.query('update orders set sent_at=coalesce(sent_at,now()) where ref=$1', [ref]);
  await tx.query(
    "update opportunities set stage='Awaiting payment',sales_owner=coalesce(sales_owner,$1) where id=$2",
    [owner, rows[0].opportunity_id],
  );
}
export const refsIn = (text: string) => [
  ...new Set([...text.matchAll(/\/pay\/([0-9a-f]{32})\b/g)].map((match) => match[1])),
];

/**
 * Asks the website again about each of its offers that a reply is about to carry to the customer for the first time. A
 * price that moved since then ends the offer. When the website does not answer, the offer does not leave.
 */
export async function confirmWithSite(
  actor: string,
  workspace: string,
  reply: { conversation: string; text: string; offers?: string[] },
) {
  const refs = refsIn(reply.text);
  const quotes = reply.offers ?? [];
  if (!refs.length && !quotes.length) return;
  const found = await scoped(
    actor,
    workspace,
    async (tx) => {
      if (!worksInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      const commerce = await commerceOf(tx, workspace);
      if (!commerce?.site) return null;
      const { rows } = await tx.query<{
        id: string;
        ref: string;
        amount: number;
        currency: string;
        account: string | null;
        items: { id: string; quantity: number }[];
      }>(
        `select q.id,o.ref,q.amount,q.currency,a.external_id account,
           json_agg(json_build_object('id',l.sku,'quantity',l.quantity) order by l.position) items
         from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
           join quote_lines l on (l.workspace_id,l.quote_id)=(q.workspace_id,q.id)
           join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
           join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
           left join customer_accounts a on (a.workspace_id,a.id)=(q.workspace_id,q.account_id)
         where c.id=$1 and ${inScope('c')} and q.source_id=$2 and o.status='awaiting' and o.sent_at is null
           and q.expires_at>now() and (q.id=any($3::uuid[]) or o.ref=any($4::text[]))
         group by q.id,o.ref,a.external_id,q.amount,q.currency`,
        [reply.conversation, commerce.id, quotes, refs],
      );
      return { site: commerce.site, home: await homeOf(tx), rows };
    },
    'offers.view',
  );
  for (const quote of found?.rows ?? []) {
    let moved: boolean;
    try {
      const now = await ask.quote(found!.site, {
        ref: quote.ref,
        account: quote.account,
        items: quote.items,
        returnUrl: `${found!.home}/pay/${quote.ref}`,
      });
      moved = now.amount !== quote.amount || now.currency !== quote.currency;
    } catch (error) {
      // A website says `stale` for a price it no longer stands by.
      if (!(error instanceof ClientError) || error.code !== 'priceExpired') throw error;
      moved = true;
    }
    if (!moved) continue;
    await scoped(actor, workspace, (tx) =>
      tx.query('update quotes set expires_at=now() where id=$1', [quote.id]),
    );
    throw new ClientError(409, 'priceChanged');
  }
}
