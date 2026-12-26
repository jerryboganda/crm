import type { LoggedConversion } from '../../src/conversions';
import type { en } from '../language';

type Label = keyof typeof en;
/** One sentence for each reason in `conversionReasons`, which a test compares. */
export const conversionWhy: Record<string, Label> = {
  off: 'cvWhyOff',
  websiteSends: 'cvWhyWebsiteSends',
  chatOff: 'cvWhyChatOff',
  practice: 'cvWhyPractice',
  erased: 'cvWhyErased',
  refunded: 'cvWhyRefunded',
  tooOld: 'cvWhyTooOld',
  optedOut: 'cvWhyOptedOut',
  noConsent: 'cvWhyNoConsent',
  channelNotMeta: 'cvWhyChannel',
  noMetaVisit: 'cvWhyNoVisit',
  clickMissing: 'cvWhyClick',
  accountMissing: 'cvWhyAccount',
  browserMissing: 'cvWhyBrowser',
  nothingToMatch: 'cvWhyNothing',
  partialRefund: 'cvWhyPartial',
  websiteRefund: 'cvWhyWebsiteRefund',
  token: 'cvWhyToken',
  permission: 'cvWhyPermission',
  refused: 'cvWhyRefused',
  busy: 'cvWhyBusy',
  unreachable: 'cvWhyUnreachable',
  unanswered: 'cvWhyUnanswered',
};
export const conversionStates: Record<LoggedConversion['state'], Label> = {
  queued: 'cvQueued',
  sending: 'cvQueued',
  sent: 'cvSent',
  unsure: 'cvUnsure',
  skipped: 'cvSkipped',
  failed: 'cvFailed',
};
export const conversionNames = { Purchase: 'cvPurchase', OrderReturned: 'cvReturned' } as const;
