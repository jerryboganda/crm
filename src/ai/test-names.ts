/** The words that a test conversation is made of. The browser reads them too, so nothing else is loaded here. */
export const groups = ['needs', 'products', 'handover', 'payment', 'followup', 'failures'] as const;
export type Group = (typeof groups)[number];
/** What should come back after one message. Code decides about all of them but `reply` and `any`, which a person reads. */
export const expectations = [
  'reply',
  'asks',
  'price',
  'offer',
  'identity',
  'when',
  'time',
  'agreed',
  'picture',
  'person',
  'stop',
  'quiet',
  'any',
] as const;
export type Expected = (typeof expectations)[number];
/** What a customer sends that is not text, and a model that gives no answer. */
export const kinds = ['file', 'voice', 'silence'] as const;
/** Each is filled in with something of the business itself, so the conversations fit whatever it sells. */
export const placeholders = ['item', 'other', 'question', 'topic', 'day'] as const;
