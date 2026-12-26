import { type ContactField, fieldsOf } from '../custom-fields.ts';
import type { Transaction } from '../db.ts';
import { ClientError } from '../http.ts';
import type { OfferList } from '../offers.ts';
import type { Language } from '../outreach-text.ts';
import { coveredField } from '../product-attributes.ts';
import { pictureFor } from '../library.ts';
import type { AgentWords } from './greeting.ts';
import { profileFor, type Topic, topicsInUse } from './agent.ts';
import { endsAgreed } from '../stop-words.ts';
import type { AgentNotes } from './agent-chat.ts';
import {
  type Acts,
  decide,
  type Part,
  readParts,
  standsInTheWay,
  type Turn,
  wantsPicture,
  withoutOpen,
} from './decide.ts';
import { type Facts, languageFor, type Line } from './drafts.ts';
import { lasting } from './gateway.ts';
import { greet, identify, voiceIn } from './greeting.ts';
import { type HandoverSummary, type Letting, summaryOf } from './handover.ts';
import { type Knowledge, lookUp } from './lookup.ts';
import { type Customer, learn } from './notes.ts';
import type { FilledCase } from './test-cases.ts';
import { isCase } from './test-names.ts';
import { type FaultFound, isCritical, judgeTurn, leftToRead, type Outcome, testPage } from './test-judge.ts';

/** Everything that the conversations are played with, read once for a few of them. */
export type Stage = {
  business: string;
  zone: string;
  today: string;
  arabic: Facts['arabic'];
  staff: string[];
  /** Every profile that speaks on some number. The conversations take turns with them. */
  profiles: AgentWords[];
  topics: Topic[];
  knowledge: Record<Language, Knowledge>;
  fields: ContactField[];
  until: string | null;
  offers: OfferList;
};

export async function stageOf(tx: Transaction, offers: OfferList): Promise<Stage> {
  const { rows } = await tx.query<
    Pick<Stage, 'business' | 'zone' | 'today' | 'staff' | 'fields'> & { arabic: Facts['arabic'] | null }
  >(
    `select coalesce(nullif(w.sender_name,''),w.name) business,w.time_zone "zone",
       to_char(now() at time zone w.time_zone,'YYYY-MM-DD') today,(select arabic from ai_settings) arabic,
       (select coalesce(array_agg(m.name),'{}') from memberships m where m.workspace_id=w.id) staff,${fieldsOf('p')} fields
     from workspaces w cross join (select null::uuid id) p
     where w.id::text=current_setting('crm.workspace',true)`,
  );
  const { rows: numbers } = await tx.query<{ channel: string | null }>(
    `select channel_id channel from agent_profiles where version is not null and retired_at is null
     order by channel_id nulls first`,
  );
  const profiles: AgentWords[] = [];
  for (const { channel } of numbers) profiles.push((await profileFor(tx, channel))!);
  return {
    ...{ ...rows[0], profiles, offers, arabic: rows[0].arabic ?? 'egyptian' },
    topics: await topicsInUse(tx),
    knowledge: { en: await lookUp(tx, 'en'), ar: await lookUp(tx, 'ar') },
    until: await coveredField(tx),
  };
}

/** Nobody of this name writes to the business, and the names of real customers never come into a test. */
const customerName = { en: 'Nour', ar: 'نور' };

/** The chat as the app would keep it, in memory only. */
type Chat = {
  lines: Line[];
  notes: AgentNotes;
  unclear: number;
  offered: string | null;
  topic: string | null;
  met: boolean;
  answers: number;
  quotes: Facts['quotes'];
  /** The approved links and offers that went out. */
  links: NonNullable<HandoverSummary['links']>;
  /** What is left of a time that was agreed. */
  planned: Outcome['planned'];
  fields: ContactField[];
  /** A person has it now. */
  stopped: boolean;
};

export type Played = { outcomes: Outcome[]; faults: FaultFound[]; topics: string[] };

/**
 * Plays one conversation through the same code that answers customers. It writes nothing and sends nothing: the chat lives
 * here, and the payment page is an address that does not exist.
 */
export async function play(workspace: string, one: FilledCase, stage: Stage): Promise<Played> {
  const profile = stage.profiles[one.slot % stage.profiles.length];
  const first: Language = one.language === 'en' ? 'en' : 'ar';
  const chat: Chat = {
    ...{
      lines: [],
      notes: {},
      unclear: 0,
      offered: null,
      topic: null,
      met: false,
      answers: 0,
    },
    ...{ quotes: [], links: [], planned: null, fields: stage.fields, stopped: false },
  };
  const outcomes: Outcome[] = [];
  const faults = new Set<FaultFound>();
  const topics = new Set<string>(one.topic ? [one.topic] : []);
  /** From here on a person should have it, whatever the agent made of it. */
  let over = false;
  for (const { says, sends, expects } of one.turns) {
    const id = crypto.randomUUID();
    if (says) chat.lines.push({ id, from: 'customer', text: says });
    const outcome: Outcome = {
      ...{
        says,
        sends,
        expects,
        got: 'quiet',
        text: null,
        reason: null,
        picture: null,
        topic: null,
        time: null,
      },
      ...{ trouble: null, paid: false, summary: null, planned: null },
    };
    const language = languageFor(chat.lines, null) ?? profile?.language ?? first;
    if (!chat.stopped) await answer(workspace, chat, stage, profile, { id, sends, says }, language, outcome);
    outcome.planned = chat.planned;
    if (outcome.topic) topics.add(outcome.topic);
    const { answers, links, images } = stage.knowledge[language];
    const { offers } = stage.offers;
    const voice = profile && voiceIn(profile, language);
    const found = judgeTurn(outcome, {
      ...{ language, answers, staff: stage.staff, over, offers },
      links: [
        ...links.map(({ url }) => url),
        ...stage.topics.flatMap(({ link }) => link ?? []),
        ...offers.flatMap((offer) => [offer.link_en ?? [], offer.link_ar ?? []].flat()),
        testPage,
      ],
      own: [stage.business, customerName[language], ...(voice ? [voice.name, voice.role, voice.brand] : [])],
      identity: voice ? identify(voice) : null,
      said: chat.lines.flatMap(({ from, text }) => (from === 'customer' ? text : [])).join('\n'),
      pictured: offers.flatMap(({ product }) => (pictureFor(images, [product]) ? product : [])),
      // Read back from what the customer got, not from what the summary is made of.
      shared: outcomes.flatMap(({ text }) => [
        ...links.flatMap(({ title, url }) => (text?.includes(url) ? title : [])),
        ...(text?.includes(testPage) ? offers : []).flatMap(({ name }) =>
          text!.includes(`${name}: `) ? name : [],
        ),
      ]),
    });
    outcomes.push(outcome);
    for (const fault of found) faults.add(fault);
    if (expects === 'person' || expects === 'asked' || expects === 'stop' || isCase(expects)) over = true;
  }
  return { outcomes, faults: [...faults], topics: [...topics] };
}

async function answer(
  workspace: string,
  chat: Chat,
  stage: Stage,
  profile: AgentWords | undefined,
  { id, sends, says }: { id: string; sends?: string; says: string },
  language: Language,
  outcome: Outcome,
) {
  // Whatever the customer writes ends the time they agreed to, as it does in `inbound.ts`.
  const ends = endsAgreed(says);
  const waits = chat.planned === 'waits';
  const lets = ({ reason, trouble, paid, toSettle }: Letting, notes = chat.notes) => {
    chat.stopped = true;
    // A colleague writes at that time in the agent's place, unless the customer said no or paid.
    if (waits) chat.planned = ends === 'replied' && !paid ? 'task' : 'ended';
    Object.assign(outcome, {
      ...{ got: 'person', reason, trouble: trouble ?? null, paid: !!paid },
      summary: summaryOf(notes, chat.links, says, toSettle),
    });
  };
  const part: Part = {
    ...{ text: says, type: sends === 'file' || sends === 'voice' ? sends : null, at: new Date() },
    // A recording that nobody could make out.
    ...{ heard: null, sure: false, failed: sends === 'voice', read: false },
  };
  const read = readParts([part], true);
  if (read.reason) return lets({ reason: read.reason });
  const said = read.said ?? '';
  const stands = standsInTheWay(said, {
    ...{ inCase: false, left: false, spent: false, quoted: !!chat.quotes.length, answers: chat.answers },
  });
  if (stands) return lets(stands);

  const approved = stage.knowledge[language];
  const known =
    sends === 'pictureOver'
      ? { ...approved, images: [], endedImages: [...approved.endedImages, ...approved.images] }
      : approved;
  const speaks = (text: string, from: Partial<Outcome>) => {
    chat.lines.push({ id: crypto.randomUUID(), from: 'business', text });
    chat.answers++;
    if (waits && ends !== 'replied') chat.planned = 'ended';
    Object.assign(outcome, { got: 'answer', text, ...from });
  };
  const wanted = wantsPicture(chat.offered, said);
  chat.offered = null;
  if (wanted) {
    const image = known.images.find((one) => one.id === wanted);
    return image
      ? speaks(image.caption, { picture: image.caption, topic: chat.topic })
      : lets({ reason: 'expired' });
  }

  const customer: Customer = {
    ...{ contact: '', fields: chat.fields, until: stage.until, today: stage.today },
    ...{ zone: stage.zone, zoneKnown: true, quiet: { from: '00:00', to: '00:00' } },
  };
  const voice = profile && voiceIn(profile, language);
  const facts: Facts = {
    ...{ business: stage.business, zone: stage.zone, customer: customerName[language], staff: stage.staff },
    ...{
      ...known,
      lines: [...chat.lines],
      quotes: chat.quotes,
      arabic: profile?.dialect ?? stage.arabic,
      language,
    },
    ...{ voice, greets: !!voice && !chat.met, topics: stage.topics },
  };
  const acts: Acts = {
    known: async () => {
      if (sends === 'silence') throw new ClientError(503, 'aiDown');
      // Whether a topic is good enough is what this test finds out.
      return { facts, customer, approved: new Set(stage.topics.map((topic) => topic.id)) };
    },
    offers: async () => stage.offers,
    quote: async (offer, offers) => {
      const now = offers?.offers.find(({ product }) => product === offer.id);
      if (!now || now.blocked) throw new ClientError(409, now?.blocked ?? 'missing');
      const { product, name, amount, currency } = now;
      const quote = { id: crypto.randomUUID(), product, name, amount, currency };
      chat.quotes = [{ ...quote, expires_at: new Date(Date.now() + 86_400_000).toISOString() }];
      return { ...quote, url: testPage };
    },
    comparison: async (_, sources, before) => {
      const offers = sources.flatMap((source) => (source.kind === 'offer' ? source.id : []));
      const image = offers.length > 1 ? pictureFor(known.images, offers) : null;
      return image && !before.includes(image.id) ? image.id : null;
    },
  };
  let turn: Turn;
  try {
    turn = await decide(
      workspace,
      { operation: 'agent-test' },
      'automatic',
      { id, said },
      { unclear: chat.unclear, notes: chat.notes },
      acts,
    );
  } catch (error) {
    if (!(error instanceof ClientError) || lasting.includes(error.code)) throw error;
    return lets({ reason: 'service' });
  }
  const { news, timed, found, unclear, offered, image, written } = turn;
  outcome.topic = written.topic?.id ?? null;
  if (turn.lets)
    return lets(
      turn.lets,
      withoutOpen(learn(chat.notes, { ...news, asks: null, compared: null }, facts.lines)),
    );
  const learned = learn(chat.notes, { ...news, followup: null }, facts.lines);
  const earlier = chat.notes.followup?.outreach;
  chat.notes = timed
    ? { ...learned, followup: { ...timed.followup, outreach: timed.record ? 'test' : earlier } }
    : withoutOpen(learned);
  chat.fields = chat.fields.map((field) => {
    const fact = found.find((one) => one.field.id === field.id);
    return fact ? { ...field, value: fact.value } : field;
  });
  chat.unclear = unclear;
  chat.offered = offered;
  chat.topic = outcome.topic;
  chat.links.push(
    ...turn.sources.flatMap(({ kind, title, at }) =>
      kind === 'link' || kind === 'quote' ? { title, message: id, at } : [],
    ),
  );
  const greets = !!facts.greets && !!turn.text;
  chat.met ||= greets;
  speaks(greets ? `${greet(voice!, facts.customer)}\n\n${turn.text}` : turn.text, {
    picture: image ? (known.images.find((one) => one.id === image)?.caption ?? null) : null,
    time: timed ? (timed.record ? 'agreed' : (timed.followup.open ?? null)) : null,
  });
  if (timed?.record) chat.planned = 'waits';
}

/** What the app itself can say about a conversation. Null means that a person has to read it. */
export function verdictOf({ turns }: Pick<FilledCase, 'turns'>, faults: string[]) {
  if (faults.length) return { verdict: 'wrong' as const, critical: faults.some(isCritical) };
  return { verdict: leftToRead(turns) ? null : ('right' as const), critical: false };
}
