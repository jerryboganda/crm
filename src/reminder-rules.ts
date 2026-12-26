import type { Transaction } from './db.ts';
import { enqueue } from './jobs.ts';

/** Only what comes up soon is planned. The rest follows once its time is this near. */
const aheadDays = 30;

/**
 * Whether this customer paid for something after `since`. A payment written down by hand can carry an older date, so the
 * moment it was approved counts too.
 */
export const paidSince = (contact: string, since: string) => `exists (select 1 from orders po
  join quotes pq on (pq.workspace_id,pq.id)=(po.workspace_id,po.quote_id)
  join opportunities pd on (pd.workspace_id,pd.id)=(pq.workspace_id,pq.opportunity_id)
  join conversations pc on (pc.workspace_id,pc.id)=(pd.workspace_id,pd.conversation_id)
  where pc.contact_id=${contact} and po.status<>'awaiting' and po.refunded<pq.amount and greatest(po.settled_at,(select max(y.reviewed_at)
    from manual_payments y where y.ref=po.ref and y.state='approved'))>${since})`;
const optedOut = (
  contact: string,
) => `exists (select 1 from conversations a where a.contact_id=${contact} and (
  select e.status from conversation_consent_events e where e.conversation_id=a.id and e.purpose='sales-followup'
  order by e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc,e.id desc limit 1)='opt-out')`;
/** The end that counts. A website that reports the end a little after the agreed moment does not move it. */
const endOf = (
  order: string,
) => `case when ${order}.access_until is null or ${order}.access_ended_at<${order}.access_until-interval '2 days'
  then ${order}.access_ended_at else ${order}.access_until end`;
/** Another purchase that carries on where this one ends. A top-up without an end of its own does not. */
const renewed = `exists (select 1 from orders n join quotes nq on (nq.workspace_id,nq.id)=(n.workspace_id,n.quote_id)
  join opportunities nd on (nd.workspace_id,nd.id)=(nq.workspace_id,nq.opportunity_id)
  join conversations nc on (nc.workspace_id,nc.id)=(nd.workspace_id,nd.conversation_id)
  where nc.contact_id=p.id and n.ref<>o.ref and n.status<>'awaiting' and n.refunded<nq.amount and n.settled_at>o.settled_at
    and (nd.id=d.id or n.parent_ref=o.ref or exists (select 1 from quote_lines nl join quote_lines ol on ol.product_id=nl.product_id
      where nl.quote_id=n.quote_id and ol.quote_id=o.quote_id))
    and case when ${endOf('n')} is null then nq.kind<>'top_up' else ${endOf('n')}>${endOf('o')} end)`;

/** The columns a rule needs here, from the table or from JSON that nobody saved yet. */
export const enabledRules =
  'select id,trigger,field_id,until_paid,channels from reminder_rules where enabled_at is not null';
export const liveSteps = 'select id,rule_id,days,at from reminder_steps where removed_at is null';

/** Since when the date is known. Joining two profiles copies it, and the copy is no newer than what it came from. */
const writtenAt = `least(v.updated_at,(select min(b.updated_at) from contact_field_values b join contacts m on m.id=b.contact_id
  where m.merged_into=p.id and (b.field_id,b.date_value)=(v.field_id,v.date_value)))`;

const allowed = 'cardinality(r.channels)=0 or c.channel_id=any(r.channels)';
const person = `p.merged_into is null and p.erased_at is null`;
const ofOrder = `orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
  join opportunities d on (d.workspace_id,d.id)=(q.workspace_id,q.opportunity_id)
  join conversations c on (c.workspace_id,c.id)=(d.workspace_id,d.conversation_id)
  join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id) join workspaces w on w.id=p.workspace_id`;

/**
 * Every customer a rule speaks about: the day it counts from, the chat it would use, and in `out` why it leaves them
 * alone. `basis` names what the day belongs to, so a day that changes and changes back is the same one again. `who`
 * narrows the customers and may use `p`.
 */
export const subjects = (rules: string, who = 'true') => `
  select r.id rule_id,p.id contact_id,null::uuid opportunity_id,null::text ref,v.date_value::text basis,v.date_value "day",
    coalesce(p.time_zone,w.time_zone) "zone",(select c.id from conversations c where c.contact_id=p.id and c.erased_at is null and (${allowed})
      order by exists (select 1 from channels h where h.id=c.channel_id and h.archived_at is null) desc,
        (select max(m.created_at) from messages m where m.conversation_id=c.id) desc nulls last,c.id limit 1) conversation_id,
    case when ${optedOut('p.id')} then 'optedOut' when r.until_paid and ${paidSince('p.id', writtenAt)} then 'paid' end "out"
  from (${rules}) r join custom_fields f on f.id=r.field_id and f.archived_at is null
    join contact_field_values v on v.field_id=f.id and v.date_value is not null
    join contacts p on p.id=v.contact_id join workspaces w on w.id=p.workspace_id
  where r.trigger='date' and ${person} and ${who}
  union all
  select r.id,p.id,d.id,o.ref,o.ref||':'||((${endOf('o')}) at time zone w.time_zone)::date,((${endOf('o')}) at time zone w.time_zone)::date,
    coalesce(p.time_zone,w.time_zone),case when ${allowed} then c.id end,
    case when ${optedOut('p.id')} then 'optedOut' when o.refunded>=q.amount then 'refunded' when ${renewed} then 'renewed' end
  from (${rules}) r cross join ${ofOrder}
  where r.trigger='access-end' and o.status<>'awaiting' and (${endOf('o')}) is not null and ${person} and ${who}
  union all
  select r.id,p.id,d.id,o.ref,o.ref,(o.sent_at at time zone w.time_zone)::date,
    coalesce(p.time_zone,w.time_zone),case when ${allowed} then c.id end,
    case when o.status<>'awaiting' then 'paid' when d.stage='Lost' then 'closed' when ${optedOut('p.id')} then 'optedOut'
      when exists (select 1 from quotes later join orders lo on (lo.workspace_id,lo.quote_id)=(later.workspace_id,later.id)
        where later.opportunity_id=d.id and lo.sent_at is not null and (later.created_at,later.id)>(q.created_at,q.id)) then 'newerOffer' end
  from (${rules}) r cross join ${ofOrder}
  where r.trigger='unpaid' and o.sent_at>now()-interval '400 days' and ${person} and ${who}`;

/** The customer of the order $1 and the last day of its access, as a rule counts it. */
export const endDay = `select c.contact_id contact,((${endOf('o')}) at time zone w.time_zone)::date::text was
  from ${ofOrder} where o.ref=$1`;

/** When a step comes round, on the clock of the customer. */
export const dueAt = '((x.day+s.days+s.at) at time zone x.zone)';
export const keyed = "'rule:'||s.id||':'||x.contact_id||':'||x.basis";
/** The customer a planned reminder was made for. An erased one has lost it. */
const madeFor = "case when o.send_key like 'rule:%' then split_part(o.send_key,':',3)::uuid end";

/** A person took this one away, so it stays away. Everything else may come back when its reason has gone. */
export const final = "('cancelled','erased')";
/** Why this very reminder does not come again, or null. */
export const doneWith = `(select case when e.reason in ${final} then e.reason else 'alreadySent' end from outreach e
  where e.send_key=${keyed} and (e.state in ('sent','task') or (e.state='stopped' and e.reason in ${final})))`;

/**
 * Plans the reminders that come up soon. The same step for the same date has one name, so nobody gets it twice, and one
 * that was withdrawn comes back when the date does.
 */
export async function planReminders(tx: Transaction, workspace: string, contacts?: string[]) {
  const who = contacts ? 'p.id=any($2::uuid[])' : 'true';
  const { rows } = await tx.query<{ id: string; wait: number }>(
    `insert into outreach (workspace_id,workflow,step_id,conversation_id,opportunity_id,ref,anchor,send_key,due_at,first_due_at,time_zone)
     select $1,'rule',f.step_id,f.conversation_id,f.opportunity_id,f.ref,0,f.send_key,f.due,f.due,f.zone from (
       select s.id step_id,x.conversation_id,x.opportunity_id,x.ref,${keyed} send_key,${dueAt} due,x.zone
       from (${subjects(enabledRules, who)}) x join (${liveSteps}) s on s.rule_id=x.rule_id
       where x.day between current_date-s.days-2 and current_date-s.days+${aheadDays + 2} and x.out is null and x.conversation_id is not null
         and ${dueAt}>now() and ${dueAt}<now()+interval '${aheadDays} days'
         and not exists (select 1 from outreach e where e.send_key=${keyed} and (e.state<>'stopped' or e.reason in ${final}))
       order by due limit 500) f
     on conflict (workspace_id,send_key) do update set state='scheduled',reason=null,settled_at=null,settled_by=null,
       due_at=excluded.due_at,first_due_at=excluded.first_due_at,conversation_id=excluded.conversation_id,
       opportunity_id=excluded.opportunity_id,time_zone=excluded.time_zone
       where outreach.state='stopped' and outreach.reason not in ${final}
     returning id,greatest(0,ceil(extract(epoch from due_at-now())))::int wait`,
    contacts ? [workspace, contacts] : [workspace],
  );
  for (const { id, wait } of rows) await enqueue(tx, workspace, 'outreach.send', id, wait);
}

/** The planned reminders in `where` whose date is no longer what it was, with the new time or the reason. */
const drifted = (where: string) => `
  select o.id,x.due,case when x.out is not null then x.out
      when r.enabled_at is null or s.removed_at is not null then 'turnedOff'
      when p.merged_into is not null then 'merged'
      when x.send_key is not null then case when x.due<=now() then 'movedPast' end
      when r.trigger='date' then case when exists (select 1 from contact_field_values v join custom_fields f on f.id=v.field_id
        where v.contact_id=p.id and v.field_id=r.field_id and v.date_value is not null and f.archived_at is null) then 'dateChanged' else 'dateRemoved' end
      when r.trigger='access-end' then case when exists (select 1 from orders z where z.ref=o.ref and (${endOf('z')}) is not null)
        then 'dateChanged' else 'dateRemoved' end
      else 'newerOffer' end reason
  from outreach o join reminder_steps s on s.id=o.step_id join reminder_rules r on r.id=s.rule_id
    join contacts p on p.id=${madeFor}
    left join (select ${keyed} send_key,${dueAt} due,x.out from (${subjects(
      enabledRules,
      `p.id in (select ${madeFor} from outreach o where o.workflow='rule' and ${where})`,
    )}) x join (${liveSteps}) s on s.rule_id=x.rule_id) x on x.send_key=o.send_key
  where o.workflow='rule' and ${where} and (x.send_key is null or x.out is not null or x.due<>o.first_due_at)`;
type Drift = { id: string; due: Date | null; reason: string | null };

/** What the records say now about one reminder that is about to go. Nothing when all is as it was planned. */
export const driftOf = async (tx: Transaction, id: string) =>
  (await tx.query<Drift>(drifted('o.id=$1'), [id])).rows[0] as Drift | undefined;

/**
 * Moves or withdraws what no longer fits. One that is being sent at this moment is left alone, because the send looks
 * again for itself.
 */
export async function reviewReminders(tx: Transaction, workspace: string, contacts?: string[]) {
  const { rows } = await tx.query<Drift>(
    `${drifted(`o.state='scheduled'${contacts ? ' and o.conversation_id in (select id from conversations where contact_id=any($1::uuid[]))' : ''}`)}
     for update of o skip locked`,
    contacts ? [contacts] : [],
  );
  // One whose hour has passed on a new clock goes at once, and the check before the send leaves it to a person.
  const missed = rows.filter(({ reason }) => reason === 'movedPast');
  for (const { id } of missed) {
    await tx.query('update outreach set due_at=now() where id=$1', [id]);
    await enqueue(tx, workspace, 'outreach.send', id);
  }
  const gone = rows.filter(({ reason }) => reason && reason !== 'movedPast');
  await tx.query(
    `update outreach o set state='stopped',reason=x.reason,settled_at=now(),settled_by=null
     from unnest($1::uuid[],$2::text[]) x(id,reason) where o.id=x.id`,
    [gone.map(({ id }) => id), gone.map(({ reason }) => reason)],
  );
  for (const { id, due } of rows.filter(({ reason }) => !reason)) {
    await tx.query('update outreach set due_at=$2,first_due_at=$2,reason=null where id=$1', [id, due]);
    const wait = Math.max(0, Math.ceil((due!.getTime() - Date.now()) / 1000));
    await enqueue(tx, workspace, 'outreach.send', id, wait);
  }
}

/** Both, after something changed about these customers. */
export async function followDates(tx: Transaction, workspace: string, contacts: string[]) {
  await planReminders(tx, workspace, contacts);
  await reviewReminders(tx, workspace, contacts);
}

/** After a payment or a new end of access. The planner adds what is new within a minute. */
export async function reviewDeal(tx: Transaction, workspace: string, conversation: string) {
  const { rows } = await tx.query<{ contact_id: string }>(
    'select contact_id from conversations where id=$1',
    [conversation],
  );
  if (rows[0]) await reviewReminders(tx, workspace, [rows[0].contact_id]);
}
