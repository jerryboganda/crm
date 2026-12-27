import { ClientError } from '../http.ts';
import { asksToStop } from '../stop-words.ts';
import type { OfferList } from '../offers.ts';
import { type Language, priced } from '../outreach-text.ts';
import { answersADay, type AgentNotes } from './agent-chat.ts';
import type { Topic } from './agent.ts';
import { agentTask, questionOf, questionsIn, saysAlready, shorten } from './agent-task.ts';
import { wordsFor } from './agent-words.ts';
import { confirmed, settleTime, type Timed, timeIn } from './agreed-time.ts';
import { compose, type DraftSource, type Facts } from './drafts.ts';
import { handoverReasons, type HandoverReason } from './handover-reasons.ts';
import { asksWho } from './greeting.ts';
import type { Letting } from './handover.ts';
import { complains, onlyGreets, saysPaid, saysYes, seesAnotherTotal, wantsPerson } from './hearing.ts';
import { asksAboutSomething } from './lookup.ts';
import type { Mode } from './mode.ts';
import { type Customer, type Fact, followupFrom } from './notes.ts';

/*
 * What becomes of one message of a customer. The live agent and the test conversations both go through here, so what was
 * tested is what answers. Nothing in this file reads or writes a chat: whoever calls it brings what is known and the few
 * things that have to be done.
 */

/** What a customer's message is, with the words that came since a person last read the chat. */
export type Asked = { id: string; said: string };

export type Part = {
  text: string;
  type: string | null;
  at: Date;
  heard: string | null;
  sure: boolean;
  failed: boolean;
  /** Read by the person who started the agent again since. */
  read: boolean;
};
/** How long the words of a voice note may take before a person listens to it. */
const listensFor = 90;

/** Reads what the customer sent, or says why a person has to, or waits for the words of a voice note. */
export function readParts(parts: Part[], voice: boolean) {
  const fresh = parts.filter(({ read }) => !read);
  if (fresh.some(({ type }) => type === 'file')) return { reason: 'file' as const };
  for (const part of fresh.filter(({ type }) => type === 'voice')) {
    if (part.failed || !voice || (part.heard && !part.sure)) return { reason: 'voice' as const };
    if (!part.heard)
      return Date.now() - +part.at > listensFor * 1000 ? { reason: 'voice' as const } : { waits: true };
  }
  const wordsOf = (some: Part[]) =>
    some
      .flatMap(({ text, heard }) => [text, heard ?? ''])
      .filter(Boolean)
      .join('\n')
      .trim();
  const news = wordsOf(fresh);
  const said = news || wordsOf(parts.slice(-1));
  return said ? { said, news } : { reason: 'file' as const };
}

export type Standing = {
  inCase: boolean;
  /** The customer asked to be left alone. */
  left: boolean;
  /** They were sent a payment page that is still open. */
  quoted: boolean;
  answers: number;
  /** The plan of the business allows no more messages. */
  spent: boolean;
};
/** What a person has to do with this chat before any model is asked, or nothing. */
export function standsInTheWay(
  said: string,
  { inCase, left, quoted, answers, spent }: Standing,
): Letting | null {
  if (inCase) return { reason: 'caseOpen' };
  if (left || asksToStop(said)) return { reason: 'optedOut' };
  if (saysPaid(said) && quoted) return { reason: 'payment', trouble: 'payment', paid: true };
  if (wantsPerson(said)) return { reason: 'asked' };
  if (seesAnotherTotal(said) && quoted) return { reason: 'total' };
  if (answers >= answersADay) return { reason: 'tooMany' };
  if (spent) return { reason: 'service' };
  return null;
}

/** The picture that the customer has just said yes to. */
export const wantsPicture = (offered: string | null | undefined, said: string) =>
  offered && saysYes(said) ? offered : null;

/** A question about a time that was never answered goes away with the chat. What stood before it still stands. */
export const withoutOpen = (notes: AgentNotes): AgentNotes => {
  if (!notes.followup?.open) return notes;
  const { open, day, time, zone, ...kept } = notes.followup;
  return { ...notes, followup: kept };
};

export type Quote = { id: string; name: string; amount: number; currency: string; url: string };
export type Known = {
  facts: Facts;
  customer: Customer;
  /** The topics that the agent may answer without a person. */
  approved: Set<string>;
};
export type Acts = {
  known: () => Promise<Known>;
  offers: () => Promise<OfferList | null>;
  /** Has the offer priced and gives the page to pay it on. */
  quote: (wanted: DraftSource, offers: OfferList | null) => Promise<Quote>;
  /** The approved picture that compares what the reply is about, unless this customer had it. */
  comparison: (language: Language, sources: DraftSource[], before: string[]) => Promise<string | null>;
};
type Composed = Awaited<ReturnType<typeof compose>>;
type Written = Pick<Composed, 'question'> & { topic: Topic | null; service: string | null };
export type News = {
  purpose: string;
  message: string;
  details: { name: string; said: string }[];
  product: { name: string; why: string } | null;
  followup: NonNullable<AgentNotes['followup']> | null;
  compared: string | null;
  asks: string | null;
};
export type Turn = {
  facts: Facts;
  written: Written;
  news: News;
  found: Fact[];
  contact: string;
  lookupMs: number;
  text: string;
  sources: DraftSource[];
  image: string | null;
  offered: string | null;
  unclear: number;
  /** What this turn settled about a time to write again. */
  timed: Timed | null;
  /** Why a person has to go on, or null when the text goes out. */
  lets: Letting | null;
};

const troubles = {
  access: 'sign-in',
  activation: 'activation',
  payment: 'payment',
  refund: 'refund',
  complaint: 'complaint',
} as const;
const reasonOf = (help: string): HandoverReason =>
  handoverReasons.find((reason) => reason === help) ?? 'decision';
/** Why an offer could not be prepared, in the words that staff know from suggestions. */
const refusals: Record<string, HandoverReason> = {
  chooseAccount: 'chooseAccount',
  priceExpired: 'expired',
  outOfStock: 'decision',
  siteUnavailable: 'pricesUnavailable',
};

/** A reply without its question, so that the one below it is the only one. */
const withoutQuestions = (text: string) =>
  text
    .split(/(?<=[.!?؟][)"»”]?)(?=\s)|(?=\n)/u)
    .filter((part) => !questionsIn(part))
    .join('')
    .trim();

/** Asks the model and settles what its answer leads to. Everything that matters is decided here and not by the model. */
export async function decide(
  workspace: string,
  need: { operation: 'agent' | 'agent-test'; subject?: string },
  mode: Mode,
  asked: Asked,
  chat: { unclear: number; notes: AgentNotes },
  acts: Acts,
): Promise<Turn> {
  const { facts, customer, approved } = await acts.known();
  const before = chat.notes;
  const { lines, language, customer: name, staff, arabic: dialect } = facts;
  const ours = wordsFor(language, dialect);
  const automatic = mode === 'automatic';
  const nothing = {
    ...{ facts, contact: customer.contact, offered: null, unclear: 0, image: null, timed: null, lets: null },
    ...{ found: [] as Fact[], sources: [] as DraftSource[] },
  };
  const yes = automatic ? confirmed(before.followup, asked, customer, language, dialect) : null;
  if (yes)
    return {
      ...{ ...nothing, lookupMs: Math.round(performance.now()), timed: yes, text: yes.says },
      written: { service: null, topic: null, question: null },
      news: {
        ...{ purpose: 'other', message: asked.id, details: [], product: null },
        ...{ followup: null, compared: null, asks: null },
      },
    };

  const offers = await acts.offers();
  const lookupMs = Math.round(performance.now());
  const about = { customer, notes: before, lines, offers, language, names: { customer: name, staff } };
  const { task, factsOf, asksFor, unsuited } = agentTask(about);
  const written = await compose(
    workspace,
    // Only the model that passed the test may answer by itself, so nothing stands in for it.
    {
      ...need,
      alone: automatic,
      feature: need.operation === 'agent' ? 'agent_reply' : 'agent_test',
    },
    facts,
    offers,
    task,
  );
  const { value, topic, finish, offerOf } = written;
  const found = factsOf(value);
  const followup = followupFrom(value.followup, customer.zone, lines);
  const product = offerOf(value.buy) ?? offerOf(value.recommends);
  const why = shorten(finish(value.why).text ?? '');
  const news: News = {
    ...{ purpose: value.purpose, message: asked.id, details: value.details, followup, asks: asksFor(value) },
    product: product && { name: product.title, why },
    compared: null,
  };
  const base = { ...nothing, written, news, found, lookupMs };
  const lets = (letting: Letting): Turn => ({
    ...{ ...base, lets: { toSettle: written.question, ...letting } },
    ...{ text: written.text, sources: written.sources },
  });

  const { purpose } = value;
  if (purpose === 'person') return lets({ reason: 'asked' });
  if (value.differs && (facts.quotes.length || purpose === 'payment')) return lets({ reason: 'total' });
  if (purpose in troubles)
    return lets({
      reason: purpose === 'payment' ? 'payment' : 'trouble',
      trouble: troubles[purpose as keyof typeof troubles],
      paid: value.paid || saysPaid(asked.said),
    });
  // Whoever is unhappy is not sold anything, whatever the model made of it.
  const unhappy = complains(asked.said);
  if (unhappy) return lets({ reason: 'trouble', trouble: unhappy });
  if (value.paid && facts.quotes.length) return lets({ reason: 'payment', trouble: 'payment', paid: true });
  // A colleague settled when to write, and the customer now says another time.
  const agreed = before.followup;
  if (agreed?.edited && followup?.at && Date.parse(followup.at) !== Date.parse(agreed.at ?? ''))
    return lets({ reason: 'decision' });
  if (topic?.route === 'team')
    return lets({
      ...{ reason: 'topic', team: topic.team!, holds: !topic.sells },
      helper: { en: topic.helperEn!, ar: topic.helperAr! },
    });
  const mayAnswer = !automatic || (!!topic && approved.has(topic.id));
  const timed = automatic
    ? settleTime({ ...value.followup, ...value.lives }, lines, agreed, customer, language, dialect)
    : null;
  if (purpose === 'unclear' && !timed) {
    if (chat.unclear || !written.text) return lets({ reason: 'unclear' });
    if (topic && !mayAnswer) return lets({ reason: 'notApproved' });
    // Nobody checked what else it says, so only the question itself may go.
    const text = automatic && (!topic || written.help) ? questionOf(written.text) : written.text;
    if (!text) return lets({ reason: 'unclear' });
    return { ...base, text, sources: text === written.text ? written.sources : [], unclear: 1 };
  }
  // Without a topic only small talk is left, and nobody has to approve a thank you or the words about who writes.
  const smallTalk =
    asked.said.split('\n').every(asksWho) ||
    (purpose === 'other' && (asked.said.split('\n').every(onlyGreets) || !asksAboutSomething(asked.said)));
  const chats = !topic && smallTalk;
  // An offer to buy is a source by itself, and the words around it come from the app.
  const wanted = offerOf(value.buy);
  if (wanted && unsuited(wanted.id, found)) return lets({ reason: 'unsuited' });
  // Without a source only what states nothing may go: the question by itself, or the time that the customer agreed to.
  const unsourced = value.help === 'none' && written.help === 'policy' && !!written.text;
  const bare = value.help === 'none' && (unsourced || !topic || !written.text);
  const plain = wanted
    ? ''
    : timed && bare
      ? timed.says
      : followup?.at && value.help === 'none' && (unsourced || !topic)
        ? ours[agreed?.outreach ? 'agreed' : 'again'].replace(
            '{time}',
            timeIn(followup.at, customer.zone, language),
          )
        : unsourced && !chats
          ? questionOf(written.text)
          : '';
  const founded = value.help === 'none' && (wanted || plain || (written.text && chats));
  if (written.help && !(written.help === 'policy' && founded))
    return lets({ reason: reasonOf(written.help) });
  if (!mayAnswer && !chats && !((timed || followup?.at) && !topic)) return lets({ reason: 'notApproved' });
  if (wanted && automatic) {
    if (!why) return lets({ reason: 'draftRefused' });
    try {
      const { id, name, amount, currency, url } = await acts.quote(wanted, offers);
      const text = [why, `${name}: ${priced(amount, currency, language)}\n${url}`, ours.checkTotal].join(
        '\n\n',
      );
      const at = new Date().toISOString();
      return { ...base, text, sources: [wanted, { kind: 'quote', id, title: name, at, until: null }] };
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      return lets({ reason: refusals[error.code] ?? 'price' });
    }
  }

  if (plain) return { ...base, timed, text: plain };
  if (!written.text) return lets({ reason: 'policy' });
  const said = timed ? withoutQuestions(written.text) : written.text;
  // One question at a time, so the picture waits when the reply already asks something.
  const offered =
    written.image || timed || questionsIn(said)
      ? null
      : await acts.comparison(language, written.sources, before.compared ?? []);
  const explains = product && why && !saysAlready(said, why);
  const text = !explains ? said : questionsIn(said) ? `${why}\n\n${said}` : `${said}\n\n${why}`;
  const asks = timed?.says ?? (offered && ours.compare);
  return {
    ...{ ...base, timed, sources: written.sources, image: written.image?.id ?? null },
    offered: automatic ? offered : null,
    news: { ...news, compared: offered, ...(timed && { asks: null }) },
    text: [text, asks].filter(Boolean).join('\n\n'),
  };
}
