import { z } from 'zod';
import { audit, requireConversation } from '../access.ts';
import { followupInstant } from '../calendar.mjs';
import {
  choiceOf,
  type ContactField,
  type FieldValue,
  fieldsOf,
  readValue,
  writeValues,
} from '../custom-fields.ts';
import type { Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import type { Language } from '../outreach-text.ts';
import { coveredField } from '../product-attributes.ts';
import { addTask } from '../tasks.ts';
import type { AgentNotes } from './agent-chat.ts';
import type { Line } from './drafts.ts';
import { agreesToContact, saysYes } from './hearing.ts';
import { numbersIn, plainWords } from './text.ts';

/** What a customer can want that is worth writing down. */
export const intents = ['purchase', 'question', 'access', 'payment', 'refund', 'complaint'] as const;
export type Intent = (typeof intents)[number];
const mostDetails = 12;
const year = 366 * 86_400_000;

/** What the agent has to know about a customer besides the conversation. */
export type Customer = {
  contact: string;
  /** Every field of the business with what it holds, in the order of the business. */
  fields: ContactField[];
  /** The date field that what they buy has to last until. */
  until: string | null;
  /** The calendar day of the business. */
  today: string;
  /** The customer's own zone where it is known. */
  zone: string;
};
export async function customerOf(tx: Transaction, conversation: string): Promise<Customer> {
  const { rows } = await tx.query<Omit<Customer, 'until'>>(
    `select p.id contact,${fieldsOf('p')} fields,to_char(now() at time zone w.time_zone,'YYYY-MM-DD') today,
       coalesce(p.time_zone,w.time_zone) "zone"
     from conversations c join workspaces w on w.id=c.workspace_id
       join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id) where c.id=$1`,
    [conversation],
  );
  return { ...rows[0], until: await coveredField(tx) };
}

const bounded = (text: string, word: string) =>
  ` ${text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `.includes(
    ` ${word.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `,
  );
const names = (one: string, text: string) =>
  !!plainWords(one).trim() && bounded(plainWords(text), plainWords(one));

/** The newest message of the customer that holds these words, or -1. */
export function whereSaid(lines: Line[], words: string) {
  const said = plainWords(words);
  return said
    ? lines.findLastIndex(({ from, text }) => from === 'customer' && plainWords(text).includes(said))
    : -1;
}
const askedBefore = (lines: Line[], at: number) =>
  lines.slice(0, at).findLast(({ from }) => from === 'business')?.text ?? '';

const monthNames = (month: number) =>
  ['en-GB', 'ar-EG', 'ar-SY'].flatMap((locale) => {
    const name = plainWords(
      new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2024, month - 1, 1)),
      ),
    );
    return locale === 'en-GB' ? [name, name.slice(0, 3)] : [name];
  });
/** Whether somebody wrote this day themselves. A year that they left out has to be the next one with that day. */
function writesDay(text: string, day: string, today: string) {
  const [ofYear, month, date] = day.split('-').map(Number);
  const numbers = numbersIn(text)
    .flatMap((one) => one.split(/[.,]/))
    .map(Number);
  if (!numbers.includes(date)) return false;
  if (!numbers.includes(month) && !monthNames(month).some((name) => names(name, text))) return false;
  const years = numbers.filter((one) => one >= 1900);
  return years.length
    ? years.includes(ofYear)
    : numbers.includes(ofYear % 100) || (day >= today && Date.parse(day) - Date.parse(today) < year);
}

export type Fact = { field: ContactField; value: Exclude<FieldValue, null>; message: string; said: string };
/**
 * What the model read about the customer, kept only where the customer's own words say it: the value itself, or a yes
 * to our question that named exactly this choice.
 */
export function factsFrom(
  told: { field: string; value: string; said: string }[],
  { fields, today }: Pick<Customer, 'fields' | 'today'>,
  lines: Line[],
  reviewed?: string,
): Fact[] {
  const from = lines.findIndex(({ id }) => id === reviewed);
  const found = new Map<string, Fact>();
  for (const { field: ref, value: given, said } of told) {
    const field = fields[Number(/^F(\d+)$/.exec(ref.trim())?.[1] ?? 0) - 1];
    const at = whereSaid(lines, said);
    const message = lines[at]?.id;
    if (!field || !message || at <= from) continue;
    const keep = (value: FieldValue | undefined) => {
      if (value !== null && value !== undefined) found.set(field.id, { field, value, message, said });
    };
    if (field.type === 'choice') {
      const option = choiceOf(field, given.trim());
      if (!option || option.retired) continue;
      const named = (text: string) =>
        field.options.filter((one) => [one.en, one.ar, one.value].some((name) => names(name, text)));
      const question = askedBefore(lines, at);
      const offered = named(question);
      if (
        named(said).includes(option) ||
        (saysYes(lines[at].text) && /[?؟]/.test(question) && offered.length === 1 && offered[0] === option)
      )
        keep(option.value);
      continue;
    }
    const value = readValue(field, given);
    if (value === null || value === undefined) continue;
    if (
      field.type === 'number'
        ? numbersIn(said).some((one) => Number(one.replace(/,(?=\d{3})/g, '')) === value)
        : field.type === 'date'
          ? writesDay(said, String(value), today)
          : names(String(value), said)
    )
      keep(value);
  }
  return [...found.values()];
}

type Followup = NonNullable<AgentNotes['followup']>;
/**
 * When a customer agreed to hear from the business again. Only what they wrote since the last answer counts, so one yes
 * is never taken twice. A time that they did not write themselves stays empty.
 */
export function followupFrom(
  { agreed, said, date, time }: { agreed: boolean; said: string; date: string; time: string },
  zone: string,
  lines: Line[],
): Followup | null {
  const at = agreed ? whereSaid(lines, said) : -1;
  if (at <= lines.findLastIndex(({ from }) => from === 'business') || !lines[at]?.id) return null;
  const question = askedBefore(lines, at);
  const { text, id } = lines[at];
  if (!agreesToContact(text, question)) return null;
  const hour = Number(time.split(':')[0]);
  const wrote = numbersIn(`${text}\n${question}`).some((one) => parseInt(one, 10) % 12 === hour % 12);
  let when: string | null = null;
  if (/^\d{2}:\d{2}$/.test(time) && wrote)
    try {
      when = followupInstant(`${date}T${time}`, zone);
    } catch (error) {
      // A day or an hour that does not exist is the same as none.
      if (!(error instanceof RangeError)) throw error;
    }
  const ahead = when ? Date.parse(when) - Date.now() : 0;
  return { said: said.trim().slice(0, 300), at: ahead > 0 && ahead < year ? when : null, message: id };
}

type News = {
  purpose: string;
  /** The message that this turn answers. */
  message: string;
  details: { name: string; said: string }[];
  product: { name: string; why: string } | null;
  followup: Followup | null;
  compared: string | null;
  /** The field that the reply asks for. */
  asks: string | null;
};
/** Adds what one turn brought. What a person wrote stays, and so does what they left out, until something new is said. */
export function learn(before: AgentNotes, news: News, lines: Line[]): AgentNotes {
  const from = lines.findIndex(({ id }) => id === before.reviewed);
  const details = new Map((before.details ?? []).map((one) => [plainWords(one.name), one]));
  for (const { name, said } of news.details) {
    const at = whereSaid(lines, said);
    const key = plainWords(name);
    if (at <= from || !key || details.get(key)?.edited) continue;
    details.set(key, {
      ...{ name: name.trim().slice(0, 40), said: said.trim().slice(0, 300) },
      message: lines[at].id,
    });
  }
  const intent = intents.find((one) => one === news.purpose);
  const kept = [...details.values()];
  return {
    ...before,
    intent:
      intent && !before.intent?.edited
        ? before.intent?.purpose === intent
          ? before.intent
          : { purpose: intent, message: news.message }
        : (before.intent ?? null),
    // The oldest go first, and never what a person wrote.
    details: kept
      .filter((one, index) => one.edited || index >= kept.length - mostDetails)
      .slice(-mostDetails * 2),
    product:
      news.product && !before.product?.edited
        ? { ...news.product, message: news.message }
        : (before.product ?? null),
    followup:
      // A yes without a time does not undo a time that was agreed.
      news.followup && !before.followup?.edited && (news.followup.at || !before.followup?.at)
        ? { ...news.followup, task: before.followup?.task }
        : (before.followup ?? null),
    ...(news.compared && { compared: [...(before.compared ?? []), news.compared] }),
    ...(news.asks && {
      questions: { ...before.questions, [news.asks]: (before.questions?.[news.asks] ?? 0) + 1 },
    }),
  };
}

/** Puts what the customer said into their fields, for every place that reads those. A value that a person entered stays. */
export async function keepFacts(tx: Transaction, workspace: string, contact: string, facts: Fact[]) {
  if (!facts.length) return;
  // A form that was opened before this is refused when it is saved, and would otherwise undo it.
  await tx.query('select 1 from contacts where id=$1 for no key update', [contact]);
  const { rows } = await tx.query<{ field: string; value: FieldValue }>(
    `select field_id field,coalesce(to_jsonb(text_value),to_jsonb(trim_scale(number_value)),to_jsonb(date_value)) "value"
     from contact_field_values where contact_id=$1`,
    [contact],
  );
  const news = facts.filter(
    ({ field, value }) => !rows.some((row) => row.field === field.id && row.value === value),
  );
  const written = await writeValues(
    tx,
    workspace,
    news.map(({ field, value, message }) => ({ contact, field, value, message })),
  );
  if (!written.length) return;
  await tx.query('update contacts set updated_at=clock_timestamp() where id=$1', [contact]);
  await audit(tx, workspace, 'system', 'contact.learned', contact, { after: { fields: written.length } });
}

const reminder: Record<Language, string> = {
  en: 'Write to the customer, as agreed in the chat: “{said}”',
  ar: 'اكتب إلى العميل كما اتُفق في المحادثة: «{said}»',
};
/**
 * Keeps one open task at the agreed time, so that somebody writes even if the agent does not. It returns the notes with
 * the task in them.
 */
export async function planFollowup(
  tx: Transaction,
  workspace: string,
  conversation: string,
  actor: string,
  before: AgentNotes,
  after: AgentNotes,
): Promise<AgentNotes> {
  const [had, now] = [before.followup, after.followup];
  if (had?.at === now?.at && !!had?.task === !!now?.at) return after;
  const by = actor === 'system' ? null : actor;
  const { rows } = await tx.query<{ id: string }>(
    "select id from tasks where id=$1 and status='scheduled' for update",
    [had?.task ?? null],
  );
  const open = rows[0]?.id;
  const ahead = now?.at && Date.parse(now.at) > Date.now() ? now.at : null;
  if (!now || !ahead) {
    if (open)
      await tx.query(
        "update tasks set status='cancelled',reason='The agreed time was taken out of the notes',closed_at=now(),closed_by=$2 where id=$1",
        [open, by],
      );
    return now ? { ...after, followup: { ...now, task: undefined } } : after;
  }
  if (open) {
    if (had?.at !== ahead)
      await tx.query(
        `with moved as (insert into task_changes (workspace_id,task_id,actor,old_due_at,new_due_at,old_owner,new_owner,reason)
           select workspace_id,id,$2,due_at,$3,owner_id,owner_id,'A new time was agreed' from tasks
           where id=$1 and due_at<>$3::timestamptz)
         update tasks set due_at=$3 where id=$1`,
        [open, by, ahead],
      );
    return { ...after, followup: { ...now, task: open } };
  }
  const { rows: place } = await tx.query<{ locale: Language }>('select locale from workspaces where id=$1', [
    workspace,
  ]);
  const task = await addTask(tx, workspace, {
    ...{ conversation_id: conversation, due: ahead, owner: null },
    note: reminder[place[0].locale].replace('{said}', () => now.said),
  });
  await audit(tx, workspace, actor, 'followup', task);
  return { ...after, followup: { ...now, task } };
}

/** The customer agreed in their own words, which is the proof that a later message needs. */
export const recordAgreed = async (tx: Transaction, workspace: string, message: string) => {
  const { rows } = await tx.query<{ conversation: string }>(
    `insert into conversation_consent_events (workspace_id,conversation_id,id,purpose,status,source,verified_at,message_id)
     select m.workspace_id,m.conversation_id,gen_random_uuid(),'sales-followup','opt-in','Customer message',
       least(m.created_at,now()),m.id from messages m where m.id=$1
       and not exists (select 1 from conversation_consent_events e where e.message_id=m.id and e.status='opt-in')
     returning conversation_id conversation`,
    [message],
  );
  if (rows[0]) await audit(tx, workspace, 'system', 'consent.sales-followup.opt-in', rows[0].conversation);
};

/** The approved links and offers that really went to this customer, with the message that carried each. */
export const linksSent = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<{ title: string; message: string; at: string }>(
      `select title,message,at from (select distinct on (x->>'kind',x->>'id') x->>'title' title,m.id message,m.created_at at
         from ai_drafts d join messages m on (m.workspace_id,m.id)=(d.workspace_id,d.message_id)
           cross join jsonb_array_elements(d.sources) x
         where d.conversation_id=$1 and d.state='used' and x->>'kind' in ('link','quote') and has_left(m.state)
         order by x->>'kind',x->>'id',m.created_at desc) s order by at desc limit 10`,
      [conversation],
    )
  ).rows;

/** The notes of one chat as staff read them, or null where the agent never wrote any. */
export async function notesIn(tx: Transaction, conversation: string) {
  const { rows } = await tx.query<{
    notes: AgentNotes;
    version: number;
    by: string | null;
    at: string | null;
    contact: string;
  }>(
    `select a.notes,a.notes_version "version",m.name "by",a.notes_at at,c.contact_id contact
     from agent_chats a join conversations c on (c.workspace_id,c.id)=(a.workspace_id,a.conversation_id)
       left join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.notes_by) where a.conversation_id=$1`,
    [conversation],
  );
  if (!rows[0]) return null;
  const { notes, version, by, at, contact } = rows[0];
  const { rows: values } = await tx.query<
    Pick<ContactField, 'id' | 'en' | 'ar' | 'type' | 'options' | 'value'> & { message: string; chat: string }
  >(
    `select f.id,f.label_en en,f.label_ar ar,f.type,f.options,m.id message,m.conversation_id chat,
       coalesce(to_jsonb(v.text_value),to_jsonb(trim_scale(v.number_value)),to_jsonb(v.date_value)) "value"
     from contact_field_values v join custom_fields f on (f.workspace_id,f.id)=(v.workspace_id,v.field_id)
       join messages m on (m.workspace_id,m.id)=(v.workspace_id,v.message_id)
     where v.contact_id=$1 and f.archived_at is null order by f.position,f.id`,
    [contact],
  );
  const { intent = null, details = [], product = null, followup = null } = notes;
  return {
    ...{ intent, details, product, followup, values },
    links: await linksSent(tx, conversation),
    version,
    by,
    at,
  };
}
export type NotesView = NonNullable<Awaited<ReturnType<typeof notesIn>>>;

const words = (longest: number) => z.string().trim().min(1).max(longest);
export const notesAction = z.object({
  action: z.literal('agent-notes'),
  conversation: uuid,
  /** The notes as the form showed them. Anything newer is not overwritten. */
  version: z.number().int().min(0),
  intent: z.enum(intents).nullable(),
  details: z
    .strictObject({ name: words(40), said: words(300) })
    .array()
    .max(mostDetails * 2)
    .refine(
      (rows) => new Set(rows.map(({ name }) => plainWords(name))).size === rows.length,
      'optionRepeated',
    ),
  product: z.strictObject({ name: words(200), why: z.string().trim().max(500) }).nullable(),
  followup: z.strictObject({ said: words(300), at: z.iso.datetime().nullable() }).nullable(),
});

const minute = (at: string | null | undefined) => (at ? Math.floor(Date.parse(at) / 60_000) : null);
/** Keeps what a person wrote in the notes. What they changed is theirs from then on. */
export async function editNotes(
  tx: Transaction,
  workspace: string,
  actor: string,
  { conversation, version, ...given }: Omit<z.infer<typeof notesAction>, 'action'>,
) {
  await requireConversation(tx, conversation);
  const { rows } = await tx.query<{ notes: AgentNotes; version: number }>(
    'select notes,notes_version "version" from agent_chats where conversation_id=$1 for update',
    [conversation],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: conversation });
  if (rows[0].version !== version) throw new ClientError(409, 'notesChanged');
  const { notes: before } = rows[0];
  const { rows: newest } = await tx.query<{ id: string }>(
    "select id from messages where conversation_id=$1 and direction='incoming' order by arrival desc limit 1",
    [conversation],
  );
  const edited = true as const;
  const { intent, details, product, followup } = given;
  if (
    followup?.at &&
    minute(followup.at) !== minute(before.followup?.at) &&
    Date.parse(followup.at) <= Date.now()
  )
    throw new ClientError(400, 'past');
  const after: AgentNotes = {
    ...before,
    reviewed: newest[0]?.id,
    intent: intent && (intent === before.intent?.purpose ? before.intent : { purpose: intent, edited }),
    details: details.map(
      (one) =>
        before.details?.find(({ name, said }) => name === one.name && said === one.said) ?? {
          ...one,
          edited,
        },
    ),
    product:
      product &&
      (product.name === before.product?.name && product.why === before.product.why
        ? before.product
        : { ...product, edited }),
    followup:
      followup &&
      (followup.said === before.followup?.said && minute(followup.at) === minute(before.followup.at)
        ? before.followup
        : { ...followup, task: before.followup?.task, edited }),
  };
  const kept = await planFollowup(tx, workspace, conversation, actor, before, after);
  await tx.query(
    `update agent_chats set notes=$2::jsonb,notes_version=notes_version+1,notes_by=$3,notes_at=now() where conversation_id=$1`,
    [conversation, JSON.stringify(kept), actor],
  );
  await audit(tx, workspace, actor, 'agent.noted', conversation);
  return { id: conversation };
}
