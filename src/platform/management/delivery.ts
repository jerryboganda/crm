import { z } from 'zod';
import { origin, type Transaction } from '../../db.ts';
import { ClientError, uuid } from '../../http.ts';
import { homeOf } from '../../places.ts';
import { digestOf, newToken } from '../../tokens.ts';
import { note } from './audit.ts';
import { asNobody, asOperator, conflict, environment, iso, maskEmail, missing } from './common.ts';
import { orderNamed, orderView, ordersOf, wake } from './ledger.ts';
import { readSettings } from './policy.ts';
import { currentTerm, paymentOf, setupOf, snapshot } from './reads.ts';
import { channelKinds } from './lists.ts';

export { channelKinds };

export type State = 'done' | 'pending' | 'blocked' | 'notApplicable';
export type Who = 'operator' | 'client' | 'platform';
export type Item = {
  id: string;
  /** The step of delivery it belongs to, from 1 (choose the company) to 7 (leaving). */
  step: number;
  state: State;
  responsible: Who;
  verifiedAt: string | null;
  /** A short code for what stands in the way. */
  blocker: string | null;
  note: string | null;
};

/** What only a person can find out, and so records. */
export const manualItems = [
  'agentTested',
  'managerTested',
  'contentReviewed',
  'enquiry',
  'assignment',
  'reply',
  'followUp',
  'sandboxCheckout',
  'accessGuide',
  'training',
  'checklist',
  'exitTerms',
] as const;
/** Computed, but a person may say that a business does not need it. */
const optionalItems = ['customAddress', 'aiConnected', 'templatesReviewed'] as const;

export const checkShape = z
  .object({
    business: uuid,
    item: z.enum([...manualItems, ...optionalItems]),
    state: z.enum(['done', 'pending', 'blocked', 'notApplicable']),
    note: z.string().trim().max(500).default(''),
  })
  .strict();

export const deliveryShape = z
  .object({
    business: uuid,
    displayName: z.string().trim().max(140),
    region: z.string().trim().max(60),
    nextReview: z.iso.date().nullable(),
    /** The channels that are paid for, by kind. */
    contracted: z.partialRecord(z.enum(channelKinds), z.number().int().min(0).max(50)),
  })
  .strict();

type Delivery = {
  region: string | null;
  display_name: string | null;
  next_review: string | null;
  contracted: Partial<Record<(typeof channelKinds)[number], number>>;
};
export const deliveryOf = async (tx: Transaction, business: string) =>
  (
    await tx.query<Delivery>(
      'select region,display_name,next_review::text next_review,contracted from platform_delivery where business=$1',
      [business],
    )
  ).rows[0] ?? { region: null, display_name: null, next_review: null, contracted: {} };

type ChannelRow = {
  kind: (typeof channelKinds)[number];
  state: 'connected' | 'attention';
  received: boolean;
  sent: boolean;
  checked_at: Date | null;
};
/** Each connected account with what was proved on it. No name or number of an account is read. */
async function channelsOf(tx: Transaction) {
  const { rows } = await tx.query<ChannelRow>(
    `with accounts as (
       select id,kind,state,null::text surface from channels where archived_at is null and kind<>'test'
       union all
       select id,'instagram',state,'instagram' from channels where archived_at is null and kind='messenger' and linked_id is not null)
     select a.kind,a.state,
       coalesce((select k.worked from channel_checks k where k.channel_id=a.id and k.step='in'
         and k.surface is not distinct from a.surface order by k.checked_at desc limit 1),false) received,
       coalesce((select k.worked from channel_checks k where k.channel_id=a.id and k.step='text'
         and k.surface is not distinct from a.surface order by k.checked_at desc limit 1),false) sent,
       (select max(k.checked_at) from channel_checks k where k.channel_id=a.id
         and k.surface is not distinct from a.surface) checked_at
     from accounts a order by a.kind,a.id`,
  );
  return rows;
}

/** Every step of bringing a business in, with where it stands, who acts and when it was last seen. Needs its scope. */
export async function readinessOf(tx: Transaction, business: string) {
  const state = await snapshot(tx, business);
  const delivery = await deliveryOf(tx, business);
  const settings = await readSettings(tx);
  const channels = await channelsOf(tx);
  const one = async <T>(sql: string) => (await tx.query<T>(sql)).rows[0] as T | undefined;
  const checks = new Map(
    (
      await tx.query<{ item: string; state: State; note: string | null; checked_at: Date }>(
        'select item,state,note,checked_at from platform_checks where business=$1',
        [business],
      )
    ).rows.map((row) => [row.item, row]),
  );
  const { rows: same } = await tx.query<{ same: boolean }>('select same from similar_companies($1)', [
    state.name,
  ]);
  const address = await one<{ verified_at: Date | null; missing_since: Date | null }>(
    "select verified_at,missing_since from workspace_addresses where kind='custom'",
  );
  const ai = await one<{ at: Date }>(
    'select connected_at at from ai_services where removed_at is null limit 1',
  );
  const offers = (
    await tx.query<{ reviewed_at: Date | null; dismissed_at: Date | null }>(
      'select reviewed_at,dismissed_at from template_offers',
    )
  ).rows;
  const owner = await one<{ seen_at: Date | null }>(
    "select max(seen_at) seen_at from memberships where role='owner' and revoked_at is null",
  );
  const handed = await one<{ finished_at: Date }>(
    `select s.finished_at from platform_operation_steps s join platform_operations o on o.id=s.operation_id
     where o.business=current_setting('crm.workspace')::uuid and s.name='delivery' and s.status='done'
       and s.detail ? 'handedOver' order by s.finished_at desc limit 1`,
  );
  const accepted = (
    await tx.query<{ accepted_at: Date }>(
      "select accepted_at from platform_acceptances where business=$1 and kind='delivery' and accepted_at is not null order by accepted_at limit 1",
      [business],
    )
  ).rows[0];
  const now = new Date().toISOString();
  const items: Item[] = [];
  const add = (
    step: number,
    id: string,
    responsible: Who,
    done: boolean,
    more: { blocker?: string; at?: Date | string | null; none?: boolean } = {},
  ) => {
    const recorded = checks.get(id);
    const marked = recorded?.state === 'notApplicable';
    const state: State =
      marked || more.none ? 'notApplicable' : done ? 'done' : more.blocker ? 'blocked' : 'pending';
    items.push({
      id,
      step,
      state,
      responsible,
      verifiedAt: marked ? iso(recorded.checked_at) : (iso(more.at) ?? (state === 'done' ? now : null)),
      blocker: state === 'blocked' ? more.blocker! : null,
      note: recorded?.note ?? null,
    });
  };
  const manual = (step: number, id: (typeof manualItems)[number], responsible: Who) => {
    const recorded = checks.get(id);
    items.push({
      id,
      step,
      state: recorded?.state ?? 'pending',
      responsible,
      verifiedAt: iso(recorded?.checked_at),
      blocker: recorded?.state === 'blocked' ? 'recorded' : null,
      note: recorded?.note ?? null,
    });
  };

  add(1, 'companyOne', 'platform', same.filter((row) => row.same).length === 1, {
    blocker: 'duplicateCompany',
  });
  add(
    1,
    'companyDetails',
    'operator',
    !!(delivery.region && state.name && state.locale && state.currency && state.time_zone),
  );
  add(2, 'invitationSent', 'operator', state.owned || !!state.invitation?.sent_at || !!handed, {
    at: state.invitation?.sent_at ?? handed?.finished_at,
  });
  add(2, 'invitationAccepted', 'client', state.owned);
  add(2, 'adminSignedIn', 'client', !!owner?.seen_at, { at: owner?.seen_at });
  const status = state.account.standing;
  add(3, 'planActive', 'operator', ['active', 'grace', 'trial'].includes(status), {
    blocker: status === 'restricted' ? 'restricted' : undefined,
  });
  add(3, 'limitsSet', 'operator', state.account.seat_limit !== null);
  manual(3, 'agentTested', 'operator');
  manual(3, 'managerTested', 'operator');
  add(3, 'customAddress', 'client', !!address?.verified_at && !address.missing_since, {
    none: !address,
    blocker: address?.missing_since ? 'addressRecordGone' : undefined,
    at: address?.verified_at,
  });
  const connected = (kind: string) => channels.filter((channel) => channel.kind === kind);
  const contracted = Object.entries(delivery.contracted).filter(([, count]) => count);
  const short = contracted.filter(
    ([kind, count]) => connected(kind).filter((channel) => channel.state === 'connected').length < count,
  );
  add(4, 'channelsConnected', 'client', contracted.length ? !short.length : channels.length > 0, {
    blocker: channels.some((channel) => channel.state === 'attention') ? 'channelNeedsAttention' : undefined,
  });
  const tested = channels.filter((channel) => channel.received && channel.sent);
  add(4, 'channelsTested', 'operator', channels.length > 0 && tested.length === channels.length, {
    at: tested.at(-1)?.checked_at,
  });
  add(4, 'aiConnected', 'client', !!ai, { at: ai?.at });
  add(
    5,
    'templatesReviewed',
    'client',
    offers.every((offer) => offer.reviewed_at || offer.dismissed_at),
    {
      none: !offers.length,
    },
  );
  manual(5, 'contentReviewed', 'client');
  for (const id of ['enquiry', 'assignment', 'reply', 'followUp', 'sandboxCheckout'] as const)
    manual(6, id, 'operator');
  manual(6, 'accessGuide', 'operator');
  manual(6, 'training', 'operator');
  add(6, 'supportContact', 'operator', !!(settings.supportContact && settings.supportHours));
  manual(6, 'checklist', 'operator');
  add(6, 'deliveryAccepted', 'client', !!accepted, { at: accepted?.accepted_at });
  manual(7, 'exitTerms', 'operator');

  return {
    businessId: business,
    setup: setupOf(state),
    status: state.suspension ? 'suspended' : state.closing ? 'closing' : status,
    items,
    channels: channels.map((channel) => ({
      kind: channel.kind,
      state: channel.state,
      received: channel.received,
      sent: channel.sent,
      checkedAt: iso(channel.checked_at),
    })),
    contracted: delivery.contracted,
    exit: {
      suspendedSince: iso(state.suspension?.suspended_at),
      closingEraseAt: iso(state.closing?.erase_at),
      subscriptionEndsAt: iso(state.subscription?.cancel_at),
    },
    asOf: now,
  };
}

/** What a program is told. An operator's own notes stay with operators. */
export const readiness = async (operator: string, business: string) => {
  const found = await asOperator(operator, (tx) => readinessOf(tx, business), business);
  return { ...found, items: found.items.map((item) => ({ ...item, note: null })) };
};

export async function saveCheck(tx: Transaction, operator: string, check: z.infer<typeof checkShape>) {
  const optional = (optionalItems as readonly string[]).includes(check.item);
  if (optional && check.state !== 'notApplicable' && check.state !== 'pending') throw conflict('computed');
  await tx.query(
    `insert into platform_checks (business,item,state,note,checked_by) values ($1,$2,$3,$4,$5)
     on conflict (business,item) do update set state=excluded.state,note=excluded.note,checked_by=excluded.checked_by,
       checked_at=now()`,
    [check.business, check.item, check.state, check.note || null, operator],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'delivery.check',
    outcome: 'succeeded',
    business: check.business,
    after: { item: check.item, state: check.state },
  });
}

export async function saveDelivery(tx: Transaction, operator: string, next: z.infer<typeof deliveryShape>) {
  await tx.query(
    `insert into platform_delivery (business,display_name,region,next_review,contracted,updated_by)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (business) do update set display_name=excluded.display_name,region=excluded.region,
       next_review=excluded.next_review,contracted=excluded.contracted,updated_by=excluded.updated_by,updated_at=now()`,
    [
      next.business,
      next.displayName || null,
      next.region || null,
      next.nextReview,
      JSON.stringify(next.contracted),
      operator,
    ],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'delivery.saved',
    outcome: 'succeeded',
    business: next.business,
    after: next,
  });
}

/** The one page handed to a client for its company. It holds no password, key or link that could be used again. */
export async function receiptOf(tx: Transaction, business: string) {
  const state = await snapshot(tx, business);
  const ready = await readinessOf(tx, business);
  const settings = await readSettings(tx);
  const delivery = await deliveryOf(tx, business);
  const { rows: owners } = await tx.query<{ email: string }>('select email from platform_owner_emails($1)', [
    business,
  ]);
  const stamps = (
    await tx.query<{ invited: Date | null; accepted: Date | null; live: Date | null }>(
      `select (select min(sent_at) from invitations where operator_id is not null) invited,
         (select min(used_at) from invitations where operator_id is not null) accepted,
         (select min(accepted_at) from platform_acceptances where business=$1 and kind='delivery') live`,
      [business],
    )
  ).rows[0];
  const term = currentTerm(state);
  return {
    companyId: business,
    companyName: delivery.display_name ?? state.name,
    admin: maskEmail(owners[0]?.email ?? state.invitation?.email),
    signInAddress: await homeOf(tx),
    setup: ready.setup,
    invitedAt: iso(stamps.invited),
    acceptedAt: iso(stamps.accepted),
    // Accepting the handover alone does not make a client live: the owner has to have joined too.
    liveAt: ready.setup === 'live' ? iso(stamps.live) : null,
    // A trial has an end date to show even where no plan is named for it.
    plan:
      state.account.plan || state.account.standing === 'trial'
        ? {
            name: state.account.plan?.name ?? null,
            from: iso(term?.starts_at ?? state.subscription?.period_start),
            to: iso(term?.ends_at ?? state.subscription?.period_end),
            trialEndsAt: state.account.standing === 'trial' ? iso(state.trial?.trial_ends_at) : null,
            payment: paymentOf(state),
          }
        : null,
    limits: {
      seats: state.account.seat_limit,
      channels: state.account.channel_limit,
      whatsappNumbers: state.account.number_limit,
    },
    usage: { seats: state.seatsUsed, channels: state.channelsUsed, whatsappNumbers: state.numbersUsed },
    channelTests: ready.channels,
    working: ready.items.filter((item) => item.state === 'done').map((item) => item.id),
    outstanding: ready.items
      .filter((item) => item.state === 'pending' || item.state === 'blocked')
      .map(({ id, responsible, blocker }) => ({ item: id, responsible, blocker })),
    supportHours: settings.supportHours || null,
    supportContact: settings.supportContact || null,
    nextReview: delivery.next_review,
    environment: environment(),
    generatedAt: new Date().toISOString(),
  };
}

export const acceptanceShape = z.union([
  z.object({ kind: z.literal('order'), order: z.string().regex(/^ord_[0-9a-f]{16}$/) }).strict(),
  z.object({ kind: z.literal('delivery'), business: uuid }).strict(),
]);

/** What the client is shown, as it stands when the link or the record is made. */
async function subjectOf(tx: Transaction, wanted: z.infer<typeof acceptanceShape>) {
  if (wanted.kind === 'delivery')
    return { business: wanted.business, order: null, snapshot: await receiptOf(tx, wanted.business) };
  const order = await orderNamed(tx, wanted.order);
  if (order.cancelled_at) throw conflict('orderCancelled');
  if (order.expires_at.getTime() <= Date.now()) throw conflict('orderExpired');
  if (order.accepted) throw conflict('alreadyAccepted');
  const settings = await readSettings(tx);
  if (!settings.rules || settings.rulesVersion !== order.rules_version) throw conflict('rulesUnconfirmed');
  const { rows } = await tx.query<{ name: string }>(
    `select coalesce((select name from workspaces where id=o.business),
       p.payload->'draft'->'company'->>'name') name
     from platform_orders o join platform_proposals p on p.id=o.proposal_id and p.version=o.version where o.id=$1`,
    [order.id],
  );
  const view = orderView(order);
  return {
    business: order.business,
    order: order.id,
    snapshot: {
      company: rows[0].name,
      order: order.ref,
      plan: view.plan,
      seats: view.seats,
      channels: view.channels,
      whatsappNumbers: view.whatsappNumbers,
      months: view.months,
      startsOn: view.startsOn,
      endsBefore: view.endsBefore,
      currency: view.currency,
      amountMinor: view.amountMinor,
      discountMinor: view.discountMinor,
      taxMinor: view.taxMinor,
      dueMinor: view.dueMinor,
      paymentMethod: view.paymentMethod,
      balanceDueOn: view.balanceDueOn,
      rulesVersion: order.rules_version,
      rules: settings.rules,
    },
  };
}

/** A link for the client, good once and for two weeks. Only its digest is kept, so it is shown once. */
export async function acceptanceLink(
  tx: Transaction,
  operator: string,
  wanted: z.infer<typeof acceptanceShape>,
) {
  const { business, order, snapshot: shown } = await subjectOf(tx, wanted);
  await tx.query(
    `update platform_acceptances set revoked_at=now() where business=$1 and kind=$2 and order_id is not distinct from $3
       and accepted_at is null and revoked_at is null`,
    [business, wanted.kind, order],
  );
  const token = newToken();
  await tx.query(
    `insert into platform_acceptances (business,kind,order_id,snapshot,digest,expires_at,created_by)
     values ($1,$2,$3,$4,$5,now()+interval '14 days',$6)`,
    [business, wanted.kind, order, JSON.stringify(shown), digestOf(token), operator],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: `acceptance.link.${wanted.kind}`,
    outcome: 'succeeded',
    business,
  });
  return { url: `${origin}/accept#${token}` };
}

export const recordShape = z
  .object({
    of: acceptanceShape,
    name: z.string().trim().min(1).max(120),
    /** Where the written yes is kept: a signed order number, an e-mail's date and subject. */
    reference: z.string().trim().min(3).max(500),
  })
  .strict();

export async function recordAcceptance(
  tx: Transaction,
  operator: string,
  record: z.infer<typeof recordShape>,
) {
  const { business, order, snapshot: shown } = await subjectOf(tx, record.of);
  await tx.query(
    `insert into platform_acceptances (business,kind,order_id,snapshot,accepted_at,accepted_name,reference,created_by)
     values ($1,$2,$3,$4,now(),$5,$6,$7)`,
    [business, record.of.kind, order, JSON.stringify(shown), record.name, record.reference, operator],
  );
  await wake(tx, business);
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: `acceptance.recorded.${record.of.kind}`,
    outcome: 'succeeded',
    business,
  });
}

export const ordersAndReceipt = (operator: string, business: string) =>
  asOperator(
    operator,
    async (tx) => ({
      orders: (await ordersOf(tx, business)).map(orderView),
      receipt: await receiptOf(tx, business),
    }),
    business,
  );

export const tokenShape = z.string().regex(/^[0-9a-f]{64}$/);
type Shown = {
  kind: 'order' | 'delivery';
  snapshot: Record<string, unknown>;
  expires_at: Date;
  accepted_at: Date | null;
  revoked: boolean;
};
const shownFor = async (tx: Transaction, token: string) => {
  const { rows } = await tx.query<Shown>('select * from platform_acceptance($1)', [
    digestOf(tokenShape.parse(token)),
  ]);
  if (!rows[0] || rows[0].revoked) throw missing();
  return rows[0];
};

/** What the holder of a link reads before saying yes. */
export async function readAcceptance(token: string) {
  const found = await asNobody((tx) => shownFor(tx, token));
  const open = !found.accepted_at && found.expires_at.getTime() > Date.now();
  if (!open && !found.accepted_at) throw new ClientError(410, 'linkExpired');
  return {
    kind: found.kind,
    shown: found.snapshot,
    acceptedAt: iso(found.accepted_at),
    expiresAt: iso(found.expires_at),
  };
}

export async function accept(token: string, name: string) {
  const business = await asNobody(async (tx) => {
    await shownFor(tx, token);
    const { rows } = await tx.query<{ business: string | null }>(
      'select accept_platform_terms($1,$2) business',
      [digestOf(token), name],
    );
    if (!rows[0].business) throw conflict('alreadyAccepted');
    await wake(tx, rows[0].business);
    await note(tx, {
      actor: { id: 'client', kind: 'client' },
      action: 'acceptance.accepted',
      outcome: 'succeeded',
      business: rows[0].business,
    });
    return rows[0].business;
  });
  return { accepted: !!business };
}
