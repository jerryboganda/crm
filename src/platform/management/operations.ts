import { z } from 'zod';
import { audit } from '../../access.ts';
import { linksOnly } from '../../config.ts';
import { scoped, type Transaction } from '../../db.ts';
import { ClientError } from '../../http.ts';
import { inviteAdmin } from '../../invitations.ts';
import { enqueue } from '../../jobs.ts';
import { onlyOperators } from '../../operators.ts';
import { agree, end, renew } from '../by-hand.ts';
import { applyBusiness, insertBusiness, setLimits } from '../businesses.ts';
import { note, noteRefusal } from './audit.ts';
import { contactNamed, proposalRef, type Draft, type Terms } from './commands.ts';
import {
  asNobody,
  asOperator,
  conflict,
  denied,
  environment,
  fingerprint,
  invalid,
  iso,
  longReference,
  missing,
  type Action,
} from './common.ts';
import { readinessOf } from './delivery.ts';
import { identityOf } from './identities.ts';
import { dueOf, mayActivate, orderForApproval, orderNamed, paid, settleTerm, type Order } from './ledger.ts';
import type { Caller } from './oauth.ts';
import { assertWritable, readSettings } from './policy.ts';
import { expire, latest, stillTrue, type Approval, type Stored } from './proposals.ts';
import { currentTerm, setupOf, snapshot, statusOf } from './reads.ts';
import { finalReasons } from './lists.ts';

export const submitShape = z
  .object({
    proposalId: proposalRef,
    version: z.number().int().min(1),
    /** Names the approval. It is not a key: only the program named in it can use it, signed in as itself. */
    approvalRef: z.string().regex(/^ap_[0-9a-f]{24}$/),
  })
  .strict();

export type Operation = {
  id: string;
  proposal_id: string;
  version: number;
  approval_id: string;
  executor_id: string;
  approver_id: string;
  business: string;
  action: Action;
  idempotency_key: string;
  request_digest: string;
  environment: string;
  correlation: string;
  status: 'queued' | 'running' | 'blocked' | 'failed' | 'succeeded';
  reason: string | null;
  step: string | null;
  run_at: Date;
  created_at: Date;
  updated_at: Date;
  finished_at: Date | null;
};
type Step = {
  operation_id: string;
  position: number;
  name: string;
  status: 'pending' | 'done' | 'waiting' | 'failed';
  attempts: number;
  detail: Record<string, unknown>;
  error: string | null;
  finished_at: Date | null;
};

const attemptsAllowed = 5;
const final = new Set<string>(finalReasons);

const recoveryOf: Record<string, string> = {
  awaitingAcceptance:
    'Send the client the acceptance link from the console, or record their written acceptance. The work then goes on by itself.',
  awaitingPayment:
    'Waits for the card provider to confirm the payment, or for a receipt that a second operator has checked. It then goes on by itself.',
  waitingForStartDate: 'Starts by itself on the agreed start date.',
  waitingForDelivery: 'The invitation is being sent. It is checked again shortly.',
  handOverNeeded:
    'This deployment sends no mail. An operator hands over the invitation link and confirms it in the console.',
  inviteNotSent:
    'The invitation could not be sent. A retry sends the invitation alone. Nothing else is repeated.',
  emergencyStop:
    'An operator stopped all changes. After the stop is lifted, an operator resumes this in the console.',
  writeDisabled:
    'Changes by programs are switched off. An operator resumes this in the console once they are on.',
  executorStopped: 'The program that submitted this is paused. An operator resumes this in the console.',
  executorRevoked:
    'The program that submitted this was removed. An operator closes it and approves a new proposal.',
  executorChanged:
    'The program that submitted this lost the right to this action. An operator decides what happens.',
  approverGone:
    'The person who approved this is no longer an operator. Another operator approves a new proposal.',
  changed: 'Something changed after the approval. Nothing further was done. Make a new proposal.',
  orderCancelled: 'The order was cancelled. Make a new proposal if the change is still wanted.',
  orderExpired: 'The order ran out before it could be carried out. Make a new proposal.',
  orderDisputed: 'The payment is disputed. A person reviews it before anything more happens.',
  closedByOperator: 'An operator closed this. Nothing further happens.',
};
export const recoveryFor = (status: Operation['status'], reason: string | null) =>
  status === 'succeeded' || !reason
    ? null
    : (recoveryOf[reason] ??
      'A step could not be done. Correct the cause and retry. Finished steps are not repeated.');

function stepsFor(action: Action, draft: Draft, terms: Terms | null) {
  switch (action) {
    case 'onboard':
      return [
        'acceptance',
        ...(terms?.paymentMethod ? ['payment'] : []),
        'create',
        ...(terms && terms.startsOn > new Date().toISOString().slice(0, 10)
          ? ['invite', 'delivery', 'entitle']
          : ['entitle', 'invite', 'delivery']),
        'verify',
      ];
    case 'create':
      return 'ownerRef' in draft && draft.ownerRef
        ? ['create', 'invite', 'delivery', 'verify']
        : ['create', 'verify'];
    case 'invite':
      return ['invite', 'delivery', 'verify'];
    case 'trial':
      return ['acceptance', 'entitle', 'verify'];
    case 'activate':
    case 'renew':
    case 'changePlan':
      return ['acceptance', 'payment', 'entitle', 'verify'];
    default:
      return ['apply', 'verify'];
  }
}

const byKey = async (tx: Transaction, executor: string, key: string) =>
  (
    await tx.query<Operation>(
      'select * from platform_operations where executor_id=$1 and idempotency_key=$2',
      [executor, key],
    )
  ).rows[0];
const operationNamed = async (tx: Transaction, id: string, lock = '') => {
  const { rows } = await tx.query<Operation>(`select * from platform_operations where id=$1 ${lock}`, [id]);
  if (!rows[0]) throw missing();
  return rows[0];
};
const stepsOf = async (tx: Transaction, id: string) =>
  (
    await tx.query<Step>('select * from platform_operation_steps where operation_id=$1 order by position', [
      id,
    ])
  ).rows;

const accepted = (operation: Pick<Operation, 'id' | 'status' | 'correlation'>) => ({
  operationId: operation.id,
  status: operation.status,
  correlationId: operation.correlation,
});

/**
 * Takes one approved change into the queue. The same key gives the same operation however often it is asked, the
 * approval is spent in the same step that stores the work, and nothing that was approved is read from the request.
 */
export async function submit(caller: Caller, key: string, input: z.infer<typeof submitShape>) {
  const { identity } = caller;
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(key)) throw invalid('Idempotency-Key');
  const digest = fingerprint(input);
  const operator = identity.owner_id;
  const replay = async () => {
    const found = await asOperator(operator, (tx) => byKey(tx, identity.id, key));
    if (!found) return null;
    if (found.request_digest !== digest) throw conflict('idempotencyConflict');
    return accepted(found);
  };
  const earlier = await replay();
  if (earlier) return earlier;
  const { business } = await asOperator(operator, (tx) => latest(tx, input.proposalId));
  const outcome = await asOperator(
    operator,
    async (tx) => {
      const settings = await assertWritable(tx);
      const proposal = await latest(tx, input.proposalId, 'for update');
      if (
        identity.companies &&
        !identity.companies.includes(business) &&
        !['onboard', 'create'].includes(proposal.action)
      )
        throw missing();
      if (proposal.version !== input.version) throw conflict('versionConflict');
      const { rows } = await tx.query<Approval>('select * from platform_approvals where id=$1 for update', [
        input.approvalRef,
      ]);
      const approval = rows[0];
      if (
        !approval ||
        approval.proposal_id !== proposal.id ||
        approval.version !== proposal.version ||
        approval.decision !== 'approved' ||
        approval.executor_id !== identity.id
      )
        throw denied('notApproved');
      if (approval.environment !== environment()) throw denied('otherEnvironment');
      if (approval.consumed_at) return 'used' as const;
      if (approval.revoked_at) throw conflict('approvalRevoked');
      if (approval.expires_at.getTime() <= Date.now()) throw conflict('approvalExpired');
      if (approval.digest !== proposal.digest || proposal.superseded_at) throw conflict('changed');
      if (!identity.actions.includes(proposal.action)) throw denied('actionDenied', proposal.action);
      if (!(await stillTrue(tx, proposal))) return 'stale' as const;
      const { rows: today } = await tx.query<{ n: number }>(
        "select count(*)::int n from platform_operations where executor_id=$1 and created_at>now()-interval '1 day'",
        [identity.id],
      );
      if (today[0].n >= settings.dailyOperations)
        throw new ClientError(429, 'quotaExceeded', { retryAfter: 3600 });
      const id = longReference('op');
      const { rows: spent } = await tx.query(
        `update platform_approvals set consumed_at=now(),operation_id=$2
         where id=$1 and consumed_at is null and revoked_at is null and expires_at>now() returning id`,
        [approval.id, id],
      );
      if (!spent.length) return 'used' as const;
      const { rows: made } = await tx.query<Operation>(
        `insert into platform_operations (id,proposal_id,version,approval_id,executor_id,approver_id,business,action,
           idempotency_key,request_digest,environment) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         on conflict (executor_id,idempotency_key) do nothing returning *`,
        [
          id,
          proposal.id,
          proposal.version,
          approval.id,
          identity.id,
          approval.approver_id,
          proposal.business,
          proposal.action,
          key,
          digest,
          proposal.environment,
        ],
      );
      if (!made.length) throw conflict('idempotencyConflict');
      const names = stepsFor(proposal.action, proposal.payload.draft, proposal.payload.terms);
      for (const [position, name] of names.entries())
        await tx.query(
          'insert into platform_operation_steps (operation_id,position,name) values ($1,$2,$3)',
          [id, position, name],
        );
      await note(tx, {
        actor: { id: identity.id, kind: 'assistant' },
        approver: approval.approver_id,
        action: 'operation.accepted',
        outcome: 'succeeded',
        business: proposal.business,
        proposal: proposal.id,
        version: proposal.version,
        operation: id,
        correlation: made[0].correlation,
      });
      return accepted(made[0]);
    },
    business,
  );
  if (outcome === 'used') {
    // Two requests with one key can arrive together. The one that came second finds what the first stored.
    const again = await replay();
    if (again) return again;
    throw conflict('approvalUsed');
  }
  if (outcome === 'stale') {
    await expire(operator, input.proposalId, business, 'changed');
    throw conflict('changed');
  }
  return outcome;
}

export function operationView(operation: Operation, steps: Step[], order: Order | null) {
  const current = steps.find((step) => step.status !== 'done');
  const failed = steps.find((step) => step.status === 'failed');
  return {
    operationId: operation.id,
    status: operation.status,
    action: operation.action,
    businessRef: operation.business,
    proposalId: operation.proposal_id,
    version: operation.version,
    approvalRef: operation.approval_id,
    orderRef: order?.ref ?? null,
    environment: operation.environment,
    correlationId: operation.correlation,
    step: current?.name ?? null,
    reason: operation.reason,
    retry: {
      possible:
        operation.status === 'failed' &&
        !final.has(operation.reason ?? '') &&
        (failed?.attempts ?? 0) < attemptsAllowed,
      nextCheckAt: operation.status === 'queued' ? iso(operation.run_at) : null,
    },
    recovery: recoveryFor(operation.status, operation.reason),
    steps: steps.map((step) => ({
      name: step.name,
      status: step.status,
      attempts: step.attempts,
      error: step.error,
      finishedAt: iso(step.finished_at),
    })),
    result: (steps.find((step) => step.name === 'verify' && step.status === 'done')?.detail ?? null) as
      object | null,
    createdAt: iso(operation.created_at),
    updatedAt: iso(operation.updated_at),
    finishedAt: iso(operation.finished_at),
  };
}

export async function viewOf(tx: Transaction, operation: Operation) {
  return operationView(
    operation,
    await stepsOf(tx, operation.id),
    await orderForApproval(tx, operation.approval_id),
  );
}

export async function getOperation(operator: string, id: string, only: string[] | null) {
  return asOperator(operator, async (tx) => {
    const operation = await operationNamed(tx, id);
    if (only && !only.includes(operation.business)) throw missing();
    return viewOf(tx, operation);
  });
}

export async function listOperations(tx: Transaction, most = 50) {
  const { rows } = await tx.query<Operation>(
    'select * from platform_operations order by created_at desc limit $1',
    [most],
  );
  const out = [];
  for (const operation of rows) out.push(await viewOf(tx, operation));
  return out;
}

async function queueAgain(tx: Transaction, id: string) {
  // A delivery that failed is sent again. Everything that already happened stays.
  await tx.query(
    `update platform_operation_steps set status='pending',error=null,
       detail=case when name='delivery' and status='failed' then detail||'{"resend":true}' else detail end
     where operation_id=$1 and status in ('failed','waiting')`,
    [id],
  );
  await tx.query(
    `update platform_operations set status='queued',reason=null,run_at=now(),claimed_until=null,finished_at=null,
       updated_at=now() where id=$1`,
    [id],
  );
}

/** The program that submitted it asks for the unfinished step to be tried again. */
export async function retryOperation(caller: Caller, id: string) {
  const { identity } = caller;
  return asOperator(identity.owner_id, async (tx) => {
    await assertWritable(tx);
    const operation = await operationNamed(tx, id, 'for update');
    if (operation.executor_id !== identity.id) throw missing();
    const view = await viewOf(tx, operation);
    if (!view.retry.possible) throw conflict('notRetryable');
    await queueAgain(tx, id);
    await note(tx, {
      actor: { id: identity.id, kind: 'assistant' },
      action: 'operation.retried',
      outcome: 'succeeded',
      business: operation.business,
      operation: id,
      correlation: operation.correlation,
    });
    return accepted(await operationNamed(tx, id));
  });
}

/** What a person in the console may do with work that stopped. */
export async function steer(
  tx: Transaction,
  operator: string,
  id: string,
  how: 'resume' | 'handover' | 'close',
) {
  const operation = await operationNamed(tx, id, 'for update');
  if (operation.status !== 'blocked' && operation.status !== 'failed') throw conflict('changed');
  if (how === 'resume') {
    const executor = await identityOf(tx, operation.executor_id);
    if (executor.revoked_at) throw conflict('executorRevoked');
    if (final.has(operation.reason ?? '')) throw conflict('notRetryable');
    await queueAgain(tx, id);
  } else if (how === 'handover') {
    if (operation.reason !== 'handOverNeeded') throw conflict('changed');
    await tx.query(
      `update platform_operation_steps set status='done',error=null,detail=detail||'{"handedOver":true}',finished_at=now()
       where operation_id=$1 and name='delivery'`,
      [id],
    );
    await queueAgain(tx, id);
  } else
    await tx.query(
      `update platform_operations set status='failed',reason='closedByOperator',finished_at=now(),updated_at=now()
       where id=$1`,
      [id],
    );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: `operation.${how}`,
    outcome: 'succeeded',
    business: operation.business,
    operation: id,
    correlation: operation.correlation,
  });
}

type Result =
  | { done: Record<string, unknown> }
  /** Waits for a person or for money. */
  | { wait: string }
  /** Looks again by itself. */
  | { later: Date; reason: string };

type Context = {
  tx: Transaction;
  operation: Operation;
  step: Step;
  proposal: Stored;
  draft: Draft;
  order: Order | null;
  operator: string;
  business: string;
};

async function unchanged({ tx, proposal }: Context) {
  if (!(await stillTrue(tx, proposal))) throw conflict('changed');
}

/** The entitlement: what the business may use. Money is recorded apart, and only what was received. */
async function entitle(context: Context): Promise<Result> {
  const { tx, operation, draft, order, operator, business } = context;
  if (!order) throw conflict('changed');
  if (operation.action !== 'onboard') await unchanged(context);
  const { rows: today } = await tx.query<{ ahead: boolean; starts: Date }>(
    `select $2::date>(now() at time zone time_zone)::date ahead,$2::date::timestamp at time zone time_zone starts
       from workspaces where id=$1`,
    [business, order.starts_on],
  );
  const { rows: own } = await tx.query<{
    seats: number | null;
    channels: number | null;
    numbers: number | null;
  }>('select seats,channels,numbers from workspace_limits');
  const caps = async () => {
    // A seat limit that was set earlier never holds back seats that a person has since approved.
    const seats = own[0]?.seats != null && own[0].seats < order.seats ? order.seats : (own[0]?.seats ?? null);
    if (order.channels === null && order.numbers === null && seats === (own[0]?.seats ?? null)) return;
    await setLimits(tx, business, operator, {
      seats,
      channels: order.channels ?? own[0]?.channels ?? null,
      numbers: order.numbers ?? own[0]?.numbers ?? null,
    });
  };
  let term: string | null = null;
  if (!order.plan_id) {
    // A trial ends on the approved day, whatever happens to any payment.
    await tx.query(
      `insert into workspace_billing (workspace_id,trial_ends_at,seat_limit)
       select id,($2::date+greatest(0,(now() at time zone time_zone)::date-$4::date))::timestamp at time zone time_zone,$3
       from workspaces where id=$1 on conflict (workspace_id) do nothing`,
      [business, order.ends_before, Math.min(order.seats, 100), order.starts_on],
    );
    await caps();
    await audit(tx, business, operator, 'billing.trial_approved', order.ref, {
      after: { until: order.ends_before },
    });
  } else if (operation.action === 'renew') {
    await caps();
    const { rows } = await tx.query<{ period_end: Date }>('select period_end from subscriptions');
    term = (
      await renew(tx, operator, {
        action: 'renew-plan',
        workspace: business,
        seats: order.seats,
        months: order.months!,
        amount: dueOf(order),
        paid: null,
        from: rows[0].period_end.toISOString(),
      })
    ).id;
  } else {
    if (today[0].ahead) return { later: today[0].starts, reason: 'waitingForStartDate' };
    await caps();
    term = order.id;
    await agree(
      tx,
      business,
      operator,
      {
        plan: order.plan_id,
        seats: order.seats,
        start: order.starts_on,
        months: order.months!,
        amount: dueOf(order),
        paid: null,
      },
      order.id,
    );
  }
  await tx.query('update platform_orders set fulfilled_at=now(),term_id=$2 where id=$1', [order.id, term]);
  if (term && dueOf(order) && paid(order)) await settleTerm(tx, operator, await orderNamed(tx, order.ref));
  return {
    done: {
      order: order.ref,
      term,
      seats: order.seats,
      channels: order.channels,
      whatsappNumbers: order.numbers,
      trial: !order.plan_id,
      action: draft.action,
    },
  };
}

const run: Record<string, (context: Context) => Promise<Result>> = {
  async acceptance({ order }) {
    if (!order) throw conflict('changed');
    return order.accepted ? { done: { order: order.ref } } : { wait: 'awaitingAcceptance' };
  },
  async payment({ order }) {
    if (!order) throw conflict('changed');
    if (order.disputed) return { wait: 'orderDisputed' };
    if (!mayActivate(order)) return { wait: 'awaitingPayment' };
    return { done: { settledMinor: order.settled, dueMinor: dueOf(order), onCredit: !paid(order) } };
  },
  async create(context) {
    const { tx, draft, operator, business } = context;
    if (draft.action !== 'onboard' && draft.action !== 'create') throw conflict('changed');
    await unchanged(context);
    const { region, ...company } = draft.company;
    await insertBusiness(tx, operator, { id: business, ...company });
    await tx.query(
      `insert into platform_delivery (business,region,updated_by) values ($1,$2,$3) on conflict (business) do nothing`,
      [business, region, operator],
    );
    if (draft.ownerRef)
      await tx.query('update platform_contacts set business=$2 where ref=$1 and business is null', [
        draft.ownerRef,
        business,
      ]);
    return { done: { businessId: business } };
  },
  entitle,
  async invite(context) {
    const { tx, draft, operator, business, operation } = context;
    if (operation.action === 'invite') await unchanged(context);
    const ownerRef = 'ownerRef' in draft ? draft.ownerRef : undefined;
    if (!ownerRef) throw conflict('changed');
    const contact = await contactNamed(tx, ownerRef, business);
    const { rows: inside } = await tx.query<{ same: boolean }>(
      'select lower(email)=$1 same from platform_owner_emails($2)',
      [contact.email, business],
    );
    if (inside.length) {
      if (inside.some(({ same }) => same)) return { done: { alreadyInside: true } };
      throw conflict('adminInside');
    }
    const { id } = await inviteAdmin(tx, business, operator, contact.email);
    await audit(tx, business, operator, 'operator.admin_invited', business);
    return { done: { invitation: id } };
  },
  async delivery({ tx, step, business }) {
    const { rows } = await tx.query<{
      id: string;
      sent_at: Date | null;
      used_at: Date | null;
      expires_at: Date;
    }>(
      `select id,sent_at,used_at,expires_at from invitations where operator_id is not null
         and (used_at is not null or revoked_at is null) order by used_at desc nulls last,expires_at desc limit 1`,
    );
    const invitation = rows[0];
    if (!invitation) return { done: { delivered: 'notNeeded' } };
    if (invitation.used_at) return { done: { delivered: 'accepted', at: iso(invitation.used_at) } };
    if (step.detail.resend) {
      if (!linksOnly()) await enqueue(tx, business, 'invitation.send', invitation.id);
      await tx.query(
        `update platform_operation_steps set detail=detail-'resend' where operation_id=$1 and name='delivery'`,
        [step.operation_id],
      );
      return { later: new Date(Date.now() + 15_000), reason: 'waitingForDelivery' };
    }
    if (invitation.sent_at) return { done: { delivered: 'sent', at: iso(invitation.sent_at) } };
    if (linksOnly()) return { wait: 'handOverNeeded' };
    const { rows: jobs } = await tx.query<{ failed_at: Date | null }>(
      "select failed_at from jobs where kind='invitation.send' and subject=$1",
      [invitation.id],
    );
    if (jobs[0]?.failed_at) throw conflict('inviteNotSent');
    if (!jobs[0]) return { wait: 'handOverNeeded' };
    return { later: new Date(Date.now() + 30_000), reason: 'waitingForDelivery' };
  },
  async apply(context) {
    const { tx, draft, operator, business } = context;
    await unchanged(context);
    if (draft.action === 'setLimits')
      await applyBusiness(tx, operator, {
        action: 'limits',
        workspace: business,
        seats: draft.seats,
        channels: draft.channels,
        numbers: draft.whatsappNumbers,
      });
    else if (draft.action === 'suspend')
      await applyBusiness(tx, operator, { action: 'suspend', workspace: business, reason: draft.reason });
    else if (draft.action === 'restore')
      await applyBusiness(tx, operator, { action: 'restore', workspace: business });
    else if (draft.action === 'cancel') await end(tx, business, operator, false);
    else throw conflict('changed');
    return { done: { applied: draft.action } };
  },
  /** Reads back what is really there, so success is what the records say and not what a step claimed. */
  async verify({ tx, business, order }) {
    const state = await snapshot(tx, business);
    const { rows } = await tx.query<{ workspaces: number; subscriptions: number; terms: number }>(
      `select (select count(*)::int from workspaces where id=$1) workspaces,
         (select count(*)::int from subscriptions) subscriptions,
         (select count(*)::int from subscription_terms where id=$2::uuid) terms`,
      [business, order?.term_id ?? null],
    );
    if (rows[0].workspaces !== 1) throw conflict('changed');
    if (order?.term_id && rows[0].terms !== 1) throw conflict('changed');
    const readiness = await readinessOf(tx, business);
    return {
      done: {
        businessId: business,
        companies: rows[0].workspaces,
        subscriptions: rows[0].subscriptions,
        terms: rows[0].terms,
        limits: {
          seats: state.account.seat_limit,
          channels: state.account.channel_limit,
          whatsappNumbers: state.account.number_limit,
        },
        setup: setupOf(state),
        invitation: state.owned
          ? 'accepted'
          : state.invitation?.sent_at
            ? 'sent'
            : state.invitation
              ? 'pending'
              : 'none',
        outstanding: readiness.items.filter((item) => item.state !== 'done').map((item) => item.id),
        checkedAt: new Date().toISOString(),
      },
    };
  },
};

/** Why this work may not go on just now, looked up before every step. */
async function held(tx: Transaction, operation: Operation, order: Order | null) {
  const settings = await readSettings(tx);
  if (settings.stoppedAt) return 'emergencyStop';
  if (!settings.writeEnabled) return 'writeDisabled';
  const executor = await identityOf(tx, operation.executor_id);
  if (executor.revoked_at) return 'executorRevoked';
  if (executor.stopped_at) return 'executorStopped';
  if (!executor.scopes.includes('operations.execute') || !executor.actions.includes(operation.action))
    return 'executorChanged';
  if (order && !order.fulfilled_at) {
    if (order.cancelled_at) return 'orderCancelled';
    if (order.expires_at.getTime() <= Date.now() && !(order.accepted && mayActivate(order)))
      return 'orderExpired';
  }
  return null;
}

const release = (
  tx: Transaction,
  id: string,
  status: Operation['status'],
  reason: string | null,
  at?: Date,
) =>
  tx.query(
    `update platform_operations set status=case when $2='blocked' and woken_at>claimed_at then 'queued' else $2 end,
       reason=$3,claimed_until=null,updated_at=now(),run_at=coalesce($4,run_at),
       finished_at=case when $2 in ('succeeded','failed') then now() end where id=$1`,
    [id, status, reason, at?.toISOString() ?? null],
  );

/**
 * What a business may use and what it pays, for the record of a change. It names no person and holds no address.
 * Nothing for a business that is not made yet.
 */
async function standingOf(tx: Transaction, business: string) {
  const made = await tx.query('select 1 from workspaces where id=$1', [business]);
  if (!made.rows.length) return null;
  const state = await snapshot(tx, business);
  const term = currentTerm(state);
  return {
    status: statusOf(state),
    setup: setupOf(state),
    plan: state.account.plan?.name ?? null,
    seats: state.account.seat_limit,
    channels: state.account.channel_limit,
    whatsappNumbers: state.account.number_limit,
    term: term
      ? { amountMinor: term.amount, currency: term.currency, months: term.months, to: iso(term.ends_at) }
      : null,
    renewsOn: state.subscription?.cancel_at ? null : iso(state.subscription?.period_end),
    cancelsOn: iso(state.subscription?.cancel_at),
  };
}

/** One step in one transaction: its effect and the record that it happened are saved together or not at all. */
async function advance(id: string, approver: string, business: string): Promise<boolean> {
  let name = '';
  try {
    return await scoped(approver, business, async (tx) => {
      await onlyOperators(tx);
      const operation = await operationNamed(tx, id, 'for update');
      // A stop or a person may have changed it since the last step.
      if (operation.status !== 'running') return false;
      const order = await orderForApproval(tx, operation.approval_id);
      const line = async (outcome: 'succeeded' | 'blocked', reason: string | null, change = {}) =>
        note(tx, {
          ...change,
          actor: { id: operation.executor_id, kind: 'assistant' },
          approver,
          action: name ? `operation.${name}` : 'operation',
          outcome,
          reason,
          business,
          proposal: operation.proposal_id,
          version: operation.version,
          operation: id,
          correlation: operation.correlation,
        });
      const stop = await held(tx, operation, order);
      if (stop) {
        const gone = final.has(stop);
        await release(tx, id, gone ? 'failed' : 'blocked', stop);
        await line('blocked', stop);
        return false;
      }
      const steps = await stepsOf(tx, id);
      const step = steps.find((one) => one.status !== 'done');
      if (!step) {
        await release(tx, id, 'succeeded', null);
        await line('succeeded', null);
        return false;
      }
      name = step.name;
      const proposal = await latest(tx, operation.proposal_id);
      const { rows: stored } = await tx.query<Stored>(
        'select * from platform_proposals where id=$1 and version=$2',
        [operation.proposal_id, operation.version],
      );
      if (proposal.version !== operation.version) throw conflict('changed');
      await tx.query('update platform_operations set step=$2,updated_at=now() where id=$1', [id, step.name]);
      const before = await standingOf(tx, business);
      const result = await run[step.name]({
        tx,
        operation,
        step,
        proposal: stored[0],
        draft: stored[0].payload.draft,
        order,
        operator: approver,
        business,
      });
      if ('done' in result) {
        await tx.query(
          `update platform_operation_steps set status='done',attempts=attempts+1,detail=detail||$3::jsonb,error=null,
             started_at=coalesce(started_at,now()),finished_at=now() where operation_id=$1 and name=$2`,
          [id, step.name, JSON.stringify(result.done)],
        );
        // A step that changed what the business has or pays is recorded with both sides of the change.
        const after = await standingOf(tx, business);
        await line(
          'succeeded',
          null,
          JSON.stringify(before) === JSON.stringify(after) ? {} : { before, after },
        );
        return true;
      }
      const reason = 'wait' in result ? result.wait : result.reason;
      await tx.query(
        `update platform_operation_steps set status='waiting',started_at=coalesce(started_at,now()),error=$3
         where operation_id=$1 and name=$2`,
        [id, step.name, reason],
      );
      if ('wait' in result) {
        await release(tx, id, 'blocked', reason);
        await line('blocked', reason);
      } else await release(tx, id, 'queued', reason, result.later);
      return false;
    });
  } catch (error) {
    // Only a short code leaves here. What an error says may name a person or hold a link.
    const code = error instanceof ClientError ? error.message : 'unexpected';
    if (code === 'denied' && !name) {
      await asNobody((tx) => tx.query('select block_platform_operation($1,$2)', [id, 'approverGone']));
      return false;
    }
    if (!(error instanceof ClientError))
      console.error(
        'A platform operation step failed',
        id,
        name,
        error instanceof Error ? error.name : 'unknown',
      );
    await scoped(approver, business, async (tx) => {
      await onlyOperators(tx);
      await tx.query(
        `update platform_operation_steps set status='failed',attempts=attempts+1,error=$3,
           started_at=coalesce(started_at,now()) where operation_id=$1 and name=$2`,
        [id, name, code],
      );
      await release(tx, id, 'failed', code);
    });
    await noteRefusal({
      actor: { id: 'worker', kind: 'system' },
      action: `operation.${name}`,
      outcome: 'failed',
      reason: code,
      business,
      operation: id,
    });
    return false;
  }
}

/** Takes due work from the queue, one operation at a time, and runs its steps until one has to wait. */
export async function runOperations(most = 20) {
  for (let taken = 0; taken < most; taken++) {
    const { rows } = await asNobody((tx) =>
      tx.query<{ id: string; approver_id: string; business: string }>(
        'select * from claim_platform_operation($1)',
        [300],
      ),
    );
    if (!rows[0]) return;
    const { id, approver_id, business } = rows[0];
    while (await advance(id, approver_id, business)) {
      /* The next step follows at once. */
    }
  }
}
