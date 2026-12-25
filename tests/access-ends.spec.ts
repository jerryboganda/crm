import { expect, test } from '@playwright/test';
import { act, shop } from './commerce';
import { asOwner, operator, person, type User } from './people';
import { readActivity } from '../src/activity';
import { scoped } from '../src/db';
import { identity } from '../src/identity';
import { follow, type LiveUpdate } from '../src/live';
import { actConsole } from '../src/operators';
import { readWorkspace } from '../src/workspace';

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

test.describe('on a server without mail', () => {
  async function withoutMail<Result>(work: () => Promise<Result>) {
    const { CRM_LOCAL_AUTH: accounts, CRM_LOCAL_AUTH_MAIL_DIR: mail } = process.env;
    process.env.CRM_LOCAL_AUTH = 'links';
    delete process.env.CRM_LOCAL_AUTH_MAIL_DIR;
    try {
      return await work();
    } finally {
      if (accounts === undefined) delete process.env.CRM_LOCAL_AUTH;
      else process.env.CRM_LOCAL_AUTH = accounts;
      if (mail !== undefined) process.env.CRM_LOCAL_AUTH_MAIL_DIR = mail;
    }
  }
  const reason = 'Called the number on file';
  const link = (by: User, { email }: Pick<User, 'email'>) =>
    withoutMail(() => actConsole(by, { action: 'password-link', email, reason }) as Promise<{ url: string }>);
  const refused = { status: 409, code: 'passwordNotOwner' };
  const links = async ({ id }: User) =>
    (await asOwner('select made_by from password_links where user_id=$1', [id])).rows.length;
  const told = async (who: User, workspace: string) =>
    (await readWorkspace(who.id, workspace)).linkNotices ?? [];
  const logged = async (who: User, workspace: string) =>
    (await readActivity(who.id, workspace, {})).rows.filter(({ action }) => action.startsWith('operator.'));

  test('PH-W1 · a password link from support opens only an owner’s account, and every owner is told', async () => {
    const [helper, owner, partner, staff, neighbour, stranger, unplaced] = [
      await operator('Link helper'),
      ...(await Promise.all(['Rania', 'Partner', 'Staff', 'Neighbour', 'Stranger', 'Unplaced'].map(person))),
    ];
    const [bikes, school, elsewhere] = [
      await shop(owner, 'Bicycle shop'),
      await shop(neighbour, 'Language school'),
      await shop(stranger, 'Unrelated shop'),
    ];
    await bikes.join(partner, 'manager');
    await asOwner("update memberships set role='owner' where workspace_id=$1 and user_id=$2", [
      bikes.id,
      partner.id,
    ]);
    await bikes.join(staff, 'agent');
    await school.join(owner, 'agent');

    await expect(link(helper, { email: 'nobody@example.test' })).rejects.toMatchObject({ code: 'noAccount' });
    await expect(link(helper, staff)).rejects.toMatchObject(refused);
    // Being invited somewhere else does not make someone an owner.
    await school.join(staff, 'manager');
    await expect(link(helper, staff)).rejects.toMatchObject(refused);
    expect(await links(staff)).toBe(0);
    // Nobody could be told about an account that is in no business, and it may join one within the day.
    await expect(link(helper, unplaced)).rejects.toMatchObject({ status: 409, code: 'passwordNowhere' });
    expect(await logged(owner, bikes.id)).toEqual([]);

    const heard: LiveUpdate[] = [];
    const leave = await follow(
      partner.id,
      bikes.id,
      (update) => heard.push(update),
      () => {},
    );
    expect((await link(helper, owner)).url).toMatch(/\/today\?reset=1&token=[0-9a-f]{48}$/);
    await expect.poll(() => heard.some(({ notices }) => notices)).toBe(true);
    leave();
    expect(await links(owner)).toBe(1);

    // Everywhere the account opens something, in the log and as a notice to each owner.
    for (const [who, workspace] of [
      [owner, bikes.id],
      [partner, bikes.id],
      [neighbour, school.id],
    ] as const) {
      expect(await logged(who, workspace)).toMatchObject([
        { did: 'supportPassword', by: 'support', person: null, about: 'Rania', reason },
      ]);
      expect(await told(who, workspace)).toMatchObject([
        { person: 'Rania', yours: who.id === owner.id, reason },
      ]);
    }
    expect([await told(staff, bikes.id), await told(owner, school.id)]).toEqual([[], []]);
    expect([await told(stranger, elsewhere.id), await logged(stranger, elsewhere.id)]).toEqual([[], []]);

    // Reading it is one person's answer. It takes nothing away from the others or from the log.
    const [{ id: notice }] = await told(partner, bikes.id);
    const read = (who: User, workspace: string) =>
      act(who, workspace, { action: 'read-link-notice', notice });
    await expect(read(staff, bikes.id)).rejects.toMatchObject({ status: 403 });
    await expect(read(stranger, elsewhere.id)).rejects.toMatchObject({ status: 404 });
    await read(partner, bikes.id);
    await expect(read(partner, bikes.id)).rejects.toMatchObject({ status: 404 });
    expect([await told(partner, bikes.id), (await told(owner, bikes.id)).length]).toEqual([[], 1]);
    expect(await logged(owner, bikes.id)).toHaveLength(1);
  });

  test('PH-W1 · an operator helps a colleague under the rules that owners have', async () => {
    const [helper, colleague, staff, shared, neighbour] = [
      await operator('Helping operator'),
      await operator('Other operator'),
      ...(await Promise.all(['Own staff', 'Shared staff', 'Second employer'].map(person))),
    ];
    const [own, second] = [await shop(helper, 'Operator shop'), await shop(neighbour, 'Second shop')];
    await second.join(colleague, 'agent');
    await own.join(staff, 'agent');
    await own.join(shared, 'agent');
    await second.join(shared, 'agent');

    expect((await link(helper, colleague)).url).toContain('reset=1');
    expect(await told(neighbour, second.id)).toMatchObject([{ person: 'Other operator' }]);
    expect((await link(helper, staff)).url).toContain('reset=1');
    expect(await logged(helper, own.id)).toMatchObject([{ by: 'person', about: 'Own staff' }]);
    // Nobody needs a notice about what they did themselves.
    expect(await told(helper, own.id)).toEqual([]);
    await expect(link(helper, shared)).rejects.toMatchObject(refused);
    const asOwnerDoes = withoutMail(() =>
      act(helper, own.id, { action: 'password-link', member: shared.id }),
    );
    await expect(asOwnerDoes).rejects.toMatchObject({ code: 'passwordElsewhere' });
  });

  test('PH-W1 · only an operator may ask which businesses an account opens', async () => {
    const [helper, owner] = [await operator('Asking operator'), await person('Asked owner')];
    const { id } = await shop(owner, 'Asked shop');
    const ask = (who: string) =>
      scoped(who, '', async (tx) => (await tx.query('select * from businesses_of($1)', [owner.id])).rows);
    expect(await ask(helper.id)).toEqual([{ workspace_id: id, owns: true, mine: false }]);
    expect([await ask(owner.id), await ask('')]).toEqual([[], []]);
    await expect(
      identity((tx) => tx.query('select * from businesses_of($1)', [owner.id])),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
