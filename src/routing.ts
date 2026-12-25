import { auditAll, opensFor, teamOf } from './access.ts';
import { agentHas, stopAgent } from './ai/agent-chat.ts';
import { closedSince } from './calendar.mjs';
import { scoped, type Transaction } from './db.ts';
import type { Cause } from './handling.ts';
import { ClientError } from './http.ts';
import { enqueue, type Job } from './jobs.ts';
import type { NoticeKind } from './notice-kinds.ts';
import { queueReply } from './outbox.ts';
import { stopOutreach } from './outreach-stop.ts';
import { passOnTasks } from './tasks.ts';
import type { EscalationPolicy } from './workspace.ts';
import { planStops } from './platform/usage.ts';

/** A screen checks in every few seconds, so silence for this long means the person has left. */
export const presentMinutes = 15;
/** More waiting chats than this and the next one stays in the shared queue, where a supervisor sees it. */
const waitingLimit = 20;

export async function notify(
  tx: Transaction,
  workspace: string,
  people: string[],
  kind: NoticeKind,
  conversation: string,
  message: string | null = null,
) {
  await tx.query(
    `insert into notifications (workspace_id,user_id,kind,conversation_id,message_id)
     select $1,unnest($2::text[]),$3,$4,$5 on conflict do nothing`,
    [workspace, [...new Set(people)], kind, conversation, message],
  );
}

/** Tells how a chat stands now, so a busy one keeps one line and not one for each message. */
export async function notifyStanding(
  tx: Transaction,
  workspace: string,
  person: string,
  kind: 'message' | 'task',
  conversation: string,
  message: string | null = null,
) {
  await tx.query('delete from notifications where user_id=$1 and conversation_id=$2 and kind=$3', [
    person,
    conversation,
    kind,
  ]);
  await notify(tx, workspace, [person], kind, conversation, message);
}

export type HandChange = {
  chats: string[];
  /** Null puts them back in the shared queue. */
  to: string | null;
  /** Left out, each chat stays in its team. */
  team?: string | null;
  /** The person who decided it, or `system`. */
  by: string;
  action: 'conversation.taken' | 'conversation.assigned' | 'conversation.routed';
  /** The private note that says why. A person who moves a chat that somebody has must leave one. */
  note?: string | null;
  /** Only when the change itself does not show it. */
  cause?: 'replied' | 'staff_left' | 'topic' | 'overdue' | 'agent';
};
/** What a change of owner amounts to, seen from who had the chat, who has it now and who decided. */
function causeOf(had: string | null, { to, by, action }: HandChange): Cause {
  if (had === to) return 'team';
  if (action === 'conversation.routed') return 'routed';
  if (!to) return 'returned';
  if (to === by) return had ? 'taken_over' : 'taken';
  return had ? 'handed_over' : 'assigned';
}
const needReason: Cause[] = ['taken_over', 'handed_over', 'returned'];

/**
 * The one way a chat changes hands, whoever or whatever decides it. It tells the new person, stops the automatic
 * follow-ups that would talk over them, and logs who had the chat before and why it moved. How long the customer has
 * waited stays as it is. The caller has checked that this is allowed. False when nothing changed.
 */
export async function changeHands(tx: Transaction, workspace: string, change: HandChange) {
  const { chats, to, team, by, action, note } = change;
  const { rows } = await tx.query<{ id: string; assignee: string | null; team_id: string | null }>(
    'select id,assignee,team_id from conversations where id=any($1::uuid[]) order by id for no key update',
    [chats],
  );
  const changes = rows
    .map(({ id, assignee, team_id }) => {
      const moves = team !== undefined && team_id !== team;
      return {
        subject: id,
        given: assignee !== to,
        moves,
        cause: change.cause ?? causeOf(assignee, change),
        had: assignee,
        teams: { from: team_id, to: moves ? team : team_id },
        detail: {
          before: { assignee, ...(moves && { team: team_id }) },
          after: { assignee: to, ...(moves && { team }) },
          ...(note && { note }),
        },
      };
    })
    .filter(({ given, moves }) => given || moves);
  if (!changes.length) return false;
  if (!note && changes.some(({ cause }) => needReason.includes(cause)))
    throw new ClientError(409, 'reasonNeeded');
  if (team !== undefined)
    await tx.query(
      'update conversations set team_id=$2 where id=any($1::uuid[]) and team_id is distinct from $2',
      [changes.map(({ subject }) => subject), team],
    );
  const given = changes.filter((change) => change.given).map(({ subject }) => subject);
  if (given.length) {
    await tx.query(
      `update conversations set assignee=$2,assigned_at=case when $2::text is not null then now() end
       where id=any($1::uuid[])`,
      [given, to],
    );
    await tx.query(
      "update notifications set read_at=now() where conversation_id=any($1::uuid[]) and read_at is null and kind in ('unassigned','assigned','message','handover')",
      [given],
    );
    if (to) {
      await stopOutreach(tx, { conversations: given }, 'staffTook', { automaticOnly: true });
      await stopAgent(tx, workspace, given, 'taken');
      if (to !== by) for (const id of given) await notify(tx, workspace, [to], 'assigned', id, note);
    }
  }
  // With nobody holding the chat its supervisors answer for it, and another team has others.
  await passOnWarnings(tx, workspace, to ? given : changes.map(({ subject }) => subject), change);
  await tx.query(
    `insert into conversation_transfers
       (workspace_id,conversation_id,from_user,to_user,from_team,to_team,by_user,cause,note_id,at)
     select $1,c.chat,c.had,$2,c.from_team,c.to_team,$3,c.cause,$4,
       greatest(clock_timestamp(),(select max(l.at)+interval '1 microsecond' from conversation_transfers l
         where l.workspace_id=$1 and l.conversation_id=c.chat))
     from jsonb_to_recordset($5::jsonb) c(chat uuid,had text,from_team uuid,to_team uuid,cause text)`,
    [
      workspace,
      to,
      by === 'system' ? null : by,
      note ?? null,
      JSON.stringify(
        changes.map(({ subject, had, teams, cause }) => ({
          chat: subject,
          had,
          from_team: teams.from,
          to_team: teams.to,
          cause,
        })),
      ),
    ],
  );
  // Somebody who leaves gives up all their tasks at once, after their deals.
  if (change.cause !== 'staff_left')
    await passOnTasks(
      tx,
      workspace,
      by,
      changes.map(({ subject }) => subject),
    );
  await auditAll(
    tx,
    workspace,
    by,
    action,
    changes.map(({ subject, detail }) => ({ subject, detail })),
  );
  return true;
}

/** A warning about a late reply follows the chat to whoever has to write it now. */
async function passOnWarnings(tx: Transaction, workspace: string, chats: string[], { to, by }: HandChange) {
  await tx.query(
    `update notifications n set read_at=now() where conversation_id=any($1::uuid[]) and read_at is null
       and (kind='reply-due' or kind='reply-overdue' and not exists (select 1 from memberships m
         where (m.workspace_id,m.user_id)=(n.workspace_id,n.user_id) and m.role in ('owner','manager')))`,
    [chats],
  );
  const { rows } = await tx.query<{ id: string; overdue: boolean }>(
    `select conversation_id id,escalated_at is not null overdue from inbox_escalations
     where conversation_id=any($1::uuid[]) and warned_at is not null`,
    [chats],
  );
  for (const { id, overdue } of rows) {
    const people = to ? [to] : await supervisors(tx, id);
    await notify(
      tx,
      workspace,
      people.filter((person) => person !== by),
      overdue ? 'reply-overdue' : 'reply-due',
      id,
    );
  }
}

/** The owner and every supervisor who can open this chat. */
export const supervisors = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<{ user_id: string }>(
      `select m.user_id from memberships m join conversations c on c.workspace_id=m.workspace_id and c.id=$1
       where m.revoked_at is null and m.role in ('owner','manager') and ${opensFor('m', 'c')}`,
      [conversation],
    )
  ).rows.map(({ user_id }) => user_id);

/** One choice at a time, or two arrivals would both pick the same person as the least busy. */
export const holdSharing = (tx: Transaction, workspace: string) =>
  tx.query('select pg_advisory_xact_lock(hashtextextended($1,230024))', [workspace]);

/** Where a business uses shifts, new chats go to people who have started one and are not on a break. */
export const onDuty = (
  member: string,
) => `(not (select (w.attendance_policy->>'shifts')::boolean from workspaces w
    where w.id=${member}.workspace_id) or exists (select 1 from shifts s
    where (s.workspace_id,s.user_id)=(${member}.workspace_id,${member}.user_id)
      and s.ended_at is null and s.flagged_at is null and s.on_break_since is null))`;

/** The first of these people who still works here and can open the chat, or else everyone who supervises it. */
export async function inCharge(tx: Transaction, conversation: string, people: (string | null)[]) {
  const { rows } = await tx.query<{ user_id: string }>(
    `select m.user_id from memberships m join conversations c on c.workspace_id=m.workspace_id and c.id=$1
     where m.user_id=any($2::text[]) and m.revoked_at is null and ${opensFor('m', 'c')}
     order by array_position($2::text[],m.user_id) limit 1`,
    [conversation, people.filter(Boolean)],
  );
  return rows[0] ? [rows[0].user_id] : supervisors(tx, conversation);
}

/** Team first, then a shared language, then whoever has the least waiting, then whoever was given a chat longest ago. */
export async function nextPerson(
  tx: Transaction,
  workspace: string,
  team: string | null,
  language: string | null,
  except: string | null = null,
) {
  await holdSharing(tx, workspace);
  const { rows } = await tx.query<{ user_id: string }>(
    `select m.user_id from memberships m
     cross join lateral (select count(*) filter (where c.waiting_since is not null) waiting,
         count(*) filter (where c.last_message_at>now()-interval '1 day') active,max(c.assigned_at) latest
       from conversations c where (c.workspace_id,c.assignee)=(m.workspace_id,m.user_id)) work
     where m.workspace_id=$1 and m.user_id is distinct from $4 and m.revoked_at is null and m.away_since is null and ${onDuty('m')}
       and m.seen_at>now()-make_interval(mins=>${presentMinutes}) and work.waiting<${waitingLimit}
       and case when $2::uuid is not null
         then m.role in ('agent','manager','owner') and exists (select 1 from team_members t
           where (t.workspace_id,t.team_id,t.user_id)=(m.workspace_id,$2::uuid,m.user_id))
         else m.role='agent' or (m.role in ('owner','manager') and not exists (select 1 from memberships a
           where a.workspace_id=m.workspace_id and a.role='agent' and a.revoked_at is null)) end
     order by case when $3::text=any(m.languages) then 0 when m.languages='{}' then 1 else 2 end,
       work.waiting,work.active,work.latest nulls first,m.user_id limit 1`,
    [workspace, team, language, except],
  );
  return rows[0]?.user_id ?? null;
}

/** The person already dealing with a customer keeps them. A new chat goes to someone who is here, or to the shared queue. */
export async function routeConversation(
  tx: Transaction,
  workspace: string,
  conversation: string,
  message: string,
  acknowledges = true,
) {
  const { rows } = await tx.query<{
    assignee: string | null;
    team_id: string | null;
    language: string | null;
    auto_assign: boolean;
    acknowledges: boolean;
  }>(
    `select c.assignee,${teamOf('c')} team_id,c.language,w.auto_assign,
       c.channel_id is not null and coalesce((w.away_reply->>'on')::boolean,false) acknowledges
     from conversations c join workspaces w on w.id=c.workspace_id where c.id=$1 for no key update of c`,
    [conversation],
  );
  const chat = rows[0];
  if (acknowledges && chat.acknowledges) await enqueue(tx, workspace, 'away.reply', conversation, 5);
  if (chat.assignee) return notifyStanding(tx, workspace, chat.assignee, 'message', conversation, message);
  const person = chat.auto_assign ? await nextPerson(tx, workspace, chat.team_id, chat.language) : null;
  if (!person) return notify(tx, workspace, await supervisors(tx, conversation), 'unassigned', conversation);
  await changeHands(tx, workspace, {
    chats: [conversation],
    to: person,
    by: 'system',
    action: 'conversation.routed',
  });
}

/** Gives a chat whose reply is late to the next free person. With nobody free it stays with whoever has it. */
export async function passOnLate(tx: Transaction, workspace: string, conversation: string) {
  const { rows } = await tx.query<{
    assignee: string | null;
    team_id: string | null;
    language: string | null;
  }>(
    `select assignee,${teamOf('c')} team_id,language from conversations c
     where id=$1 and waiting_since is not null and not ${agentHas('c')} for no key update`,
    [conversation],
  );
  const chat = rows[0];
  // An answer that is still on its way was written, so the chat stays with whoever wrote it.
  if (!chat) return;
  const person = await nextPerson(tx, workspace, chat.team_id, chat.language, chat.assignee);
  if (!person) return;
  await changeHands(tx, workspace, {
    chats: [conversation],
    to: person,
    by: 'system',
    action: 'conversation.routed',
    cause: 'overdue',
  });
}

/** Runs when someone comes back or frees up. Each chat is its own transaction, so one stuck chat holds up nothing else. */
export async function drainQueue({ workspace_id: workspace }: Job) {
  for (let turn = 0; turn < 200; turn++) {
    const moved = await scoped('', workspace, async (tx) => {
      const { rows } = await tx.query<{ id: string; team_id: string | null; language: string | null }>(
        `select id,${teamOf('c')} team_id,language from conversations c where assignee is null and waiting_since is not null
           and (select auto_assign from workspaces where id=$1) and not ${agentHas('c')}
         order by waiting_since,id offset $2 limit 1 for no key update skip locked`,
        [workspace, turn],
      );
      if (!rows.length) return 'done';
      const person = await nextPerson(tx, workspace, rows[0].team_id, rows[0].language);
      if (!person) return 'nobody';
      await changeHands(tx, workspace, {
        chats: [rows[0].id],
        to: person,
        by: 'system',
        action: 'conversation.routed',
      });
      return 'moved';
    });
    if (moved === 'done') return;
    if (moved === 'moved') turn--;
  }
}

/** Asks for the shared queue to be dealt out again, but only when it holds something. */
export async function freeUp(tx: Transaction, workspace: string) {
  const { rows } = await tx.query(
    'select 1 from conversations where assignee is null and waiting_since is not null limit 1',
  );
  if (rows.length) await enqueue(tx, workspace, 'queue.drain', workspace);
}

/**
 * Notes that this person's screen is open. Returning after a gap deals out whatever was waiting.
 * It runs by itself, because two requests that both hold a shared lock on the member would block each other here.
 */
export async function checkIn(workspace: string, actor: string) {
  const returned = await scoped(actor, workspace, async (tx) => {
    const { rows } = await tx.query<{ returned: boolean }>(
      `with before as (select seen_at from memberships where workspace_id=$1 and user_id=$2)
     update memberships m set seen_at=now() from before
     where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null
       and (before.seen_at is null or before.seen_at<now()-interval '1 minute')
     returning m.away_since is null and (before.seen_at is null
       or before.seen_at<now()-make_interval(mins=>${presentMinutes})) returned`,
      [workspace, actor],
    );
    return rows[0]?.returned;
  });
  if (returned) await scoped('', workspace, (tx) => freeUp(tx, workspace));
}

export type AwayReply = { on: boolean; en: string; ar: string };

/** Tells a customer who writes after hours that a person will answer. Never counted as that person's answer. */
export async function acknowledge(
  { workspace_id: workspace, subject: conversation }: Job,
  clock = new Date(),
) {
  await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{
      language: 'en' | 'ar' | null;
      locale: 'en' | 'ar';
      waiting: boolean;
      away_replied_at: Date | null;
      away_reply: AwayReply | null;
      time_zone: string;
      escalation_policy: EscalationPolicy;
    }>(
      `select c.language,w.locale,c.waiting_since is not null waiting,c.away_replied_at,w.away_reply,w.time_zone,w.escalation_policy
       from conversations c join workspaces w on w.id=c.workspace_id where c.id=$1 for no key update of c`,
      [conversation],
    );
    const chat = rows[0];
    if (!chat?.waiting || !chat.away_reply?.on) return;
    const { hours, holidays } = chat.escalation_policy;
    const closed = closedSince(clock.toISOString(), chat.time_zone, hours, holidays);
    if (!closed || (chat.away_replied_at && chat.away_replied_at.getTime() >= Date.parse(closed))) return;
    if (await planStops(tx, workspace, 'messages')) return;
    await tx.query('update conversations set away_replied_at=$2 where id=$1', [
      conversation,
      clock.toISOString(),
    ]);
    await queueReply(tx, workspace, conversation, chat.away_reply[chat.language ?? chat.locale]);
  });
}
