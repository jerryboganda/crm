import { Client } from 'pg';
import { z } from 'zod';
import { inScope, type Membership, membership, opensFor, readsInbox, worksInbox } from './access.ts';
import { noticesFor } from './conversation-actions.ts';
import { database, reading, scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { linkNotices } from './support.ts';
import { isSuspended } from './suspension.ts';

type Change = {
  w: string;
  k?: 'message' | 'conversation' | 'presence' | 'notice' | 'access' | 'sale' | 'shift' | 'call';
  /** Null when a sale changed, which a reader of the chat may or may not see. */
  c?: string | null;
  u?: string | null;
  /** Previous assignee of a conversation change, so whoever lost the chat still hears about it. */
  f?: string | null;
  /** True when a conversation left the committed unassigned queue or changed team. */
  q?: boolean;
};
export type LiveUpdate = {
  /** Conversations whose messages changed. */
  messages: string[];
  /** A call that this person may hear about rang, was taken or ended. */
  calls?: boolean;
  presence: string[];
  /** Lists and counts may be out of date. */
  lists: boolean;
  /** Something was addressed to this person by name. */
  notices: boolean;
  /** More than chats changed, such as a payment, so the whole screen loads again. */
  all?: true;
  /** How many notices still count. Sent when that may have changed: an answer or a hand-over settles some. */
  waiting?: number;
};

const listeners = new Set<(change: Change) => void>();
const hear = (payload = '') => {
  try {
    const change: Change = JSON.parse(payload);
    for (const listener of listeners) listener(change);
  } catch {
    console.error('A live update could not be read');
  }
};
/** False while no change could be heard here. */
let hearing = false;
let connection: Promise<void> | undefined;
const broken = () => new ClientError(503, 'unavailable');

/**
 * One connection listens for the whole process. When it breaks every screen is sent away, because a stream that stays
 * open would say that all is well. The screen then shows that it is reconnecting and asks by itself.
 */
async function connect(attempt = 0) {
  const { mode, db } = await database();
  if (mode === 'fixture') {
    await db.listen('crm_live', hear);
    hearing = true;
    return;
  }
  const client = new Client({
    connectionString: process.env.CRM_DATABASE_URL,
    keepAlive: true,
    // Tells the operator, in `pg_stat_activity`, which connection of which process this is.
    application_name: `crm-live-${process.pid}`,
  });
  let lost = false;
  const again = () => {
    if (lost) return;
    lost = true;
    if (hearing) console.error('The line for live updates broke');
    hearing = false;
    for (const { followers } of rooms.values())
      for (const follower of [...followers]) follower.ended(broken());
    client.end().catch(() => {});
    setTimeout(() => void connect(attempt + 1), Math.min(5_000, 500 * 2 ** attempt)).unref();
  };
  client.on('error', again);
  client.on('end', again);
  client.on('notification', ({ payload }) => hear(payload));
  try {
    await client.connect();
    await client.query('listen crm_live');
    attempt = 0;
    hearing = !lost;
  } catch {
    again();
  }
}

type Follower = {
  actor: string;
  send: (update: LiveUpdate) => void;
  ended: (reason: unknown) => void;
  waiting: Change[];
};
/** Everyone in one business who has a screen open. A change is checked for all of them in one transaction. */
type Room = { followers: Set<Follower>; timer?: NodeJS.Timeout; busy: boolean };
const rooms = new Map<string, Room>();

const everything = { messages: [], presence: [], lists: true, notices: false };

/** What one person may open of the chats that changed, and how many notices still wait for them. */
type Sight = { open: Set<string>; waiting?: number };
/** An answer or a hand-over settles notices, so these change how many wait. */
const recounts = ({ k }: Change) => k === 'notice' || k === 'message' || k === 'conversation';

/** The same number that a page shows in its title once it loads. */
async function waitingFor(tx: Transaction, workspace: string, actor: string, member: Membership) {
  const links = member.role === 'owner' ? await linkNotices(tx, workspace, actor) : [];
  return (await noticesFor(tx, actor, member)).length + links.length;
}
export const countWaiting = (actor: string, workspace: string) =>
  reading(actor, workspace, async (tx) =>
    waitingFor(tx, workspace, actor, await membership(tx, workspace, actor, false)),
  );

function updateFrom(changes: Change[], { open, waiting }: Sight, actor: string): LiveUpdate {
  const of = (kind: Change['k']) => [
    ...new Set(
      changes
        .filter(({ k, c, f }) => k === kind && (open.has(c!) || (kind === 'conversation' && f === actor)))
        .map(({ c }) => c!),
    ),
  ];
  const calls = of('call');
  const messages = [...new Set([...of('message'), ...of('conversation'), ...calls])];
  const wide = changes.some(({ k }) => k === 'notice' || k === 'sale' || k === 'shift');
  const queueChanged = changes.some(({ k, q }) => k === 'conversation' && q === true);
  return {
    messages,
    presence: of('presence'),
    // Only notify unaffected staff when a committed unassigned chat is taken or changes team.
    lists: messages.length > 0 || wide || queueChanged,
    notices: changes.some(({ k }) => k === 'notice'),
    ...(calls.length > 0 && { calls: true }),
    ...(wide && { all: true }),
    ...(waiting !== undefined && changes.some(recounts) && { waiting }),
  };
}

async function flush(workspace: string, room: Room) {
  const work = [...room.followers]
    .filter(({ waiting }) => waiting.length)
    .map((follower) => ({ follower, changes: follower.waiting.splice(0) }));
  const told: { follower: Follower; update: LiveUpdate }[] = [];
  const denied: { follower: Follower; reason: unknown }[] = [];
  try {
    await reading('', workspace, async (tx) => {
      const actors = [...new Set(work.map(({ follower }) => follower.actor))];
      const ids = new Set(work.flatMap(({ changes }) => changes.map(({ c }) => c)));
      const named = [...ids].filter((id) => typeof id === 'string');
      const suspended = await isSuspended(tx, workspace);
      const { rows: members } = await tx.query<{
        user_id: string;
        role: Membership['role'];
      }>(
        `select user_id,role from memberships
         where workspace_id=$1 and user_id=any($2::text[]) and revoked_at is null`,
        [workspace, actors],
      );
      const memberByActor = new Map(members.map((row) => [row.user_id, row]));
      const missing = actors.filter((actor) => !memberByActor.has(actor));
      const { rows: grants } = missing.length
        ? await tx.query<{ user_id: string }>(
            `select g.operator_id user_id from support_grants g
             where g.workspace_id=$1 and g.operator_id=any($2::text[])
               and g.approved_at is not null and g.ended_at is null and g.expires_at>now()
               and is_operator(g.operator_id)`,
            [workspace, missing],
          )
        : { rows: [] };
      const supports = new Set(grants.map(({ user_id }) => user_id));
      const memberActors: string[] = [];
      const supportActors: string[] = [];
      const refusals = new Map<string, ClientError>();
      for (const actor of actors) {
        const member = memberByActor.get(actor);
        if (member) {
          if (!readsInbox(member.role)) refusals.set(actor, new ClientError(403, 'denied'));
          else if (suspended) refusals.set(actor, new ClientError(403, 'suspended'));
          else memberActors.push(actor);
        } else if (supports.has(actor)) {
          supportActors.push(actor);
        } else {
          refusals.set(actor, new ClientError(403, 'denied'));
        }
      }
      const openByActor = new Map<string, Set<string>>();
      for (const actor of [...memberActors, ...supportActors]) openByActor.set(actor, new Set());
      if (named.length && memberActors.length) {
        const { rows: visible } = await tx.query<{ user_id: string; id: string }>(
          `select m.user_id,c.id
           from memberships m join conversations c on c.workspace_id=m.workspace_id
           where m.workspace_id=$1 and m.user_id=any($2::text[]) and m.revoked_at is null
             and c.id=any($3::uuid[]) and ${opensFor('m', 'c')}`,
          [workspace, memberActors, named],
        );
        for (const { user_id, id } of visible) openByActor.get(user_id)?.add(id);
      }
      if (named.length && supportActors.length) {
        const { rows: allChats } = await tx.query<{ id: string }>(
          'select id from conversations where workspace_id=$1 and id=any($2::uuid[])',
          [workspace, named],
        );
        for (const actor of supportActors) for (const { id } of allChats) openByActor.get(actor)?.add(id);
      }
      const waitingByActor = new Map<string, number>();
      for (const { follower, changes } of work) {
        const { actor } = follower;
        const refusal = refusals.get(actor);
        if (refusal) {
          denied.push({ follower, reason: refusal });
          continue;
        }
        const open = openByActor.get(actor) ?? new Set<string>();
        const initial = updateFrom(changes, { open }, actor);
        if ((initial.lists || initial.presence.length) && changes.some(recounts)) {
          if (!waitingByActor.has(actor)) {
            await tx.query("select set_config('crm.actor',$1,true)", [actor]);
            const member = await membership(tx, workspace, actor, false);
            waitingByActor.set(actor, await waitingFor(tx, workspace, actor, member));
          }
          told.push({ follower, update: { ...initial, waiting: waitingByActor.get(actor) } });
        } else {
          told.push({ follower, update: initial });
        }
      }
    });
  } catch (error) {
    // Nobody could be told what changed. A screen that connects again loads everything.
    for (const { follower } of work) follower.ended(error);
    return;
  }
  for (const { follower, reason } of denied) follower.ended(reason);
  for (const { follower, update } of told)
    if (room.followers.has(follower) && (update.lists || update.presence.length)) follower.send(update);
}

function stir(workspace: string, room: Room, pause: number) {
  if (room.busy) return;
  room.timer ??= setTimeout(async () => {
    room.timer = undefined;
    room.busy = true;
    await flush(workspace, room);
    room.busy = false;
    if ([...room.followers].some(({ waiting }) => waiting.length)) stir(workspace, room, pause);
  }, pause);
}

/**
 * Calls `send` with ids only, and only for chats this person may open at that moment. `ended` is called once, when
 * nothing more will come although the caller did not leave.
 */
export async function follow(
  actor: string,
  workspace: string,
  send: (update: LiveUpdate) => void,
  ended: (reason: unknown) => void,
  pause = 50,
) {
  await (connection ??= connect());
  if (!hearing) throw broken();
  let room = rooms.get(workspace);
  if (!room) rooms.set(workspace, (room = { followers: new Set(), busy: false }));
  const home = room;
  const follower: Follower = {
    actor,
    send(update) {
      try {
        send(update);
      } catch (error) {
        // One screen that is gone must not keep the news from the others.
        follower.ended(error);
      }
    },
    ended(reason) {
      if (leave()) ended(reason);
    },
    waiting: [],
  };
  const leave = () => {
    listeners.delete(listener);
    const was = home.followers.delete(follower);
    if (!home.followers.size && rooms.get(workspace) === home) {
      clearTimeout(home.timer);
      rooms.delete(workspace);
    }
    return was;
  };
  const listener = (change: Change) => {
    if (change.w !== workspace) return;
    if (['notice', 'access', 'shift'].includes(change.k ?? '') && change.u !== actor) return;
    if (change.k === 'access') {
      follower.send(everything);
      return follower.ended(new ClientError(403, 'denied'));
    }
    follower.waiting.push(change);
    stir(workspace, home, pause);
  };
  home.followers.add(follower);
  listeners.add(listener);
  return () => void leave();
}

export type Presence = {
  /** Colleagues who have this chat open. */
  people: { user_id: string; name: string; replying: boolean }[];
  /** Whether the customer is typing. Only the website chat reports it. */
  customer: boolean;
};
const hereSeconds = 40;
const replyingSeconds = 12;

/** Notes who has this chat open and who is writing, then says who else does and whether the customer is typing. */
export function present(actor: string, workspace: string, conversation: string, replying: boolean | null) {
  return reading(
    actor,
    workspace,
    async (tx): Promise<Presence> => {
      if (!readsInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      const { rows: found } = await tx.query<{ customer: boolean }>(
        `select coalesce(customer_typing_until>now(),false) customer from conversations c where id=$1 and ${inScope('c')}`,
        [conversation],
      );
      if (!found.length) throw new ClientError(404, 'missing', { subject: conversation });
      // Support staff may look without appearing, because they are not members here.
      if (replying !== null)
        await tx.query(
          `insert into conversation_presence (workspace_id,conversation_id,user_id,here_until,replying_until)
           select $1,$2,user_id,now()+make_interval(secs=>${hereSeconds}),
             case when $4::boolean then now()+make_interval(secs=>${replyingSeconds}) end
           from memberships where workspace_id=$1 and user_id=$3 and revoked_at is null
           on conflict (workspace_id,conversation_id,user_id) do update
             set here_until=excluded.here_until,replying_until=excluded.replying_until`,
          [workspace, conversation, actor, replying],
        );
      const { rows: people } = await tx.query<Presence['people'][number]>(
        `select p.user_id,m.name,coalesce(p.replying_until>now(),false) replying from conversation_presence p
           join memberships m on (m.workspace_id,m.user_id)=(p.workspace_id,p.user_id)
         where p.conversation_id=$1 and p.user_id<>$2 and p.here_until>now() and m.revoked_at is null
         order by replying desc,m.name`,
        [conversation, actor],
      );
      return { people, customer: found[0].customer };
    },
    'conversation.read',
  );
}

export function leave(actor: string, workspace: string, conversation: string) {
  return scoped(actor, workspace, async (tx) => {
    await membership(tx, workspace, actor);
    await tx.query('delete from conversation_presence where conversation_id=$1 and user_id=$2', [
      conversation,
      actor,
    ]);
    return {};
  });
}

const seconds = z
  .number()
  .min(0)
  .max(7 * 86_400);
export const seenReport = z.object({
  messages: z
    .object({
      id: uuid,
      /** Seconds since it showed. A computer can sleep before it reports. */
      ago: seconds,
      /** Seconds the screen had been looking by then. An older message says nothing about our delay. */
      watched: seconds,
    })
    .array()
    .min(1)
    .max(100),
});

/** Notes when a customer's message first reached a screen. Lengths of time are sent, because clocks differ. */
export function recordSeen(
  actor: string,
  workspace: string,
  messages: z.infer<typeof seenReport>['messages'],
) {
  return scoped(actor, workspace, async (tx) => {
    if (!worksInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
    await tx.query(
      `update chatwoot_events e set seen_at=now()-make_interval(secs=>s.ago)
       from unnest($1::uuid[],$2::float8[],$3::float8[]) s(id,ago,watched)
         join messages m on m.id=s.id
         join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
         join integrations i on (i.workspace_id,i.id)=(h.workspace_id,h.integration_id)
       where e.workspace_id=m.workspace_id and e.message_id=m.external_id and e.event_name='message_created'
         and e.account_id=case when i.kind='chatwoot' then i.external_id::bigint end
         and e.seen_at is null and m.direction='incoming' and ${inScope('c')}
         and now()-make_interval(secs=>s.ago) between e.received_at and e.received_at+make_interval(secs=>s.watched)`,
      [messages.map(({ id }) => id), messages.map(({ ago }) => ago), messages.map(({ watched }) => watched)],
    );
    return {};
  });
}
