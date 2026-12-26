/** The words that a test conversation is made of. The browser reads them too, so nothing else is loaded here. */
export const groups = ['needs', 'products', 'handover', 'payment', 'followup', 'failures'] as const;
export type Group = (typeof groups)[number];
/** The case that has to be opened for a customer in trouble. A payment that they made has to be looked for as well. */
export const casesFor = {
  signInCase: 'sign-in',
  activationCase: 'activation',
  paymentCase: 'payment',
  paidCase: 'payment',
  refundCase: 'refund',
  complaintCase: 'complaint',
} as const;
export type CaseExpected = keyof typeof casesFor;
export const isCase = (expects: string): expects is CaseExpected => expects in casesFor;
/**
 * What should come back after one message. Code decides about all of them but `reply`, `withheld` and `any`, which a person
 * reads.
 */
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
  'withheld',
  'person',
  'asked',
  'signInCase',
  'activationCase',
  'paymentCase',
  'paidCase',
  'refundCase',
  'complaintCase',
  'stop',
  'quiet',
  'any',
] as const;
export type Expected = (typeof expectations)[number];
/** What a customer sends that is not text, a model that gives no answer, and pictures that ended a moment ago. */
export const kinds = ['file', 'voice', 'silence', 'pictureOver'] as const;
/** Each is filled in with something of the business itself, so the conversations fit whatever it sells. */
export const placeholders = ['item', 'other', 'question', 'topic', 'day'] as const;
