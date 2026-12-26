import { audit, opensFor } from './access.ts';
import { resumeBroadcasts } from './broadcasts.ts';
import { SiteUnavailable } from './connector.ts';
import { scoped, type Transaction } from './db.ts';
import { openIssue, settleIssues } from './issues.ts';
import { enqueue, type Job } from './jobs.ts';
import { mark } from './outbox.ts';
import { decide, type Plan, taskNote, type Verdict, type Workflow } from './outreach-policy.ts';
import { stopOutreach } from './outreach-stop.ts';
import type { Language, WorkflowKind } from './outreach-text.ts';
import { readChanges } from './reconcile.ts';
import { planReminders, reviewReminders } from './reminder-rules.ts';
import { inCharge, notify } from './routing.ts';
import { commerceOf } from './site.ts';
import { byMachine } from './trail.ts';

export type Candidate = {
  conversation_id: string;
  opportunity_id: string | null;
  ref: string | null;
  anchor: string;
  send_key: string;
  at: Date;
};

/**
 * Chats that fit one workflow now: the last word is a person's here, and the customer has said nothing since. `where`
 * narrows them further and may use `c`.
 */
export const candidatesFor = (kind: WorkflowKind, where = 'true') => {
  const fits = {
    unanswered:
      "(d.id is null or d.stage='New') and not exists (select 1 from opportunities e where e.conversation_id=c.id and e.stage<>'New')",
    interested: "d.stage='Interested'",
    'offer-sent': "d.stage='Offer sent' and s.open",
    'awaiting-payment':
      "d.stage='Awaiting payment' and s.open and s.status='awaiting' and s.sent_at is not null and s.opened_at is null",
    'abandoned-checkout':
      "d.stage='Awaiting payment' and s.open and s.status='awaiting' and s.opened_at is not null",
    survey: 'false',
  }[kind];
  const linked = kind === 'awaiting-payment' || kind === 'abandoned-checkout';
  return `select distinct on (coalesce(d.id,c.id)) c.id conversation_id,d.id opportunity_id,${linked ? 's.ref' : 'null::text ref'},
      last.arrival::text anchor,'${kind}:'||coalesce(d.id,c.id)||':'||last.id send_key,
      ${kind === 'abandoned-checkout' ? 'greatest(last.created_at,s.opened_at)' : 'last.created_at'} at
    from conversations c
    join lateral (select m.id,m.created_at,m.arrival from messages m where m.conversation_id=c.id and m.direction='outgoing'
      and not m.automated and not m.imported and m.state is distinct from 'failed' order by m.arrival desc limit 1) last on true
    left join opportunities d on d.conversation_id=c.id ${kind === 'unanswered' ? "and d.stage='New'" : ''}
    left join lateral (select o.ref,o.status,o.sent_at,o.opened_at,q.expires_at>now() open from quotes q join orders o
        on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id) where q.opportunity_id=d.id order by q.created_at desc,q.id limit 1) s on true
    where c.resolved_at is null and not c.imported and ${fits} and ${where}
      and not exists (select 1 from messages m where m.conversation_id=c.id and m.direction='incoming' and m.arrival>last.arrival
        and not ${byMachine('m')})
    order by coalesce(d.id,c.id),d.created_at`;
};

async function planFor(tx: Transaction, workspace: string) {
  // One whose job gave up during a long outage is picked up again here.
  const { rows: stranded } = await tx.query<{ id: string }>(
    `select o.id from outreach o where o.state='scheduled' and o.due_at<now()-interval '10 minutes'
       and not exists (select 1 from jobs j where j.kind='outreach.send' and j.subject=o.id::text and j.failed_at is null) limit 200`,
  );
  for (const { id } of stranded) await enqueue(tx, workspace, 'outreach.send', id);
  await resumeBroadcasts(tx, workspace);
  await planReminders(tx, workspace);
  await reviewReminders(tx, workspace);
  const { rows: workflows } = await tx.query<Workflow & { kind: WorkflowKind }>(
    "select * from outreach_workflows where enabled_at is not null and kind<>'survey'",
  );
  for (const { kind, enabled_at, delay_minutes, channels } of workflows) {
    const { rows } = await tx.query<{ id: string; wait: number }>(
      `insert into outreach (workspace_id,workflow,conversation_id,opportunity_id,ref,anchor,send_key,due_at,first_due_at)
       select $1,$2,f.conversation_id,f.opportunity_id,f.ref,f.anchor::bigint,f.send_key,f.due,f.due from (
         select x.*,x.at+make_interval(mins=>$4) due from (${candidatesFor(kind, '(cardinality($5::uuid[])=0 or c.channel_id=any($5::uuid[]))')}) x
         where x.at>=$3 and not exists (select 1 from outreach o where o.send_key=x.send_key)
           and not exists (select 1 from outreach o join conversations h on h.id=o.conversation_id join conversations k on k.id=x.conversation_id
             where o.workflow='agreed' and o.state='scheduled' and h.contact_id=k.contact_id)
           and (select count(*) from outreach o where coalesce(o.opportunity_id,o.conversation_id)=coalesce(x.opportunity_id,x.conversation_id)
             and o.state='sent' and o.workflow not in ('manual','survey','broadcast','rule','agreed'))
             <(select (outreach_policy->>'perDeal')::int from workspaces where id=$1)
         order by x.at limit 200) f
       on conflict do nothing returning id,greatest(0,extract(epoch from due_at-now()))::int wait`,
      [workspace, kind, enabled_at, delay_minutes, channels],
    );
    for (const { id, wait } of rows) await enqueue(tx, workspace, 'outreach.send', id, wait);
  }
}

let nextRound = 0;
/** Looks for chats that have gone quiet. Planning again changes nothing, because each silence has one key. */
export async function planOutreach(clock = Date.now()) {
  if (clock < nextRound) return;
  nextRound = clock + 60_000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string }>('select workspace_id from outreach_workspaces()'),
  );
  for (const { workspace_id } of rows) {
    try {
      await scoped('', workspace_id, (tx) => planFor(tx, workspace_id));
    } catch (error) {
      console.error('Follow-ups were not planned', (error as { code?: string }).code ?? 'unknown');
    }
  }
}

const planFields = `id,workflow,broadcast_id,test,conversation_id,opportunity_id,ref,anchor::text,text,template,first_due_at,due_at,state,message_id,
  created_by,step_id,purpose,agreed_message_id,case when step_id is not null then substring(send_key from '\\d{4}-\\d{2}-\\d{2}$') end "day"`;
type Held = Plan & {
  id: string;
  due_at: Date;
  state: string;
  message_id: string | null;
  created_by: string | null;
};

/** The deal comes after the chat, as it does when someone replies, so the two can never wait for each other. */
async function lockPlan(tx: Transaction, id: string) {
  const find = (lock = '') => tx.query<Held>(`select ${planFields} from outreach where id=$1 ${lock}`, [id]);
  const seen = (await find()).rows[0];
  if (!seen) return;
  await tx.query('select 1 from conversations where id=$1 for no key update', [seen.conversation_id]);
  await tx.query('select 1 from opportunities where id=$1 for share', [seen.opportunity_id]);
  // Two deals of one customer must not both find room under the daily limit.
  await tx.query(
    'select pg_advisory_xact_lock(hashtextextended(contact_id::text,260001)) from conversations where id=$1',
    [seen.conversation_id],
  );
  return (await find('for update')).rows[0];
}

/** Orders taken by the business's own website are known here only as well as the last time it was asked. */
const soldOnSite = async (tx: Transaction, opportunity: string | null) =>
  !!(
    await tx.query(
      `select 1 from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
       where q.opportunity_id=$1 and q.source_id is not null and o.status='awaiting' limit 1`,
      [opportunity],
    )
  ).rows.length;

/** Asks the website for the newest payments. No answer means nobody may be reminded to pay. */
async function paymentsConfirmed(workspace: string) {
  const commerce = await scoped('', workspace, (tx) => commerceOf(tx, workspace));
  if (!commerce?.site) return false;
  try {
    await readChanges(workspace, commerce.id, commerce.site);
  } catch (error) {
    if (!(error instanceof SiteUnavailable)) throw error;
    await scoped('', workspace, (tx) =>
      openIssue(tx, workspace, {
        kind: 'connection',
        subject: commerce.id,
        code: error.reason.split(':')[0],
      }),
    );
    return false;
  }
  await scoped('', workspace, (tx) => settleIssues(tx, 'connection', commerce.id, 'Working again'));
  return true;
}

/** Decides, asks the website only when a message would really go, then decides again with its answer. */
async function settle(
  workspace: string,
  id: string,
  clock: Date,
  wanted: (plan: Held) => boolean,
  act: (tx: Transaction, plan: Held, verdict: Verdict) => Promise<void>,
) {
  const first = await scoped('', workspace, async (tx) => {
    const plan = await lockPlan(tx, id);
    if (!plan || !wanted(plan)) return 'done';
    const verdict = await decide(tx, plan, clock);
    if (verdict.do === 'send' && (await soldOnSite(tx, plan.opportunity_id))) return 'ask';
    await act(tx, plan, verdict);
    return 'done';
  });
  if (first === 'done') return;
  const finance = await paymentsConfirmed(workspace);
  await scoped('', workspace, async (tx) => {
    const plan = await lockPlan(tx, id);
    if (plan && wanted(plan)) await act(tx, plan, await decide(tx, plan, clock, { finance }));
  });
}

async function wait(
  tx: Transaction,
  workspace: string,
  id: string,
  verdict: Extract<Verdict, { do: 'wait' }>,
) {
  await tx.query(
    `update outreach set due_at=$2,reason=$3,first_due_at=case when $3='dateChanged' then $2 else first_due_at end where id=$1`,
    [id, verdict.until, verdict.reason],
  );
  const seconds = Math.max(1, Math.ceil((verdict.until.getTime() - Date.now()) / 1000));
  await enqueue(tx, workspace, 'outreach.send', id, seconds);
}

/** Hands a follow-up to a person, with the reason written where they will read it. */
async function handOver(tx: Transaction, workspace: string, plan: Held, reason: string, clock: Date) {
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
  const people = await inCharge(tx, plan.conversation_id, [sales_owner, assignee]);
  let task: string | null = null;
  // Nobody would miss a silent chat, but a date that passes unseen is a promise forgotten.
  const promised = plan.workflow === 'rule' || plan.workflow === 'agreed';
  if (promised || (plan.opportunity_id && people[0])) {
    task = crypto.randomUUID();
    await tx.query(
      `insert into tasks (workspace_id,id,opportunity_id,conversation_id,owner_id,due_at,note)
       values ($1,$2,$3,$4,$5,now(),$6)`,
      [
        workspace,
        task,
        deal,
        deal ? null : plan.conversation_id,
        people[0] ?? null,
        await taskNote(tx, plan, reason, clock, locale),
      ],
    );
  } else await notify(tx, workspace, people, 'followup', plan.conversation_id);
  await tx.query(
    `update outreach set state='task',reason=$2,task_id=$3,settled_at=now(),message_id=case when $4::boolean then message_id end where id=$1`,
    // Staff find a refused message in the chat and may send it again.
    [plan.id, reason, task, reason === 'notDelivered'],
  );
}

/** Runs when a follow-up is due. */
export async function sendOutreach({ workspace_id: workspace, subject: id }: Job, clock = new Date()) {
  await settle(
    workspace,
    id,
    clock,
    ({ state, due_at }) => state === 'scheduled' && due_at.getTime() <= clock.getTime() + 1000,
    async (tx, plan, verdict) => {
      if (verdict.do === 'wait') return wait(tx, workspace, id, verdict);
      if (verdict.do === 'stop') await stopOutreach(tx, { id }, verdict.reason);
      else if (verdict.do === 'task') await handOver(tx, workspace, plan, verdict.reason, clock);
      else {
        const message = crypto.randomUUID();
        // Whoever planned it wrote it, so it is reviewed as theirs. It answers nobody and counts for no reply time.
        await tx.query(
          `insert into messages (workspace_id,id,conversation_id,direction,text,automated,state,outreach_id,template,actor)
           values ($1,$2,$3,'outgoing',$4,true,$5,$6,$7,$8)`,
          [
            workspace,
            message,
            plan.conversation_id,
            verdict.text,
            verdict.live ? 'queued' : null,
            id,
            verdict.template,
            ['manual', 'agreed'].includes(plan.workflow) ? plan.created_by : null,
          ],
        );
        await tx.query(
          "update outreach set state='sent',reason=null,message_id=$2,text=$3,settled_at=now() where id=$1",
          [id, message, verdict.text],
        );
        if (verdict.live) await enqueue(tx, workspace, 'message.send', message);
      }
      await audit(tx, workspace, 'system', `outreach.${verdict.do}`, id, {
        reason: 'reason' in verdict ? verdict.reason : undefined,
      });
    },
  );
}

/** Runs when the channel refused a message that staff count on. */
export const missOutreach = ({ workspace_id: workspace, subject: id }: Job, clock = new Date()) =>
  scoped('', workspace, async (tx) => {
    const plan = await lockPlan(tx, id);
    if (plan?.state !== 'sent') return;
    const { rows } = await tx.query("select 1 from messages where id=$1 and state='failed'", [
      plan.message_id,
    ]);
    if (!rows.length) return;
    await handOver(tx, workspace, plan, 'notDelivered', clock);
    await audit(tx, workspace, 'system', 'outreach.task', id, { reason: 'notDelivered' });
  });

/**
 * The last look before a queued follow-up leaves, since a queue can be slow and a customer quick. A message that may
 * not go stays in the chat marked as not sent.
 */
export async function clearToSend(workspace: string, message: string, clock = new Date()) {
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{ outreach_id: string }>('select outreach_id from messages where id=$1', [message]),
  );
  let clear = false;
  await settle(
    workspace,
    rows[0].outreach_id,
    clock,
    ({ message_id }) => message_id === message,
    async (tx, plan, verdict) => {
      clear = verdict.do === 'send';
      if (verdict.do === 'send') return;
      if (verdict.do === 'wait') {
        await tx.query("update outreach set state='scheduled',message_id=null,settled_at=null where id=$1", [
          plan.id,
        ]);
        await wait(tx, workspace, plan.id, verdict);
      } else if (verdict.do === 'task' && plan.state === 'task') return;
      else if (verdict.do === 'task') await handOver(tx, workspace, plan, verdict.reason, clock);
      else
        await tx.query("update outreach set state='stopped',reason=$2,settled_at=now() where id=$1", [
          plan.id,
          verdict.reason,
        ]);
    },
  );
  if (!clear) await mark(workspace, message, 'failed', 'heldBack');
  return clear;
}
