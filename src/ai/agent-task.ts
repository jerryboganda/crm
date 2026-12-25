import { z } from 'zod';
import { claimsTooMuch } from './claims.ts';
import type { Task } from './drafts.ts';

export const purposes = [
  'purchase',
  'question',
  'access',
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
      'Why the customer writes now. purchase: wants to buy, or asks about prices or what suits them. question: any other question. access: cannot use something they already have. payment: says they paid, or has trouble paying. refund: wants money back. complaint: is unhappy. person: wants to talk to a human. unclear: you cannot tell. other: a greeting, thanks or small talk.',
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
    .describe('What the customer told about themselves and what they need. Empty when nothing new was said.'),
  differs: z
    .boolean()
    .describe(
      'True when the customer says that a total, a price or a page shows something else than they were told.',
    ),
};

export const agentTask: Task<typeof adds> = {
  adds,
  rules: [
    'Find out first why the customer writes. When you cannot tell, set purpose to unclear and ask one short question that settles it.',
    'When it is about access, a payment, a refund or a complaint, do not try to sell anything.',
    'When buy names an offer, its price and the payment link are added below your words. Do not mention either in reply.',
    'Never say that something was paid, received, confirmed or activated, and never promise a result.',
    'Never name a company, a product or a brand that is not in the sources.',
  ]
    .map((rule) => `\n- ${rule}`)
    .join(''),
  refuses: claimsTooMuch,
  cites: ({ buy }) => [buy],
};
