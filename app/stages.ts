import type { en } from './language';

export const stageLabels: Record<string, keyof typeof en> = {
  New: 'new',
  Interested: 'interested',
  'Offer sent': 'offered',
  'Awaiting payment': 'awaiting',
  Paid: 'paidStage',
  Active: 'activeStage',
  Fulfilled: 'fulfilled',
  Lost: 'lost',
};

/** Paid and later stages change only through verified commerce events. */
export const settledStages = ['Paid', 'Active', 'Fulfilled'];
