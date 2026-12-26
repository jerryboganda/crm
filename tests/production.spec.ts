import { createServer, type Server } from 'node:net';
import { expect, test } from '@playwright/test';
import { mailPort } from '../playwright.config';
import { asOwner } from './people';

const local = process.env.CRM_TEST_ORIGIN!;
const publicOrigin = 'https://crm.example.test';
const mails: string[] = [];
let sink: Server;

// A minimal SMTP receiver, so the real mail transport runs without any outside service.
test.beforeAll(async () => {
  sink = createServer((socket) => {
    let data: string | undefined;
    let buffer = '';
    socket.write('220 sink\r\n');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk.toString('latin1');
      for (let end; (end = buffer.indexOf('\r\n')) >= 0;) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== undefined) {
          if (line === '.') {
            mails.push(data);
            data = undefined;
            socket.write('250 stored\r\n');
          } else data += `${line}\r\n`;
        } else if (/^DATA/i.test(line)) {
          data = '';
          socket.write('354 send\r\n');
        } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => sink.listen(mailPort, '127.0.0.1', resolve));
});
test.afterAll(() => sink.close());

function mailText(raw: string) {
  const [head, ...body] = raw.split('\r\n\r\n');
  const text = body.join('\r\n\r\n');
  return /transfer-encoding: base64/i.test(head)
    ? Buffer.from(text, 'base64').toString('utf8')
    : Buffer.from(
        text
          .replace(/=\r\n/g, '')
          .replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))),
        'latin1',
      ).toString('utf8');
}

const post = (path: string, data: object, headers: Record<string, string> = {}) =>
  fetch(`${local}${path}`, {
    method: 'POST',
    redirect: 'manual',
    body: JSON.stringify(data),
    headers: { 'content-type': 'application/json', origin: publicOrigin, ...headers },
  });

test('S1.05 · the production build enforces its policy headers and still runs', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  const response = (await page.goto('/'))!;
  const headers = response.headers();
  const policy = headers['content-security-policy'];
  const nonce = /'nonce-([a-f0-9]{32})'/.exec(policy)![1];
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toContain('unsafe-eval');
  expect(headers).toMatchObject({
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'same-origin',
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
  });
  expect(headers['x-powered-by']).toBeUndefined();
  expect(await response.text()).toContain(`nonce="${nonce}"`);
  // The front page proves that its script runs only when a press moves the example sale.
  const step = page.locator('.sale button').first();
  const before = await step.innerText();
  await step.click();
  await expect(step).not.toHaveText(before);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeVisible();
  expect(problems.filter((text) => !text.includes('401'))).toEqual([]);
  const again = await fetch(local);
  expect(again.headers.get('content-security-policy')).not.toContain(nonce);
});

test('1.09 · production verifies email, secures the session and limits password guesses', async () => {
  const email = `owner-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const from = (address: string) => ({ 'x-forwarded-for': `198.51.100.1, ${address}, 172.18.0.2` });
  expect((await fetch(`${local}/api/workspace`)).status).toBe(401);
  const signup = await post(
    '/api/auth/sign-up/email',
    { name: 'Owner', email, password },
    from('203.0.113.1'),
  );
  expect(signup.status, await signup.text()).toBe(200);
  await expect.poll(() => mails.length).toBe(1);
  const text = mailText(mails[0]);
  expect(text).toContain('Open this link to confirm your email');
  expect(text).toContain('افتح هذا الرابط لتأكيد بريدك');
  const link = new URL(/https:\/\/\S+/.exec(text)![0]);
  expect(link.origin).toBe(publicOrigin);

  const early = await post('/api/auth/sign-in/email', { email, password }, from('203.0.113.2'));
  expect(early.status).toBe(403);
  expect((await fetch(`${local}${link.pathname}${link.search}`, { redirect: 'manual' })).status).toBe(302);
  const signin = await post('/api/auth/sign-in/email', { email, password }, from('203.0.113.3'));
  expect(signin.status).toBe(200);
  const cookies = signin.headers.getSetCookie();
  const session = cookies.find((value) => value.startsWith('__Secure-better-auth.session_token='))!;
  expect(session).toMatch(/; Secure/i);
  expect(session).toMatch(/; HttpOnly/i);

  const signed = { cookie: session.split(';')[0], 'x-workspace': crypto.randomUUID() };
  const create = {
    action: 'create',
    name: 'Live',
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  };
  expect((await post('/api/workspace', create, signed)).status).toBe(200);
  const simulated = await post('/api/workspace', { action: 'sandbox-payment', ref: '0'.repeat(32) }, signed);
  expect(simulated.status).toBe(404);
  const foreign = await post('/api/workspace', create, { ...signed, origin: 'https://evil.example' });
  expect(foreign.status).toBe(403);

  // Live updates have to arrive as they happen, so nothing may hold the stream back to compress or buffer it.
  const workspace = crypto.randomUUID();
  await asOwner("insert into workspaces (id,name,locale,currency) values ($1,'Live','en','GBP')", [
    workspace,
  ]);
  await asOwner(
    `insert into memberships (workspace_id,user_id,role,name)
     select $1,id,'agent',name from "user" where email=$2`,
    [workspace, email],
  );
  const live = await fetch(`${local}/api/live?workspace=${workspace}`, {
    headers: { cookie: signed.cookie, 'accept-encoding': 'gzip' },
    signal: AbortSignal.timeout(20_000),
  });
  expect(live.status).toBe(200);
  expect(live.headers.get('content-type')).toContain('text/event-stream');
  const reader = live.body!.pipeThrough(new TextDecoderStream()).getReader();
  let stream = '';
  const until = async (wanted: string) => {
    while (!stream.includes(wanted)) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`The stream ended before ${wanted}`);
      stream += value;
    }
  };
  await until('event: ready');
  await asOwner('update memberships set revoked_at=now() where workspace_id=$1', [workspace]);
  await until('"lists":true');
  while (!(await reader.read()).done);
  const after = async (cookie: string) =>
    (await fetch(`${local}/api/live?workspace=${workspace}`, { headers: { cookie } })).status;
  expect(await after(signed.cookie)).toBe(401);
  const back = await post('/api/auth/sign-in/email', { email, password }, from('203.0.113.6'));
  expect(
    await after(
      back.headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; '),
    ),
  ).toBe(403);

  const guesses = [];
  for (let attempt = 0; attempt < 5; attempt++)
    guesses.push(
      (await post('/api/auth/sign-in/email', { email, password: 'wrong-password' }, from('203.0.113.4')))
        .status,
    );
  expect(guesses).toEqual([401, 401, 401, 429, 429]);
  const elsewhere = await post('/api/auth/sign-in/email', { email, password }, from('203.0.113.5'));
  expect(elsewhere.status).toBe(200);
});

test('PH-H2 · an office behind one address signs in together, and guessing stays limited', async () => {
  const guess = async (email: string, address: string) =>
    (
      await post(
        '/api/auth/sign-in/email',
        { email, password: 'wrong-password' },
        { 'x-forwarded-for': `${address}, 172.18.0.2` },
      )
    ).status;
  const people = Array.from({ length: 50 }, () => `seller-${crypto.randomUUID()}@example.test`);
  const office = await Promise.all(people.map((email) => guess(email, '203.0.113.40')));
  expect(new Set(office)).toEqual(new Set([401]));

  // Capitals in the address do not open another three guesses.
  const one = `One-${crypto.randomUUID()}@example.test`;
  const same = [];
  for (const email of [one, one.toLowerCase(), one.toUpperCase(), one])
    same.push(await guess(email, '203.0.113.41'));
  expect(same).toEqual([401, 401, 401, 429]);

  // One IPv6 connection owns a whole /64, so a new address inside it does not open another three either.
  const moving = `moving-${crypto.randomUUID()}@example.test`;
  const hops = [];
  for (let hop = 1; hop <= 4; hop++) hops.push(await guess(moving, `2001:db8:40:1::${hop}`));
  expect(hops).toEqual([401, 401, 401, 429]);

  const many = Array.from({ length: 61 }, () => `stranger-${crypto.randomUUID()}@example.test`);
  const spread = await Promise.all(many.map((email) => guess(email, '203.0.113.42')));
  expect(spread.filter((status) => status === 429)).toHaveLength(1);
});

test('PH-H2 · an office behind one address can enter its authenticator codes together', async () => {
  // Without a sign-in to finish, every code is refused as such. Only the count of tries is looked at here.
  for (const [method, address] of [
    ['totp', '203.0.113.50'],
    ['backup-code', '203.0.113.51'],
  ]) {
    const tries = await Promise.all(
      Array.from({ length: 61 }, () =>
        post(
          `/api/auth/two-factor/verify-${method}`,
          { code: '000000' },
          { 'x-forwarded-for': `${address}, 172.18.0.2` },
        ),
      ),
    );
    const refused = tries.filter(({ status }) => status === 429);
    expect(refused, method).toHaveLength(1);
    expect(tries.filter(({ status }) => status === 401)).toHaveLength(60);
  }
});
