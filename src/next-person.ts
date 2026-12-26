import { teamOf } from './access.ts';
import { plainWords } from './ai/text.ts';
import { isAbout, openDeals } from './deal-facts.ts';
import type { Transaction } from './db.ts';

/** A screen checks in every few seconds, so silence for this long means the person has left. */
export const presentMinutes = 15;
/** For this long after somebody last looked, a screen that is open behind another window keeps them here. */
const besideHours = 2;
/** Whether this person has a screen open that they looked at lately. */
export const isHere = (
  member: string,
) => `coalesce(${member}.seen_at>now()-make_interval(mins=>${presentMinutes})
  or (${member}.screen_at>now()-interval '3 minutes' and ${member}.seen_at>now()-make_interval(hours=>${besideHours})),false)`;

const usesShifts = (member: string) => `coalesce((select (w.attendance_policy->>'shifts')::boolean
  from workspaces w where w.id=${member}.workspace_id),false)`;
const shiftsOf = (member: string) =>
  `shifts s where (s.workspace_id,s.user_id)=(${member}.workspace_id,${member}.user_id)`;
const running = 's.ended_at is null and s.flagged_at is null';

/** Where a business uses shifts, new chats go to people who have started one and are not on a break. */
export const onDuty = (member: string) =>
  `(not ${usesShifts(member)} or exists (select 1 from ${shiftsOf(member)} and ${running} and s.on_break_since is null))`;

/** Whether this business uses shifts and this person has none that runs. A break is not the end of one. */
export const offShift = (member: string) =>
  `(${usesShifts(member)} and not exists (select 1 from ${shiftsOf(member)} and ${running}))`;

/**
 * Since when this person has been away, on a break, off shift or without a screen. Null for somebody who is here. A
 * screen left open says that it is open for as long as it stands there, so it counts no longer than it keeps them here.
 */
export const absentSince = (member: string) => `nullif(least(${member}.away_since,
  case when ${usesShifts(member)} then coalesce((select coalesce(s.on_break_since,'infinity') from ${shiftsOf(member)} and ${running}),
    (select max(coalesce(s.ended_at,s.flagged_at)) from ${shiftsOf(member)}),'-infinity') end,
  case when not ${isHere(member)} then coalesce(
    greatest(${member}.seen_at,least(coalesce(${member}.screen_at,${member}.seen_at),${member}.seen_at+interval '${besideHours} hours')),'-infinity') end),'infinity')`;

/** Why somebody is passed over: the first of these that holds, or null for a person who can take a chat now. */
export type Skipped = 'role' | 'team' | 'busy' | 'off' | 'break' | 'gone' | 'full' | null;
/** 0 handles it, 1 named none and takes any, 2 named others only. */
type Fit = 0 | 1 | 2;
export type Standing = {
  id: string;
  name: string;
  skipped: Skipped;
  subject: Fit;
  language: Fit;
  open: number;
  limit: number;
};
export type Wanted = { team: string | null; subject: string | null; language: string | null };

/** A chat takes up room while the customer waits, and for a day after its last message. */
const isOpen = `c.resolved_at is null and (c.waiting_since is not null or c.last_message_at>now()-interval '1 day')`;

/**
 * Everybody who works here, in the order in which they would be given this chat, and why the others are passed over.
 * Whoever handles the subject comes first, then those who take any, then the rest. Within each, the language decides in
 * the same way, and after it whose turn it is or who has the most room. A chat never leaves its team by itself.
 * The settings show the same list, so what they say is what happens.
 */
export async function standing(tx: Transaction, workspace: string, { team, subject, language }: Wanted) {
  const { rows } = await tx.query<Standing>(
    `select id,name,skipped,subject,language,open,"limit" from (
       select m.user_id id,m.name,work.open,work.waiting,work.latest,turn.at turn,w.share_by,
         coalesce(m.chat_limit,w.chat_limit) "limit",
         case when $2::uuid is null and m.role<>'agent' and exists (select 1 from memberships a
             where a.workspace_id=m.workspace_id and a.role='agent' and a.revoked_at is null) then 'role'
           when $2::uuid is not null and not exists (select 1 from team_members t
             where (t.workspace_id,t.team_id,t.user_id)=(m.workspace_id,$2::uuid,m.user_id)) then 'team'
           when m.away_since is not null then 'busy'
           when not ${onDuty('m')} then case when exists (select 1 from ${shiftsOf('m')} and ${running}) then 'break' else 'off' end
           when not ${isHere('m')} then 'gone'
           when work.open>=coalesce(m.chat_limit,w.chat_limit) then 'full' end skipped,
         case when $3::uuid is null or exists (select 1 from member_subjects h
             where (h.workspace_id,h.user_id,h.subject_id)=(m.workspace_id,m.user_id,$3::uuid)) then 0
           when not exists (select 1 from member_subjects h where (h.workspace_id,h.user_id)=(m.workspace_id,m.user_id)) then 1
           else 2 end subject,
         case when $4::text is null or $4::text=any(m.languages) then 0 when m.languages='{}' then 1 else 2 end language
       from memberships m join workspaces w on w.id=m.workspace_id
       cross join lateral (select count(*) filter (where ${isOpen})::int open,
           count(*) filter (where c.waiting_since is not null)::int waiting,max(c.assigned_at) latest
         from conversations c where (c.workspace_id,c.assignee)=(m.workspace_id,m.user_id)) work
       cross join lateral (select max(l.at) at from conversation_transfers l where (l.workspace_id,l.to_user)=(m.workspace_id,m.user_id)
         and l.cause in ('routed','overdue','holder_away')) turn
       where m.workspace_id=$1 and m.revoked_at is null and m.role in ('agent','manager','owner')
     ) p
     order by skipped is not null,subject,language,
       case when share_by='turn' then turn end nulls first,
       case when share_by='capacity' then "limit"-open end desc,
       case when share_by='capacity' then waiting end,latest nulls first,id`,
    [workspace, team, subject, language],
  );
  return rows;
}

/** Newest first, and enough to find what a customer said they are here for. */
const newestMessages = 20;

/**
 * What a chat is about, in the subjects of the business: an item the customer names, else one they were offered, else
 * their newest label, else the channel they wrote on.
 */
export async function subjectOf(tx: Transaction, conversation: string) {
  const { rows: items } = await tx.query<{ subject: string; words: string[]; offered: boolean }>(
    `select p.subject_id subject,array[i.name,i.sku] words,exists (select 1 from opportunities o
       where o.conversation_id=$1 and o.stage in ${openDeals} and ${isAbout('o', 'i.id')}) offered
     from subject_pointers p join products i on (i.workspace_id,i.id)=(p.workspace_id,p.product_id) where i.active`,
    [conversation],
  );
  if (items.length) {
    const { rows: said } = await tx.query<{ text: string }>(
      `select m.text from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
       where m.conversation_id=$1 and m.direction='incoming' and m.created_at>=coalesce(c.waiting_since,now()-interval '1 day')
       order by m.created_at desc,m.arrival desc limit ${newestMessages}`,
      [conversation],
    );
    for (const { text } of said) {
      const heard = ` ${wordsOf(text)} `;
      const [named] = items
        .flatMap(({ subject, words }) => words.map((word) => ({ subject, word: wordsOf(word) })))
        .filter(({ word }) => word && heard.includes(` ${word} `))
        // The longest name wins, so that "Road bike 54" is not taken for "Road bike".
        .sort((one, other) => other.word.length - one.word.length);
      if (named) return named.subject;
    }
    const offer = items.find(({ offered }) => offered);
    if (offer) return offer.subject;
  }
  const { rows } = await tx.query<{ subject: string }>(
    `select p.subject_id subject from conversations c
       join subject_pointers p on p.workspace_id=c.workspace_id
       left join channels n on (n.workspace_id,n.id)=(p.workspace_id,p.channel_id) and n.archived_at is null and n.id=c.channel_id
       left join (contact_labels h join labels l on (l.workspace_id,l.id)=(h.workspace_id,h.label_id) and l.archived_at is null)
         on (h.workspace_id,h.label_id,h.contact_id)=(p.workspace_id,p.label_id,c.contact_id) and h.removed_at is null
     where c.id=$1 and (n.id is not null or h.label_id is not null)
     order by h.applied_at desc nulls last,p.id limit 1`,
    [conversation],
  );
  return rows[0]?.subject ?? null;
}
const wordsOf = (text: string) =>
  plainWords(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** What this chat asks of the person who gets it. */
export async function wantedFor(tx: Transaction, conversation: string): Promise<Wanted> {
  const { rows } = await tx.query<Omit<Wanted, 'subject'>>(
    `select ${teamOf('c')} team,c.language from conversations c where c.id=$1`,
    [conversation],
  );
  return { ...rows[0], subject: await subjectOf(tx, conversation) };
}
