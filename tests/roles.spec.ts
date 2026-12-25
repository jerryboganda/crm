import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { asOwner, person, takesTurns, type User, withoutMail } from './people';
import { readActivity } from '../src/activity';
import { channelAction, channelSettings } from '../src/channel-settings';
import { businessData } from '../src/closure';
import { inboxFilters, listInbox } from '../src/inbox';
import { follow, type LiveUpdate } from '../src/live';
import { readConversation } from '../src/records';
import { drainQueue, routeConversation } from '../src/routing';
import { scoped } from '../src/db';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const denied = { status: 403 };
const missing = { status: 404 };
const change = (by: User, workspace: string, member: User, data: object) =>
  act(by, workspace, { action: 'member', member: member.id, ...data });
const team = async (by: User, workspace: string, name: string, members: User[]) =>
  (await act(by, workspace, { action: 'team', name, members: members.map(({ id }) => id) })).id as string;
const roleOf = async (business: Shop, user: User) =>
  (
    await business.query<{ role: string; deputy: boolean; scope: string; permissions: string[] }>(
      'select role,deputy,scope,permissions from memberships where user_id=$1',
      [user.id],
    )
  )[0];
const log = (business: Shop, action: string) =>
  business.query<{ actor: string; subject: string; detail: unknown }>(
    'select actor,subject,detail from tenant_audit where action=$1 order by occurred_at,id',
    [action],
  );
const names = async (user: User, workspace: string) =>
  (await listInbox(user.id, workspace, inboxFilters(new URLSearchParams()))).rows
    .map(({ name }) => name)
    .sort();
async function chat(business: Shop, name: string, { by, team }: { by?: User; team?: string } = {}) {
  const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await asOwner('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
    business.id,
    contact,
    name,
  ]);
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel,assignee,team_id) values ($1,$2,$3,'Demo inbox',$4,$5)`,
    [business.id, conversation, contact, by?.id ?? null, team ?? null],
  );
  await asOwner(
    "insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming','Hello')",
    [business.id, conversation],
  );
  return conversation;
}

test('PH-W2 · a member gets another role, other teams and another reach in place, without losing their work', async () => {
  const [owner, sam, lead] = await Promise.all(['Change owner', 'Sam Rep', 'Change lead'].map(person));
  const business = await shop(owner, 'Bicycle shop');
  await business.join(sam, 'agent');
  await business.join(lead, 'manager');
  const [north, south] = [
    await team(owner, business.id, 'North', [sam]),
    await team(owner, business.id, 'South', []),
  ];
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: sam.id,
    note: 'Better placed to help',
  });
  const deal = await business.deal('Tandem', sam);
  await act(sam, business.id, {
    action: 'followup',
    opportunity: deal,
    due: '2040-01-01T10:00:00Z',
    note: 'Call',
  });

  await change(owner, business.id, sam, { role: 'manager', scope: 'teams', teams: [north, south] });
  expect(await roleOf(business, sam)).toEqual({
    role: 'manager',
    deputy: false,
    scope: 'teams',
    permissions: ['verify_payments', 'export_data'],
  });
  const { active, staff, teams } = await readWorkspace(sam.id, business.id);
  expect(active).toMatchObject({ role: 'manager', scope: 'teams' });
  expect(teams!.map(({ name }) => name)).toEqual(['North', 'South']);
  expect(staff!.map(({ name }) => name)).toEqual(['Sam Rep']);
  // The chat and the task stay with the person whose role changed.
  expect((await business.chat(sam)).conversation.assignee).toBe(sam.id);
  expect((await business.chat(sam)).tasks).toMatchObject([{ owner_id: sam.id, status: 'scheduled' }]);

  // Back to answering customers: the reach and the extra rights of a supervisor go with the role.
  await change(owner, business.id, sam, { role: 'agent', teams: [south] });
  expect(await roleOf(business, sam)).toMatchObject({ role: 'agent', scope: 'workspace', permissions: [] });
  await expect(overview(sam.id, business.id, reportFilters(new URLSearchParams()))).rejects.toMatchObject(
    denied,
  );
  expect((await readWorkspace(owner.id, business.id)).teams).toMatchObject([
    { name: 'North', members: [] },
    { name: 'South', members: [sam.id] },
  ]);
  expect((await log(business, 'staff.role')).map(({ subject, detail }) => [subject, detail])).toEqual([
    [sam.id, { before: { role: 'agent', scope: 'workspace' }, after: { role: 'manager', scope: 'teams' } }],
    [sam.id, { before: { role: 'manager', scope: 'teams' }, after: { role: 'agent', scope: 'workspace' } }],
  ]);
  expect((await log(business, 'staff.teams')).map(({ detail }) => detail)).toEqual([
    { before: { teams: 'North' }, after: { teams: 'North, South' } },
    { before: { teams: 'North, South' }, after: { teams: 'South' } },
  ]);
  expect((await log(business, 'staff.permissions')).length).toBe(2);

  // The same thing twice changes nothing and logs nothing.
  await change(owner, business.id, sam, { role: 'agent', teams: [south], permissions: [] });
  expect(await log(business, 'staff.role')).toHaveLength(2);
  // Only the owner's rights reach this, nobody changes themselves, and unknown people and teams are refused.
  await expect(change(lead, business.id, sam, { role: 'manager' })).rejects.toMatchObject(denied);
  await expect(change(sam, business.id, lead, { role: 'agent' })).rejects.toMatchObject(denied);
  await expect(change(owner, business.id, owner, { role: 'agent' })).rejects.toMatchObject(denied);
  await expect(change(owner, business.id, sam, { teams: [crypto.randomUUID()] })).rejects.toMatchObject(
    missing,
  );
  const stranger = await person('Other shop owner');
  const other = await shop(stranger, 'Language school');
  const foreign = await team(stranger, other.id, 'Evening', [stranger]);
  await expect(change(owner, business.id, stranger, { role: 'agent' })).rejects.toMatchObject(missing);
  await expect(change(owner, business.id, sam, { teams: [foreign] })).rejects.toMatchObject(missing);
  await expect(change(stranger, business.id, sam, { role: 'manager' })).rejects.toMatchObject(denied);
});

test('PH-W2 · somebody who moves to finance hands their customers over first', async () => {
  const [owner, sam] = await Promise.all(['Finance owner', 'Sam Books'].map(person));
  const business = await shop(owner, 'Bicycle shop');
  await business.join(sam, 'agent');
  await team(owner, business.id, 'North', [sam]);
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: sam.id,
    note: 'Better placed to help',
  });
  const deal = await business.deal('Tandem', sam);
  await act(sam, business.id, {
    action: 'followup',
    opportunity: deal,
    due: '2040-01-01T10:00:00Z',
    note: 'Call',
  });
  await change(owner, business.id, sam, { role: 'finance' });
  const { conversation, tasks } = await business.chat();
  expect(conversation.assignee).toBe(owner.id);
  // A task waits for anyone who can take it, as PH-D8 asks.
  expect(tasks).toMatchObject([{ owner_id: null, changes: [{ owner: ['Sam Books', null] }] }]);
  expect((await readWorkspace(owner.id, business.id)).teams).toMatchObject([{ members: [] }]);
  await expect(business.chat(sam)).rejects.toMatchObject(denied);
  await expect(
    change(owner, business.id, sam, { role: 'finance', teams: [await team(owner, business.id, 'West', [])] }),
  ).rejects.toMatchObject({ status: 400 });
});

test('PH-W2 · finance staff are in no team, not even in one that comes back or when they are invited again', async () => {
  const [owner, sam] = await Promise.all(['Books owner', 'Sam Books'].map(person));
  const business = await shop(owner, 'Bicycle shop');
  await business.join(sam, 'agent');
  const north = await team(owner, business.id, 'North', [sam]);
  const members = async () =>
    (await readWorkspace(owner.id, business.id)).teams!.flatMap((one) => one.members);
  await act(owner, business.id, { action: 'archive-team', team: north });
  await change(owner, business.id, sam, { role: 'finance' });
  await act(owner, business.id, { action: 'restore-team', team: north });
  expect(await members()).toEqual([]);
  await expect(
    act(owner, business.id, { action: 'team', team: north, name: 'North', members: [sam.id] }),
  ).rejects.toMatchObject(missing);

  await change(owner, business.id, sam, { role: 'agent', teams: [north] });
  await act(owner, business.id, { action: 'revoke', member: sam.id });
  await business.join(sam, 'finance');
  expect(await members()).toEqual([]);
});

test('PH-W2 · a second admin does what the owner does, except close the business or hand it over', async () => {
  const [owner, second, sam, third] = await Promise.all(
    ['First owner', 'Second admin', 'Sam Rep', 'Third admin'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop');
  await business.join(second, 'manager');
  await business.join(sam, 'agent');
  await change(owner, business.id, second, { role: 'admin' });
  expect(await roleOf(business, second)).toMatchObject({ role: 'owner', deputy: true });
  expect((await readWorkspace(second.id, business.id)).active).toMatchObject({ role: 'owner', deputy: true });

  // Settings, staff and records work as they do for the owner.
  await act(second, business.id, {
    action: 'business',
    name: 'Bicycle shop',
    senderName: null,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
  });
  const { url } = await act(second, business.id, { action: 'invite', email: third.email, role: 'manager' });
  await act(third, business.id, { action: 'join', token: url.split('.').at(-1) });
  await change(second, business.id, third, { role: 'admin' });
  await change(second, business.id, sam, { permissions: ['export_data'] });
  await businessData(second.id, business.id, { action: 'keep', files: 12, people: 24 });
  expect((await readActivity(second.id, business.id, {})).rows.length).toBeGreaterThan(3);
  expect((await readWorkspace(second.id, business.id)).setup).not.toBeNull();

  // The two things that stay with the owner, and the owner themselves.
  const only = { status: 403, code: 'ownerOnly' };
  await expect(
    businessData(second.id, business.id, { action: 'close', name: 'Bicycle shop' }),
  ).rejects.toMatchObject(only);
  for (const member of [second, sam])
    await expect(
      act(second, business.id, { action: 'transfer-ownership', member: member.id, name: 'Bicycle shop' }),
    ).rejects.toMatchObject(only);
  for (const data of [{ action: 'member', role: 'agent' }, { action: 'revoke' }])
    await expect(act(second, business.id, { ...data, member: owner.id })).rejects.toMatchObject(missing);
  await expect(change(second, business.id, second, { role: 'manager' })).rejects.toMatchObject(denied);
  await expect(act(second, business.id, { action: 'revoke', member: second.id })).rejects.toMatchObject(
    denied,
  );

  // An admin who is not the owner cannot open businesses of their own where that is closed.
  const open = (user: User) =>
    withoutMail(() =>
      act(user, '', {
        action: 'create',
        name: 'Another',
        locale: 'en',
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'blank',
      }),
    );
  await expect(open(second)).rejects.toMatchObject({ code: 'signupClosed' });
  await open(owner);

  // An admin can be made something else again, or removed.
  await change(owner, business.id, third, { role: 'agent' });
  await expect(readActivity(third.id, business.id, {})).rejects.toMatchObject(denied);
  await act(owner, business.id, { action: 'revoke', member: second.id });
  await expect(readWorkspace(second.id, business.id)).rejects.toMatchObject(denied);
  expect((await log(business, 'staff.role')).map(({ detail }) => detail)).toEqual([
    { before: { role: 'manager', scope: 'workspace' }, after: { role: 'admin', scope: 'workspace' } },
    { before: { role: 'manager', scope: 'workspace' }, after: { role: 'admin', scope: 'workspace' } },
    { before: { role: 'admin', scope: 'workspace' }, after: { role: 'agent', scope: 'workspace' } },
  ]);
});

test('PH-W2 · ownership is handed over by typing the name, and the business never has no owner', async () => {
  const [owner, next, other] = await Promise.all(['Leaving owner', 'Next owner', 'Other admin'].map(person));
  const business = await shop(owner, 'Bicycle shop');
  await business.join(next, 'agent');
  await business.join(other, 'manager');
  await change(owner, business.id, other, { role: 'admin' });
  const give = (by: User, to: User, name = 'Bicycle shop') =>
    act(by, business.id, { action: 'transfer-ownership', member: to.id, name });
  await expect(give(owner, next, 'Bicycle')).rejects.toMatchObject({ status: 422, code: 'nameDiffers' });
  await expect(give(owner, owner)).rejects.toMatchObject(missing);
  await expect(give(next, next)).rejects.toMatchObject(denied);
  await give(owner, next);
  expect(await roleOf(business, next)).toMatchObject({ role: 'owner', deputy: false });
  expect(await roleOf(business, owner)).toMatchObject({ role: 'owner', deputy: true });
  expect(await log(business, 'staff.ownership')).toEqual([
    {
      actor: owner.id,
      subject: next.id,
      detail: { before: { role: 'agent' }, after: { role: 'owner' } },
    },
  ]);
  // The new owner decides about the old one, and not the other way round.
  await expect(act(owner, business.id, { action: 'revoke', member: next.id })).rejects.toMatchObject(missing);
  await expect(give(owner, other)).rejects.toMatchObject({ code: 'ownerOnly' });

  // Everything at once: two hand-overs, and admins who remove the people they go to.
  const owners = async () =>
    (
      await business.query<{ user_id: string }>(
        "select user_id from memberships where role='owner' and not deputy and revoked_at is null",
      )
    ).map(({ user_id }) => user_id);
  for (let round = 0; round < 3; round++) {
    const [now] = await owners();
    const [holder, ...rest] = [next, owner, other].sort(
      (a, b) => Number(b.id === now) - Number(a.id === now),
    );
    await Promise.allSettled([
      give(holder, rest[0]),
      give(holder, rest[1]),
      act(rest[0], business.id, { action: 'revoke', member: rest[1].id }),
      change(rest[1], business.id, rest[0], { role: 'agent' }),
    ]);
    expect(await owners()).toHaveLength(1);
    const [left] = await owners();
    const keeper = [next, owner, other].find(({ id }) => id === left)!;
    for (const user of [next, owner, other].filter(({ id }) => id !== left)) {
      if (!(await readWorkspace(user.id, business.id).catch(() => null)))
        await asOwner('update memberships set revoked_at=null where user_id=$1', [user.id]);
      await change(keeper, business.id, user, { role: 'admin' });
    }
  }
});

test('PH-W2 · a team that is archived lets go of its chats, and restoring it brings everything back', async () => {
  const [owner, lead, nick, sara] = await Promise.all(
    ['Archive owner', 'Archive lead', 'Nick Rep', 'Sara Rep'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop');
  await business.join(lead, 'manager');
  for (const rep of [nick, sara]) await business.join(rep, 'agent');
  await act(owner, business.id, { action: 'assign', conversation: business.conversation, member: owner.id });
  const north = await team(owner, business.id, 'North', [lead, nick]);
  await change(owner, business.id, lead, { scope: 'teams' });
  await asOwner('update workspaces set auto_assign=false where id=$1', [business.id]);
  const waits = await chat(business, 'Waits in North', { team: north });
  await chat(business, 'Held by Nick', { team: north, by: nick });
  const all = ['Held by Nick', 'Waits in North'];
  expect([await names(lead, business.id), await names(sara, business.id)]).toEqual([all, []]);

  await expect(act(lead, business.id, { action: 'archive-team', team: north })).rejects.toMatchObject(denied);
  await act(owner, business.id, { action: 'archive-team', team: north });
  // Whoever waits is everyone's now, and what a person holds stays with them.
  expect(await names(sara, business.id)).toEqual(['Waits in North']);
  expect(await names(nick, business.id)).toEqual(all);
  expect(await names(lead, business.id)).toEqual(['Waits in North']);
  const shown = await readWorkspace(owner.id, business.id);
  expect([shown.teams, shown.archivedTeams]).toMatchObject([[], [{ id: north, name: 'North' }]]);
  expect((await readConversation(owner.id, business.id, waits)).conversation).toMatchObject({
    team_id: null,
    team_name: null,
  });
  const inTeam = async (which: string) =>
    (await overview(owner.id, business.id, reportFilters(new URLSearchParams({ team: which })))).enquiries;
  expect(await inTeam('none')).toBe(3);
  await expect(
    act(owner, business.id, {
      action: 'assign',
      conversation: waits,
      member: nick.id,
      team: north,
      note: 'Better placed to help',
    }),
  ).rejects.toMatchObject(missing);
  await expect(change(owner, business.id, sara, { teams: [north] })).rejects.toMatchObject(missing);
  await expect(act(owner, business.id, { action: 'archive-team', team: north })).rejects.toMatchObject(
    missing,
  );

  // New work for that team goes to whoever is there, because no team is waiting for it.
  await asOwner('update workspaces set auto_assign=true where id=$1', [business.id]);
  await asOwner('update memberships set seen_at=now() where user_id=$1', [sara.id]);
  const [{ id: message }] = (await readConversation(sara.id, business.id, waits)).messages;
  await scoped('', business.id, (tx) => routeConversation(tx, business.id, waits, message));
  expect((await readConversation(sara.id, business.id, waits)).conversation.assignee).toBe(sara.id);

  // Another team may take the name meanwhile. Then the old one cannot come back under it.
  const again = await team(owner, business.id, 'north', []);
  const taken = { status: 409, code: 'teamNameUsed' };
  await expect(act(owner, business.id, { action: 'restore-team', team: north })).rejects.toMatchObject(taken);
  await expect(team(owner, business.id, 'NORTH', [])).rejects.toMatchObject(taken);
  await act(owner, business.id, { action: 'team', team: again, name: 'West', members: [] });
  await act(owner, business.id, { action: 'restore-team', team: north });
  expect((await readWorkspace(owner.id, business.id)).teams).toMatchObject([
    { name: 'North', members: [lead.id, nick.id].sort() },
    { name: 'West' },
  ]);
  expect(await names(lead, business.id)).toEqual(all);
  expect((await inTeam(north)) + (await inTeam('none'))).toBe(3);
  expect(await inTeam(north)).toBe(2);
  expect((await log(business, 'team.archived')).map(({ subject }) => subject)).toEqual([north]);
  expect((await log(business, 'team.restored')).map(({ subject }) => subject)).toEqual([north]);
});

test('PH-W2 · handing over a chat or saving a channel while its team is archived does not cut it loose', async () => {
  const [owner, sam] = await Promise.all(['Keep owner', 'Sam Rep'].map(person));
  const business = await shop(owner, 'Bicycle shop');
  await business.join(sam, 'agent');
  const north = await team(owner, business.id, 'North', [sam]);
  const held = await chat(business, 'Held by Sam', { by: sam, team: north });
  const channel = crypto.randomUUID();
  await asOwner(
    `insert into channels (workspace_id,id,integration_id,external_id,kind,name,team_id)
     select workspace_id,$2,id,'INBOX-1','test','Website',$3 from integrations where workspace_id=$1 and kind='commerce'`,
    [business.id, channel, north],
  );
  await act(owner, business.id, { action: 'archive-team', team: north });
  // Both screens show no team by now, and send what they show.
  await act(owner, business.id, {
    action: 'assign',
    conversation: held,
    owner: sam.id,
    member: owner.id,
    team: null,
    note: 'Better placed to help',
  });
  await channelSettings(
    owner.id,
    business.id,
    channelAction.parse({ action: 'channel', id: channel, name: 'Web', team: null }),
  );
  await act(owner, business.id, { action: 'restore-team', team: north });
  expect((await readConversation(owner.id, business.id, held)).conversation).toMatchObject({
    assignee: owner.id,
    team_id: north,
  });
  expect(await business.query('select name,team_id from channels where id=$1', [channel])).toEqual([
    { name: 'Web', team_id: north },
  ]);
  // Taken out of a team that counts, a chat has none.
  await act(owner, business.id, {
    action: 'assign',
    conversation: held,
    member: owner.id,
    team: null,
    note: 'Better placed to help',
  });
  expect(await business.query('select team_id from conversations where id=$1', [held])).toEqual([
    { team_id: null },
  ]);
});

test('PH-W2 · every change is in the activity log in words, and an open screen notices at once', async () => {
  const [owner, sam] = await Promise.all(['Log owner', 'Sam Rep'].map(person));
  const business = await shop(owner, 'Bicycle shop');
  await business.join(sam, 'agent');
  const north = await team(owner, business.id, 'North', []);
  const seen: LiveUpdate[] = [];
  const steps: [string, () => Promise<unknown>, object?][] = [
    ['staffRole', () => change(owner, business.id, sam, { role: 'manager', permissions: [] })],
    [
      'staffRights',
      () => change(owner, business.id, sam, { permissions: ['export_data'] }),
      { permissions: 'export_data' },
    ],
    ['staffTeams', () => change(owner, business.id, sam, { teams: [north] }), { teams: 'North' }],
    [
      'staffRole',
      () => change(owner, business.id, sam, { scope: 'teams' }),
      { role: 'manager', scope: 'teams' },
    ],
    ['teamArchived', () => act(owner, business.id, { action: 'archive-team', team: north })],
    ['teamRestored', () => act(owner, business.id, { action: 'restore-team', team: north })],
  ];
  for (const [did, step, now] of steps) {
    const before = seen.length;
    const stop = await follow(
      sam.id,
      business.id,
      (update) => seen.push(update),
      () => {},
      5,
    );
    await step();
    await expect.poll(() => seen.length, did).toBeGreaterThan(before);
    stop();
    expect((await readActivity(owner.id, business.id, { topic: 'people' })).rows[0]).toMatchObject({
      did,
      person: 'Log owner',
      ...(did.startsWith('staff') && { about: 'Sam Rep' }),
      ...(now && { now }),
    });
  }
  await drainQueue({ workspace_id: business.id } as never);
  await act(owner, business.id, { action: 'transfer-ownership', member: sam.id, name: 'Bicycle shop' });
  expect((await readActivity(sam.id, business.id, { topic: 'people' })).rows[0]).toMatchObject({
    did: 'staffOwner',
    about: 'Sam Rep',
  });
});
