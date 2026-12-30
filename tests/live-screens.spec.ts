import { createHmac } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import { fakeChatwoot } from './fake-chatwoot';
import { checkScreen } from './screens';

// One stand-in message server on a fixed port, because the app under test has to know its address.
test.describe.configure({ mode: 'default' });
test.use({
  baseURL: live.origin,
  actionTimeout: 20_000,
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

let server: Awaited<ReturnType<typeof fakeChatwoot>>;
const meta = createServer((request, response) => {
  request.resume();
  response.writeHead(200, { 'content-type': 'application/json' }).end('{"success":true}');
});
test.beforeAll(async () => {
  server = await fakeChatwoot(live.platformToken, live.chatwootPort);
  await new Promise<void>((resolve) => meta.listen(live.metaPort, '127.0.0.1', resolve));
});
test.afterAll(async () => {
  await server.close();
  meta.closeAllConnections();
  meta.close();
});

const password = 'live-screens-only-password';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, key) => values[key]);

type Look = { locale: 'en' | 'ar'; theme: 'light' | 'dark' };
/** Gives each page its language and theme, and collects everything that goes wrong on it. */
async function watched(locale: Look['locale'], theme: Look['theme'], ...pages: Page[]) {
  const problems: string[] = [];
  for (const page of pages) {
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('response', async (response) => {
      if (response.status() < 400) return;
      const sent = response.request().postData()?.slice(0, 200) ?? '';
      problems.push(
        `${response.status()} ${response.url()} ${sent} ${await response.text().catch(() => '')}`,
      );
    });
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: live.origin }]);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  }
  return problems;
}
async function post(page: Page, path: string, data: object, workspace = '') {
  const answer = await page.request.post(path, {
    headers: { origin: live.origin, 'x-workspace': workspace },
    data,
  });
  expect(answer.ok(), await answer.text()).toBeTruthy();
  return answer.json();
}
/** Clicks, waits for what should follow, and keeps a record for the click-through report. */
const pressing = (log: string[]) => async (target: Locator, outcome: () => Promise<unknown>) => {
  const name = await target.evaluate((element) =>
    (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
  );
  await target.click();
  await outcome();
  log.push(`${new URL(target.page().url()).pathname.replace(/[a-f0-9-]{36}/, ':id')} | ${name}`);
};
const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true });
const summary = (page: Page | Locator, name: string) =>
  page.locator('summary').getByText(name, { exact: true });
const seen = (target: Locator) => () => expect(target.first()).toBeVisible();
/** Sends signed reports from the message server the way it would. */
const delivering = (account: number) => {
  const hook = server.items.webhooks.find(({ account_id }) => account_id === account)!;
  return async (event: object) => {
    const body = JSON.stringify(event);
    const stamp = String(Math.floor(Date.now() / 1000));
    const answer = await fetch(hook.url, {
      method: 'POST',
      body,
      headers: {
        'content-type': 'application/json',
        'x-chatwoot-timestamp': stamp,
        'x-chatwoot-signature': `sha256=${createHmac('sha256', hook.secret).update(`${stamp}.${body}`).digest('hex')}`,
      },
    });
    expect(answer.ok, await answer.text()).toBeTruthy();
  };
};

/** A plain picture, so the test can tell a shown image from a broken one. */
function picture(width: number, height: number) {
  const crc = (bytes: Buffer) => {
    let value = ~0;
    for (const byte of bytes) {
      value ^= byte;
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    return ~value >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x6a)]);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function sound(seconds: number) {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds, 128);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`0.02, 0.05, 1.01, 1.04, 1.05 and 3.08 · two people work a live channel in ${locale}, ${theme} theme`, async ({
    page: owner,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({
      baseURL: live.origin,
      reducedMotion: 'reduce',
      colorScheme: theme,
      viewport: { width: 1280, height: 800 },
    });
    const staff = await context.newPage();
    const problems = await watched(locale, theme, owner, staff);
    const log: string[] = [];
    const press = pressing(log);
    const saved = (page: Page) => () => expect(page.locator('.toast')).toContainText(t.saved);
    const screen = (page: Page, name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));

    // Two people in one business
    const address = (name: string) => `${name}-${crypto.randomUUID()}@example.test`;
    const invited = address('salma');
    await post(owner, '/api/auth/sign-up/email', { email: address('owner'), name: 'Mona Owner', password });
    const { user } = await post(staff, '/api/auth/sign-up/email', {
      email: invited,
      name: 'Salma Staff',
      password,
    });
    const { id: workspace } = await post(owner, '/api/workspace', {
      action: 'create',
      name: `Live store ${locale}`,
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    // Closed at whatever hour this runs, because the shop answers a late visitor by itself further down.
    const holidays = [-1, 0, 1].map((days) =>
      new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10),
    );
    const hours = [{ day: 1, opens: '09:00', closes: '17:00' }];
    await post(
      owner,
      '/api/workspace',
      {
        action: 'escalation-policy',
        policy: { hours, holidays, warningMinutes: 5, escalationMinutes: 10 },
      },
      workspace,
    );
    const { url } = await post(
      owner,
      '/api/workspace',
      { action: 'invite', email: invited, role: 'agent' },
      workspace,
    );
    const token = /#invite=[a-f0-9-]{36}\.([a-f0-9]{64})$/.exec(url)![1];
    await post(staff, '/api/workspace', { action: 'join', token }, workspace);
    await post(staff, '/api/learning', { action: 'mark', mark: 'welcome' }, workspace);
    await expect
      .poll(
        async () =>
          (await (await owner.request.get('/api/channels', { headers: { 'x-workspace': workspace } })).json())
            .ready,
        { timeout: 20_000 },
      )
      .toBe(true);

    // Channels
    await owner.goto('/settings/channels');
    const kind = (name: string) => owner.getByRole('region', { name, exact: true });
    const web = kind(t.kindWeb);
    const connect = (name: string) => fill(t.connectChannel, { channel: name });
    await press(summary(web, connect(t.kindWeb)), seen(web.getByLabel(t.siteAddress)));
    await web.getByLabel(t.channelName, { exact: true }).fill('Shop website');
    await web.getByLabel(t.siteAddress).fill(`https://${locale}.shop.example.com`);
    await press(button(web, connect(t.kindWeb)), seen(web.getByText(t.channelConnected, { exact: true })));
    await expect(web.getByLabel(t.webCode)).toHaveValue(/shop\.example\.com/);

    const bot = kind(t.kindTelegram);
    await press(summary(bot, connect(t.kindTelegram)), seen(bot.getByLabel(t.telegramToken)));
    await bot.getByLabel(t.telegramToken).fill(`${Math.floor(1e6 + Math.random() * 8e6)}:${'A'.repeat(35)}`);
    await press(
      button(bot, connect(t.kindTelegram)),
      seen(bot.getByText(t.channelConnected, { exact: true })),
    );
    await bot.locator('summary').filter({ hasText: t.channelDetails }).click();
    await press(button(bot, `${t.removeChannel}: ${t.kindTelegram}`), seen(owner.getByRole('dialog')));
    await press(button(owner.getByRole('dialog'), t.removeChannel), seen(bot.getByText(t.channelNone)));

    const mail = kind(t.kindEmail);
    await press(summary(mail, connect(t.kindEmail)), seen(mail.getByLabel(t.mailAddress)));
    await mail.getByLabel(t.mailAddress).fill(`help@${workspace}.example.com`);
    for (const side of [t.mailIncoming, t.mailOutgoing]) {
      const group = mail.getByRole('group', { name: side });
      await group.getByLabel(t.mailServer).fill('mail.example.com');
      await group.getByLabel(t.mailUser).fill('help');
      await group.getByLabel(t.mailPassword).fill('synthetic-password');
    }
    await press(
      button(mail, connect(t.kindEmail)),
      seen(mail.getByText(t.channelConnected, { exact: true })),
    );

    const phone = kind(t.kindWhatsapp);
    await press(summary(phone, t.waKeys), seen(phone.getByLabel(t.whatsappPhone)));
    await phone.getByLabel(t.channelName, { exact: true }).fill('Shop number');
    await phone.getByLabel(t.whatsappPhone).fill(`+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`);
    await phone.getByLabel(t.whatsappNumberId).fill('123456789');
    await phone.getByLabel(t.whatsappAccountId).fill('987654321');
    await phone.getByLabel(t.whatsappToken).fill('synthetic-provider-token');
    await phone.getByLabel(t.whatsappSecret).fill('a1b2c3d4'.repeat(4));
    await phone.getByLabel(t.numberUnused).check();
    await press(
      button(phone, connect(t.kindWhatsapp)),
      seen(phone.getByText(t.channelConnected, { exact: true })),
    );
    await press(
      phone.locator('summary').filter({ hasText: t.channelDetails }),
      seen(button(phone, t.saveChannel)),
    );
    await phone.locator('.channel-card').getByLabel(t.channelName).fill('Main number');
    await press(button(phone, t.saveChannel), () =>
      expect(phone.locator('.channel-card').getByLabel(t.channelName)).toHaveValue('Main number'),
    );
    await press(summary(phone, t.phoneStays), seen(phone.getByText(t.phoneStaysList)));
    await press(summary(phone, t.historyTitle), seen(phone.getByText(t.historyHelp)));
    await phone.getByLabel(t.historyAgree).check();
    await press(
      button(phone, t.historyStart),
      // The worker may have started before the screen shows the request.
      seen(phone.getByText(t.historyRequested).or(phone.getByRole('progressbar', { name: t.historyTitle }))),
    );

    const page = kind(t.kindInstagram);
    await expect(page.getByText(t.instagramHelp)).toBeVisible();
    await press(summary(page, t.accessTitle), seen(page.getByText('instagram_manage_messages')));
    await page.getByLabel(t.accessOwner).selectOption({ label: 'Mona Owner' });
    await page.getByLabel(t.accessState).selectOption('submitted');
    await page.getByLabel(t.accessTest).fill('@synthetic_shop');
    await press(button(page, t.saveAccess), seen(page.getByText(t.channelWaiting)));
    await screen(owner, 'channels');

    // The shop is closed today and tomorrow, so the answer for closed hours goes out at any time this runs.
    const closed = [0, 1].map((ahead) =>
      new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10),
    );
    await post(
      owner,
      '/api/workspace',
      {
        action: 'escalation-policy',
        policy: {
          hours: [{ day: 1, opens: '09:00', closes: '17:00' }],
          holidays: closed,
          warningMinutes: 5,
          escalationMinutes: 10,
        },
      },
      workspace,
    );

    // Who receives a new chat
    await owner.getByRole('link', { name: t.routingSettings }).click();
    await owner.getByLabel(t.autoAssign).uncheck();
    await owner.getByLabel(t.awayReplyOn).check();
    await owner.getByLabel(t.awayReplyEnglish).fill('We are closed. We answer in the morning.');
    await owner.getByLabel(t.awayReplyArabic).fill('نحن مغلقون الآن وسنرد صباحًا.');
    await press(button(owner, t.saveRouting), saved(owner));
    const salma = owner.getByRole('group', { name: 'Salma Staff' });
    await press(salma.getByLabel(t.arabic), () => expect(salma.getByLabel(t.arabic)).toBeChecked());
    await screen(owner, 'sharing');

    // A customer writes, and an open inbox shows it without anyone reloading
    const chatInbox = server.items.inboxes.findLast(
      ({ channel_type }) => channel_type === 'Channel::Whatsapp',
    )!;
    const account = chatInbox.account_id;
    const deliver = delivering(account);
    const nadia = {
      id: Math.floor(Math.random() * 1e9),
      name: 'Nadia Hassan',
      phone_number: '+201000000077',
    };
    const says = async (content: string, fields: object = {}, from = nadia, into = chatInbox.id) => {
      const chat = server.chat(account, into, from);
      const message = server.addMessage(chat, { content, ...fields });
      await deliver(server.event('message_created', chat, message));
      return { chat, message };
    };
    await owner.goto('/inbox');
    await expect(owner.locator('.thread-row').first()).toBeVisible();
    // Arrives over the open stream. The fallback asks only every 15 seconds.
    await owner.waitForTimeout(1500);
    await says('Is the blue bag available?');
    const row = owner.locator('.thread-row').filter({ hasText: 'Nadia Hassan' });
    await expect(row).toBeVisible({ timeout: 6000 });
    await expect(row.getByText(t.sharedQueue)).toBeVisible();
    await press(row, seen(owner.getByRole('heading', { name: /Nadia Hassan/ })));
    const thread = owner.locator('.thread');
    await press(button(thread, t.take), seen(thread.getByText(t.handledByYou)));

    // Files in
    const image = server.addFile('bag.png', picture(560, 400));
    const note = server.addFile('note.wav', sound(1));
    await says('Like this one', {
      attachments: [
        { ...image, file_type: 'image' },
        { ...note, file_type: 'audio' },
      ],
    });
    const shown = thread.locator('.picture img');
    await expect
      .poll(() => shown.evaluate((element: HTMLImageElement) => element.naturalWidth), { timeout: 15_000 })
      .toBe(560);
    // A file from a stranger is shown under a policy that lets it run nothing.
    const source = await shown.evaluate((element: HTMLImageElement) => element.currentSrc);
    expect((await owner.request.get(source)).headers()['content-security-policy']).toBe(
      "default-src 'none'; frame-ancestors 'none'; sandbox",
    );
    await expect
      .poll(() =>
        thread.locator('audio').evaluate((element: HTMLAudioElement) => Math.round(element.duration)),
      )
      .toBe(1);

    // A reply with a file, followed from sending to read
    const send = button(thread, fill(t.sendOn, { channel: 'Main number' }));
    const draft = thread.getByRole('textbox', { name: t.compose });
    await expect(send).toBeDisabled();
    await thread.locator('.attach input').setInputFiles({
      name: 'price-list.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 synthetic'),
    });
    await expect(thread.locator('.attached')).toContainText('price-list.pdf');
    await press(button(thread, fill(t.removeFile, { name: 'price-list.pdf' })), () =>
      expect(thread.locator('.attached')).toHaveCount(0),
    );
    await thread.locator('.attach input').setInputFiles({
      name: 'price-list.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 synthetic'),
    });
    await draft.fill('Yes. The full price list is attached.');
    // The closed-hours answer also shows as sent, before or after this reply, so only this reply counts.
    const priced = thread
      .locator('.message.outgoing')
      .filter({ hasText: 'The full price list is attached.' });
    await press(send, seen(priced.getByText(t.sentState, { exact: true })));
    const sent = server.messages.findLast(
      ({ content }) => content === 'Yes. The full price list is attached.',
    )!;
    expect(sent.attachments).toHaveLength(1);
    const chat = server.chat(account, chatInbox.id, nadia);
    for (const [status, label] of [
      ['delivered', t.deliveredState],
      ['read', t.readState],
    ] as const) {
      Object.assign(sent, { status });
      await deliver(server.event('message_updated', chat, sent));
      await expect(thread.locator('.delivery').last()).toHaveText(label);
    }
    await press(button(thread, `${t.downloadFile}: price-list.pdf`), async () => {});

    // A refused reply, then one whose fate is unknown
    await draft.fill('Shall I keep one for you?');
    await send.click();
    const last = thread.locator('.message.outgoing').last();
    await expect(last).toContainText('Shall I keep one');
    await expect(last.locator('.delivery')).toHaveText(t.sentState);
    const refused = server.messages.findLast(({ message_type }) => message_type === 'outgoing')!;
    const refuse = async () => {
      Object.assign(refused, {
        status: 'failed',
        content_attributes: {
          ...refused.content_attributes,
          external_error: '131026: Message undeliverable',
        },
      });
      await deliver(server.event('message_updated', chat, refused));
      await expect(last.getByText(t.failedState)).toBeVisible();
      await expect(last.getByText(t.refusedPerson)).toBeVisible();
    };
    await refuse();
    await screen(owner, 'not-sent');
    await press(button(last, t.sendAgain), () =>
      expect(last.locator('.delivery')).toHaveText(t.sentState, { timeout: 10_000 }),
    );
    await refuse();
    // The minute's catch-up could settle the reply before a person sees it was in doubt.
    server.stopListing(true);
    server.failNextSend('lose-answer');
    await button(last, t.sendAgain).click();
    await expect(thread.getByText(t.unsureState)).toBeVisible({ timeout: 20_000 });
    await screen(owner, 'unsure');
    await press(button(thread, t.sendAgain), seen(owner.getByRole('dialog').getByText(t.sendAgainConfirm)));
    await press(button(owner.getByRole('dialog'), t.cancel), () =>
      expect(owner.getByRole('dialog')).toHaveCount(0),
    );
    await press(button(thread, t.lookAgain), () =>
      expect(last.locator('.delivery')).toHaveText(t.sentState, { timeout: 10_000 }),
    );
    await refuse();
    server.failNextSend('lose-answer');
    await button(last, t.sendAgain).click();
    await expect(thread.getByText(t.unsureState)).toBeVisible({ timeout: 20_000 });
    await press(button(thread, t.itArrived), () => expect(thread.getByText(t.unsureState)).toHaveCount(0));
    server.stopListing(false);

    // Hand-over with a private note
    await staff.goto('/today');
    await expect(staff.getByRole('heading', { name: t.today, exact: true })).toBeVisible();
    await staff.waitForTimeout(1500);
    const side = owner.getByRole('complementary', { name: t.customerAndOffers });
    await side.getByLabel(t.handOverTo).selectOption(user.id);
    await side.getByLabel(t.handOverNote).fill('She wants the blue one before Friday.');
    await press(button(side, t.handOver), () => expect(owner.locator('.toast')).toContainText(t.handedOver));
    await expect(
      thread.getByText(fill(t.handledByName, { name: 'Salma Staff' }), { exact: true }),
    ).toBeVisible();
    const alert = staff.locator('.new-notice');
    await expect(alert).toContainText('Nadia Hassan', { timeout: 6000 });
    const forYou = staff.getByRole('region', { name: t.alerts });
    await expect(forYou).toContainText(fill(t.noticeAssignedBy, { by: 'Mona Owner' }));
    await screen(staff, 'today-alert');
    await press(
      forYou.getByRole('link').first(),
      seen(staff.getByText('She wants the blue one before Friday.')),
    );
    await expect(staff.locator('.tab-today .tab-count')).toHaveCount(0);
    expect(server.messages.some(({ content }) => content?.includes('before Friday'))).toBe(false);

    // Each sees the other, and an answer from a colleague stops the draft that did not see it
    await expect(thread.getByText(fill(t.alsoHere, { names: 'Salma Staff' }))).toBeVisible();
    await draft.fill('I can hold it until Friday.');
    const theirs = staff.locator('.thread');
    await expect(theirs.getByText(fill(t.isReplying, { name: 'Mona Owner' }))).toBeVisible();
    await screen(staff, 'replying');
    await theirs.getByRole('textbox', { name: t.compose }).fill('It is yours until Friday.');
    await button(theirs, fill(t.sendOn, { channel: 'Main number' })).click();
    await expect(thread.getByText('It is yours until Friday.')).toBeVisible();
    await expect(draft).toHaveValue('I can hold it until Friday.');
    await expect(send).toBeDisabled();
    // The chat is with a colleague now, so it has to be taken over before anyone else answers. That comes first,
    // and only one reason is given at a time.
    await expect(thread.getByText(fill(t.ownedByOther, { name: 'Salma Staff' }))).toBeVisible();
    await expect(thread.getByText(t.changed)).toHaveCount(0);
    await draft.fill('');

    // A reply from the phone, and a colleague called by name
    await says('I will bring it to the counter.', {
      message_type: 'outgoing',
      status: 'delivered',
      content_attributes: { external_echo: true },
    });
    await expect(thread.getByText(t.fromPhone)).toBeVisible();
    await says('The other counter knows.', {
      message_type: 'outgoing',
      status: 'delivered',
      sender: { id: 7, type: 'user', name: 'Karim Desk' },
    });
    await expect(thread.getByText(fill(t.fromColleagueElsewhere, { name: 'Karim Desk' }))).toBeVisible();
    // Sending again also writes to the customer, so only the person who has the chat is offered it.
    const promised = server.messages.findLast(({ content }) => content === 'It is yours until Friday.')!;
    const undelivered = (page: Locator) =>
      page.locator('.message.outgoing').filter({ hasText: 'It is yours until Friday.' });
    Object.assign(promised, {
      status: 'failed',
      content_attributes: { ...promised.content_attributes, external_error: '131026: Message undeliverable' },
    });
    await deliver(server.event('message_updated', chat, promised));
    await expect(undelivered(theirs).getByText(t.failedState)).toBeVisible();
    await expect(button(undelivered(theirs), t.sendAgain)).toBeVisible();
    await expect(undelivered(thread).getByText(t.failedState)).toBeVisible();
    await expect(button(undelivered(thread), t.sendAgain)).toHaveCount(0);
    await screen(owner, 'not-sent-by-colleague');
    await owner.getByRole('link', { name: t.today, exact: true }).click();
    // Nothing pops up about the chat that is still open.
    await owner.waitForURL('**/today');
    await theirs.getByLabel(t.note, { exact: true }).check();
    await theirs.getByLabel(t.mention).selectOption({ label: 'Mona Owner' });
    await expect(theirs.locator('.attached')).toContainText('Mona Owner');
    await theirs.getByRole('textbox', { name: t.note }).fill('Can you approve a discount?');
    await staff.reload();
    await expect(theirs.locator('.attached')).toContainText('Mona Owner');
    await press(button(theirs, t.saveNote), seen(theirs.getByText('Can you approve a discount?')));
    await expect(owner.locator('.new-notice')).toContainText(fill(t.noticeMention, { by: 'Salma Staff' }), {
      timeout: 6000,
    });
    await press(owner.locator('.new-notice a'), seen(owner.getByText('Can you approve a discount?')));

    // The channel closes a day after the customer last wrote
    const late = { id: Math.floor(Math.random() * 1e9), name: 'Omar Late', phone_number: '+201000000088' };
    await says('Hello', { created_at: new Date(Date.now() - 25 * 3600_000) }, late);
    await owner.goto('/inbox');
    await owner.locator('.thread-row').filter({ hasText: 'Omar Late' }).click();
    await expect(thread.getByText(t.windowClosed)).toBeVisible();
    await draft.fill('Hello Omar');
    await expect(send).toBeDisabled();
    // The reply cannot go out and does not become a note. A note of its own can still be saved.
    await thread.getByLabel(t.note, { exact: true }).check();
    await expect(thread.getByRole('textbox', { name: t.note })).toHaveValue('');
    await expect(button(thread, t.saveNote)).toBeDisabled();
    await thread.getByRole('textbox', { name: t.note }).fill('Omar wrote yesterday');
    await press(
      button(thread, t.saveNote),
      seen(thread.locator('.message.note').getByText('Omar wrote yesterday')),
    );
    await thread.getByRole('checkbox', { name: t.note }).uncheck();
    await expect(draft).toHaveValue('Hello Omar');
    await draft.fill('');

    // A voice note on the website channel
    const site = server.items.inboxes.find(
      ({ account_id, channel_type }) => account_id === account && channel_type === 'Channel::WebWidget',
    )!;
    const visitor = { id: Math.floor(Math.random() * 1e9), name: 'Web Visitor' };
    await says('Can you say it?', {}, visitor as typeof nadia, site.id);
    await owner.locator('.thread-row').filter({ hasText: 'Web Visitor' }).click();
    // A message that arrives while recording asks for a review before sending, and this answer goes out by itself.
    await expect(thread.locator('.message.outgoing')).toContainText('We are closed.', { timeout: 15_000 });
    const visit = server.chat(account, site.id, visitor);
    await deliver(server.typing(true, visit));
    // Arrives over the open stream. The screen by itself asks only every 25 seconds.
    await expect(thread.getByText(t.customerTyping)).toBeVisible({ timeout: 6000 });
    await screen(owner, 'customer-typing');
    await deliver(server.typing(false, visit));
    await expect(thread.getByText(t.customerTyping)).toHaveCount(0);
    await press(button(thread, t.recordVoice), seen(button(thread, t.stopRecording)));
    await press(button(thread, t.discardRecording), seen(button(thread, t.recordVoice)));
    await button(thread, t.recordVoice).click();
    await owner.waitForTimeout(1200);
    await screen(owner, 'recording');
    await press(button(thread, t.stopRecording), seen(thread.locator('.attached audio')));
    await press(button(thread, fill(t.sendOn, { channel: 'Shop website' })), async () => {
      await expect(thread.locator('.attached')).toHaveCount(0);
      await expect(thread.locator('.message.outgoing').getByText(t.voiceNote)).toBeVisible();
    });

    // Away and back
    await staff.goto('/today');
    await press(button(staff, t.goAway), seen(staff.getByText(t.awayNow)));
    await press(button(staff, t.comeBack), seen(staff.getByText(t.availableNow)));
    await staff.goto('/settings');
    const mine = staff.getByRole('group', { name: t.myLanguages });
    await expect(mine.getByLabel(t.arabic)).toBeChecked();
    await press(mine.getByLabel(t.english), () => expect(mine.getByLabel(t.english)).toBeChecked());

    writeFileSync(info.outputPath('clicks.txt'), log.join('\n'));
    await context.close();
    expect(problems).toEqual([]);
  });

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`3.04, 3.06, 3.07, 3.09 and 3.10 · follow-ups are set up, sent, paused and answered in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const problems = await watched(locale, theme, page);
    const log: string[] = [];
    const press = pressing(log);
    const saved = () => expect(page.locator('.toast')).toContainText(t.saved);
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));

    await post(page, '/api/auth/sign-up/email', {
      email: `follow-${crypto.randomUUID()}@example.test`,
      name: 'Mona Owner',
      password,
    });
    const { id: workspace } = await post(page, '/api/workspace', {
      action: 'create',
      name: `Follow store ${locale}`,
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const read = async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    await expect.poll(async () => (await read('/api/channels')).ready, { timeout: 20_000 }).toBe(true);
    const phone = `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`;
    await post(
      page,
      '/api/channels',
      {
        action: 'connect-whatsapp',
        name: 'Main number',
        phone,
        phoneNumberId: '123456789',
        businessAccountId: '987654321',
        token: 'synthetic-provider-token',
        appSecret: 'a1b2c3d4'.repeat(4),
        number: { use: 'unused' },
      },
      workspace,
    );
    const inbox = server.items.inboxes.find(({ phone_number }) => phone_number === phone)!;
    const wording = (name: string, language: string, text: string, status = 'APPROVED') => ({
      name,
      language,
      category: 'MARKETING',
      status,
      components: [{ type: 'BODY', text }],
    });
    inbox.message_templates = [
      wording('still_there', 'en_GB', 'Hello {{1}}, is there anything else you would like to know?'),
      wording('still_there', 'ar', 'أهلًا {{1}}، هل تحتاج أي معلومة أخرى؟'),
      wording('spring_offer', 'en_GB', 'Our spring offer is here.', 'PENDING'),
    ];
    const deliver = delivering(inbox.account_id);
    const nadia = {
      id: Math.floor(Math.random() * 1e9),
      name: 'Nadia Hassan',
      phone_number: '+201000000077',
    };
    const chat = server.chat(inbox.account_id, inbox.id, nadia);
    const says = async (content: string) =>
      deliver(server.event('message_created', chat, server.addMessage(chat, { content })));

    // A customer asks, somebody answers, and then nothing.
    const asks = locale === 'en' ? 'Is the blue bag available?' : 'هل الحقيبة الزرقاء متوفرة؟';
    await says(asks);
    await page.goto('/inbox');
    const row = page.locator('.thread-row').filter({ hasText: 'Nadia Hassan' });
    await row.click();
    const thread = page.locator('.thread');
    const compose = thread.getByRole('textbox', { name: t.compose });
    const reply = async (text: string) => {
      await compose.fill(text);
      await button(thread, fill(t.sendOn, { channel: 'Main number' })).click();
      await expect(thread.locator('.message.outgoing').filter({ hasText: text })).toContainText(t.sentState);
    };
    await reply('Yes, it is.');
    const conversation = page.url().match(/inbox\/([a-f0-9-]{36})/)![1];

    // Rules first: nobody has agreed on record yet, so the owner allows people who wrote first.
    await page.goto('/settings/followups');
    await expect(page.getByRole('heading', { name: t.followupsNone })).toBeVisible();
    const limits = page.getByRole('region', { name: t.limitsTitle });
    const later = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString().slice(11, 16);
    await limits.locator('summary').click();
    await limits.getByLabel(t.quietFrom).fill(later(8));
    await limits.getByLabel(t.quietTo).fill(later(9));
    await limits.getByLabel(t.perDay).fill('5');
    await limits.getByLabel(t.perWeek).fill('9');
    await limits.getByRole('radio', { name: new RegExp(t.consentWroteFirst) }).check();
    await press(button(limits, t.saveLimits), saved);

    const flow = (name: string) =>
      page.locator('.flow').filter({ has: page.getByRole('heading', { name, exact: true }) });
    const quiet = flow(t.flowUnanswered);
    await expect(quiet.getByText(t.flowOff, { exact: true })).toBeVisible();
    // Templates arrive with the next look at the message server.
    await expect
      .poll(async () => (await read('/api/outreach')).templates.length, {
        timeout: 90_000,
        intervals: [2000],
      })
      .toBe(3);
    await page.reload();
    await page.getByRole('region', { name: t.templatesTitle }).locator('summary').click();
    await expect(page.getByText(t.templatePending)).toBeVisible();
    await screen('followups-off');
    await press(
      quiet.locator('summary').filter({ hasText: t.changeFlow }),
      seen(quiet.getByLabel(t.waitLength)),
    );
    await quiet.getByLabel(t.waitUnit).selectOption('minutes');
    await quiet.getByLabel(t.waitLength).fill('0');
    const message = quiet.getByRole('textbox', {
      name: locale === 'en' ? t.englishWording : t.arabicWording,
      exact: true,
    });
    await message.fill('');
    const words = quiet.getByRole('group', {
      name: `${t.putIn}: ${locale === 'en' ? t.englishWording : t.arabicWording}`,
    });
    await press(button(words, t.fieldName), () => expect(message).toHaveValue('{name}'));
    await message.press('End');
    await message.pressSequentially(locale === 'en' ? ', still thinking?' : '، ما زلت تفكر؟');
    await expect(quiet.locator('.bubble').first()).toBeVisible();
    for (const language of ['en', 'ar'] as const) {
      const label = fill(t.templateFor, { language: language === 'en' ? t.english : t.arabic });
      await quiet.getByRole('combobox', { name: label }).selectOption('still_there');
      await quiet
        .getByRole('combobox', { name: fill(t.templatePart, { part: '1' }) })
        .last()
        .selectOption('name');
    }
    await expect(button(quiet, t.turnOn)).toHaveCount(0);
    await press(button(quiet, t.checkFirst), seen(quiet.getByText(t.dryTitle)));
    const rehearsal = quiet.locator('.rehearsal');
    await expect(rehearsal).toContainText('Nadia Hassan');
    await expect(rehearsal).toContainText('Nadia');
    await expect(rehearsal).toContainText(t.dryStop);
    await screen('followups-check');
    await message.press('End');
    await message.pressSequentially(' ');
    await expect(rehearsal).toHaveCount(0);
    await button(quiet, t.checkFirst).click();
    const before = server.messages.length;
    await press(button(quiet, t.turnOn), seen(quiet.getByText(t.flowOn, { exact: true })));
    await expect(page.getByRole('heading', { name: fill(t.followupsOn, { count: '1' }) })).toBeVisible();

    // The silence that was already there does not count. The next one does.
    await page.goto(`/inbox/${conversation}`);
    await page.waitForTimeout(3000);
    expect(server.messages.length).toBe(before);
    await says(locale === 'en' ? 'And in red?' : 'وبالأحمر؟');
    await expect(thread.locator('.message').last()).toContainText(
      locale === 'en' ? 'And in red?' : 'وبالأحمر؟',
    );
    await reply('Red is here too.');
    // The worker looks for silences once a minute.
    const automatic = thread.locator('.message.outgoing').filter({ hasText: t.automaticReply });
    await expect(automatic).toContainText(
      locale === 'en' ? 'Nadia, still thinking?' : 'Nadia، ما زلت تفكر؟',
      {
        timeout: 80_000,
      },
    );

    // Planned by hand: checked, planned, cancelled, then held.
    const side = page.getByRole('complementary', { name: t.customerAndOffers });
    const plans = side.getByRole('region', { name: t.followupsHere });
    await press(plans.locator('summary').getByText(t.writeLater), seen(plans.getByLabel(t.sendWhen)));
    const soon = async () => {
      await plans.getByLabel(t.sendWhen).selectOption('specific');
      await plans
        .getByLabel(t.time, { exact: true })
        .fill(new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 16));
    };
    await soon();
    await plans.getByRole('textbox', { name: t.messageLater, exact: true }).fill('Your red bag is packed.');
    await press(button(plans, t.checkMessage), seen(plans.locator('[role=status] .bubble')));
    await press(button(plans, t.planMessage), seen(button(plans, t.cancelMessage)));
    await expect(plans.getByText(fill(t.scheduledBy, { name: 'Mona Owner' }))).toBeVisible();
    await screen('later-planned');
    await press(button(plans, t.cancelMessage), seen(plans.getByText(t.nothingPlanned)));
    await press(plans.locator('summary').getByText(t.whatHappened), seen(plans.getByText(t.why_cancelled)));
    await press(button(plans, t.holdAll), seen(button(plans, t.releaseAll)));
    await expect(plans.locator('.unowned')).toContainText('Mona Owner');
    await press(button(plans, t.releaseAll), seen(button(plans, t.holdAll)));
    await plans.locator('summary').getByText(t.writeLater).click();
    await soon();
    await plans.getByLabel(t.whichWording).selectOption({ index: 1 });
    await plans.getByLabel(fill(t.templatePart, { part: '1' })).fill('Nadia');
    await press(button(plans, t.checkMessage), seen(plans.locator('[role=status] .bubble')));
    await page.screenshot({ path: info.outputPath(`later-check-${locale}.png`) });

    // Closing asks how it went, and a poor mark reaches the owner.
    await page.goto('/settings/followups');
    const survey = flow(t.flowSurvey);
    await survey.locator('summary').click();
    await survey.getByLabel(t.waitUnit).selectOption('minutes');
    await survey.getByLabel(t.waitLength).fill('0');
    await button(survey, t.checkFirst).click();
    await press(button(survey, t.turnOn), seen(survey.getByText(t.flowOn, { exact: true })));
    await page.goto(`/inbox/${conversation}`);
    await press(button(thread, t.closeConversation), seen(button(thread, t.openAgain)));
    await expect(automatic).toHaveCount(2, { timeout: 15_000 });
    await screen('closed');
    await press(button(thread, t.openAgain), seen(button(thread, t.closeConversation)));
    await button(thread, t.closeConversation).click();
    await expect(button(thread, t.openAgain)).toBeVisible();
    // An answer that arrives first would stop the second question for its own reason.
    await expect
      .poll(
        async () =>
          (await read('/api/outreach?view=history&when=done')).rows.some(
            ({ reason }: { reason: string }) => reason === 'askedRecently',
          ),
        { timeout: 20_000 },
      )
      .toBe(true);
    // The answer lands after the page has loaded and before its stream opens.
    let open = () => {};
    const held = new Promise<void>((resolve) => (open = resolve));
    await page.route('**/api/live?*', async (route) => {
      await held;
      await route.continue();
    });
    const asked = page.waitForRequest('**/api/live?*');
    await page.goto('/today');
    await asked;
    await says('2');
    await expect
      .poll(
        async () =>
          (await read('/api/workspace')).notices.some(({ kind }: { kind: string }) => kind === 'rating'),
        { timeout: 20_000 },
      )
      .toBe(true);
    open();
    const alerts = page.getByRole('region', { name: t.alerts });
    await expect(alerts).toContainText(t.noticeRating, { timeout: 15_000 });
    await press(alerts.getByRole('link').first(), seen(thread.getByText(fill(t.rated, { score: '2' }))));
    await expect(button(thread, t.closeConversation)).toBeVisible();

    // What happened, and why
    await page.goto('/settings/history');
    const entries = page.locator('.rehearsal-row');
    await expect(entries).toHaveCount(4);
    // Closing it twice did not ask twice.
    const surveys = entries.filter({ hasText: t.flowSurvey });
    await expect(surveys.filter({ hasText: fill(t.rated, { score: '2' }) })).toHaveCount(1);
    await expect(surveys.filter({ hasText: t.why_askedRecently })).toHaveCount(1);
    await expect(entries.filter({ hasText: t.flowManual })).toContainText(t.why_cancelled);
    await screen('followup-history');
    await press(button(page, t.outreachPlanned), seen(page.getByText(t.noOutreachPlanned)));
    await press(button(page, t.outreachDone), seen(entries));
    await page.getByLabel(t.whichFollowup).selectOption('survey');
    await expect(entries).toHaveCount(2);

    // Pausing one, one channel, everything, then off for good
    await page.goto('/settings/followups');
    await expect(survey).toContainText(t.ratingFew);
    const name = { name: t.flowUnanswered };
    await press(
      button(quiet, fill(t.pauseNamed, name)),
      seen(quiet.getByText(t.flowPaused, { exact: true })),
    );
    await press(button(quiet, fill(t.resumeNamed, name)), seen(quiet.getByText(t.flowOn, { exact: true })));
    const sources = page.getByRole('region', { name: t.pauseChannels });
    const number = { name: 'Main number' };
    await press(
      button(sources, fill(t.pauseNamed, number)),
      seen(button(sources, fill(t.resumeNamed, number))),
    );
    await press(
      button(sources, fill(t.resumeNamed, number)),
      seen(button(sources, fill(t.pauseNamed, number))),
    );
    await press(button(page, t.pauseAll), seen(page.getByRole('heading', { name: t.followupsPaused })));
    await screen('followups-paused');
    await press(
      button(page.locator('.flow-state'), t.resume),
      seen(page.getByRole('heading', { name: fill(t.followupsOn, { count: '2' }) })),
    );
    await screen('followups-on');
    await quiet.locator('summary').click();
    await press(button(quiet, t.saveFlow), saved);
    await press(button(quiet, t.turnOff), seen(quiet.getByText(t.flowOff, { exact: true })));

    // One word from the customer ends it, and a person can still answer
    await says(locale === 'en' ? 'stop' : 'إلغاء الاشتراك');
    await page.goto(`/inbox/${conversation}`);
    await side.locator('summary').getByText(t.writeLater).click();
    await plans.getByRole('textbox', { name: t.messageLater, exact: true }).fill('Are you sure?');
    await press(button(plans, t.checkMessage), seen(plans.getByText(t.why_optedOut)));
    await expect(button(plans, t.planMessage)).toHaveCount(0);
    await reply('Understood. We will only answer when you write.');

    // On a phone the same controls sit in the customer sheet.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(button(thread, t.closeConversation)).toHaveCount(0);
    await press(button(page, t.customerAndOffers), seen(button(page, t.closeConversation)));
    await page.screenshot({ path: info.outputPath(`sheet-${locale}.png`) });
    await press(button(page, t.closeConversation), seen(button(thread, t.openAgain)));

    writeFileSync(info.outputPath('clicks.txt'), log.join('\n'));
    expect(problems).toEqual([]);
  });

for (const [locale, theme, t] of [
  ['en', 'dark', en],
  ['ar', 'light', ar],
] as const)
  test(`B.064 · a broadcast is written, tested, approved, watched and stopped in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const problems = await watched(locale, theme, page);
    const log: string[] = [];
    const press = pressing(log);
    const saved = () => expect(page.locator('.toast')).toContainText(t.saved);
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));

    await post(page, '/api/auth/sign-up/email', {
      email: `broadcast-${crypto.randomUUID()}@example.test`,
      name: 'Mona Owner',
      password,
    });
    const { id: workspace } = await post(page, '/api/workspace', {
      action: 'create',
      name: `Broadcast store ${locale}`,
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const read = async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    await page.goto('/settings/broadcasts');
    await expect(page.getByText(t.broadcastsNone)).toBeVisible();

    await expect.poll(async () => (await read('/api/channels')).ready, { timeout: 20_000 }).toBe(true);
    const phone = `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`;
    await post(
      page,
      '/api/channels',
      {
        action: 'connect-whatsapp',
        name: 'Main number',
        phone,
        phoneNumberId: '123456789',
        businessAccountId: '987654321',
        token: 'synthetic-provider-token',
        appSecret: 'a1b2c3d4'.repeat(4),
        number: { use: 'unused' },
      },
      workspace,
    );
    const inbox = server.items.inboxes.find(({ phone_number }) => phone_number === phone)!;
    const wording = (language: string, text: string) => ({
      name: 'spring_offer',
      language,
      category: 'MARKETING',
      status: 'APPROVED',
      components: [{ type: 'BODY', text }],
    });
    inbox.message_templates = [
      wording('en_GB', 'Hello {{1}}, our spring bags are here. Reply STOP to opt out.'),
      wording('ar', 'أهلًا {{1}}، وصلت شنط الربيع. اكتب «إلغاء الاشتراك» لإيقاف الرسائل.'),
    ];
    const deliver = delivering(inbox.account_id);
    const people = [];
    for (const [name, agrees] of [
      ['Nadia Hassan', true],
      ['Omar Said', true],
      ['Laila Nour', false],
    ] as const) {
      const contact = {
        id: Math.floor(Math.random() * 1e9),
        name,
        phone_number: `+2011${Math.floor(1e7 + Math.random() * 8.9e7)}`,
      };
      const chat = server.chat(inbox.account_id, inbox.id, contact);
      await deliver(server.event('message_created', chat, server.addMessage(chat, { content: 'Hello' })));
      const { rows } = await read(`/api/inbox?queue=all&q=${encodeURIComponent(name)}`);
      if (agrees)
        await post(
          page,
          `/api/consent?conversation=${rows[0].conversation}`,
          { purpose: 'marketing', status: 'opt-in', source: 'Ticked the box in the shop' },
          workspace,
        );
      people.push(chat);
    }
    await post(
      page,
      '/api/outreach',
      {
        action: 'save-policy',
        policy: {
          ...{ quietFrom: '00:00', quietTo: '00:00', perDay: 5, perWeek: 9, perDeal: 1 },
          consent: 'recorded',
        },
      },
      workspace,
    );
    await expect
      .poll(async () => (await read('/api/broadcasts?view=list')).templates.length, {
        timeout: 90_000,
        intervals: [2000],
      })
      .toBe(2);

    await page.reload();
    await expect(page.getByText(t.broadcastsNone)).toBeVisible();
    await press(button(page, t.broadcastNew), seen(page.getByLabel(t.broadcastName)));
    const form = page.locator('form').filter({ has: page.getByLabel(t.broadcastName) });
    await press(button(form, t.cancel), () => expect(button(page, t.broadcastNew)).toBeFocused());
    await button(page, t.broadcastNew).click();
    await expect(form.getByLabel(t.broadcastName)).toBeFocused();
    await page.keyboard.type('Spring bags');
    for (const language of ['en', 'ar'] as const) {
      const label = fill(t.broadcastTemplateFor, { language: language === 'en' ? t.english : t.arabic });
      await form.getByRole('combobox', { name: label }).selectOption('spring_offer');
      await form
        .getByRole('combobox', { name: fill(t.templatePart, { part: '1' }) })
        .last()
        .selectOption('name');
    }
    await form.getByLabel(t.silentFor).fill('300');
    await press(button(form, t.checkFirst), seen(form.getByText(t.broadcastNobody)));
    await form.getByLabel(t.silentFor).fill('');
    await expect(form.locator('.rehearsal')).toHaveCount(0);
    await press(
      form.locator('summary').filter({ hasText: t.broadcastStages }),
      seen(form.getByRole('checkbox', { name: t.interested })),
    );
    await form.getByRole('checkbox', { name: t.interested }).check();
    await expect(form.getByText(fill(t.chosenCount, { count: '1' }))).toBeVisible();
    await form.getByRole('checkbox', { name: t.interested }).uncheck();
    await form.getByLabel(t.boughtBefore).selectOption('yes');
    await expect(form.getByLabel(t.boughtWhat)).toBeVisible();
    await form.getByLabel(t.boughtBefore).selectOption('any');
    await form.getByLabel(t.broadcastWhen).selectOption('set');
    await expect(form.getByLabel(t.time, { exact: true })).toBeVisible();
    await form.getByLabel(t.broadcastWhen).selectOption('now');
    await form.getByLabel(t.broadcastPace).selectOption('10');
    await press(
      button(form, t.checkFirst),
      seen(form.getByRole('heading', { name: fill(t.broadcastReach, { count: '2' }) })),
    );
    await expect(form.locator('.rehearsal')).toContainText('Nadia Hassan');
    await expect(form.locator('.rehearsal')).toContainText(fill(t.broadcastNoConsent, { count: '1' }));
    await screen('broadcast-form');
    await press(button(form, t.saveDraft), saved);

    const card = page.locator('.flow').filter({ has: page.getByRole('heading', { name: 'Spring bags' }) });
    await expect(card.getByText(t.broadcastDraft, { exact: true })).toBeVisible();
    await press(button(card, t.editDraft), seen(card.getByLabel(t.broadcastName)));
    await card.getByLabel(t.broadcastName).fill('Spring bags again');
    await button(card, t.saveDraft).click();
    const again = page.locator('.flow').filter({ hasText: 'Spring bags again' });
    await expect(again.getByRole('heading', { name: 'Spring bags again' })).toBeVisible();
    const sentSo = () =>
      server.messages.filter(
        ({ account_id, template_params }) => account_id === inbox.account_id && template_params,
      ).length;
    await press(
      again.locator('summary').filter({ hasText: t.testTitle }),
      seen(again.getByLabel(t.testFind)),
    );
    await again.getByLabel(t.testFind).fill('Nobody at all');
    await press(button(again, t.testSearch), seen(again.getByText(t.testNobody)));
    await again.getByLabel(t.testFind).fill('Nadia');
    await button(again, t.testSearch).click();
    await press(again.getByRole('button', { name: 'Nadia Hassan' }), seen(again.getByText(t.testSent)));
    await expect.poll(sentSo, { timeout: 20_000 }).toBe(1);
    await screen('broadcast-draft');

    await press(
      button(again, t.approveReview),
      seen(again.getByRole('heading', { name: fill(t.broadcastReach, { count: '2' }) })),
    );
    await expect(again.getByText(t.approveNow)).toBeVisible();
    await expect(again.locator('.rehearsal h3')).toBeFocused();
    // The wording is on the card, before anybody asks who would get it.
    await expect(again.locator('.bubble').first()).toContainText('our spring bags are here');
    // The worker takes it up when its turn comes.
    await press(button(again, fill(t.approveSend, { count: '2' })), () =>
      expect(again.getByText(t.broadcastSending, { exact: true }).first()).toBeVisible({ timeout: 30_000 }),
    );
    await expect.poll(sentSo, { timeout: 30_000 }).toBeGreaterThan(1);
    await expect(again.getByText(t.broadcastDone, { exact: true })).toBeVisible({ timeout: 30_000 });
    expect(sentSo()).toBe(3);
    await expect(again.locator('.tally')).toContainText(t.broadcastRead);
    await deliver(
      server.event('message_created', people[0], server.addMessage(people[0], { content: 'Which colours?' })),
    );
    await expect
      .poll(async () => (await read('/api/broadcasts?view=list')).rows[0].replied, { timeout: 15_000 })
      .toBe(1);
    await screen('broadcast-done');

    // A second one for tomorrow: asked, seen on Today, approved, paused, then stopped.
    await button(page, t.broadcastNew).click();
    await form.getByLabel(t.broadcastName).fill('Summer bags');
    await form.getByLabel(t.broadcastReaders).selectOption('en');
    await form
      .getByRole('combobox', { name: fill(t.broadcastTemplateFor, { language: t.english }) })
      .selectOption('spring_offer');
    await form.getByRole('combobox', { name: fill(t.templatePart, { part: '1' }) }).selectOption('name');
    await form.getByLabel(t.broadcastWhen).selectOption('set');
    await form
      .getByLabel(t.time, { exact: true })
      .fill(new Date(Date.now() + 86_400_000).toISOString().slice(0, 16));
    await button(form, t.saveDraft).click();
    const summer = page.locator('.flow').filter({ hasText: 'Summer bags' });
    await expect(summer).toBeVisible();
    const [draft] = (await read('/api/broadcasts?view=list')).rows;
    await post(page, '/api/broadcasts', { action: 'ask', id: draft.id, revision: draft.revision }, workspace);
    await page.goto('/today');
    await expect(
      page.getByRole('heading', { name: fill(t.broadcastWaitingOwner, { count: '1' }) }),
    ).toBeVisible();
    await screen('broadcast-today');
    await press(page.getByRole('link', { name: t.broadcastReview }), seen(summer));
    await expect(summer.getByText(t.broadcastAsked, { exact: true })).toBeVisible();
    await button(summer, t.approveReview).click();
    const approve = summer.locator('.rehearsal').getByRole('button');
    await press(approve, seen(summer.getByText(t.broadcastScheduled, { exact: true })));
    await press(
      button(page, t.pauseBroadcasts),
      seen(page.getByRole('heading', { name: t.broadcastsPaused })),
    );
    await screen('broadcast-paused');
    await press(
      button(page.locator('.flow-state'), t.resume),
      seen(page.getByRole('heading', { name: fill(t.broadcastsMoving, { count: '1' }) })),
    );
    await press(button(summer, t.stopBroadcast), seen(page.getByRole('dialog')));
    await press(button(page.getByRole('dialog'), t.cancel), () =>
      expect(page.getByRole('dialog')).toHaveCount(0),
    );
    await button(summer, t.stopBroadcast).click();
    await press(
      button(page.getByRole('dialog'), t.stopBroadcast),
      seen(summer.getByText(t.broadcastStopped, { exact: true })),
    );

    // A draft nobody wants any more
    await button(page, t.broadcastNew).click();
    await form.getByLabel(t.broadcastName).fill('Winter bags');
    await form.getByLabel(t.broadcastReaders).selectOption('ar');
    await form
      .getByRole('combobox', { name: fill(t.broadcastTemplateFor, { language: t.arabic }) })
      .selectOption('spring_offer');
    await form.getByRole('combobox', { name: fill(t.templatePart, { part: '1' }) }).selectOption('name');
    await button(form, t.saveDraft).click();
    const winter = page.locator('.flow').filter({ hasText: 'Winter bags' });
    await button(winter, t.discardDraft).click();
    await press(button(page.getByRole('dialog'), t.discardDraft), () => expect(winter).toHaveCount(0));

    await page.goto('/settings/activity');
    await expect(page.getByText(t.did_broadcastApproved).first()).toBeVisible();
    writeFileSync(info.outputPath('clicks.txt'), log.join('\n'));
    expect(problems).toEqual([]);
  });

/** Stands in for Meta's script and window, on Meta's own addresses, so the page's real checks run. */
const facebook = `
  let done;
  window.FB = {
    init() {},
    login(finish, options) {
      window.asked = options;
      done = finish;
      window.open('https://www.facebook.com/stand-in', 'fb', 'width=500,height=600');
    },
  };
  window.addEventListener('message', ({ data }) => data?.answer && done(data.answer));
  window.fbAsyncInit();`;
const told = (event: string, data: object) =>
  `opener.postMessage(JSON.stringify(${JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event, data })}), '*')`;
const answered = (code?: string) =>
  `opener.postMessage(${JSON.stringify({ answer: { authResponse: code ? { code } : null } })}, '*')`;

for (const [locale, theme] of [
  ['en', 'light'],
  ['ar', 'dark'],
] as const) {
  const t = locale === 'en' ? en : ar;
  test(`B.059 · an owner connects WhatsApp by signing in with Facebook in ${locale}, ${theme} theme`, async ({
    page,
    context,
  }, info) => {
    test.setTimeout(180_000);
    const problems = await watched(locale, theme, page);
    const log: string[] = [];
    const press = pressing(log);
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    let script: string | null = facebook;
    await context.route('https://connect.facebook.net/**', (route) =>
      script === null ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: script }),
    );
    let inWindow = '';
    await context.route('https://www.facebook.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: `<script>${inWindow};window.close()</script>` }),
    );

    await post(page, '/api/auth/sign-up/email', {
      email: `signin-${crypto.randomUUID()}@example.test`,
      name: 'Mona Owner',
      password,
    });
    const { id: workspace } = await post(page, '/api/workspace', {
      action: 'create',
      name: `Sign-in store ${locale}`,
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const read = async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    await expect.poll(async () => (await read('/api/channels')).ready, { timeout: 20_000 }).toBe(true);

    await page.goto('/connect/whatsapp');
    await expect(page.getByText(t.waClosed)).toBeVisible();
    await screen('wa-closed');
    await press(page.getByRole('link', { name: t.waBack }), () => page.waitForURL('**/settings/channels'));

    const connect = page.getByRole('link', { name: t.waConnect, exact: true });
    await press(connect, seen(button(page, t.waStart)));
    expect(problems).toEqual([]);
    await screen('wa-ready');

    // Closing Meta's window early, stopping inside it, and leaving without Finish each say what happened.
    inWindow = answered();
    // Meta's window stays closed until the use of the number is known.
    await button(page, t.waStart).click();
    expect(await page.evaluate(() => (window as any).asked)).toBeUndefined();
    await page.getByLabel(t.numberUnused).check();
    await press(button(page, t.waStart), seen(page.getByText(t.waCancelled)));
    expect(await page.evaluate(() => (window as any).asked)).toMatchObject({
      config_id: '9876543210',
      response_type: 'code',
      extras: { featureType: 'whatsapp_business_app_onboarding' },
    });
    inWindow = `${told('ERROR', { error_message: 'This number cannot join yet.' })};${answered()}`;
    await press(button(page, t.waStart), seen(page.getByText('This number cannot join yet.')));
    await screen('wa-stopped');
    inWindow = `${told('FINISH', { waba_id: '987654321', phone_number_id: '123456789' })};${answered()}`;
    await press(button(page, t.waStart), seen(page.getByText(t.waUnfinished)));

    // A window that never reports back can be opened again.
    inWindow = '';
    await press(button(page, t.waStart), seen(page.getByText(t.waWaiting)));
    await screen('wa-waiting');
    const phone = `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`;
    const code = `code-${crypto.randomUUID()}`;
    server.signIns.set(code, phone);
    inWindow = `${answered(code)};${told('FINISH', { waba_id: '987654321', phone_number_id: '123456789' })}`;
    await press(button(page, t.waAgain), () => page.waitForURL('**/settings/channels'));
    const card = page.locator('.channel-card').filter({ hasText: phone });
    await expect(card).toContainText(t.channelConnected);
    await screen('wa-connected');

    // Meta ends the sign-in later, and the same card offers a new one.
    const inbox = server.items.inboxes.find(({ phone_number }) => phone_number === phone)!;
    inbox.reauthorization_required = true;
    await expect(card).toContainText(t.channelAttention, { timeout: 90_000 });
    await screen('wa-attention');
    await press(card.getByRole('link', { name: t.waRenew }), seen(button(page, t.waStart)));
    const again = `code-${crypto.randomUUID()}`;
    server.signIns.set(again, phone);
    inWindow = `${told('FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING', { waba_id: '987654321' })};${answered(again)}`;
    await press(button(page, t.waStart), () => page.waitForURL('**/settings/channels'));
    await expect(card).toContainText(t.channelConnected);
    expect(problems).toEqual([]);

    // Another site cannot speak for Meta, and a refused number is explained.
    await page.goto(`/connect/whatsapp?workspace=${workspace}`);
    await expect(button(page, t.waStart)).toBeVisible();
    await page.evaluate(() =>
      window.postMessage(
        JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'ERROR', data: { error_message: 'forged' } }),
      ),
    );
    inWindow = `${told('FINISH', { waba_id: '987654321', phone_number_id: '123456789' })};${answered('unknown-code')}`;
    await page.getByLabel(t.numberUnused).check();
    await press(button(page, t.waStart), seen(page.getByText(t.signInRefused)));
    await expect(page.getByLabel(t.numberUnused)).toBeChecked();
    await expect(page.getByText('forged')).toHaveCount(0);

    script = null;
    await page.reload();
    await expect(page.getByText(t.waBlocked)).toBeVisible();
    await screen('wa-blocked');
    script = facebook;
    await press(button(page, t.retry), seen(button(page, t.waStart)));
    expect((await page.request.get('/connect/whatsapp')).headers()['cross-origin-opener-policy']).toBe(
      'same-origin-allow-popups',
    );
    expect((await page.request.get('/settings/channels')).headers()['content-security-policy']).not.toContain(
      'facebook',
    );
    writeFileSync(info.outputPath('clicks.txt'), log.join('\n'));
  });
}
