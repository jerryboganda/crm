import { z } from 'zod';
import { endpoints, problemMessages, type Endpoint } from './api.ts';
import { roleScopes, scopes, type Scope } from './common.ts';
import { apiPath } from './oauth.ts';
import { decisionShape } from './proposals.ts';
import * as shapes from './shapes.ts';

/** The published description of the service. It is built from the same shapes that check every request. */
export const apiVersion = '1.0.0';

export const changePolicy =
  'This describes version 1, served under /api/platform/v1. Within version 1 changes only add: new endpoints, optional request fields, response fields and error codes, so a program must ignore what it does not know. Removing or renaming a field, tightening a rule or changing what a value means makes version 2, served beside version 1 for at least 90 days. Every change is listed in docs/platform/CHANGELOG.md.';

export const scopeMeanings: Record<Scope, string> = {
  'businesses.read': 'Permitted companies: name, status, limits, usage, renewal',
  'plans.read': 'Approved plans and their prices',
  'quotes.preview': 'Compare plans for a company without saving anything',
  'usage.read': 'Consumption and forecast of a company',
  'subscriptions.read': 'Term, payment state, grace and renewal of a company',
  'proposals.draft': 'Save a proposed change for a person to decide. Lists masked owner contacts',
  'proposals.read': 'Read proposals and their decisions',
  'operations.execute': 'Submit an approved proposal and retry its unfinished step',
  'operations.read': 'Progress and result of operations',
  'readiness.read': 'Setup checks of a company',
  'audit.read': 'Summaries of permitted events',
};

const business = '00000000-0000-4000-8000-000000000001';
const planId = '00000000-0000-4000-8000-000000000002';
const program = '00000000-0000-4000-8000-000000000003';
const person = '00000000-0000-4000-8000-000000000004';
const trace = '00000000-0000-4000-8000-000000000005';
const at = '2027-01-20T09:00:00.000Z';
const from = '2027-02-01T00:00:00.000Z';
const to = '2027-03-01T00:00:00.000Z';
const proposalId = 'pr_0000000000000037';
const approvalRef = 'ap_000000000000000000000008';
const operationId = 'op_000000000000000000000017';
const orderRef = 'ord_0000000000000012';
const limits = { seats: 16, channels: 5, whatsappNumbers: 3 };
const used = { seats: 4, channels: 2, whatsappNumbers: 1 };
const access = { approved: true, unpaid: false, trial: false, awaitingSetup: false };
const card = {
  id: business,
  name: 'Example Training Centre',
  status: 'active',
  setup: 'accepted',
  limits,
  usage: used,
  renewsOn: to,
};
const plan = {
  id: planId,
  revision: 2,
  name: 'Team',
  currency: 'GBP',
  seatPriceMinor: 1000,
  period: 'month',
  channels: 5,
  messagesPerMonth: 5000,
  aiCallsPerMonth: 2000,
  storageMb: 5000,
  paidBy: 'agreement',
  extras: [],
};
const terms = {
  planId,
  planRevision: 2,
  planName: 'Team',
  currency: 'GBP',
  listMinor: 16000,
  amountMinor: 15000,
  discountMinor: 1000,
  taxMinor: 0,
  seats: 16,
  channels: 5,
  numbers: 3,
  months: 1,
  startsOn: '2027-02-01',
  endsBefore: '2027-03-01',
  paymentMethod: 'bank',
  creditDays: null,
};
const preview = {
  action: 'onboard',
  businessId: business,
  businessName: 'Example Training Centre',
  environment: 'staging',
  recipient: { ownerRef: 'contact_0000000000000009', email: 'a***@e***.test' },
  amountMinor: 15000,
  currency: 'GBP',
  listPriceMinor: 16000,
  discountMinor: 1000,
  taxMinor: 0,
  totalMinor: 15000,
  plan: 'Team',
  months: 1,
  startsOn: '2027-02-01',
  endsBefore: '2027-03-01',
  limits,
  effects: ['create', 'activate', 'inviteOwner'],
  sideEffects: ['createsCompany', 'emailsOwnerInvitation', 'appliesPlan', 'recordsInvoice'],
  warnings: [],
  proration: null,
  excess: [],
  before: null,
  expiresAt: to,
};
const proposal = {
  id: proposalId,
  version: 3,
  action: 'onboard',
  businessRef: business,
  status: 'approved',
  terms,
  preview,
  createdBy: 'assistant',
  environment: 'staging',
  createdAt: at,
  expiresAt: to,
  approval: {
    approvalRef,
    decision: 'approved',
    executorId: program,
    expiresAt: '2027-01-20T09:30:00.000Z',
    usedAt: null,
    revokedAt: null,
    revokedBecause: null,
    note: null,
  },
};
const accepted = { operationId, status: 'queued', correlationId: trace };

/** One answer of each endpoint, with made-up records. The tests hold each to its own shape. */
export const responseExamples: Record<string, unknown> = {
  search_businesses: { businesses: [card], selectionRequired: false, more: false, asOf: at },
  get_business: {
    ...card,
    language: 'en',
    currency: 'GBP',
    timeZone: 'Europe/London',
    createdAt: at,
    access,
    admin: 'a***@e***.test',
    asOf: at,
  },
  list_contacts: {
    contacts: [
      {
        ref: 'contact_0000000000000009',
        email: 'a***@e***.test',
        name: 'A***',
        businessId: null,
        verifiedAt: at,
      },
    ],
  },
  list_plans: { plans: [plan], asOf: at },
  preview_quote: {
    request: {
      seats: 16,
      channels: 5,
      whatsappNumbers: 3,
      contacts: null,
      peakConcurrency: null,
      storageMb: null,
      aiCallsPerMonth: null,
      messagesPerMonth: null,
    },
    confirmWithClient: ['contacts', 'peakConcurrency', 'storageMb', 'aiCallsPerMonth', 'messagesPerMonth'],
    warnings: [],
    options: [
      {
        plan,
        eligible: true,
        doesNotFit: [],
        currency: 'GBP',
        perPeriodMinor: 16000,
        perMonthMinor: 16000,
        perYearMinor: 192000,
        excess: [],
        costsPerMonth: [{ category: 'hosting', amountMinor: 1200, paidBy: 'platform', estimate: true }],
        missingCosts: ['ai'],
        marginPerMonth: { amountMinor: 14800, percentBps: 9250, atRisk: false, incomplete: true },
      },
    ],
    asOf: at,
  },
  get_usage: {
    businessId: business,
    period: { from, to },
    measures: [
      { measure: 'messages', used: 820, allowance: 5000, chargedBeyondAllowance: 0, forecast: 2450 },
      { measure: 'ai', used: 40, allowance: 2000, chargedBeyondAllowance: 0, forecast: 120 },
    ],
    storage: { usedBytes: 10485760, allowedMb: 5000 },
    seats: { used: 4, allowed: 16 },
    channels: { used: 2, allowed: 5 },
    whatsappNumbers: { used: 1, allowed: 3 },
    payment: 'paid',
    asOf: at,
  },
  get_subscription: {
    id: business,
    businessId: business,
    source: 'agreement',
    status: 'active',
    plan: { id: planId, name: 'Team', currency: 'GBP' },
    seats: 16,
    term: { from, to },
    trialEndsAt: null,
    graceUntil: null,
    renewsOn: to,
    cancelsOn: null,
    payment: 'paid',
    access,
    terms: [
      {
        plan: 'Team',
        seats: 16,
        amountMinor: 15000,
        refundedMinor: 0,
        currency: 'GBP',
        from,
        to,
        endedAt: null,
        paidOn: '2027-02-01',
      },
    ],
    orders: [
      {
        ref: orderRef,
        state: 'fulfilled',
        dueMinor: 15000,
        settledMinor: 15000,
        refundedMinor: 0,
        currency: 'GBP',
        balanceDueOn: null,
      },
    ],
    asOf: at,
  },
  draft_proposal: { ...proposal, status: 'awaitingApproval', approval: null },
  get_proposal: proposal,
  submit_operation: accepted,
  get_operation: {
    operationId,
    status: 'blocked',
    action: 'onboard',
    businessRef: business,
    proposalId,
    version: 3,
    approvalRef,
    orderRef,
    environment: 'staging',
    correlationId: trace,
    step: 'delivery',
    reason: 'handOverNeeded',
    retry: { possible: false, nextCheckAt: null },
    recovery:
      'This deployment sends no mail. An operator hands over the invitation link and confirms it in the console.',
    steps: [
      { name: 'create', status: 'done', attempts: 1, error: null, finishedAt: at },
      { name: 'delivery', status: 'waiting', attempts: 0, error: 'handOverNeeded', finishedAt: null },
    ],
    result: null,
    createdAt: at,
    updatedAt: at,
    finishedAt: null,
  },
  retry_operation: accepted,
  get_readiness: {
    businessId: business,
    setup: 'invited',
    status: 'active',
    items: [
      {
        id: 'invitationAccepted',
        step: 2,
        state: 'pending',
        responsible: 'client',
        verifiedAt: null,
        blocker: null,
        note: null,
      },
    ],
    channels: [{ kind: 'whatsapp', state: 'connected', received: true, sent: false, checkedAt: at }],
    contracted: { whatsapp: 3 },
    exit: { suspendedSince: null, closingEraseAt: null, subscriptionEndsAt: null },
    asOf: at,
  },
  list_audit_events: {
    events: [
      {
        seq: 41,
        at,
        actor: program,
        actorKind: 'assistant',
        approver: person,
        action: 'operation.accepted',
        businessId: business,
        proposalId,
        version: 3,
        operationId,
        correlationId: trace,
        outcome: 'succeeded',
        reason: null,
      },
    ],
    next: null,
  },
  decide_proposal: { approvalRef, orderRef, expiresAt: '2027-01-20T09:30:00.000Z' },
};

export const decisionExample = {
  version: 3,
  decision: 'approve',
  executorId: program,
  note: 'Price and recipient checked against the signed order.',
  proof: { password: '<the operator password>', code: '<the current authenticator code>' },
};

const schemaOf = (schema: z.ZodType, io: 'input' | 'output') => {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { io }) as Record<string, unknown>;
  // A later field in an answer must not break a program that holds answers to this description.
  return io === 'output' ? open(rest) : rest;
};
function open(value: unknown): any {
  if (Array.isArray(value)) return value.map(open);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, one]) => !(key === 'additionalProperties' && one === false))
      .map(([key, one]) => [key, open(one)]),
  );
}

const json = (schema: object, example?: unknown) => ({
  'application/json': { schema, ...(example !== undefined && { example }) },
});
const problem = (description: string) => ({
  description,
  content: json({ $ref: '#/components/schemas/problem' }),
});
const refusals = {
  401: problem('No token, or one that ended or was withdrawn. WWW-Authenticate says where to sign in'),
  403: problem('The program may not do this, or an operator has stopped changes'),
  404: problem('Nothing with this identifier that the program may see'),
  409: problem('The request conflicts with what is there now. `error` says how'),
  422: problem('The request does not fit this description. `about` names the field'),
  429: problem('Too many requests. Wait for the seconds in Retry-After'),
};

function operation(endpoint: Endpoint) {
  const input = schemaOf(endpoint.input, 'input') as {
    properties?: Record<string, object>;
    required?: string[];
  };
  const inPath = [...endpoint.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
  const example = endpoint.example.input;
  const parameters = [
    ...inPath.map((name) => ({
      name,
      in: 'path',
      required: true,
      schema: input.properties?.[name] ?? { type: 'string' },
      example: example[name],
    })),
    ...(endpoint.method === 'GET'
      ? Object.entries(input.properties ?? {})
          .filter(([name]) => !inPath.includes(name))
          .map(([name, schema]) => ({
            name,
            in: 'query',
            required: !!input.required?.includes(name),
            schema,
            ...(name in example && { example: example[name] }),
          }))
      : []),
    ...(endpoint.name === 'submit_operation'
      ? [
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: true,
            description:
              'One key for one intended operation. The same key and body give the same operation. A different body with the same key is refused.',
            schema: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' },
            example: 'demo-op-017',
          },
        ]
      : []),
  ];
  const status = endpoint.status ?? 200;
  return {
    operationId: endpoint.name,
    summary: endpoint.summary,
    description: `${endpoint.description} Needs the permission \`${endpoint.scope}\`.`,
    'x-required-scope': endpoint.scope,
    'x-changes-records': !!endpoint.write,
    security: [{ oauth: [endpoint.scope] }],
    ...(parameters.length && { parameters }),
    ...(endpoint.method === 'POST' &&
      Object.keys(input.properties ?? { any: 1 }).some((name) => !inPath.includes(name)) && {
        requestBody: { required: true, content: json(input, example) },
      }),
    responses: {
      [status]: {
        description: status === 202 ? 'Accepted. Read the operation for its progress' : 'The answer',
        content: json({ $ref: `#/components/schemas/${endpoint.name}` }, responseExamples[endpoint.name]),
      },
      ...refusals,
    },
  };
}

const decision = {
  operationId: 'decide_proposal',
  summary: 'Approve or decline a proposal. A person in the console only.',
  description:
    'Needs a signed-in operator, a request from the console itself and a fresh password and authenticator code. A yes names the one program that may carry it out, expires within minutes and is used once. No program token is accepted and no program can hold `owner.approve`.',
  'x-required-scope': 'owner.approve',
  'x-changes-records': true,
  security: [{ operatorSession: [] }],
  parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' }, example: proposalId }],
  requestBody: { required: true, content: json(schemaOf(decisionShape, 'input'), decisionExample) },
  responses: {
    200: {
      description: 'The decision as saved',
      content: json({ $ref: '#/components/schemas/decide_proposal' }, responseExamples.decide_proposal),
    },
    ...refusals,
  },
};

export function describePlatformApi(base: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const endpoint of endpoints)
    (paths[endpoint.path] ??= {})[endpoint.method.toLowerCase()] = operation(endpoint);
  (paths['/proposals/{id}/decision'] ??= {}).post = decision;
  const flow = {
    tokenUrl: `${base}/api/platform/oauth/token`,
    scopes: scopeMeanings,
  };
  return {
    openapi: '3.1.0',
    info: {
      title: 'Platform management API',
      version: apiVersion,
      description: `Lets a connected program read permitted company summaries, draft changes and carry out the ones a person approved. It gives no access to messages, contacts of clients, files or credentials.\n\n${changePolicy}`,
    },
    servers: [{ url: `${base}${apiPath}` }],
    paths,
    'x-roles': roleScopes,
    'x-error-codes': problemMessages,
    components: {
      securitySchemes: {
        oauth: {
          type: 'oauth2',
          description: `Permissions: ${scopes.join(', ')}. Each program has its own identity and short-lived tokens that work on this service only.`,
          flows: {
            clientCredentials: flow,
            authorizationCode: {
              ...flow,
              authorizationUrl: `${base}/connect/assistant`,
              refreshUrl: flow.tokenUrl,
            },
          },
        },
        operatorSession: {
          type: 'apiKey',
          in: 'cookie',
          name: '__Secure-better-auth.session_token',
          description: 'The session of a signed-in operator. It never leaves the browser of the console.',
        },
      },
      schemas: {
        ...Object.fromEntries(
          endpoints.map((endpoint) => [endpoint.name, schemaOf(endpoint.output, 'output')]),
        ),
        decide_proposal: schemaOf(shapes.decided, 'output'),
        problem: schemaOf(shapes.problem, 'output'),
      },
    },
  };
}
