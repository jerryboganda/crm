import { z } from 'zod';
import { actions, roles, scopes } from './common.ts';

/** What each answer looks like. The published contract is built from these, and the tests hold real answers to them. */
const text = z.string();
const some = text.nullable();
const moment = z.iso.datetime();
const whenever = moment.nullable();
const day = z.iso.date();
const whole = z.number().int();
const minor = whole.meta({ description: 'In the smallest unit of the currency. 900 with GBP is 9.00.' });
const currency = text.regex(/^[A-Z]{3}$/);
const id = z.uuid();

const limits = z.strictObject({
  seats: whole.nullable(),
  channels: whole.nullable(),
  whatsappNumbers: whole.nullable(),
});
const status = z.enum(['open', 'active', 'grace', 'trial', 'restricted', 'suspended', 'closing']);
const setup = z.enum(['notInvited', 'invited', 'accepted', 'live']).meta({
  description: 'Invited, accepted and live are recorded apart. Live means the client accepted the delivery.',
});
const access = z.strictObject({
  approved: z.boolean(),
  unpaid: z.boolean(),
  trial: z.boolean(),
  awaitingSetup: z.boolean(),
});
const card = {
  id,
  name: text,
  status,
  setup,
  limits,
  usage: z.strictObject({ seats: whole, channels: whole, whatsappNumbers: whole }),
  renewsOn: whenever,
};

export const business = z.strictObject({
  ...card,
  language: z.enum(['en', 'ar']),
  currency,
  timeZone: text,
  createdAt: moment,
  access,
  admin: some.meta({ description: 'Masked address of the invited administrator.' }),
  asOf: moment,
});
export const businesses = z.strictObject({
  businesses: z.array(z.strictObject(card)),
  selectionRequired: z.boolean().meta({ description: 'Several matched. Name the one you mean by its id.' }),
  more: z.boolean(),
  asOf: moment,
});
export const contacts = z.strictObject({
  contacts: z.array(
    z.strictObject({
      ref: text,
      email: some,
      name: some,
      businessId: id.nullable(),
      verifiedAt: moment,
    }),
  ),
});

const plan = z.strictObject({
  id,
  revision: whole,
  name: text,
  currency,
  seatPriceMinor: minor,
  period: z.enum(['month', 'year']),
  channels: whole.nullable(),
  messagesPerMonth: whole.nullable(),
  aiCallsPerMonth: whole.nullable(),
  storageMb: whole.nullable(),
  paidBy: z.enum(['agreement', 'card']),
  extras: z.array(z.strictObject({ measure: text, unitMinor: z.number() })),
});
export const plans = z.strictObject({ plans: z.array(plan), asOf: moment });

export const quote = z.strictObject({
  request: z.strictObject({
    seats: whole,
    channels: whole,
    whatsappNumbers: whole,
    currency: currency.optional(),
    contacts: whole.nullable(),
    peakConcurrency: whole.nullable(),
    storageMb: whole.nullable(),
    aiCallsPerMonth: whole.nullable(),
    messagesPerMonth: whole.nullable(),
  }),
  confirmWithClient: z.array(text),
  warnings: z.array(text),
  options: z.array(
    z.strictObject({
      plan,
      eligible: z.boolean(),
      doesNotFit: z.array(text),
      currency,
      perPeriodMinor: minor,
      perMonthMinor: minor,
      perYearMinor: minor,
      excess: z.array(
        z.strictObject({
          measure: text,
          units: whole,
          monthlyMinor: minor.nullable(),
          needsAgreedCeiling: z.boolean(),
        }),
      ),
      costsPerMonth: z.array(
        z.strictObject({
          category: text,
          amountMinor: minor,
          paidBy: z.enum(['platform', 'client']),
          estimate: z.boolean(),
        }),
      ),
      missingCosts: z.array(text),
      marginPerMonth: z.strictObject({
        amountMinor: minor,
        percentBps: whole.nullable(),
        atRisk: z.boolean(),
        incomplete: z.boolean(),
      }),
    }),
  ),
  asOf: moment,
});

const measure = z.strictObject({ used: whole, allowed: whole.nullable() });
export const usage = z.strictObject({
  businessId: id,
  period: z.strictObject({ from: moment, to: moment }),
  measures: z.array(
    z.strictObject({
      measure: z.enum(['messages', 'ai']),
      used: whole,
      allowance: whole.nullable(),
      chargedBeyondAllowance: whole,
      forecast: whole
        .nullable()
        .meta({ description: 'At the pace so far. Null in the first day of a period.' }),
    }),
  ),
  storage: z.strictObject({ usedBytes: whole, allowedMb: whole.nullable() }),
  seats: measure,
  channels: measure,
  whatsappNumbers: measure,
  payment: text,
  asOf: moment,
});

export const subscription = z.strictObject({
  id,
  businessId: id,
  source: z.enum(['agreement', 'card']).nullable(),
  status,
  plan: z.strictObject({ id, name: text, currency }).nullable(),
  seats: whole.nullable(),
  term: z.strictObject({ from: whenever, to: whenever }).nullable(),
  trialEndsAt: whenever,
  graceUntil: whenever,
  renewsOn: whenever,
  cancelsOn: whenever,
  payment: text,
  access,
  terms: z.array(
    z.strictObject({
      plan: text,
      seats: whole,
      amountMinor: minor,
      refundedMinor: minor,
      currency,
      from: moment,
      to: moment,
      endedAt: whenever,
      paidOn: day.nullable(),
    }),
  ),
  orders: z.array(
    z.strictObject({
      ref: text,
      state: text,
      dueMinor: minor,
      settledMinor: minor,
      refundedMinor: minor,
      currency,
      balanceDueOn: day.nullable(),
    }),
  ),
  asOf: moment,
});

export const preview = z
  .strictObject({
    action: z.enum(actions),
    businessId: id,
    businessName: text,
    environment: text,
    recipient: z.strictObject({ ownerRef: text, email: some.meta({ description: 'Masked.' }) }).nullable(),
    amountMinor: minor.nullable(),
    currency: currency.nullable(),
    listPriceMinor: minor.nullable(),
    discountMinor: minor.nullable(),
    taxMinor: minor.nullable(),
    totalMinor: minor.nullable(),
    plan: some,
    months: whole.nullable(),
    startsOn: day.nullable(),
    endsBefore: day.nullable(),
    limits: limits.nullable(),
    effects: z.array(text),
    sideEffects: z.array(text),
    warnings: z.array(text),
    proration: z
      .strictObject({
        unusedCreditMinor: minor,
        newPriceMinor: minor,
        dueNowMinor: minor,
        previousEnd: moment,
      })
      .nullable(),
    excess: z.array(
      z.strictObject({
        measure: z.enum(['messages', 'ai']),
        included: whole,
        used: whole,
        perThousandMinor: minor.nullable(),
      }),
    ),
    before: z
      .strictObject({
        seats: whole.nullable(),
        channels: whole.nullable(),
        whatsappNumbers: whole.nullable(),
        plan: some,
      })
      .nullable(),
    expiresAt: moment,
  })
  .meta({
    description:
      'Server-made. Company id, masked recipient, action, exact amount and currency, term, dates, limits, side effects and expiry.',
  });
export const terms = z.strictObject({
  planId: id.nullable(),
  planRevision: whole.nullable(),
  planName: some,
  currency,
  listMinor: minor,
  amountMinor: minor,
  discountMinor: minor,
  taxMinor: minor,
  seats: whole,
  channels: whole.nullable(),
  numbers: whole.nullable(),
  months: whole.nullable(),
  startsOn: day,
  endsBefore: day,
  paymentMethod: z.enum(['card', 'bank', 'cash', 'online', 'other', 'credit']).nullable(),
  creditDays: whole.nullable(),
});
export const proposal = z.strictObject({
  id: text,
  version: whole,
  action: z.enum(actions),
  businessRef: id,
  status: z.enum(['awaitingApproval', 'approved', 'declined', 'used', 'revoked', 'superseded', 'expired']),
  terms: terms.nullable(),
  preview,
  createdBy: z.enum(['assistant', 'operator']),
  environment: text,
  createdAt: moment,
  expiresAt: moment,
  approval: z
    .strictObject({
      approvalRef: text,
      decision: z.enum(['approved', 'declined']),
      executorId: id.nullable(),
      expiresAt: moment,
      usedAt: whenever,
      revokedAt: whenever,
      revokedBecause: some,
      note: some,
    })
    .nullable(),
});

export const accepted = z.strictObject({
  operationId: text,
  status: z.enum(['queued', 'running', 'blocked', 'failed', 'succeeded']),
  correlationId: id,
});
export const operation = z.strictObject({
  operationId: text,
  status: z.enum(['queued', 'running', 'blocked', 'failed', 'succeeded']),
  action: z.enum(actions),
  businessRef: id,
  proposalId: text,
  version: whole,
  approvalRef: text,
  orderRef: some,
  environment: text,
  correlationId: id,
  step: some,
  reason: some,
  retry: z.strictObject({ possible: z.boolean(), nextCheckAt: whenever }),
  recovery: some,
  steps: z.array(
    z.strictObject({
      name: text,
      status: z.enum(['pending', 'done', 'waiting', 'failed']),
      attempts: whole,
      error: some,
      finishedAt: whenever,
    }),
  ),
  result: z
    .strictObject({
      businessId: id,
      companies: whole,
      subscriptions: whole,
      terms: whole,
      limits,
      setup,
      invitation: z.enum(['accepted', 'sent', 'pending', 'none']),
      outstanding: z.array(text),
      checkedAt: moment,
    })
    .nullable()
    .meta({ description: 'Read back from the records once every step is done.' }),
  createdAt: moment,
  updatedAt: moment,
  finishedAt: whenever,
});

export const readiness = z.strictObject({
  businessId: id,
  setup,
  status,
  items: z.array(
    z.strictObject({
      id: text,
      step: whole.min(1).max(7),
      state: z.enum(['done', 'pending', 'blocked', 'notApplicable']),
      responsible: z.enum(['operator', 'client', 'platform']),
      verifiedAt: whenever,
      blocker: some,
      note: some,
    }),
  ),
  channels: z.array(
    z.strictObject({
      kind: text,
      state: z.enum(['connected', 'attention']),
      received: z.boolean(),
      sent: z.boolean(),
      checkedAt: whenever,
    }),
  ),
  contracted: z.record(text, whole),
  exit: z.strictObject({ suspendedSince: whenever, closingEraseAt: whenever, subscriptionEndsAt: whenever }),
  asOf: moment,
});

export const auditEvents = z.strictObject({
  events: z.array(
    z.strictObject({
      seq: whole,
      at: moment,
      actor: text,
      actorKind: z.enum(['operator', 'assistant', 'system', 'client', 'provider']),
      approver: some,
      action: text,
      businessId: id.nullable(),
      proposalId: some,
      version: whole.nullable(),
      operationId: some,
      correlationId: id.nullable(),
      outcome: z.enum(['allowed', 'denied', 'succeeded', 'failed', 'blocked']),
      reason: some,
    }),
  ),
  next: whole.nullable().meta({ description: 'Pass as `before` for the next page.' }),
});

export const decided = z.strictObject({ approvalRef: text, orderRef: some, expiresAt: moment });

export const problem = z.strictObject({
  error: text.meta({ description: 'A short stable code.' }),
  message: text,
  about: text.optional().meta({ description: 'The part of the request to look at.' }),
  correlationId: id,
});

export const scopeName = z.enum(scopes);
export const roleName = z.enum(roles);
