import { audit } from './access.ts';
import type { Transaction } from './db.ts';
import { type Plan, taskNote } from './outreach-policy.ts';
import type { Language } from './outreach-text.ts';
import { dueAt, enabledRules, endDay, final, keyed, liveSteps, subjects } from './reminder-rules.ts';
import { inCharge } from './routing.ts';

export const planFields = `id,workflow,broadcast_id,test,conversation_id,opportunity_id,ref,anchor::text,text,template,first_due_at,due_at,state,message_id,
  created_by,step_id,purpose,agreed_message_id,case when step_id is not null then substring(send_key from '\\d{4}-\\d{2}-\\d{2}$') end "day"`;
export type Held = Plan & {
  id: string;
  due_at: Date;
  state: string;
  message_id: string | null;
  created_by: string | null;
};

/** Hands a follow-up to a person, with the reason written where they will read it. `by` is whoever caused it. */
export async function handOver(
  tx: Transaction,
  workspace: string,
  plan: Held,
  reason: string,
  clock: Date,
  by = 'system',
) {
  const { rows } = await tx.query<{
    sales_owner: string | null;
    assignee: string | null;
    locale: Language;
    open: boolean;
  }>(
    `select d.sales_owner,c.assignee,w.locale,coalesce(d.stage not in ('Paid','Active','Fulfilled','Lost'),false) open
     from conversations c join workspaces w on w.id=c.workspace_id left join opportunities d on d.id=$2 where c.id=$1`,
    [plan.conversation_id, plan.opportunity_id],
  );
  const [{ sales_owner, assignee, locale, open }] = rows;
  // A sale that is done takes no more changes to its tasks, so one about what comes after it hangs on the chat.
  const deal = open ? plan.opportunity_id : null;
  const people = await inCharge(tx, plan.conversation_id, [sales_owner, assignee, plan.created_by]);
  const task = crypto.randomUUID();
  await tx.query(
    `insert into tasks (workspace_id,id,opportunity_id,conversation_id,owner_id,due_at,note)
     values ($1,$2,$3,$4,$5,greatest(now(),$7::timestamptz),$6)`,
    [
      workspace,
      task,
      deal,
      deal ? null : plan.conversation_id,
      people[0] ?? null,
      await taskNote(tx, plan, reason, clock, locale),
      plan.first_due_at,
    ],
  );
  await tx.query(
    `update outreach set state='task',reason=$2,task_id=$3,settled_at=now(),message_id=case when $4::boolean then message_id end where id=$1`,
    // Staff find a refused message in the chat and may send it again.
    [plan.id, reason, task, reason === 'notDelivered'],
  );
  await audit(tx, workspace, by, 'outreach.task', plan.id, { reason });
}

/** A date that somebody changed, with the day it was before. A field of a customer, or the end of one order. */
type Moved = { contact: string; was: string | null } & ({ field: string } | { ref: string });

/**
 * Leaves a task for each step that was still to come and that a new date puts in the past, because nobody would hear of
 * it otherwise. It takes the name of the reminder for that date, so the same date never brings a second one.
 */
export async function leaveMissed(tx: Transaction, workspace: string, given: Moved[]) {
  const moved = given.filter(({ was }) => was);
  if (!moved.length) return;
  const { rows } = await tx.query<Held>(
    `insert into outreach (workspace_id,workflow,step_id,conversation_id,opportunity_id,ref,anchor,send_key,due_at,first_due_at,time_zone)
     select $1,'rule',s.id,x.conversation_id,x.opportunity_id,x.ref,0,${keyed},${dueAt},${dueAt},x.zone
     from (${subjects(enabledRules, "p.id in (select (m->>'contact')::uuid from jsonb_array_elements($2::jsonb) m)")}) x
       join (${liveSteps}) s on s.rule_id=x.rule_id join reminder_rules r on r.id=x.rule_id and r.trigger<>'unpaid'
       join jsonb_to_recordset($2::jsonb) m(contact uuid,field uuid,ref text,was date) on m.contact=x.contact_id
         and m.field is not distinct from r.field_id and m.ref is not distinct from x.ref
     where x.out is null and x.conversation_id is not null and x.day<>m.was and ${dueAt}<=now()
       and ((m.was+s.days+s.at) at time zone x.zone)>now()
     on conflict (workspace_id,send_key) do update set state='scheduled',reason=null,settled_at=null,settled_by=null,
       due_at=excluded.due_at,first_due_at=excluded.first_due_at,conversation_id=excluded.conversation_id,
       opportunity_id=excluded.opportunity_id,time_zone=excluded.time_zone
       where outreach.state='stopped' and outreach.reason not in ${final}
     returning ${planFields}`,
    [workspace, JSON.stringify(moved)],
  );
  for (const plan of rows) await handOver(tx, workspace, plan, 'movedPast', new Date());
}

/** Changes when the access of one order ends, and leaves a task for what that makes too late. */
export async function moveEnd(
  tx: Transaction,
  workspace: string,
  ref: string,
  change: () => Promise<unknown>,
) {
  const { rows } = await tx.query<{ contact: string; was: string | null }>(endDay, [ref]);
  await change();
  await leaveMissed(
    tx,
    workspace,
    rows.map((end) => ({ ...end, ref })),
  );
}
