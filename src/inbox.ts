import { z } from 'zod';
import { inScope, membership, type Membership, readsInbox } from './access.ts';
import { reading, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { hasLabel } from './labels.ts';
import { isLead, type Lead, leadJson, leadOf, rankOf } from './leads.ts';
import { orderSought, soldAs } from './order-search.ts';
import { forAgent, tasksWith } from './tasks.ts';
import { type AgentState, agentStates } from './ai/arrival.ts';
import { type Reason, reasonsOf, urgencyOf } from './urgency.ts';
import { seen } from './views.ts';

const queues = [
  'mine',
  'unassigned',
  'unanswered',
  'late',
  'new',
  'overdue',
  'due',
  'scheduled',
  'awaiting',
  'leads',
] as const;
export type Queue = (typeof queues)[number] | 'all';
export const stages = [
  'New',
  'Interested',
  'Offer sent',
  'Awaiting payment',
  'Paid',
  'Active',
  'Fulfilled',
  'Lost',
] as const;
/** One stage of the business by its id, or a kind, which means every stage of it and is what older links hold. */
export const stageFilter = z.union([z.enum(stages), uuid]);
export const inStage = (deal: string, asked: string) =>
  `(${deal}.stage=${asked} or ${deal}.stage_id::text=${asked})`;

export const viewFilters = z
  .object({
    queue: z.enum([...queues, 'all']).optional(),
    q: z.string().trim().max(140).optional(),
    /** A member, or `none` for chats waiting in the shared queue. */
    owner: z.string().min(1).max(100).optional(),
    channel: z.string().trim().min(1).max(128).optional(),
    stage: stageFilter.optional(),
    product: uuid.optional(),
    label: uuid.optional(),
    /** Customers who wait for our reply. */
    pending: z.literal('1').optional(),
    /** Customers who have had it. */
    replied: z.literal('1').optional(),
  })
  .strict();
export type ViewFilters = z.infer<typeof viewFilters>;

const position = z.tuple([z.iso.datetime({ precision: 6 }), uuid]);
const rankPosition = z.tuple([z.number(), uuid]);
const cursorOf = <T>(shape: z.ZodType<T>) =>
  z
    .string()
    .max(200)
    .transform((value) => {
      try {
        return shape.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
      } catch {
        throw new ClientError(400, 'invalid');
      }
    });
export const cursor = cursorOf(position);
export const encodeCursor = (at: string | number, key: string) =>
  Buffer.from(JSON.stringify([at, key])).toString('base64url');
const listFilters = viewFilters.extend({ cursor: cursorOf(z.union([position, rankPosition])).optional() });

export function inboxFilters(search: URLSearchParams) {
  return listFilters.parse(Object.fromEntries([...search].filter(([, value]) => value !== '')));
}

export type InboxRow = {
  key: string;
  conversation: string;
  opportunity: string | null;
  name: string;
  phone: string | null;
  channel: string;
  assignee: string | null;
  detail: string | null;
  /** What the first email in the chat was about. */
  subject: string | null;
  at: string;
  waitingSince: string | null;
  why: Reason[];
  /** Null where the AI agent has no part. */
  agent: AgentState | null;
  closed: boolean;
  /** The message shown as the preview, when the customer wrote it. A screen reports when it appeared. */
  message: string | null;
  /** Whose follow-up this is, in the lists of those. Null for one that nobody has. */
  worker: { id: string; name: string } | null;
  /** Only in the list ordered by how likely a sale is. */
  lead: Lead | null;
};

const pageSize = 50;

const filterValues = `f as (select $1::text zone,$2::text task_owner,$3::text owner,$4::text channel,$5::text stage,
  $6::uuid product,$7::boolean pending,$8::text pattern,$9::text digits,$10::uuid label,$11::boolean replied,$12::text sought,$13::text me)`;

export function searchPatterns(q = '') {
  const latin = q.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15));
  // A local number starts with 0 where the stored international form has a country code.
  const digits = /^[+\d\s().-]+$/.test(latin) ? latin.replace(/\D/g, '').replace(/^0+/, '') : '';
  return {
    pattern: q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null,
    digits: digits.length >= 3 ? `%${digits}%` : null,
  };
}

function values(member: Membership, actor: string, filters: ViewFilters) {
  const { pattern, digits } = searchPatterns(filters.q);
  return [
    member.time_zone,
    member.role === 'agent' ? actor : null,
    filters.owner ?? null,
    filters.channel ?? null,
    filters.stage ?? null,
    filters.product ?? null,
    filters.pending === '1',
    pattern,
    digits,
    filters.label ?? null,
    filters.replied === '1',
    orderSought(filters.q),
    actor,
  ];
}

const quoted = (scope: string) => `exists (select 1 from quotes q join opportunities p
  on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
  join quote_lines l on (l.workspace_id,l.quote_id)=(q.workspace_id,q.id) where l.product_id=f.product and ${scope})`;

/** In a chat by email the address is where the letters came from. Anywhere else it is what somebody typed. */
const byEmail = `exists (select 1 from channels h where (h.workspace_id,h.id)=(c.workspace_id,c.channel_id) and h.kind='email')`;

/** These hold more than one kind of chat, so a number puts them in order. The others go by one date. */
const ranked = (queue: Queue) => ['all', 'mine', 'unassigned', 'leads'].includes(queue);

/** A count needs neither the order of its rows nor what they say. */
function source(queue: Queue, scored = true) {
  const people = `from conversations c join contacts person on (person.workspace_id,person.id)=(c.workspace_id,c.contact_id)`;
  const common = `${inScope('c')} and (f.owner is null or c.assignee=f.owner or (f.owner='none' and c.assignee is null))
    and (f.channel is null or c.channel=f.channel) and (not f.pending or c.waiting_since is not null)
    and (not f.replied or (c.waiting_since is null and c.first_reply_at is not null))
    and (f.label is null or ${hasLabel('person', 'array[f.label]')})
    and (f.pattern is null or person.name ilike f.pattern or exists (
      select 1 from contact_identities i where (i.workspace_id,i.contact_id)=(c.workspace_id,c.contact_id)
      and ((i.kind='email' and i.value ilike f.pattern and (i.verified_at is not null or ${byEmail}))
        or (i.kind='phone' and regexp_replace(i.value,'\\D','','g') like f.digits)))
      or c.subject ilike f.pattern or ${soldAs('c', 'f.sought')})`;
  const own = `(f.stage is null or ${inStage('deal', 'f.stage')}) and (f.product is null or ${quoted('q.opportunity_id=deal.id')})`;
  const shown = `c.id conversation,person.name,c.channel,c.assignee,c.waiting_since,c.resolved_at is not null closed`;
  if (queue === 'overdue' || queue === 'due' || queue === 'scheduled') {
    const today = `(date_trunc('day',now() at time zone f.zone)+interval '1 day') at time zone f.zone`;
    const window = {
      overdue: 't.due_at<=now()',
      due: `t.due_at>now() and t.due_at<${today}`,
      scheduled: 't.due_at>now()',
    }[queue];
    return `select t.id key,t.due_at at,deal.id opportunity,t.note detail,${shown} from ${tasksWith('deal')}
      join contacts person on (person.workspace_id,person.id)=(c.workspace_id,c.contact_id) cross join f
      where t.status='scheduled' and ${window} and ${forAgent('f.task_owner')} and ${common} and ${own}`;
  }
  if (queue === 'awaiting')
    return `select deal.id key,coalesce((select min(o.sent_at) from orders o join quotes q
        on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) where (q.workspace_id,q.opportunity_id)=(deal.workspace_id,deal.id)
        and o.status='awaiting'),deal.created_at) at,deal.id opportunity,deal.name detail,${shown} ${people}
      join opportunities deal on (deal.workspace_id,deal.conversation_id)=(c.workspace_id,c.id) cross join f
      where deal.stage='Awaiting payment' and ${common} and ${own}`;
  if (queue === 'leads')
    return `select c.id key,coalesce(c.last_message_at,c.created_at) at,null::uuid opportunity,null::text detail,${shown},
        ${scored ? `${rankOf} rank,${leadJson} lead` : '0 rank'} ${people} ${scored ? leadOf : ''} cross join f where ${isLead} and ${common}
      and (f.stage is null or exists (select 1 from opportunities p
        where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) and ${inStage('p', 'f.stage')}))
      and (f.product is null or ${quoted('(p.workspace_id,p.conversation_id)=(c.workspace_id,c.id)')})`;
  const which = {
    all: 'true',
    mine: 'c.assignee=f.me and c.resolved_at is null',
    unassigned: 'c.assignee is null and c.resolved_at is null',
    // A chat whose answer is on its way waits for nobody, and counts again only if that fails.
    late: `c.waiting_since is not null and exists (select 1 from inbox_escalations e
      where (e.workspace_id,e.conversation_id)=(c.workspace_id,c.id) and e.escalated_at is not null)`,
    unanswered: 'c.waiting_since is not null',
    new: 'c.waiting_since is not null and c.first_reply_at is null',
  }[queue];
  return `select c.id key,${ranked(queue) ? 'coalesce(c.last_message_at,c.created_at)' : 'c.waiting_since'} at,
      null::uuid opportunity,null::text detail,${shown},${urgencyOf} rank ${people} cross join f
    where ${which} and ${common}
    and (f.stage is null or exists (select 1 from opportunities p
      where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) and ${inStage('p', 'f.stage')}))
    and (f.product is null or ${quoted('(p.workspace_id,p.conversation_id)=(c.workspace_id,c.id)')})`;
}

export async function countQueues(tx: Transaction, member: Membership, actor: string) {
  const today = `(date_trunc('day',now() at time zone f.zone)+interval '1 day') at time zone f.zone`;
  const { rows } = await tx.query<Record<(typeof queues)[number], number>>(
    `with ${filterValues},
       chats as (
         select count(*) filter (where c.assignee=f.me and c.resolved_at is null)::int "mine",
           count(*) filter (where c.assignee is null and c.resolved_at is null)::int "unassigned",
           count(*) filter (where c.waiting_since is not null and exists (select 1 from inbox_escalations e
             where (e.workspace_id,e.conversation_id)=(c.workspace_id,c.id) and e.escalated_at is not null))::int "late",
           count(*) filter (where c.waiting_since is not null)::int "unanswered",
           count(*) filter (where c.waiting_since is not null and c.first_reply_at is null)::int "new",
           count(*) filter (where ${isLead})::int "leads"
         from conversations c join contacts person on (person.workspace_id,person.id)=(c.workspace_id,c.contact_id)
           cross join f where ${inScope('c')}
       ),
       work as (
         select count(*) filter (where t.due_at<=now())::int "overdue",
           count(*) filter (where t.due_at>now() and t.due_at<${today})::int "due",
           count(*) filter (where t.due_at>now())::int "scheduled"
         from ${tasksWith('deal')} join contacts person on (person.workspace_id,person.id)=(c.workspace_id,c.contact_id)
           cross join f where t.status='scheduled' and ${forAgent('f.task_owner')} and ${inScope('c')}
       ),
       waiting as (
         select count(*)::int "awaiting"
         from conversations c join contacts person on (person.workspace_id,person.id)=(c.workspace_id,c.contact_id)
           join opportunities deal on (deal.workspace_id,deal.conversation_id)=(c.workspace_id,c.id)
         where deal.stage='Awaiting payment' and ${inScope('c')}
       )
     select chats.*,work.*,waiting.* from chats,work,waiting`,
    values(member, actor, {}),
  );
  return rows[0];
}

/** The counts alone, which change far more often than the rest of a screen. */
export function readCounts(actor: string, workspace: string) {
  uuid.parse(workspace);
  return reading(actor, workspace, async (tx) => {
    // Every open screen asks with each message, so nothing is locked for it.
    const member = await membership(tx, workspace, actor, false);
    if (!readsInbox(member.role)) throw new ClientError(403, 'denied');
    return countQueues(tx, member, actor);
  });
}

export function listInbox(actor: string, workspace: string, filters: z.infer<typeof listFilters>) {
  uuid.parse(workspace);
  return reading(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!readsInbox(member.role)) throw new ClientError(403, 'denied');
      await seen(tx, workspace, actor, 'list', 'inbox');
      const { cursor: after, queue = 'all', ...rest } = filters;
      const byRank = ranked(queue);
      if (after && (typeof after[0] === 'number') !== byRank) throw new ClientError(400, 'invalid');
      const [compare, direction] = byRank ? ['<', 'desc'] : ['>', 'asc'];
      const [column, type] = byRank ? ['rank', 'float8'] : ['at', 'timestamptz'];
      const { rows } = await tx.query<InboxRow & { rank: number | null }>(
        `with ${filterValues}, page as (
        select s.* from (${source(queue)}) s
        where $14::${type} is null or (s.${column},s.key)${compare}($14::${type},$15::uuid)
        order by s.${column} ${direction},s.key ${direction} limit ${pageSize + 1}
      ) select key,conversation,opportunity,name,channel,assignee,closed,
        (select i.value from conversations c join contact_identities i
          on (i.workspace_id,i.contact_id)=(c.workspace_id,c.contact_id)
          where c.id=page.conversation and i.kind='phone' order by i.created_at,i.id limit 1) phone,
        (select c.subject from conversations c where c.id=page.conversation) subject,
        coalesce(detail,newest.preview) detail,newest.message,
        to_char(at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at,waiting_since "waitingSince",
        (select ${reasonsOf} from conversations c where c.id=page.conversation) why,
        (select json_build_object('id',w.user_id,'name',w.name) from tasks t join memberships w
          on (w.workspace_id,w.user_id)=(t.workspace_id,t.owner_id) where t.id=page.key) worker,
        ${byRank ? 'rank' : 'null::float8 rank'},${queue === 'leads' ? 'lead' : 'null::json lead'}
      from page left join lateral (select case when m.direction='incoming' then m.id end message,
          case when m.text='' then (select f.name from attachments f where f.message_id=m.id
            order by f.created_at,f.id limit 1) else left(m.text,160) end preview
        from messages m where page.detail is null and m.conversation_id=page.conversation and m.direction<>'note'
        order by m.created_at desc,m.arrival desc limit 1) newest on true order by page.${column} ${direction},key ${direction}`,
        [...values(member, actor, rest), after?.[0] ?? null, after?.[1] ?? null],
      );
      const page = rows.slice(0, pageSize);
      const agents = await agentStates(tx, [...new Set(page.map(({ conversation }) => conversation))]);
      const last = page.at(-1);
      return {
        rows: page.map(({ rank: _, ...row }): InboxRow => ({
          ...row,
          agent: agents.get(row.conversation) ?? null,
        })),
        next: rows.length > pageSize && last ? encodeCursor(last.rank ?? last.at, last.key) : null,
      };
    },
    'inbox.list',
  );
}
