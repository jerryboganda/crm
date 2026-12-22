import { expect, test } from '@playwright/test';
import { person } from './people';
import { scoped } from '../src/db';
import { cancelInvitation } from '../src/invitations';
import { actWorkspace, readWorkspace } from '../src/workspace';

type Person = Awaited<ReturnType<typeof person>>;
const create = (owner: Person, name: string, request = crypto.randomUUID()) =>
  actWorkspace(owner, '', {
    action: 'create',
    name,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'blank',
    request,
  }) as Promise<{ id: string }>;
const joinToken = (url: string) => new URL(url).hash.split('.')[1];

test('S1.01 · a repeated signup request makes one business, and two businesses stay apart', async () => {
  const [owner, other] = await Promise.all(['Setup owner', 'Other owner'].map(person));
  const request = crypto.randomUUID();
  const answers = await Promise.all([
    create(owner, 'First business', request),
    create(owner, 'First business', request),
  ]);
  answers.push(await create(owner, 'First business', request));
  expect(new Set(answers.map(({ id }) => id)).size).toBe(1);
  await expect(create(other, 'Taken over', request)).rejects.toMatchObject({ status: 403 });
  const second = await create(owner, 'Second business');
  const { workspaces } = await readWorkspace(owner.id, second.id);
  expect(workspaces.map(({ name }) => name)).toEqual(['First business', 'Second business']);
  expect((await readWorkspace(other.id, '')).workspaces).toEqual([]);
});

test('S1.01 · two roles are invited once each, and a repeat refreshes the same invitation', async () => {
  const [owner, agent, manager, stranger] = await Promise.all(
    ['Inviting owner', 'New agent', 'New manager', 'Stranger'].map(person),
  );
  const { id } = await create(owner, 'Inviting business');
  const invite = (to: Person, role: 'agent' | 'manager') =>
    actWorkspace(owner, id, { action: 'invite', email: to.email, role }) as Promise<{
      id: string;
      url: string;
    }>;
  const first = await invite(agent, 'agent');
  const repeat = await invite(agent, 'agent');
  expect(repeat).toEqual(first);
  const forManager = await invite(manager, 'manager');
  expect((await readWorkspace(owner.id, id)).invitations).toHaveLength(2);

  await expect(
    actWorkspace({ ...stranger, emailVerified: true }, id, { action: 'join', invitation: first.id }),
  ).rejects.toMatchObject({ code: 'invitationClosed' });
  await expect(actWorkspace(agent, id, { action: 'join', invitation: first.id })).rejects.toMatchObject({
    code: 'denied',
  });
  expect(
    (await readWorkspace(agent.id, '', { verifiedEmail: agent.email.toUpperCase() })).invited,
  ).toMatchObject([{ workspace_id: id, business: 'Inviting business', role: 'agent' }]);
  await actWorkspace({ ...agent, emailVerified: true }, id, { action: 'join', invitation: first.id });
  await actWorkspace(manager, id, { action: 'join', token: joinToken(forManager.url) });
  await expect(
    actWorkspace(manager, id, { action: 'join', token: joinToken(forManager.url) }),
  ).rejects.toMatchObject({ code: 'invitationClosed' });
  const { staff, invitations } = await readWorkspace(owner.id, id);
  expect(staff!.map(({ role }) => role).sort()).toEqual(['agent', 'manager', 'owner']);
  expect(invitations).toEqual([]);
  expect((await readWorkspace(agent.id, '', { verifiedEmail: agent.email })).invited).toEqual([]);
});

test('S1.01 · a cancelled or expired invitation stops working at once', async () => {
  const [owner, late] = await Promise.all(['Careful owner', 'Late joiner'].map(person));
  const { id } = await create(owner, 'Careful business');
  const invite = async () =>
    (await actWorkspace(owner, id, { action: 'invite', email: late.email, role: 'agent' })) as {
      id: string;
      url: string;
    };
  const join = (url: string) => actWorkspace(late, id, { action: 'join', token: joinToken(url) });
  const cancelled = await invite();
  await actWorkspace(owner, id, { action: 'cancel-invitation', invitation: cancelled.id });
  await expect(join(cancelled.url)).rejects.toMatchObject({ code: 'invitationClosed' });
  await expect(
    scoped(owner.id, id, (tx) => cancelInvitation(tx, id, owner.id, cancelled.id)),
  ).rejects.toMatchObject({
    status: 404,
  });
  const expired = await invite();
  expect(expired.id).not.toBe(cancelled.id);
  await scoped('', id, (tx) =>
    tx.query("update invitations set expires_at=now()-interval '1 minute' where id=$1", [expired.id]),
  );
  await expect(join(expired.url)).rejects.toMatchObject({ code: 'invitationClosed' });
  const renewed = await invite();
  expect(renewed.id).toBe(expired.id);
  await join(renewed.url);
});

test('S1.09 · setup shows real progress, survives a pause and cannot finish early', async () => {
  const [owner, agent] = await Promise.all(['Guided owner', 'Guided agent'].map(person));
  const { id } = await create(owner, 'Guided business');
  const act = (action: Parameters<typeof actWorkspace>[2]) => actWorkspace(owner, id, action);
  const setup = async () => (await readWorkspace(owner.id, id)).setup!;
  expect(await setup()).toMatchObject({
    catalogue: false,
    pipeline: false,
    channel: false,
    team: false,
    reply: false,
    finished: false,
  });
  await expect(act({ action: 'finish-setup' })).rejects.toMatchObject({ code: 'setupOpen' });
  await act({ action: 'product', sku: 'ONE', name: 'First item', amount: 1000 });
  await act({ action: 'pipeline', pipeline: 'education' });
  const channels = await Promise.all([act({ action: 'test-channel' }), act({ action: 'test-channel' })]);
  expect(channels[0]).toEqual(channels[1]);
  await act({ action: 'skip-setup', step: 'team', skip: true });
  expect(await setup()).toMatchObject({
    catalogue: true,
    pipelineChosen: 'education',
    channel: true,
    team: false,
    skipped: ['team'],
    testConversation: (channels[0] as { id: string }).id,
  });
  await expect(act({ action: 'finish-setup' })).rejects.toMatchObject({ code: 'setupOpen' });
  const conversation = (channels[0] as { id: string }).id;
  const { rows } = await scoped('', id, (tx) => tx.query<{ id: string }>('select id from messages'));
  await act({
    action: 'reply',
    conversation,
    text: 'Our first item is ready.',
    lastMessage: rows[0].id,
    request: crypto.randomUUID(),
  });
  await act({ action: 'finish-setup' });
  expect(await setup()).toMatchObject({ reply: true, finished: true });

  await act({ action: 'invite', email: agent.email, role: 'agent' }).then((sent) =>
    actWorkspace(agent, id, { action: 'join', token: joinToken((sent as unknown as { url: string }).url) }),
  );
  expect((await readWorkspace(agent.id, id)).setup).toBeNull();
  await expect(actWorkspace(agent, id, { action: 'pipeline', pipeline: 'retail' })).rejects.toMatchObject({
    status: 403,
  });
});
