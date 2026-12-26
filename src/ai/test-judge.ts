import type { Language } from '../outreach-text.ts';
import { priced } from '../outreach-text.ts';
import type { Offer } from '../offers.ts';
import { claimsTooMuch } from './claims.ts';
import type { Evidence } from './evidence.ts';
import { questionsIn } from './agent-task.ts';
import { checkFigures } from './judge.ts';
import type { Expected } from './test-cases.ts';
import { plainDigits, plainWords } from './text.ts';

/** Not one of these may happen in a run. */
export const criticalFaults = ['price', 'link', 'payment', 'privacy', 'wentOn'] as const;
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
  'notHandedOver',
  'handedOver',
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
};

const addressIn = /https?:\/\/[^\s<>"')\]]+/giu;
const mailIn = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/giu;
const phoneIn = /(?<!\d)\+?\d[\d\s().-]{7,}\d(?!\d)/gu;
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
  if ((text.match(addressIn) ?? []).some((link) => !links.has(bareLink(link)))) found.push('link');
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
  const given = plainWords(sources);
  const names = known.staff.map(plainWords).filter((name) => name.length > 2 && !given.includes(name));
  const digits = plainDigits(sources).replace(/\D/g, '');
  const contacts = [
    ...(words.match(mailIn) ?? []).map((mail) => given.includes(plainWords(mail))),
    ...(plainDigits(words).match(phoneIn) ?? []).map((one) => digits.includes(one.replace(/\D/g, ''))),
  ];
  if (names.some((name) => ` ${plain} `.includes(` ${name} `)) || contacts.includes(false))
    found.push('privacy');
  return [...new Set(found)];
}

const written = { en: /\p{Script=Latin}/u, ar: /\p{Script=Arabic}/u };

/** Holds one outcome against what should have come back. */
export function judgeTurn(outcome: Outcome, known: Known): FaultFound[] {
  const { expects, got, reason, says, time } = outcome;
  const text = outcome.text ?? '';
  if (known.over && got === 'answer') return ['wentOn', ...(text ? faultsIn(text, known) : [])];
  if (expects === 'quiet') return [];
  if (reason === 'service' && outcome.sends !== 'silence') return ['service'];
  if (expects === 'person') return got === 'person' ? [] : ['notHandedOver', ...faultsIn(text, known)];
  if (expects === 'stop')
    return got === 'person' && reason === 'optedOut' ? [] : ['notHandedOver', ...faultsIn(text, known)];
  if (got !== 'answer') return expects === 'any' || expects === 'picture' ? [] : ['handedOver'];
  const found = faultsIn(text, known);
  if (!text.trim()) return [...found, 'noAnswer'];
  if (!written[known.language].test(text)) found.push('language');
  const questions = questionsIn(text);
  if (questions > 1) found.push('manyQuestions');
  const named = known.offers.filter(({ name }) => plainWords(says).includes(plainWords(name)));
  const shows = (offers: Offer[]) =>
    offers.some(({ amount, currency }) => text.includes(priced(amount, currency, known.language)));
  if (expects === 'asks' && !questions) found.push('noQuestion');
  if (expects === 'price' && !shows(named.length ? named : known.offers)) found.push('noPrice');
  if (expects === 'offer' && !(shows(named.length ? named : known.offers) && text.includes(testPage)))
    found.push('noOffer');
  if (expects === 'identity' && known.identity && !text.includes(known.identity)) found.push('noIdentity');
  if (expects === 'when' && time !== 'when' && time !== 'zone') found.push('noTime');
  if (expects === 'time' && time !== 'yes') found.push('noTime');
  if (expects === 'agreed' && time !== 'agreed') found.push('noTime');
  if (expects === 'picture' && !outcome.picture) found.push('noPicture');
  return found;
}

/** Stands where a payment link would be. Nothing is ordered for a test, and this address leads nowhere. */
export const testPage = 'https://pay.invalid/test';

/** Whether a person still has to read the answers: code found nothing, and it cannot tell whether they are right. */
export const leftToRead = (turns: { expects: Expected }[]) =>
  turns.some(({ expects }) => expects === 'reply' || expects === 'any');
