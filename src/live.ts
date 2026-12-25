import { Client } from 'pg';
import { inScope, membership, readsInbox } from './access.ts';
import { noticesFor } from './conversation-actions.ts';
import { database, scoped } from './db.ts';
import { ClientError } from './http.ts';

type Change = {
  /** Null after a gap, when anything may have changed. */
  w: string | null;
  k?: 'message' | 'conversation' | 'presence' | 'notice' | 'access' | 'sale';
  /** Null when a sale changed, which a reader of the chat may or may not see. */
  c?: string | null;
  u?: string | null;
};
export type LiveUpdate = {
  /** Conversations whose messages changed. */
  messages: string[];
  presence: string[];
  /** Lists and counts may be out of date. */
  lists: boolean;
  /** Something was addressed to this person by name. */
  notices: boolean;
  /** How many of those still count. Sent when that may have changed: an answer or a hand-over settles some. */
  waiting?: number;
};

const listeners = new Set<(change: Change) => void>();
const tell = (change: Change) => {
  for (const listener of listeners) listener(change);
};
const hear = (payload = '') => {
  try {
    tell(JSON.parse(payload));
  } catch {
    console.error('A live update could not be read');
  }
};

/** One connection listens for the whole process. After a break every screen is told to load again. */
async function connect(attempt = 0) {
  const { mode, db } = await database();
  if (mode === 'fixture') return void (await db.listen('crm_live', hear));
  const client = new Client({ connectionString: process.env.CRM_DATABASE_URL, keepAlive: true });
  let lost = false;
  const again = () => {
    if (lost) return;
    lost = true;
    client.end().catch(() => {});
    setTimeout(() => void connect(attempt + 1), Math.min(30_000, 500 * 2 ** attempt)).unref();
  };
  client.on('error', again);
  client.on('end', again);
  client.on('notification', ({ payload }) => hear(payload));
  try {
    await client.connect();
    await client.query('listen crm_live');
    attempt = 0;
    tell({ w: null });
  } catch {
    again();
  }
}

const shared = globalThis as typeof globalThis & { crmLive?: Promise<void> };

/** Calls `send` with ids only, and only for chats this person may open at that moment. */
export async function follow(
  actor: string,
  workspace: string,
  send: (update: LiveUpdate) => void,
  ended: (reason: unknown) => void,
  pause = 150,
) {
  shared.crmLive ??= connect();
  await shared.crmLive;
  let waiting: Change[] = [];
  let timer: NodeJS.Timeout | undefined;
  const leave = () => {
    clearTimeout(timer);
    return listeners.delete(listener);
  };
  const stop = (reason: unknown) => {
    if (leave()) ended(reason);
  };
  const flush = async () => {
    timer = undefined;
    const changes = waiting;
    waiting = [];
    if (changes.some(({ w }) => w === null))
      return send({ messages: [], presence: [], lists: true, notices: false });
    const ids = [...new Set(changes.map(({ c }) => c).filter((id) => typeof id === 'string'))];
    const notices = changes.some(({ k }) => k === 'notice');
    const counts = changes.some(({ k }) => k === 'notice' || k === 'message' || k === 'conversation');
    const { open, waiting: unread } = await scoped(actor, workspace, async (tx) => {
      if (!readsInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{ id: string }>(
        `select id from conversations c where id=any($1::uuid[]) and ${inScope('c')}`,
        [ids],
      );
      return {
        open: new Set(rows.map(({ id }) => id)),
        waiting: counts ? (await noticesFor(tx, actor)).length : undefined,
      };
    });
    const of = (kind: Change['k']) => [
      ...new Set(changes.filter(({ k, c }) => k === kind && open.has(c!)).map(({ c }) => c!)),
    ];
    const messages = [...new Set([...of('message'), ...of('conversation')])];
    const update = {
      messages,
      presence: of('presence'),
      // Losing a chat has to reach the person who lost it, so a hand-over is announced without saying which chat.
      lists:
        messages.length > 0 ||
        changes.some(({ k }) => k === 'conversation' || k === 'notice' || k === 'sale'),
      notices,
      ...(counts && { waiting: unread }),
    };
    if (listeners.has(listener) && (update.lists || update.presence.length)) send(update);
  };
  const listener = (change: Change) => {
    if (change.w !== null && change.w !== workspace) return;
    if ((change.k === 'notice' || change.k === 'access') && change.u !== actor) return;
    if (change.k === 'access') {
      send({ messages: [], presence: [], lists: true, notices: false });
      return stop(new ClientError(403, 'denied'));
    }
    waiting.push(change);
    timer ??= setTimeout(() => void flush().catch(stop), pause);
  };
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
  return scoped(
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
