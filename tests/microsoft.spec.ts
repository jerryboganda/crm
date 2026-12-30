import { expect, test } from '@playwright/test';
import { act } from './commerce';
import { fakeMicrosoft } from './fake-microsoft';
import { liveShops } from './live-shop';
import { person, takesTurns } from './people';
import { readAll } from './records-of';
import { catchUp } from '../src/catch-up';
import { channelAction, channelSettings } from '../src/channel-settings';
import { scoped } from '../src/db';
import { fetchMail, finishMicrosoft, sendByMail } from '../src/microsoft';

takesTurns(test);
const live = liveShops(test);

const mailbox = 'sales@contoso.example.test';
let microsoft: Awaited<ReturnType<typeof fakeMicrosoft>>;
test.beforeAll(async () => {
  microsoft = await fakeMicrosoft([mailbox]);
  process.env.CRM_MICROSOFT_LOGIN_URL = microsoft.url;
  process.env.CRM_GRAPH_URL = `${microsoft.url}/v1.0`;
});
test.afterAll(async () => {
  delete process.env.CRM_MICROSOFT_LOGIN_URL;
  delete process.env.CRM_GRAPH_URL;
  await microsoft.close();
});

const app = 'http://127.0.0.1:3100';
const connect = {
  action: 'connect-microsoft',
  name: 'Shared mail',
  mailbox,
  tenant: 'contoso.onmicrosoft.com',
  clientId: '11111111-2222-4333-8444-555555555555',
  clientSecret: 'graph-client-secret',
};

test('C6 · a shared Microsoft 365 mailbox is signed in to, answered through Graph, and stops when the permission goes', async () => {
  const at = await live.shop('Graph shop');
  const settings = (action?: object) =>
    channelSettings(at.owner.id, at.workspace, action && channelAction.parse(action), app);
  const ask = async () => {
    const answer = (await settings(connect)) as { signInAt: string };
    const page = new URL(answer.signInAt);
    expect(page.pathname).toBe('/contoso.onmicrosoft.com/oauth2/v2.0/authorize');
    expect(page.searchParams.get('scope')).toContain('Mail.Send.Shared');
    expect(page.searchParams.get('code_challenge_method')).toBe('S256');
    expect(page.searchParams.get('redirect_uri')).toBe(`${app}/api/microsoft/callback`);
    expect(answer.signInAt).not.toContain('graph-client-secret');
    return microsoft.approve(answer.signInAt);
  };

  // Only the person who asked can finish, and only once.
  const first = await ask();
  const stranger = await person('Graph stranger');
  await expect(finishMicrosoft(stranger.id, first.state, first.code)).rejects.toMatchObject({ status: 403 });
  expect(await finishMicrosoft(at.owner.id, first.state, first.code)).toBe('connected');
  expect(await finishMicrosoft(at.owner.id, first.state, first.code)).toBe('expired');
  const line = async () => (await settings()).channels.find(({ kind }) => kind === 'email')!;
  expect(await line()).toMatchObject({
    address: mailbox,
    state: 'connected',
    microsoft: { tenant: 'contoso.onmicrosoft.com', problem: null },
  });
  const [{ id: account }] = (
    await scoped('', at.workspace, (tx) =>
      tx.query<{ id: string }>('select id from mail_accounts where channel_id is not null'),
    )
  ).rows;
  const read = async () => {
    await fetchMail({ workspace_id: at.workspace, subject: account } as never);
    await catchUp({ workspace_id: at.workspace } as never);
    return (await readAll(at.owner.id, at.workspace)).filter(
      ({ conversation }) => conversation.kind === 'email',
    );
  };

  const opening = microsoft.deliver(mailbox, {
    from: { address: 'mona@example.test', name: 'Mona Adel' },
    subject: 'A question about delivery',
    html: '<p>Do you deliver on Friday?</p>',
    files: [{ name: 'order.pdf', contentType: 'application/pdf', bytes: Buffer.from('%PDF-1.4 order') }],
  });
  let [record] = await read();
  expect(record.conversation.subject).toBe('A question about delivery');
  expect(record.messages.map(({ text }) => text)).toContain('Do you deliver on Friday?');
  // Reading again adds nothing.
  [record] = await read();
  expect(record.messages.filter(({ direction }) => direction === 'incoming')).toHaveLength(1);

  const sent = (await act(at.owner, at.workspace, {
    action: 'reply',
    conversation: record.conversation.id,
    text: 'Yes, we deliver on Friday.',
    lastMessage: record.latest,
    request: crypto.randomUUID(),
  })) as { id: string };
  await live.work();
  expect(microsoft.sent).toHaveLength(1);
  expect(microsoft.sent[0]).toMatchObject({
    to: ['mona@example.test'],
    subject: expect.stringContaining('A question about delivery'),
  });
  expect(microsoft.sent[0].html).toContain('Yes, we deliver on Friday.');
  expect(microsoft.sent[0].html).toContain('Do you deliver on Friday?');
  // A second try for the same message sends nothing more.
  await sendByMail(at.workspace, account, sent.id, {
    html: '<p>Again</p>',
    cc: [],
    subject: null,
    files: [],
  });
  expect(microsoft.sent).toHaveLength(1);

  // After a letter from somebody in copy, the reply still goes to the customer.
  microsoft.deliver(mailbox, {
    from: { address: 'colleague@example.test' },
    conversationId: opening.conversationId,
    html: '<p>Adding a note.</p>',
  });
  [record] = await read();
  await act(at.owner, at.workspace, {
    action: 'reply',
    conversation: record.conversation.id,
    text: 'Thank you both.',
    lastMessage: record.latest,
    request: crypto.randomUUID(),
  });
  await live.work();
  expect(microsoft.sent[1].to).toEqual(['mona@example.test']);

  microsoft.revoke();
  await fetchMail({ workspace_id: at.workspace, subject: account } as never);
  expect(await line()).toMatchObject({ state: 'attention', microsoft: { problem: 'signIn' } });

  // Signing in again keeps the line and its chats.
  const again = await ask();
  expect(await finishMicrosoft(at.owner.id, again.state, again.code)).toBe('connected');
  expect(await line()).toMatchObject({ state: 'connected', microsoft: { problem: null } });
  expect((await read())[0].conversation.id).toBe(record.conversation.id);
});

test('C6 · a sign-in that cannot open the mailbox connects nothing', async () => {
  const at = await live.shop('Graph refused');
  const { signInAt } = (await channelSettings(
    at.owner.id,
    at.workspace,
    channelAction.parse({ ...connect, mailbox: 'private@contoso.example.test' }),
    app,
  )) as { signInAt: string };
  const { code, state } = microsoft.approve(signInAt);
  expect(await finishMicrosoft(at.owner.id, state, code)).toBe('noAccess');
  const { channels } = await channelSettings(at.owner.id, at.workspace);
  expect(channels.filter(({ kind }) => kind === 'email')).toHaveLength(0);
});
