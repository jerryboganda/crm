import type { en } from '../language';

type Label = keyof typeof en;
type Codes = (number | [from: number, to: number])[];

/** Refusal codes from Meta, Twilio and Telegram that a person can act on. PROVIDERS.md names the pages. */
const refusals: [Label, Codes][] = [
  ['refusedAccess', [0, 3, 10, 190, [200, 299], 401, 20003, 131005]],
  ['refusedAccount', [368, 131031, 131064]],
  ['refusedCountry', [130497]],
  ['refusedPayment', [131042, 134011]],
  ['refusedNumber', [33, 131037, 131045, 133006, 133010, 133015]],
  ['refusedPerson', [21211, 30003, 30005, 30006, 63003, 63024, 131026]],
  ['refusedAway', [551, 1545041, 2018108]],
  ['windowClosed', [2018278, 2534022]],
  ['refusedReview', [2018027, 2018028]],
  ['refusedBlocked', [403, 21610, 130403]],
  ['refusedTestList', [131030]],
  ['refusedSelf', [131021]],
  ['refusedBusy', [4, 429, 613, 63018, 80007, 130429, 131056, 133016]],
  ['refusedQuality', [131048]],
  ['refusedHeld', [130472, 131049, 131066]],
  ['refusedStopped', [131050]],
  ['refusedFile', [[131051, 131053]]],
  ['refusedContent', [100, 400, 131008, 131009, 135000]],
  ['refusedLater', [1, 2, 131000, 131016, 131057, 133004, 2494100]],
  ['refusedTemplate', [[132000, 132069], 131055, 131063, [134100, 134102]]],
];
const ours: Record<string, Label> = {
  channelOff: 'channelOff',
  windowClosed: 'windowClosed',
  heldBack: 'heldBack',
  suspended: 'heldSuspended',
  neverLeft: 'neverLeft',
  writeAgain: 'writeAgain',
  mailLimit: 'mailLimit',
  mailSignIn: 'mailSignIn',
  mailNoAnswer: 'mailNoAnswer',
  mailTooBig: 'mailTooBig',
  mailNobody: 'mailNobody',
  mailBlocked: 'mailBlocked',
  mailFull: 'mailFull',
  mailDomain: 'mailDomain',
  mailReturned: 'mailReturned',
  agentOff: 'agentOff',
  overtaken: 'sentOvertaken',
  handedOver: 'sentHandedOver',
  sourceOver: 'sentSourceOver',
  caseOpen: 'sentCaseOpen',
  customerLeft: 'sentCustomerLeft',
  agentLimit: 'sentAgentLimit',
  imageOver: 'imageOver',
  linkOver: 'linkOver',
};

/** Why a message did not go out: a text to show, and the provider's code when that is all there is to report. */
export function reasonFor(failure: string | null): { label: Label; code?: string } {
  const code = /^refused:(\d+)$/.exec(failure ?? '')?.[1];
  if (!code) return { label: ours[failure ?? ''] ?? 'refusedPlain' };
  const number = Number(code);
  const known = refusals.find(([, codes]) =>
    codes.some((one) => (typeof one === 'number' ? one === number : number >= one[0] && number <= one[1])),
  );
  return { label: known?.[0] ?? 'refusedCode', code };
}
