import { expect, test } from '@playwright/test';
import { act, shop } from './commerce';
import { asOwner, person, type User } from './people';

/** One signed-in device, as the accounts part of the app keeps it. */
const signIn = ({ id }: User) =>
  asOwner(
    `insert into session (id,token,"userId","expiresAt","createdAt","updatedAt")
     values ($1,$1,$2,now()+interval '12 hours',now(),now())`,
    [crypto.randomUUID(), id],
  );
const devices = async ({ id }: User) =>
  (await asOwner('select id from session where "userId"=$1', [id])).rows.length;

test('PH-H5d · removing someone signs them out on every device, and nobody else', async () => {
  const [owner, leaver, colleague] = await Promise.all(['Removing owner', 'Leaver', 'Colleague'].map(person));
  const { id, join } = await shop(owner, 'Bicycle shop');
  await join(leaver, 'agent');
  await join(colleague, 'agent');
  for (const one of [owner, leaver, leaver, colleague]) await signIn(one);

  await act(owner, id, { action: 'revoke', member: leaver.id });
  expect(await Promise.all([owner, leaver, colleague].map(devices))).toEqual([1, 0, 1]);

  // Coming back needs a new sign-in, which then lasts.
  await join(leaver, 'manager');
  await signIn(leaver);
  await act(owner, id, { action: 'member-scope', member: leaver.id, scope: 'teams' });
  expect(await devices(leaver)).toBe(1);

  // Any other way of ending access does the same, whoever writes it.
  await asOwner('update memberships set revoked_at=now() where workspace_id=$1 and user_id=$2', [
    id,
    leaver.id,
  ]);
  expect(await devices(leaver)).toBe(0);
});

test('PH-H5d · a removal that is refused leaves everyone signed in', async () => {
  const [owner, staff] = await Promise.all(['Careful remover', 'Kept person'].map(person));
  const { id, join } = await shop(owner, 'Language school');
  await join(staff, 'agent');
  for (const one of [owner, staff]) await signIn(one);
  for (const [who, member] of [
    [staff, owner],
    [owner, owner],
  ])
    await expect(act(who, id, { action: 'revoke', member: member.id })).rejects.toMatchObject({
      status: 403,
    });
  expect(await Promise.all([owner, staff].map(devices))).toEqual([1, 1]);
});

test('PH-H5d · a second device is refused the moment its owner is removed', async ({ playwright }) => {
  test.skip(process.env.CRM_TEST_SERVER === 'none', 'needs the server');
  const origin = process.env.CRM_TEST_ORIGIN!;
  const device = () => playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: { origin } });
  const password = 'only-a-local-access-fixture';
  async function account(name: string) {
    const api = await device();
    const email = `${name}-${crypto.randomUUID()}@example.test`;
    const made = await api.post('/api/auth/sign-up/email', { data: { name, email, password } });
    expect(made.status(), await made.text()).toBe(200);
    return { api, email, id: (await made.json()).user.id as string };
  }
  const [owner, staff] = [await account('owner'), await account('staff')];
  const created = await owner.api.post('/api/workspace', {
    data: { action: 'create', name: 'Two devices', locale: 'en', currency: 'GBP', template: 'retail' },
  });
  const headers = { 'x-workspace': (await created.json()).id as string };
  const change = async (data: object) => {
    const response = await owner.api.post('/api/workspace', { headers, data });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const { url } = await change({ action: 'invite', email: staff.email, role: 'agent' });
  const join = { action: 'join', token: url.split('.').at(-1) };
  expect((await staff.api.post('/api/workspace', { headers, data: join })).status()).toBe(200);

  const second = await device();
  const enter = () =>
    second
      .post('/api/auth/sign-in/email', { data: { email: staff.email, password } })
      .then((r) => r.status());
  const looks = (api: typeof second) => api.get('/api/workspace', { headers }).then((r) => r.status());
  expect(await enter()).toBe(200);
  expect([await looks(staff.api), await looks(second)]).toEqual([200, 200]);

  await change({ action: 'revoke', member: staff.id });
  expect([await looks(staff.api), await looks(second)]).toEqual([401, 401]);
  // The account itself still works, and opens nothing of the business it left.
  expect(await enter()).toBe(200);
  expect(await looks(second)).toBe(403);
  expect(await looks(owner.api)).toBe(200);
});
