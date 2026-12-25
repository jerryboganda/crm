import { expect, test } from '@playwright/test';

import { person, type User } from './people';
import { scoped } from '../src/db';
import { changeContact, contactChange, listContacts, readContact, readConversation } from '../src/records';
import { actions, actWorkspace } from '../src/workspace';

const act = (user: User, workspace: string, data: object) =>
  actWorkspace(user, workspace, actions.parse(data)) as Promise<{ id: string; ref: string; url: string }>;
const change = (user: User, workspace: string, contact: string, data: object) =>
  changeContact(user.id, workspace, contact, contactChange.parse(data));
const refused = (work: Promise<unknown>, status: number) => expect(work).rejects.toMatchObject({ status });

async function shop(owner: User) {
  const { id: workspace } = await act(owner, '', {
    action: 'create',
    name: 'Record shop',
    locale: 'en',
    currency: 'GBP',
    template: 'retail',
    timeZone: 'UTC',
  });
  const contact = (await listContacts(owner.id, workspace, {})).rows[0].id;
  const conversation = (await readContact(owner.id, workspace, contact)).contact.conversations[0].id;
  return { workspace, contact, conversation };
}

async function join(owner: User, workspace: string, user: User, role: string) {
  const { url } = await act(owner, workspace, { action: 'invite', email: user.email, role });
  await act(user, workspace, { action: 'join', token: url.split('.').at(-1) });
}

test('1.06 · a customer record joins channels, sales and profile without showing another person’s work', async () => {
  const [owner, agent, finance, outsider] = await Promise.all(
    ['Record owner', 'Record agent', 'Record finance', 'Record outsider'].map(person),
  );
  const { workspace, contact, conversation } = await shop(owner);
  await join(owner, workspace, agent, 'agent');
  await join(owner, workspace, finance, 'finance');
  const second = crypto.randomUUID();
  await scoped(owner.id, workspace, async (tx) => {
    await tx.query(
      `insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,$2,$3,'Second channel',$4)`,
      [workspace, second, contact, agent.id],
    );
    await tx.query(
      `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,$2,$3,'incoming','Hello again')`,
      [workspace, crypto.randomUUID(), second],
    );
  });
  await act(owner, workspace, { action: 'opportunity', conversation, name: 'Private to the owner' });

  const whole = await readContact(owner.id, workspace, contact);
  expect(whole.contact.conversations.map(({ channel }) => channel).sort()).toEqual([
    'Demo inbox',
    'Second channel',
  ]);
  expect(whole.history.map(({ kind }) => kind).sort()).toEqual(['enquiry', 'enquiry', 'opportunity']);
  expect((await listContacts(owner.id, workspace, {})).rows).toHaveLength(1);

  const own = await readContact(agent.id, workspace, contact);
  expect(own.contact.conversations.map(({ id }) => id)).toEqual([second]);
  expect(own.opportunities).toEqual([]);
  expect(JSON.stringify(own)).not.toContain('Private to the owner');
  await refused(readConversation(agent.id, workspace, conversation), 404);
  for (const stranger of [finance, outsider]) {
    await refused(readContact(stranger.id, workspace, contact), 403);
    await refused(listContacts(stranger.id, workspace, {}), 403);
    await refused(readConversation(stranger.id, workspace, second), 403);
  }

  const profile = {
    action: 'profile',
    revision: whole.contact.updated_at,
    name: 'Sam Example',
    country: 'EG',
    language: 'ar',
    interests: ['Evening classes', 'Evening classes'],
    labels: ['Priority'],
  };
  const saved = await change(agent, workspace, contact, profile);
  expect(saved).toMatchObject({ country: 'EG', language: 'ar', interests: ['Evening classes'] });
  await refused(change(owner, workspace, contact, { ...profile, name: 'Stale edit' }), 409);
  await change(owner, workspace, contact, { action: 'add-email', value: 'Sam@Example.test' });
  const again = await change(owner, workspace, contact, { action: 'add-phone', value: '+20 100 555 0199' });
  expect(again.identities.map(({ value, verified }) => [value, verified])).toEqual([
    ['+12025550101', false],
    ['sam@example.test', false],
    ['+201005550199', false],
  ]);
  const email = again.identities.find(({ kind }) => kind === 'email')!;
  await scoped(owner.id, workspace, (tx) =>
    tx.query('update contact_identities set verified_at=now() where id=$1', [email.id]),
  );
  await refused(change(owner, workspace, contact, { action: 'remove-identity', id: email.id }), 409);
  await change(owner, workspace, contact, { action: 'remove-identity', id: again.identities[2].id });

  const log = await scoped(owner.id, workspace, (tx) =>
    tx.query<{ actor: string; action: string }>(
      `select actor,action from tenant_audit where subject=$1 and action like 'contact.%' order by occurred_at`,
      [contact],
    ),
  );
  const views = log.rows.filter(({ action }) => action === 'contact.viewed').map(({ actor }) => actor);
  expect(views.sort()).toEqual([owner.id, agent.id].sort());
  expect(log.rows.filter(({ action }) => action !== 'contact.viewed')).toHaveLength(4);
});

test('0.07 · two package enquiries for one customer keep their own stage, deadline and offer', async () => {
  const owner = await person('Board owner');
  const { workspace, conversation } = await shop(owner);
  const [first, other] = [
    await act(owner, workspace, { action: 'opportunity', conversation, name: 'Evening package' }),
    await act(owner, workspace, { action: 'opportunity', conversation, name: 'Weekend package' }),
  ];
  for (const [opportunity, due] of [
    [first.id, '2040-01-01T10:00:00Z'],
    [other.id, '2040-02-01T10:00:00Z'],
  ])
    await act(owner, workspace, { action: 'followup', opportunity, due, note: 'Call back' });
  const before = await readConversation(owner.id, workspace, conversation);
  const task = before.tasks.find(({ opportunity_id }) => opportunity_id === first.id)!;
  await act(owner, workspace, { action: 'stage', opportunity: first.id, stage: 'Interested' });
  await act(owner, workspace, {
    action: 'followup',
    opportunity: first.id,
    task: task.id,
    due: '2040-03-01T10:00:00Z',
    note: 'Call later',
    reason: 'Asked us to wait',
  });
  const after = await readConversation(owner.id, workspace, conversation);
  const rest = (record: typeof before) => ({
    deal: record.opportunities.find(({ id }) => id === other.id),
    tasks: record.tasks.filter(({ opportunity_id }) => opportunity_id === other.id),
  });
  expect(after.opportunities.find(({ id }) => id === first.id)?.stage).toBe('Interested');
  expect(rest(after)).toEqual(rest(before));
});

test('1.06 · older messages load page by page without a gap or a repeat', async () => {
  const owner = await person('Timeline owner');
  const { workspace, conversation } = await shop(owner);
  await scoped(owner.id, workspace, (tx) =>
    tx.query(
      `insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
       select $1,gen_random_uuid(),$2,'incoming','Message '||n,now()-interval '1 hour' from generate_series(1,230) n`,
      [workspace, conversation],
    ),
  );
  const seen: string[] = [];
  let page = await readConversation(owner.id, workspace, conversation);
  for (;;) {
    seen.unshift(...page.messages.map(({ id }) => id));
    if (!page.earlier) break;
    page = await readConversation(owner.id, workspace, conversation, seen[0]);
  }
  expect(seen).toHaveLength(231);
  expect(new Set(seen).size).toBe(231);
});
