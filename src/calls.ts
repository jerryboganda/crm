import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit, inScope, isColleague, mayHold, membership, teamOf, worksInbox } from './access.ts';
import { stopAgent } from './ai/agent-chat.ts';
import { requireOwner } from './channel-account.ts';
import { Chatwoot } from './chatwoot.ts';
import { allowsMeta, chatwootPublic, chatwootServer, metaGraph } from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { channelFields, conversationFor, type Channel } from './inbound.ts';
import { enqueue, type Job } from './jobs.ts';
import { onDuty } from './next-person.ts';
import { changeHands, routeConversation } from './routing.ts';
import { addNote } from './conversation-actions.ts';
import { open, seal } from './vault.ts';
import { hookOn, numberOf } from './whatsapp-number.ts';
import { seen } from './views.ts';

/** Meta gives 30 to 60 seconds to answer. After this nobody is rung any more. */
const ringSeconds = 90;
/** The person who has the chat hears it this long before everybody else does. */
const firstSeconds = 20;
/** Meta does not let numbers of these countries start a call. */
export const cannotCall = /^(1|20|84|234)/;

/** What is written into the chat, in the language of the business. */
const notes = {
  en: {
    ask: 'May we call you?',
    asked: 'Asked the customer to allow calls.',
    accept: 'The customer allowed calls.',
    reject: 'The customer did not allow calls.',
    call: 'Phone call',
    missed: 'Missed call',
    back: 'Handed over during a call. Please call the customer back now.',
  },
  ar: {
    ask: 'هل تسمح لنا بالاتصال بك؟',
    asked: 'طلبنا من العميل السماح بالمكالمات.',
    accept: 'سمح العميل بالمكالمات.',
    reject: 'لم يسمح العميل بالمكالمات.',
    call: 'مكالمة هاتفية',
    missed: 'مكالمة فائتة',
    back: 'سُلِّمت المحادثة أثناء مكالمة. يرجى معاودة الاتصال بالعميل الآن.',
  },
};

class MetaRefused extends Error {}

async function meta(path: string, token: string, body?: object) {
  const answer = await fetch(`${metaGraph()}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  const result = await answer.json().catch(() => null);
  if (!answer.ok) throw new MetaRefused(`Meta refused with ${(result as any)?.error?.code ?? answer.status}`);
  return result as any;
}

const refused = (error: unknown): never => {
  if (error instanceof MetaRefused) throw new ClientError(502, 'callRefused');
  throw error;
};

const sealedAs = (workspace: string, channel: string) => `calls:${workspace}:${channel}`;

/** What the address for deliveries answers with, while calls are on for this line. */
export async function callSecrets(workspace: string, channel: string) {
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{ sealed: string }>('select sealed from call_lines where channel_id=$1', [channel]),
  );
  if (!rows[0]) return null;
  const held = JSON.parse(await open(sealedAs(workspace, channel), rows[0].sealed)) as {
    /** Only where the line has a secret of its own. The installation's one is read as it is now. */
    secret?: string;
    verify: string;
    phone: string;
  };
  return {
    ...held,
    secret: held.secret ?? (allowsMeta(workspace) ? process.env.CRM_META_APP_SECRET : undefined) ?? '',
  };
}

/** The address Meta delivers this line's events to while staff answer its calls here. */
export async function callHook(workspace: string, channel: string) {
  const held = await callSecrets(workspace, channel);
  return (
    held && {
      override_callback_uri: `${origin}/api/webhooks/whatsapp/${workspace}/${channel}`,
      verify_token: held.verify,
    }
  );
}

/** Without an actor the app itself switches calls off, for a line that is being removed. */
export async function switchCalls(by: string | null, workspace: string, channel: string, on: boolean) {
  const actor = by ?? '';
  if (by) await scoped(by, workspace, (tx) => requireOwner(tx, workspace, by));
  else {
    const { rows } = await scoped('', workspace, (tx) =>
      tx.query('select 1 from call_lines where channel_id=$1', [channel]),
    );
    if (!rows.length) return;
  }
  const number = await numberOf(workspace, channel, !by);
  if (!number) throw new ClientError(409, 'callSetup');
  const { config, phone } = number;
  const toMessageServer = {
    override_callback_uri: hookOn(chatwootPublic(), phone),
    verify_token: config.webhook_verify_token,
  };
  if (!on) {
    // Back to the message server first. Only then does this app forget how to pass deliveries on.
    await meta(config.phone_number_id, config.api_key, { webhook_configuration: toMessageServer }).catch(
      refused,
    );
    await meta(`${config.phone_number_id}/settings`, config.api_key, {
      calling: { status: 'DISABLED' },
    }).catch(refused);
    await scoped(actor, workspace, async (tx) => {
      await tx.query('delete from call_lines where channel_id=$1', [channel]);
      await audit(tx, workspace, by ?? 'system', 'channel.calls-off', channel);
    });
    return;
  }
  const sealed = await seal(
    sealedAs(workspace, channel),
    JSON.stringify({
      secret: config.app_secret ?? undefined,
      verify: randomBytes(24).toString('hex'),
      phone,
    }),
  );
  // Stored before Meta is asked, because Meta checks the new address at once.
  await scoped(actor, workspace, (tx) =>
    tx.query(
      `insert into call_lines (workspace_id,channel_id,sealed,turned_on_by) values ($1,$2,$3,$4)
       on conflict (workspace_id,channel_id) do update set sealed=excluded.sealed,turned_on_by=excluded.turned_on_by`,
      [workspace, channel, sealed, actor],
    ),
  );
  try {
    await meta(`${config.phone_number_id}/settings`, config.api_key, { calling: { status: 'ENABLED' } });
    await meta(`${config.business_account_id}/subscribed_apps`, config.api_key, {
      subscribed_fields: ['messages', 'smb_message_echoes', 'smb_app_state_sync', 'history', 'calls'],
    });
    await meta(config.phone_number_id, config.api_key, {
      webhook_configuration: await callHook(workspace, channel),
    });
  } catch (error) {
    const { rows: starting } = await scoped(actor, workspace, (tx) =>
      tx.query("select 1 from call_lines where channel_id=$1 and state='starting'", [channel]),
    );
    // The new address may have taken hold even so. Deliveries go back before the way to pass them on is forgotten,
    // and where that fails too, this app goes on passing them on.
    if (starting.length)
      await meta(config.phone_number_id, config.api_key, { webhook_configuration: toMessageServer }).then(
        () =>
          scoped(actor, workspace, (tx) => tx.query('delete from call_lines where channel_id=$1', [channel])),
        () => {},
      );
    refused(error);
  }
  await scoped(actor, workspace, async (tx) => {
    await tx.query("update call_lines set state='on' where channel_id=$1", [channel]);
    await audit(tx, workspace, actor, 'channel.calls-on', channel);
  });
}

/** A number that was connected again has new keys, and Meta may have forgotten where it delivered. */
export async function renewCalls(actor: string, workspace: string) {
  const { rows } = await scoped(actor, workspace, (tx) =>
    tx.query<{ channel_id: string }>("select channel_id from call_lines where state='on'"),
  );
  for (const { channel_id } of rows)
    await switchCalls(actor, workspace, channel_id, true).catch((error) =>
      console.error('Calls could not be set up again', error),
    );
}

const localeOf = async (tx: Transaction, workspace: string) =>
  (await tx.query<{ locale: 'en' | 'ar' }>('select locale from workspaces where id=$1', [workspace])).rows[0]
    .locale;

/** Writes the line of the call into its chat. A call nobody took waits for somebody like a message does. */
async function finish(tx: Transaction, workspace: string, id: string, outcome?: 'missed' | 'declined') {
  const { rows } = await tx.query<{
    conversation_id: string;
    direction: 'incoming' | 'outgoing';
    state: string;
    person: string | null;
  }>(
    'select conversation_id,direction,state,person from calls where id=$1 and ended_at is null for no key update',
    [id],
  );
  const call = rows[0];
  if (!call) return;
  const state =
    outcome ?? (call.state === 'answered' ? 'ended' : call.state === 'declined' ? 'declined' : 'missed');
  const missed = state === 'missed' && call.direction === 'incoming';
  const message = crypto.randomUUID();
  await tx.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text,created_at,needs_answer,actor)
     values ($1,$2,$3,$4,$5,clock_timestamp(),$6,$7)`,
    [
      workspace,
      message,
      call.conversation_id,
      missed ? 'incoming' : 'note',
      notes[await localeOf(tx, workspace)][missed ? 'missed' : 'call'],
      missed,
      missed ? null : call.person,
    ],
  );
  await tx.query(
    'update calls set state=$2,ended_at=now(),offer=null,answer=null,message_id=$3 where id=$1',
    [id, state, message],
  );
  // Having talked, nobody owes a call back any more.
  if (state === 'ended')
    await tx.query(
      `update messages set needs_answer=false where needs_answer and id in
         (select message_id from calls where conversation_id=$1 and state='missed' and direction='incoming')`,
      [call.conversation_id],
    );
  if (missed) await routeConversation(tx, workspace, call.conversation_id, message, false);
}

const chatOf = async (tx: Transaction, channel: string, phone: string) =>
  (
    await tx.query<{ id: string }>(
      'select id from conversations where channel_id=$1 and person_key=$2 order by created_at limit 1',
      [channel, `phone:${phone}`],
    )
  ).rows[0]?.id;

/** A new call from a customer: find their chat, or open one, and ring. */
async function ring(
  workspace: string,
  channel: string,
  call: { id: string; phone: string; name?: string; offer: string },
) {
  const { phone } = call;
  const name = call.name?.slice(0, 200) || `+${phone}`;
  let opened: { chat: number; contact: number } | undefined;
  if (!(await scoped('', workspace, (tx) => chatOf(tx, channel, phone)))) {
    const number = await numberOf(workspace, channel);
    // Meta delivers again later.
    if (!number) throw new ClientError(503, 'unavailable');
    // A chat on the message server too, so that staff can write to a caller who never wrote.
    opened = await new Chatwoot(chatwootServer()).openChat(number.account, number.token, number.inbox, {
      phone: `+${phone}`,
      name,
    });
  }
  await scoped('', workspace, async (tx) => {
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1,230025))', [`${channel}:${phone}`]);
    const { rows: lines } = await tx.query<Channel>(
      `select ${channelFields} from channels where id=$1 and archived_at is null`,
      [channel],
    );
    if (!lines[0]) return;
    const conversation =
      (await chatOf(tx, channel, phone)) ??
      (await conversationFor(
        tx,
        workspace,
        lines[0],
        opened!.chat,
        { id: opened!.contact, name, phone_number: `+${phone}`, email: null, identifier: null },
        false,
        null,
      ));
    const { rows: holder } = await tx.query<{ assignee: string }>(
      `select c.assignee from conversations c join memberships m
         on (m.workspace_id,m.user_id)=(c.workspace_id,c.assignee)
       where c.id=$1 and m.revoked_at is null and m.away_since is null and ${onDuty('m')}`,
      [conversation],
    );
    const first = holder[0]?.assignee ?? null;
    const id = crypto.randomUUID();
    const { rows } = await tx.query(
      `insert into calls (workspace_id,id,channel_id,conversation_id,provider_id,direction,ring_first,ring_all_at,offer)
       values ($1,$2,$3,$4,$5,'incoming',$6,now()+make_interval(secs=>$7),$8)
       on conflict (workspace_id,provider_id) do nothing returning id`,
      [workspace, id, channel, conversation, call.id, first, first ? firstSeconds : 0, call.offer],
    );
    if (!rows.length) return;
    // A call is for a person, never for the assistant.
    await stopAgent(tx, workspace, [conversation], 'taken');
    await enqueue(tx, workspace, 'call.expire', id, ringSeconds);
  });
}

const delivered = z.looseObject({
  contacts: z
    .array(
      z.looseObject({
        wa_id: z.string().optional(),
        profile: z.looseObject({ name: z.string().optional() }).optional(),
      }),
    )
    .optional(),
  calls: z
    .array(
      z.looseObject({
        id: z.string().min(1).max(500),
        from: z.string().optional(),
        event: z.string(),
        direction: z.string().optional(),
        session: z.looseObject({ sdp: z.string().max(20_000) }).optional(),
      }),
    )
    .optional(),
  statuses: z
    .array(z.looseObject({ id: z.string(), type: z.string().optional(), status: z.string() }))
    .optional(),
  messages: z
    .array(
      z.looseObject({
        from: z.string().optional(),
        interactive: z
          .looseObject({
            type: z.string(),
            call_permission_reply: z.looseObject({ response: z.enum(['accept', 'reject']) }).optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

/** What Meta delivers about calls on a line, and the answer of a customer who was asked to allow them. */
export async function callDelivery(workspace: string, channel: string, value: unknown) {
  const found = delivered.safeParse(value).data;
  if (!found) return;
  for (const call of found.calls ?? []) {
    const sdp = call.session?.sdp;
    if (call.event === 'terminate') {
      await scoped('', workspace, async (tx) => {
        const { rows } = await tx.query<{ id: string }>('select id from calls where provider_id=$1', [
          call.id,
        ]);
        if (rows[0]) await finish(tx, workspace, rows[0].id);
      });
    } else if (call.event !== 'connect' || !sdp) continue;
    else if (call.direction === 'BUSINESS_INITIATED') {
      // Meta can be quicker than this app is at writing down the call it has just placed.
      for (let wait = 0; wait < 4; wait++) {
        const { rows } = await scoped('', workspace, (tx) =>
          tx.query(
            `update calls set answer=$2 where provider_id=$1 and direction='outgoing' and ended_at is null returning id`,
            [call.id, sdp],
          ),
        );
        if (rows.length) break;
        await new Promise((done) => setTimeout(done, 300));
      }
    } else {
      const phone = (call.from ?? found.contacts?.[0]?.wa_id ?? '').replace(/\D/g, '');
      if (/^\d{5,15}$/.test(phone))
        await ring(workspace, channel, {
          id: call.id,
          phone,
          name: found.contacts?.[0]?.profile?.name,
          offer: sdp,
        });
    }
  }
  for (const status of found.statuses ?? []) {
    if (status.type !== 'call') continue;
    await scoped('', workspace, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        "select id from calls where provider_id=$1 and direction='outgoing' and ended_at is null",
        [status.id],
      );
      if (!rows[0]) return;
      if (status.status === 'ACCEPTED')
        await tx.query(
          "update calls set state='answered',answered_at=now() where id=$1 and state='ringing'",
          [rows[0].id],
        );
      if (status.status === 'REJECTED') await finish(tx, workspace, rows[0].id, 'declined');
    });
  }
  for (const message of found.messages ?? []) {
    const reply = message.interactive?.call_permission_reply?.response;
    const phone = message.from?.replace(/\D/g, '');
    if (message.interactive?.type !== 'call_permission_reply' || !reply || !phone) continue;
    await scoped('', workspace, async (tx) => {
      const conversation = await chatOf(tx, channel, phone);
      if (conversation) await note(tx, workspace, conversation, reply, null);
    });
  }
}

async function note(
  tx: Transaction,
  workspace: string,
  conversation: string,
  about: 'asked' | 'accept' | 'reject',
  actor: string | null,
) {
  await tx.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text,created_at,needs_answer,actor)
     values ($1,gen_random_uuid(),$2,'note',$3,clock_timestamp(),false,$4)`,
    [workspace, conversation, notes[await localeOf(tx, workspace)][about], actor],
  );
}

export async function expireCall({ workspace_id: workspace, subject: id }: Job) {
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{ channel_id: string; provider_id: string; direction: string; state: string }>(
      'select channel_id,provider_id,direction,state from calls where id=$1 and ended_at is null',
      [id],
    ),
  );
  const call = rows[0];
  if (!call || call.state === 'answered') return;
  if (call.direction === 'outgoing') {
    const number = await numberOf(workspace, call.channel_id);
    // It may have ended at Meta already, which refuses then.
    if (number)
      await meta(`${number.config.phone_number_id}/calls`, number.config.api_key, {
        messaging_product: 'whatsapp',
        call_id: call.provider_id,
        action: 'terminate',
      }).catch(() => {});
  }
  await scoped('', workspace, (tx) => finish(tx, workspace, id, 'missed'));
}

export type LiveCall = {
  id: string;
  conversation: string;
  direction: 'incoming' | 'outgoing';
  state: 'ringing' | 'answering' | 'answered';
  name: string;
  number: string | null;
  /** Placed or answered by the person asking. */
  mine: boolean;
  /** Rings this person before everybody else, so "not now" passes it on. */
  first: boolean;
  /** The customer's side of the connection, for the browser that answers. */
  offer: string | null;
  answer: string | null;
  answeredAt: string | null;
};

/** The calls this person has to hear about now, and how long until another one starts to ring for them. */
export async function readCalls(actor: string, workspace: string) {
  uuid.parse(workspace);
  return scoped(actor, workspace, async (tx) => {
    const member = await membership(tx, workspace, actor, false);
    if (!worksInbox(member.role)) return { on: false, calls: [] as LiveCall[], ringIn: null };
    const { rows: lines } = await tx.query("select 1 from call_lines where state='on' limit 1");
    const { rows } = await tx.query<LiveCall & { wait: number; ready: boolean }>(
      `select k.id,k.conversation_id conversation,k.direction,k.state,p.name,
         '+'||substring(c.person_key from '^phone:(.+)$') number,coalesce(k.person=$1,false) mine,
         coalesce(k.ring_first=$1,false) "first",k.offer,k.answer,k.answered_at "answeredAt",
         greatest(0,extract(epoch from k.ring_all_at-now()))::float8 wait,
         exists (select 1 from memberships m where m.workspace_id=k.workspace_id and m.user_id=$1
           and m.away_since is null and ${onDuty('m')}) ready
       from calls k join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
         join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
       where k.ended_at is null and ${inScope('c')}
         and (k.person=$1 and k.created_at>now()-interval '4 hours'
           or k.direction='incoming' and k.state='ringing'
             and k.created_at>now()-make_interval(secs=>$2))
       order by k.created_at`,
      [actor, ringSeconds],
    );
    const calls: LiveCall[] = [];
    let ringIn: number | null = null;
    for (const { wait, ready, ...call } of rows) {
      if (call.mine || call.first || (ready && wait === 0)) calls.push(call);
      else if (ready) ringIn = Math.min(ringIn ?? wait, wait);
    }
    // The ringing box shows the customer by name, which leaves a line about who looked.
    for (const call of calls) await seen(tx, workspace, actor, 'conversation', call.conversation);
    return { on: lines.length > 0, calls, ringIn };
  });
}

const sdp = z.string().min(20).max(20_000).startsWith('v=0');
export const callAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('answer'), id: uuid, sdp }),
  z.object({ action: z.literal('pass'), id: uuid }),
  z.object({ action: z.literal('end'), id: uuid }),
  /** Meta cannot move a live call, so it ends and the colleague gets the chat to call back. */
  z.object({ action: z.literal('handover'), id: uuid, member: z.string().min(1).max(200) }),
  z.object({ action: z.literal('call'), conversation: uuid, sdp }),
  z.object({ action: z.literal('ask'), conversation: uuid }),
]);

/** A colleague on shift who may hold this chat. */
async function requireTaker(tx: Transaction, conversation: string, member: string) {
  const { rows } = await tx.query(
    `select 1 from memberships m join conversations c on c.id=$1 and c.workspace_id=m.workspace_id
     where m.user_id=$2 and m.role<>'finance' and m.revoked_at is null and m.away_since is null and ${onDuty('m')}
       and ${isColleague('m')} and ${mayHold('m', teamOf('c'))}`,
    [conversation, member],
  );
  if (!rows.length) throw new ClientError(409, 'cannotHold');
}

/** Ends this person's call at Meta and writes it into the chat. */
async function hangUp(actor: string, workspace: string, id: string) {
  const call = await scoped(actor, workspace, async (tx) => {
    await caller(tx, workspace, actor);
    const { rows } = await tx.query<{ channel_id: string; provider_id: string }>(
      'select channel_id,provider_id from calls where id=$1 and person=$2 and ended_at is null',
      [id, actor],
    );
    return rows[0];
  });
  if (!call) return;
  const number = await numberOf(workspace, call.channel_id);
  // The customer may have hung up in the same moment, which Meta answers with a refusal.
  if (number)
    await meta(`${number.config.phone_number_id}/calls`, number.config.api_key, {
      messaging_product: 'whatsapp',
      call_id: call.provider_id,
      action: 'terminate',
    }).catch((error) => {
      if (!(error instanceof MetaRefused)) throw error;
    });
  await scoped('', workspace, (tx) => finish(tx, workspace, id));
}

async function caller(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
}

/** A chat this person may call: on a line with calls on, with a number Meta lets be called. */
async function callableChat(actor: string, workspace: string, conversation: string) {
  const found = await scoped(actor, workspace, async (tx) => {
    await caller(tx, workspace, actor);
    const { rows } = await tx.query<{ channel: string; phone: string }>(
      `select c.channel_id channel,substring(c.person_key from '^phone:(.+)$') phone from conversations c
         join call_lines l on (l.workspace_id,l.channel_id)=(c.workspace_id,c.channel_id)
       where c.id=$1 and l.state='on' and ${inScope('c')}`,
      [conversation],
    );
    return rows[0];
  });
  if (!found?.phone) throw new ClientError(409, 'callSetup');
  const number = await numberOf(workspace, found.channel);
  if (!number || cannotCall.test(number.phone.replace(/\D/g, ''))) throw new ClientError(409, 'callSetup');
  return { ...found, number };
}

export async function actCall(actor: string, workspace: string, action: z.infer<typeof callAction>) {
  uuid.parse(workspace);
  switch (action.action) {
    case 'pass': {
      await scoped(actor, workspace, async (tx) => {
        await caller(tx, workspace, actor);
        await tx.query(
          "update calls set ring_all_at=now() where id=$1 and ring_first=$2 and state='ringing' and ring_all_at>now()",
          [action.id, actor],
        );
      });
      return {};
    }
    case 'answer': {
      // Claimed first, so that only one person's browser is connected.
      const claimed = await scoped(actor, workspace, async (tx) => {
        await caller(tx, workspace, actor);
        const { rows } = await tx.query<{ channel_id: string; provider_id: string }>(
          `update calls set state='answering',person=$2 where id=$1 and state='ringing' and direction='incoming'
             and ended_at is null and conversation_id in (select c.id from conversations c where ${inScope('c')})
           returning channel_id,provider_id`,
          [action.id, actor],
        );
        return rows[0];
      });
      if (!claimed) throw new ClientError(409, 'callTaken');
      try {
        const number = await numberOf(workspace, claimed.channel_id);
        if (!number) throw new ClientError(409, 'callSetup');
        const path = `${number.config.phone_number_id}/calls`;
        const body = {
          messaging_product: 'whatsapp',
          call_id: claimed.provider_id,
          session: { sdp_type: 'answer', sdp: action.sdp },
        };
        await meta(path, number.config.api_key, { ...body, action: 'pre_accept' });
        await meta(path, number.config.api_key, { ...body, action: 'accept' });
      } catch (error) {
        await scoped(actor, workspace, (tx) =>
          tx.query("update calls set state='ringing',person=null where id=$1 and state='answering'", [
            action.id,
          ]),
        );
        refused(error);
      }
      await scoped(actor, workspace, (tx) =>
        tx.query("update calls set state='answered',answered_at=now() where id=$1 and state='answering'", [
          action.id,
        ]),
      );
      return {};
    }
    case 'end': {
      await hangUp(actor, workspace, action.id);
      return {};
    }
    case 'handover': {
      const conversation = await scoped(actor, workspace, async (tx) => {
        await caller(tx, workspace, actor);
        const { rows } = await tx.query<{ conversation_id: string }>(
          "select conversation_id from calls where id=$1 and person=$2 and state='answered' and ended_at is null",
          [action.id, actor],
        );
        if (!rows[0]) throw new ClientError(409, 'callTaken');
        // Asked before the call ends, so that a refusal leaves the customer on the line.
        await requireTaker(tx, rows[0].conversation_id, action.member);
        return rows[0].conversation_id;
      });
      await hangUp(actor, workspace, action.id);
      await scoped(actor, workspace, async (tx) => {
        const note = await addNote(
          tx,
          workspace,
          conversation,
          actor,
          notes[await localeOf(tx, workspace)].back,
        );
        // Whoever is on the line with the customer may pass the chat on, whoever held it before.
        await changeHands(tx, workspace, {
          chats: [conversation],
          to: action.member,
          by: actor,
          action: 'conversation.assigned',
          note,
        });
      });
      return {};
    }
    case 'call': {
      const { channel, phone, number } = await callableChat(actor, workspace, action.conversation);
      const busy = await scoped(actor, workspace, (tx) =>
        tx.query(
          // A call whose end never arrived stops counting after a while.
          "select 1 from calls where conversation_id=$1 and ended_at is null and created_at>now()-interval '4 hours' limit 1",
          [action.conversation],
        ),
      );
      if (busy.rows.length) throw new ClientError(409, 'callTaken');
      const { phone_number_id, api_key } = number.config;
      const held = await meta(`${phone_number_id}/call_permissions?user_wa_id=${phone}`, api_key).catch(
        refused,
      );
      if (held?.permission?.status === 'no_permission') return { permission: false };
      const placed = await meta(`${phone_number_id}/calls`, api_key, {
        messaging_product: 'whatsapp',
        to: phone,
        action: 'connect',
        session: { sdp_type: 'offer', sdp: action.sdp },
      }).catch(refused);
      const provider = z.string().min(1).parse(placed?.calls?.[0]?.id);
      const id = crypto.randomUUID();
      await scoped(actor, workspace, async (tx) => {
        await tx.query(
          `insert into calls (workspace_id,id,channel_id,conversation_id,provider_id,direction,person)
           values ($1,$2,$3,$4,$5,'outgoing',$6)`,
          [workspace, id, channel, action.conversation, provider, actor],
        );
        await enqueue(tx, workspace, 'call.expire', id, ringSeconds);
      });
      return { id };
    }
    case 'ask': {
      const { phone, number } = await callableChat(actor, workspace, action.conversation);
      const locale = await scoped(actor, workspace, async (tx) => {
        const { rows } = await tx.query<{ locale: 'en' | 'ar' }>(
          `select coalesce(case when c.language in ('en','ar') then c.language end,w.locale) locale
           from conversations c join workspaces w on w.id=c.workspace_id where c.id=$1`,
          [action.conversation],
        );
        return rows[0].locale;
      });
      // The one message this app sends to a customer by itself: only Meta's own request to allow calls.
      await meta(`${number.config.phone_number_id}/messages`, number.config.api_key, {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: phone,
        type: 'interactive',
        interactive: {
          type: 'call_permission_request',
          action: { name: 'call_permission_request' },
          body: { text: notes[locale].ask },
        },
      }).catch((error) => {
        if (error instanceof MetaRefused) throw new ClientError(409, 'callAskRefused');
        throw error;
      });
      await scoped(actor, workspace, (tx) => note(tx, workspace, action.conversation, 'asked', actor));
      return {};
    }
  }
}
