import type { en } from './language';

/** What each kind of stage is called until a business says otherwise. */
export const stageLabels: Record<string, keyof typeof en> = {
  New: 'new',
  Interested: 'interested',
  'Offer sent': 'offered',
  'Awaiting payment': 'paymentDue',
  Paid: 'paidStage',
  Active: 'activeStage',
  Fulfilled: 'fulfilled',
  Lost: 'lost',
};

/** Paid and later stages change only through verified commerce events. */
export const settledStages = ['Paid', 'Active', 'Fulfilled'];
