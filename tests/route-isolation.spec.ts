import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { generateVAPIDKeys } from 'web-push';
import { z } from 'zod';
import { act, shop, type Shop } from './commerce';
import { fakePush } from './fake-push';
import { asOwner, takesTurns, type User } from './people';
import { unzip } from './unzip';
import { auth } from '../src/auth';
import { origin, scoped } from '../src/db';
import { versionsNow } from '../src/ai/versions';
import { developerAction, developers } from '../src/developers';
import { actExports, buildExport, exportAction, openExport } from '../src/exports';
import { enqueue, runJobs } from '../src/jobs';
import { uploadImage } from '../src/library';
import { objectStore } from '../src/object-store';
import { tenantTables } from '../src/postgres';
import { ClientError } from '../src/http';
import { type ReportKind, reportKinds } from '../src/reports/files';
import { readWorkspace } from '../src/workspace';
import { handlers } from '../src/worker';

takesTurns(test);

type Ids = Record<string, string>;
type Get = {
  /** What stands in the address where the route has a name in brackets. */
  at?: Record<string, string>;
  /** Each address to try. `{name}` becomes the id of that kind of record. */
  ask?: string[];
  /**
   * What has to name something of the owner's own, which proves the question was a real one: any of the answers, or
   * each of them.
   */
  shows?: true | 'each';
};
/**
 * How each route is guarded. `business` needs a member of the business and is attacked in three ways below. The others
 * say why nobody has to be a member, and are tried by a stranger.
 */
type Guard = 'business' | 'person' | 'operator' | 'key' | 'signed' | 'public';
type Entry = [Guard, Get?];
const chat = { at: { id: '{conversation}' } };
const customer = { at: { id: '{contact}' } };
const file = { at: { id: '{file}' } };

/** One line for each thing that can be asked for. A route that is missing here fails the first test. */
const table: Record<string, Entry> = {
  'POST accept': ['signed'],
  'POST account/authenticator': ['person'],
  'POST account/keep-authenticator': ['public'],
  'POST accounts': ['business'],
  'GET activity': ['business', { ask: ['', 'person={member}'], shows: true }],
  'GET ad-accounts': ['business', { shows: true }],
  'POST ad-accounts': ['business'],
  'GET ai': ['business', { ask: ['', 'view=accuracy'] }],
  'POST ai': ['business'],
  'POST ai/drafts': ['business'],
  'GET ai/linked': ['business'],
  'POST ai/linked': ['business'],
  'GET ai/profile': ['business', { shows: true }],
  'POST ai/profile': ['business'],
  'GET ai/tests': ['business', { ask: ['', 'run={run}'], shows: 'each' }],
  'POST ai/tests': ['business'],
  'GET ai/topics': ['business', { ask: ['', 'topic={topic}'], shows: true }],
  'POST ai/topics': ['business'],
  'GET answers': ['business', { shows: true }],
  'POST answers': ['business'],
  'GET attachments': ['business', { ask: ['conversation={conversation}'], shows: true }],
  'POST attachments': ['business'],
  'POST attachments/[id]': ['business', file],
  'GET attachments/[id]/view': ['business', file],
  'GET attendance': ['business', { ask: ['', 'person={member}'], shows: true }],
  'POST attendance/beat': ['business'],
  'GET attendance/team': ['business', { shows: true }],
  'GET attribution': ['business', { ask: ['order={paid}'], shows: true }],
  'POST attribution': ['business'],
  'GET auth/[...auth]': ['public', { at: { auth: 'get-session' } }],
  'POST auth/[...auth]': ['public', { at: { auth: 'sign-out' } }],
  'GET billing': ['business'],
  'POST billing': ['business'],
  'GET branding': ['business'],
  'POST branding': ['business'],
  'POST branding/logo': ['business'],
  'GET broadcasts': ['business', { ask: ['view=list'], shows: true }],
  'POST broadcasts': ['business'],
  'GET case-categories': ['business', { shows: true }],
  'POST case-categories': ['business'],
  'GET cases': ['business', { ask: ['view=open'], shows: true }],
  'POST cases': ['business'],
  'GET calls': ['business', { shows: true }],
  'POST calls': ['business'],
  'POST catalogue/import': ['business'],
  'GET channels': ['business'],
  'POST channels': ['business'],
  'GET charges': ['business'],
  'POST charges': ['business'],
  'GET charges/invoices': ['business', { ask: ['month=2026-01'], shows: true }],
  'POST charges/invoices': ['business'],
  'GET comments': ['business', { ask: ['view=all'], shows: true }],
  'POST comments': ['business'],
  'GET comments/[id]': ['business', { at: { id: '{thread}' }, shows: true }],
  'GET comments/topics': ['business', { shows: true }],
  'POST comments/topics': ['business'],
  'GET consent': ['business', { ask: ['conversation={conversation}'] }],
  'POST consent': ['business', { ask: ['conversation={conversation}'] }],
  'GET contacts': ['business', { ask: ['', 'q={mark}', 'label={label}'], shows: true }],
  'GET contacts/[id]': ['business', { ...customer, shows: true }],
  'POST contacts/[id]': ['business', customer],
  'GET contacts/[id]/matches': ['business', { ...customer, ask: ['', 'with={twin}'], shows: true }],
  'POST contacts/[id]/matches': ['business', customer],
  'POST contacts/import': ['business'],
  'GET contacts/matches': ['business', { shows: true }],
  'GET conversations/[id]': ['business', { ...chat, shows: true }],
  'GET conversations/[id]/presence': ['business', chat],
  'POST conversations/[id]/presence': ['business', chat],
  'GET conversions': ['business', { ask: ['', 'show=waiting'], shows: 'each' }],
  'POST conversions': ['business'],
  'GET custom-fields': ['business', { shows: true }],
  'POST custom-fields': ['business'],
  'GET data': ['business'],
  'POST data': ['business'],
  'GET developers': ['business', { shows: true }],
  'POST developers': ['business'],
  'GET devices': ['person'],
  'POST devices': ['person'],
  'GET exports': ['business', { shows: true }],
  'POST exports': ['business'],
  'POST exports/[id]': ['business', { at: { id: '{export}' } }],
  'GET health': ['public'],
  'GET health/work': ['public'],
  'GET inbox': ['business', { ask: ['', 'q={mark}', 'label={label}'], shows: true }],
  'GET integrations': ['business'],
  'POST integrations': ['business'],
  'GET labels': ['business', { shows: true }],
  'POST labels': ['business'],
  'GET learning': ['business', { shows: true }],
  'POST learning': ['business'],
  'GET library': ['business', { shows: true }],
  'POST library': ['business'],
  'GET library/[id]/view': ['business', { at: { id: '{picture}' } }],
  'POST library/attach': ['business'],
  'POST library/pictures': ['business'],
  'POST link': ['public'],
  'GET links': ['business', { shows: true }],
  'POST links': ['business'],
  'GET live': ['business'],
  // Microsoft sends the person back here. Whoever is not signed in lands on the settings, which ask them to.
  'GET microsoft/callback': ['public'],
  'GET live/counts': ['business'],
  'POST live/seen': ['business'],
  'GET logos/[workspace]/[id]': ['public', { at: { workspace: '{workspace}', id: '{image}' } }],
  'GET look/[id]': ['public', { at: { id: '{image}' } }],
  'POST meta/data-deletion': ['signed'],
  'POST meta/deauthorize': ['signed'],
  'GET offers': [
    'business',
    { ask: ['conversation={conversation}', 'conversation={conversation}&account={account}'], shows: true },
  ],
  'GET operator': ['operator'],
  'POST operator': ['operator'],
  'GET operator/ai': ['operator'],
  'POST operator/ai': ['operator'],
  'GET operator/businesses': ['operator'],
  'POST operator/businesses': ['operator'],
  'GET operator/examples': ['operator'],
  'POST operator/examples': ['operator'],
  'GET operator/learning': ['operator'],
  'POST operator/learning': ['operator'],
  'GET operator/look': ['operator'],
  'POST operator/look': ['operator'],
  'POST operator/look/picture': ['operator'],
  'GET operator/pages': ['operator'],
  'POST operator/pages': ['operator'],
  'GET operator/plans': ['operator'],
  'POST operator/plans': ['operator'],
  'GET operator/management': ['operator'],
  'POST operator/management': ['operator'],
  'GET outreach': ['business', { ask: ['', 'view=history&when=planned'], shows: true }],
  'POST outreach': ['business'],
  'POST pay': ['public'],
  'GET product-attributes': ['business', { shows: true }],
  'POST product-attributes': ['business'],
  'GET quality': ['business', { shows: true }],
  'POST quality': ['business'],
  'GET rates': ['business'],
  'POST rates': ['business'],
  'GET reminders': ['business', { shows: true }],
  'POST reminders': ['business'],
  'POST platform/oauth/revoke': ['signed'],
  'POST platform/oauth/token': ['signed'],
  'GET platform/v1/audit-events': ['key'],
  'GET platform/v1/businesses': ['key'],
  'GET platform/v1/businesses/[id]': ['key'],
  'GET platform/v1/businesses/[id]/readiness': ['key'],
  'GET platform/v1/businesses/[id]/usage': ['key'],
  'GET platform/v1/contacts': ['key'],
  'DELETE platform/v1/mcp': ['key'],
  'GET platform/v1/mcp': ['key'],
  'POST platform/v1/mcp': ['key'],
  'GET platform/v1/openapi.json': ['public'],
  'POST platform/v1/operations': ['key'],
  'GET platform/v1/operations/[id]': ['key'],
  'POST platform/v1/operations/[id]/retry': ['key'],
  'GET platform/v1/plans': ['key'],
  'POST platform/v1/proposals': ['key'],
  'GET platform/v1/proposals/[id]': ['key'],
  'POST platform/v1/proposals/[id]/decision': ['operator'],
  'POST platform/v1/quotes/preview': ['key'],
  'GET platform/v1/subscriptions/[id]': ['key'],
  'GET reports/[view]': ['business', { shows: true }],
  'GET reviews': [
    'business',
    {
      ask: [
        ...['state=open', 'state=drawn', 'state=answered', 'state=decided', 'state=unread', 'state=mine'],
        'message={sent}',
      ],
      shows: 'each',
    },
  ],
  'POST reviews': ['business'],
  'GET sales': [
    'business',
    { ask: ['', 'view=board', 'q={mark}', 'q={paid}', 'view=repairs', 'view=owners'], shows: 'each' },
  ],
  'POST sales': ['business'],
  'GET saved-replies': ['business', { shows: true }],
  'POST saved-replies': ['business'],
  'GET saved-views': ['business', { shows: true }],
  'POST saved-views': ['business'],
  'GET sharing': ['business', { shows: true }],
  'POST sharing': ['business'],
  'GET sharing/next': [
    'business',
    { ask: ['team={team}', 'channel={channel}', 'label={label}', 'product={product}'], shows: true },
  ],
  'POST spend': ['business'],
  'GET stages': ['business', { shows: true }],
  'POST stages': ['business'],
  'GET support': ['business', { shows: true }],
  'POST support': ['business'],
  'GET targets': ['business', { ask: ['', 'view=settings'], shows: 'each' }],
  'POST targets': ['business'],
  'POST transcripts': ['business'],
  'GET unsubscribe/[token]': ['public', { at: { token: '{contact}' } }],
  'POST unsubscribe/[token]': ['signed', { at: { token: '{contact}' } }],
  'GET starter': ['business', { shows: true }],
  'POST starter': ['business'],
  'GET v1/[name]': ['key'],
  'GET v1/[name]/[id]': ['key'],
  'PUT v1/[name]/[id]': ['key'],
  'GET v1/openapi.json': ['public'],
  'GET views': ['business', { ask: ['', 'customer={contact}', 'person={member}'], shows: true }],
  'POST views': ['business'],
  'POST webhooks/billing': ['signed'],
  'POST webhooks/chatwoot/[workspace]': ['signed', { at: { workspace: '{workspace}' } }],
  'POST webhooks/merchant/[workspace]': ['signed', { at: { workspace: '{workspace}' } }],
  'GET webhooks/meta': ['signed'],
  'POST webhooks/meta': ['signed'],
  'GET webhooks/whatsapp/[workspace]/[id]': ['signed', { at: { workspace: '{workspace}', id: '{channel}' } }],
  'POST webhooks/whatsapp/[workspace]/[id]': [
    'signed',
    { at: { workspace: '{workspace}', id: '{channel}' } },
  ],
  'GET workspace': ['business', { ask: ['', 'order={ref}'], shows: true }],
  'POST workspace': ['business'],
};
const today = new Date().toISOString().slice(0, 10);
/** Every page of the reports, and whether it names something of the business or holds figures alone. */
const reportViews: Record<string, boolean> = {
  overview: true,
  campaigns: true,
  'adverts?level=set': true,
  'adverts?level=ad': true,
  losses: false,
  stalled: false,
  names: true,
  'records?measure=enquiries': true,
  'records?measure=orders': true,
  results: true,
  'results?period=week': true,
  summary: true,
  'summary?person={writer}': true,
  'results-list?figure=deals': true,
  'results-list?figure=deals&person={writer}': true,
  'results-list?figure=customers&person={writer}': true,
  'results-list?figure=sent&person={writer}': true,
  'results-list?figure=received&person={writer}': true,
  'results-list?figure=planned&person={writer}&day=2040-01-01': true,
  saved: true,
  [`saved?day=${today}`]: true,
  'saved-list?snapshot={snapshot}&side=original&figure=deals': true,
  'saved-list?snapshot={snapshot}&side=present&figure=deals': true,
  [`target-list?figure=deals&period=month&day=${today}`]: true,
  [`target-list?figure=orders&period=month&day=${today}&person={writer}`]: true,
  [`target-list?figure=orders&period=month&day=${today}&team={team}`]: true,
};

type Handler = (request: Request, context: { params: Promise<Record<string, unknown>> }) => Promise<Response>;
const folder = join('app', 'api');
const files = readdirSync(folder, { recursive: true, encoding: 'utf8' })
  .filter((name) => /(^|[\\/])route\.tsx?$/.test(name))
  .map((name) => name.replaceAll('\\', '/').replace(/\/?route\.tsx?$/, ''))
  .sort();
const verbs = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const routes = new Map<string, { path: string; run: Handler }>();
test.beforeAll(async () => {
  // An earlier spec may have left the test mail on, and then nobody is signed in before they confirm their address.
  delete process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  for (const path of files) {
    const found = (await import(`../app/api/${path}/route`)) as Record<string, Handler>;
    for (const verb of verbs) if (found[verb]) routes.set(`${verb} ${path}`, { path, run: found[verb] });
  }
});

const cookies = new Map<string, string>();
/** Signs up through the real sign-up, so that the route has to find out by itself who is asking. */
async function signedUp(name: string): Promise<User> {
  const email = `${name.toLowerCase().replaceAll(' ', '-')}-${crypto.randomUUID()}@example.test`;
  const answer = await (
    await auth()
  ).api.signUpEmail({
    body: { name, email, password: `pass-${crypto.randomUUID()}` },
    asResponse: true,
  });
  const { user } = (await answer.json()) as { user: { id: string } };
  cookies.set(
    user.id,
    answer.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; '),
  );
  return { id: user.id, name, email, mfaVerified: true, mfaEnrolled: false };
}

const fill = (text: string, ids: Ids) =>
  text.replace(/\{(\w+)\}/g, (_, name) => {
    if (!ids[name]) throw new Error(`Nothing is known as ${name}`);
    return ids[name];
  });
type Question = {
  by?: User;
  in?: string;
  at?: Record<string, string>;
  ask?: string;
  body?: unknown;
  headers?: Record<string, string>;
};
/** Calls a route the way the server does and reads the whole answer, or the first part of one that never ends. */
async function call(name: string, { by, in: workspace, at = {}, ask = '', body, headers }: Question) {
  const { path, run } = routes.get(name)!;
  const [verb] = name.split(' ');
  const inner = path.replace(/\[(?:\.\.\.)?(\w+)\]/g, (_, key) => encodeURIComponent(at[key] ?? 'none'));
  const stop = new AbortController();
  const params = Object.fromEntries(
    [...path.matchAll(/\[(\.\.\.)?(\w+)\]/g)].map(([, many, key]) => [key, many ? [at[key]] : at[key]]),
  );
  const answer = await run(
    new Request(`${origin}/api/${inner}${ask && `?${ask}`}`, {
      method: verb,
      headers: {
        host: new URL(origin).host,
        ...(verb !== 'GET' && { origin, 'content-type': 'application/json' }),
        ...(by && { cookie: cookies.get(by.id)! }),
        ...(workspace && { 'x-workspace': workspace }),
        ...headers,
      },
      ...(verb !== 'GET' && {
        body: body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body ?? {}),
      }),
      signal: stop.signal,
    }),
    { params: Promise.resolve(params) },
  );
  let text: string;
  if (answer.headers.get('content-type')?.startsWith('text/event-stream')) {
    const reader = answer.body!.getReader();
    text = Buffer.from((await reader.read()).value ?? []).toString();
    await reader.cancel();
    stop.abort();
  } else text = Buffer.from(await answer.arrayBuffer()).toString();
  const code = answer.status >= 400 && text.startsWith('{') ? (JSON.parse(text).error as string) : undefined;
  return { status: answer.status, text, code };
}

type Shape = {
  const?: unknown;
  enum?: unknown[];
  type?: string | string[];
  format?: string;
  pattern?: string;
  minimum?: number;
  minItems?: number;
  minLength?: number;
  properties?: Record<string, Shape>;
  required?: string[];
  items?: Shape;
  anyOf?: Shape[];
  oneOf?: Shape[];
  allOf?: Shape[];
};
const each = (shape: Shape): Shape[] => (shape.anyOf ?? shape.oneOf)?.flatMap(each) ?? [shape];
/** Every shape of body that a route takes, read from the checks in the route itself. */
async function bodiesOf(path: string) {
  const source = readFileSync(join(folder, path, 'route.ts'), 'utf8');
  const shapes: Shape[] = [];
  for (const [, names, from] of source.matchAll(/import \{([^}]*)\} from '(?:\.\.\/)+src\/([^']*)'/g))
    for (const name of names
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)) {
      if (!new RegExp(`\\b${name}\\s*\\.(?:safeP|p)arse\\(\\s*(?:JSON|body)`).test(source)) continue;
      const schema = (await import(`../src/${from}`))[name] as z.ZodType;
      const whole = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Shape;
      shapes.push(...each(whole).flatMap(eachAction));
    }
  return shapes;
}
/** The field that says what a body asks for. */
const told = ({ properties }: Shape) => properties?.action ?? properties?.choice;
const actionOf = (shape: Shape) => String(told(shape)?.const ?? '');
/** One shape for each thing that a body can ask for. */
const eachAction = (shape: Shape): Shape[] =>
  told(shape)?.enum?.map((one) => ({
    ...shape,
    properties: { ...shape.properties, [shape.properties?.action ? 'action' : 'choice']: { const: one } },
  })) ?? [shape];
/** The places of all fields that may be left out, those inside of other fields too. */
const optionalIn = (shape: Shape, path = ''): string[] =>
  each(shape).flatMap((one) => [
    ...Object.entries(one.properties ?? {}).flatMap(([key, value]) => [
      ...(one.required?.includes(key) ? [] : [path + key]),
      ...optionalIn(value, `${path + key}.`),
    ]),
    ...(one.items ? optionalIn(one.items, `${path}0.`) : []),
  ]);

const sample = '0f8fad5b-d9cb-469f-a165-70867728950e';
/** What a field that holds an id points at. A field that means different things says so for each route. */
const kinds: Record<string, string> = {
  ...{ other: 'twin', to: 'member', person: 'member', owner: 'member', from: 'member', assignedTo: 'member' },
  ...{ opportunities: 'opportunity', products: 'product', labels: 'label', teams: 'team', tasks: 'task' },
  ...{
    stages: 'stage',
    subjects: 'subject',
    files: 'file',
    offers: 'quote',
    attachment: 'file',
    members: 'member',
  },
  ...{
    channels: 'channel',
    target: 'product',
    signIn: 'signIn',
    state: 'signIn',
    mentions: 'member',
    staff: 'member',
  },
  replaces: 'agreement',
  'starter offer': 'offer',
  'accounts account': 'account',
  'accounts identity': 'identity',
  'ad-accounts id': 'adAccount',
  'attribution ref': 'paid',
  'attribution seen': 'decision',
  'broadcasts id': 'broadcast',
  'workspace files': 'file',
  'workspace lastMessage': 'sent',
  'case-categories id': 'category',
  'channels id': 'channel',
  'calls id': 'call',
  'charges/invoices id': 'invoice',
  'contacts/[id] id': 'identity',
  'custom-fields id': 'field',
  'integrations id': 'integration',
  'labels id': 'label',
  'live/seen id': 'message',
  'product-attributes id': 'attribute',
  'quality rules.0.id': 'rule',
  'reminders field': 'birthday',
  'reminders id': 'reminder',
  'reminders steps.0.id': 'step',
  'reviews message': 'sent',
  'saved-replies id': 'reply',
  'saved-views id': 'view',
  'sharing id': 'subject',
  'stages id': 'stage',
  'stages to': 'stage',
  'ai/linked id': 'linked',
  'ai/topics id': 'topic',
  'comments/topics topic': 'commentTopic',
  'sales request': 'ownerChange',
  'workspace id': 'planned',
};
/** Fields that hold an id of the browser's own making, or one that names no record of the business. */
const free = new Set([
  'request',
  'colour',
  'accent',
  'plan',
  'device',
  'token',
  'state',
  'signIn',
  'notice',
  'clientId',
]);
/** Fields for a person, whose id is not a uuid. */
const people = new Set([
  'member',
  'members',
  'to',
  'person',
  'owner',
  'from',
  'assignedTo',
  'mentions',
  'staff',
]);

const day = '2026-01-01';
const moment = `${day}T00:00:00.000Z`;
const stamp = `${day}T00:00:00.000000Z`;
/** Words that pass the checks of each field, so that a refusal is about the record and not about the wording. */
const words: Record<string, unknown> = {
  ...{ currency: 'GBP', month: '2026-01', colour: '#1f6f8b', accent: '#1f6f8b', email: 'new@example.test' },
  ...{
    csv: 'a,b\n1,2',
    country: 'GB',
    language: 'en',
    timeZone: 'UTC',
    due: 'tomorrow',
    rate: '1.5',
    price: '1.5',
  },
  ...{ amount: 1, version: stamp, market: 'GB', revisions: {}, choices: {}, reference: 'REF-1234', cc: [] },
  ...{
    keywords: [],
    interests: [],
    countries: [],
    values: {},
    fields: [],
    quiet: null,
    status: 'open',
    reason: 'Because of a test',
  },
  ...{
    revision: stamp,
    templates: {},
    attributes: {},
    inclusions: [],
    breaks: [],
    permissions: [],
    languages: ['en'],
  },
  ...{
    startedAt: moment,
    endedAt: '2026-01-01T08:00:00.000Z',
    host: 'chat.example.test',
    number: { use: 'stays' },
  },
  ...{
    validFor: 'unlimited',
    validFrom: null,
    validUntil: null,
    priceUntil: null,
    link: 'https://example.test/help',
  },
  ...{ phoneNumberId: '100001', businessAccountId: '100002', platform: null, en: 'Hello', ar: 'مرحبا' },
  ...{
    url: 'https://example.test/help',
    delivery: 0,
    helperEn: 'Helpers',
    phone: '+447700900123',
    months: 6,
  },
};
const audience = { language: 'any', values: ['Yes'], from: null, to: null, due: null, perMinute: 30 };
const agreement = { due: '2040-01-01T10:00', text: 'Hello' };
const particular: Record<string, Record<string, unknown>> = {
  'ad-accounts save': { account: '1234567', token: 'a'.repeat(30), from: day },
  'ai/profile restore': { version: 1 },
  'broadcasts save': audience,
  'broadcasts preview': audience,
  'calls answer': { sdp: 'v=0 a browser that answers' },
  'calls call': { sdp: 'v=0 a browser that calls' },
  'cases update': { due: undefined },
  'channels connect-telegram': { token: `1234567:${'a'.repeat(35)}` },
  'charges/invoices save': { lines: [{ market: 'GB', category: 'marketing', quantity: 1, amount: '1' }] },
  'charges/invoices upload': { csv: 'market,category,quantity,amount\nGB,marketing,1,1' },
  'comments/topics save': { words: ['price'], en: 'Hello', ar: 'مرحبا' },
  'contacts/[id] add-email': { value: 'new@example.test' },
  'contacts/[id] add-phone': { value: '+447700900124' },
  'contacts/[id] time-zone': { value: 'Europe/London' },
  'consent ': { status: 'opt-in' },
  'outreach preview-message': { text: 'Hello' },
  'custom-fields create': { options: [] },
  'product-attributes create': { options: [] },
  'sales settle-claim': {
    reason: undefined,
    found: { method: 'cash', reference: 'REF-1234', paidAt: moment },
  },
  'conversions save': { dataset: '1234567', token: 'a'.repeat(30), testCode: null },
  'outreach preview-agreed': agreement,
  'reminders preview': { at: '09:00' },
  'reminders save': { at: '09:00' },
  'targets set-commission': { from: day, rate: 100 },
  'targets set-target': { deals: 1, value: null },
  'reviews report': { excerpt: 'answer' },
  'spend commit': { from: day, through: day },
  'spend preview': { from: day, through: day },
  'workspace agent-notes': { version: 1 },
  'workspace agree-followup': agreement,
  'workspace plan-message': { text: 'Hello' },
};
/** Fields of which a body holds exactly one. The first stands there unless another one is being tried. */
const oneOf: Record<string, string[]> = {
  'attribution campaign': ['campaign', 'named'],
  'cases open': ['conversation', 'contact', 'ref'],
  'outreach preview-agreed': ['text', 'template'],
  'outreach preview-message': ['text', 'template'],
  'workspace agree-followup': ['text', 'template'],
  'workspace followup': ['conversation', 'opportunity', 'contact'],
  'workspace plan-message': ['text', 'template'],
  'workspace quote': ['product', 'items'],
};
/** Fields that mean something only beside another one. */
const beside: Record<string, string> = { 'reminders steps.0.id': 'id' };

type Slot = { path: string; kind: string };
/** One body in which every id is one of `ids`. `slots` are the places where a record of somebody else can stand. */
function bodyFor(route: string, shape: Shape, ids: Ids, extra?: string) {
  const slots: Slot[] = [];
  const action = `${route} ${actionOf(shape)}`;
  const special = particular[action] ?? {};
  const group = oneOf[action] ?? [];
  const chosen = group.includes(extra ?? '') ? extra : group[0];
  const added = [extra, beside[`${route} ${extra}`]];
  const make = (part: Shape, name: string, path: string): unknown => {
    if ('const' in part) return part.const;
    const choices = part.anyOf ?? part.oneOf;
    const idLike = ({ type, format, pattern }: Shape) =>
      type === 'string' &&
      (format === 'uuid' ||
        (!!pattern && new RegExp(pattern).test(sample) && !new RegExp(pattern).test(sample.slice(1))));
    const all = choices ? choices.flatMap(each) : [part];
    const kind =
      path === 'template.id'
        ? 'template'
        : (kinds[`${route} ${path}`] ?? kinds[`${route} ${name}`] ?? kinds[name] ?? name);
    if (
      name === 'ref' ||
      ((all.some(idLike) || (people.has(name) && !path.startsWith('audience.') && !(name in special))) &&
        !free.has(name))
    ) {
      if (all.some((one) => one.type === 'object')) return make(all[0], name, path);
      slots.push({ path, kind });
      if (!ids[kind]) throw new Error(`${route} names a ${kind} (${name}), and the test has none`);
      if (all.some((one) => one.type === 'array')) return [ids[kind]];
      return ids[kind];
    }
    if (name in special) return special[name];
    if (free.has(name) && all.some(idLike)) return crypto.randomUUID();
    if (name in words && name !== 'fields') return words[name];
    if (choices) return make(all.find((one) => one.type !== 'null') ?? all[0], name, path);
    if (part.allOf) return Object.assign({}, ...part.allOf.map((one) => make(one, name, path)));
    if (part.enum) return part.enum[0];
    if (part.type === 'object') {
      const wanted = new Set(part.required ?? []);
      return Object.fromEntries(
        Object.entries(part.properties ?? {})
          .filter(([key]) =>
            path || !group.includes(key)
              ? wanted.has(key) ||
                added.some((one) => (one ? `${one}.`.startsWith(`${path && `${path}.`}${key}.`) : false)) ||
                (!path && key in special)
              : key === chosen,
          )
          .map(([key, value]) => [key, make(value, key, path ? `${path}.${key}` : key)])
          .filter(([, value]) => value !== undefined),
      );
    }
    if (part.type === 'array')
      return part.items &&
        (part.minItems || each(part.items).some((one) => idLike(one) || one.type === 'object'))
        ? [make(part.items, name, `${path}.0`)]
        : [];
    if (part.type === 'boolean') return true;
    if (part.type === 'integer' || part.type === 'number') return Math.max(1, part.minimum ?? 1);
    if (part.format === 'date') return day;
    if (part.format === 'date-time') return moment;
    if (part.format === 'uri') return 'https://example.test/help';
    return 'Bicycle bell'.padEnd(part.minLength ?? 0, '.');
  };
  return { body: make(shape, '', '') as Record<string, unknown>, slots };
}
const put = (body: object, path: string, value: unknown) => {
  const copy = structuredClone(body) as Record<string, unknown>;
  const keys = path.split('.');
  const last = keys.pop()!;
  let place = copy;
  for (const key of keys) place = place[key] as Record<string, unknown>;
  place[last] = Array.isArray(place[last]) ? [value] : value;
  return copy;
};
type Target = { action: string; body: object; slot?: Slot };
/** Every body of a route, once for each place in it where somebody else's record can stand. */
async function targeted(name: string, ids: Ids) {
  const route = name.split(' ')[1];
  const found: Target[] = [];
  for (const shape of await bodiesOf(route)) {
    const seen = new Set<string>();
    for (const extra of [undefined, ...optionalIn(shape)]) {
      const { body, slots } = bodyFor(route, shape, ids, extra);
      if (!slots.length && !extra) found.push({ action: actionOf(shape), body });
      for (const slot of slots) {
        if (seen.has(slot.path)) continue;
        seen.add(slot.path);
        found.push({ action: actionOf(shape), body, slot });
      }
    }
  }
  return found;
}

const own = (workspace: string, name: string, row: Record<string, unknown>) => {
  const all = { workspace_id: workspace, ...row };
  const keys = Object.keys(all);
  return asOwner(
    `insert into ${name} (${keys.join()}) values (${keys.map((_, at) => `$${at + 1}`).join()})`,
    Object.values(all),
  );
};
const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(60, 1)]);

/** One of everything about one customer. Every word that staff could read holds the mark. */
async function customerOf(home: Shop, by: User, mark: string, team?: string): Promise<Ids> {
  const id = () => crypto.randomUUID();
  const ids: Ids = {
    ...{
      mark,
      member: by.id,
      workspace: home.id,
      contact: id(),
      twin: id(),
      conversation: id(),
      message: id(),
    },
    ...{
      sent: id(),
      file: id(),
      draft: id(),
      review: id(),
      comment: id(),
      thread: id(),
      entry: id(),
      case: id(),
    },
    ...{ planned: id(), account: id(), identity: id(), merge: id() },
    ...{ writer: by.id, judged: id(), answered: id(), drawn: id(), unread: id(), agreement: id() },
    ...{ event: id(), decision: id(), call: id() },
  };
  const at = home.id;
  const [{ channel, integration, category, post, label, guide, rule }] = await home.query<Ids>(
    `select (select id from channels limit 1) channel,(select integration_id from channels limit 1) integration,
       (select id from case_categories order by position limit 1) category,(select id from comment_posts limit 1) post,(select id from labels limit 1) label,
       (select id from quality_guides limit 1) guide,(select rules->0->>'id' from quality_guides limit 1) rule`,
  );
  await own(at, 'contacts', { id: ids.contact, name: `${mark} customer` });
  await own(at, 'contacts', { id: ids.twin, name: `${mark} twin` });
  await own(at, 'contact_labels', { contact_id: ids.contact, label_id: label, applied_at: new Date() });
  const phone = `+4477009${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`;
  await own(at, 'contact_identities', {
    id: ids.identity,
    contact_id: ids.contact,
    kind: 'phone',
    value: phone,
  });
  // A second profile that proved the same number and has a chat of its own, so the two may be one person.
  await own(at, 'contact_identities', {
    ...{ id: id(), contact_id: ids.twin, kind: 'phone', value: phone, verified_at: new Date() },
  });
  await own(at, 'conversations', {
    ...{ id: id(), contact_id: ids.twin, channel: 'Demo inbox', assignee: by.id },
    ...{ team_id: team ?? null, assigned_at: new Date() },
  });
  await own(at, 'conversations', {
    ...{ id: ids.conversation, contact_id: ids.contact, channel: 'Demo inbox', assignee: by.id },
    ...{ team_id: team ?? null, assigned_at: new Date() },
  });
  await own(at, 'messages', {
    ...{
      id: ids.message,
      conversation_id: ids.conversation,
      direction: 'incoming',
      text: `${mark} question`,
    },
  });
  // A call this person took, so that the calls route has a customer to name.
  await own(at, 'calls', {
    ...{ id: ids.call, channel_id: channel, conversation_id: ids.conversation, provider_id: ids.call },
    ...{ direction: 'incoming', state: 'answered', person: by.id },
  });
  // Earlier replies, one for each list of what was checked: confirmed and answered, drawn, and read without a finding.
  const sentAt = new Date(Date.now() - 60_000);
  for (const [message, check] of [
    [ids.judged, { state: 'done' }],
    [ids.drawn, { state: 'drawn', drawn_at: new Date() }],
    [ids.unread, { state: 'done' }],
  ] as const) {
    await own(at, 'messages', {
      ...{ id: message, conversation_id: ids.conversation, direction: 'outgoing', text: `${mark} answer` },
      ...{ actor: by.id, created_at: sentAt },
    });
    await own(at, 'message_checks', {
      ...{ message_id: message, conversation_id: ids.conversation, staff_id: by.id, medium: 'text' },
      ...{ language: 'en', sent_at: sentAt, silent: false, ...check },
    });
  }
  await own(at, 'reviews', {
    ...{ id: ids.answered, message_id: ids.judged, conversation_id: ids.conversation, category: 'guide' },
    ...{ excerpt: `${mark} excerpt`, confidence: 'high', silent: false, found_by: 'person' },
    ...{ state: 'accepted', decided_by: by.id, decided_at: new Date() },
  });
  const about = { review_id: ids.answered, actor_id: by.id };
  await own(at, 'review_decisions', {
    ...{ ...about, decision: 'accepted', reason: `${mark} reason`, guide_id: guide, rule_id: rule },
    decided_at: sentAt,
  });
  await own(at, 'review_decisions', { ...about, decision: 'answered', reason: `${mark} reason` });
  await objectStore().put(`${at}/${ids.file}`, png, 'image/png');
  await own(at, 'attachments', {
    ...{ id: ids.file, conversation_id: ids.conversation, uploaded_by: by.id, name: `${mark}.png` },
    ...{ media_type: 'image/png', byte_count: png.length, ready_at: new Date(), message_id: ids.message },
  });
  const { id: opportunity } = await act(by, at, {
    ...{ action: 'opportunity', conversation: ids.conversation, name: `${mark} deal` },
  });
  const [{ id: product }] = await home.query<Ids>('select id from products order by sku limit 1');
  const quote = await act(by, at, { action: 'quote', opportunity, product });
  const { id: task } = await act(by, at, {
    ...{ action: 'followup', opportunity, due: '2040-01-01T10:00:00Z', note: `${mark} task` },
  });
  await own(at, 'ai_drafts', {
    ...{
      id: ids.draft,
      conversation_id: ids.conversation,
      asked_by: by.id,
      language: 'en',
      text: `${mark} draft`,
    },
  });
  await own(at, 'messages', {
    ...{ id: ids.sent, conversation_id: ids.conversation, direction: 'outgoing', text: `${mark} answer` },
    actor: by.id,
  });
  await own(at, 'message_checks', {
    ...{
      message_id: ids.sent,
      conversation_id: ids.conversation,
      staff_id: by.id,
      medium: 'text',
      language: 'en',
    },
    ...{ sent_at: new Date(), state: 'done', silent: false },
  });
  await own(at, 'reviews', {
    ...{ id: ids.review, message_id: ids.sent, conversation_id: ids.conversation, category: 'price' },
    ...{ excerpt: `${mark} excerpt`, confidence: 'high', silent: false, found_by: 'rule' },
  });
  await own(at, 'comment_threads', {
    ...{ id: ids.thread, post_id: post, root: ids.thread, assignee: by.id, team_id: team ?? null },
    ...{ last_at: new Date(), waiting_since: new Date() },
  });
  await own(at, 'comments', {
    ...{ id: ids.comment, thread_id: ids.thread, channel_id: channel, external_id: ids.comment },
    ...{
      author_name: `${mark} author`,
      text: `${mark} comment`,
      written_at: new Date(),
      changed_at: new Date(),
    },
  });
  await own(at, 'comment_actions', {
    ...{
      id: ids.entry,
      comment_id: ids.comment,
      kind: 'reply',
      text: `${mark} said`,
      actor: by.id,
      state: 'unsure',
    },
  });
  await own(at, 'customer_cases', {
    ...{ id: ids.case, category_id: category, conversation_id: ids.conversation, owner_id: by.id },
    ...{ due_at: new Date(), opened_by: by.id },
  });
  await own(at, 'outreach', {
    ...{
      id: ids.planned,
      workflow: 'manual',
      conversation_id: ids.conversation,
      send_key: ids.planned,
      anchor: 0,
    },
    ...{ text: `${mark} later`, due_at: '2040-01-01', first_due_at: '2040-01-01', created_by: by.id },
  });
  await own(at, 'customer_accounts', {
    ...{
      id: ids.account,
      integration_id: integration,
      contact_id: ids.contact,
      external_id: `${mark}-account`,
    },
    ...{ hint: `${mark} hint`, method: 'email', linked_by: by.id },
  });
  const [payment, claim, issue, change] = [id(), id(), id(), id()];
  await own(at, 'manual_payments', {
    ...{ id: payment, ref: quote.ref, method: 'cash', reference: `${mark}-cash`, paid_at: new Date() },
    ...{ recorded_by: by.id },
  });
  await own(at, 'payment_claims', { id: claim, ref: quote.ref, claimed_by: by.id });
  await own(at, 'sales_issues', {
    id: issue,
    kind: 'payment',
    subject: quote.ref,
    code: 'amount',
    ref: quote.ref,
  });
  await own(at, 'owner_changes', {
    ...{ id: change, ref: quote.ref, to_user: home.owner.id, reason: `${mark} reason` },
    requested_by: by.id,
  });
  // A sale that was paid, with the visit before it and what was decided and reported about it.
  await own(at, 'touches', {
    ...{
      conversation_id: ids.conversation,
      source: 'facebook',
      evidence: 'link',
      headline: `${mark} advert`,
    },
    occurred_at: sentAt,
  });
  const { id: won } = await act(by, at, {
    ...{ action: 'opportunity', conversation: ids.conversation, name: `${mark} deal` },
  });
  const bought = await act(by, at, { action: 'quote', opportunity: won, product });
  const { amount } = bought.offer as { amount: number };
  await asOwner('update orders set sent_at=now() where ref=$1', [bought.ref]);
  const paid = { ref: bought.ref, orderId: `order-${bought.ref}`, amount, currency: 'GBP' };
  expect(await home.event({ ...paid, event: 'payment' })).toBe('applied');
  // A payment ends what was agreed before it, so this comes after.
  await own(at, 'outreach', {
    ...{ id: ids.agreement, workflow: 'agreed', conversation_id: ids.conversation, send_key: ids.agreement },
    ...{
      anchor: 0,
      text: `${mark} later`,
      due_at: '2040-01-01',
      first_due_at: '2040-01-01',
      created_by: by.id,
    },
    ...{ purpose: `${mark} later`, agreed_message_id: ids.message, time_zone: 'UTC' },
  });
  await own(at, 'order_sources', {
    ...{ id: ids.decision, ref: bought.ref, choice: 'organic', reason: `${mark} reason`, decided_by: by.id },
  });
  await own(at, 'conversion_events', {
    ...{ id: ids.event, ref: bought.ref, name: 'Purchase', event_id: bought.ref, place: 'chat' },
    ...{ state: 'failed', reason: 'refused', occurred_at: new Date(), amount, currency: 'GBP' },
  });
  return {
    ...ids,
    ...{
      opportunity,
      product,
      quote: quote.id,
      ref: quote.ref,
      task,
      payment,
      claim,
      issue,
      ownerChange: change,
      won,
      paid: bought.ref,
    },
  };
}

/** Saves the report of this day, in which half of what each of these customers paid had already gone back. */
async function savedDay(home: Shop, customers: Ids[]) {
  const id = crypto.randomUUID();
  await asOwner('delete from report_snapshots where workspace_id=$1', [home.id]);
  const deals = customers.map(({ paid, conversation, writer }) => ({
    ...{ ref: paid, conversation, channel: 'Demo inbox', staff: writer, at: new Date().toISOString() },
    ...{ amount: 200, refunded: 100, currency: 'GBP' },
  }));
  await own(home.id, 'report_snapshots', {
    ...{ id, kind: 'day', local_day: today, time_zone: 'UTC' },
    ...{ starts_at: `${today}T00:00:00Z`, ends_at: `${today}T23:59:59Z`, totals: '{}' },
    config: JSON.stringify({ attendance: { shifts: false }, replies: {} }),
    rows: JSON.stringify([{ kind: 'work', waits: [], deals, hours: [] }]),
  });
  return id;
}

/** A business with one of everything that belongs to it, and one customer. */
async function business(mark: string) {
  const owner = await signedUp(`${mark} owner`);
  const home = await shop(owner, `${mark} business`);
  const helper = await signedUp(`${mark} rep`);
  await home.join(helper, 'agent');
  const at = home.id;
  const names = [
    ...[
      'integration',
      'channel',
      'team',
      'label',
      'field',
      'attribute',
      'subject',
      'category',
      'commentTopic',
    ],
    ...[
      'topic',
      'answer',
      'link',
      'reply',
      'view',
      'broadcast',
      'webhook',
      'delivery',
      'grant',
      'shift',
      'post',
    ],
    ...['correction', 'campaign', 'invoice', 'invitation', 'stage', 'signIn', 'template'],
    ...['adAccount', 'set', 'advert', 'birthday', 'reminder', 'step', 'rule', 'run', 'offer', 'linked'],
  ];
  const ids: Ids = Object.fromEntries(names.map((name) => [name, crypto.randomUUID()]));
  const now = new Date();
  await own(at, 'integrations', {
    id: ids.integration,
    kind: 'chatwoot',
    external_id: `account-${at}`,
    status: 'disconnected',
  });
  await own(at, 'channels', {
    id: ids.channel,
    integration_id: ids.integration,
    external_id: `inbox-${at}`,
    name: `${mark} inbox`,
  });
  await own(at, 'teams', { id: ids.team, name: `${mark} team` });
  await own(at, 'template_offers', {
    ...{ id: ids.offer, name: `${mark} setup`, offered_by: 'nobody' },
    content: JSON.stringify({ stages: [], replies: [], answers: [], reminders: [], views: [] }),
  });
  await own(at, 'labels', { id: ids.label, name: `${mark} label`, colour: '#1f6f8b' });
  await own(at, 'custom_fields', {
    id: ids.field,
    key: 'marked',
    label_en: `${mark} field`,
    label_ar: `${mark} field`,
    type: 'text',
    position: 50,
  });
  await own(at, 'product_attributes', {
    ...{
      id: ids.attribute,
      key: 'marked',
      label_en: `${mark} feature`,
      label_ar: `${mark} feature`,
      type: 'text',
      position: 50,
    },
  });
  await own(at, 'subjects', { id: ids.subject, name: `${mark} subject` });
  await own(at, 'case_categories', {
    id: ids.category,
    name_en: `${mark} kind`,
    name_ar: `${mark} kind`,
    position: 0,
  });
  await own(at, 'comment_topics', {
    ...{
      id: ids.commentTopic,
      name: `${mark} remark`,
      words: ['price'],
      text_en: `${mark} words`,
      created_by: owner.id,
    },
  });
  await own(at, 'comment_posts', {
    ...{
      id: ids.post,
      channel_id: ids.channel,
      platform: 'facebook',
      external_id: ids.post,
      excerpt: `${mark} post`,
    },
  });
  await own(at, 'agent_topics', {
    id: ids.topic,
    name_en: `${mark} topic`,
    name_ar: `${mark} topic`,
    about: `${mark} about`,
  });
  await own(at, 'linked_accounts', {
    ...{ id: ids.linked, provider: 'kilo', credential_kind: 'api_key', label: 'Gateway account' },
    ...{ secret: 'none', connected_by: owner.id },
  });
  await own(at, 'approved_answers', {
    ...{ id: crypto.randomUUID(), answer_id: ids.answer, version: 1, kind: 'faq', title: `${mark} title` },
    ...{ body: `${mark} body`, approved_by: owner.id },
  });
  await own(at, 'approved_links', {
    ...{ id: crypto.randomUUID(), link_id: ids.link, version: 1, purpose: 'other', title: `${mark} link` },
    ...{
      url: 'https://example.test/',
      language: 'both',
      valid_from: now,
      approved_by: owner.id,
      approved_at: now,
    },
  });
  await own(at, 'saved_replies', {
    id: ids.reply,
    title: `${mark} reply`,
    body: `${mark} reply`,
    language: 'en',
  });
  await own(at, 'saved_views', { id: ids.view, owner_id: owner.id, name: `${mark} view`, filters: '{}' });
  await own(at, 'sales_stages', {
    ...{
      id: ids.stage,
      kind: 'Interested',
      name_en: `${mark} stage`,
      name_ar: `${mark} stage`,
      position: 90,
    },
  });
  await own(at, 'webhook_endpoints', {
    ...{ id: ids.webhook, url: `https://${mark.toLowerCase()}.example.test/hook`, events: ['order.changed'] },
    ...{ sealed: 'none', created_by: owner.id },
  });
  await own(at, 'webhook_deliveries', {
    id: ids.delivery,
    endpoint_id: ids.webhook,
    event: 'order.changed',
    state: 'failed',
  });
  await own(at, 'support_grants', {
    ...{
      id: ids.grant,
      operator_id: 'nobody',
      operator_name: `${mark} helper`,
      reason: `${mark} asked for help`,
      hours: 1,
    },
  });
  await own(at, 'shifts', {
    id: ids.shift,
    user_id: owner.id,
    started_at: moment,
    ended_at: '2026-01-01T09:00:00Z',
  });
  await own(at, 'attendance_corrections', {
    ...{ id: ids.correction, shift_id: ids.shift, requested_by: owner.id, reason: `${mark} late` },
    ...{ before: '{}', after: '{}' },
  });
  await own(at, 'campaigns', { id: ids.campaign, family: 'facebook', name: `${mark} advert` });
  await own(at, 'ad_accounts', {
    ...{ id: ids.adAccount, account: '7654321', name: `${mark} account`, currency: 'GBP', time_zone: 'UTC' },
    ...{ secret: 'none', from_day: today, changed_by: owner.id },
  });
  const unit = { campaign_id: ids.campaign, family: 'facebook' };
  await own(at, 'ad_units', { ...unit, id: ids.set, level: 'set', name: `${mark} set` });
  await own(at, 'ad_units', {
    ...{ ...unit, id: ids.advert, level: 'ad', parent_id: ids.set, name: `${mark} picture` },
  });
  await own(at, 'ad_spend', {
    ...{ campaign_id: ids.campaign, adset_id: ids.set, ad_id: ids.advert, day: today, currency: 'GBP' },
    ...{ amount: 100, updated_by: owner.id },
  });
  await own(at, 'conversion_settings', { dataset: '7654321', secret: 'none', changed_by: owner.id });
  await own(at, 'quality_guides', {
    ...{ version: 1, published_by: owner.id },
    rules: JSON.stringify([{ id: ids.rule, title: `${mark} rule`, body: `${mark} rule` }]),
  });
  await own(at, 'custom_fields', {
    ...{ id: ids.birthday, key: 'birthday', label_en: `${mark} day`, label_ar: `${mark} day` },
    ...{ type: 'date', position: 51 },
  });
  await own(at, 'reminder_rules', {
    ...{ id: ids.reminder, name: `${mark} reminder`, trigger: 'date', field_id: ids.birthday },
    updated_by: owner.id,
  });
  await own(at, 'reminder_steps', {
    ...{ id: ids.step, rule_id: ids.reminder, days: 0, at: '09:00', acts: 'task' },
    ...{ text_en: `${mark} words`, text_ar: `${mark} words` },
  });
  await own(at, 'message_invoices', {
    ...{
      id: ids.invoice,
      month: '2026-01-01',
      currency: 'GBP',
      reference: `${mark} invoice`,
      added_by: owner.id,
    },
  });
  await own(at, 'message_templates', {
    ...{
      id: ids.template,
      channel_id: ids.channel,
      name: `${mark}_words`,
      language: 'en',
      category: 'MARKETING',
    },
    ...{ status: 'APPROVED', body: `${mark} template`, usable: true },
  });
  const audience = { language: 'any', labels: [], interests: [], fields: [], countries: [], stages: [] };
  await own(at, 'broadcasts', {
    ...{
      id: ids.broadcast,
      name: `${mark} broadcast`,
      text_en: `${mark} news`,
      created_by: owner.id,
      per_minute: 30,
    },
    audience: JSON.stringify({
      ...audience,
      bought: 'any',
      product: null,
      wroteWithin: null,
      silentFor: null,
    }),
  });
  await act(owner, at, { action: 'invite', email: `${mark}-${at}@example.test`, role: 'agent' });
  [{ id: ids.invitation }] = await home.query<Ids>(
    "select id from invitations where email not like '%-rep-%' limit 1",
  );
  const [{ id: product }] = await home.query<Ids>('select id from products order by sku limit 1');
  await uploadImage(
    new Request(origin, {
      method: 'POST',
      headers: {
        'x-details': encodeURIComponent(JSON.stringify({ caption: `${mark} picture`, products: [product] })),
      },
      body: new Uint8Array(png),
    }),
    owner.id,
    at,
  );
  [{ image: ids.image, id: ids.picture }] = await home.query<Ids>(
    'select asset_id image,id from media_assets limit 1',
  );
  await act(owner, at, {
    action: 'attendance-policy',
    policy: { shifts: true, idleMinutes: 5, silenceMinutes: 5, longestHours: 12 },
  });
  await own(at, 'agent_test_runs', {
    ...{ id: ids.run, asked_by: owner.id, cases: '[]', finished_at: now },
    versions: JSON.stringify(await scoped('', at, versionsNow)),
  });
  await own(at, 'agent_test_results', {
    ...{ run_id: ids.run, slot: 1, play: '[]', critical: true, verdict: 'wrong', note: `${mark} note` },
  });
  const develop = (data: object) => developers(owner.id, at, developerAction.parse(data));
  const { secret } = (await develop({
    ...{ action: 'new-key', name: `${mark} key`, days: null },
    scopes: ['contacts:read', 'conversations:read', 'opportunities:read', 'orders:read', 'catalogue:write'],
  })) as { secret: string };
  [{ id: ids.key }] = await home.query<Ids>('select id from api_keys limit 1');
  const made = await actExports(owner.id, at, {
    action: 'request',
    kind: 'customers',
    filters: { grain: 'day' },
    fullContacts: false,
  });
  ids.export = made.id;
  await runJobs({ 'export.build': buildExport });
  const all: Ids = { ...ids, ...(await customerOf(home, owner, mark)), member: helper.id };
  all.snapshot = await savedDay(home, [all]);
  return { ...home, helper, secret, mark, ids: all };
}
type Business = Awaited<ReturnType<typeof business>>;

/** Everything a business has, as one text for each table. */
async function contentsOf(workspace: string, except: string[] = []) {
  const parts = tenantTables
    .filter((name) => !except.includes(name))
    .map(
      (name) =>
        `select '${name}' name,coalesce(string_agg(t::text,E'\\n' order by t::text),'') held
         from ${name} t where ${name === 'workspaces' ? 'id' : 'workspace_id'}=$1`,
    );
  const { rows } = (await asOwner(parts.join(' union all '), [workspace])) as {
    rows: { name: string; held: string }[];
  };
  return Object.fromEntries(rows.map(({ name, held }) => [name, held]));
}
const rested = () => asOwner('delete from request_limits');
/** Gives a business a website for as long as one route is tried. Any other route would call it for its prices. */
const withSite = (name: string, workspace: string) =>
  asOwner("update integrations set endpoint=$2 where workspace_id=$1 and kind='commerce'", [
    workspace,
    name === 'POST accounts' ? 'https://shop.example.test' : null,
  ]);
/** The secrets of a customer or a business that stand in an answer, apart from those that stood in the question. */
const leaked = (answer: string, ids: Ids, question: string) =>
  Object.entries(ids)
    .filter(([name, value]) => name !== 'member' && !question.includes(value) && answer.includes(value))
    .map(([name]) => name);

test('PH-W7 · the table above names every route of the app and nothing else', () => {
  expect([...routes.keys()].sort()).toEqual(Object.keys(table).sort());
});

const asked = (name: string) =>
  (name === 'GET reports/[view]' ? Object.keys(reportViews) : table[name][1]?.ask) ?? [''];
/** Where a question goes: the address with its ids, and what stands behind the question mark. */
const placeOf = (name: string, ask: string, ids: Ids): Question => {
  const [view, rest = ''] = name === 'GET reports/[view]' ? ask.split('?') : ['', ask];
  const at = view ? { view } : (table[name][1]?.at ?? {});
  return {
    at: Object.fromEntries(Object.entries(at).map(([key, value]) => [key, fill(value, ids)])),
    ask: fill(rest, ids),
  };
};
const guarded = (guard: Guard) => Object.keys(table).filter((name) => table[name][0] === guard);
const reads = guarded('business').filter((name) => name.startsWith('GET '));
const writes = guarded('business').filter((name) => !name.startsWith('GET '));
const without = (ids: Ids, names: string[]) =>
  Object.fromEntries(Object.entries(ids).filter(([name]) => !names.includes(name)));

const narrowed: Record<string, string>[] = [
  { team: '{team}' },
  { staff: '{writer}' },
  { product: '{product}' },
  { campaign: '{campaign}' },
];
/** What each kind of file can be asked for with the id of a record, one id at a time. */
const filesOf: Record<ReportKind, Record<string, string>[]> = {
  sales: narrowed,
  customers: [{ team: '{team}' }, { label: '{label}' }],
  staff: narrowed,
  overview: narrowed,
  campaigns: narrowed,
  stalled: narrowed,
  losses: narrowed,
  records: narrowed.map((one) => ({ ...one, measure: 'orders' })),
  deals: [{ owner: '{writer}' }, { product: '{product}' }, { q: '{paid}' }],
  summary: [{ person: '{writer}' }],
  ...{ targets: [{}], attendance: [{}], costs: [{}], results: [{}], saved: [{}] },
};
const fileAsks = (ids: Ids) =>
  reportKinds.flatMap((kind) =>
    filesOf[kind].map((filters) => ({
      kind,
      filters: Object.fromEntries(Object.entries(filters).map(([key, value]) => [key, fill(value, ids)])),
    })),
  );
/** The words of a file, or nothing where it was refused or could not be made. */
async function wordsOf(by: User, workspace: string, asked: object) {
  await rested();
  const { id } = await actExports(by.id, workspace, exportAction.parse(asked)).catch((error) => {
    if (error instanceof ClientError) return { id: '' };
    throw error;
  });
  if (!id) return '';
  while (await runJobs({ 'export.build': buildExport }));
  const file = await openExport(by.id, workspace, id).catch((error) => {
    if (error instanceof ClientError) return null;
    throw error;
  });
  if (!file) return '';
  const bytes = Buffer.from(file.bytes);
  return /zip|xlsx/.test(file.name) ? Object.values(unzip(bytes)).join('\n') : bytes.toString('utf8');
}
/** Routes whose body no shared check describes, because it is a file or belongs to the route alone. */
const byHand: Record<string, (ids: Ids) => Question[]> = {
  'POST outreach': (ids) => [{ body: { action: 'pause', target: `channel:${ids.channel}`, on: true } }],
  'POST attachments': (ids) => [
    {
      body: png,
      headers: { 'x-conversation': ids.conversation, 'x-file-name': 'a.png', 'content-type': 'image/png' },
    },
  ],
  'POST attachments/[id]': () => [
    { body: { action: 'grant' } },
    { body: { action: 'download', token: 'none' } },
  ],
  'POST branding/logo': () => [{ body: png, headers: { 'content-type': 'image/png' } }],
  'POST conversations/[id]/presence': () => [{ body: { replying: false } }, { body: { left: true } }],
  'POST exports': (ids) => fileAsks(ids).map((one) => ({ body: { action: 'request', ...one } })),
  'POST exports/[id]': () => [{}],
  'POST library/attach': (ids) => [{ body: { conversation: ids.conversation, image: ids.image } }],
  'POST library/pictures': (ids) => [
    {
      body: png,
      headers: {
        'x-details': encodeURIComponent(JSON.stringify({ caption: 'A bell', products: [ids.product] })),
      },
    },
  ],
};
type Attack = Question & { what: string };
/** All that somebody can send to this route, with nothing but the ids of one business. */
async function sendsOf(name: string, ids: Ids): Promise<(Attack & { slot?: Slot })[]> {
  return [
    ...(byHand[name]?.(ids) ?? []).map((question, at) => ({ ...question, what: `by hand ${at + 1}` })),
    ...(await targeted(name, ids)).map(({ action, body, slot }) => ({
      ...{ what: `${action}${slot ? ` ${slot.path}` : ''}`, body, slot },
    })),
  ];
}
/**
 * The same with one id at a time taken from `theirs` and the rest left as they are, so that a check of the one record
 * cannot hide that another was never looked at.
 */
async function attacksOf(name: string, mine: Ids, theirs: Ids, wanted = (_kind: string) => true) {
  const [ask] = asked(name);
  const found: Attack[] = [];
  const inAddress = Object.values({ ...table[name][1]?.at, ask }).some((text) => text.includes('{'));
  const sends = await sendsOf(name, mine);
  if (inAddress)
    for (const { slot: _, ...send } of sends)
      found.push({ ...send, ...placeOf(name, ask, theirs), what: `${send.what} in the address` });
  if (byHand[name] && !inAddress)
    for (const key of [
      ...['conversation', 'image', 'product', 'channel'],
      ...['team', 'label', 'campaign', 'writer', 'paid'],
    ].filter(wanted))
      for (const send of byHand[name]({ ...mine, [key]: theirs[key] }))
        if (
          JSON.stringify([send.headers, send.body instanceof Uint8Array ? '' : send.body]).includes(
            theirs[key],
          )
        )
          found.push({ ...send, what: `with their ${key}` });
  for (const { slot, body, what } of sends)
    if (slot && wanted(slot.kind))
      found.push({
        ...placeOf(name, ask, mine),
        what,
        body: put(body as object, slot.path, theirs[slot.kind]),
      });
  return found;
}

/**
 * What a route answers when it is not a plain "not here" or "not for you". Each says nothing about the record: it is
 * the same answer as for one that is hidden, settled or not there at all.
 */
const otherwise: Record<string, string> = {
  // Pausing or refreshing an account that this business does not have is answered like having none.
  'POST ai/linked pause id': '409 aiNotConnected',
  'POST ai/linked refresh id': '409 aiNotConnected',
  // A run that is over or not there can be judged no more, and stopping one changes nothing.
  'POST ai/tests judge run': '409 agentTestOver',
  'POST ai/tests mark run': '409 agentTestOver',
  'POST ai/tests stop run': '200',
  // Not the newest decision about this order, whatever else it may be.
  'POST attribution automatic seen': '409 sourceChanged',
  'POST attribution campaign seen': '409 sourceChanged',
  'POST attribution organic seen': '409 sourceChanged',
  'POST attribution unknown seen': '409 sourceChanged',
  'POST broadcasts preview audience.product': '200',
  'POST broadcasts preview audience.stages.0': '200',
  'POST broadcasts save audience.product': '409 broadcastChanged',
  'POST broadcasts save audience.stages.0': '409 broadcastChanged',
  'POST broadcasts test contact': '409 noChatHere',
  // Another business's call is not there to be taken, and passing on or ending it does nothing.
  'POST calls answer id': '409 callTaken',
  'POST calls ask conversation': '409 callSetup',
  'POST calls call conversation': '409 callSetup',
  'POST calls end id': '200',
  'POST calls handover id': '409 callTaken',
  'POST calls handover member': '409 cannotHold',
  'POST calls pass id': '200',
  'POST cases open category': '409 categoryHidden',
  'POST cases update category': '409 categoryHidden',
  // Another business's line is not one this business has.
  'POST channels channel-calls id': '409 callSetup',
  'POST channels renew-page channel': '409 signInOff',
  'POST channels sign-in-whatsapp channel': '409 signInOff',
  'POST comments private draft': '200',
  'POST comments reply draft': '200',
  'POST comments/topics save product': '409 topicProduct',
  'POST contacts/[id] remove-identity id': '409 verifiedIdentity',
  'POST contacts/[id]/matches undo merge': '409 mergeGone',
  'POST conversations/[id]/presence by hand 2 in the address': '200',
  // The file is made as the person who asked. What it then holds has a test of its own below.
  'POST exports with their campaign': '200',
  'POST exports with their label': '200',
  'POST exports with their paid': '200',
  'POST exports with their product': '200',
  'POST exports with their team': '200',
  'POST exports with their writer': '200',
  'POST library/attach with their image': '409 imageOver',
  'POST live/seen  messages.0.id': '200',
  'POST outreach preview-agreed template.id': '409 templateUnavailable',
  'POST outreach preview-message template.id': '409 templateUnavailable',
  'POST product-attributes change field': '409 fieldChanged',
  'POST product-attributes cover field': '409 fieldChanged',
  'POST product-attributes create field': '409 fieldChanged',
  // An id that the guide does not hold is replaced by a new one, as for a rule that was just written.
  'POST quality publish rules.0.id': '200',
  // A preview of a rule that is not here is a preview of a new one, and saves nothing.
  'POST reminders preview field': '409 reminderField',
  'POST reminders preview id': '200',
  'POST reminders preview steps.0.id': '200',
  'POST reminders save field': '409 reminderField',
  'POST reminders save steps.0.id': '409 changed',
  'POST sales ask-owner to': '409 ownerNotPaid',
  'POST sales resolve issue': '409 closed',
  'POST sales resolve opportunity': '409 closed',
  'POST sales review-payment payment': '409 closed',
  // A saved list keeps what it is to look for. The inbox looks in its own business alone and finds nothing.
  'POST saved-views save filters.label': '200',
  'POST saved-views save filters.owner': '200',
  'POST saved-views save filters.product': '200',
  'POST saved-views save filters.stage': '200',
  'POST stages order stages.0': '409 stagesChanged',
  // An offer that is not this business's is answered like one that was already decided.
  'POST starter dismiss offer': '409 changed',
  'POST starter take offer': '409 changed',
  'POST support approve grant': '409 supportClosed',
  'POST support decline grant': '409 supportClosed',
  'POST support end grant': '409 supportClosed',
  // Whoever replaces an agreement names the one that stands in their own chat, and any other is out of date.
  'POST workspace agree-followup replaces': '409 agreedExists',
  'POST workspace agree-followup template.id': '409 templateUnavailable',
  'POST workspace assign owner': '409 alreadyTaken',
  'POST workspace plan-message template.id': '409 templateUnavailable',
  'POST workspace quote account': '200',
  'POST workspace read-notices conversation': '200',
  'POST workspace reply draft': '409 changed',
  'POST workspace reply files.0': '409 fileUnavailable',
  'POST workspace reply lastMessage': '409 changed',
  'POST workspace reply mentions': '200',
  'POST workspace reply offers.0': '409 invalidQuote',
  'POST workspace stage product': '200',
  'POST workspace stage stage': '409 stageHidden',
  'POST workspace take from': '200',
  'POST workspace transfer-ownership member': '422 nameDiffers',
};
const said = ({ status, code }: { status: number; code?: string }) => `${status}${code ? ` ${code}` : ''}`;
const refused = (answer: { status: number; code?: string }) =>
  ['403 denied', '403 downloadExpired', '404 missing'].includes(said(answer));

test('PH-W7 · nobody reads another business through any route', async () => {
  test.setTimeout(300_000);
  const [a, b] = [await business('Amber'), await business('Cobalt')];
  const wrong: string[] = [];
  for (const name of reads) {
    let named = false;
    const shows = table[name][1]?.shows;
    for (const ask of asked(name)) {
      const place = placeOf(name, ask, a.ids);
      const own = await call(name, { by: a.owner, in: a.id, ...place });
      if (own.status !== 200) wrong.push(`${name} ${ask} answers its own owner ${said(own)}`);
      const names = own.text.includes(a.mark);
      named ||= names;
      const expected = name === 'GET reports/[view]' ? reportViews[ask] : shows === 'each' || names;
      if (names !== expected) wrong.push(`${name} ${ask} ${names ? 'names' : 'names nothing of'} its owner`);
      const stranger = await call(name, { in: a.id, ...place });
      if (stranger.status !== 401) wrong.push(`${name} ${ask} answers somebody unknown ${said(stranger)}`);
      const into = await call(name, { by: b.owner, in: a.id, ...place });
      if (!refused(into)) wrong.push(`${name} ${ask} answers the owner of another business ${said(into)}`);
      const from = await call(name, { by: b.owner, in: b.id, ...place });
      if (from.status !== 200 && !refused(from)) wrong.push(`${name} ${ask} in their own ${said(from)}`);
      for (const answer of [into, from]) {
        const shown = leaked(answer.text, a.ids, JSON.stringify(place));
        if (shown.length) wrong.push(`${name} ${ask} shows ${shown}`);
      }
    }
    if (named !== !!shows) wrong.push(`${name} ${named ? 'does' : 'does not'} name the customer`);
  }
  expect(wrong).toEqual([]);
});

test('PH-W7 · whatever shows a customer by name leaves a line about who looked', async () => {
  test.setTimeout(300_000);
  const home = await business('Amber');
  const lines = async () =>
    (await home.query<{ kind: string; subject: string }>('select kind,subject from record_views')).length;
  // The words that `customerOf` puts into what belongs to one customer.
  const personal = new RegExp(
    `${home.mark} (customer|twin|question|answer|draft|said|hint|excerpt|task|later|deal)`,
  );
  const silent: string[] = [];
  for (const name of reads)
    for (const ask of asked(name)) {
      await asOwner('delete from record_views where workspace_id=$1', [home.id]);
      const { text } = await call(name, { by: home.owner, in: home.id, ...placeOf(name, ask, home.ids) });
      if (personal.test(text) && !(await lines())) silent.push(`${name} ${ask}`.trim());
    }
  // A preview changes nothing and shows what it found, so it is a read that was sent as a question.
  let previews = 0;
  for (const name of writes)
    for (const { what, slot: _, ...send } of await sendsOf(name, home.ids)) {
      if (!what.startsWith('preview')) continue;
      await rested();
      await asOwner('delete from record_views where workspace_id=$1', [home.id]);
      const { text } = await call(name, { by: home.owner, in: home.id, ...send });
      if (!personal.test(text)) continue;
      previews++;
      if (!(await lines())) silent.push(`${name} ${what}`);
    }
  expect(previews).toBeGreaterThan(0);
  // The list of who looked is noted in the log of the business, so that it does not fill itself.
  expect(silent).toEqual(['GET views customer={contact}']);
});

test('PH-W7 · nobody changes another business through any route, whichever id is sent', async () => {
  test.setTimeout(300_000);
  const [a, b] = [await business('Amber'), await business('Cobalt')];
  // A refusal is written into the log of the business that was tried, which is what its owner wants.
  const before = await contentsOf(a.id, ['tenant_audit']);
  const wrong: string[] = [];
  const answers: Record<string, string> = {};
  /** These are about a business that is still to come, or another one that invited this person. */
  const elsewhere = ['POST workspace create', 'POST workspace join', 'POST workspace join invitation'];
  for (const name of writes) {
    await withSite(name, b.id);
    let turned = 0;
    for (const { what, slot, ...send } of await sendsOf(name, a.ids)) {
      await rested();
      if (elsewhere.includes(`${name} ${what}`)) continue;
      const place = placeOf(name, asked(name)[0], a.ids);
      const stranger = await call(name, { in: a.id, ...place, ...send });
      if (stranger.status !== 401) wrong.push(`${name} ${what} answers somebody unknown ${said(stranger)}`);
      const into = await call(name, { by: b.owner, in: a.id, ...place, ...send });
      if (refused(into)) turned++;
      // A body that names no record may be too plain to get as far as the question of whose business it is.
      else if (slot || into.status !== 400)
        wrong.push(`${name} ${what} answers the owner of another business ${said(into)}`);
      const shown = leaked(into.text, a.ids, JSON.stringify([place, send]));
      if (shown.length) wrong.push(`${name} ${what} shows ${shown}`);
    }
    if (!turned) wrong.push(`${name} turned nobody away`);
    // A saved list is answered with the lists saved before it, so the ids that this person sent earlier come back too.
    let kept = '';
    for (const { what, ...attack } of await attacksOf(name, b.ids, a.ids)) {
      await rested();
      const from = await call(name, { by: b.owner, in: b.id, ...attack });
      if (!refused(from)) answers[`${name} ${what}`] = said(from);
      if (name === 'POST saved-views') kept += JSON.stringify(attack);
      const shown = leaked(from.text, a.ids, kept || JSON.stringify(attack));
      if (shown.length) wrong.push(`${name} ${what} shows ${shown}`);
    }
    const after = await contentsOf(a.id, ['tenant_audit']);
    for (const [held, rows] of Object.entries(after))
      if (rows !== before[held]) wrong.push(`${name} changed ${held}`);
  }
  expect(wrong).toEqual([]);
  expect(answers).toEqual(otherwise);
});

/** What only somebody who may open the chat may reach. Everything else belongs to the whole business. */
const ofOneChat = new Set([
  ...[
    'contact',
    'twin',
    'conversation',
    'message',
    'sent',
    'file',
    'draft',
    'review',
    'comment',
    'thread',
    'entry',
  ],
  ...[
    'case',
    'planned',
    'account',
    'identity',
    'opportunity',
    'quote',
    'ref',
    'task',
    'payment',
    'claim',
    'issue',
  ],
  ...[
    'ownerChange',
    'won',
    'paid',
    'judged',
    'answered',
    'drawn',
    'unread',
    'agreement',
    'event',
    'decision',
    'call',
  ],
]);

test('PH-W7 · a supervisor and a rep reach nothing of another team through any route', async () => {
  test.setTimeout(300_000);
  const home = await business('Amber');
  const [lead, rep, other] = [
    await signedUp('North lead'),
    await signedUp('North rep'),
    await signedUp('South rep'),
  ];
  await home.join(lead, 'manager');
  for (const one of [rep, other]) await home.join(one, 'agent');
  const team = async (name: string, members: User[]) =>
    (await act(home.owner, home.id, { action: 'team', name, members: members.map(({ id }) => id) }))
      .id as string;
  const [north, south] = [await team('North', [lead, rep]), await team('South', [other])];
  await act(home.owner, home.id, { action: 'member', member: lead.id, scope: 'teams' });
  await asOwner('update workspaces set auto_assign=false where id=$1', [home.id]);
  const shared = { ...home.ids, mark: 'nothing', team: north };
  const mine: Ids = { ...shared, ...(await customerOf(home, rep, 'Northern', north)) };
  const all: Ids = { ...shared, team: south, ...(await customerOf(home, other, 'Southern', south)) };
  mine.snapshot = all.snapshot = await savedDay(home, [mine, all]);
  const theirs = Object.fromEntries(
    Object.entries(all).filter(([name]) => ofOneChat.has(name) || name === 'mark'),
  );
  const wrong: string[] = [];
  const answers: Record<string, string> = {};
  // Only what the refusals and the looking itself write down may be new.
  const noted = ['tenant_audit', 'record_views', 'conversation_presence', 'memberships', 'activity_spans'];
  let before = await contentsOf(home.id, noted);
  for (const [who, by] of [
    ['lead', lead],
    ['rep', rep],
  ] as const) {
    for (const name of reads)
      for (const ask of asked(name)) {
        const place = placeOf(name, ask, all);
        const answer = await call(name, { by, in: home.id, ...place });
        const shown = leaked(answer.text, theirs, JSON.stringify(place));
        if (shown.length) wrong.push(`${name} ${ask} shows a ${who} ${shown}`);
      }
    const own = await call('GET contacts', { by, in: home.id });
    expect(own.text).toContain('Northern customer');
    for (const name of writes) {
      await withSite(name, home.id);
      for (const { what, ...attack } of await attacksOf(name, mine, all, (kind) => ofOneChat.has(kind))) {
        // An address that names a thing of the whole business says nothing about a chat.
        if (
          / in the address$/.test(what) &&
          !Object.values(theirs).some((id) => JSON.stringify(attack).includes(id))
        )
          continue;
        await rested();
        const answer = await call(name, { by, in: home.id, ...attack });
        if (!refused(answer)) answers[`${who} ${name} ${what}`] = said(answer);
        const shown = leaked(answer.text, theirs, JSON.stringify(attack));
        if (shown.length) wrong.push(`${name} ${what} shows a ${who} ${shown}`);
      }
      const after = await contentsOf(home.id, noted);
      for (const [held, rows] of Object.entries(after)) {
        const was = new Set(before[held].split('\n'));
        const now = new Set(rows.split('\n'));
        const touched = [...was]
          .filter((row) => !now.has(row))
          .concat([...now].filter((row) => !was.has(row)));
        // What this person asked a file for stands in their own request.
        const ownAsk = (row: string) => name === 'POST exports' && held === 'exports' && row.includes(by.id);
        for (const row of touched.filter((row) => !ownAsk(row)))
          if (Object.values(theirs).some((id) => row.includes(id)))
            wrong.push(`${who} ${name} changed ${held}`);
      }
      before = after;
    }
  }
  expect(wrong).toEqual([]);
  expect(answers).toEqual({
    'lead POST comments private draft': '409 commentOwned',
    'lead POST comments reply draft': '409 commentOwned',
    'lead POST exports with their paid': '200',
    'lead POST outreach preview-agreed message': '409 ownedByOther',
    'lead POST outreach preview-agreed opportunity': '409 ownedByOther',
    'lead POST outreach preview-agreed ref': '409 ownedByOther',
    'lead POST outreach preview-message opportunity': '409 ownedByOther',
    'lead POST outreach preview-message ref': '409 ownedByOther',
    'lead POST workspace agree-followup message': '409 ownedByOther',
    'lead POST workspace agree-followup opportunity': '409 ownedByOther',
    'lead POST workspace agree-followup ref': '409 ownedByOther',
    'lead POST workspace agree-followup replaces': '409 ownedByOther',
    'lead POST workspace plan-message opportunity': '409 ownedByOther',
    'lead POST workspace plan-message ref': '409 ownedByOther',
    'lead POST workspace reply draft': '409 ownedByOther',
    'lead POST workspace reply files.0': '409 ownedByOther',
    'lead POST workspace reply lastMessage': '409 ownedByOther',
    'lead POST workspace reply offers.0': '409 ownedByOther',
    // A draft of another chat is not taken: the reply goes out as this person's own words.
    'rep POST comments private draft': '200',
    'rep POST comments reply draft': '200',
    'rep POST workspace agree-followup replaces': '409 agreedExists',
    'rep POST workspace reply draft': '200',
    'rep POST workspace reply files.0': '409 fileUnavailable',
    'rep POST workspace reply lastMessage': '409 changed',
    'rep POST workspace reply offers.0': '409 invalidQuote',
    ...Object.fromEntries(
      Object.entries({
        'POST contacts/[id] remove-identity id': '409 verifiedIdentity',
        'POST conversations/[id]/presence by hand 2 in the address': '200',
        'POST calls answer id': '409 callTaken',
        'POST calls ask conversation': '409 callSetup',
        'POST calls call conversation': '409 callSetup',
        'POST calls end id': '200',
        'POST calls handover id': '409 callTaken',
        'POST calls pass id': '200',
        'POST live/seen  messages.0.id': '200',
        'POST workspace quote account': '200',
        'POST workspace read-notices conversation': '200',
      }).flatMap(([key, value]) => ['lead', 'rep'].map((who) => [`${who} ${key}`, value])),
    ),
    ...Object.fromEntries(
      ['automatic', 'campaign', 'organic', 'unknown'].map((choice) => [
        `lead POST attribution ${choice} seen`,
        '409 sourceChanged',
      ]),
    ),
    'lead POST sales resolve issue': '409 closed',
    'lead POST sales resolve opportunity': '409 closed',
  });
});

test('PH-W7 · the routes for one person, the operators, a program and a provider turn strangers away', async () => {
  test.setTimeout(300_000);
  const [a, b] = [await business('Amber'), await business('Cobalt')];
  const before = await contentsOf(a.id);
  const wrong: string[] = [];
  const quiet = (name: string, { text }: { text: string }, asking: unknown) => {
    const shown = leaked(text, a.ids, JSON.stringify(asking));
    if (shown.length) wrong.push(`${name} shows ${shown}`);
  };
  for (const name of guarded('person')) {
    const none = await call(name, { in: a.id });
    if (none.status !== 401) wrong.push(`${name} answers somebody unknown ${said(none)}`);
    if (name.startsWith('GET')) quiet(name, await call(name, { by: b.owner, in: a.id }), '');
  }
  // Records of the platform itself, which no business holds.
  const unknown = Object.fromEntries(
    ['job', 'term', 'reset', 'approval', 'id', 'business', 'businessId', 'executorId', 'companies'].map(
      (name) => [name, crypto.randomUUID()],
    ),
  );
  for (const name of guarded('operator')) {
    await rested();
    const sends = name.startsWith('GET') ? [{ what: '' }] : await sendsOf(name, { ...a.ids, ...unknown });
    for (const { what, ...send } of sends.length ? sends : [{ what: 'a file', body: png }])
      for (const [by, status] of [
        [undefined, 401],
        [b.owner, 404],
        [a.owner, 404],
      ] as const) {
        const answer = await call(name, { by, ...send });
        if (answer.status !== status) wrong.push(`${name} ${what} answers ${said(answer)}`);
        quiet(`${name} ${what}`, answer, send);
      }
  }
  const bearer = (key: string) => ({ headers: { authorization: `Bearer ${key}` } });
  for (const [collection, id] of [
    ['contacts', a.ids.contact],
    ['conversations', a.ids.conversation],
    ['opportunities', a.ids.opportunity],
    ['orders', a.ids.ref],
  ]) {
    const list = { at: { name: collection } };
    const one = { at: { name: collection, id } };
    for (const name of ['GET v1/[name]', 'GET v1/[name]/[id]'])
      for (const headers of [{}, bearer('none')])
        if ((await call(name, { ...one, ...headers })).status !== 401) wrong.push(`${name} needs no key`);
    expect((await call('GET v1/[name]', { ...list, ...bearer(a.secret) })).text, collection).toContain(id);
    expect((await call('GET v1/[name]/[id]', { ...one, ...bearer(a.secret) })).status, collection).toBe(200);
    quiet(`every one of ${collection}`, await call('GET v1/[name]', { ...list, ...bearer(b.secret) }), '');
    // Naming the other business changes nothing: a key belongs to the business that made it.
    const named = { ...one, in: a.id, headers: { ...bearer(b.secret).headers } };
    expect(await call('GET v1/[name]/[id]', named), collection).toMatchObject({ status: 404 });
  }
  const item = { sku: 'BELL-1', name: 'Bell', price: 100 };
  expect(
    (await call('PUT v1/[name]/[id]', { at: { name: 'catalogue', id: 'BELL-1' }, body: item })).status,
  ).toBe(401);
  for (const name of guarded('signed')) {
    const place = placeOf(name, '', a.ids);
    for (const body of [
      {},
      { event: 'message_created', workspace: a.id, ref: a.ids.ref, id: a.ids.message },
    ]) {
      const answer = await call(name, { ...place, body: name.startsWith('GET') ? undefined : body });
      if (answer.status < 400) wrong.push(`${name} takes what nobody signed: ${said(answer)}`);
      quiet(name, answer, [place, body]);
    }
  }
  for (const name of guarded('public')) {
    const sends = name.startsWith('GET')
      ? [{}]
      : [{ body: {} }, { body: { action: 'read', token: a.ids.invitation } }];
    for (const send of sends)
      quiet(name, await call(name, { ...placeOf(name, '', a.ids), ...send }), [table[name], send]);
  }
  expect(wrong).toEqual([]);
  // The programs above looked at their own business, and that is all there is to see.
  const after = await contentsOf(a.id);
  const looked = ['record_views', 'api_keys', 'tenant_audit'];
  expect(without(after, looked)).toEqual(without(before, looked));
});

test('PH-W7 · no file holds anything of another business or team, whichever record it is asked about', async () => {
  test.setTimeout(300_000);
  const [a, b] = [await business('Amber'), await business('Cobalt')];
  const [lead, rep, other] = [await signedUp('Lead'), await signedUp('Rep'), await signedUp('Colleague')];
  await a.join(lead, 'manager');
  for (const one of [rep, other]) await a.join(one, 'agent');
  const team = async (name: string, members: User[]) =>
    (await act(a.owner, a.id, { action: 'team', name, members: members.map(({ id }) => id) })).id as string;
  const [north, south] = [await team('North', [lead, rep]), await team('South', [other])];
  await act(a.owner, a.id, { action: 'member', member: lead.id, scope: 'teams' });
  const mine: Ids = { ...a.ids, team: north, ...(await customerOf(a, rep, 'Northern', north)) };
  const theirs: Ids = { ...a.ids, team: south, ...(await customerOf(a, other, 'Southern', south)) };
  await savedDay(a, [mine, theirs]);
  await asOwner(
    "update memberships set permissions=array['export_data'] where workspace_id=$1 and user_id=$2",
    [a.id, rep.id],
  );
  for (const by of [lead, rep])
    expect(await wordsOf(by, a.id, { action: 'request', kind: 'customers' })).toContain('Northern customer');

  const wrong: string[] = [];
  const found = new Set<string>();
  for (const { kind, filters } of fileAsks(theirs)) {
    const what = `${kind} ${Object.keys(filters)}`;
    for (const format of ['csv', 'xlsx', 'page']) {
      const asked = { action: 'request', kind, filters, format };
      if (/Southern|Colleague/.test(await wordsOf(a.owner, a.id, asked))) found.add(kind);
      // A rep knows the names of all colleagues, and a team's supervisor those of their own teams.
      for (const [who, by, hidden] of [
        ['lead', lead, /Southern|Colleague/],
        ['rep', rep, /Southern/],
      ] as const)
        if (hidden.test(await wordsOf(by, a.id, asked))) wrong.push(`${who} ${what} ${format}`);
    }
  }
  for (const { kind, filters } of fileAsks(a.ids))
    for (const format of ['csv', 'xlsx', 'page'])
      if (
        /Amber|Northern|Southern/.test(
          await wordsOf(b.owner, b.id, { action: 'request', kind, filters, format }),
        )
      )
        wrong.push(`another owner ${kind} ${Object.keys(filters)} ${format}`);
  expect(wrong).toEqual([]);
  // What messages cost names no customer and no colleague. Every other file showed its owner the one asked about.
  expect(reportKinds.filter((kind) => !found.has(kind))).toEqual(['costs']);
  const whole = await wordsOf(b.owner, b.id, { action: 'business' });
  expect(whole).toContain('Cobalt customer');
  expect(whole).not.toMatch(/Amber|Northern|Southern/);
});

test('PH-W7 · no job of one business touches another, whatever it is told to work on', async () => {
  test.setTimeout(300_000);
  const [a, b] = [await business('Amber'), await business('Cobalt')];
  const before = await contentsOf(a.id);
  const subjects = [...new Set(Object.values(a.ids)), a.owner.id, `${a.ids.key} ${a.ids.conversation}`];
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const [kind, work] of Object.entries(handlers))
      for (const subject of subjects) {
        const job = { workspace_id: b.id, id: crypto.randomUUID(), kind, subject, attempts: 1 };
        await work(job).catch(() => {});
      }
  } finally {
    console.error = quiet;
  }
  expect(await contentsOf(a.id)).toEqual(before);
  // What the jobs left behind for later stays with the business they ran for, and holds nothing of the other.
  const { jobs, notifications, messages, exports } = await contentsOf(b.id);
  for (const secret of [a.mark, a.ids.contact, a.ids.conversation])
    expect([notifications, messages, exports].join().includes(secret), secret).toBe(false);
  expect(jobs.includes(a.id)).toBe(false);
  const stored = await scoped('', b.id, (tx) =>
    tx.query('select 1 from contacts where id=$1', [a.ids.contact]),
  );
  expect(stored.rows).toEqual([]);
});

test('PH-W7 · notices and phones tell a person about the business and the chats that are theirs, and no others', async () => {
  const push = await fakePush();
  const keys = generateVAPIDKeys();
  process.env.CRM_VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.CRM_VAPID_PRIVATE_KEY = keys.privateKey;
  try {
    const [a, b] = [await business('Amber'), await business('Cobalt')];
    const both = await signedUp('Works at both');
    for (const home of [a, b]) {
      await home.join(both, 'agent');
      await asOwner('update workspaces set names_in_notices=true,auto_assign=false where id=$1', [home.id]);
    }
    const chats = { a: await customerOf(a, both, 'Amberly'), b: await customerOf(b, both, 'Cobaltic') };
    for (const [home, { conversation, sent }] of [
      [a, chats.a],
      [b, chats.b],
    ] as const)
      await own(home.id, 'notifications', {
        ...{ user_id: both.id, kind: 'mention', conversation_id: conversation, message_id: sent },
      });
    const notices = async (home: Business) => {
      const { text } = await call('GET workspace', { by: both, in: home.id });
      return JSON.stringify(JSON.parse(text).notices);
    };
    expect(await notices(a)).toContain('Amberly customer');
    expect(await notices(a)).not.toContain('Cobaltic');
    expect(await notices(b)).toContain('Cobaltic customer');
    expect(await notices(b)).not.toContain('Amberly');

    const address = push.phone('their phone');
    expect(
      await call('POST devices', { by: both, in: a.id, body: { action: 'on', address, locale: 'en' } }),
    ).toMatchObject({ status: 200 });
    const { rows } = (await asOwner('select id from push_devices where user_id=$1', [both.id])) as {
      rows: Ids[];
    };
    const ring = (home: Business, conversation: string) =>
      handlers['push.send']({
        ...{ workspace_id: home.id, id: crypto.randomUUID(), kind: 'push.send', attempts: 1 },
        subject: `${rows[0].id} ${conversation}`,
      });
    await ring(a, chats.b.conversation);
    await ring(b, chats.a.conversation);
    expect(push.arrived).toEqual([]);
    await ring(a, chats.a.conversation);
    expect(push.on('their phone').map(({ title }) => title)).toEqual(['Amberly customer']);

    // The chat goes to another team. What was waiting to be told about it is not told any more.
    const other = await signedUp('Another rep');
    await a.join(other, 'agent');
    const { id: team } = await act(a.owner, a.id, { action: 'team', name: 'South', members: [other.id] });
    await asOwner('update conversations set assignee=$2,team_id=$3 where id=$1', [
      chats.a.conversation,
      other.id,
      team,
    ]);
    expect(await notices(a)).toBe('[]');
    await ring(a, chats.a.conversation);
    expect(push.arrived).toHaveLength(1);
    expect(push.faults).toEqual([]);
  } finally {
    delete process.env.CRM_VAPID_PUBLIC_KEY;
    delete process.env.CRM_VAPID_PRIVATE_KEY;
    await push.close();
  }
});
