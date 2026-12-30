import { createHmac } from 'node:crypto';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { type AddressInfo, createServer as mailServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { fakeChatwoot } from './fake-chatwoot';
import { asOwner, operator, person, takesTurns, type User } from './people';
import { type LegalKind, legalText } from '../app/legal-text';
import { catchUp } from '../src/catch-up';
import { channelAction, channelSettings } from '../src/channel-settings';
import { receiveChatwoot } from '../src/chatwoot-webhook';
import { businessData, dataAction } from '../src/closure';
import { conversationConsent } from '../src/consent';
import { database, origin, scoped } from '../src/db';
import { credentialsFor } from '../src/integrations';
import { runJobs } from '../src/jobs';
import { sendDigest } from '../src/mail';
import { confirmMeta, receiveMeta, webhookToken } from '../src/meta-events';
import { removalNotices, requestStatus, takeMetaRequest } from '../src/meta-access';
import { decide } from '../src/outreach-policy';
import { outreachSettings, outreachSettingsAction } from '../src/outreach-settings';
import { blankPages, missingFrom } from '../src/pages-fields';
import { erasuresNoted, settleRestored } from '../src/recover';
import { operatorPages, pagesAction, publicPages } from '../src/service-pages';
import { leave, leaveLinks, leaveView } from '../src/unsubscribe';
import { handlers } from '../src/worker';
import { actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);

const appSecret = 'local-only-app-secret';
const platformToken = 'meta-review-platform-token';
let server: Awaited<ReturnType<typeof fakeChatwoot>>;
/** What Meta says about a key: whose it is, or that the app is gone. */
const keys = new Map<string, object>();
const asked: { path: string; token: string }[] = [];
let metaDown = false;
/** Something that happens here while Meta is still thinking. */
let meanwhile = async () => {};
const meta = createServer(async (request, response) => {
  request.resume();
  await meanwhile();
  const url = new URL(request.url!, 'http://local');
  asked.push({ path: url.pathname, token: request.headers.authorization ?? '' });
  if (metaDown) return void response.writeHead(503).end();
  const data = keys.get(url.searchParams.get('input_token') ?? '');
  response.writeHead(data ? 200 : 400, { 'content-type': 'application/json' });
  response.end(JSON.stringify(data ? { data } : { error: { code: 100 } }));
});
const settings: Record<string, string> = {};

test.beforeAll(async () => {
  server = await fakeChatwoot(platformToken);
  await new Promise<void>((resolve) => meta.listen(0, '127.0.0.1', resolve));
  Object.assign(settings, {
    CRM_CHATWOOT_URL: server.url,
    CRM_CHATWOOT_PLATFORM_TOKEN: platformToken,
    CRM_META_GRAPH_URL: `http://127.0.0.1:${(meta.address() as AddressInfo).port}`,
    CRM_META_APP_ID: '1234567890',
    CRM_META_CONFIG_ID: '9876543210',
    CRM_META_APP_SECRET: appSecret,
    CRM_LOCAL_AUTH_MAIL_DIR:
      process.env.CRM_LOCAL_AUTH_MAIL_DIR || (await mkdtemp(join(tmpdir(), 'crm-meta-'))),
  });
  Object.assign(process.env, settings);
});
test.afterAll(async () => {
  for (const name of Object.keys(settings)) delete process.env[name];
  await server.close();
  meta.close();
});

const work = async () => {
  for (let round = 0; round < 4; round++) await runJobs(handlers, 64);
};
const query = async <T>(workspace: string, sql: string, args: unknown[] = []) =>
  (await scoped('', workspace, (tx) => tx.query<T>(sql, args))).rows;
const mails = async (purpose: string, to: string) => {
  const folder = process.env.CRM_LOCAL_AUTH_MAIL_DIR!;
  const all = await Promise.all(
    (await readdir(folder)).map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))),
  );
  return all.filter((mail) => mail.purpose === purpose && mail.to === to);
};
const digits = (length = 12) =>
  Array.from({ length }, (_, at) => Math.floor(Math.random() * (at ? 10 : 9)) + (at ? 0 : 1)).join('');

async function shop(name: string) {
  const owner = await person(`${name} owner`);
  const { id: workspace } = (await actWorkspace(owner, '', {
    action: 'create',
    name,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  })) as { id: string };
  // Other specs share the queue, so one of them can hold this job for a moment.
  await expect
    .poll(async () => {
      await work();
      return (await query(workspace, "select 1 from integrations where kind='chatwoot'")).length;
    })
    .toBe(1);
  const act = (action: object) => channelSettings(owner.id, workspace, channelAction.parse(action));
  const live = async () => (await channelSettings(owner.id, workspace)).channels;
  const [{ external_id }] = await query<{ external_id: string }>(
    workspace,
    "select external_id from integrations where kind='chatwoot'",
  );
  const account = Number(external_id);
  const catchUpNow = () => catchUp({ workspace_id: workspace } as never);
  /** Signs a number in, the way an owner does it with Meta's own window. */
  const signIn = async (
    who: string,
    waba = digits(),
    phone = `+2011${digits(8)}`,
    renews: string | null = null,
  ) => {
    const code = `code-${crypto.randomUUID()}`;
    server.signIns.set(code, phone);
    keys.set(`key-from-${code}`, { is_valid: true, app_id: '1234567890', user_id: who });
    await act({
      action: 'sign-in-whatsapp',
      code,
      businessAccountId: waba,
      phoneNumberId: digits(9),
      phoneApp: false,
      channel: renews,
      number: { use: 'unused' },
    });
    if (!renews) await work();
    const channel = (await live()).find(({ address }) => address === phone)!;
    return { channel: channel.id, phone, waba, key: `key-from-${code}` };
  };
  const inbox = (phone: string) => server.items.inboxes.find(({ phone_number }) => phone_number === phone);
  return { owner, workspace, act, live, account, signIn, inbox, catchUpNow };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** Meta signs the encoded words themselves, and joins the two with a dot. */
function signed(payload: object | string, secret = appSecret) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const words = Buffer.from(text).toString('base64url');
  return `${createHmac('sha256', secret).update(words).digest('base64url')}.${words}`;
}
const about = (who: string, at = Date.now()) => ({
  algorithm: 'HMAC-SHA256',
  issued_at: Math.floor(at / 1000),
  user_id: who,
});
const sent = (value: string, type = 'application/x-www-form-urlencoded') =>
  new Request('http://127.0.0.1/api/meta', {
    method: 'POST',
    headers: { 'content-type': type },
    body: new URLSearchParams({ signed_request: value }).toString(),
  });
const removed = (value: string) => takeMetaRequest('permission', sent(value));
const erased = async (value: string) =>
  (await takeMetaRequest('deletion', sent(value))) as { url: string; confirmation_code: string };
const grant = async (at: Shop, channel: string) =>
  (
    await query<Record<string, string | null>>(
      at.workspace,
      'select account,person,ended_how,request,cleared_at from meta_grants where channel_id=$1',
      [channel],
    )
  )[0];

const facts = {
  company: { en: 'Harbour Bicycles Ltd', ar: 'شركة هاربور للدراجات المحدودة' },
  address: { en: '1 Harbour Road, Bristol, United Kingdom', ar: '1 طريق هاربور، بريستول، المملكة المتحدة' },
  email: 'privacy@harbour.example.test',
  officer: '',
  law: { en: 'England and Wales', ar: 'إنجلترا وويلز' },
  hosting: { en: 'Germany', ar: 'ألمانيا' },
  suppliers: { en: 'A hosting company in Germany', ar: 'شركة استضافة في ألمانيا' },
  backupDays: 30,
  privacyExtra: { en: '', ar: '' },
  termsExtra: { en: '', ar: '' },
};
const save = (who: User, details: object, show: boolean) =>
  operatorPages(who, pagesAction.parse({ action: 'save', details, show }));

test('PH-W8 · the public pages stay shut until every fact is there, and shut again when asked', async () => {
  const staff = await operator('Pages operator');
  await asOwner('delete from service_pages');
  expect(await publicPages()).toBeNull();
  const first = await operatorPages(staff);
  expect(first).toMatchObject({ shown: false, details: blankPages });
  expect(first.missing).toEqual([
    'company.en',
    'company.ar',
    'address.en',
    'address.ar',
    'email',
    'law.en',
    'law.ar',
    'hosting.en',
    'hosting.ar',
    'suppliers.en',
    'suppliers.ar',
    'backupDays',
  ]);

  // Half the facts can wait as a draft, and nobody outside sees them.
  const half = { ...facts, law: { en: 'England and Wales', ar: '  ' } };
  await expect(save(staff, half, true)).rejects.toMatchObject({ status: 409, code: 'pagesHalfEmpty' });
  expect((await save(staff, half, false)).missing).toEqual(['law.ar']);
  expect(await publicPages()).toBeNull();

  expect(await save(staff, facts, true)).toMatchObject({ shown: true, missing: [] });
  expect(await publicPages()).toMatchObject({ details: { company: facts.company, backupDays: 30 } });
  // Pages on show cannot lose a fact. They can be taken down.
  await expect(save(staff, half, true)).rejects.toMatchObject({ code: 'pagesHalfEmpty' });
  expect(await publicPages()).not.toBeNull();
  await save(staff, half, false);
  expect(await publicPages()).toBeNull();

  // The date on a page is the day its words changed, not the day someone pressed the button again.
  const dayOf = async (details: object) => (await save(staff, details, true)).changed_at;
  const written = await dayOf(facts);
  expect(await dayOf(facts)).toEqual(written);
  expect(await dayOf({ ...facts, backupDays: 14 })).not.toEqual(written);
  // The longest facts the form takes fit, whatever they are written in.
  const longest = Object.fromEntries(
    Object.entries({ company: 200, address: 300, law: 200, hosting: 300, suppliers: 2000 }).map(
      ([name, most]) => [name, { en: '車'.repeat(most), ar: '車'.repeat(most) }],
    ),
  );
  const extra = { en: '車'.repeat(5000), ar: '車'.repeat(5000) };
  await save(staff, { ...facts, ...longest, privacyExtra: extra, termsExtra: extra }, false);
  await save(staff, half, false);

  // Even a row that was shown by some other way is not served half empty.
  await asOwner('update service_pages set shown=true');
  expect(await publicPages()).toBeNull();
  await asOwner("update service_pages set details='{}'");
  expect(await publicPages()).toBeNull();
  expect(missingFrom(facts)).toEqual([]);
  await asOwner('delete from service_pages');
});

test('PH-W8 · only an operator reads or writes what the public pages are made from', async () => {
  const [stranger, staff] = [await person('Pages stranger'), await operator('Pages second')];
  await save(staff, facts, false);
  await expect(operatorPages(stranger)).rejects.toMatchObject({ status: 403 });
  await expect(save(stranger, facts, true)).rejects.toMatchObject({ status: 403 });
  expect(await publicPages()).toBeNull();
  for (const wrong of [
    { ...facts, email: 'not an address' },
    { ...facts, backupDays: -1 },
    { ...facts, company: { en: 'x'.repeat(201), ar: 'x' } },
    { ...facts, secret: 'x' },
  ])
    expect(pagesAction.safeParse({ action: 'save', details: wrong, show: false }).success).toBe(false);
  await asOwner('delete from service_pages');
});

test('PH-W8 · removing the app at Meta disconnects the channel, tells the owner and keeps the history', async () => {
  const [at, other] = [await shop('Removal shop'), await shop('Other shop')];
  const [who, neighbour] = [digits(), digits()];
  const [mine, theirs] = [await at.signIn(who), await other.signIn(neighbour)];
  expect(await grant(at, mine.channel)).toMatchObject({ account: mine.waba, person: who, ended_how: null });
  const chat = server.chat(at.account, at.inbox(mine.phone)!.id, { id: 71, name: 'Mona Adel' });
  server.addMessage(chat, { content: 'Do you repair brakes?' });
  await at.catchUpNow();

  expect(await removed(signed(about(who)))).toEqual({ status: 'received' });
  expect((await at.live()).filter(({ kind }) => kind === 'whatsapp')).toEqual([]);
  expect(at.inbox(mine.phone)).toBeDefined();
  await work();
  // The message server lets go of the number, so its key is gone too, and it can be connected again.
  expect(at.inbox(mine.phone)).toBeUndefined();
  expect(await grant(at, mine.channel)).toMatchObject({
    person: null,
    ended_how: 'permission',
    cleared_at: expect.anything(),
  });
  expect(
    await query(at.workspace, "select text from messages where text='Do you repair brakes?'"),
  ).toHaveLength(1);
  expect(
    await query(at.workspace, "select actor,subject from tenant_audit where action='channel.access-removed'"),
  ).toEqual([{ actor: 'system', subject: mine.channel }]);
  const [mail, ...more] = await mails('channel-removed', at.owner.email);
  expect(more).toEqual([]);
  expect(mail.url).toBe(`${origin}/settings/channels`);
  expect(mail.text).toContain('Removal shop');

  // Each owner reads the notice for themselves.
  const second = await person('Removal partner');
  await asOwner("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'owner','Partner')", [
    at.workspace,
    second.id,
  ]);
  const notices = async (who: User) => (await readWorkspace(who.id, at.workspace)).removals!;
  const [notice] = await notices(at.owner);
  expect(notice).toMatchObject({
    id: mine.channel,
    how: 'permission',
    address: mine.phone,
    kind: 'whatsapp',
  });
  await actWorkspace(at.owner, at.workspace, { action: 'read-removal', channel: mine.channel });
  expect(await notices(at.owner)).toEqual([]);
  expect(await notices(second)).toHaveLength(1);
  await expect(
    actWorkspace(at.owner, at.workspace, { action: 'read-removal', channel: mine.channel }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    actWorkspace(other.owner, other.workspace, { action: 'read-removal', channel: mine.channel }),
  ).rejects.toMatchObject({ status: 404 });

  expect((await other.live()).find(({ id }) => id === theirs.channel)?.state).toBe('connected');
  const again = await at.signIn(who, mine.waba, mine.phone);
  expect(again.channel).not.toBe(mine.channel);
});

test('PH-W8 · a deletion request gets a code, and its status says only what has happened', async () => {
  const at = await shop('Deletion shop');
  const who = digits();
  const [one, two] = [await at.signIn(who), await at.signIn(who)];
  const answer = await erased(signed(about(who)));
  expect(answer.confirmation_code).toMatch(/^[a-f0-9]{20}$/);
  expect(answer.url).toBe(`${origin}/data-deletion/${answer.confirmation_code}`);
  expect(await requestStatus(answer.confirmation_code)).toMatchObject({
    kind: 'deletion',
    held: 2,
    waiting: 2,
    done_at: null,
  });
  await work();
  expect(await requestStatus(answer.confirmation_code)).toMatchObject({
    held: 2,
    waiting: 0,
    done_at: expect.anything(),
  });
  const kept = JSON.stringify([await grant(at, one.channel), await grant(at, two.channel)]);
  expect(kept).not.toContain(who);
  const everything = await asOwner('select * from meta_requests where code=$1', [answer.confirmation_code]);
  expect(JSON.stringify(everything.rows)).not.toContain(who);
  expect((await removalsOf(at)).map(({ how }) => how)).toEqual(['deletion', 'deletion']);

  // Someone this service never met still gets a true answer.
  const nobody = await erased(signed(about(digits())));
  expect(await requestStatus(nobody.confirmation_code)).toMatchObject({ held: 0, waiting: 0 });
  expect(await requestStatus('0'.repeat(20))).toBeNull();
  expect(await requestStatus('not-a-code')).toBeNull();
});
const removalsOf = (at: Shop) =>
  scoped(at.owner.id, at.workspace, (tx) => removalNotices(tx, at.workspace, at.owner.id));

test('PH-W8 · a request that Meta did not sign is refused, and nothing changes', async () => {
  const at = await shop('Forged shop');
  const who = digits();
  const { channel } = await at.signIn(who);
  const good = signed(about(who));
  const [seal, words] = good.split('.');
  const swapped = Buffer.from(JSON.stringify(about(digits()))).toString('base64url');
  for (const [name, value] of Object.entries({
    'another secret': signed(about(who), 'someone-elses-app-secret'),
    'altered words': `${seal}.${swapped}`,
    'no signature': `.${words}`,
    'one part': words,
    'another method': signed({ ...about(who), algorithm: 'none' }),
    'no person': signed({ algorithm: 'HMAC-SHA256', issued_at: 1 }),
    'not json': signed('hello'),
    empty: '',
  }))
    await expect(removed(value), name).rejects.toMatchObject({ status: 401 });
  await expect(takeMetaRequest('deletion', sent('x'.repeat(40_000)))).rejects.toMatchObject({ status: 413 });
  await expect(
    takeMetaRequest('deletion', new Request('http://127.0.0.1/api/meta', { method: 'POST' })),
  ).rejects.toMatchObject({ status: 400 });

  delete process.env.CRM_META_APP_SECRET;
  try {
    // Without a secret there is nothing to check a signature with, so nobody gets in, not even with an empty one.
    for (const value of [good, signed(about(who), '')])
      await expect(removed(value)).rejects.toMatchObject({ status: 503 });
  } finally {
    process.env.CRM_META_APP_SECRET = appSecret;
  }
  expect((await at.live()).some(({ id }) => id === channel)).toBe(true);
});

test('PH-W8 · a repeated or late request leaves a newer connection alone', async () => {
  const at = await shop('Repeat shop');
  const who = digits();
  await at.signIn(who);
  const request = signed(about(who));
  const first = await erased(request);
  await work();
  const later = await at.signIn(who);
  await asOwner("update meta_grants set opened_at=now()+interval '10 minutes' where channel_id=$1", [
    later.channel,
  ]);
  expect((await erased(request)).confirmation_code).toBe(first.confirmation_code);
  // Meta may hold a message back for hours. What it speaks about is what was connected then.
  await removed(signed(about(who, Date.now() - 3_600_000)));
  expect((await at.live()).some(({ id }) => id === later.channel)).toBe(true);
  expect(await requestStatus(first.confirmation_code)).toMatchObject({ held: 1, waiting: 0 });
  await removed(signed(about(who, Date.now() + 3_600_000)));
  expect((await at.live()).some(({ id }) => id === later.channel)).toBe(true);
});

test('PH-W8 · news about a key that was renewed since leaves the renewed channel alone', async () => {
  const at = await shop('Renewal shop');
  const who = digits();
  const { channel, phone, waba } = await at.signIn(who);
  await asOwner("update channels set connected_at=now()-interval '3 days' where id=$1", [channel]);
  await asOwner("update meta_grants set opened_at=now()-interval '3 days' where channel_id=$1", [channel]);
  await at.signIn(who, waba, phone, channel);
  await work();
  const anHourAgo = Date.now() - 3_600_000;
  await removed(signed(about(who, anHourAgo)));
  await delivered(event({ event: 'PARTNER_REMOVED', waba_info: { waba_id: waba } }, waba, anHourAgo / 1000));
  await work();
  expect((await at.live()).some(({ id }) => id === channel)).toBe(true);

  // Meta answers about the old key while the owner signs in again.
  const held = at.inbox(phone)!.provider_config!.api_key as string;
  keys.set(held, { is_valid: false, app_id: '1234567890', error: { code: 190, subcode: 458 } });
  await asOwner('update meta_grants set checked_at=null where channel_id=$1', [channel]);
  await at.catchUpNow();
  let renewed = false;
  meanwhile = async () => {
    if (renewed) return;
    renewed = true;
    await at.signIn(who, waba, phone, channel);
  };
  try {
    await work();
  } finally {
    meanwhile = async () => {};
  }
  await work();
  expect(renewed).toBe(true);
  expect((await at.live()).some(({ id }) => id === channel)).toBe(true);
  expect(await grant(at, channel)).toMatchObject({ person: who, ended_how: null });
});

test('PH-W8 · the keys are looked at daily and whenever Meta names a stranger, so a quiet removal is noticed', async () => {
  const at = await shop('Quiet shop');
  const who = digits();
  const { channel, key, phone } = await at.signIn(who);
  const checks = () => asked.filter(({ path }) => path.endsWith('/debug_token')).length;

  // A minute later nobody asks again. A day later somebody does.
  let before = checks();
  await at.catchUpNow();
  await work();
  expect(checks()).toBe(before);
  const aDayOn = () =>
    asOwner("update meta_grants set checked_at=now()-interval '25 hours' where channel_id=$1", [channel]);
  await aDayOn();
  await at.catchUpNow();
  await work();
  expect(checks()).toBe(before + 1);

  // Meta being unreachable, or a key that only ran out, is no removal.
  metaDown = true;
  await aDayOn();
  await at.catchUpNow();
  await work();
  metaDown = false;
  await query(at.workspace, "delete from jobs where kind='meta.check'");
  for (const answer of [
    { is_valid: false, app_id: '1234567890', error: { code: 190, subcode: 463 } },
    { is_valid: false, error: { code: 190 } },
    { is_valid: true, app_id: '555555' },
  ]) {
    keys.set(key, answer);
    await aDayOn();
    await at.catchUpNow();
    await work();
    expect((await at.live()).some(({ id }) => id === channel)).toBe(true);
  }

  // Meta may name someone nobody here knows. Then every connection is looked at.
  keys.set(key, { is_valid: false, app_id: '1234567890', error: { code: 190, subcode: 458 } });
  before = checks();
  await removed(signed(about(digits())));
  await work();
  expect(checks()).toBeGreaterThan(before);
  expect((await at.live()).some(({ id }) => id === channel)).toBe(false);
  expect(at.inbox(phone)).toBeUndefined();
  expect(await grant(at, channel)).toMatchObject({ ended_how: 'permission' });
  expect(asked.every(({ token }) => !token.includes('key-from-'))).toBe(true);
});

test('PH-W8 · only what this service opened at Meta counts, and removing it here ends it too', async () => {
  const at = await shop('Own app shop');
  await at.act({
    action: 'connect-whatsapp',
    name: 'Own app',
    phone: `+2010${digits(8)}`,
    phoneNumberId: digits(9),
    businessAccountId: digits(),
    token: 'synthetic-provider-token',
    appSecret: 'a1b2c3d4'.repeat(4),
    number: { use: 'unused' },
  });
  await at.catchUpNow();
  expect(await query(at.workspace, 'select 1 from meta_grants')).toEqual([]);

  const who = digits();
  const { channel } = await at.signIn(who);
  await at.act({ action: 'remove-channel', id: channel });
  await work();
  expect(await grant(at, channel)).toMatchObject({ ended_how: 'owner', person: null });
  expect(await removalsOf(at)).toEqual([]);
  expect(await mails('channel-removed', at.owner.email)).toEqual([]);
  const { confirmation_code } = await erased(signed(about(who)));
  expect(await requestStatus(confirmation_code)).toMatchObject({ held: 0 });
});

test('PH-W8 · a business that is closing still answers a deletion request truthfully', async () => {
  const at = await shop('Closing shop');
  const who = digits();
  const { channel, phone } = await at.signIn(who);
  await businessData(at.owner.id, at.workspace, dataAction.parse({ action: 'close', name: 'Closing shop' }));
  const { confirmation_code } = await erased(signed(about(who)));
  expect(await requestStatus(confirmation_code)).toMatchObject({ held: 1, waiting: 1 });
  await work();
  expect(at.inbox(phone)).toBeUndefined();
  expect(await requestStatus(confirmation_code)).toMatchObject({ held: 1, waiting: 0 });
  expect(await grant(at, channel)).toMatchObject({ person: null });
  expect(await mails('channel-removed', at.owner.email)).toEqual([]);

  // Once the business is erased, nothing about the account is left. The code still gets an answer.
  await asOwner(
    "update workspace_closures set requested_at=now()-interval '31 days',erase_at=now()-interval '1 day' where workspace_id=$1",
    [at.workspace],
  );
  await asOwner("update jobs set run_at=now() where workspace_id=$1 and kind='workspace.erase'", [
    at.workspace,
  ]);
  await work();
  expect((await asOwner('select 1 from workspaces where id=$1', [at.workspace])).rows).toEqual([]);
  expect((await asOwner('select 1 from meta_grants where channel_id=$1', [channel])).rows).toEqual([]);
  expect(await requestStatus(confirmation_code)).toMatchObject({ held: 0, waiting: 0 });
});

const event = (value: object, id: string, time = Math.floor(Date.now() / 1000)) =>
  JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id, time, changes: [{ field: 'account_update', value }] }],
  });
const delivered = (body: string, secret = appSecret) =>
  receiveMeta(
    new Request('http://127.0.0.1/api/webhooks/meta', {
      method: 'POST',
      body,
      headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` },
    }),
  );

test('PH-W8 · WhatsApp says itself when a business lets go of the app or closes the account', async () => {
  const at = await shop('Webhook shop');
  const [a, b, c, d] = [
    await at.signIn(digits()),
    await at.signIn(digits()),
    await at.signIn(digits()),
    await at.signIn(digits()),
  ];
  const left = async () => (await at.live()).filter(({ kind }) => kind === 'whatsapp').map(({ id }) => id);

  await expect(delivered(event({ event: 'PARTNER_REMOVED' }, a.waba), 'wrong')).rejects.toMatchObject({
    status: 401,
  });
  await expect(
    receiveMeta(new Request('http://127.0.0.1/x', { method: 'POST', body: '{}' })),
  ).rejects.toMatchObject({ status: 401 });
  // News that is no removal, and removals of some other app or from before this connection, change nothing.
  await delivered(event({ event: 'VERIFIED_ACCOUNT' }, a.waba));
  await delivered(JSON.stringify({ object: 'page', entry: [{ id: '1', messaging: [{}] }] }));
  await delivered(
    event(
      { event: 'PARTNER_APP_UNINSTALLED', waba_info: { waba_id: a.waba, partner_app_id: '99999' } },
      a.waba,
    ),
  );
  await delivered(
    event({ event: 'PARTNER_REMOVED', waba_info: { waba_id: a.waba } }, a.waba, Date.now() / 1000 - 7200),
  );
  expect(await left()).toHaveLength(4);

  // The entry can carry another number than the account it is about.
  await delivered(event({ event: 'PARTNER_REMOVED', waba_info: { waba_id: a.waba } }, digits()));
  await delivered(
    event(
      { event: 'PARTNER_APP_UNINSTALLED', waba_info: { waba_id: b.waba, partner_app_id: '1234567890' } },
      b.waba,
    ),
  );
  await delivered(event({ event: 'ACCOUNT_DELETED' }, c.waba));
  await work();
  expect(await left()).toEqual([d.channel]);
  expect((await removalsOf(at)).map(({ how }) => how).sort()).toEqual([
    'account',
    'permission',
    'permission',
  ]);
});

test('PH-C14 · a number that is set up again on a phone needs attention until Meta says it is back', async () => {
  const at = await shop('New phone shop');
  const { channel, waba, phone } = await at.signIn(digits());
  const other = await at.signIn(digits());
  const seen = async (id = channel) => {
    const { state, phone_off } = (await at.live()).find((one) => one.id === id)!;
    return [state, phone_off];
  };
  const now = Math.floor(Date.now() / 1000);
  const news = (name: string, time: number) => delivered(event({ event: name }, waba, time));
  // News from before this connection is about an earlier one.
  await news('ACCOUNT_OFFBOARDED', now - 7200);
  expect(await seen()).toEqual(['connected', false]);
  await news('ACCOUNT_OFFBOARDED', now + 1);
  expect(await seen()).toEqual(['attention', true]);
  // The message server knows nothing of this, and its list must not hide it.
  await at.catchUpNow();
  expect(await seen()).toEqual(['attention', true]);
  expect(await seen(other.channel)).toEqual(['connected', false]);
  await news('ACCOUNT_RECONNECTED', now + 3);
  await news('ACCOUNT_OFFBOARDED', now + 2);
  expect(await seen()).toEqual(['connected', false]);
  // Signing in again ends it as well.
  await news('ACCOUNT_OFFBOARDED', now + 4);
  await at.signIn(digits(), waba, phone, channel);
  expect(await seen()).toEqual(['connected', false]);
});

test('PH-W8 · Meta confirms the webhook address with a token that this app can show again', async () => {
  const token = webhookToken()!;
  expect(token).toMatch(/^[a-f0-9]{40}$/);
  const ask = (fields: object) =>
    confirmMeta(
      new URLSearchParams({
        'hub.mode': 'subscribe',
        'hub.verify_token': token,
        'hub.challenge': '1158201444',
        ...fields,
      }),
    );
  expect(await (await ask({})).text()).toBe('1158201444');
  for (const wrong of [
    { 'hub.verify_token': 'guess' },
    { 'hub.mode': 'other' },
    { 'hub.challenge': '<script>' },
  ])
    expect(() => ask(wrong)).toThrow(expect.objectContaining({ status: 403 }));
  delete process.env.CRM_META_APP_SECRET;
  try {
    expect(webhookToken()).toBeNull();
    expect(() => ask({})).toThrow(expect.objectContaining({ status: 503 }));
  } finally {
    process.env.CRM_META_APP_SECRET = appSecret;
  }
});

test('PH-W8 · one click ends the morning email, for that person in that business only', async () => {
  const at = await shop('Digest bikes');
  const colleague = await person('Digest colleague');
  await asOwner("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'owner','Two')", [
    at.workspace,
    colleague.id,
  ]);
  for (const user of [at.owner, colleague])
    await actWorkspace(user, at.workspace, { action: 'digest', on: true });
  await scoped('', at.workspace, (tx) =>
    tx.query("insert into jobs (workspace_id,kind,subject) values ($1,'digest.send','today')", [
      at.workspace,
    ]),
  );
  await work();
  const [mail] = await mails('digest', at.owner.email);
  const { page, click } = await leaveLinks({ digest: at.owner.id, workspace: at.workspace });
  expect(mail.headers).toEqual({
    'List-Unsubscribe': `<${click}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });
  expect(mail.text).toContain(page);
  expect(click).toMatch(new RegExp(`^${origin}/api/unsubscribe/[\\w-]+$`));

  const token = click.split('/').at(-1)!;
  const wants = async (user: User) => (await readWorkspace(user.id, at.workspace)).care!.digest;
  // Mail scanners open links. Looking changes nothing.
  expect(await leaveView(token)).toEqual({
    what: 'digest',
    business: 'Digest bikes',
    locale: 'en',
    left: false,
  });
  expect(await wants(at.owner)).toBe(true);
  expect(await leave(token)).toMatchObject({ left: true });
  expect(await leave(token)).toMatchObject({ left: true });
  expect(await wants(at.owner)).toBe(false);
  expect(await wants(colleague)).toBe(true);

  const other = await leaveLinks({ digest: colleague.id, workspace: at.workspace });
  const theirs = other.click.split('/').at(-1)!;
  const [mine, foreign] = [Buffer.from(token, 'base64url'), Buffer.from(theirs, 'base64url')];
  const mixed = Buffer.concat([mine.subarray(0, 17), foreign.subarray(17)]).toString('base64url');
  for (const bad of [mixed, `${theirs.slice(0, -3)}AAA`, 'x', '', 'a'.repeat(5000)]) {
    expect(await leaveView(bad), bad.slice(0, 20)).toBeNull();
    await expect(leave(bad)).rejects.toMatchObject({ status: 404 });
  }
  expect(await wants(colleague)).toBe(true);
});

test('PH-W8 · the real mail transport sends both unsubscribe headers unbroken', async () => {
  const letters: string[] = [];
  // A minimal mail server, so that nothing leaves this computer.
  const sink = mailServer((socket) => {
    let reading = false;
    let letter = '';
    socket.on('error', () => {});
    socket.write('220 sink\r\n');
    socket.on('data', (chunk) => {
      if (reading) {
        letter += chunk.toString('latin1');
        if (!letter.endsWith('\r\n.\r\n')) return;
        letters.push(letter);
        reading = false;
        return void socket.write('250 stored\r\n');
      }
      for (const line of chunk.toString('latin1').split('\r\n').filter(Boolean))
        if (/^DATA/i.test(line)) {
          reading = true;
          socket.write('354 send\r\n');
        } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
    });
  });
  await new Promise<void>((resolve) => sink.listen(0, '127.0.0.1', resolve));
  const { click, page } = await leaveLinks({ digest: 'u'.repeat(32), workspace: crypto.randomUUID() });
  const before = { ...process.env };
  Object.assign(process.env, {
    NODE_ENV: 'production',
    CRM_SMTP_URL: `smtp://127.0.0.1:${(sink.address() as AddressInfo).port}`,
    CRM_MAIL_FROM: 'Workshop <no-reply@example.test>',
  });
  try {
    await sendDigest('someone@example.test', `${origin}/today`, 'Harbour Bicycles', [], { click, page });
  } finally {
    for (const name of ['NODE_ENV', 'CRM_SMTP_URL', 'CRM_MAIL_FROM'])
      if (before[name] === undefined) delete process.env[name];
      else (process.env as Record<string, string>)[name] = before[name]!;
    sink.close();
  }
  const head = letters[0].split('\r\n\r\n')[0].replace(/\r\n[ \t]+/g, ' ');
  expect(head).toMatch(new RegExp(`^List-Unsubscribe: ?<${click}>$`, 'im'));
  expect(head).toMatch(/^List-Unsubscribe-Post: List-Unsubscribe=One-Click$/im);
});

test('PH-W8 · a customer leaves automatic messages from the email itself, with one click', async () => {
  const at = await shop('Email bikes');
  const inbox = server.addInbox(at.account, {
    name: 'Shop mail',
    channel_type: 'Channel::Email',
    email: `shop-${crypto.randomUUID()}@example.test`,
  });
  await at.catchUpNow();
  const customer = { id: Number(digits(8)), name: 'Mona Adel', email: `mona-${digits(6)}@example.test` };
  const chat = server.chat(at.account, inbox.id, customer);
  const message = server.addMessage(chat, { content: 'Do you sell lights?' });
  const secret = (await scoped('', at.workspace, (tx) => credentialsFor(tx, at.workspace, 'chatwoot')))!
    .secrets[0];
  const body = JSON.stringify(server.event('message_created', chat, message));
  const stamp = String(Math.floor(Date.now() / 1000));
  await receiveChatwoot(
    at.workspace,
    new Request('http://127.0.0.1/hook', {
      method: 'POST',
      body,
      headers: {
        'x-chatwoot-timestamp': stamp,
        'x-chatwoot-signature': `sha256=${createHmac('sha256', secret).update(`${stamp}.${body}`).digest('hex')}`,
      },
    }),
  );
  const [{ id: conversation }] = await query<{ id: string }>(
    at.workspace,
    "select c.id from conversations c join channels h on h.id=c.channel_id where h.kind='email'",
  );
  const rules = (data: object) =>
    outreachSettings(at.owner.id, at.workspace, outreachSettingsAction.parse(data));
  await rules({
    action: 'save-policy',
    policy: {
      quietFrom: '00:00',
      quietTo: '00:00',
      perDay: 5,
      perWeek: 14,
      perDeal: 3,
      consent: 'wroteFirst',
    },
  });
  const now = new Date();
  const plan = {
    id: null,
    workflow: 'manual' as const,
    conversation_id: conversation,
    opportunity_id: null,
    ref: null,
    anchor: '999999999999',
    text: 'The lights are back in stock.',
    template: null,
    first_due_at: now,
  };
  const verdict = () => scoped('', at.workspace, (tx) => decide(tx, plan, now));
  const { page, click } = await leaveLinks({ conversation, workspace: at.workspace });
  expect(await verdict()).toMatchObject({
    do: 'send',
    text: `The lights are back in stock.\n\nTo stop these emails, open: ${page}`,
  });

  const token = click.split('/').at(-1)!;
  expect(await leaveView(token)).toEqual({
    what: 'messages',
    business: 'Email bikes',
    locale: 'en',
    left: false,
  });
  expect(await leave(token)).toMatchObject({ what: 'messages', left: true });
  await leave(token);
  const view = await conversationConsent(at.owner.id, at.workspace, conversation);
  expect(view.current.marketing).toMatchObject({ status: 'opt-out', recordedBy: null, byLink: true });
  expect(view.current['sales-followup']).toMatchObject({ status: 'opt-out', byLink: true });
  expect(view.history).toHaveLength(2);
  expect(await verdict()).toEqual({ do: 'stop', reason: 'optedOut' });
  expect(
    await query(
      at.workspace,
      "select 1 from tenant_audit where action='consent.stopped' and actor='system' and subject=$1",
      [conversation],
    ),
  ).toHaveLength(1);
});

test('PH-W8 · both languages say the same things, with every fact in its place and no gap', () => {
  const full = {
    ...facts,
    officer: 'The privacy desk',
    privacyExtra: { en: 'First extra.\n\nSecond extra.', ar: 'الإضافة الأولى.\n\nالإضافة الثانية.' },
  };
  const said = (kind: LegalKind, language: 'en' | 'ar', details: typeof full = full) =>
    legalText(kind, language, details).flatMap(({ title, body }) => [title, ...body.flat()].map(String));
  for (const kind of ['privacy', 'terms', 'deletion'] as const) {
    const shape = (language: 'en' | 'ar') =>
      legalText(kind, language, full).map(({ body }) =>
        body.map((part) => (Array.isArray(part) ? part.length : typeof part)),
      );
    expect(shape('ar')).toEqual(shape('en'));
    for (const language of ['en', 'ar'] as const) {
      const text = said(kind, language).join('\n');
      expect(text).not.toMatch(/\[…\]|undefined|null|\$\{|\{\w+\}/);
      expect(text).toContain(facts.email);
    }
  }
  for (const word of ['notes staff write', 'IP address', 'advert'])
    expect(said('privacy', 'en').join()).toContain(word);
  expect(said('privacy', 'en').slice(-2)).toEqual(['First extra.', 'Second extra.']);
  expect(said('privacy', 'en').join()).toContain('The privacy desk');
  expect(said('privacy', 'en').join()).toContain('within 30 days.');
  expect(said('deletion', 'ar').join()).toContain('خلال 30 يومًا.');
  expect(said('deletion', 'ar', { ...full, backupDays: 7 }).join()).toContain('خلال 7 أيام.');
});

test('PH-W8 · a server put back from a backup removes again what Meta had ended', async () => {
  test.skip(!!process.env.CRM_TEST_OWNER_URL, 'settles the whole database, which other specs share');
  const at = await shop('Backup shop');
  const who = digits();
  const [ended, early, kept] = [await at.signIn(who), await at.signIn(who), await at.signIn(digits())];
  await erased(signed(about(who)));
  await at.act({ action: 'remove-channel', id: kept.channel });
  await work();
  const noted = (await erasuresNoted())
    .filter(({ workspace }) => workspace === at.workspace)
    .sort((one) => (one.subject === ended.channel ? -1 : 1));
  // What an owner removed is no request to forget anybody.
  expect(noted).toEqual([ended, early].map(({ channel }) => ({ workspace: at.workspace, subject: channel })));

  // As the backup of the night before had it.
  await asOwner("update channels set archived_at=null,asset='whatsapp:'||address where id=any($1)", [
    [ended.channel, early.channel],
  ]);
  // That backup may be from before anything was written down about the key.
  await asOwner('delete from meta_grants where channel_id=$1', [early.channel]);
  await asOwner(
    'update meta_grants set person=$2,ended_at=null,ended_how=null,request=null,cleared_at=null where channel_id=$1',
    [ended.channel, who],
  );
  const running = await database();
  if (running.mode === 'postgres') return;
  await asOwner('delete from worker_beats');
  await running.db.transaction((tx) => settleRestored(tx, noted));
  expect((await at.live()).filter(({ kind }) => kind === 'whatsapp')).toEqual([]);
  await work();
  expect(await grant(at, ended.channel)).toMatchObject({
    person: null,
    ended_how: 'permission',
    cleared_at: expect.anything(),
  });
});

test('PH-H6b · the privacy notice says which traffic is encrypted, and which is not, in both languages', () => {
  const said = (language: 'en' | 'ar') =>
    legalText('privacy', language, facts)
      .flatMap(({ body }) => body.map(String))
      .join('\n');
  expect(said('en')).toContain('Connections to the service are encrypted');
  expect(said('en')).toContain('its encrypted backups');
  expect(said('en')).toContain('That traffic is not encrypted again.');
  expect(said('ar')).toContain('الاتصال بالخدمة مشفّر');
  expect(said('ar')).toContain('ولا تُشفَّر هذه الحركة مرة أخرى');
});
