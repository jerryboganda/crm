// The fixed lists of this area, with no imports, so a screen can use the same ones as the server.

export const scopes = [
  'businesses.read',
  'plans.read',
  'quotes.preview',
  'usage.read',
  'subscriptions.read',
  'proposals.draft',
  'proposals.read',
  'operations.execute',
  'operations.read',
  'readiness.read',
  'audit.read',
] as const;
export type Scope = (typeof scopes)[number];
/** These change something. A new program starts without them, and a shared login can never hold them. */
export const writeScopes: readonly Scope[] = ['proposals.draft', 'operations.execute'];

export const roles = ['drafter', 'reviewer', 'executor'] as const;
export type Role = (typeof roles)[number];
/** The most each role may ever hold. Nobody holds the right to approve: only a person does that. */
export const roleScopes: Record<Role, readonly Scope[]> = {
  drafter: [
    'businesses.read',
    'plans.read',
    'quotes.preview',
    'usage.read',
    'subscriptions.read',
    'proposals.draft',
    'proposals.read',
    'readiness.read',
  ],
  reviewer: [
    'businesses.read',
    'plans.read',
    'quotes.preview',
    'usage.read',
    'subscriptions.read',
    'proposals.read',
    'operations.read',
    'readiness.read',
    'audit.read',
  ],
  executor: [
    'businesses.read',
    'plans.read',
    'proposals.read',
    'operations.execute',
    'operations.read',
    'readiness.read',
    'audit.read',
  ],
};

/**
 * Everything a program can propose or carry out. Operator access, ownership, recovery links, payout details, cash
 * refunds, deletion, exports of other businesses and secrets have no action here, so only a person in the console can
 * touch them.
 */
export const actions = [
  'onboard',
  'create',
  'invite',
  'trial',
  'activate',
  'renew',
  'changePlan',
  'setLimits',
  'cancel',
  'suspend',
  'restore',
] as const;
export type Action = (typeof actions)[number];

export const ruleNames = ['trial', 'credit', 'grace', 'refund', 'renewal', 'reminder'] as const;
export const costCategories = ['hosting', 'support', 'provider', 'ai', 'messaging'] as const;
export type CostCategory = (typeof costCategories)[number];
export const costBases = ['business', 'seat', 'percent', 'per1000'] as const;
export const channelKinds = [
  'whatsapp',
  'messenger',
  'instagram',
  'web',
  'email',
  'telegram',
  'tiktok',
] as const;
export const templateParts = ['stages', 'replies', 'answers', 'reminders', 'views'] as const;
/** Nothing is gained by trying these again: what the work rested on is gone. */
export const finalReasons = [
  'orderCancelled',
  'orderExpired',
  'changed',
  'approvalRevoked',
  'closedByOperator',
  'duplicateCompany',
] as const;
