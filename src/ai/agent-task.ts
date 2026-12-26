import { z } from 'zod';
import type { OfferList } from '../offers.ts';
import type { Language } from '../outreach-text.ts';
import { type Advice, recommend } from '../recommend.ts';
import type { AgentNotes } from './agent-chat.ts';
import { claimsTooMuch } from './claims.ts';
import type { Brief, Line, Task } from './drafts.ts';
import { meaning } from './lookup.ts';
import { type Customer, type Fact, factsFrom } from './notes.ts';
import { redact } from './text.ts';

export const purposes = [
  'purchase',
  'question',
  'access',
  'activation',
  'payment',
  'refund',
  'complaint',
  'person',
  'unclear',
  'other',
] as const;

const adds = {
  purpose: z
    .enum(purposes)
    .describe(
      'Why the customer writes now. purchase: wants to buy, or asks about prices or what suits them. question: any other question. access: cannot sign in to something they already have, or cannot use it. activation: bought something that is not active yet or never arrived. payment: says they paid, or has trouble paying. refund: wants money back. complaint: is unhappy. person: wants to talk to a human. unclear: you cannot tell. other: a greeting, thanks or small talk.',
    ),
  buy: z
    .string()
    .describe(
      'The id of the one offer the customer clearly said they want to buy now, such as O1. Otherwise none. Asking about a price is not wanting to buy.',
    ),
  recommends: z.string().describe('The id of the one offer you recommend, such as O1. Otherwise none.'),
  why: z
    .string()
    .describe(
      'One sentence to the customer that says why this offer suits what they said. Empty unless buy or recommends names an offer.',
    ),
  details: z
    .object({
      name: z.string().describe('What it is, in two or three words, such as Level or City.'),
      said: z.string().describe('The exact words of the customer that say it, copied from the conversation.'),
    })
    .array()
    .describe(
      'What else the customer told about themselves and what they need, when no customer field holds it. Empty when nothing new was said.',
    ),
  facts: z
    .object({
      field: z.string().describe('The id of the customer field, such as F1.'),
      value: z
        .string()
        .describe(
          'One of its choices as written there, a plain number, a day as YYYY-MM-DD, or words the customer wrote.',
        ),
      said: z.string().describe('The exact words of the customer that say it, copied from the conversation.'),
    })
    .array()
    .describe(
      'Customer fields that the customer has just answered. Never guess one. When they said it in other words than its choices, leave it out and ask whether you understood it right, naming one choice.',
    ),
  asks: z
    .string()
    .describe('The id of the customer field that your reply asks for, such as F2. Otherwise none.'),
  paid: z.boolean().describe('True when the customer says that they have already paid.'),
  followup: z
    .object({
      agreed: z
        .boolean()
        .describe('True when the customer asks to be written to again later, or says yes when you offer it.'),
      said: z.string().describe('The exact words of the customer that say so. Empty when agreed is false.'),
      date: z.string().describe('The agreed day as YYYY-MM-DD. Empty when none was agreed.'),
      time: z.string().describe('The agreed time as HH:MM in 24 hours. Empty when none was agreed.'),
    })
    .describe('Whether the customer agreed to hear from you again, and when.'),
  lives: z
    .object({
      place: z
        .string()
        .describe(
          'The city or country the customer says they are in, in their exact words. Empty when they said none.',
        ),
      zone: z
        .string()
        .describe('The time zone of that place, such as Europe/Madrid. Empty when place is empty.'),
    })
    .describe('Where the customer lives, once they say it.'),
  differs: z
    .boolean()
    .describe(
      'True when the customer says that a total, a price or a page shows something else than they were told.',
    ),
};

const rules = [
  'Find out first why the customer writes. When you cannot tell, set purpose to unclear and ask one short question that settles it.',
  'When it is about access, an activation, a payment, a refund or a complaint, do not try to sell anything.',
  'When buy names an offer, its price and the payment link are added below your words. Do not mention either in reply.',
  'Never say that something was paid, received, confirmed or activated, and never promise a result.',
  'Never offer a discount, a gift or a lower price that the sources do not give.',
  'Never name a company, a product or a brand that is not in the sources.',
  'Write three short sentences at most. The customer may mix Arabic and English, or write Arabic in Latin letters. Understand it all and answer in the one language named above.',
  'Read the whole conversation and what is under customer first. Never ask for something that is already there.',
  'Ask one question at most in one reply. Before you recommend, ask only for the field in customer.ask_next, in your own words. When there is none, do not ask about the customer.',
  'Recommend one offer that customer.offers says suits, and say why in one sentence that uses what the customer told you. Never recommend one that does not suit.',
  'Offer to write again later only when the customer wants to think about it. The day, the time and the question whether they are right are added below your words, so do not write them and do not promise a time.',
]
  .map((rule) => `\n- ${rule}`)
  .join('');

/** A field that was asked for this often stays open. Nobody likes to be asked a third time. */
const mostAsked = 2;
const longestReply = 600;
const askingEnds = /[?؟]+(?=[\s)"»”]|$)/gu;
export const questionsIn = (text: string) => [...text.matchAll(askingEnds)].length;

/** The first question of a reply by itself. It states nothing, so it needs no source. */
export const questionOf = (text: string) =>
  text
    .split(/(?<=[.!?؟][)"»”]?)\s|\n/u)
    .find((part) => questionsIn(part))
    ?.trim() ?? '';

/** Leaves the first question of a reply and everything that asks nothing. */
export function oneQuestion(text: string) {
  if (questionsIn(text) < 2) return text;
  let asked = false;
  return text
    .split(/(?<=[.!?؟][)"»”]?)(?=\s)|(?=\n)/u)
    .filter((part) => {
      if (!questionsIn(part)) return true;
      if (asked) return false;
      return (asked = true);
    })
    .join('')
    .trim();
}

/** One question and no more than fits on a phone screen, whatever the model wrote. Only whole sentences go. */
export function shorten(text: string) {
  const parts = oneQuestion(text).split(/(?<=[.!?؟][)"»”]?)(?=\s)|(?=\n)/u);
  while (parts.length > 1 && parts.join('').length > longestReply) parts.pop();
  return parts.join('').trim();
}

/** Whether a text already says most of these words. */
export function saysAlready(text: string, words: string) {
  const [wanted, said] = [[...meaning(words)], meaning(text)];
  return wanted.filter((word) => said.has(word)).length * 2 > wanted.length;
}

type About = {
  customer: Customer;
  notes: AgentNotes;
  lines: Line[];
  offers: OfferList | null;
  language: Language;
  names: { customer: string; staff: string[] };
};
type Value = z.infer<z.ZodObject<typeof adds>> & { reply: string };

/** What is asked of the model for one customer, with what is known about them, and what its answer is held against. */
export function agentTask({ customer, notes, lines, offers, language, names }: About) {
  const { fields } = customer;
  const refOf = (id: string) => `F${fields.findIndex((field) => field.id === id) + 1}`;
  const factsOf = (value: Pick<Value, 'facts'>) => factsFrom(value.facts, customer, lines, notes.reviewed);
  /** What suits the customer once these facts are known as well. Null for a business that says nothing about its items. */
  const adviceWith = (facts: Fact[]): Advice | null =>
    offers?.fit
      ? recommend(offers.offers, {
          attributes: offers.fit.attributes,
          fields,
          until: customer.until,
          today: customer.today,
          known: {
            ...Object.fromEntries(fields.map(({ id, value }) => [id, value])),
            ...Object.fromEntries(facts.map(({ field, value }) => [field.id, value])),
          },
        })
      : null;
  const openIn = (advice: Advice | null) =>
    advice?.ask.filter((id) => (notes.questions?.[id] ?? 0) < mostAsked) ?? [];
  const safe = (text: string) => redact(text, names);

  const now = adviceWith([]);
  const wordsOf = (field: Customer['fields'][number]) => {
    const choice = field.options.find(({ value }) => value === field.value);
    return choice ? choice[language] : field.value === null ? undefined : safe(String(field.value));
  };
  const known = fields.map((field) => ({
    id: refOf(field.id),
    name: field[language],
    kind: field.type,
    choices:
      field.type === 'choice'
        ? field.options.filter(({ retired }) => !retired).map((one) => one[language])
        : undefined,
    holds: wordsOf(field),
  }));
  const [next] = openIn(now);
  const said = {
    details: notes.details?.map(({ name, said }) => ({ name: safe(name), said: safe(said) })),
    recommended: notes.product && { name: notes.product.name, why: safe(notes.product.why) },
    writes_again:
      notes.followup?.at && Date.parse(notes.followup.at) > Date.now()
        ? safe(notes.followup.said)
        : undefined,
  };
  const attribute = (id: string) =>
    id === 'validFor'
      ? 'how long it lasts'
      : (offers?.fit?.attributes.find((one) => one.id === id)?.[language] ?? 'it cannot be sold now');
  const judged = (product: string) => {
    if (!now) return undefined;
    const [about, reasons] =
      (
        [
          ['suits', now.suits],
          ['something is still open', now.unsure],
          ['does not suit', now.ruledOut],
        ] as const
      ).flatMap(([word, rows]) =>
        rows.flatMap((row) => (row.product === product ? [[word, row.reasons] as const] : [])),
      )[0] ?? [];
    if (!about) return undefined;
    const because = (result: string) =>
      reasons!.filter((one) => one.result === result).map((one) => attribute(one.about));
    return { result: about, fits: because('fits'), differs: because('differs') };
  };
  const named = [
    ...known.flatMap(({ name, choices = [], holds = '' }) => [name, ...choices, holds]),
    notes.product?.name ?? '',
  ].join('\n');

  const task: Task<typeof adds> = {
    adds,
    rules,
    refuses: (text, given) => claimsTooMuch(text, given, named),
    cites: ({ buy, recommends }) => [buy, recommends],
    knows: { fields: known, already_known: said },
    gives: (made: Brief) => ({
      now: new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'full',
        timeStyle: 'short',
        timeZone: customer.zone,
      }).format(),
      ask_next: next && refOf(next),
      offers: now
        ? Object.fromEntries(made.offers.map(({ id }) => [id, judged(made.sources.get(id)!.id)]))
        : undefined,
    }),
    checks: (value, made, last) => {
      if (value.purpose !== 'purchase' && value.purpose !== 'question' && value.purpose !== 'other')
        return null;
      const advice = adviceWith(factsOf(value));
      const offered = made.sources.get(value.recommends.trim());
      const product = offered?.kind === 'offer' ? offered.id : null;
      const refused =
        product &&
        (advice?.ruledOut.some((row) => row.product === product) ||
          offers?.offers.find((one) => one.product === product)?.blocked);
      if (refused) return 'It recommended an offer that does not suit this customer or cannot be sold now.';
      if (last) return null;
      const open = openIn(advice);
      if (product && open.length && advice?.unsure.some((row) => row.product === product))
        return `It recommended something before it knew enough. Ask only for ${refOf(open[0])} first and recommend nothing yet.`;
      if (product && !value.why.trim()) return 'It recommended an offer without saying why.';
      const asked = fields[Number(/^F(\d+)$/.exec(value.asks.trim())?.[1] ?? 0) - 1];
      const known =
        asked && (asked.value !== null || factsOf(value).some(({ field }) => field.id === asked.id));
      if (known) return `The customer already said what ${value.asks.trim()} is. Do not ask for it again.`;
      if (asked && advice && !open.includes(asked.id))
        return `It asked for ${value.asks.trim()}, which decides nothing here. Ask for less.`;
      if (questionsIn(value.reply) > 1)
        return 'It asked more than one question. Ask only the most useful one.';
      if (value.reply.length > longestReply) return 'It was too long. Write three short sentences at most.';
      return null;
    },
    tidies: shorten,
  };
  return {
    task,
    factsOf,
    /** The field that a reply asked for, so that it is not asked for again and again. */
    asksFor: ({ asks }: Pick<Value, 'asks'>) =>
      fields[Number(/^F(\d+)$/.exec(asks.trim())?.[1] ?? 0) - 1]?.id ?? null,
    /** Whether this item would be the wrong one for this customer. */
    unsuited: (product: string, facts: Fact[]) =>
      !!adviceWith(facts)?.ruledOut.some(
        (row) =>
          row.product === product &&
          row.reasons.some((one) => one.matters && one.result === 'differs' && one.about !== 'blocked'),
      ),
  };
}
