import { scoped, type Transaction } from '../db.ts';
import type { SiteOffer } from '../connector.ts';
import { offersNow } from '../offers.ts';
import {
  attributesInUse,
  type Details,
  noDetails,
  type ProductAttribute,
  siteDetails,
} from '../product-attributes.ts';
import { factsOf, lastsText } from '../recommend.ts';
import { commerceOf } from '../site.ts';
import { answersAt } from './answers.ts';

/** One fact a reply can be compared with, as it stood when the reply was sent. */
export type Evidence = {
  id: string;
  kind: 'offer' | 'quote' | 'answer' | 'link';
  title: string;
  /** When it was approved, read or prepared. */
  at: string;
  /** Prices this fact makes true. The first is the price itself. */
  amounts: number[];
  currency: string | null;
  usual: number | null;
  until: string | null;
  /** Why it must not be offered: its date has passed, a newer price replaced it, or this customer may not have it. */
  over: 'ended' | 'replaced' | 'notEligible' | null;
  body: string;
  /** The record behind it, and which version of it. The examples that measure a service have none. */
  source?: { id: string; version?: number };
};

/** A website's answer counts for a reply sent this close to it. */
const nearMinutes = 15;

type Priced = Details & {
  product: string;
  name: string;
  amount: number;
  currency: string;
  price_until: string | null;
  inclusions: string[];
  seen_at: string;
  current: boolean;
  active: boolean;
  version: number;
};

const terms = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join('. ');

const saidOf = (attributes: ProductAttribute[], item: Details) => [
  ...factsOf(attributes, item.attributes, 'en').map(({ name, text }) => `${name}: ${text}`),
  item.valid_for && `Lasts: ${lastsText(item.valid_for, 'en')}`,
  ...[...new Set([item.link_en, item.link_ar])].map((link) => link && `Approved link: ${link}`),
];
/** Leaves out an older price that is the same as one already listed, since only a detail beside it changed. */
function withoutRepeats() {
  const seen = new Set<string>();
  return ({ title, amounts, currency, over }: Omit<Evidence, 'id'>) => {
    const key = `${title}|${amounts[0]}|${currency}`;
    return over === 'replaced' && seen.has(key) ? false : !!seen.add(key);
  };
}

/** Every price and approved answer in force at `at`, and recent prices that no longer were. */
export async function evidenceAt(workspace: string, conversation: string, at: string) {
  const site = await scoped('', workspace, async (tx) => !!(await commerceOf(tx, workspace))?.site);
  if (site && Date.now() - Date.parse(at) < nearMinutes * 60_000)
    await offersNow(workspace, conversation).catch(() => {});
  return scoped('', workspace, async (tx) => {
    const offers = site ? await readings(tx, conversation, at) : await catalogue(tx, at);
    const facts = [
      ...(offers ?? []),
      ...(await quotesAt(tx, conversation, at)),
      ...(await answersAt(tx, at)).map((answer): Omit<Evidence, 'id'> => ({
        kind: 'answer',
        title: answer.title,
        at: new Date(answer.approved_at).toISOString(),
        amounts: [],
        currency: null,
        usual: null,
        until: answer.valid_until && new Date(answer.valid_until).toISOString(),
        over: null,
        body: answer.body,
        source: { id: answer.id, version: answer.version },
      })),
    ];
    return {
      facts: facts.map((fact, index): Evidence => ({ ...fact, id: `E${index + 1}` })),
      /** False when nobody can say what the prices were at that moment. */
      pricesKnown: offers !== null,
    };
  });
}

async function catalogue(tx: Transaction, at: string) {
  const { rows } = await tx.query<Priced>(
    `select v.product_id product,v.name,v.amount,v.currency,v.price_until,v.inclusions,v.seen_at,v.active,v.version,
       v.attributes,v.valid_for,v.link_en,v.link_ar,
       v.seen_at=max(v.seen_at) over (partition by v.product_id) "current"
     from product_versions v join products p on (p.workspace_id,p.id)=(v.workspace_id,v.product_id)
     where p.source_id is null and v.seen_at<=$1 and (v.seen_at>$1::timestamptz-interval '180 days' or not exists (
       select 1 from product_versions n where n.product_id=v.product_id and n.seen_at>v.seen_at and n.seen_at<=$1))
     order by "current" desc,v.seen_at desc limit 600`,
    [at],
  );
  const attributes = await attributesInUse(tx);
  const facts = rows.flatMap((row): Omit<Evidence, 'id'>[] => {
    const ended = !!row.price_until && Date.parse(row.price_until) <= Date.parse(at);
    if (row.current && !row.active) return [];
    return [
      {
        kind: 'offer',
        title: row.name,
        at: new Date(row.seen_at).toISOString(),
        amounts: [row.amount],
        currency: row.currency,
        usual: null,
        until: row.price_until && new Date(row.price_until).toISOString(),
        over: !row.current ? 'replaced' : ended ? 'ended' : null,
        body: terms([
          row.inclusions.length > 0 && `Includes: ${row.inclusions.join(', ')}`,
          ...saidOf(attributes, row),
        ]),
        source: { id: row.product, version: row.version },
      },
    ];
  });
  return facts.filter(withoutRepeats());
}

async function readings(tx: Transaction, conversation: string, at: string) {
  // What an account saw last before the reply is what the reply had to say. An answer from after it counts only for an
  // account that nobody had asked about before.
  const { rows } = await tx.query<{ id: string; offers: SiteOffer[]; read_at: string; current: boolean }>(
    `select id,offers,read_at,near and place=1 "current" from (
       select r.*,row_number() over (partition by account_id
           order by near desc,read_at<=$2::timestamptz desc,abs(extract(epoch from read_at-$2::timestamptz))) place
         from (select id,account_id,offers,read_at,same_until>=$2::timestamptz-make_interval(mins=>${nearMinutes}) near
           from offer_readings where conversation_id=$1 and read_at<=$2::timestamptz+make_interval(mins=>${nearMinutes})) r) r
     where near and place=1 or read_at<=$2::timestamptz
     order by "current" desc,abs(extract(epoch from read_at-$2::timestamptz)) limit 10`,
    [conversation, at],
  );
  if (!rows[0]?.current) return null;
  const attributes = await attributesInUse(tx);
  // What staff filled in where the website says nothing, as it stood then.
  const { rows: here } = await tx.query<Details & { sku: string }>(
    `select distinct on (p.sku) p.sku,v.attributes,v.valid_for,v.link_en,v.link_ar
     from products p join product_versions v on (v.workspace_id,v.product_id)=(p.workspace_id,p.id)
     where p.source_id is not null and v.seen_at<=$1 order by p.sku,v.seen_at desc`,
    [at],
  );
  const held = new Map(here.map(({ sku, ...details }) => [sku, details]));
  const said = (row: (typeof rows)[number], current: boolean) =>
    row.offers.map((item): Omit<Evidence, 'id'> => ({
      kind: 'offer',
      title: item.name,
      at: new Date(row.read_at).toISOString(),
      amounts: [item.amount],
      currency: item.currency,
      usual: item.regularAmount ?? null,
      until: item.validUntil ?? null,
      over: !current
        ? 'replaced'
        : !item.eligible
          ? 'notEligible'
          : item.validUntil && Date.parse(item.validUntil) <= Date.parse(at)
            ? 'ended'
            : null,
      body: terms([
        item.inclusions.length > 0 && `Includes: ${item.inclusions.join(', ')}`,
        item.region && `For customers in: ${item.region}`,
        ...saidOf(attributes, siteDetails(attributes, held.get(item.id) ?? noDetails, item).details),
        !item.eligible && `This customer cannot buy it: ${item.reason ?? 'the website refuses it'}`,
      ]),
      source: { id: row.id },
    }));
  // One customer can have two accounts with a price each, and then both prices are true.
  return rows.flatMap((row) => said(row, row.current)).filter(withoutRepeats());
}

async function quotesAt(tx: Transaction, conversation: string, at: string) {
  const { rows } = await tx.query<{
    id: string;
    name: string;
    amount: number;
    currency: string;
    delivery_amount: number;
    regular_amount: number | null;
    region: string | null;
    inclusions: string[];
    created_at: string;
    expires_at: string;
    units: number[];
    refunds: number[];
    paid: boolean;
  }>(
    `select q.id,q.name,q.amount,q.currency,q.delivery_amount,q.regular_amount,q.region,q.inclusions,q.created_at,q.expires_at,
       coalesce((select array_agg(l.unit_amount) from quote_lines l where l.quote_id=q.id and l.unit_amount is not null),'{}') units,
       coalesce((select array_agg(r.amount) from refunds r where r.ref=o.ref and r.refunded_at<=$2),'{}') refunds,
       coalesce(o.settled_at<=$2,false) paid
     from quotes q join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
       left join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
     where p.conversation_id=$1 and q.created_at<=$2 order by q.created_at desc,q.id limit 10`,
    [conversation, at],
  );
  return rows.map((row): Omit<Evidence, 'id'> => ({
    kind: 'quote',
    title: row.name,
    at: new Date(row.created_at).toISOString(),
    amounts: [
      row.amount,
      ...row.units,
      ...row.refunds,
      ...(row.delivery_amount ? [row.delivery_amount, row.amount - row.delivery_amount] : []),
    ],
    currency: row.currency,
    usual: row.regular_amount,
    until: new Date(row.expires_at).toISOString(),
    // What the customer already paid stays true to say after the offer itself has ended.
    over: !row.paid && Date.parse(row.expires_at) <= Date.parse(at) ? 'ended' : null,
    body: terms([
      row.paid && 'Already paid',
      row.inclusions.length > 0 && `Includes: ${row.inclusions.join(', ')}`,
      row.region && `For customers in: ${row.region}`,
    ]),
    source: { id: row.id },
  }));
}
