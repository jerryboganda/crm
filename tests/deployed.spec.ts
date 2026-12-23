import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { connect } from 'node:net';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { type APIRequestContext, expect, test } from '@playwright/test';

/*
 * Runs against a service that is already up, through its real proxy, mail and message server. See docs/OPERATIONS.md.
 * CRM_DEPLOYED_DOOR is the local end of a tunnel, for a rehearsal whose names exist nowhere else.
 * CRM_DEPLOYED_HOST is that rehearsal's server in the SSH settings. With it, parts of the service are stopped too.
 * CRM_DEPLOYED_LINKS is the server of a service without mail, where accounts start from the operator's links.
 */
const app = process.env.CRM_DEPLOYED_URL!;
const chat = process.env.CRM_DEPLOYED_CHAT!;
const mail = process.env.CRM_DEPLOYED_MAIL!;
const door = Number(process.env.CRM_DEPLOYED_DOOR);
const host = process.env.CRM_DEPLOYED_HOST;
const links = process.env.CRM_DEPLOYED_LINKS;
const phone = '+201005550123';
const order = `ORDER-${randomBytes(3).toString('hex')}`;
const patient = { timeout: 90_000, intervals: [1000, 2000, 3000] };
test.describe.configure({ mode: 'serial', timeout: 300_000 });

let tunnel: Server | undefined;
let proxy: { server: string } | undefined;
test.beforeAll(async () => {
  if (!door) return;
  tunnel = createServer().on('connect', (_request, client, head) => {
    const far = connect(door, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n');
      far.write(head);
      far.pipe(client).pipe(far);
    });
    for (const end of [far, client]) end.on('error', () => (far.destroy(), client.destroy()));
  });
  await new Promise<void>((resolve) => tunnel!.listen(0, '127.0.0.1', resolve));
  proxy = { server: `http://127.0.0.1:${(tunnel.address() as { port: number }).port}` };
});
test.afterAll(() => tunnel?.close());

type Json = any;
type Business = Awaited<ReturnType<typeof business>>;
let a: Business;
let b: Business;

async function business(open: () => Promise<APIRequestContext>, mark: string, template: string) {
  const request = await open();
  const outside = await open();
  const email = `${mark.toLowerCase()}-${randomBytes(4).toString('hex')}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const send = async (path: string, data: object, workspace = '') => {
    const answer = await request.post(`${app}${path}`, {
      data,
      headers: { origin: app, ...(workspace && { 'x-workspace': workspace }) },
    });
    expect(answer.ok(), `${path} answered ${answer.status()} ${await answer.text()}`).toBeTruthy();
    return answer.json() as Json;
  };
  const account = { email, password, name: `${mark} Owner` };
  if (links) {
    const invite = `docker exec conversation-sales-keeper-1 node scripts/operator.mjs invite ${email}`;
    const said = execFileSync('ssh', [links, invite], { encoding: 'utf8' });
    const token = said.match(/#owner=([0-9a-f]{64})/)![1];
    await send('/api/auth/sign-up/email', { ...account, link: token });
    await send('/api/link', { action: 'claim', token });
  } else {
    await send('/api/auth/sign-up/email', account);
    let link = '';
    await expect(async () => {
      const { messages } = await (await outside.get(`${mail}/api/v1/search?query=to:${email}`)).json();
      const { Text } = await (await outside.get(`${mail}/api/v1/message/${messages[0].ID}`)).json();
      link = Text.match(new RegExp(`${app}/\\S+`))[0];
    }).toPass(patient);
    await request.get(link);
    await send('/api/auth/sign-in/email', { email, password });
  }
  const { totpURI } = await send('/api/auth/two-factor/enable', { password });
  const code = await createOTP(base32.decode(new URL(totpURI).searchParams.get('secret')!)).totp();
  await send('/api/auth/two-factor/verify-totp', { code });
  const { id } = await send('/api/workspace', {
    action: 'create',
    name: `${mark} business`,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template,
  });
  const ask = (path: string, workspace = id) =>
    request.get(`${app}${path}`, { headers: { 'x-workspace': workspace } });
  const read = async (path: string): Promise<Json> => {
    const answer = await ask(path);
    expect(answer.ok(), `${path} answered ${answer.status()}`).toBeTruthy();
    return answer.json();
  };

  let channels: Json;
  await expect(async () => {
    channels = await send(
      '/api/channels',
      { action: 'connect-web', name: `${mark} chat`, site: 'https://shop.example.test', greeting: 'Hello' },
      id,
    );
  }).toPass(patient);
  const site = JSON.stringify(channels).match(/websiteToken[^A-Za-z0-9]+([A-Za-z0-9]{20,})/)![1];
  const page = await (await outside.get(`${chat}/widget?website_token=${site}`)).text();
  const visitor = { 'x-auth-token': page.match(/authToken = '([^']+)'/)![1] };
  const widget = `${chat}/api/v1/widget`;
  const message = (content: string) => ({
    content,
    referer_url: 'https://shop.example.test',
    timestamp: new Date().toString(),
  });
  const begun = await outside.post(`${widget}/conversations?website_token=${site}`, {
    headers: visitor,
    data: {
      contact: { name: `${mark} buyer`, email: 'buyer@example.test', phone_number: phone },
      message: message(`${mark} enquiry`),
    },
  });
  expect(begun.ok(), await begun.text()).toBeTruthy();

  let row: Json;
  await expect(async () => {
    row = (await read('/api/inbox?queue=all')).rows.find((one: Json) =>
      JSON.stringify(one).includes(`${mark} buyer`),
    );
    expect(row).toBeTruthy();
  }).toPass(patient);
  const { key } = await send('/api/integrations', { action: 'new-commerce-key', stopOldKey: true }, id);
  const talk = (): Promise<Json> => read(`/api/conversations/${row.conversation}`);
  return {
    mark,
    id,
    key: key as string,
    conversation: row.conversation as string,
    ask,
    read,
    talk,
    heard: async (text: string) =>
      (await talk()).messages.filter((message: Json) => message.text === text).length,
    letters: async (since: Date) => {
      const { messages } = await (await outside.get(`${mail}/api/v1/search?query=to:operator`)).json();
      return messages
        .filter(({ Created }: Json) => new Date(Created) > since)
        .map(({ Subject, Snippet }: Json) => `${Subject} ${Snippet}`)
        .join('\n') as string;
    },
    act: (data: object) => send('/api/workspace', data, id),
    reply: async (text: string) =>
      send(
        '/api/workspace',
        {
          action: 'reply',
          conversation: row.conversation,
          text,
          lastMessage: (await talk()).latest,
          request: crypto.randomUUID(),
        },
        id,
      ),
    customer: {
      says: (content: string) =>
        outside.post(`${widget}/messages?website_token=${site}`, {
          headers: visitor,
          data: { message: message(content) },
        }),
      sends: (name: string, buffer: Buffer) =>
        outside.post(`${widget}/messages?website_token=${site}`, {
          headers: visitor,
          multipart: {
            'message[attachments][]': { name, mimeType: 'image/png', buffer },
            'message[referer_url]': 'https://shop.example.test',
            'message[timestamp]': new Date().toString(),
          },
        }),
      reads: async () =>
        (await outside.get(`${widget}/messages?website_token=${site}`, { headers: visitor })).text(),
      got: async (text: string) =>
        (
          await (await outside.get(`${widget}/messages?website_token=${site}`, { headers: visitor })).json()
        ).payload.filter(({ content }: Json) => content === text).length,
    },
    event: async (fields: object, signedWith = key as string) => {
      const raw = JSON.stringify({ occurredAt: new Date().toISOString(), ...fields });
      const time = String(Math.floor(Date.now() / 1000));
      return outside.post(`${app}/api/webhooks/merchant/${id}`, {
        headers: {
          'content-type': 'application/json',
          'x-event-time': time,
          'x-event-signature': createHmac('sha256', signedWith).update(`${time}.${raw}`).digest('hex'),
        },
        data: Buffer.from(raw),
      });
    },
  };
}

test('S1.02 and 0.01 · two businesses open by themselves and each hears its own customer', async ({
  playwright,
}) => {
  const open = () => playwright.request.newContext({ proxy, ignoreHTTPSErrors: !!door });
  const health = await (await open()).get(`${app}/api/health`);
  expect(await health.json()).toEqual({ status: 'ready', mode: 'postgres' });
  a = await business(open, 'Amber', 'education');
  b = await business(open, 'Cobalt', 'retail');
  for (const one of [a, b]) {
    const { messages } = await one.talk();
    expect(messages.filter((message: Json) => message.text === `${one.mark} enquiry`)).toHaveLength(1);
    await one.reply(`${one.mark} answer`);
    await expect.poll(one.customer.reads, patient).toContain(`${one.mark} answer`);
    await one.customer.says(`${one.mark} thanks`);
    await expect.poll(async () => JSON.stringify((await one.talk()).messages), patient).toContain('thanks');
    const text = JSON.stringify((await one.talk()).messages);
    expect(text.split(`${one.mark} answer`)).toHaveLength(2);
  }
});

test('0.05 · a customer’s picture is copied privately and opens only for its own business', async () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
    'base64',
  );
  const sent = await a.customer.sends('bag.png', png);
  expect(sent.ok(), await sent.text()).toBeTruthy();
  let file: Json;
  await expect(async () => {
    file = (await a.talk()).messages.flatMap(({ files }: Json) => files).at(-1);
    expect(file).toMatchObject({ name: 'bag.png', ready: true });
  }).toPass(patient);
  const shown = await a.ask(`/api/attachments/${file.id}/view`);
  expect(await shown.body()).toEqual(png);
  expect((await b.ask(`/api/attachments/${file.id}/view`)).status()).toBe(404);
  expect((await b.ask(`/api/attachments/${file.id}/view`, a.id)).status()).toBe(403);
});

test('0.08, 0.10 and S1.05 · a payment counts once, a refund once, and only with the right key', async () => {
  for (const [one, other] of [
    [a, b],
    [b, a],
  ]) {
    const [product] = (await one.read('/api/workspace')).products;
    const deal = await one.act({ action: 'opportunity', conversation: one.conversation, name: 'Deal' });
    const quote = await one.act({ action: 'quote', opportunity: deal.id, product: product.id });
    await one.reply(`${one.mark} offer ${quote.url}`);
    await expect.poll(one.customer.reads, patient).toContain(quote.url);
    const paid = {
      id: 'EVENT-PAID',
      event: 'payment',
      ref: quote.ref,
      orderId: order,
      amount: product.amount,
      currency: product.currency,
    };
    expect((await one.event(paid, other.key)).status()).toBe(401);
    const answers = await Promise.all([one.event(paid), one.event(paid), one.event(paid)]);
    expect(answers.map((answer) => answer.status())).toEqual([200, 200, 200]);
    const back = {
      id: 'EVENT-BACK',
      event: 'refund',
      ref: quote.ref,
      orderId: order,
      refundId: 'BACK-1',
      amount: 100,
      currency: product.currency,
    };
    for (let time = 0; time < 2; time++) {
      const answer = await one.event(back);
      expect(answer.ok(), await answer.text()).toBeTruthy();
    }
    const orders = (await one.talk()).orders.filter((entry: Json) => entry.ref === quote.ref);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ status: 'paid', amount: product.amount, refunded: 100 });
  }
});

test('S1.06 · on the deployed service neither business can see or reach the other', async () => {
  const lists = [
    'activity?',
    'ai',
    'answers',
    'attachments?conversation=:chat',
    'billing',
    'branding',
    'broadcasts?view=list',
    'channels',
    'consent?conversation=:chat',
    `contacts?q=${encodeURIComponent(phone)}`,
    'contacts/:contact',
    'conversations/:chat',
    'data',
    'developers',
    'exports',
    'inbox?queue=all',
    `inbox?queue=all&q=${encodeURIComponent(phone)}`,
    'integrations',
    'offers?conversation=:chat',
    'outreach?view=history',
    'rates',
    'reports/overview?grain=day',
    'reviews?',
    'sales?',
    'saved-replies',
    'saved-views',
    'support',
    'workspace',
  ];
  for (const [mine, theirs] of [
    [a, b],
    [b, a],
  ]) {
    const [me, them] = [(await mine.talk()).contact.id, (await theirs.talk()).contact.id];
    let answered = 0;
    for (const list of lists) {
      const path = (chatId: string, contact: string) =>
        `/api/${list.replace(':chat', chatId).replace(':contact', contact)}`;
      const own = await mine.ask(path(mine.conversation, me));
      const text = await own.text();
      if (own.ok()) answered++;
      for (const secret of [theirs.mark, theirs.id, theirs.conversation, them, theirs.key])
        expect(text, `${list} shows the other business`).not.toContain(secret);
      const across = await mine.ask(path(theirs.conversation, them), theirs.id);
      expect.soft(across.status(), `${list} opened for a stranger`).toBe(403);
      if (list.includes(':')) {
        const guessed = await mine.ask(path(theirs.conversation, them));
        expect.soft([400, 404], `${list} answered for the other record`).toContain(guessed.status());
      }
    }
    expect(answered).toBeGreaterThan(20);
  }
});

test('5.09 and S2.09 · with parts of the service down, nothing is lost or doubled and the operator hears of it', async () => {
  test.skip(!host, 'stops containers, so it needs a rehearsal of its own');
  test.setTimeout(1_500_000);
  const compose = (what: string) =>
    execFileSync('ssh', [host!, `docker compose -p conversation-sales-staging ${what} 2>&1`], {
      encoding: 'utf8',
    });
  const look = () => compose('exec -T keeper node scripts/keeper.mjs look');
  const soon = { timeout: 420_000, intervals: [5000] };
  // The server's clock decides which letters are new.
  const start = new Date(execFileSync('ssh', [host!, 'date -u +%FT%TZ'], { encoding: 'utf8' }).trim());

  compose('stop worker');
  try {
    await a.customer.says('Amber writes to a resting worker');
    await a.reply('Amber held answer');
    await expect
      .poll(() => (look(), a.letters(start)), { timeout: 420_000, intervals: [30_000] })
      .toContain('The worker stopped');
    expect(await a.customer.got('Amber held answer')).toBe(0);
  } finally {
    compose('start worker');
  }
  await expect.poll(() => a.customer.got('Amber held answer'), soon).toBe(1);
  await expect.poll(() => a.heard('Amber writes to a resting worker'), soon).toBe(1);
  await expect
    .poll(() => (look(), a.letters(start)), { timeout: 420_000, intervals: [30_000] })
    .toContain('Working again: the worker');

  compose('stop chat chat-jobs');
  try {
    await a.reply('Amber answer in an outage');
    await new Promise((done) => setTimeout(done, 30_000));
  } finally {
    compose('start chat chat-jobs');
  }
  await expect.poll(() => a.customer.got('Amber answer in an outage').catch(() => 0), soon).toBe(1);

  compose('stop app');
  try {
    expect((await a.customer.says('Amber message nobody delivered')).ok()).toBe(true);
    await new Promise((done) => setTimeout(done, 20_000));
  } finally {
    compose('start app');
  }
  await expect.poll(() => a.heard('Amber message nobody delivered').catch(() => 0), soon).toBe(1);
  await new Promise((done) => setTimeout(done, 60_000));
  for (const text of ['Amber held answer', 'Amber answer in an outage'])
    expect(await a.customer.got(text), text).toBe(1);
  expect(await a.heard('Amber message nobody delivered')).toBe(1);
});
