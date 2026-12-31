import { agentStops } from './ai/last-check.ts';
import { answersByItself } from './ai/mode.ts';
import { audit, membership, requireConversation, requireOwnChat, worksInbox } from './access.ts';
import { messagesOf } from './channel-files.ts';
import type { ChannelKind } from './channels.ts';
import { spendingStops } from './charges/tally.ts';
import { chatwootServer, humanAgent } from './config.ts';
import { Chatwoot, ChatwootError, type WireMessage } from './chatwoot.ts';
import { scoped, type Transaction } from './db.ts';
import { letterFor } from './email.ts';
import { ClientError } from './http.ts';
import { failureOf } from './inbound.ts';
import { credentialsFor } from './integrations.ts';
import { enqueue, type Job } from './jobs.ts';
import { carriesOldPicture } from './library.ts';
import { carriesOldLink } from './approved-links.ts';
import { GraphError, mailOfChannel, sendByMail } from './microsoft.ts';
import { objectStore } from './object-store.ts';
import type { OutreachKind } from './outreach-text.ts';
import { isSuspended } from './suspension.ts';
import { plannedTemplate, suits, type TemplateUse } from './templates.ts';

/** A message that may have been created can still be on its way into the list, so a missing one is not resent sooner. */
const settleSeconds = 30;
/** After this many tries with no clear answer a person decides, since sending again could reach the customer twice. */
const tries = 5;
/** WhatsApp, Instagram and Messenger refuse free text this long after the customer last wrote. */
export const replyHours: Partial<Record<ChannelKind, number>> = {
  whatsapp: 24,
  instagram: 24,
  messenger: 24,
  tiktok: 48,
};
export const windowed = Object.keys(replyHours);
const windowOf = (hours: Partial<Record<ChannelKind, number>>) =>
  `make_interval(hours=>case h.kind ${Object.entries(hours)
    .map(([kind, after]) => `when '${kind}' then ${after}`)
    .join(' ')} end)`;
/** The hours of channel `h` in SQL, for anything the app writes by itself. */
export const replyWindow = windowOf(replyHours);
/** The same for a person. Meta allows seven days on Messenger and Instagram to people only, never to the agent. */
export const staffWindow = () =>
  windowOf(humanAgent() ? { ...replyHours, instagram: 168, messenger: 168 } : replyHours);
/** Written by the app, so the longer time a person has does not count for it. */
const byItself = ({ automated, outreach_id }: { automated: boolean; outreach_id: string | null }) =>
  automated || !!outreach_id;

/** How long an automatic reply waits for the next one, so that both can go as one message and cost once. */
const joinSeconds = 4;
const longest = 4000;

type Outgoing = {
  id: string;
  conversation_id: string;
  external_id: string | null;
  text: string;
  direction: 'outgoing' | 'note';
  state: string | null;
  attempted_at: Date | null;
  chat: string | null;
  account: string | null;
  kind: ChannelKind | null;
  live: boolean;
  failure: string | null;
  outreach_id: string | null;
  template: TemplateUse | null;
  /** An email that left and came back. */
  returned: boolean;
  /** Written by the agent and read by nobody. */
  alone: boolean;
  automated: boolean;
  introduces: boolean;
  /** The customer's message that the agent answers with it. */
  answers_id: string | null;
};

/** A new state of a reply can settle the chat's wait. Everything takes the chat first, so nobody waits in a circle. */
const holdChat = (tx: Transaction, message: string) =>
  tx.query(
    'select 1 from conversations where id=(select conversation_id from messages where id=$1) for no key update',
    [message],
  );

const outgoing = async (tx: Transaction, id: string) => {
  await holdChat(tx, id);
  return (
    await tx.query<Outgoing>(
      `select m.id,m.conversation_id,m.external_id::text,m.text,m.direction,m.state,m.attempted_at,m.failure,m.outreach_id,m.template,
         m.by_ai and m.automated alone,m.automated,m.introduces,m.answers_id,
         c.external_id::text chat,i.external_id account,h.kind,
         coalesce(h.archived_at is null and i.status='active',false) live,
         coalesce(m.email ? 'returned',false) returned
       from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
       left join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
       left join integrations i on (i.workspace_id,i.id)=(h.workspace_id,h.integration_id)
       where m.id=$1 for no key update of m`,
      [id],
    )
  ).rows[0];
};

type OutgoingFile = { id: string; name: string; media_type: string; byte_count: number; voice: boolean };
const filesOf = async (tx: Transaction, id: string) =>
  (
    await tx.query<OutgoingFile>(
      'select id,name,media_type,byte_count,voice from attachments where message_id=$1 order by created_at,id',
      [id],
    )
  ).rows;
/** Replies written before each file had its own message can hold more than the channel would deliver. */
const cutShort = ({ kind, text }: Outgoing, files: OutgoingFile[]) =>
  messagesOf(kind, text, files).length > 1;

export const mark = (
  workspace: string,
  id: string,
  state: 'failed' | 'unsure',
  failure: string | null = null,
) =>
  scoped('', workspace, async (tx) => {
    await holdChat(tx, id);
    await tx.query('update messages set state=$2,failure=$3 where id=$1', [id, state, failure]);
  });

const settle = (workspace: string, id: string, kind: ChannelKind | null, found: WireMessage) =>
  scoped('', workspace, async (tx) => {
    await holdChat(tx, id);
    await tx.query(
      `update messages set external_id=$2,source_id=coalesce(source_id,$3),
         state=next_state(state,$4),failure=case when next_state(state,$4)='failed' then coalesce($5,failure) end where id=$1`,
      [
        id,
        found.id,
        found.source_id || null,
        found.status ?? 'sent',
        found.status === 'failed' ? failureOf(found, kind) : null,
      ],
    );
  });

/** Reads back from the newest message until it passes the moment of the first try. */
async function findSent(server: Chatwoot, { account, token, chat }: Route, marker: string, since: Date) {
  let before: number | undefined;
  // Stopping early would send the message a second time, so only its age ends the search.
  for (;;) {
    const messages = await server.messagePage(account, token, chat, before);
    const found = messages.find(({ content_attributes }) => content_attributes?.crm_message === marker);
    if (found) return found;
    const oldest = messages[0];
    if (!oldest || Date.parse(oldest.created_at) < since.getTime() - 120_000) return null;
    before = oldest.id;
  }
}

/** A message can wait for hours, and an approved picture or link can end meanwhile. */
async function overSince(tx: Transaction, id: string, files: string[]) {
  if (await carriesOldPicture(tx, files)) return 'imageOver';
  const { rows } = await tx.query<{ text: string }>('select text from messages where id=$1', [id]);
  return (await carriesOldLink(tx, rows[0]?.text ?? '')) ? 'linkOver' : null;
}

type Route = { account: number; token: string; chat: number; mailbox?: string };
async function link(tx: Transaction, workspace: string, message: Outgoing): Promise<Route | null> {
  const api = message.live ? await credentialsFor(tx, workspace, 'chatwoot', 'api') : null;
  if (!api?.secrets[0] || !message.chat || !message.account) return null;
  const route = { account: Number(message.account), token: api.secrets[0], chat: Number(message.chat) };
  return { ...route, mailbox: await mailOfChannel(tx, message.conversation_id) };
}

/** A reply with several files is several messages. The next one goes as soon as this one is settled. */
const callNext = (workspace: string, id: string) =>
  scoped('', workspace, (tx) =>
    tx.query(
      `update jobs set run_at=now() where workspace_id=$1 and kind='message.send' and attempts=0 and failed_at is null
         and run_at>now() and subject=(select n.id::text from messages n join messages m on m.id=$2
           where n.conversation_id=m.conversation_id and n.arrival>m.arrival and n.state='queued'
           order by n.arrival limit 1)`,
      [workspace, id],
    ),
  );

/** With the seven days on, the message server would mark a late automatic message as written by a person. */
async function lateForItself(tx: Transaction, message: Outgoing) {
  if (!humanAgent() || !byItself(message) || !['instagram', 'messenger'].includes(message.kind ?? ''))
    return null;
  const { rows } = await tx.query(
    `select 1 from messages where conversation_id=$1 and direction='incoming'
       and created_at>now()-make_interval(hours=>$2) limit 1`,
    [message.conversation_id, replyHours[message.kind!]],
  );
  return rows.length ? null : 'windowClosed';
}

type Allowed = (workspace: string, message: string) => Promise<boolean>;
export async function sendMessage(job: Job, allowed: Allowed) {
  if ((await deliver(job, allowed)) !== 'waits') await callNext(job.workspace_id, job.subject);
}

/**
 * Sends one queued reply. The message server has no request keys, so every try after the first looks for the
 * earlier one before it sends anything. An automatic message is checked once more by `allowed` just before it leaves.
 */
async function deliver(job: Job, allowed: Allowed): Promise<'waits' | void> {
  const { workspace_id: workspace, subject: id, attempts } = job;
  const work = await scoped('', workspace, async (tx) => {
    const message = await outgoing(tx, id);
    if (!message || !['queued', 'sending'].includes(message.state ?? '')) return null;
    const ahead = await tx.query(
      `select 1 from messages o join messages m on m.id=$1 where o.conversation_id=m.conversation_id and o.arrival<m.arrival
         and o.state in ('queued','sending') and o.created_at>now()-interval '10 minutes' limit 1`,
      [id],
    );
    const suspended = await isSuspended(tx, workspace);
    if (suspended || ahead.rows.length) {
      // Replies reach the customer in the order they were written. A stopped business sends nothing at all.
      await enqueue(tx, workspace, 'message.send', id, 2);
      return 'waits' as const;
    }
    return { message, route: await link(tx, workspace, message), files: await filesOf(tx, id) };
  });
  if (work === 'waits') return work;
  if (!work) return;
  if (!work.route) return void (await mark(workspace, id, 'failed', 'channelOff'));
  const { message, route, files } = work;
  if (!message.attempted_at && cutShort(message, files))
    return void (await mark(workspace, id, 'failed', 'writeAgain'));
  if (message.outreach_id && !message.attempted_at && !(await allowed(workspace, id))) return;
  const server = new Chatwoot(chatwootServer());
  let tried = message.attempted_at;
  try {
    if (tried) {
      const found = await findSent(server, route, id, tried);
      if (found) return void (await settle(workspace, id, message.kind, found));
      if (Date.now() - tried.getTime() < settleSeconds * 1000)
        throw new Error('An earlier try has not settled');
    }
    const bodies = await Promise.all(
      files.map(async ({ id: file, name, media_type, voice, byte_count }) => ({
        name,
        type: media_type,
        voice,
        bytes: await objectStore().get(`${workspace}/${file}`, byte_count),
      })),
    );
    const leaving = await scoped('', workspace, async (tx) => {
      // The operator may have stopped the business while the files were being read.
      if (await isSuspended(tx, workspace)) {
        await enqueue(tx, workspace, 'message.send', id, 2);
        return 'waits' as const;
      }
      // An earlier try that arrived was found above, so this one has not left yet.
      const held =
        message.alone && !(await answersByItself(tx))
          ? 'agentOff'
          : ((await overSince(
              tx,
              id,
              files.map((file) => file.id),
            )) ??
            (message.answers_id && (await agentStops(tx, workspace, message))) ??
            (await lateForItself(tx, message)));
      const { rows } = await tx.query<{ text: string }>(
        held
          ? "update messages set state='failed',failure=$2 where id=$1 and state in ('queued','sending') returning text"
          : "update messages set state='sending',attempted_at=now() where id=$1 and state in ('queued','sending') returning text",
        held ? [id, held] : [id],
      );
      return held || !rows[0] ? undefined : { ...rows[0], mail: await letterFor(tx, id) };
    });
    if (leaving === 'waits') return leaving;
    // It has been settled: the agent was switched off, or what it carries has ended.
    if (!leaving) return;
    tried = new Date();
    const { account, token, chat, mailbox } = route;
    // The app sends a Microsoft 365 letter itself. What the message server then stores is its record of it.
    if (mailbox && leaving.mail)
      await sendByMail(workspace, mailbox, id, {
        html: leaving.mail.html,
        cc: leaving.mail.cc,
        subject: leaving.mail.subject,
        files: bodies,
      });
    const sent = await server.sendMessage(account, token, chat, id, {
      // Another automatic reply may have joined this one since it was read.
      content: leaving.mail?.content ?? leaving.text,
      files: bodies,
      template: message.template,
      ...(leaving.mail && { mail: leaving.mail }),
    });
    await settle(workspace, id, message.kind, sent);
  } catch (error) {
    if (error instanceof GraphError && error.refused)
      return void (await mark(
        workspace,
        id,
        'failed',
        [401, 403].includes(error.status) ? 'channelOff' : 'refused',
      ));
    if (error instanceof ChatwootError && error.refused) {
      // The server limits how fast one chat may be written to. Nothing was sent, so waiting is safe.
      const busy = error.status === 422 || error.status === 429;
      if (!busy || attempts >= tries)
        return void (await mark(
          workspace,
          id,
          'failed',
          [401, 403, 404].includes(error.status) ? 'channelOff' : 'refused',
        ));
    } else if (attempts >= tries)
      return void (await mark(workspace, id, tried ? 'unsure' : 'failed', 'neverLeft'));
    throw error;
  }
}

/**
 * Sends the customer a reply that no person wrote. One that follows another within a few seconds joins it while it is
 * still waiting, unless anything was written in between.
 */
export async function queueReply(
  tx: Transaction,
  workspace: string,
  conversation: string,
  text: string,
  {
    byAi = false,
    introduces = false,
    joins = true,
  }: { byAi?: boolean; introduces?: boolean; joins?: boolean } = {},
) {
  const { rows } = await tx.query<{ id: string }>(
    `update messages m set text=m.text||E'\n\n'||$2::text,introduces=m.introduces or $6::boolean
     where m.id=(select id from messages where conversation_id=$1 order by arrival desc limit 1)
       and m.direction='outgoing' and m.automated and m.by_ai=$3 and m.actor is null and m.outreach_id is null
       and m.state='queued' and m.attempted_at is null and m.created_at>now()-make_interval(secs=>$4)
       and m.answers_id is null and $7::boolean and length(m.text)+length($2::text)+2<=$5 returning m.id`,
    [conversation, text, byAi, joinSeconds, longest, introduces, joins],
  );
  if (rows[0]) return rows[0].id;
  const id = crypto.randomUUID();
  await tx.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text,automated,by_ai,introduces,state)
     values ($1,$2,$3,'outgoing',$4,true,$5,$6,'queued')`,
    [workspace, id, conversation, text, byAi, introduces],
  );
  await enqueue(tx, workspace, 'message.send', id, joinSeconds);
  return id;
}

/** Sends what the agent wrote to answer one message of the customer. Each file is a message of its own where the channel wants it. */
export async function queueAnswer(
  tx: Transaction,
  workspace: string,
  conversation: string,
  {
    answers,
    text,
    files,
    introduces,
  }: {
    answers: string;
    text: string;
    files: { id: string; media_type: string; byte_count: number }[];
    introduces: boolean;
  },
) {
  const channel = await requireOpenChannel(tx, conversation);
  const ids: string[] = [];
  for (const part of messagesOf(channel, text, files)) {
    const id = crypto.randomUUID();
    await tx.query(
      `insert into messages (workspace_id,id,conversation_id,direction,text,automated,by_ai,introduces,answers_id,state)
       values ($1,$2,$3,'outgoing',$4,true,true,$5,$6,'queued')`,
      [workspace, id, conversation, part.text, introduces && !ids.length, answers],
    );
    await tx.query('update attachments set message_id=$2 where id=any($1::uuid[])', [
      part.files.map((file) => file.id),
      id,
    ]);
    await enqueue(tx, workspace, 'message.send', id);
    ids.push(id);
  }
  return ids;
}

/** Looks again for a message whose delivery is in doubt, and never sends. */
export async function checkMessage({ workspace_id: workspace, subject: id }: Job) {
  const work = await scoped('', workspace, async (tx) => {
    const message = await outgoing(tx, id);
    return message?.state === 'unsure' ? { message, route: await link(tx, workspace, message) } : null;
  });
  if (!work?.route || !work.message.attempted_at) return;
  const found = await findSent(new Chatwoot(chatwootServer()), work.route, id, work.message.attempted_at);
  if (found) await settle(workspace, id, work.message.kind, found);
}

/** Passes on a message the provider refused. The message server claims it first, so asking twice sends once. */
export async function retryMessage({ workspace_id: workspace, subject: id, attempts }: Job) {
  const work = await scoped('', workspace, async (tx) => {
    const message = await outgoing(tx, id);
    if (message?.state !== 'sending' || !message.external_id) return null;
    await tx.query('update messages set resent_at=now() where id=$1', [id]);
    return { message, route: await link(tx, workspace, message) };
  });
  if (!work) return;
  if (!work.route) return void (await mark(workspace, id, 'failed', 'channelOff'));
  const { account, token, chat } = work.route;
  try {
    await new Chatwoot(chatwootServer()).retryMessage(account, token, chat, Number(work.message.external_id));
  } catch (error) {
    const refused = error instanceof ChatwootError && error.refused;
    // A refusal after a lost answer may mean the first request already sent it.
    if (refused && attempts === 1) return void (await mark(workspace, id, 'failed', 'refused'));
    if (refused || attempts >= tries) return void (await mark(workspace, id, 'unsure'));
    throw error;
  }
  await scoped('', workspace, async (tx) => {
    await holdChat(tx, id);
    await tx.query("update messages set state='sent',failure=null where id=$1 and state='sending'", [id]);
  });
}

/** True where a reply on conversation `c` through channel `h` can really be sent. */
export const canSend = `(h.id is not null and h.archived_at is null and exists (select 1 from integrations i
  join integration_credentials k on (k.workspace_id,k.integration_id)=(i.workspace_id,i.id)
  where (i.workspace_id,i.id)=(h.workspace_id,h.integration_id) and i.status='active' and k.purpose='api'
    and (k.expires_at is null or k.expires_at>now())))`;

/** Refuses before anything is stored when the channel cannot carry this reply. Answers with the app the customer uses, or
 * null for a chat without a channel. */
export async function requireOpenChannel(
  tx: Transaction,
  conversation: string,
  template = false,
  person = false,
) {
  const { rows } = await tx.query<{ live: boolean; kind: ChannelKind; open: boolean }>(
    `select ${canSend} live,coalesce(c.surface,h.kind) kind,
       exists (select 1 from messages m where m.conversation_id=c.id and m.direction='incoming'
         and m.created_at>now()-${person ? staffWindow() : replyWindow}) open
     from conversations c join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id) where c.id=$1`,
    [conversation],
  );
  const channel = rows[0];
  if (!channel) return null;
  if (!channel.live) throw new ClientError(409, 'channelOff');
  if (windowed.includes(channel.kind) && !channel.open && !template)
    throw new ClientError(409, 'windowClosed');
  return channel.kind;
}

/** Days can pass before someone presses again, and the first check looked at the template as it was then. */
async function requireTemplate(tx: Transaction, { outreach_id, template }: Outgoing) {
  if (!template) return;
  const { rows } = await tx.query<{ workflow: OutreachKind; channel_id: string }>(
    'select o.workflow,c.channel_id from outreach o join conversations c on c.id=o.conversation_id where o.id=$1',
    [outreach_id],
  );
  const now = await plannedTemplate(tx, rows[0].channel_id, template);
  if (!now) throw new ClientError(409, 'templateUnavailable');
  if (!suits(rows[0].workflow, now)) throw new ClientError(409, 'why_wrongTemplate');
}

/** A follow-up that is sent again is paid for again, so the switch and the limit hold for it too. */
async function requireMoney(tx: Transaction, workspace: string, message: Outgoing) {
  if (!message.outreach_id) return;
  const { rows } = await tx.query<{ channel: string }>(
    `select h.id channel from conversations c join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
     where c.id=$1 and h.kind='whatsapp'`,
    [message.conversation_id],
  );
  const reason =
    rows[0] &&
    (await spendingStops(
      tx,
      {
        workspace,
        conversation: message.conversation_id,
        channel: rows[0].channel,
        category: message.template?.category ?? null,
        outreach: message.outreach_id,
      },
      new Date(),
    ));
  if (reason) throw new ClientError(409, `why_${reason}`);
}

/** The next message introduced the agent instead, and a customer is greeted once. */
async function requireFirstGreeting(tx: Transaction, { id, conversation_id, introduces }: Outgoing) {
  if (!introduces) return;
  const { rows } = await tx.query(
    `select 1 from messages where conversation_id=$1 and introduces and id<>$2 and state is distinct from 'failed' limit 1`,
    [conversation_id, id],
  );
  if (rows.length) throw new ClientError(409, 'greetedSince');
}

export type DeliveryStep = 'check' | 'arrived' | 'resend';

/** A person settles a reply that failed or whose fate is unknown. Only `resend` can reach the customer again. */
export async function resolveDelivery(
  tx: Transaction,
  workspace: string,
  actor: string,
  id: string,
  step: DeliveryStep,
) {
  if (!worksInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
  const message = await outgoing(tx, id);
  if (!message) throw new ClientError(404, 'missing', { subject: id });
  if (step === 'resend') await requireOwnChat(tx, message.conversation_id, actor);
  else await requireConversation(tx, message.conversation_id);
  if (step === 'resend' ? !['failed', 'unsure'].includes(message.state ?? '') : message.state !== 'unsure')
    throw new ClientError(409, 'alreadySettled');
  // The customer answered, paid or opted out in the meantime. Whoever wants to write can write a reply.
  if (message.failure === 'heldBack') throw new ClientError(409, 'heldBack');
  // It did leave once. The message server would answer yes and send nothing, and the address is still the wrong one.
  if (message.returned) throw new ClientError(409, 'cameBack');
  // Whoever has the chat now writes the answer. The agent's own words are not checked again for them.
  if (step === 'resend' && message.answers_id) throw new ClientError(409, 'agentOff');
  if (message.failure === 'agentOff' || (step === 'resend' && message.alone && !(await answersByItself(tx))))
    throw new ClientError(409, 'agentOff');
  if (step === 'resend') await requireFirstGreeting(tx, message);
  if (step === 'check') await enqueue(tx, workspace, 'message.check', id);
  else if (step === 'arrived') await tx.query("update messages set state='sent' where id=$1", [id]);
  else {
    await requireOpenChannel(tx, message.conversation_id, !!message.template, !byItself(message));
    await requireTemplate(tx, message);
    const files = await filesOf(tx, id);
    if (cutShort(message, files)) throw new ClientError(409, 'writeAgain');
    const over = await overSince(
      tx,
      id,
      files.map((file) => file.id),
    );
    if (over) throw new ClientError(409, over);
    await requireMoney(tx, workspace, message);
    const refusedByProvider = message.external_id !== null;
    await tx.query('update messages set state=$2,failure=null where id=$1', [
      id,
      refusedByProvider ? 'sending' : 'queued',
    ]);
    await enqueue(tx, workspace, refusedByProvider ? 'message.retry' : 'message.send', id);
  }
  await audit(tx, workspace, actor, `delivery.${step}`, id);
  return { id };
}
