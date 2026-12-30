import { z } from 'zod';
import { handPrice } from '../../billing.ts';
import type { Transaction } from '../../db.ts';
import { timeZone, uuid } from '../../http.ts';
import { countUse, storedBytes, type Measure } from '../usage.ts';
import { conflict, invalid, iso, maskEmail, type Action } from './common.ts';
import type { Settings } from './policy.ts';
import { approvedPlans, currentTerm, snapshot, type PlanRow, type Snapshot } from './reads.ts';

const minor = z.number().int().min(0).max(2_000_000_000);
const code = z.string().regex(/^[A-Z]{3}$/);
export const proposalRef = z.string().regex(/^pr_[0-9a-f]{16}$/);
export const contactRef = z.string().regex(/^contact_[0-9a-f]{16}$/);
const company = z
  .object({
    name: z.string().trim().min(1).max(140),
    locale: z.enum(['en', 'ar']),
    currency: code,
    timeZone,
    region: z.string().trim().min(2).max(60),
  })
  .strict();
const caps = {
  channels: z.number().int().min(1).max(1000).nullable().default(null),
  whatsappNumbers: z.number().int().min(0).max(1000).nullable().default(null),
};
const seats = z.number().int().min(1).max(1000);
const months = z.number().int().min(1).max(36).optional();
const money = {
  amountMinor: minor,
  currency: code,
  taxMinor: minor.default(0),
  paymentMethod: z.enum(['card', 'bank', 'cash', 'online', 'other', 'credit']),
  creditDays: z.number().int().min(1).max(90).optional(),
};
const dated = { startsOn: z.iso.date(), endsBefore: z.iso.date().optional() };
/** A new version of a proposal that was made before. The older one and any approval of it end. */
const replaces = proposalRef.optional();
const target = { businessId: uuid, replaces };

/** One strict shape for each action. There is no shape that runs anything else. */
export const drafts = {
  onboard: z
    .object({
      action: z.literal('onboard'),
      company,
      ownerRef: contactRef,
      plan: uuid.optional(),
      period: z.enum(['month', 'year']).optional(),
      months,
      trialDays: z.number().int().min(1).max(60).optional(),
      seats,
      ...caps,
      amountMinor: minor.optional(),
      currency: code.optional(),
      taxMinor: money.taxMinor,
      paymentMethod: money.paymentMethod.optional(),
      creditDays: money.creditDays,
      startsOn: z.iso.date().optional(),
      endsBefore: dated.endsBefore,
      replaces,
    })
    .strict(),
  create: z
    .object({ action: z.literal('create'), company, ownerRef: contactRef.optional(), replaces })
    .strict(),
  invite: z.object({ action: z.literal('invite'), ownerRef: contactRef, ...target }).strict(),
  trial: z
    .object({ action: z.literal('trial'), trialDays: z.number().int().min(1).max(60), seats, ...target })
    .strict(),
  activate: z
    .object({
      action: z.literal('activate'),
      plan: uuid,
      period: z.enum(['month', 'year']),
      months,
      seats,
      ...caps,
      ...money,
      ...dated,
      ...target,
    })
    .strict(),
  renew: z
    .object({ action: z.literal('renew'), seats: seats.optional(), months, ...money, ...target })
    .strict(),
  changePlan: z
    .object({
      action: z.literal('changePlan'),
      plan: uuid,
      period: z.enum(['month', 'year']),
      months,
      seats,
      ...money,
      ...target,
    })
    .strict(),
  setLimits: z
    .object({
      action: z.literal('setLimits'),
      seats: seats.nullable(),
      channels: z.number().int().min(1).max(1000).nullable(),
      whatsappNumbers: z.number().int().min(0).max(1000).nullable(),
      ...target,
    })
    .strict(),
  cancel: z.object({ action: z.literal('cancel'), ...target }).strict(),
  suspend: z
    .object({ action: z.literal('suspend'), reason: z.string().trim().min(3).max(300), ...target })
    .strict(),
  restore: z.object({ action: z.literal('restore'), ...target }).strict(),
} satisfies Record<Action, z.ZodType>;

export const draftShape = z.discriminatedUnion('action', [
  drafts.onboard,
  drafts.create,
  drafts.invite,
  drafts.trial,
  drafts.activate,
  drafts.renew,
  drafts.changePlan,
  drafts.setLimits,
  drafts.cancel,
  drafts.suspend,
  drafts.restore,
]);
export type Draft = z.infer<typeof draftShape>;

/** What approving the change commits to. Kept in the order, apart from payment and from access. */
export type Terms = {
  planId: string | null;
  planRevision: number | null;
  planName: string | null;
  currency: string;
  listMinor: number;
  amountMinor: number;
  discountMinor: number;
  taxMinor: number;
  seats: number;
  channels: number | null;
  numbers: number | null;
  months: number | null;
  startsOn: string;
  endsBefore: string;
  paymentMethod: 'card' | 'bank' | 'cash' | 'online' | 'other' | 'credit' | null;
  creditDays: number | null;
};

export type Preview = {
  action: Action;
  businessId: string;
  businessName: string;
  environment?: string;
  recipient: { ownerRef: string; email: string | null } | null;
  amountMinor: number | null;
  currency: string | null;
  listPriceMinor: number | null;
  discountMinor: number | null;
  taxMinor: number | null;
  totalMinor: number | null;
  plan: string | null;
  months: number | null;
  startsOn: string | null;
  endsBefore: string | null;
  limits: { seats: number | null; channels: number | null; whatsappNumbers: number | null } | null;
  effects: string[];
  sideEffects: string[];
  warnings: string[];
  proration: {
    unusedCreditMinor: number;
    newPriceMinor: number;
    dueNowMinor: number;
    previousEnd: string;
  } | null;
  /** What the new plan includes, what was used so far, and what more would cost. */
  excess: { measure: Measure; included: number; used: number; perThousandMinor: number | null }[];
  before: {
    seats: number | null;
    channels: number | null;
    whatsappNumbers: number | null;
    plan: string | null;
  } | null;
  expiresAt?: string;
};

export type Contact = { ref: string; business: string | null; email: string; verified_at: Date };

export async function contactNamed(tx: Transaction, ref: string, business: string) {
  const { rows } = await tx.query<Contact>(
    'select ref,business,email,verified_at from platform_contacts where ref=$1 and removed_at is null',
    [ref],
  );
  const found = rows[0];
  // A contact checked for one business is never used for another.
  if (!found || (found.business && found.business !== business)) throw invalid('ownerRef');
  return found;
}

/** What has to be the same when a person approves and when the program acts. */
export type Preconditions = Record<string, unknown>;
export function preconditionsOf(
  state: Snapshot | null,
  extra: { planRevision: number | null; rulesVersion: number; contact: string | null; ownership: boolean },
): Preconditions {
  const { ownership, ...fixed } = extra;
  return {
    ...fixed,
    exists: !!state,
    ...(state && {
      subscription: state.subscription && {
        source: state.subscription.source,
        status: state.subscription.status,
        price: state.subscription.price_id,
        seats: state.subscription.seats,
        periodEnd: iso(state.subscription.period_end),
        cancelAt: iso(state.subscription.cancel_at),
      },
      trialEndsAt: iso(state.trial?.trial_ends_at),
      limits: state.own ?? null,
      suspended: !!state.suspension,
      closing: !!state.closing,
      ...(ownership && { owned: state.owned }),
    }),
  };
}

export const stateOf = async (tx: Transaction, business: string) => {
  const found = await tx.query('select 1 from workspaces where id=$1', [business]);
  return found.rows.length ? snapshot(tx, business) : null;
};

/** Same date a number of months on, as the database counts it, so that preview and agreement never differ. */
const monthsOn = async (tx: Transaction, date: string, count: number) =>
  (await tx.query<{ d: string }>('select ($1::date+make_interval(months=>$2))::date::text d', [date, count]))
    .rows[0].d;
const todayIn = async (tx: Transaction, zone: string) =>
  (await tx.query<{ d: string }>('select (now() at time zone $1)::date::text d', [zone])).rows[0].d;

async function handPlan(tx: Transaction, id: string) {
  const plan = (await approvedPlans(tx)).find((one) => one.id === id);
  // A card plan is bought by the client with the card provider, never applied from here.
  if (!plan || !plan.price_id.startsWith(handPrice)) throw invalid('plan');
  return plan;
}

function priceOf(plan: PlanRow, seatCount: number, count: number) {
  if (plan.every === 'year' && count % 12) throw invalid('months');
  return plan.seat_minor * seatCount * (plan.every === 'year' ? count / 12 : count);
}

function credit(method: string, days: number | undefined, settings: Settings) {
  if (method !== 'credit') {
    if (days !== undefined) throw invalid('creditDays');
    return null;
  }
  if (!days || days > settings.creditDaysMax) throw invalid('creditDays');
  return days;
}

function fitsPlan(plan: PlanRow, wanted: { seats: number; channels: number | null; numbers: number | null }) {
  if (wanted.channels !== null && plan.channels !== null && wanted.channels > plan.channels)
    throw conflict('planChannels');
  if (wanted.numbers !== null && wanted.channels !== null && wanted.numbers > wanted.channels)
    throw invalid('whatsappNumbers');
}

/** A smaller plan or limit never strands what the business already uses. */
async function refuseBelowUsage(
  tx: Transaction,
  state: Snapshot,
  wanted: {
    seats: number | null;
    channels: number | null;
    numbers: number | null;
    storageMb?: number | null;
  },
) {
  if (wanted.seats !== null && state.seatsUsed > wanted.seats) throw conflict('belowUsage', 'seats');
  if (wanted.channels !== null && state.channelsUsed > wanted.channels)
    throw conflict('belowUsage', 'channels');
  if (wanted.numbers !== null && state.numbersUsed > wanted.numbers)
    throw conflict('belowUsage', 'whatsappNumbers');
  if (wanted.storageMb && (await storedBytes(tx, state.id)) > wanted.storageMb * 1_048_576)
    throw conflict('belowUsage', 'storage');
}

const handPlanRuns = (state: Snapshot) =>
  state.subscription?.source === 'manual' &&
  state.subscription.status === 'active' &&
  state.subscription.period_end!.getTime() > Date.now();
const cardPlanRuns = (state: Snapshot) =>
  state.subscription?.source === 'stripe' &&
  ['trialing', 'active', 'past_due'].includes(state.subscription.status);

export type Prepared = {
  business: string;
  payload: Draft;
  preview: Preview;
  preconditions: Preconditions;
  terms: Terms | null;
};

/**
 * Works out what a draft would do, from the server's own records. Runs inside the scope of the business (or of the id
 * reserved for a new one) and writes nothing.
 */
export async function prepare(
  tx: Transaction,
  draft: Draft,
  business: string,
  settings: Settings,
): Promise<Prepared> {
  const state = await stateOf(tx, business);
  const fresh = draft.action === 'onboard' || draft.action === 'create';
  if (fresh ? state : !state) throw state ? conflict('companyExists') : conflict('missing');
  if (state?.closing) throw conflict('businessClosing');
  const warnings: string[] = [];
  const name = fresh ? draft.company.name : state!.name;
  if (fresh) {
    const { rows } = await tx.query<{ same: boolean }>('select same from similar_companies($1)', [name]);
    if (rows.some(({ same }) => same)) throw conflict('duplicateCompany');
    if (rows.length) warnings.push('similarName');
  }
  const ownerRef = 'ownerRef' in draft ? (draft.ownerRef ?? null) : null;
  const contact = ownerRef ? await contactNamed(tx, ownerRef, business) : null;
  const preview: Preview = {
    action: draft.action,
    businessId: business,
    businessName: name,
    recipient: contact ? { ownerRef: contact.ref, email: maskEmail(contact.email) } : null,
    amountMinor: null,
    currency: null,
    listPriceMinor: null,
    discountMinor: null,
    taxMinor: null,
    totalMinor: null,
    plan: null,
    months: null,
    startsOn: null,
    endsBefore: null,
    limits: null,
    effects: [],
    sideEffects: [],
    warnings,
    proration: null,
    excess: [],
    before: state && {
      seats: state.account.seat_limit,
      channels: state.account.channel_limit,
      whatsappNumbers: state.account.number_limit,
      plan: state.account.plan?.name ?? null,
    },
  };
  let terms: Terms | null = null;
  let planRevision: number | null = null;
  let planChannels: number | null = null;
  const zone = fresh ? draft.company.timeZone : state!.time_zone;
  const today = await todayIn(tx, zone);

  const paidTerms = async (
    plan: PlanRow,
    wanted: {
      seats: number;
      channels: number | null;
      numbers: number | null;
      months: number;
      startsOn: string;
      endsBefore?: string;
      currency: string;
      amountMinor: number;
      taxMinor: number;
      paymentMethod: NonNullable<Terms['paymentMethod']>;
      creditDays?: number;
    },
    dueMinor = wanted.amountMinor,
  ): Promise<Terms> => {
    if (wanted.currency !== plan.currency) throw invalid('currency');
    const listMinor = priceOf(plan, wanted.seats, wanted.months);
    if (wanted.amountMinor > listMinor) warnings.push('aboveListPrice');
    const endsBefore = await monthsOn(tx, wanted.startsOn, wanted.months);
    if (wanted.endsBefore && wanted.endsBefore !== endsBefore) throw invalid('endsBefore');
    if (endsBefore <= today) throw conflict('periodOver');
    if (wanted.startsOn > (await monthsOn(tx, today, 12))) throw invalid('startsOn');
    planRevision = plan.revision;
    planChannels = plan.channels;
    return {
      planId: plan.id,
      planRevision: plan.revision,
      planName: plan.name,
      currency: plan.currency,
      listMinor,
      amountMinor: dueMinor,
      discountMinor: Math.max(0, listMinor - wanted.amountMinor),
      taxMinor: wanted.taxMinor,
      seats: wanted.seats,
      channels: wanted.channels,
      numbers: wanted.numbers,
      months: wanted.months,
      startsOn: wanted.startsOn,
      endsBefore,
      paymentMethod: wanted.paymentMethod,
      creditDays: credit(wanted.paymentMethod, wanted.creditDays, settings),
    };
  };
  const trialTerms = async (
    days: number,
    seatCount: number,
    channels: number | null,
    numbers: number | null,
  ) => {
    if (days > settings.trialDays) throw invalid('trialDays');
    // The trial record holds at most a hundred seats.
    if (seatCount > 100) throw invalid('seats');
    const { rows } = await tx.query<{ d: string }>('select ($1::date+$2::int)::text d', [today, days]);
    return {
      planId: null,
      planRevision: null,
      planName: null,
      currency: fresh ? draft.company.currency : state!.currency,
      listMinor: 0,
      amountMinor: 0,
      discountMinor: 0,
      taxMinor: 0,
      seats: seatCount,
      channels,
      numbers,
      months: null,
      startsOn: today,
      endsBefore: rows[0].d,
      paymentMethod: null,
      creditDays: null,
    } satisfies Terms;
  };

  switch (draft.action) {
    case 'onboard': {
      preview.effects = ['create', draft.trialDays ? 'trial' : 'activate', 'inviteOwner'];
      preview.sideEffects = ['createsCompany', 'emailsOwnerInvitation'];
      if (draft.trialDays !== undefined) {
        if (draft.plan || draft.amountMinor !== undefined || draft.paymentMethod) throw invalid('trialDays');
        terms = await trialTerms(draft.trialDays, draft.seats, draft.channels, draft.whatsappNumbers);
        preview.sideEffects.push('startsTrial');
      } else {
        if (!draft.plan || !draft.period || draft.amountMinor === undefined || !draft.currency)
          throw invalid('plan');
        if (!draft.paymentMethod || !draft.startsOn) throw invalid('paymentMethod');
        const plan = await handPlan(tx, draft.plan);
        if (plan.every !== draft.period) throw invalid('period');
        fitsPlan(plan, { seats: draft.seats, channels: draft.channels, numbers: draft.whatsappNumbers });
        terms = await paidTerms(plan, {
          ...draft,
          numbers: draft.whatsappNumbers,
          months: draft.months ?? (draft.period === 'year' ? 12 : 1),
          currency: draft.currency,
          amountMinor: draft.amountMinor,
          paymentMethod: draft.paymentMethod,
          startsOn: draft.startsOn,
        });
        preview.sideEffects.push('appliesPlan', 'recordsInvoice');
      }
      break;
    }
    case 'create':
      preview.effects = contact ? ['create', 'inviteOwner'] : ['create'];
      preview.sideEffects = contact ? ['createsCompany', 'emailsOwnerInvitation'] : ['createsCompany'];
      break;
    case 'invite':
      if (state!.owned) throw conflict('adminInside');
      preview.effects = ['inviteOwner'];
      preview.sideEffects = ['emailsOwnerInvitation', 'endsEarlierInvitation'];
      break;
    case 'trial':
      if (state!.trial || handPlanRuns(state!) || cardPlanRuns(state!)) throw conflict('trialUsed');
      terms = await trialTerms(draft.trialDays, draft.seats, null, null);
      preview.effects = ['trial'];
      preview.sideEffects = ['startsTrial'];
      break;
    case 'activate': {
      if (handPlanRuns(state!)) throw conflict('planRuns');
      if (cardPlanRuns(state!)) throw conflict('cardPlanRuns');
      const plan = await handPlan(tx, draft.plan);
      if (plan.every !== draft.period) throw invalid('period');
      const wanted = { seats: draft.seats, channels: draft.channels, numbers: draft.whatsappNumbers };
      fitsPlan(plan, wanted);
      await refuseBelowUsage(tx, state!, { ...wanted, storageMb: plan.storage_mb });
      terms = await paidTerms(plan, {
        ...draft,
        numbers: draft.whatsappNumbers,
        months: draft.months ?? (draft.period === 'year' ? 12 : 1),
      });
      preview.effects = ['activate'];
      preview.sideEffects = ['appliesPlan', 'recordsInvoice'];
      break;
    }
    case 'renew': {
      if (state!.subscription?.source !== 'manual' || state!.subscription.status !== 'active')
        throw conflict('noHandPlan');
      const term = currentTerm(state!)!;
      const { rows } = await tx.query<PlanRow>(
        `select id,price_id,name,currency::text currency,seat_minor,every,live,channels,messages,ai_calls,storage_mb,
           extras,offered,revision from platform_plans where price_id=$1`,
        [state!.subscription.price_id],
      );
      const plan = rows[0];
      const end = state!.subscription.period_end!;
      const { rows: from } = await tx.query<{ d: string }>(
        'select ($1::timestamptz at time zone $2)::date::text d',
        [end.toISOString(), zone],
      );
      const count = draft.months ?? term.months;
      const seatCount = draft.seats ?? term.seats;
      await refuseBelowUsage(tx, state!, { seats: seatCount, channels: null, numbers: null });
      terms = await paidTerms(plan, {
        ...draft,
        seats: seatCount,
        channels: null,
        numbers: null,
        months: count,
        startsOn: from[0].d,
      });
      preview.effects = ['renew'];
      preview.sideEffects = [
        'extendsTerm',
        'recordsInvoice',
        ...(state!.subscription.cancel_at ? ['endsCancellation'] : []),
      ];
      break;
    }
    case 'changePlan': {
      if (cardPlanRuns(state!)) throw conflict('cardPlanRuns');
      if (!handPlanRuns(state!)) throw conflict('noHandPlan');
      const plan = await handPlan(tx, draft.plan);
      if (plan.every !== draft.period) throw invalid('period');
      await refuseBelowUsage(tx, state!, {
        seats: draft.seats,
        channels: plan.channels,
        numbers: null,
        storageMb: plan.storage_mb,
      });
      const term = currentTerm(state!)!;
      // A renewal that is already agreed for later would be ended by the new plan, with its money.
      if (state!.terms.some((one) => !one.ended_at && one.starts_at.getTime() > Date.now()))
        throw conflict('renewalAhead');
      if (term.currency !== draft.currency) throw invalid('currency');
      // A period that already took credit from an older one is worth its whole price, not only what was paid anew.
      const { rows: changed } = await tx.query<{ value: number }>(
        `select (p.payload->'draft'->>'amountMinor')::int+o.tax value from platform_orders o
           join platform_proposals p on p.id=o.proposal_id and p.version=o.version
         where o.id=$1 and o.action='changePlan'`,
        [term.id],
      );
      const [from, to] = [term.starts_at.getTime(), term.ends_at.getTime()];
      const left = Math.max(0, Math.min(1, (to - Date.now()) / (to - from)));
      // Only money that was received is given back as credit.
      const worth = changed[0]?.value ?? term.amount;
      // A change that cost nothing, because credit covered it, has no payment and is still worth its price.
      const covered = term.paid_on || (!term.amount && !!changed[0]);
      const unused = covered ? Math.max(0, Math.floor((worth - term.refunded) * left)) : 0;
      if (!term.paid_on && term.amount) warnings.push('currentTermUnpaid');
      const due = Math.max(0, draft.amountMinor - unused);
      terms = await paidTerms(
        plan,
        {
          ...draft,
          channels: null,
          numbers: null,
          months: draft.months ?? (draft.period === 'year' ? 12 : 1),
          startsOn: today,
        },
        due,
      );
      preview.proration = {
        unusedCreditMinor: unused,
        newPriceMinor: draft.amountMinor,
        dueNowMinor: due + draft.taxMinor,
        previousEnd: iso(term.ends_at)!,
      };
      const used = await countUse(tx, state!.id, state!.account);
      preview.excess = used.flatMap(({ measure, used: spent }) => {
        const included = measure === 'ai' ? plan.ai_calls : plan.messages;
        if (included === null) return [];
        const unit = plan.extras[measure]?.unit;
        const perThousandMinor = unit === undefined ? null : Math.round(Number(unit) * 1000);
        return [{ measure, included, used: spent, perThousandMinor }];
      });
      const measures = [
        ['messages', state!.account.plan?.messages ?? null, plan.messages],
        ['ai', state!.account.plan?.ai_calls ?? null, plan.ai_calls],
      ] as const;
      for (const [measure, was, will] of measures)
        if (will !== null && (was === null || will < was)) warnings.push(`lessAllowance.${measure}`);
      preview.effects = ['changePlan'];
      preview.sideEffects = ['replacesTerm', 'recordsInvoice', 'newRenewalDate'];
      break;
    }
    case 'setLimits': {
      const wanted = { seats: draft.seats, channels: draft.channels, numbers: draft.whatsappNumbers };
      await refuseBelowUsage(tx, state!, wanted);
      if (wanted.seats !== null && state!.subscription?.seats && wanted.seats < state!.subscription.seats)
        throw conflict('belowPlan', 'seats');
      // Seats beyond what a paying business bought would be saved and give nobody a seat. A change of plan buys them.
      if (
        wanted.seats !== null &&
        ['active', 'grace'].includes(state!.account.standing) &&
        state!.subscription?.seats &&
        wanted.seats > state!.subscription.seats
      )
        throw conflict('abovePaidSeats', 'seats');
      preview.limits = {
        seats: draft.seats,
        channels: draft.channels,
        whatsappNumbers: draft.whatsappNumbers,
      };
      preview.effects = ['setLimits'];
      preview.sideEffects = ['changesLimits'];
      break;
    }
    case 'cancel':
      if (state!.subscription?.source !== 'manual' || state!.subscription.status !== 'active')
        throw conflict('noHandPlan');
      if (state!.subscription.cancel_at) throw conflict('alreadyCancelled');
      preview.endsBefore = (
        await tx.query<{ d: string }>('select ($1::timestamptz at time zone $2)::date::text d', [
          state!.subscription.period_end!.toISOString(),
          zone,
        ])
      ).rows[0].d;
      preview.effects = ['cancel'];
      preview.sideEffects = ['endsAtPeriodEnd'];
      break;
    case 'suspend':
      if (state!.suspension) throw conflict('alreadySuspended');
      preview.effects = ['suspend'];
      preview.sideEffects = ['stopsStaffAndSending', 'storedDataKept', 'otherBusinessesUnaffected'];
      break;
    case 'restore':
      if (!state!.suspension) throw conflict('notSuspended');
      preview.effects = ['restore'];
      preview.sideEffects = ['staffBack', 'waitingMessagesNotSentLate'];
      break;
  }
  if (terms && state?.own?.seats && terms.seats > state.own.seats)
    preview.sideEffects.push('raisesSeatLimit');
  if (terms) {
    preview.amountMinor = terms.amountMinor;
    preview.currency = terms.currency;
    preview.listPriceMinor = terms.listMinor;
    preview.discountMinor = terms.discountMinor;
    preview.taxMinor = terms.taxMinor;
    preview.totalMinor = terms.amountMinor + terms.taxMinor;
    preview.plan = terms.planName;
    preview.months = terms.months;
    preview.startsOn = terms.startsOn;
    preview.endsBefore = terms.endsBefore;
    // An order that names no channel or number figure keeps the one set for this business, then the plan's applies.
    preview.limits = {
      seats: terms.seats,
      channels: terms.channels ?? state?.own?.channels ?? planChannels,
      whatsappNumbers: terms.numbers ?? state?.own?.numbers ?? null,
    };
  }
  return {
    business,
    payload: draft,
    preview,
    preconditions: preconditionsOf(state, {
      planRevision,
      rulesVersion: terms ? settings.rulesVersion : 0,
      contact: contact ? iso(contact.verified_at) : null,
      // An owner who joins matters where an owner is invited. It never voids an order that was paid for.
      ownership: ['onboard', 'create', 'invite'].includes(draft.action),
    }),
    terms,
  };
}
