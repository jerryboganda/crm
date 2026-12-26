import { z } from 'zod';
import {
  audit,
  auditAll,
  inScope,
  isColleague,
  type Membership,
  opensFor,
  requireConversation,
} from './access.ts';
import { followupInstant } from './calendar.mjs';
import type { Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { allowOpen, requireOpportunity } from './offers.ts';

/** What came of a task that was done. */
export const outcomes = ['reached', 'no_reply', 'handled', 'other'] as const;
export type Outcome = (typeof outcomes)[number];

const person = z.string().min(1).max(100);
export const when = z.union([
  z.iso.datetime(),
  z.iso.datetime({ local: true, precision: -1 }),
  z.enum(['later-today', 'tomorrow']),
]);
const why = z.string().trim().min(1).max(400);
export const taskActions = [
  z
    .object({
      action: z.literal('followup'),
      /** What the task is about: a deal, a chat or a customer. */
      opportunity: uuid.optional(),
      conversation: uuid.optional(),
      contact: uuid.optional(),
      due: when,
      note: z.string().trim().min(1).max(4000),
      /** The task that gets this date, note or person. Without it a new one is made. */
      task: uuid.optional(),
      assignedTo: person.optional(),
      /** Why the date or the person of a task changes. */
      reason: why.optional(),
    })
    .refine(({ opportunity, conversation, contact, task }) => {
      const about = [opportunity, conversation, contact].filter(Boolean).length;
      return about === 1 || (about === 0 && !!task);
    }),
  z.object({ action: z.literal('complete'), task: uuid, outcome: z.enum(outcomes), note: why.optional() }),
  z.object({ action: z.literal('cancel-task'), task: uuid, reason: why }),
  z.object({
    action: z.literal('reassign-tasks'),
    tasks: uuid.array().min(1).max(100),
    to: person,
    reason: why,
  }),
] as const;
export type TaskAction = z.infer<(typeof taskActions)[number]>;
export type Followup = Extract<TaskAction, { action: 'followup' }>;
const handled = new Set(['followup', 'complete', 'cancel-task', 'reassign-tasks']);
export const isTaskAction = (action: { action: string }): action is TaskAction => handled.has(action.action);

/**
 * The chat a task is read in: the one of its deal, its own, or the newest one of its customer that the reader may open.
 * A join from tasks straight to deals hides every task without a deal.
 */
const chatOf = (
  task: string,
  deal: string,
) => `coalesce(${deal}.conversation_id,${task}.conversation_id,(select near.id
  from conversations near where (near.workspace_id,near.contact_id)=(${task}.workspace_id,${task}.contact_id)
    and ${inScope('near')} order by coalesce(near.last_message_at,near.created_at) desc,near.id limit 1))`;
/** Tasks `t` with their deal, when they have one, and their chat in `chats`. */
export const tasksWith = (deal = 'p', chat = 'c', chats = 'conversations') => `tasks t
  left join opportunities ${deal} on (${deal}.workspace_id,${deal}.id)=(t.workspace_id,t.opportunity_id)
  join ${chats} ${chat} on ${chat}.workspace_id=t.workspace_id and ${chat}.id=${chatOf('t', deal)}`;
/** An agent works on their own tasks and on those that nobody has. `agent` is null for whoever sees them all. */
export const forAgent = (agent: string) =>
  `(${agent}::text is null or t.owner_id=${agent}::text or t.owner_id is null)`;

/** The next thing to do about a deal, whoever has to do it. */
export const nextStep = (deal: string, withNote = 'true') => `(select json_build_object('due',t.due_at,
    'note',case when ${withNote} then t.note end,'owner',(select m.name from memberships m
      where (m.workspace_id,m.user_id)=(t.workspace_id,t.owner_id)))
  from tasks t where (t.workspace_id,t.opportunity_id)=(${deal}.workspace_id,${deal}.id) and t.status='scheduled'
  order by t.due_at,t.id limit 1)`;
export type NextStep = { due: string; note: string | null; owner: string | null };

type Held = {
  id: string;
  opportunity_id: string | null;
  conversation_id: string | null;
  contact_id: string | null;
  owner_id: string | null;
  due_at: Date;
  status: string;
};

/** Locks a task that this person may change. An agent changes their own and those that nobody has. */
async function requireTask(tx: Transaction, { role }: Membership, actor: string, id: string) {
  const { rows } = await tx.query<Held>(
    `select t.id,t.opportunity_id,t.conversation_id,t.contact_id,t.owner_id,t.due_at,t.status from ${tasksWith()}
     where t.id=$1 and ${inScope('c')} and ${forAgent('$2')} for update of t`,
    [id, role === 'agent' ? actor : null],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  return rows[0];
}

/** Whether a member `m` can open the chat, or one of the customer's chats, that the task `t` is about. */
const reaches = `exists (select 1 from conversations a where a.workspace_id=t.workspace_id and ${opensFor('m', 'a')}
  and (a.id=coalesce(p.conversation_id,t.conversation_id) or a.contact_id=t.contact_id))`;

/** Who can be given each of these tasks, as far as this person works with them. */
export async function helpersOf(tx: Transaction, tasks: string[]) {
  const { rows } = await tx.query<{ id: string; helpers: string[] }>(
    `select t.id,array(select m.user_id from memberships m where m.workspace_id=t.workspace_id and m.revoked_at is null
         and ${isColleague('m')} and ${reaches} order by m.user_id) helpers
     from tasks t left join opportunities p on (p.workspace_id,p.id)=(t.workspace_id,t.opportunity_id)
     where t.id=any($1::uuid[])`,
    [tasks],
  );
  return new Map(rows.map(({ id, helpers }) => [id, helpers]));
}

type About = Pick<Held, 'opportunity_id' | 'conversation_id' | 'contact_id'>;

/** Only somebody who can open the chat can do anything about its customer. */
async function requireHelper(tx: Transaction, workspace: string, who: string, about: About) {
  const { rows } = await tx.query<{ reaches: boolean }>(
    `select ${reaches} reaches from memberships m cross join (select $1::uuid workspace_id,$3::uuid opportunity_id,$4::uuid conversation_id,
         $5::uuid contact_id) t left join opportunities p on (p.workspace_id,p.id)=(t.workspace_id,t.opportunity_id)
     where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null and m.role<>'finance'
       and ${isColleague('m')} for share of m`,
    [workspace, who, about.opportunity_id, about.conversation_id, about.contact_id],
  );
  if (!rows.length) throw new ClientError(404, 'missing');
  if (!rows[0].reaches) throw new ClientError(409, 'cannotOpen');
}

/** The date a person chose, in the time zone of the business. */
export function dueOf(due: z.infer<typeof when>, zone: string) {
  let at: string;
  try {
    at = followupInstant(due, zone);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new ClientError(400, 'invalidTime');
  }
  return at;
}
const requireAhead = (due: string) => {
  if (Date.parse(due) <= Date.now()) throw new ClientError(400, 'past');
};

export async function addTask(
  tx: Transaction,
  workspace: string,
  { due, note, owner, ...about }: Partial<About> & { due: string; note: string; owner: string | null },
) {
  requireAhead(due);
  const id = crypto.randomUUID();
  await tx.query(
    `insert into tasks (workspace_id,id,opportunity_id,conversation_id,contact_id,owner_id,due_at,note)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      workspace,
      id,
      about.opportunity_id ?? null,
      about.conversation_id ?? null,
      about.contact_id ?? null,
      owner,
      due,
      note,
    ],
  );
  return id;
}

/** Locks what a new task is about, so it cannot close or be erased meanwhile. */
async function requireSubject(tx: Transaction, action: Followup): Promise<About> {
  const { opportunity: opportunity_id = null, conversation: conversation_id = null } = action;
  const contact_id = action.contact ?? null;
  if (opportunity_id) allowOpen((await requireOpportunity(tx, opportunity_id)).stage);
  if (conversation_id) await requireConversation(tx, conversation_id);
  const { rows } = await tx.query(
    `select 1 from contacts n where n.erased_at is null and (n.id=$1 or n.id=(select contact_id from conversations where id=$2))
       and exists (select 1 from conversations c where (c.workspace_id,c.contact_id)=(n.workspace_id,n.id) and ${inScope('c')})
     for key share of n`,
    [contact_id, conversation_id],
  );
  if (!opportunity_id && !rows.length) throw new ClientError(404, 'missing');
  return { opportunity_id, conversation_id, contact_id };
}

const sameMinute = (one: Date, other: string) =>
  Math.floor(one.getTime() / 60_000) === Math.floor(Date.parse(other) / 60_000);

async function planTask(tx: Transaction, member: Membership, actor: string, action: Followup) {
  const { id: workspace, role } = member;
  if (action.assignedTo && action.assignedTo !== actor && role === 'agent')
    throw new ClientError(403, 'denied');
  const due = dueOf(action.due, member.time_zone);
  if (!action.task) {
    const about = await requireSubject(tx, action);
    const owner = action.assignedTo ?? actor;
    if (owner !== actor) await requireHelper(tx, workspace, owner, about);
    const id = await addTask(tx, workspace, { ...about, due, note: action.note, owner });
    await audit(tx, workspace, actor, 'followup', id);
    return { id };
  }
  // The deal first, as everything does that closes a deal with its tasks, or the two would wait for each other.
  const { rows: about } = await tx.query<{ opportunity_id: string | null }>(
    'select opportunity_id from tasks where id=$1',
    [action.task],
  );
  const deal = about[0]?.opportunity_id && (await requireOpportunity(tx, about[0].opportunity_id));
  const task = await requireTask(tx, member, actor, action.task);
  if (deal) allowOpen(deal.stage);
  const other = (asked: string | undefined, has: string | null) => asked !== undefined && asked !== has;
  if (
    task.status !== 'scheduled' ||
    other(action.opportunity, task.opportunity_id) ||
    other(action.conversation, task.conversation_id) ||
    other(action.contact, task.contact_id)
  )
    throw new ClientError(404, 'missing');
  // Whoever plans a task that nobody has takes it on.
  const owner = action.assignedTo ?? task.owner_id ?? (role === 'agent' ? actor : null);
  if (owner && owner !== task.owner_id && owner !== actor) await requireHelper(tx, workspace, owner, task);
  const before = { due: task.due_at.toISOString(), owner: task.owner_id };
  const after = { due: sameMinute(task.due_at, due) ? before.due : due, owner };
  const changed = after.due !== before.due || after.owner !== before.owner;
  if (after.due !== before.due) requireAhead(after.due);
  if (changed && !action.reason) throw new ClientError(400, 'invalid');
  if (changed)
    await tx.query(
      `insert into task_changes (workspace_id,task_id,actor,old_due_at,new_due_at,old_owner,new_owner,reason)
       select workspace_id,id,$2,due_at,case when $3::boolean then due_at else $4::timestamptz end,owner_id,$5,$6 from tasks where id=$1`,
      [task.id, actor, after.due === before.due, after.due, after.owner, action.reason],
    );
  await tx.query(
    `update tasks set due_at=case when $3::boolean then due_at else $2::timestamptz end,note=$4,owner_id=$5 where id=$1`,
    [task.id, after.due, after.due === before.due, action.note, after.owner],
  );
  await audit(tx, workspace, actor, 'task.rescheduled', task.id, { before, after });
  return { id: task.id };
}

/** Ends a task, as done or as no longer needed. */
async function closeTask(
  tx: Transaction,
  member: Membership,
  actor: string,
  action: Extract<TaskAction, { action: 'complete' | 'cancel-task' }>,
) {
  const task = await requireTask(tx, member, actor, action.task);
  if (task.status !== 'scheduled') throw new ClientError(409, 'taskClosed');
  const done = action.action === 'complete';
  await tx.query(
    `update tasks set status=$2,outcome=$3,outcome_note=$4,reason=$5,closed_at=now(),closed_by=$6,
       owner_id=case when $2='done' then coalesce(owner_id,$6) else owner_id end where id=$1`,
    done
      ? [task.id, 'done', action.outcome, action.note ?? null, null, actor]
      : [task.id, 'cancelled', null, null, action.reason, actor],
  );
  // What was written about the customer stays with the task, and is emptied with it.
  await audit(
    tx,
    member.id,
    actor,
    done ? 'task.completed' : 'task.cancelled',
    task.id,
    done ? { after: { outcome: action.outcome } } : null,
  );
  return { id: task.id };
}

/** Gives tasks to one person, or to nobody, keeps their dates and writes down who had them. */
async function handTasks(
  tx: Transaction,
  workspace: string,
  actor: string,
  { tasks, to, reason, as }: { tasks: string[]; to: string | null; reason: string | null; as: string },
) {
  const { rows } = await tx.query<{ id: string; had: string | null }>(
    `insert into task_changes (workspace_id,task_id,actor,old_due_at,new_due_at,old_owner,new_owner,reason)
     select workspace_id,id,$2,due_at,due_at,owner_id,$3::text,$4 from tasks
     where id=any($1::uuid[]) and owner_id is distinct from $3::text returning task_id id,old_owner had`,
    [tasks, actor === 'system' ? null : actor, to, reason],
  );
  const moved = rows.map(({ id }) => id);
  await tx.query('update tasks set owner_id=$2 where id=any($1::uuid[])', [moved, to]);
  await auditAll(
    tx,
    workspace,
    actor,
    as,
    rows.map(({ id, had }) => ({ subject: id, detail: { before: { owner: had }, after: { owner: to } } })),
  );
  return moved.length;
}

async function reassignTasks(
  tx: Transaction,
  { id: workspace, role }: Membership,
  actor: string,
  { tasks, to, reason }: Extract<TaskAction, { action: 'reassign-tasks' }>,
) {
  if (role !== 'owner' && role !== 'manager') throw new ClientError(403, 'denied');
  const { rows: people } = await tx.query(
    `select 1 from memberships m where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null and m.role<>'finance'
       and ${isColleague('m')} for share`,
    [workspace, to],
  );
  if (!people.length) throw new ClientError(404, 'missing');
  const asked = [...new Set(tasks)];
  const { rows } = await tx.query<{ id: string; status: string; reaches: boolean }>(
    `select t.id,t.status,(select ${reaches} from memberships m where m.workspace_id=$2 and m.user_id=$3) reaches
     from ${tasksWith()} where t.id=any($1::uuid[]) and ${inScope('c')} order by t.id for update of t`,
    [asked, workspace, to],
  );
  if (rows.length !== asked.length) throw new ClientError(404, 'missing');
  if (rows.some(({ status }) => status !== 'scheduled')) throw new ClientError(409, 'taskClosed');
  // All of them move or none does, so nobody has to find out which ones were left behind.
  if (!rows.every((task) => task.reaches)) throw new ClientError(409, 'cannotOpenAll');
  const moved = await handTasks(tx, workspace, actor, { tasks: asked, to, reason, as: 'task.reassigned' });
  return { id: workspace, moved };
}

/** The tasks of somebody who left or no longer writes to customers wait for anyone who can take them. */
export async function releaseTasks(tx: Transaction, workspace: string, actor: string, member: string) {
  const { rows } = await tx.query<{ id: string }>(
    "select id from tasks where owner_id=$1 and status='scheduled' order by id for update",
    [member],
  );
  if (rows.length)
    await handTasks(tx, workspace, actor, {
      tasks: rows.map(({ id }) => id),
      to: null,
      reason: null,
      as: 'task.released',
    });
}

/** The chat a task belongs to for everybody alike: for a task about a customer, the one that was given to somebody last. */
const heldIn = (
  task: string,
  deal: string,
) => `coalesce(${deal}.conversation_id,${task}.conversation_id,(select near.id
  from conversations near where (near.workspace_id,near.contact_id)=(${task}.workspace_id,${task}.contact_id)
  order by near.assigned_at desc nulls last,near.id limit 1))`;

/** Marks a task as due, once, and says who has it, in which chat, and who holds that chat. */
export const markDue = async (tx: Transaction, workspace: string, task: string) =>
  (
    await tx.query<{ owner: string | null; conversation: string | null; holder: string | null }>(
      `with due as (update tasks set notified_at=now() where (workspace_id,id)=($1,$2) and notified_at is null
         returning workspace_id,owner_id,opportunity_id,conversation_id,contact_id)
       select t.owner_id owner,c.id conversation,c.assignee holder from due t
         left join opportunities p on (p.workspace_id,p.id)=(t.workspace_id,t.opportunity_id)
         left join conversations c on c.workspace_id=t.workspace_id and c.id=${heldIn('t', 'p')}`,
      [workspace, task],
    )
  ).rows[0];

/**
 * A task that its owner cannot open would never be done. It goes to whoever has the chat, else to the person who
 * decided the change, else to nobody, where every supervisor sees it. Call it whenever chats move or somebody sees
 * less. Without `chats` it looks at the whole business.
 */
export async function passOnTasks(
  tx: Transaction,
  workspace: string,
  by: string,
  chats: string[] | null = null,
) {
  const { rows } = await tx.query<{ id: string; next: string | null }>(
    `select t.id,(select n.user_id from memberships n where n.workspace_id=t.workspace_id and n.revoked_at is null
         and n.user_id in (c.assignee,$1) and ${opensFor('n', 'c')} order by n.user_id is not distinct from c.assignee desc limit 1) next
     from tasks t join memberships m on (m.workspace_id,m.user_id)=(t.workspace_id,t.owner_id)
       left join opportunities p on (p.workspace_id,p.id)=(t.workspace_id,t.opportunity_id)
       left join conversations c on c.workspace_id=t.workspace_id and c.id=${heldIn('t', 'p')}
     where t.status='scheduled' and not (m.revoked_at is null and ${reaches})
       and ($2::uuid[] is null or c.id=any($2::uuid[])
         or t.contact_id in (select contact_id from conversations where id=any($2::uuid[])))
     order by t.id for update of t`,
    [by, chats],
  );
  for (const to of new Set(rows.map(({ next }) => next)))
    await handTasks(tx, workspace, by, {
      tasks: rows.filter(({ next }) => next === to).map(({ id }) => id),
      to,
      reason: null,
      as: to ? 'task.reassigned' : 'task.released',
    });
}

export function actTask(tx: Transaction, member: Membership, actor: string, action: TaskAction) {
  switch (action.action) {
    case 'followup':
      return planTask(tx, member, actor, action);
    case 'complete':
    case 'cancel-task':
      return closeTask(tx, member, actor, action);
    case 'reassign-tasks':
      return reassignTasks(tx, member, actor, action);
  }
}
