import type { Category } from '../../src/ai/judge';
import type { en } from '../language';

export const categoryLabels: Record<Category, keyof typeof en> = {
  price: 'catPrice',
  currency: 'catCurrency',
  discount: 'catDiscount',
  expiry: 'catExpiry',
  condition: 'catCondition',
  eligibility: 'catEligibility',
  promise: 'catPromise',
  link: 'catLink',
  guide: 'catGuide',
};
/** Every error that a person can name. */
export const reviewNames = Object.keys(categoryLabels) as Category[];
/** Those that the example replies know. Links are compared by rule, and the guide is the business's own. */
export const categoryNames = reviewNames.filter((name) => name !== 'link' && name !== 'guide');
