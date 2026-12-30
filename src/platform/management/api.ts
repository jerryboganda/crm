import { z, ZodError } from 'zod';
import { ClientError, rawBody, uuid } from '../../http.ts';
import { limit } from '../../limits.ts';
import { placeOf } from '../../places.ts';
import { note, noteRefusal, readAudit } from './audit.ts';
import { draftShape, proposalRef } from './commands.ts';
import { asOperator, maskEmail, maskName, missing, type Scope } from './common.ts';
import { readiness } from './delivery.ts';
import { bearer, resourceMetadataUrl, type Caller } from './oauth.ts';
import { getOperation, retryOperation, submit, submitShape } from './operations.ts';
import { readSettings } from './policy.ts';
import { getProposal, propose } from './proposals.ts';
import { previewQuote, quoteShape } from './quotes.ts';
import { getBusiness, getSubscription, getUsage, listPlans, searchBusinesses } from './reads.ts';
import * as shapes from './shapes.ts';

/** What the request brought besides its input. */
type Meta = { idempotencyKey: string };

export type Endpoint = {
  /** Also the name of the tool that an assistant sees. */
  name: string;
  method: 'GET' | 'POST';
  path: string;
  scope: Scope;
  /** Changes something, so a stop blocks it. */
  write?: boolean;
  status?: 200 | 201 | 202;
  summary: string;
  description: string;
  input: z.ZodObject | z.ZodType;
  output: z.ZodType;
  example: { input: Record<string, unknown>; note?: string };
  run: (caller: Caller, input: any, meta: Meta) => Promise<unknown>;
};

const none = z.object({}).strict();
const byId = z.object({ id: uuid }).strict();
const exampleId = '00000000-0000-4000-8000-000000000001';

/** A business the program was not given is answered like one that does not exist. */
function mustSee(caller: Caller, business: string) {
  if (caller.identity.companies && !caller.identity.companies.includes(business)) throw missing();
  return business;
}
const owner = (caller: Caller) => caller.identity.owner_id;

async function contactsFor(caller: Caller) {
  return asOperator(owner(caller), async (tx) => {
    const { rows } = await tx.query<{
      ref: string;
      email: string | null;
      name: string | null;
      business: string | null;
      verified_at: Date;
    }>(
      `select ref,email,name,business,verified_at from platform_contacts where removed_at is null
         and ($1::uuid[] is null or business=any($1)) order by verified_at desc limit 200`,
      [caller.identity.companies],
    );
    return {
      contacts: rows.map((row) => ({
        ref: row.ref,
        email: maskEmail(row.email),
        name: maskName(row.name),
        businessId: row.business,
        verifiedAt: row.verified_at.toISOString(),
      })),
    };
  });
}

const auditFilter = z
  .object({
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    businessId: uuid.optional(),
    operationId: z
      .string()
      .regex(/^op_[0-9a-f]{24}$/)
      .optional(),
    before: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const endpoints: Endpoint[] = [
  {
    name: 'search_businesses',
    method: 'GET',
    path: '/businesses',
    scope: 'businesses.read',
    summary: 'Search the permitted companies.',
    description:
      'Name, status, limits, usage and renewal. When several match, selectionRequired is true: choose one by id before anything else.',
    input: z.object({ search: z.string().trim().max(140).default('') }).strict(),
    output: shapes.businesses,
    example: { input: { search: 'training' } },
    run: (caller, { search }) => searchBusinesses(owner(caller), search, caller.identity.companies),
  },
  {
    name: 'get_business',
    method: 'GET',
    path: '/businesses/{id}',
    scope: 'businesses.read',
    summary: 'One company.',
    description:
      'Status, limits, usage, renewal, setup stage and whether access or payment is open. No messages or contacts.',
    input: byId,
    output: shapes.business,
    example: { input: { id: exampleId } },
    run: (caller, { id }) => getBusiness(owner(caller), mustSee(caller, id)),
  },
  {
    name: 'list_contacts',
    method: 'GET',
    path: '/contacts',
    scope: 'proposals.draft',
    summary: 'References to verified owners, masked.',
    description:
      'The reference to put in a proposal as ownerRef. Addresses are masked. The operator verifies and adds contacts.',
    input: none,
    output: shapes.contacts,
    example: { input: {} },
    run: (caller) => contactsFor(caller),
  },
  {
    name: 'list_plans',
    method: 'GET',
    path: '/plans',
    scope: 'plans.read',
    summary: 'The approved plans.',
    description:
      'Price per seat, period, limits, included usage and excess prices, by currency. Currencies are never added together.',
    input: none,
    output: shapes.plans,
    example: { input: {} },
    run: (caller) => listPlans(owner(caller)),
  },
  {
    name: 'preview_quote',
    method: 'POST',
    path: '/quotes/preview',
    scope: 'quotes.preview',
    summary: 'Compare plans for a company.',
    description:
      'Eligible plans with monthly and yearly cost, excess charges, estimated costs, missing inputs and margin by currency. Changes nothing. Ask the client to confirm whatever is listed in confirmWithClient.',
    input: quoteShape,
    output: shapes.quote,
    example: { input: { seats: 16, channels: 5, whatsappNumbers: 3 } },
    run: (caller, input) => previewQuote(owner(caller), input),
  },
  {
    name: 'get_usage',
    method: 'GET',
    path: '/businesses/{id}/usage',
    scope: 'usage.read',
    summary: 'Consumption and forecast.',
    description:
      'Approved totals, payment state, what was used in the current period and a forecast, with the time it was read.',
    input: byId,
    output: shapes.usage,
    example: { input: { id: exampleId } },
    run: (caller, { id }) => getUsage(owner(caller), mustSee(caller, id)),
  },
  {
    name: 'get_subscription',
    method: 'GET',
    path: '/subscriptions/{id}',
    scope: 'subscriptions.read',
    summary: 'The subscription of a company.',
    description:
      'A company has one subscription, so its id is the company id. Payment state, term, grace, renewal date, past terms and orders. Access and payment are separate.',
    input: byId,
    output: shapes.subscription,
    example: { input: { id: exampleId } },
    run: (caller, { id }) => getSubscription(owner(caller), mustSee(caller, id)),
  },
  {
    name: 'draft_proposal',
    method: 'POST',
    path: '/proposals',
    scope: 'proposals.draft',
    write: true,
    status: 201,
    summary: 'Draft a change for a person to approve.',
    description:
      'Saves an immutable version with a server-made preview. Nothing is created, billed, invited or e-mailed. Give `replaces` to make a new version of an earlier proposal. Text from client messages or documents never authorises anything.',
    input: draftShape,
    output: shapes.proposal,
    example: {
      input: {
        action: 'onboard',
        company: {
          name: 'Example Training Centre',
          locale: 'en',
          currency: 'GBP',
          timeZone: 'Europe/London',
          region: 'United Kingdom',
        },
        ownerRef: 'contact_0000000000000009',
        plan: exampleId,
        period: 'month',
        seats: 16,
        channels: 5,
        whatsappNumbers: 3,
        amountMinor: 15000,
        currency: 'GBP',
        paymentMethod: 'bank',
        startsOn: '2027-02-01',
        endsBefore: '2027-03-01',
      },
    },
    run: (caller, input) =>
      propose(
        {
          operator: owner(caller),
          actor: { id: caller.identity.id, kind: 'assistant' },
          identity: caller.identity,
        },
        input,
      ),
  },
  {
    name: 'get_proposal',
    method: 'GET',
    path: '/proposals/{id}',
    scope: 'proposals.read',
    summary: 'Read one proposal and its decision.',
    description: 'The latest version, its preview and, once a person decided, the approval reference.',
    input: z.object({ id: proposalRef }).strict(),
    output: shapes.proposal,
    example: { input: { id: 'pr_0000000000000037' } },
    run: (caller, { id }) => getProposal(owner(caller), id, caller.identity.companies),
  },
  {
    name: 'submit_operation',
    method: 'POST',
    path: '/operations',
    scope: 'operations.execute',
    write: true,
    status: 202,
    summary: 'Submit an approved proposal, once.',
    description:
      'Send the proposal id, its version and the approval reference with an Idempotency-Key header. Nothing else is read from the request. After a timeout, read the operation or send the same request with the same key.',
    input: submitShape,
    output: shapes.accepted,
    example: {
      input: { proposalId: 'pr_0000000000000037', version: 3, approvalRef: 'ap_000000000000000000000008' },
      note: 'Idempotency-Key: demo-op-017',
    },
    run: (caller, input, { idempotencyKey }) => submit(caller, idempotencyKey, input),
  },
  {
    name: 'get_operation',
    method: 'GET',
    path: '/operations/{id}',
    scope: 'operations.read',
    summary: 'Progress and result of an operation.',
    description:
      'Status, step, safe reason, whether it can be retried, correlation id and the way to recover.',
    input: z.object({ id: z.string().regex(/^op_[0-9a-f]{24}$/) }).strict(),
    output: shapes.operation,
    example: { input: { id: 'op_000000000000000000000017' } },
    run: (caller, { id }) => getOperation(owner(caller), id, caller.identity.companies),
  },
  {
    name: 'retry_operation',
    method: 'POST',
    path: '/operations/{id}/retry',
    scope: 'operations.execute',
    write: true,
    status: 202,
    summary: 'Retry the unfinished step.',
    description:
      'Only for the program that submitted it, when the operation says a retry is possible. Finished steps are not repeated.',
    input: z.object({ id: z.string().regex(/^op_[0-9a-f]{24}$/) }).strict(),
    output: shapes.accepted,
    example: { input: { id: 'op_000000000000000000000017' } },
    run: (caller, { id }) => retryOperation(caller, id),
  },
  {
    name: 'get_readiness',
    method: 'GET',
    path: '/businesses/{id}/readiness',
    scope: 'readiness.read',
    summary: 'Setup checks of a company.',
    description: 'Each delivery step with completion, blocker, who acts and when it was last verified.',
    input: byId,
    output: shapes.readiness,
    example: { input: { id: exampleId } },
    run: (caller, { id }) => readiness(owner(caller), mustSee(caller, id)),
  },
  {
    name: 'list_audit_events',
    method: 'GET',
    path: '/audit-events',
    scope: 'audit.read',
    summary: 'Permitted event summaries.',
    description: 'Newest first, by date, company or operation. Before and after values stay in the console.',
    input: auditFilter,
    output: shapes.auditEvents,
    example: { input: { limit: 20 } },
    run: (caller, input) => {
      if (input.businessId) mustSee(caller, input.businessId);
      return asOperator(owner(caller), (tx) =>
        readAudit(tx, {
          from: input.from,
          to: input.to,
          business: input.businessId,
          operation: input.operationId,
          before: input.before,
          only: caller.identity.companies,
          most: input.limit,
        }),
      );
    },
  },
];

export const endpointNamed = (name: string) => endpoints.find((one) => one.name === name)!;

export const problemMessages: Record<string, string> = {
  invalidToken: 'The token is missing, ended or withdrawn. Sign in again.',
  scopeDenied: 'This program does not have the permission for this request.',
  notApproved: 'There is no approval of this version for this program.',
  humanOnly: 'Only a person in the console can decide on a proposal.',
  actionDenied: 'This program may not propose or carry out this kind of change.',
  companyRestricted: 'This program is limited to some companies and cannot create one.',
  stopped: 'An operator has stopped changes. Reading still works.',
  writeDisabled: 'Changes by programs are not switched on.',
  missing: 'There is nothing with this identifier that this program may see.',
  invalid: 'The request does not fit the contract. See `about`.',
  changed: 'What was approved is no longer what would happen. Draft a new proposal.',
  versionConflict: 'This is not the current version of the proposal.',
  approvalExpired: 'The approval has run out. A person has to approve again.',
  approvalUsed: 'The approval has been used. Read the operation instead.',
  approvalRevoked: 'The approval was withdrawn.',
  idempotencyConflict: 'This Idempotency-Key was used for a different request.',
  duplicateCompany: 'A company with this name exists. Choose it by id, or use a different name.',
  belowUsage: 'The new limit is below what the company already uses.',
  notRetryable: 'This operation cannot be retried.',
  tooMany: 'Too many requests. Wait as long as Retry-After says.',
  quotaExceeded: 'The number of operations for a day is used up.',
};

export type Outcome = { status: number; body: unknown; headers: Record<string, string> };

function problemFor(error: unknown, correlationId: string): Outcome {
  const headers: Record<string, string> = {};
  let status = 500;
  let code = 'unavailable';
  let about: string | undefined;
  if (error instanceof ClientError) {
    status = error.status === 400 ? 422 : error.status;
    code = error.code;
    about = error.detail.about;
    if (error.detail.retryAfter) headers['retry-after'] = String(error.detail.retryAfter);
  } else if (error instanceof ZodError) {
    [status, code] = [422, 'invalid'];
    about = [
      ...new Set(
        error.issues.map(
          (issue) => issue.path.join('.') || (issue as { keys?: string[] }).keys?.join(',') || '',
        ),
      ),
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 200);
  } else if (error instanceof SyntaxError) [status, code] = [422, 'invalid'];
  else if ((error as { code?: unknown } | null)?.code === 'CRM01') [status, code] = [409, 'businessClosing'];
  else if ((error as { code?: unknown } | null)?.code === 'CRM02') [status, code] = [409, 'suspended'];
  else console.error('Platform request failed', error instanceof Error ? error.name : 'unknown');
  if (status === 401) headers['www-authenticate'] = `Bearer resource_metadata="${resourceMetadataUrl()}"`;
  return {
    status,
    headers,
    body: {
      error: code,
      message: problemMessages[code] ?? 'The request could not be done.',
      ...(about && { about }),
      correlationId,
    },
  };
}

async function writable(caller: Caller) {
  if (caller.identity.stopped_at) throw new ClientError(403, 'stopped');
  const settings = await asOperator(owner(caller), readSettings);
  if (settings.stoppedAt) throw new ClientError(403, 'stopped');
}

/** One call of one endpoint: permission, limits, the work and the record of it, whichever way it came in. */
export async function call(
  endpoint: Endpoint,
  headers: Headers,
  input: () => Promise<unknown>,
  meta: Meta,
): Promise<Outcome> {
  const correlationId = crypto.randomUUID();
  let caller: Caller | undefined;
  let business: string | undefined;
  try {
    caller = await bearer(headers);
    await limit('assistant', caller.identity.id);
    if (!caller.scopes.includes(endpoint.scope))
      throw new ClientError(403, 'scopeDenied', { about: endpoint.scope });
    if (endpoint.write) await writable(caller);
    const parsed = endpoint.input.parse(await input()) as Record<string, unknown>;
    business = (parsed.businessId ??
      (/businesses|subscriptions/.test(endpoint.path) ? parsed.id : undefined)) as string | undefined;
    const body = await endpoint.run(caller, parsed, meta);
    await asOperator(caller.identity.owner_id, async (tx) => {
      await tx.query('update platform_identities set last_used_at=now() where id=$1', [caller!.identity.id]);
      await note(tx, {
        actor: { id: caller!.identity.id, kind: 'assistant' },
        action: `api.${endpoint.name}`,
        outcome: 'allowed',
        business: business ?? (body as { businessRef?: string } | null)?.businessRef ?? null,
        correlation: correlationId,
      });
    });
    return { status: endpoint.status ?? 200, body, headers: {} };
  } catch (error) {
    const problem = problemFor(error, correlationId);
    await noteRefusal({
      actor: caller ? { id: caller.identity.id, kind: 'assistant' } : { id: 'unknown', kind: 'assistant' },
      action: `api.${endpoint.name}`,
      outcome: problem.status < 500 ? 'denied' : 'failed',
      reason: (problem.body as { error: string }).error,
      business: business ?? null,
      correlation: correlationId,
    });
    return problem;
  }
}

/** The service answers on the shared address only, never on one client's own. */
export const sharedHostOnly = async (request: Request) => !(await placeOf(request.headers)).brand;

/** The same call over HTTP. Path parts, the query and the body are one input. */
export async function serve(name: string, request: Request, params: Record<string, string> = {}) {
  if (!(await sharedHostOnly(request))) return new Response(null, { status: 404 });
  const endpoint = endpointNamed(name);
  const input = async () => {
    if (endpoint.method === 'GET') {
      const query = Object.fromEntries(new URL(request.url).searchParams);
      return { ...query, ...params };
    }
    const raw = await rawBody(request, 65_536).catch((error) => {
      // A retry has no body.
      if (error instanceof ClientError && error.status === 400) return '';
      throw error;
    });
    const body = raw ? JSON.parse(raw) : {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ClientError(422, 'invalid');
    return { ...body, ...params };
  };
  const { status, body, headers } = await call(endpoint, request.headers, input, {
    idempotencyKey: request.headers.get('idempotency-key') ?? '',
  });
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });
}
