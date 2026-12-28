import { expect, test } from '@playwright/test';
import { accentTokens, contrast } from '../src/accent';
import { branding, readLogo, recheckAddress, uploadLogo } from '../src/branding';
import { productionProblems } from '../src/config';
import { scoped } from '../src/db';
import { homeOf, placeOf, requested } from '../src/places';
import { actWorkspace, readWorkspace } from '../src/workspace';
import { fakeDns } from './fake-dns';
import { person } from './people';

type Person = Awaited<ReturnType<typeof person>>;
const records = new Map<string, string>();
let dns: Awaited<ReturnType<typeof fakeDns>>;
const before = { ...process.env };

test.beforeAll(async () => {
  dns = await fakeDns(records);
  process.env.CRM_DNS_SERVERS = `127.0.0.1:${dns.port}`;
  process.env.CRM_CLIENT_DOMAIN = 'clients.example.test';
  process.env.CRM_DOMAIN_TARGET = 'edge.example.test';
});
test.afterAll(() => {
  dns.close();
  for (const name of ['CRM_DNS_SERVERS', 'CRM_CLIENT_DOMAIN', 'CRM_DOMAIN_TARGET'])
    if (before[name] === undefined) delete process.env[name];
    else process.env[name] = before[name];
});

async function business(name: string) {
  const owner = await person(`${name} owner`);
  const { id } = (await actWorkspace(owner, '', {
    action: 'create',
    name,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  })) as { id: string };
  return { owner, id };
}
const headers = (host: string, more: Record<string, string> = {}) => new Headers({ host, ...more });
const at = (host: string, workspace: string, origin?: string) =>
  requested(
    new Request('http://ignored.test/', {
      headers: headers(host, { 'x-workspace': workspace, ...(origin && { origin }) }),
    }),
    !!origin,
  );
const custom = async (owner: Person, id: string) =>
  (await branding(owner.id, id)).addresses.find(({ kind }) => kind === 'custom');

test('S1.03 · one business changes its details and the other stays as it was', async () => {
  const [first, second] = await Promise.all([business('Changing shop'), business('Steady shop')]);
  const untouched = await readWorkspace(second.owner.id, second.id);
  const priced = (await readWorkspace(first.owner.id, first.id)).products!;
  await actWorkspace(first.owner, first.id, {
    action: 'business',
    name: 'Changed shop',
    senderName: 'Changed team',
    locale: 'ar',
    currency: 'KWD',
    timeZone: 'Asia/Kuwait',
  });
  await actWorkspace(first.owner, first.id, {
    action: 'escalation-policy',
    policy: {
      hours: [{ day: 7, opens: '08:00', closes: '14:00' }],
      holidays: [],
      warningMinutes: 5,
      escalationMinutes: 10,
    },
  });
  await branding(first.owner.id, first.id, { action: 'accent', accent: '#c2185b' });
  const changed = await readWorkspace(first.owner.id, first.id);
  expect(changed.active).toMatchObject({
    name: 'Changed shop',
    sender_name: 'Changed team',
    locale: 'ar',
    currency: 'KWD',
    time_zone: 'Asia/Kuwait',
    accent: '#c2185b',
  });
  expect(changed.products).toEqual(priced);
  expect(await readWorkspace(second.owner.id, second.id)).toEqual(untouched);

  await actWorkspace(first.owner, first.id, {
    action: 'product',
    sku: priced[0].sku,
    name: priced[0].name,
    amount: 12_500,
  });
  const repriced = (await readWorkspace(first.owner.id, first.id)).products!;
  expect(repriced.find(({ id }) => id === priced[0].id)).toMatchObject({ amount: 12_500, currency: 'KWD' });

  const manager = await person('Branding manager');
  await expect(branding(manager.id, first.id)).rejects.toMatchObject({ status: 403 });
  await expect(branding(second.owner.id, first.id, { action: 'remove-logo' })).rejects.toMatchObject({
    status: 403,
  });
});

test('S1.03 · any brand colour becomes readable in both themes', () => {
  const white = '#ffffff';
  for (const accent of ['#ffff00', '#000000', white, '#808080', '#ff0000', '#0000ff', '#c2185b', '#6d28d9']) {
    const { light, dark, tokens } = accentTokens(accent);
    const [, lightWash, darkWash] = /\((#\w+), (#\w+)\)/.exec(tokens['--brand-wash'])!;
    for (const [color, grounds, on, quiet] of [
      [light, ['#f6f3ec', '#fffdf9', '#ece7dc', lightWash], white, ['#5a5470', lightWash]],
      [dark, ['#0d0a1c', '#181430', '#120e26', darkWash], '#170c38', ['#aaa3c4', darkWash]],
    ] as const) {
      for (const ground of grounds)
        expect(contrast(color, ground), `${accent} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(on, color), `${accent} button`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(quiet[0], quiet[1]), `${accent} tint`).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(accentTokens('#6d28d9').light).toBe('#6d28d9');
});

test('S1.03 · a logo is checked by content, served to anyone, and gone once replaced', async () => {
  const { owner, id } = await business('Logo shop');
  const upload = (bytes: Uint8Array<ArrayBuffer>) =>
    uploadLogo(new Request('http://ignored.test/', { method: 'POST', body: bytes }), owner.id, id);
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
  await expect(upload(new TextEncoder().encode('<svg onload="alert(1)"/>'))).rejects.toMatchObject({
    code: 'logoUnsupported',
  });
  await expect(upload(new Uint8Array(512 * 1024 + 1).fill(255))).rejects.toMatchObject({
    code: 'logoTooLarge',
  });
  const first = await upload(png);
  expect((await readWorkspace(owner.id, id)).active).toMatchObject({ logo_id: first.id });
  const served = await readLogo(id, first.id);
  expect(served.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await served.arrayBuffer())).toEqual(png);
  const second = await upload(Uint8Array.from([255, 216, 255, 224]));
  await expect(readLogo(id, first.id)).rejects.toMatchObject({ status: 404 });
  const other = await business('Other logo shop');
  await expect(readLogo(other.id, second.id)).rejects.toMatchObject({ status: 404 });
  await branding(owner.id, id, { action: 'remove-logo' });
  await expect(readLogo(id, second.id)).rejects.toMatchObject({ status: 404 });
});

test('S1.03 · a custom domain works only after its owner proves it, and serves only that business', async () => {
  const [first, second] = await Promise.all([business('Domain shop'), business('Rival shop')]);
  const host = `help.${crypto.randomUUID().slice(0, 8)}.test`;
  for (const bad of [
    'localhost',
    '10.0.0.1',
    'edge.example.test',
    'a.clients.example.test',
    'x.test:81',
    'a b.test',
  ])
    await expect(
      branding(first.owner.id, first.id, { action: 'custom-address', host: bad }),
      bad,
    ).rejects.toMatchObject({ code: 'addressInvalid' });
  await branding(first.owner.id, first.id, { action: 'custom-address', host: host.toUpperCase() });
  await branding(second.owner.id, second.id, { action: 'custom-address', host });
  const claim = (await custom(first.owner, first.id))!;
  const rival = (await custom(second.owner, second.id))!;
  expect(claim.record).toMatchObject({ name: `_crm-verify.${host}` });
  expect(claim.record!.value).not.toBe(rival.record!.value);
  await branding(first.owner.id, first.id, { action: 'check-address' });
  expect(await custom(first.owner, first.id)).toMatchObject({
    verified_at: null,
    checked_at: expect.anything(),
  });
  expect((await placeOf(headers(host))).brand).toBeUndefined();

  records.set(claim.record!.name, claim.record!.value);
  await branding(first.owner.id, first.id, { action: 'check-address' });
  expect(await custom(first.owner, first.id)).toMatchObject({
    verified_at: expect.anything(),
    seen_at: null,
  });
  records.set(rival.record!.name, rival.record!.value);
  await branding(second.owner.id, second.id, { action: 'check-address' });
  expect(await custom(second.owner, second.id)).toMatchObject({ verified_at: null, taken: true });

  const home = (id: string) => scoped('', id, homeOf);
  expect(await home(first.id)).not.toContain(host);
  const place = await placeOf(headers(`${host}:3100`));
  expect(place).toMatchObject({
    origin: `http://${host}:3100`,
    brand: { id: first.id, name: 'Domain shop' },
  });
  expect(await home(first.id)).toBe(`http://${host}:3100`);
  expect(await home(second.id)).not.toContain(host);

  expect(await at(host, '')).toMatchObject({ workspace: first.id });
  await expect(at(host, second.id)).rejects.toMatchObject({ status: 403 });
  await expect(at(host, first.id, 'http://127.0.0.1:3100')).rejects.toMatchObject({ status: 403 });
  await expect(at('127.0.0.1:3100', first.id, `http://${host}:3100`)).rejects.toMatchObject({ status: 403 });
  expect(await at(host, first.id, `http://${host}:3100`)).toMatchObject({ workspace: first.id });
  expect(await readWorkspace(second.owner.id, first.id, { only: first.id })).toMatchObject({
    active: null,
    workspaces: [],
  });
});

test('S1.03 · a lost ownership record is given a week, then the address is released', async () => {
  const { owner, id } = await business('Lapsing shop');
  const host = `lapse.${crypto.randomUUID().slice(0, 8)}.test`;
  await branding(owner.id, id, { action: 'custom-address', host });
  const { record } = (await custom(owner, id))!;
  records.set(record!.name, record!.value);
  const recheck = () =>
    recheckAddress({ workspace_id: id, id: '', kind: 'address.check', subject: 'custom', attempts: 1 });
  await recheck();
  records.delete(record!.name);
  await recheck();
  expect(await custom(owner, id)).toMatchObject({
    verified_at: expect.anything(),
    missing_since: expect.anything(),
  });
  await scoped('', id, (tx) =>
    tx.query("update workspace_addresses set missing_since=now()-interval '8 days' where kind='custom'"),
  );
  await recheck();
  expect(await custom(owner, id)).toMatchObject({ verified_at: null });
  expect((await placeOf(headers(host))).brand).toBeUndefined();
});

test('S1.03 · one client holds each service address, and reserved names are refused', async () => {
  const [first, second] = await Promise.all([business('Named shop'), business('Late shop')]);
  const name = `shop-${crypto.randomUUID().slice(0, 8)}`;
  const claim = (who: typeof first, wanted: string) =>
    branding(who.owner.id, who.id, { action: 'platform-address', name: wanted });
  for (const bad of ['www', 'admin', 'ab', '-shop', 'my.shop'])
    await expect(claim(first, bad), bad).rejects.toMatchObject({ code: 'addressInvalid' });
  await claim(first, name);
  await expect(claim(second, name)).rejects.toMatchObject({ code: 'addressTaken' });
  expect((await placeOf(headers(`${name}.clients.example.test`))).brand).toMatchObject({ id: first.id });
  await branding(first.owner.id, first.id, { action: 'remove-address', kind: 'platform' });
  expect((await claim(second, name)).addresses).toHaveLength(1);
});

test('S1.03 · production refuses a malformed client domain setting', () => {
  expect(productionProblems({ CRM_CLIENT_DOMAIN: 'https://bad' })).toContain('CRM_CLIENT_DOMAIN');
  expect(productionProblems({ CRM_CLIENT_DOMAIN: 'crm.example.com' })).not.toContain('CRM_CLIENT_DOMAIN');
});
