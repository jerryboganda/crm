import { z } from 'zod';
import type { Transaction } from '../../db.ts';
import { ClientError, uuid } from '../../http.ts';
import { note } from './audit.ts';
import {
  draftShape,
  prepare,
  proposalRef,
  type Draft,
  type Preconditions,
  type Preview,
  type Terms,
} from './commands.ts';
import {
  asOperator,
  canonical,
  conflict,
  denied,
  environment,
  fingerprint,
  iso,
  longReference,
  missing,
  reference,
  type Actor,
} from './common.ts';
import type { Identity } from './identities.ts';
import { identityOf } from './identities.ts';
import { proofShape, freshProof } from './proof.ts';
import { readSettings } from './policy.ts';

export type Stored = {
  id: string;
  version: number;
  action: Draft['action'];
  business: string;
  payload: { draft: Draft; terms: Terms | null };
  digest: string;
  preview: Preview;
  preconditions: Preconditions;
  environment: string;
  created_by: string;
  created_kind: 'assistant' | 'operator';
  created_at: Date;
  expires_at: Date;
  superseded_at: Date | null;
};
export type Approval = {
  id: string;
  proposal_id: string;
  version: number;
  digest: string;
  decision: 'approved' | 'declined';
  executor_id: string | null;
  environment: string;
  approver_id: string;
  note: string | null;
  created_at: Date;
  expires_at: Date;
  consumed_at: Date | null;
  operation_id: string | null;
  revoked_at: Date | null;
  revoke_reason: string | null;
};

export async function latest(tx: Transaction, id: string, lock = '') {
  const { rows } = await tx.query<Stored>(
    `select * from platform_proposals where id=$1 order by version desc limit 1 ${lock}`,
    [id],
  );
  if (!rows[0]) throw missing();
  return rows[0];
}
export async function approvalOf(tx: Transaction, id: string, version: number) {
  const { rows } = await tx.query<Approval>(
    `select * from platform_approvals where proposal_id=$1 and version=$2 order by revoked_at is null desc,created_at desc limit 1`,
    [id, version],
  );
  return rows[0] ?? null;
}

export function proposalState(proposal: Stored, approval: Approval | null) {
  if (approval?.decision === 'declined') return 'declined';
  if (approval?.consumed_at) return 'used';
  if (approval?.revoked_at) return 'revoked';
  if (proposal.superseded_at) return 'superseded';
  if (approval) return approval.expires_at.getTime() <= Date.now() ? 'expired' : 'approved';
  return proposal.expires_at.getTime() <= Date.now() ? 'expired' : 'awaitingApproval';
}

export function proposalView(proposal: Stored, approval: Approval | null) {
  return {
    id: proposal.id,
    version: proposal.version,
    action: proposal.action,
    businessRef: proposal.business,
    status: proposalState(proposal, approval),
    terms: proposal.payload.terms,
    preview: proposal.preview,
    createdBy: proposal.created_kind,
    environment: proposal.environment,
    createdAt: iso(proposal.created_at),
    expiresAt: iso(proposal.expires_at),
    // An identifier and not a key: only the named program can use it, signed in as itself.
    approval: approval && {
      approvalRef: approval.id,
      decision: approval.decision,
      executorId: approval.executor_id,
      expiresAt: iso(approval.expires_at),
      usedAt: iso(approval.consumed_at),
      revokedAt: iso(approval.revoked_at),
      revokedBecause: approval.revoke_reason,
      note: approval.note,
    },
  };
}

export type Drafter = {
  /** The operator whose authority the work runs under: the person in the console, or whoever made the program. */
  operator: string;
  actor: Actor;
  identity?: Identity;
  correlation?: string;
};

const allowed = (identity: Identity | undefined, business: string) =>
  !identity?.companies || identity.companies.includes(business);

/** Ends what was decided about a proposal, and the orders that nothing was done with. */
export async function withdraw(tx: Transaction, id: string, reason: string) {
  const { rows } = await tx.query<{ id: string }>(
    `update platform_approvals set revoked_at=now(),revoke_reason=$2
     where proposal_id=$1 and consumed_at is null and revoked_at is null and decision='approved' returning id`,
    [id, reason],
  );
  for (const approval of rows)
    await tx.query(
      `update platform_orders set cancelled_at=now() where approval_id=$1 and cancelled_at is null and fulfilled_at is null`,
      [approval.id],
    );
}

/** Saves what somebody would like to change. Nothing is made, billed, invited or sent. */
export async function propose(drafter: Drafter, input: Draft) {
  const draft = draftShape.parse(input);
  const { identity, operator } = drafter;
  if (identity && !identity.actions.includes(draft.action)) throw denied('actionDenied', draft.action);
  const previous = draft.replaces ? await asOperator(operator, (tx) => latest(tx, draft.replaces!)) : null;
  if (previous && identity && previous.created_by !== identity.id) throw denied('notYours');
  const named = 'businessId' in draft ? draft.businessId : null;
  if (previous && (previous.action !== draft.action || (named && named !== previous.business)))
    throw conflict('differentChange');
  const business = named ?? previous?.business ?? crypto.randomUUID();
  if (identity?.companies && ['onboard', 'create'].includes(draft.action)) throw denied('companyRestricted');
  if (business && named === null && previous && !allowed(identity, business)) throw missing();
  if (named && !allowed(identity, named)) throw missing();
  return asOperator(
    operator,
    async (tx) => {
      const settings = await readSettings(tx);
      if (previous) {
        const current = await latest(tx, previous.id, 'for update');
        if (current.version !== previous.version) throw conflict('changed');
        const { rows: used } = await tx.query(
          'select 1 from platform_approvals where proposal_id=$1 and consumed_at is not null',
          [previous.id],
        );
        if (used.length) throw conflict('alreadyUsed');
      }
      const prepared = await prepare(tx, draft, business, settings);
      const id = previous?.id ?? reference('pr');
      const version = (previous?.version ?? 0) + 1;
      if (previous) {
        await tx.query(
          'update platform_proposals set superseded_at=now() where id=$1 and superseded_at is null',
          [id],
        );
        await withdraw(tx, id, 'revised');
      }
      const expires = new Date(Date.now() + settings.proposalDays * 86_400_000);
      const preview: Preview = {
        ...prepared.preview,
        environment: environment(),
        expiresAt: expires.toISOString(),
      };
      const payload = { draft, terms: prepared.terms };
      await tx.query(
        `insert into platform_proposals (id,version,action,business,payload,digest,preview,preconditions,rules_version,
           environment,created_by,created_kind,expires_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          id,
          version,
          draft.action,
          business,
          JSON.stringify(payload),
          fingerprint({ id, version, business, payload }),
          JSON.stringify(preview),
          JSON.stringify(prepared.preconditions),
          settings.rulesVersion,
          environment(),
          identity?.id ?? operator,
          identity ? 'assistant' : 'operator',
          expires.toISOString(),
        ],
      );
      await note(tx, {
        actor: drafter.actor,
        action: 'proposal.drafted',
        outcome: 'succeeded',
        business,
        proposal: id,
        version,
        correlation: drafter.correlation,
        after: { action: draft.action, amountMinor: preview.amountMinor, currency: preview.currency },
      });
      return proposalView(await latest(tx, id), null);
    },
    business,
  );
}

export async function getProposal(operator: string, id: string, only: string[] | null) {
  return asOperator(operator, async (tx) => {
    const proposal = await latest(tx, proposalRef.parse(id));
    if (only && !only.includes(proposal.business)) throw missing();
    return proposalView(proposal, await approvalOf(tx, proposal.id, proposal.version));
  });
}

export async function listProposals(tx: Transaction, most = 50) {
  const { rows } = await tx.query<Stored>(
    `select * from (select distinct on (id) * from platform_proposals order by id,version desc) p
       order by created_at desc limit $1`,
    [most],
  );
  const out = [];
  for (const proposal of rows)
    out.push(proposalView(proposal, await approvalOf(tx, proposal.id, proposal.version)));
  return out;
}

export const decisionShape = z
  .object({
    version: z.number().int().min(1),
    decision: z.enum(['approve', 'decline']),
    executorId: uuid.nullable().default(null),
    note: z.string().trim().max(500).default(''),
    proof: proofShape,
  })
  .strict();

type Person = Parameters<typeof freshProof>[1];

/** Thrown when what was approved is no longer what would happen. The proposal then has to be made again. */
export async function expire(operator: string, id: string, business: string, reason: string) {
  await asOperator(operator, async (tx) => {
    await tx.query(
      'update platform_proposals set superseded_at=now() where id=$1 and superseded_at is null',
      [id],
    );
    await withdraw(tx, id, reason);
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: 'proposal.expired',
      outcome: 'blocked',
      business,
      proposal: id,
      reason,
    });
  });
}

/** Whether what the person saw would still happen. */
export async function stillTrue(tx: Transaction, proposal: Stored) {
  const settings = await readSettings(tx);
  try {
    const now = await prepare(tx, proposal.payload.draft, proposal.business, settings);
    return canonical(now.preconditions) === canonical(proposal.preconditions);
  } catch (error) {
    if (error instanceof ClientError) return false;
    throw error;
  }
}

/**
 * A person says yes or no to one version, after proving who they are again. A yes names the one program that may carry
 * it out, ends soon and is spent once. No program can reach this.
 */
export async function decide(
  person: Person,
  headers: Headers,
  id: string,
  input: z.infer<typeof decisionShape>,
) {
  const proof = await freshProof(headers, person, input.proof);
  const operator = person.id;
  const found = await asOperator(operator, (tx) => latest(tx, proposalRef.parse(id)));
  const outcome = await asOperator(
    operator,
    async (tx) => {
      const proposal = await latest(tx, found.id, 'for update');
      if (proposal.version !== input.version || proposal.superseded_at) throw conflict('changed');
      if (proposal.expires_at.getTime() <= Date.now()) throw conflict('proposalExpired');
      if (proposal.environment !== environment()) throw conflict('otherEnvironment');
      const earlier = await approvalOf(tx, proposal.id, proposal.version);
      if (earlier && !earlier.revoked_at) {
        const ranOut = earlier.decision === 'approved' && earlier.expires_at.getTime() <= Date.now();
        if (!ranOut || earlier.consumed_at) throw conflict('decided');
        await revokeApproval(tx, operator, earlier.id);
      }
      const yes = input.decision === 'approve';
      const settings = await readSettings(tx);
      const { terms } = proposal.payload;
      if (yes) {
        if (!input.executorId) throw conflict('noExecutor');
        const executor = await identityOf(tx, input.executorId);
        if (
          executor.revoked_at ||
          executor.stopped_at ||
          executor.environment !== environment() ||
          !executor.scopes.includes('operations.execute') ||
          !executor.actions.includes(proposal.action) ||
          (executor.companies && !executor.companies.includes(proposal.business))
        )
          throw conflict('executorUnfit');
        if (!(await stillTrue(tx, proposal))) return 'stale' as const;
        // A client can only accept rules that were written down and confirmed.
        if (terms && !settings.rulesConfirmedAt) throw conflict('rulesUnconfirmed');
      }
      const approval = longReference('ap');
      const { rows } = await tx.query<{ expires_at: Date }>(
        `insert into platform_approvals (id,proposal_id,version,digest,decision,executor_id,environment,approver_id,proof,note,
           expires_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()+make_interval(mins=>$11)) returning expires_at`,
        [
          approval,
          proposal.id,
          proposal.version,
          proposal.digest,
          yes ? 'approved' : 'declined',
          yes ? input.executorId : null,
          proposal.environment,
          operator,
          proof,
          input.note || null,
          settings.approvalMinutes,
        ],
      );
      let order: string | null = null;
      if (yes && terms) {
        order = reference('ord');
        await tx.query(
          `insert into platform_orders (ref,business,proposal_id,version,action,approval_id,approver_id,plan_id,plan_revision,
             plan_name,currency,amount,discount,tax,seats,channels,numbers,months,starts_on,ends_before,payment_method,
             credit_days,rules_version,expires_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,
             now()+make_interval(days=>$24))`,
          [
            order,
            proposal.business,
            proposal.id,
            proposal.version,
            proposal.action,
            approval,
            operator,
            terms.planId,
            terms.planRevision,
            terms.planName,
            terms.currency,
            terms.amountMinor,
            terms.discountMinor,
            terms.taxMinor,
            terms.seats,
            terms.channels,
            terms.numbers,
            terms.months,
            terms.startsOn,
            terms.endsBefore,
            terms.paymentMethod,
            terms.creditDays,
            settings.rulesVersion,
            settings.proposalDays,
          ],
        );
      }
      await note(tx, {
        actor: { id: operator, kind: 'operator' },
        action: yes ? 'proposal.approved' : 'proposal.declined',
        outcome: 'succeeded',
        business: proposal.business,
        proposal: proposal.id,
        version: proposal.version,
        approver: operator,
        reason: input.note || null,
        after: {
          proof,
          executor: yes ? input.executorId : null,
          order,
          amountMinor: proposal.preview.amountMinor,
          currency: proposal.preview.currency,
        },
      });
      return { approvalRef: approval, orderRef: order, expiresAt: iso(rows[0].expires_at) };
    },
    found.business,
  );
  if (outcome === 'stale') {
    await expire(operator, found.id, found.business, 'changed');
    throw conflict('changed');
  }
  return outcome;
}

export async function revokeApproval(tx: Transaction, operator: string, id: string) {
  const { rows } = await tx.query<{ proposal_id: string }>(
    `update platform_approvals set revoked_at=now(),revoke_reason='withdrawn'
     where id=$1 and consumed_at is null and revoked_at is null returning proposal_id`,
    [id],
  );
  if (!rows.length) throw conflict('changed');
  await tx.query(
    `update platform_orders set cancelled_at=now() where approval_id=$1 and cancelled_at is null and fulfilled_at is null`,
    [id],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'approval.withdrawn',
    outcome: 'succeeded',
    proposal: rows[0].proposal_id,
  });
}
