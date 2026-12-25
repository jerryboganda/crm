import { isProduction } from './config.ts';
import { checkoutRef } from './connector.ts';
import { scoped, type Transaction } from './db.ts';
import { currencyDigits } from './money.ts';
import { commerceOf } from './site.ts';
import { campaignTags } from './touches.ts';

export type PayPage = {
  business: { id: string; name: string; locale: 'en' | 'ar'; accent: string | null; logo_id: string | null };
  state: 'open' | 'expired' | 'closed' | 'paid' | 'done' | 'refunded';
  /** False when this business takes payment some other way and tells the customer in the chat. */
  online: boolean;
  completion: 'Active' | 'Fulfilled';
  /** Something has to be carried to the customer, so the page speaks of delivery and not of access. */
  delivers: boolean;
  lines: { name: string; quantity: number; unit_amount: number | null }[];
  delivery: number;
  amount: number;
  currency: string;
  expires_at: string;
  /** The customer has been to the payment page, so a payment may be on its way. */
  opened: boolean;
  zone: string;
  dispatched_at: string | null;
  carrier: string | null;
  tracking: string | null;
  demo: boolean;
};

type Row = Omit<PayPage, 'business' | 'state' | 'online' | 'demo'> &
  PayPage['business'] & {
    status: string;
    stage: string;
    expired: boolean;
    refunded: number;
    checkout_url: string | null;
  };

async function find<T>(ref: string, use: (tx: Transaction, workspace: string, row: Row) => Promise<T>) {
  if (!checkoutRef.safeParse(ref).success) return null;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ id: string | null }>('select checkout_workspace($1) id', [ref]),
  );
  const workspace = rows[0]?.id;
  if (!workspace) return null;
  return scoped('', workspace, async (tx) => {
    // An offer nobody has sent yet is a draft, so its page does not exist for anyone.
    const found = await tx.query<Row>(
      `select w.id,w.name,w.locale,w.accent,w.logo_id,w.time_zone zone,w.completion_stage completion,o.status,p.stage,
         o.refunded,q.amount,q.currency,q.delivery_amount delivery,q.expires_at,q.expires_at<=now() expired,
         o.opened_at is not null opened,
         exists (select 1 from quote_lines l where l.quote_id=q.id and l.needs_dispatch) delivers,q.checkout_url,
         o.dispatched_at,o.carrier,o.tracking,
         (select json_agg(json_build_object('name',l.name,'quantity',l.quantity,'unit_amount',l.unit_amount)
           order by l.position) from quote_lines l where l.quote_id=q.id) lines
       from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
       join workspaces w on w.id=o.workspace_id where o.ref=$1 and o.sent_at is not null`,
      [ref],
    );
    return found.rows[0] ? use(tx, workspace, found.rows[0]) : null;
  });
}

const stateOf = (row: Row): PayPage['state'] =>
  row.refunded >= row.amount
    ? 'refunded'
    : row.status !== 'awaiting'
      ? row.status === 'paid'
        ? 'paid'
        : 'done'
      : ['Lost', 'Paid', 'Active', 'Fulfilled'].includes(row.stage)
        ? 'closed'
        : row.expired
          ? 'expired'
          : 'open';

/** The page a customer opens from the chat. It names the offer and the business, never the customer. */
export const readPayPage = (ref: string) =>
  find(ref, async (tx, workspace, row): Promise<PayPage> => {
    const { id, name, locale, accent, logo_id } = row;
    return {
      business: { id, name, locale, accent, logo_id },
      state: stateOf(row),
      online: !!(row.checkout_url ?? (await commerceOf(tx, workspace))?.paymentLink),
      completion: row.completion,
      delivers: row.delivers,
      lines: row.lines,
      delivery: row.delivery,
      amount: row.amount,
      currency: row.currency,
      expires_at: row.expires_at,
      opened: row.opened,
      zone: row.zone,
      dispatched_at: row.dispatched_at,
      carrier: row.carrier,
      tracking: row.tracking,
      demo: !isProduction(),
    };
  });

/** Notes that the customer went to pay, and where. Link previews never get this far, so they are not counted. */
export const startPayment = (ref: string, query = '') =>
  find(ref, async (tx, workspace, row) => {
    if (stateOf(row) !== 'open') return null;
    const link = (await commerceOf(tx, workspace))?.paymentLink;
    const digits = currencyDigits(row.currency);
    const address =
      row.checkout_url ??
      link?.replace('{ref}', ref).replaceAll('{amount}', (row.amount / 10 ** digits).toFixed(digits));
    if (!address) return null;
    await tx.query('update orders set opened_at=coalesce(opened_at,now()) where ref=$1', [ref]);
    const given = campaignTags(query);
    if (!given.size) return address;
    // The tags the customer arrived with go on to the website, except where its own link already says otherwise.
    const onward = new URL(address);
    for (const [name, value] of given)
      if (!onward.searchParams.has(name)) onward.searchParams.set(name, value);
    return onward.href;
  });
