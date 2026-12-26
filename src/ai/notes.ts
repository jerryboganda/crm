import { z } from 'zod';
import { audit, inScope, requireConversation } from '../access.ts';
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
import { leaveMissed } from '../outreach-hand.ts';
import type { Language } from '../outreach-text.ts';
import { stopOutreach } from '../outreach-stop.ts';
import { coveredField } from '../product-attributes.ts';
import { addTask } from '../tasks.ts';
import { likelyZone } from '../zones.ts';
import type { AgentNotes } from './agent-chat.ts';
import type { Line } from './drafts.ts';
import { agreesToContact, saysYes } from './hearing.ts';
import { numbersIn, plainWords } from './text.ts';

/** What a customer can want that is worth writing down. */
export const intents = [
  'purchase',
  'question',
  'access',
  'activation',
  'payment',
  'refund',
  'complaint',
] as const;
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
  /** The customer's own zone, or the one of the business where nobody knows it. */
  zone: string;
  /** Whether somebody stated it, or it follows from the country or the number. */
  zoneKnown: boolean;
  /** When the business does not write to anybody, on the customer's clock. */
  quiet: { from: string; to: string };
};
export async function customerOf(tx: Transaction, conversation: string): Promise<Customer> {
  const { rows } = await tx.query<
    Pick<Customer, 'contact' | 'fields' | 'today' | 'quiet'> & {
      own: string | null;
      ours: string;
      country: string | null;
      phones: string[];
    }
  >(
    `select p.id contact,${fieldsOf('p')} fields,to_char(now() at time zone w.time_zone,'YYYY-MM-DD') today,
       p.time_zone own,w.time_zone ours,p.country,
       json_build_object('from',w.outreach_policy->>'quietFrom','to',w.outreach_policy->>'quietTo') quiet,
       (select coalesce(array_agg(i.value),'{}') from contact_identities i
         where i.contact_id=p.id and i.kind='phone') phones
     from conversations c join workspaces w on w.id=c.workspace_id
       join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id) where c.id=$1`,
    [conversation],
  );
  const { own, ours, country, phones, ...known } = rows[0];
  const zone = own ?? likelyZone(country, phones);
  return { ...known, zone: zone ?? ours, zoneKnown: !!zone, until: await coveredField(tx) };
}

const spaced = (text: string) => ` ${text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const names = (one: string, text: string) =>
  !!plainWords(one).trim() && spaced(plainWords(text)).includes(spaced(plainWords(one)));
/** Stands before a choice that the customer says is not theirs. */
const denied = / (?:not|never|no longer|\p{L}+n t|مش|مو|لست|ليس|غير|mesh|msh)(?: \S+){0,2}$/u;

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

const isOnly = <T>(rows: T[], one: T) => rows.length === 1 && rows[0] === one;
/** The choices that a text names and does not deny. "Advanced beginner" names that one and not "Beginner". */
function namedChoices({ options }: ContactField, text: string) {
  const said = spaced(plainWords(text));
  const calls = options.flatMap((option) =>
    [option.en, option.ar, option.value].flatMap((name) => {
      const call = spaced(plainWords(name));
      const at = call.trim() ? said.indexOf(call) : -1;
      return at < 0 || denied.test(said.slice(0, at)) ? [] : [{ option, call }];
    }),
  );
  const whole = calls.filter(
    ({ call }) => !calls.some((other) => other.call !== call && other.call.includes(call)),
  );
  return [...new Set(whole.map(({ option }) => option))];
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
      const named = (text: string) => namedChoices(field, text);
      const question = askedBefore(lines, at);
      const offered = named(question);
      if (
        isOnly(named(said), option) ||
        (saysYes(lines[at].text) && /[?؟]/.test(question) && isOnly(offered, option))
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

const weekdays = [
  ['sunday', 'الاحد', 'الحد'],
  ['monday', 'mon', 'الاثنين', 'الاتنين'],
  ['tuesday', 'tue', 'الثلاثاء', 'التلات'],
  ['wednesday', 'wed', 'الاربعاء', 'الاربع'],
  ['thursday', 'thu', 'الخميس'],
  ['friday', 'fri', 'الجمعه'],
  ['saturday', 'السبت'],
];
const fromToday: [string[], (days: number) => boolean][] = [
  [['day after tomorrow', 'بعد بكره', 'بعد بكرا', 'بعد غد', 'ba3d bokra'], (days) => days === 2],
  [['tomorrow', 'بكره', 'بكرا', 'غدا', 'bokra', 'bukra'], (days) => days === 1],
  [['today', 'tonight', 'النهارده', 'اليوم', 'الليله', 'el naharda'], (days) => days === 0],
  [
    [
      'week',
      'weeks',
      'month',
      'months',
      'days',
      'اسبوع',
      'الاسبوع',
      'اسبوعين',
      'اسابيع',
      'شهر',
      'الشهر',
      'شهرين',
      'ايام',
      'يومين',
    ],
    (days) => days > 1,
  ],
];
/** Whether these words can mean this day. Without any word for a day only today and tomorrow can be meant. */
export function meansDay(text: string, day: string, today: string) {
  const days = (Date.parse(day) - Date.parse(today)) / 86_400_000;
  const said = weekdays.filter((calls) => calls.some((name) => names(name, text)));
  if (said.length) return days >= 0 && days < 14 && said.includes(weekdays[new Date(day).getUTCDay()]);
  if (writesDay(text, day, today)) return true;
  const [, fits] = fromToday.find(([calls]) => calls.some((name) => names(name, text))) ?? [];
  return fits ? fits(days) : days === 0 || days === 1;
}

/** Whether these words speak of a day at all, so a bare hour does not move one that is known. */
export const namesDay = (text: string, day: string, today: string) =>
  weekdays.some((calls) => calls.some((name) => names(name, text))) ||
  fromToday.some(([calls]) => calls.some((name) => names(name, text))) ||
  writesDay(text, day, today);
/** Whether somebody wrote this hour, in 12 or in 24 hours. */
export const writesHour = (text: string, time: string) =>
  numbersIn(text).some((one) => parseInt(one, 10) % 12 === Number(time.split(':')[0]) % 12);
export const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);
export const isTime = (text: string) => /^\d{2}:\d{2}$/.test(text);
/** A day of the calendar where the customer lives. */
export const todayIn = (zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format();

type Followup = NonNullable<AgentNotes['followup']>;
type Agreed = { agreed: boolean; said: string; date: string; time: string };
/** The message in which the customer agreed since the last answer, with the question that it answers. */
export function agreedIn({ agreed, said }: Pick<Agreed, 'agreed' | 'said'>, lines: Line[]) {
  const at = agreed ? whereSaid(lines, said) : -1;
  if (at <= lines.findLastIndex(({ from }) => from === 'business') || !lines[at]?.id) return null;
  const question = askedBefore(lines, at);
  const { text, id } = lines[at];
  return agreesToContact(text, question) ? { text, id, question, said: said.trim().slice(0, 300) } : null;
}
/**
 * When a customer agreed to hear from the business again. Only what they wrote since the last answer counts, so one yes
 * is never taken twice. A time that they did not write themselves stays empty.
 */
export function followupFrom(value: Agreed, zone: string, lines: Line[]): Followup | null {
  const yes = agreedIn(value, lines);
  if (!yes) return null;
  const { date, time } = value;
  const words = `${yes.text}\n${yes.question}`;
  let when: string | null = null;
  if (isDay(date) && isTime(time) && writesHour(words, time) && meansDay(words, date, todayIn(zone)))
    try {
      when = followupInstant(`${date}T${time}`, zone);
    } catch (error) {
      // A day or an hour that does not exist is the same as none.
      if (!(error instanceof RangeError)) throw error;
    }
  const ahead = when ? Date.parse(when) - Date.now() : 0;
  return { said: yes.said, at: ahead > 0 && ahead < year ? when : null, message: yes.id };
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
  await leaveMissed(tx, workspace, written);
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
  // The planned message keeps this time by itself.
  if (now?.outreach && had?.outreach === now.outreach) return after;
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
  const { rows: place } = await tx.query<{ locale: Language; owner: string | null }>(
    'select w.locale,c.assignee "owner" from conversations c join workspaces w on w.id=c.workspace_id where c.id=$1',
    [conversation],
  );
  const task = await addTask(tx, workspace, {
    ...{ conversation_id: conversation, due: ahead, owner: place[0].owner },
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
    planned: boolean;
  }>(
    `select a.notes,a.notes_version "version",m.name "by",a.notes_at at,c.contact_id contact,
       exists (select 1 from tasks t where t.id=(a.notes->'followup'->>'task')::uuid and t.status='scheduled')
         or exists (select 1 from outreach o where o.id=(a.notes->'followup'->>'outreach')::uuid and o.state='scheduled') planned
     from agent_chats a join conversations c on (c.workspace_id,c.id)=(a.workspace_id,a.conversation_id)
       left join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.notes_by) where a.conversation_id=$1`,
    [conversation],
  );
  if (!rows[0]) return null;
  const { notes, version, by, at, contact, planned } = rows[0];
  const { rows: values } = await tx.query<
    Pick<ContactField, 'id' | 'en' | 'ar' | 'type' | 'options' | 'value'> & {
      message: string;
      /** The chat of that message, or null where the reader may not open it. */
      chat: string | null;
    }
  >(
    `select f.id,f.label_en en,f.label_ar ar,f.type,f.options,m.id message,c.id chat,
       coalesce(to_jsonb(v.text_value),to_jsonb(trim_scale(v.number_value)),to_jsonb(v.date_value)) "value"
     from contact_field_values v join custom_fields f on (f.workspace_id,f.id)=(v.workspace_id,v.field_id)
       join messages m on (m.workspace_id,m.id)=(v.workspace_id,v.message_id)
       left join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id) and ${inScope('c')}
     where v.contact_id=$1 and f.archived_at is null order by f.position,f.id`,
    [contact],
  );
  const { intent = null, details = [], product = null, followup = null } = notes;
  return {
    ...{ intent, details, product, values },
    /** `planned` while the message or the task for it still stands. */
    followup: followup && { ...followup, planned },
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
  const { intent, details, product } = given;
  // A form knows minutes only. The same minute is the same time.
  const same = minute(given.followup?.at) === minute(before.followup?.at);
  const followup = given.followup && {
    ...given.followup,
    at: same ? before.followup!.at : given.followup.at,
  };
  if (followup?.at && !same && Date.parse(followup.at) <= Date.now()) throw new ClientError(400, 'past');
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
      (followup.said === before.followup?.said && same
        ? before.followup
        : { ...followup, task: before.followup?.task, edited }),
  };
  if (before.followup?.outreach && !after.followup?.outreach)
    await stopOutreach(tx, { id: before.followup.outreach }, 'cancelled', { by: actor });
  const kept = await planFollowup(tx, workspace, conversation, actor, before, after);
  await tx.query(
    `update agent_chats set notes=$2::jsonb,notes_version=notes_version+1,notes_by=$3,notes_at=now() where conversation_id=$1`,
    [conversation, JSON.stringify(kept), actor],
  );
  await audit(tx, workspace, actor, 'agent.noted', conversation);
  return { id: conversation };
}
