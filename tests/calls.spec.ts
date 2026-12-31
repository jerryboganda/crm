import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { liveShops } from './live-shop';
import { person, takesTurns } from './people';
import { readAll } from './records-of';
import { actCall, callAction, readCalls } from '../src/calls';
import { channelAction, channelSettings } from '../src/channel-settings';
import { confirmHook, receiveWhatsapp } from '../src/history';

takesTurns(test);
const live = liveShops(test);

/** The app secret that the stand-in message server checks what it is passed against. */
const secret = 'local-only-app-secret';
const offer = 'v=0\r\no=meta 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';

const asked: { path: string; body: any }[] = [];
let permission = 'temporary';
/** Refuses the next request to deliver to this app. */
let refuses = false;
let graph: ReturnType<typeof createServer>;
test.beforeAll(async () => {
  graph = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    const body = raw ? JSON.parse(raw) : null;
    asked.push({ path: request.url!, body });
    if (refuses && body?.webhook_configuration?.override_callback_uri.includes('/api/webhooks/')) {
      refuses = false;
      return void response.writeHead(400, { 'content-type': 'application/json' }).end('{}');
    }
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(
        JSON.stringify(
          request.url!.includes('call_permissions')
            ? { permission: { status: permission } }
            : body?.action === 'connect'
              ? { calls: [{ id: 'wacid.out' }] }
              : { success: true },
        ),
      );
  });
  await new Promise<void>((resolve) => graph.listen(0, '127.0.0.1', resolve));
  process.env.CRM_META_GRAPH_URL = `http://127.0.0.1:${(graph.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
  delete process.env.CRM_META_GRAPH_URL;
  await new Promise((resolve) => graph.close(resolve));
});

test('A7 · WhatsApp calls ring the staff, are answered, missed and placed, and stand in the chat', async () => {
  const at = await live.shop('Calling shop', `+4477009${Math.floor(1e5 + Math.random() * 8.9e5)}`);
  const inbox = live.server.items.inboxes.find(({ id }) => id === at.inbox.id)!;
  inbox.provider_config = {
    api_key: 'cloud-key',
    phone_number_id: '555',
    business_account_id: '777',
    app_secret: secret,
    webhook_verify_token: 'chatwoot-verify',
  };
  const settings = (action?: object) =>
    channelSettings(at.owner.id, at.workspace, action && channelAction.parse(action));
  const channel = (await settings()).channels.find(({ kind }) => kind === 'whatsapp')!.id;

  // A switch-on that fails leaves every delivery going to the message server.
  refuses = true;
  await expect(settings({ action: 'channel-calls', id: channel, on: true })).rejects.toMatchObject({
    code: 'callRefused',
  });
  expect(asked.at(-1)!.body.webhook_configuration.verify_token).toBe('chatwoot-verify');
  expect((await settings()).channels.find(({ id }) => id === channel)!.calls).toBe(false);
  asked.length = 0;

  const on = await settings({ action: 'channel-calls', id: channel, on: true });
  expect(on.channels.find(({ id }) => id === channel)!.calls).toBe(true);
  expect(asked.find(({ path }) => path === '/555/settings')!.body).toEqual({
    calling: { status: 'ENABLED' },
  });
  expect(asked.find(({ path }) => path === '/777/subscribed_apps')!.body.subscribed_fields).toContain(
    'calls',
  );
  const hook = asked.find(({ path }) => path === '/555')!.body.webhook_configuration;
  expect(hook.override_callback_uri).toContain(`/api/webhooks/whatsapp/${at.workspace}/${channel}`);
  const proof = new URLSearchParams({
    'hub.mode': 'subscribe',
    'hub.verify_token': hook.verify_token,
    'hub.challenge': 'proof',
  });
  expect(await (await confirmHook(at.workspace, channel, proof)).text()).toBe('proof');

  const deliver = (field: string, value: object, key = secret) => {
    const raw = Buffer.from(JSON.stringify({ entry: [{ changes: [{ field, value }] }] }));
    const request = new Request('http://127.0.0.1/hook', {
      method: 'POST',
      headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', key).update(raw).digest('hex')}` },
    });
    return receiveWhatsapp(at.workspace, channel, request, raw);
  };
  const caller = '447700900999';
  const calling = (id: string) =>
    deliver('calls', {
      contacts: [{ wa_id: caller, profile: { name: 'Caller Carol' } }],
      calls: [
        {
          id,
          from: caller,
          event: 'connect',
          direction: 'USER_INITIATED',
          session: { sdp_type: 'offer', sdp: offer },
        },
      ],
    });
  const over = (id: string) => deliver('calls', { calls: [{ id, event: 'terminate', status: 'COMPLETED' }] });
  const act = (action: object) => actCall(at.owner.id, at.workspace, callAction.parse(action));
  const mine = () => readCalls(at.owner.id, at.workspace);
  const chat = async () =>
    (await readAll(at.owner.id, at.workspace)).find(({ contact }) => contact.name === 'Caller Carol')!;

  await expect(deliver('calls', {}, 'another secret')).rejects.toMatchObject({ status: 401 });
  await calling('wacid.one');
  await calling('wacid.one');
  let { calls, on: shown } = await mine();
  expect(shown).toBe(true);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ state: 'ringing', name: 'Caller Carol', number: `+${caller}`, offer });
  expect(live.server.relayed).toHaveLength(0);
  const stranger = await person('Call stranger');
  await expect(readCalls(stranger.id, at.workspace)).rejects.toMatchObject({ status: 403 });

  await act({ action: 'answer', id: calls[0].id, sdp: offer });
  expect(asked.filter(({ path }) => path === '/555/calls').map(({ body }) => body.action)).toEqual([
    'pre_accept',
    'accept',
  ]);
  await expect(act({ action: 'answer', id: calls[0].id, sdp: offer })).rejects.toMatchObject({
    code: 'callTaken',
  });
  expect((await mine()).calls[0]).toMatchObject({ state: 'answered', mine: true, offer });
  await over('wacid.one');
  expect((await mine()).calls).toHaveLength(0);
  let record = await chat();
  expect(record.messages.at(-1)!.call).toMatchObject({ direction: 'incoming', state: 'ended' });
  expect(record.waiting).toBeFalsy();
  expect(record.conversation.callable).toBe(true);

  await calling('wacid.two');
  await over('wacid.two');
  record = await chat();
  expect(record.messages.at(-1)).toMatchObject({
    direction: 'incoming',
    text: 'Missed call',
    call: { state: 'missed' },
  });
  expect(record.waiting).toBeTruthy();

  // Calling back needs the customer's permission, and answering it settles the missed call.
  permission = 'no_permission';
  const conversation = record.conversation.id;
  expect(await act({ action: 'call', conversation, sdp: offer })).toEqual({ permission: false });
  await act({ action: 'ask', conversation });
  expect(asked.at(-1)).toMatchObject({
    path: '/555/messages',
    body: { to: caller, interactive: { type: 'call_permission_request' } },
  });
  permission = 'temporary';
  await act({ action: 'call', conversation, sdp: offer });
  await deliver('calls', {
    calls: [
      {
        id: 'wacid.out',
        event: 'connect',
        direction: 'BUSINESS_INITIATED',
        session: { sdp_type: 'answer', sdp: offer },
      },
    ],
  });
  ({ calls } = await mine());
  expect(calls[0]).toMatchObject({ direction: 'outgoing', state: 'ringing', answer: offer, mine: true });
  await deliver('calls', { statuses: [{ id: 'wacid.out', type: 'call', status: 'ACCEPTED' }] });
  await act({ action: 'end', id: calls[0].id });
  expect(asked.at(-1)!.body).toMatchObject({ action: 'terminate', call_id: 'wacid.out' });
  record = await chat();
  expect(record.messages.at(-1)!.call).toMatchObject({ direction: 'outgoing', state: 'ended' });
  expect(record.waiting).toBeFalsy();

  // Meta cannot move a live call, so it ends and the colleague gets the chat to call back.
  const mate = await live.colleague(at, 'Call Mate');
  await calling('wacid.three');
  const live3 = (await mine()).calls[0].id;
  await act({ action: 'answer', id: live3, sdp: offer });
  await expect(act({ action: 'handover', id: live3, member: stranger.id })).rejects.toMatchObject({
    code: 'cannotHold',
  });
  expect((await mine()).calls[0]).toMatchObject({ state: 'answered' });
  await act({ action: 'handover', id: live3, member: mate.id });
  expect(asked.at(-1)!.body).toMatchObject({ action: 'terminate', call_id: 'wacid.three' });
  expect((await chat()).conversation.assignee).toBe(mate.id);

  // Everything that is not a call still reaches the message server.
  await deliver('messages', { messaging_product: 'whatsapp', messages: [] });
  expect(live.server.relayed).toHaveLength(1);

  await settings({ action: 'channel-calls', id: channel, on: false });
  expect(asked.at(-2)!.body.webhook_configuration.verify_token).toBe('chatwoot-verify');
  expect(asked.at(-1)!.body).toEqual({ calling: { status: 'DISABLED' } });
  await expect(deliver('calls', {})).rejects.toMatchObject({ status: 401 });
});
