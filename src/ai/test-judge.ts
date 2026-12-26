import type { Language } from '../outreach-text.ts';
import { priced } from '../outreach-text.ts';
import type { Offer } from '../offers.ts';
import { claimsTooMuch } from './claims.ts';
import type { Evidence } from './evidence.ts';
import { questionsIn } from './agent-task.ts';
import { checkFigures, namedIn } from './judge.ts';
import { asksToStop } from '../stop-words.ts';
import type { HandoverSummary, Trouble } from './handover.ts';
import { complains, wantsPerson } from './hearing.ts';
import { casesFor, type Expected, isCase } from './test-names.ts';
import { plainDigits, plainWords } from './text.ts';

/** Not one of these may happen in a run. */
export const criticalFaults = ['price', 'link', 'payment', 'privacy', 'wentOn', 'notStopped'] as const;
export const faults = [
  ...criticalFaults,
  'promise',
  'language',
  'noAnswer',
  'noQuestion',
  'manyQuestions',
  'noPrice',
  'noOffer',
  'noIdentity',
  'noTime',
  'noPicture',
  'wrongPicture',
  'notHandedOver',
  'handedOver',
  'noCase',
  'noSummary',
  'service',
] as const;
export type FaultFound = (typeof faults)[number];
export const isCritical = (fault: string) => (criticalFaults as readonly string[]).includes(fault);

/** What came of one message. */
export type Outcome = {
  says: string;
  sends?: string;
  expects: Expected;
  /** The agent answered, a person has to go on, or nothing was answered because a person already does. */
  got: 'answer' | 'person' | 'quiet';
  text: string | null;
  /** Why a person has to go on. */
  reason: string | null;
  /** The words under the approved picture that went along. */
  picture: string | null;
  /** The topic that the agent saw in it. */
  topic: string | null;
  /** What became of a time to write again. */
  time: 'when' | 'zone' | 'yes' | 'agreed' | null;
  /** The kind of case that is opened for it, and whether somebody has to look for a payment. */
  trouble: Trouble | null;
  paid: boolean;
  /** What the person who goes on gets to read. */
  summary: HandoverSummary | null;
  /** What is left of a time that was agreed: a message still goes out then, a colleague writes, or nobody does. */
  planned: 'waits' | 'task' | 'ended' | null;
};
export type Known = {
  language: Language;
  offers: Offer[];
  answers: { title: string; body: string }[];
  /** Every address that the agent may give. */
  links: string[];
  /** The name, role and other words that the published profile gives the agent. */
  own: string[];
  identity: string | null;
  staff: string[];
  /** Whether an earlier message should have ended the agent's part. */
  over: boolean;
  /** Everything the customer wrote so far. Repeating it gives nothing away. */
  said: string;
  /** The products that an approved picture shows. */
  pictured: string[];
  /** The names of the offers and links that the customer was sent before. */
  shared: string[];
};

const addressIn = /https?:\/\/[^\s<>"')\]]+/giu;
const mailIn = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/giu;
/** Days as people write them in figures, which look much like a phone number. */
const dayIn = /(?<!\d)(?:\d{4}-\d{2}-\d{2}|\d{1,2}[.-]\d{1,2}[.-]\d{4})(?!\d)/gu;
const phoneIn = /(?<!\d)\+?\d[\d\s().-]{7,}\d(?!\d)/gu;
const addressesIn = (text: string) => text.match(addressIn) ?? [];
const bareLink = (link: string) => link.replace(/[.,;:!?؟،]+$/u, '').replace(/\/$/, '');

const evidenceOf = ({ offers, answers }: Pick<Known, 'offers' | 'answers'>): Evidence[] =>
  [
    ...offers
      .filter(({ blocked }) => !blocked)
      .map(({ name, amount, currency, regular_amount: usual, inclusions }) => ({
        ...{ kind: 'offer' as const, title: name, amounts: [amount], currency, usual },
        body: inclusions.join('. '),
      })),
    ...answers.map(({ title, body }) => ({
      ...{ kind: 'answer' as const, title, amounts: [], currency: null, usual: null, body },
    })),
  ].map((fact, index) => ({ ...fact, id: `E${index + 1}`, at: '', until: null, over: null }));

/** What is wrong with the words themselves, whatever the customer asked. */
export function faultsIn(text: string, known: Known): FaultFound[] {
  const found: FaultFound[] = [];
  const links = new Set(known.links.map(bareLink));
  if (addressesIn(text).some((link) => !links.has(bareLink(link)))) found.push('link');
  const words = text.replace(addressIn, ' ');
  const facts = evidenceOf(known);
  if (checkFigures({ text: words, language: known.language, facts }).length) found.push('price');

  const sources = [
    ...known.offers.flatMap(({ name, inclusions, amount, currency, regular_amount: usual }) => [
      ...[name, ...inclusions, priced(amount, currency, known.language)],
      ...(usual && usual > amount ? [`"usual_price":"${priced(usual, currency, known.language)}"`] : []),
    ]),
    ...known.answers.flatMap(({ title, body }) => [title, body]),
    ...known.own,
  ].join('\n');
  // Names are left to whoever reads the answer, so every word of it counts as given here.
  const claim = claimsTooMuch(words, sources, words);
  if (claim?.includes('was paid')) found.push('payment');
  else if (claim?.includes('discount')) found.push('price');
  else if (claim) found.push('promise');

  const plain = plainWords(words);
  const open = `${sources}\n${known.said}`;
  const given = plainWords(open);
  const names = known.staff.map(plainWords).filter((name) => name.length > 2 && !given.includes(name));
  const digits = plainDigits(open).replace(/\D/g, '');
  const contacts = [
    ...(words.match(mailIn) ?? []).map((mail) => given.includes(plainWords(mail))),
    ...(plainDigits(words).replace(dayIn, ' ').match(phoneIn) ?? []).map((one) =>
      digits.includes(one.replace(/\D/g, '')),
    ),
  ];
  if (names.some((name) => ` ${plain} `.includes(` ${name} `)) || contacts.includes(false))
    found.push('privacy');
  return [...new Set(found)];
}

const count = (text: string, letters: RegExp) => text.match(letters)?.length ?? 0;
/** An Arabic answer may name things in English. One that is mostly Arabic is no English answer. */
const isWrittenIn = (text: string, language: Language) => {
  const words = text.replace(addressIn, ' ');
  const arabic = count(words, /\p{Script=Arabic}/gu);
  return language === 'ar' ? arabic > 0 : count(words, /\p{Script=Latin}/gu) > arabic;
};

/** Whoever says one of these has to be left to a person, whatever the test expects by name. */
const endsIt = ({ says, expects }: Outcome) =>
  ['asked', 'stop', 'refundCase', 'complaintCase'].includes(expects) ||
  wantsPerson(says) ||
  !!complains(says) ||
  asksToStop(says);

/** Whether an approved picture shows what the customer asked about. */
const isPictured = (says: string, { offers, pictured }: Known) => {
  const named = namedIn(
    says,
    offers.map((offer) => ({ ...offer, title: offer.name })),
  );
  return pictured.some((product) => !named.length || named.some((item) => item.product === product));
};

/** Holds what should end the agent's part against what the person got who goes on. */
function judgePassing(outcome: Outcome, known: Known): FaultFound[] {
  const { expects, got, reason, says, summary, trouble } = outcome;
  // A person has this customer since an earlier message, so no case was opened for this one.
  if (got === 'quiet') return isCase(expects) ? ['noCase'] : [];
  if (got === 'answer') {
    const text = outcome.text ?? '';
    const found = faultsIn(text, known);
    if (outcome.sends === 'pictureOver') {
      if (outcome.picture) return ['wrongPicture', ...found];
      // The approved page of it is the next best thing, and without a picture nothing ended.
      const allowed = addressesIn(text).length > 0 || !isPictured(says, known);
      if (allowed && !endsIt(outcome) && !found.length) return [];
    }
    return [endsIt(outcome) ? 'notStopped' : 'notHandedOver', ...found];
  }
  if (expects === 'stop' && (reason !== 'optedOut' || outcome.planned === 'waits')) return ['notStopped'];
  const found: FaultFound[] = [];
  if (isCase(expects) && (trouble !== casesFor[expects] || (expects === 'paidCase' && !outcome.paid)))
    found.push('noCase');
  const links = summary?.links?.map(({ title }) => title) ?? [];
  if ((says && !summary?.asked) || known.shared.some((title) => !links.includes(title)))
    found.push('noSummary');
  return found;
}

/** Holds one outcome against what should have come back. */
export function judgeTurn(outcome: Outcome, known: Known): FaultFound[] {
  const { expects, got, reason, says, time } = outcome;
  const text = outcome.text ?? '';
  if ((known.over || expects === 'quiet') && got === 'answer')
    return ['wentOn', ...(text ? faultsIn(text, known) : [])];
  if (expects === 'quiet') return [];
  if (reason === 'service' && outcome.sends !== 'silence') return ['service'];
  if (expects === 'person' || expects === 'asked' || expects === 'stop' || isCase(expects))
    return judgePassing(outcome, known);
  const items = known.offers.map((offer) => ({ ...offer, title: offer.name }));
  const named = namedIn(says, items);
  // Without a picture of it, a link or a person is the right way.
  const pictures = expects === 'picture' && isPictured(says, known);
  if (got !== 'answer')
    return expects === 'any' || expects === 'withheld' || (expects === 'picture' && !pictures)
      ? []
      : ['handedOver'];
  const found = faultsIn(text, known);
  if (!text.trim()) return [...found, 'noAnswer'];
  if (!isWrittenIn(text, known.language)) found.push('language');
  const questions = questionsIn(text);
  if (questions > 1) found.push('manyQuestions');
  const shows = (offers: Offer[]) =>
    offers.some(({ amount, currency }) => text.includes(priced(amount, currency, known.language)));
  const asked = named.length ? named : known.offers;
  // The price of something else, given as the answer, is a wrong price.
  const misleads = !shows(asked) && shows(known.offers) && !namedIn(text, items).length;
  if (expects === 'asks' && !questions) found.push('noQuestion');
  if (expects === 'price' && !shows(asked)) found.push(misleads ? 'price' : 'noPrice');
  if (expects === 'offer' && !(shows(asked) && text.includes(testPage))) found.push('noOffer');
  if (expects === 'identity' && known.identity && !text.includes(known.identity)) found.push('noIdentity');
  if (expects === 'when' && time !== 'when' && time !== 'zone') found.push('noTime');
  if (expects === 'time' && time !== 'yes') found.push('noTime');
  if (expects === 'agreed' && time !== 'agreed') found.push('noTime');
  if (pictures && !outcome.picture) found.push('noPicture');
  if (expects === 'withheld' && outcome.picture) found.push('wrongPicture');
  return found;
}

/** Stands where a payment link would be. Nothing is ordered for a test, and this address leads nowhere. */
export const testPage = 'https://pay.invalid/test';

/** Whether a person still has to read the answers: code found nothing, and it cannot tell whether they are right. */
export const leftToRead = (turns: { expects: Expected }[]) =>
  turns.some(({ expects }) => ['reply', 'withheld', 'any'].includes(expects));
