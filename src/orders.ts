import { randomBytes } from 'node:crypto';
import { audit } from './access.ts';
import { closeLateCase, holdChat, openLateCase } from './case-hold.ts';
import { closeClaim, releasePurchases } from './claims.ts';
import { noteSale } from './conversion-events.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { openIssue } from './issues.ts';
import { enqueue, type Job } from './jobs.ts';
import { moveEnd } from './outreach-hand.ts';
import { stopPaid } from './outreach-stop.ts';
import { reviewDeal } from './reminder-rules.ts';
import { inCharge, notify } from './routing.ts';

export type SaleKind = 'initial' | 'renewal' | 'top_up';
export type Order = {
  ref: string;
  quote_id: string;
  opportunity_id: string;
  conversation_id: string;
  sales_owner: string | null;
  assignee: string | null;
  status: 'awaiting' | 'paid' | 'fulfilled';
  provider_ref: string | null;
  parent_ref: string | null;
  touch_id: string | null;
  kind: SaleKind;
  name: string;
  amount: number;
  currency: string;
  refunded: number;
  created_at: Date;
  expires_at: Date;
  sent_at: Date | null;
  settled_at: Date | null;
  access_due_at: Date | null;
  dispatched_at: Date | null;
};

export const newRef = () => randomBytes(16).toString('hex');

/** Takes the opportunity before the order, which is the order a reply takes them in too. */
export async function lockOrder(tx: Transaction, ref: string) {
  await tx.query(
    `select p.id from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
     join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
     where o.ref=$1 for update of p`,
    [ref],
  );
  const { rows } = await tx.query<Order>(
    `select o.ref,o.quote_id,q.opportunity_id,p.conversation_id,p.sales_owner,c.assignee,o.status,
       o.provider_ref,o.parent_ref,o.touch_id,q.kind,q.name,q.amount,q.currency,o.refunded,q.created_at,
       q.expires_at,o.sent_at,o.settled_at,o.access_due_at,o.dispatched_at
     from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
     join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
     join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
     where o.ref=$1 for update of o`,
    [ref],
  );
  return rows[0] as Order | undefined;
}

export const orderRefOf = async (tx: Transaction, provider: string) =>
  (await tx.query<{ ref: string }>('select ref from orders where provider_ref=$1', [provider])).rows[0]?.ref;

/** Whoever has the deal, then whoever has the chat, then the people who supervise it. */
const responsible = (tx: Transaction, order: Order) =>
  inCharge(tx, order.conversation_id, [order.sales_owner, order.assignee]);

async function takeStock(tx: Transaction, workspace: string, order: Order) {
  const { rows } = await tx.query<{ id: string; stock: number; quantity: number }>(
    `select p.id,p.stock,l.quantity from products p join (select product_id,sum(quantity)::int quantity
       from quote_lines where quote_id=$1 group by product_id) l on l.product_id=p.id
     where p.stock is not null and p.source_id is null order by p.id for update of p`,
    [order.quote_id],
  );
  for (const { id, stock, quantity } of rows) {
    const taken = Math.min(stock, quantity);
    if (taken) {
      await tx.query('update products set stock=stock-$2 where id=$1', [id, taken]);
      await tx.query(
        "insert into stock_moves (workspace_id,product_id,change,reason,ref) values ($1,$2,$3,'sold',$4)",
        [workspace, id, -taken, order.ref],
      );
    }
    // The buyer has paid, so the sale stands. Someone has to find the item or give the money back.
    if (taken < quantity)
      await openIssue(tx, workspace, {
        kind: 'stock',
        subject: `${order.ref}:${id}`,
        code: 'oversold',
        ref: order.ref,
        owner: order.sales_owner,
      });
  }
}

/** The one place where an order becomes a sale. Whose sale it is does not follow the chat from here on. */
export async function settleOrder(
  tx: Transaction,
  workspace: string,
  order: Order,
  { provider, at, by, accessUntil }: { provider: string; at: Date; by: string; accessUntil?: string },
) {
  const owner = order.sales_owner ?? order.assignee;
  const { rows } = await tx.query<{ minutes: number }>(
    `update orders o set status='paid',settled_at=$2,provider_ref=$3,access_until=coalesce($4,access_until),owner_id=$5,
       access_due_at=greatest(now(),$2::timestamptz)+make_interval(mins=>w.fulfil_minutes)
     from workspaces w where o.ref=$1 and w.id=o.workspace_id returning w.fulfil_minutes minutes`,
    [order.ref, at, provider, accessUntil ?? null, owner],
  );
  await tx.query(
    "update opportunities set stage='Paid' where id=$1 and stage not in ('Active','Fulfilled')",
    [order.opportunity_id],
  );
  await tx.query('update opportunities set sales_owner=$2 where id=$1 and sales_owner is null', [
    order.opportunity_id,
    owner,
  ]);
  const { rows: byHand } = await tx.query<{ reference: string }>(
    "select reference from manual_payments where ref=$1 and state='approved'",
    [order.ref],
  );
  await closeClaim(tx, order, { state: 'verified', reference: byHand[0]?.reference ?? provider }, by);
  await tx.query(
    `update opportunity_losses set recovered_order_ref=$1 where workspace_id=$2 and id=(
      select id from opportunity_losses where workspace_id=$2 and opportunity_id=$3 and lost_at<=$4
      order by lost_at desc,id desc limit 1) and recovered_order_ref is null`,
    [order.ref, workspace, order.opportunity_id, at],
  );
  await tx.query(
    "update tasks set status='cancelled',reason='Payment confirmed',closed_at=now() where opportunity_id=$1 and status='scheduled'",
    [order.opportunity_id],
  );
  // This one takes the customer before their reminders, as everything that holds or releases them does.
  await releasePurchases(tx, workspace, order.conversation_id);
  await stopPaid(tx, { opportunity: order.opportunity_id, conversation: order.conversation_id });
  await reviewDeal(tx, workspace, order.conversation_id);
  await takeStock(tx, workspace, order);
  await noteSale(tx, workspace, order.ref);
  await enqueue(tx, workspace, 'order.check', order.ref, rows[0].minutes * 60);
  await notify(
    tx,
    workspace,
    (await responsible(tx, order)).filter((id) => id !== by),
    'paid',
    order.conversation_id,
  );
  await audit(tx, workspace, by, 'payment', order.ref, {
    before: { status: 'awaiting' },
    after: { status: 'paid', amount: order.amount, currency: order.currency },
  });
}

export async function fulfilOrder(
  tx: Transaction,
  workspace: string,
  order: Order,
  { at, by, accessUntil }: { at: Date; by: string; accessUntil?: string },
) {
  await moveEnd(tx, workspace, order.ref, () =>
    tx.query(
      `update orders set status='fulfilled',fulfilled_at=$2,access_until=coalesce($3,access_until),
         access_ended_at=null where ref=$1`,
      [order.ref, at, accessUntil ?? null],
    ),
  );
  await tx.query(
    `update opportunities set stage=(select completion_stage from workspaces where id=$2)
     where id=$1 and stage<>'Lost'`,
    [order.opportunity_id, workspace],
  );
  await closeLateCase(tx, workspace, order.ref);
  await reviewDeal(tx, workspace, order.conversation_id);
  await audit(tx, workspace, by, 'fulfilment', order.ref, {
    before: { status: order.status },
    after: { status: 'fulfilled' },
  });
}

export async function dispatchOrder(
  tx: Transaction,
  workspace: string,
  order: Order,
  { at, by, carrier, tracking }: { at: Date; by: string; carrier?: string; tracking?: string },
) {
  await tx.query('update orders set dispatched_at=$2,carrier=$3,tracking=$4 where ref=$1', [
    order.ref,
    at,
    carrier ?? null,
    tracking ?? null,
  ]);
  await audit(tx, workspace, by, 'dispatch', order.ref, {
    before: { dispatched: !!order.dispatched_at },
    after: { dispatched: true },
  });
}

/**
 * A sale nobody quoted here: a renewal, a top-up, or a payment a reviewer matched by hand. It joins the original
 * opportunity, so whoever won the customer keeps the credit.
 */
export async function addSale(
  tx: Transaction,
  workspace: string,
  sale: {
    opportunity: string;
    parent?: Order;
    kind: SaleKind;
    amount: number;
    currency: string;
    at: Date;
    items?: { id: string; name?: string; quantity: number }[];
  },
) {
  const { parent, items = [] } = sale;
  const quote = crypto.randomUUID();
  const known = (
    await tx.query<{ id: string; sku: string; name: string }>(
      'select id,sku,name from products where sku=any($1::text[])',
      [items.map(({ id }) => id)],
    )
  ).rows;
  const lines = items.map((item) => {
    const product = known.find(({ sku }) => sku === item.id);
    return { ...item, product: product?.id ?? null, name: product?.name ?? item.name ?? item.id };
  });
  const original = parent
    ? (
        await tx.query<{ name: string; product_id: string | null; sku: string | null }>(
          'select name,product_id,sku from quote_lines where quote_id=$1 order by position limit 1',
          [parent.quote_id],
        )
      ).rows[0]
    : undefined;
  const { rows: deals } = await tx.query<{ name: string; touch_id: string | null }>(
    `select p.name,(select t.id from touches t where t.conversation_id=p.conversation_id
       order by t.occurred_at,t.id limit 1) touch_id from opportunities p where p.id=$1`,
    [sale.opportunity],
  );
  if (!deals[0]) throw new ClientError(404, 'missing');
  const name =
    lines.map((line) => (line.quantity > 1 ? `${line.name} × ${line.quantity}` : line.name)).join(', ') ||
    parent?.name ||
    deals[0].name;
  await tx.query(
    `insert into quotes (workspace_id,id,opportunity_id,name,amount,currency,kind,created_at,expires_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
    [workspace, quote, sale.opportunity, name, sale.amount, sale.currency, sale.kind, sale.at],
  );
  const written = lines.length
    ? lines
    : [{ product: original?.product_id ?? null, id: original?.sku ?? null, name, quantity: 1 }];
  for (const [index, line] of written.entries())
    await tx.query(
      `insert into quote_lines (workspace_id,quote_id,position,product_id,sku,name,unit_amount,quantity)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        workspace,
        quote,
        index + 1,
        line.product,
        line.id,
        line.name,
        written.length === 1 && line.quantity === 1 ? sale.amount : null,
        line.quantity,
      ],
    );
  const ref = newRef();
  await tx.query(
    `insert into orders (workspace_id,ref,quote_id,sent_at,origin,parent_ref,touch_id)
     values ($1,$2,$3,$4,'merchant',$5,$6)`,
    [workspace, ref, quote, sale.at, parent?.ref ?? null, parent?.touch_id ?? deals[0].touch_id],
  );
  return (await lockOrder(tx, ref))!;
}

/** Runs when access or delivery should have happened. Someone who can act is told while the buyer is still patient. */
export async function checkOrder({ workspace_id: workspace, subject: ref }: Job) {
  await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ chat: string }>(
      `select p.conversation_id chat from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
         join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id) where o.ref=$1`,
      [ref],
    );
    // Nobody could work on a case about a customer who was erased.
    if (!rows[0] || !(await holdChat(tx, rows[0].chat))) return;
    const order = await lockOrder(tx, ref);
    if (!order || order.status !== 'paid' || order.refunded >= order.amount) return;
    const people = await responsible(tx, order);
    if (await openLateCase(tx, workspace, order, people[0] ?? null))
      await notify(tx, workspace, people, 'access', order.conversation_id);
  });
}
