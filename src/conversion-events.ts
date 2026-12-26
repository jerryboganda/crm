import type { Transaction } from './db.ts';
import { enqueue } from './jobs.ts';

export type ConversionState = 'queued' | 'sending' | 'sent' | 'unsure' | 'skipped' | 'failed';
/** Why nothing was told to Meta, or why it is not certain. Each has its sentence on the screen. */
export const conversionReasons = [
  ...['off', 'websiteSends', 'chatOff', 'practice', 'erased', 'refunded', 'tooOld', 'optedOut', 'noConsent'],
  ...['channelNotMeta', 'noMetaVisit', 'clickMissing', 'accountMissing', 'browserMissing', 'nothingToMatch'],
  ...['partialRefund', 'websiteRefund'],
  ...['token', 'permission', 'refused', 'busy', 'unreachable', 'unanswered'],
] as const;

/** What a sales issue about a refusing Meta stands under, so that a new key closes it. */
export const conversionIssue = 'conversions';

export type Settings = {
  dataset: string;
  secret: string;
  on: boolean;
  website: 'crm' | 'website';
  chat: boolean;
  needs_consent: boolean;
  contact_details: boolean;
  test_code: string | null;
  failure: 'token' | 'permission' | null;
  changed_at: Date;
};
export const settingsOf = async (tx: Transaction) =>
  (
    await tx.query<Settings>(
      `select dataset,secret,on_at is not null "on",website,chat,needs_consent,contact_details,test_code,failure,changed_at
       from conversion_settings`,
    )
  ).rows[0] as Settings | undefined;

/**
 * Puts a verified sale in line to be reported. Joins the transaction that made the order paid, and the order can stand
 * here once, so a payment that is reported twice is still one event.
 */
export async function noteSale(tx: Transaction, workspace: string, ref: string) {
  const { rows } = await tx.query<{ id: string }>(
    `insert into conversion_events (workspace_id,id,ref,name,event_id,place,occurred_at,amount,currency)
     select o.workspace_id,x.id,o.ref,'Purchase',${identityOf('x.id')},${placeOf},o.settled_at,q.amount,q.currency
     from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       join conversion_settings s on s.workspace_id=o.workspace_id and s.on_at is not null
       cross join (select gen_random_uuid() id) x
     where o.ref=$1 on conflict do nothing returning id`,
    [ref],
  );
  if (rows[0]) await enqueue(tx, workspace, 'conversion.send', rows[0].id);
}
/** Money that a colleague confirmed was paid in the chat. Everything else was paid on a website, which reports it. */
export const placeOf = `case when o.provider_ref like 'manual:%' then 'chat' else 'website' end`;
/** On a website the order number, which the website's own Pixel can send too. In a chat a number that says nothing. */
export const identityOf = (own: string) =>
  `case when o.provider_ref like 'manual:%' then ${own}::text else o.provider_ref end`;

/**
 * Reports a sale as returned once all of its money has gone back. Meta documents that for sales in a chat only. It is
 * asked again after a sale was reported, because the money can go back while the report is on its way.
 */
export async function noteRefund(tx: Transaction, workspace: string, ref: string) {
  const { rows } = await tx.query<{ id: string; state: ConversionState }>(
    `insert into conversion_events (workspace_id,ref,name,event_id,place,state,reason,occurred_at,amount,currency,settled_at)
     select e.workspace_id,e.ref,'OrderReturned','return-'||e.event_id,e.place,
       case when b.why is null then 'queued' else 'skipped' end,b.why,
       (select max(r.refunded_at) from refunds r where (r.workspace_id,r.ref)=(o.workspace_id,o.ref)),
       o.refunded,e.currency,case when b.why is not null then now() end
     from conversion_events e join orders o on (o.workspace_id,o.ref)=(e.workspace_id,e.ref)
       join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       cross join lateral (select case when e.place='website' then 'websiteRefund'
         when o.refunded<q.amount then 'partialRefund' end why) b
     where e.ref=$1 and e.name='Purchase' and e.state='sent' and o.refunded>0
     on conflict (workspace_id,ref,name) do update set state=excluded.state,reason=excluded.reason,
       occurred_at=excluded.occurred_at,amount=excluded.amount,settled_at=excluded.settled_at
       where conversion_events.state='skipped' and conversion_events.reason in ('partialRefund','websiteRefund')
     returning id,state`,
    [ref],
  );
  if (rows[0]?.state === 'queued') await enqueue(tx, workspace, 'conversion.send', rows[0].id);
}

/** What the website said about the buyer's browser is needed for a day or two at most. */
export const forgetBrowser = (tx: Transaction, by: { event: string } | { order: string }) =>
  'event' in by
    ? tx.query(`update merchant_events set payload=payload-'browser' where event_id=$1`, [by.event])
    : tx.query(
        `update merchant_events set payload=payload-'browser' where payload->>'orderId'=$1 and payload ? 'browser'`,
        [by.order],
      );
