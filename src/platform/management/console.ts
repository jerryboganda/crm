import { z } from 'zod';
import { linksOnly, sendsMail, stripeSettings, verifiesAccounts } from '../../config.ts';
import { origin, type Transaction } from '../../db.ts';
import { ClientError, uuid } from '../../http.ts';
import type { requireUser } from '../../auth.ts';
import { auditBreak, note, readAudit } from './audit.ts';
import { contactRef, draftShape } from './commands.ts';
import { asOperator, conflict, environment, missing, reference, roleScopes } from './common.ts';
import { clientCosts, costCategories, costRates, costShape, removeCost, saveCost } from './costs.ts';
import {
  acceptanceLink,
  acceptanceShape,
  checkShape,
  deliveryOf,
  deliveryShape,
  readinessOf,
  receiptOf,
  recordAcceptance,
  recordShape,
  saveCheck,
  saveDelivery,
} from './delivery.ts';
import {
  createIdentity,
  identityShape,
  liftIdentity,
  liveIdentities,
  revokeIdentity,
  rightsShape,
  rotateSecret,
  saveRights,
  stopIdentity,
} from './identities.ts';
import {
  cancelOrder,
  checkReceipt,
  orderNamed,
  ordersOf,
  orderView,
  paymentLink,
  receiptShape,
  recordReceipt,
  refundReceipt,
} from './ledger.ts';
import { answerRequest, authorizeRequest, authorizeShape, mcpUrl, apiPath } from './oauth.ts';
import { listOperations, steer } from './operations.ts';
import {
  confirmRules,
  liftStop,
  readSettings,
  releaseWrites,
  rulesShape,
  saveRules,
  saveSettings,
  settingsShape,
  stopAll,
} from './policy.ts';
import { freshProof, proofShape, type Proof } from './proof.ts';
import { listProposals, propose, revokeApproval } from './proposals.ts';
import { approvedPlans, planView, searchBusinesses } from './reads.ts';
import { listTemplates, offerTemplate, removeTemplate, saveTemplate, templateShape } from './templates.ts';

type Person = Pick<Awaited<ReturnType<typeof requireUser>>, 'id' | 'mfaEnrolled'>;

export const views = ['assistants', 'approvals', 'delivery', 'policy'] as const;
export type View = (typeof views)[number];

const names = async (operator: string) =>
  (await searchBusinesses(operator, '', null)).businesses.map(({ id, name, status }) => ({
    id,
    name,
    status,
  }));

const paymentsOf = async (tx: Transaction) =>
  (
    await tx.query(
      `select p.id,o.ref "order",p.business,p.source,p.reference,p.invoice,p.evidence,p.currency::text currency,p.due,
         p.amount,p.refunded,p.received_on::text "receivedOn",p.method,p.recorded_by "recordedBy",p.recorded_at "recordedAt",
         p.checked_at "checkedAt",p.rejected_at "rejectedAt",p.rejected_reason "rejectedReason",p.disputed_at "disputedAt"
       from platform_payments p join platform_orders o on o.id=p.order_id order by p.recorded_at desc limit 100`,
    )
  ).rows;

/** What a person may narrow the record by. A date counts from its start, and the last one includes its whole day. */
const recordFilter = z.object({
  business: uuid.optional(),
  operation: z
    .string()
    .regex(/^op_[0-9a-f]{24}$/)
    .optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  before: z.coerce.number().int().min(1).optional(),
});

async function assistantsView(operator: string, query: Record<string, string>) {
  const filter = recordFilter.parse(query);
  const businesses = await names(operator);
  return asOperator(operator, async (tx) => {
    const settings = await readSettings(tx);
    return {
      environment: environment(),
      needsCode: verifiesAccounts(),
      addresses: {
        api: `${origin}${apiPath}`,
        openapi: `${origin}${apiPath}/openapi.json`,
        mcp: mcpUrl(),
        token: `${origin}/api/platform/oauth/token`,
        authorize: `${origin}/connect/assistant`,
      },
      // A digest of a secret is of no use on a screen.
      identities: (await liveIdentities(tx)).map(
        ({ secret_digest: _, owner_id: __, ...identity }) => identity,
      ),
      roleScopes,
      businesses,
      writeEnabled: settings.writeEnabled,
      stoppedAt: settings.stoppedAt,
      stopReason: settings.stopReason,
      alerts: (
        await tx.query(
          'select code,detail,opened_at "openedAt" from platform_alerts where cleared_at is null order by opened_at',
        )
      ).rows,
      incidentLead: settings.incidentLead,
      escalation: settings.escalation,
      auditBrokenAt: await auditBreak(tx),
      record: await readAudit(
        tx,
        {
          business: filter.business,
          operation: filter.operation,
          from: filter.from,
          to: filter.to && new Date(Date.parse(filter.to) + 86_400_000).toISOString(),
          before: filter.before,
          most: 20,
        },
        true,
      ),
    };
  });
}

async function withDrafts<T extends { id: string; version: number }>(tx: Transaction, found: T[]) {
  const { rows } = await tx.query<{ id: string; version: number; draft: Record<string, unknown> }>(
    `select id,version,payload->'draft' draft from platform_proposals where id=any($1)`,
    [found.map((one) => one.id)],
  );
  return found.map((one) => ({
    ...one,
    draft: rows.find((row) => row.id === one.id && row.version === one.version)?.draft ?? {},
  }));
}

async function approvalsView(operator: string) {
  const businesses = await names(operator);
  return asOperator(operator, async (tx) => {
    const settings = await readSettings(tx);
    const orders = await ordersOf(tx, null, 100);
    return {
      environment: environment(),
      me: operator,
      needsCode: verifiesAccounts(),
      cardPayments: !!stripeSettings(),
      sendsMail: sendsMail() && !linksOnly(),
      writeEnabled: settings.writeEnabled,
      stopped: !!settings.stoppedAt,
      rulesConfirmed: !!settings.rulesConfirmedAt,
      creditDaysMax: settings.creditDaysMax,
      trialDays: settings.trialDays,
      businesses,
      // A business that is approved and not yet made has no row to read its name from.
      upcoming: (
        await tx.query<{ id: string; name: string }>(
          `select distinct on (business) business id,payload->'draft'->'company'->>'name' name from platform_proposals
           where payload->'draft'->'company'->>'name' is not null order by business,version desc,created_at desc`,
        )
      ).rows,
      plans: (await approvedPlans(tx)).map(planView),
      executors: (await liveIdentities(tx))
        .filter(
          (one) =>
            !one.revoked_at &&
            !one.stopped_at &&
            one.environment === environment() &&
            one.scopes.includes('operations.execute'),
        )
        .map((one) => ({ id: one.id, name: one.name, actions: one.actions })),
      programs: (await liveIdentities(tx)).map((one) => ({ id: one.id, name: one.name })),
      // With what was asked for, so that nothing is approved unseen.
      proposals: await withDrafts(tx, await listProposals(tx, 50)),
      orders: orders.map(orderView),
      payments: await paymentsOf(tx),
      operations: await listOperations(tx, 50),
      providerEvents: (
        await tx.query(
          `select id,type,reason,order_ref "order",amount,currency::text currency,happened_at "happenedAt" from billing_events
           where outcome='quarantined' order by received_at desc limit 100`,
        )
      ).rows,
      contacts: (
        await tx.query(
          `select ref,business,email,name,verification,verified_at "verifiedAt" from platform_contacts
           where removed_at is null order by verified_at desc limit 200`,
        )
      ).rows,
    };
  });
}

async function deliveryView(operator: string, business: string | null) {
  const businesses = await names(operator);
  const templates = await asOperator(operator, listTemplates);
  if (!business) return { businesses, templates, chosen: null };
  if (!businesses.some((one) => one.id === business)) throw missing();
  const chosen = await asOperator(
    operator,
    async (tx) => ({
      id: business,
      readiness: await readinessOf(tx, business),
      receipt: await receiptOf(tx, business),
      record: await deliveryOf(tx, business),
      orders: (await ordersOf(tx, business)).map(orderView),
      offers: (
        await tx.query(
          `select id,name,offered_at "offeredAt",reviewed_at "reviewedAt" from template_offers
           where dismissed_at is null order by offered_at desc limit 20`,
        )
      ).rows,
      acceptances: (
        await tx.query(
          `select id,kind,accepted_at "acceptedAt",accepted_name "name",reference,expires_at "expiresAt",
             revoked_at "revokedAt" from platform_acceptances where business=$1 order by accepted_at desc nulls last,expires_at desc
             limit 20`,
          [business],
        )
      ).rows,
    }),
    business,
  );
  return { businesses, templates, chosen };
}

const policyView = (operator: string) =>
  asOperator(operator, async (tx) => {
    const [settings, costs] = [await readSettings(tx), await costRates(tx)];
    return {
      needsCode: verifiesAccounts(),
      environment: environment(),
      settings,
      costs,
      clients: await clientCosts(tx, costs, settings.marginFloorBps),
    };
  });

export function readManagement(operator: string, view: View, query: Record<string, string>) {
  if (view === 'assistants') return assistantsView(operator, query);
  if (view === 'approvals') return approvalsView(operator);
  if (view === 'delivery') return deliveryView(operator, query.business ? uuid.parse(query.business) : null);
  return policyView(operator);
}

const reason = z.string().trim().min(3).max(300);
const order = z.string().regex(/^ord_[0-9a-f]{16}$/);

export const managementAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('identity-create'), identity: identityShape, proof: proofShape }).strict(),
  z.object({ action: z.literal('identity-rights'), rights: rightsShape, proof: proofShape }).strict(),
  z.object({ action: z.literal('identity-rotate'), id: uuid, proof: proofShape }).strict(),
  z.object({ action: z.literal('identity-revoke'), id: uuid }).strict(),
  z.object({ action: z.literal('identity-stop'), id: uuid, reason }).strict(),
  z.object({ action: z.literal('identity-lift'), id: uuid, proof: proofShape }).strict(),
  z.object({ action: z.literal('stop'), reason }).strict(),
  z.object({ action: z.literal('lift-stop'), proof: proofShape }).strict(),
  z
    .object({ action: z.literal('write-release'), enabled: z.boolean(), proof: proofShape.nullable() })
    .strict(),
  z.object({ action: z.literal('settings'), settings: settingsShape, proof: proofShape }).strict(),
  z.object({ action: z.literal('rules-save'), rules: rulesShape }).strict(),
  z
    .object({ action: z.literal('rules-confirm'), version: z.number().int().min(1), proof: proofShape })
    .strict(),
  z.object({ action: z.literal('cost-save'), cost: costShape }).strict(),
  z
    .object({
      action: z.literal('cost-remove'),
      currency: z.string().regex(/^[A-Z]{3}$/),
      category: z.enum(costCategories),
    })
    .strict(),
  z
    .object({
      action: z.literal('contact-save'),
      email: z.email().max(254),
      name: z.string().trim().min(1).max(120),
      business: uuid.nullable(),
      /** How the operator knows that this person may own the business. */
      verification: z.string().trim().min(3).max(300),
    })
    .strict(),
  z.object({ action: z.literal('contact-remove'), ref: contactRef }).strict(),
  z.object({ action: z.literal('propose'), draft: draftShape }).strict(),
  z
    .object({ action: z.literal('approval-revoke'), approvalRef: z.string().regex(/^ap_[0-9a-f]{24}$/) })
    .strict(),
  z.object({ action: z.literal('payment-record'), receipt: receiptShape }).strict(),
  z
    .object({
      action: z.literal('payment-check'),
      id: uuid,
      accept: z.boolean(),
      reason: z.string().trim().max(300).default(''),
      proof: proofShape,
    })
    .strict(),
  z
    .object({
      action: z.literal('payment-refund'),
      id: uuid,
      amountMinor: z.number().int().min(0).max(2_000_000_000),
      proof: proofShape,
    })
    .strict(),
  z.object({ action: z.literal('payment-link'), order }).strict(),
  z.object({ action: z.literal('order-cancel'), order }).strict(),
  z.object({ action: z.literal('acceptance-link'), of: acceptanceShape }).strict(),
  z.object({ action: z.literal('acceptance-record'), record: recordShape }).strict(),
  z
    .object({
      action: z.literal('operation-steer'),
      id: z.string().regex(/^op_[0-9a-f]{24}$/),
      how: z.enum(['resume', 'handover', 'close']),
    })
    .strict(),
  z.object({ action: z.literal('event-review'), id: z.string().min(3).max(255), note: reason }).strict(),
  z.object({ action: z.literal('check-save'), check: checkShape }).strict(),
  z.object({ action: z.literal('delivery-save'), delivery: deliveryShape }).strict(),
  z.object({ action: z.literal('template-save'), template: templateShape }).strict(),
  z.object({ action: z.literal('template-remove'), id: uuid }).strict(),
  z.object({ action: z.literal('template-offer'), id: uuid, business: uuid }).strict(),
  z
    .object({
      action: z.literal('consent'),
      query: authorizeShape,
      allow: z.boolean(),
      proof: proofShape.nullable(),
    })
    .strict(),
]);
export type ManagementAction = z.infer<typeof managementAction>;

const businessOfOrder = (operator: string, ref: string) =>
  asOperator(operator, async (tx) => (await orderNamed(tx, ref)).business);

/** What a person in the console does. Anything that widens what a program may do asks them to prove who they are. */
export async function actManagement(person: Person, headers: Headers, input: ManagementAction) {
  const operator = person.id;
  const prove = async (proof: Proof | null) => {
    if (!proof) throw new ClientError(403, 'proofRefused');
    return freshProof(headers, person, proof);
  };
  const run = <T>(fn: (tx: Transaction) => Promise<T>, business = '') => asOperator(operator, fn, business);
  switch (input.action) {
    case 'identity-create':
      await prove(input.proof);
      return run((tx) => createIdentity(tx, operator, input.identity));
    case 'identity-rights':
      await prove(input.proof);
      return run((tx) => saveRights(tx, operator, input.rights));
    case 'identity-rotate':
      await prove(input.proof);
      return run((tx) => rotateSecret(tx, operator, input.id));
    case 'identity-revoke':
      return run((tx) => revokeIdentity(tx, operator, input.id));
    case 'identity-stop':
      return run((tx) => stopIdentity(tx, operator, input.id, input.reason));
    case 'identity-lift':
      await prove(input.proof);
      return run((tx) => liftIdentity(tx, operator, input.id));
    case 'stop':
      return run((tx) => stopAll(tx, operator, input.reason));
    case 'lift-stop':
      await prove(input.proof);
      return run((tx) => liftStop(tx, operator));
    case 'write-release':
      if (input.enabled) await prove(input.proof);
      return run((tx) => releaseWrites(tx, operator, input.enabled));
    case 'settings':
      await prove(input.proof);
      return run((tx) => saveSettings(tx, operator, input.settings));
    case 'rules-save':
      return run((tx) => saveRules(tx, operator, input.rules));
    case 'rules-confirm':
      await prove(input.proof);
      return run((tx) => confirmRules(tx, operator, input.version));
    case 'cost-save':
      return run((tx) => saveCost(tx, operator, input.cost));
    case 'cost-remove':
      return run((tx) => removeCost(tx, operator, input.currency, input.category));
    case 'contact-save':
      return run(async (tx) => {
        if (input.business) {
          const found = await tx.query('select 1 from workspaces where id=$1', [input.business]);
          if (!found.rows.length) throw missing();
        }
        const ref = reference('contact');
        await tx.query(
          'insert into platform_contacts (ref,business,email,name,verification,verified_by) values ($1,$2,$3,$4,$5,$6)',
          [ref, input.business, input.email.toLowerCase(), input.name, input.verification, operator],
        );
        await note(tx, {
          actor: { id: operator, kind: 'operator' },
          action: 'contact.verified',
          outcome: 'succeeded',
          business: input.business,
          after: { contact: ref },
        });
        return { ref };
      }, input.business ?? '');
    case 'contact-remove':
      return run(async (tx) => {
        const { rows } = await tx.query(
          `update platform_contacts set removed_at=now(),email=null,name=null where ref=$1 and removed_at is null returning 1`,
          [input.ref],
        );
        if (!rows.length) throw missing();
        await note(tx, {
          actor: { id: operator, kind: 'operator' },
          action: 'contact.removed',
          outcome: 'succeeded',
          after: { contact: input.ref },
        });
      });
    case 'propose':
      return propose({ operator, actor: { id: operator, kind: 'operator' } }, input.draft);
    case 'approval-revoke':
      return run((tx) => revokeApproval(tx, operator, input.approvalRef));
    case 'payment-record':
      return run(
        (tx) => recordReceipt(tx, operator, input.receipt),
        await businessOfOrder(operator, input.receipt.order),
      );
    case 'payment-check':
      await prove(input.proof);
      if (!input.accept && input.reason.length < 3)
        throw new ClientError(422, 'invalid', { about: 'reason' });
      return checkReceipt(operator, input.id, input.accept, input.reason);
    case 'payment-refund':
      await prove(input.proof);
      return refundReceipt(operator, input.id, input.amountMinor);
    case 'payment-link':
      return paymentLink(operator, input.order);
    case 'order-cancel':
      return run(
        (tx) => cancelOrder(tx, operator, input.order),
        await businessOfOrder(operator, input.order),
      );
    case 'acceptance-link': {
      const business =
        input.of.kind === 'delivery' ? input.of.business : await businessOfOrder(operator, input.of.order);
      return run((tx) => acceptanceLink(tx, operator, input.of), business);
    }
    case 'acceptance-record': {
      const { of } = input.record;
      const business = of.kind === 'delivery' ? of.business : await businessOfOrder(operator, of.order);
      return run((tx) => recordAcceptance(tx, operator, input.record), business);
    }
    case 'operation-steer':
      return run((tx) => steer(tx, operator, input.id, input.how));
    case 'event-review':
      return run(async (tx) => {
        const { rows } = await tx.query(
          `update billing_events set outcome='reviewed',reviewed_by=$2,reviewed_at=now(),review_note=$3
           where id=$1 and outcome='quarantined' returning 1`,
          [input.id, operator, input.note],
        );
        if (!rows.length) throw conflict('changed');
        await note(tx, {
          actor: { id: operator, kind: 'operator' },
          action: 'event.reviewed',
          outcome: 'succeeded',
          reason: input.note,
          after: { event: input.id },
        });
      });
    case 'check-save':
      return run((tx) => saveCheck(tx, operator, input.check), input.check.business);
    case 'delivery-save':
      return run((tx) => saveDelivery(tx, operator, input.delivery), input.delivery.business);
    case 'template-save':
      return saveTemplate(operator, input.template);
    case 'template-remove':
      return run((tx) => removeTemplate(tx, operator, input.id));
    case 'template-offer':
      return offerTemplate(operator, input.id, input.business);
    case 'consent':
      if (input.allow) await prove(input.proof);
      return answerRequest(operator, input.query, input.allow);
  }
}

/** What the consent page shows before the person answers. */
export async function consentView(query: unknown) {
  const { identity, scopes } = await authorizeRequest(authorizeShape.parse(query));
  return {
    program: identity.name,
    role: identity.role,
    scopes,
    needsCode: verifiesAccounts(),
    environment: environment(),
  };
}
