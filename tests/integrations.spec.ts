import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';

import { person } from './people';
import { scoped } from '../src/db';
import { credentialsFor, integrations } from '../src/integrations';
import { receiveMerchant, signMerchant } from '../src/merchant';
import { open, seal } from '../src/vault';

async function workspaceFor(role = 'owner') {
  const workspace = crypto.randomUUID();
  const user = (await person('Integration owner')).id;
  await scoped(user, workspace, async (tx) => {
    await tx.query("insert into workspaces (id,name,locale,currency) values ($1,'Keys','en','GBP')", [
      workspace,
    ]);
    await tx.query("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,$3,'Person')", [
      workspace,
      user,
      role,
    ]);
  });
  return { workspace, user };
}

test('S1.05 · a sealed credential opens only for its own row and survives a master key change', async () => {
  const previous = process.env.CRM_CREDENTIAL_KEYS;
  const [first, second] = [1, 2].map((version) => `${version}:${randomBytes(32).toString('base64')}`);
  try {
    process.env.CRM_CREDENTIAL_KEYS = first;
    const sealed = await seal('row-a', 'client secret ✓');
    expect(sealed).not.toContain('client');
    process.env.CRM_CREDENTIAL_KEYS = `${first},${second}`;
    expect(await open('row-a', sealed)).toBe('client secret ✓');
    expect((await seal('row-a', 'client secret ✓')).split('.')[0]).toBe('2');
    await expect(open('row-b', sealed)).rejects.toThrow();
    process.env.CRM_CREDENTIAL_KEYS = second;
    await expect(open('row-a', sealed)).rejects.toThrow('No key opens this credential');
    process.env.CRM_CREDENTIAL_KEYS = '1:c2hvcnQ=';
    await expect(seal('row-a', 'x')).rejects.toThrow('32-byte');
  } finally {
    if (previous === undefined) delete process.env.CRM_CREDENTIAL_KEYS;
    else process.env.CRM_CREDENTIAL_KEYS = previous;
  }
});

test('S1.05 and 1.09 · each workspace rotates and revokes its own signing key', async () => {
  const alpha = await workspaceFor();
  const beta = await workspaceFor();
  const manager = await workspaceFor('manager');
  const create = async ({ user, workspace }: typeof alpha, stopOldKey = false) =>
    (await integrations(user, workspace, { action: 'new-commerce-key', stopOldKey })).key!;
  const deliver = (workspace: string, key: string) => {
    const time = String(Math.floor(Date.now() / 1000));
    const raw = JSON.stringify({
      id: crypto.randomUUID(),
      ref: '0'.repeat(32),
      occurredAt: new Date().toISOString(),
      event: 'payment',
      amount: 100,
      currency: 'GBP',
      orderId: 'order-1',
    });
    return receiveMerchant(workspace, time, signMerchant(key, time, raw), raw);
  };
  const denied = { status: 401 };

  await expect(deliver(alpha.workspace, 'a'.repeat(64))).rejects.toMatchObject(denied);
  const first = await create(alpha);
  const other = await create(beta);
  await expect(deliver(alpha.workspace, first)).resolves.toBeTruthy();
  await expect(deliver(alpha.workspace, other)).rejects.toMatchObject(denied);
  await expect(deliver(beta.workspace, first)).rejects.toMatchObject(denied);

  const second = await create(alpha);
  await expect(deliver(alpha.workspace, first)).resolves.toBeTruthy();
  const third = await create(alpha, true);
  for (const stopped of [first, second])
    await expect(deliver(alpha.workspace, stopped)).rejects.toMatchObject(denied);
  await expect(deliver(alpha.workspace, third)).resolves.toBeTruthy();

  const listed = await integrations(alpha.user, alpha.workspace);
  expect(listed.key).toBeUndefined();
  expect(listed.connected).toHaveLength(1);
  const stored = await scoped(alpha.user, alpha.workspace, (tx) =>
    tx.query('select sealed from integration_credentials'),
  );
  for (const key of [first, second, third]) expect(JSON.stringify([stored.rows, listed])).not.toContain(key);

  await expect(integrations(beta.user, alpha.workspace)).rejects.toMatchObject({ status: 403 });
  await expect(integrations(manager.user, manager.workspace)).rejects.toMatchObject({ status: 403 });
  await expect(
    integrations(beta.user, beta.workspace, { action: 'disconnect', id: listed.connected[0].id }),
  ).rejects.toMatchObject({ status: 404 });
  await integrations(alpha.user, alpha.workspace, { action: 'disconnect', id: listed.connected[0].id });
  await expect(deliver(alpha.workspace, third)).rejects.toMatchObject(denied);
  await expect(deliver(beta.workspace, other)).resolves.toBeTruthy();
});

test('S1.05 · reconnecting a message inbox keeps one account and archives removed inboxes', async () => {
  const { user, workspace } = await workspaceFor();
  const connect = (account: number, inboxes: number[], secret: string) =>
    integrations(user, workspace, { action: 'connect-chatwoot', account, inboxes, secret });
  await connect(17, [9, 10], 'first-signing-secret-000000');
  await expect(connect(18, [9], 'other-signing-secret-000000')).rejects.toMatchObject({
    code: 'alreadyConnected',
  });
  const { connected } = await connect(17, [10, 11], 'second-signing-secret-00000');
  expect(connected).toMatchObject([{ kind: 'chatwoot', external_id: '17', channels: 2 }]);
  await scoped(user, workspace, async (tx) => {
    expect((await credentialsFor(tx, workspace, 'chatwoot'))!.secrets).toEqual([
      'second-signing-secret-00000',
      'first-signing-secret-000000',
    ]);
  });
});
