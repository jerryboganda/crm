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
};
export const categoryNames = Object.keys(categoryLabels) as Category[];
