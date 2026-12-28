import { createHmac } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import { fakeChatwoot, type Mail } from './fake-chatwoot';
import { checkScreen } from './screens';

// The stand-in message server has one fixed port, so only specs named `live-*` may use it, one after another.
test.use({ baseURL: live.origin, actionTimeout: 20_000 });
let server: Awaited<ReturnType<typeof fakeChatwoot>>;
test.beforeAll(async () => void (server = await fakeChatwoot(live.platformToken, live.chatwootPort)));
test.afterAll(() => server.close());

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
const button = (place: Page | Locator, name: string) => place.getByRole('button', { name, exact: true });
const summary = (place: Page | Locator, name: string) => place.locator('summary').filter({ hasText: name });
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
  'base64',
);
const words = {
  en: {
    subject: 'The blue city bicycle in the window',
    asks: 'Is the blue city bicycle still in stock?',
    link: 'https://shop.example.test/bicycles/city-blue?size=54',
    quote: 'Our spring offers are here.',
    quoted: 'On Sun, 20 Dec 2026 at 10:00, Corner Bicycles wrote:',
    answer: 'It is, and the price list is attached.',
    signature: 'Corner Bicycles\nOpen from 9 to 5',
    customer: 'Nadia Hassan',
  },
  ar: {
    subject: 'دراجة المدينة الزرقاء في واجهة المتجر',
    asks: 'هل ما زالت دراجة المدينة الزرقاء متوفرة؟',
    link: 'https://shop.example.test/bicycles/city-blue?size=54',
    quote: 'وصلت عروض الربيع.',
    quoted: 'في الأحد، ٢٠ ديسمبر ٢٠٢٦ في ١٠:٠٠ ص تمت كتابة ما يلي بواسطة Corner Bicycles:',
    answer: 'نعم، وقائمة الأسعار مرفقة.',
    signature: 'متجر الدراجات\nنفتح من ٩ إلى ٥',
    customer: 'نادية حسن',
  },
};

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-B05a · a phone answers an email with its file and copies, and one that comes back says so, in ${locale}`, async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const said = words[locale];
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    // Nothing in a letter may make this page call another place.
    const outside: string[] = [];
    page.on('request', (request) => {
      if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(request.url())) outside.push(request.url());
    });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const toast = page.locator('.toast');

    // A business and its mailbox
    const address = `hello-${crypto.randomUUID().slice(0, 8)}@shop.example.test`;
    const mona = `mona-${crypto.randomUUID().slice(0, 8)}@example.test`;
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: live.origin }]);
    const post = async (path: string, data: object, workspace = '') => {
      const answer = await page.request.post(path, {
        headers: { origin: live.origin, 'x-workspace': workspace },
        data,
      });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    await post('/api/auth/sign-up/email', {
      email: `mail-${crypto.randomUUID()}@example.test`,
      name: 'Rana Owner',
      password: 'live-email-only-password',
    });
    const { id: workspace } = await post('/api/workspace', {
      action: 'create',
      name: 'Corner Bicycles',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const read = async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    await expect.poll(async () => (await read('/api/channels')).ready, { timeout: 30_000 }).toBe(true);

    await page.goto('/settings/channels');
    const mail = page.getByRole('region', { name: t.kindEmail, exact: true });
    const connect = fill(t.connectChannel, { channel: t.kindEmail });
    await summary(mail, connect).click();
    await expect(mail).toContainText(t.mailHelp);
    await mail.getByLabel(t.channelName, { exact: true }).fill('Shop mail');
    await mail.getByLabel(t.mailAddress).fill(address);
    for (const side of [t.mailIncoming, t.mailOutgoing]) {
      const group = mail.getByRole('group', { name: side });
      await group.getByLabel(t.mailServer).fill('mail.example.com');
      await group.getByLabel(t.mailUser).fill(address);
      await group.getByLabel(t.mailPassword).fill('synthetic-password');
    }
    await button(mail, connect).click();
    await expect(mail.getByText(t.channelConnected, { exact: true })).toBeVisible();
    await summary(mail, t.channelDetails).click();
    const signature = mail.getByLabel(t.mailSignature, { exact: false });
    await expect(signature).toHaveAccessibleDescription(t.mailSignatureHelp);
    await signature.fill(said.signature);
    await screen('email-channel');
    await button(mail, t.saveChannel).click();
    await expect(toast).toContainText(t.saved);
    await expect(signature).toHaveValue(said.signature);

    // The customer writes
    const inbox = server.items.inboxes.find(({ email }) => email === address)!;
    const hook = server.items.webhooks.find(({ account_id }) => account_id === inbox.account_id)!;
    const deliver = async (event: object) => {
      const body = JSON.stringify(event);
      const stamp = String(Math.floor(Date.now() / 1000));
      const signed = createHmac('sha256', hook.secret).update(`${stamp}.${body}`).digest('hex');
      const answer = await fetch(hook.url, {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'x-chatwoot-timestamp': stamp,
          'x-chatwoot-signature': `sha256=${signed}`,
        },
      });
      expect(answer.ok, await answer.text()).toBeTruthy();
    };
    const customer = { id: Math.floor(Math.random() * 1e8), name: said.customer, email: mona };
    const chat = server.chat(inbox.account_id, inbox.id, customer);
    const writes = (letter: Mail, to = chat) =>
      deliver(server.event('message_created', to, server.addLetter(to, letter)));
    const front = server.addPicture('front.png', png);
    await writes({
      subject: said.subject,
      cc: ['partner@example.test'],
      html: `<div>${said.asks}<br><br><a href="${said.link}">${said.link}</a><br><img src="${front}" width="500"><img src="https://spy.example.test/open.png" width="1" height="1"></div><div>${said.quoted}</div><blockquote>${said.quote}</blockquote>`,
      files: [{ ...server.addFile('papers.pdf', Buffer.from('%PDF-1.7 synthetic')), file_type: 'file' }],
    });

    await page.goto('/inbox');
    await page
      .getByRole('searchbox', { name: t.search })
      .or(page.getByLabel(t.search))
      .first()
      .fill(said.subject.slice(4, 16));
    const row = page.locator('.thread-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(said.subject);
    await row.click();
    const thread = page.locator('.thread');
    const letter = thread.locator('.message.incoming').first();
    await expect(thread.locator('.thread-subject')).toContainText(said.subject);
    await expect(letter).toContainText(said.asks);
    await expect(letter.getByRole('link', { name: said.link })).toHaveAttribute(
      'rel',
      'noopener noreferrer nofollow',
    );
    await expect(letter).toContainText('partner@example.test');
    await expect(letter.getByText(said.quote)).toBeHidden();
    await expect(letter.getByRole('img')).toHaveCount(1);
    await expect(letter).toContainText('papers.pdf');
    await summary(letter, t.mailEarlier).click();
    await expect(letter.getByText(said.quote)).toBeVisible();

    // The answer leaves from a phone
    await page.setViewportSize({ width: 360, height: 740 });
    const composer = thread.locator('.composer');
    const copies = composer.locator('.mail-copies');
    await expect(copies.locator('summary')).toContainText('partner@example.test');
    await copies.locator('summary').click();
    for (const line of ['Rana Owner', ...said.signature.split('\n')])
      await expect(copies).toContainText(line);
    await button(copies, fill(t.removeCopy, { address: 'partner@example.test' })).click();
    await expect(copies.locator('summary')).toContainText(t.mailNoCopies);
    const copyTo = copies.getByRole('textbox', { name: t.addCopyTo });
    await copyTo.fill('accounts@');
    await copyTo.press('Enter');
    await expect(copies.getByRole('status')).toHaveText(t.copyInvalid);
    await expect(copyTo).toHaveAttribute('aria-invalid', 'true');
    await copyTo.fill('Accounts@example.test, boss@example.test');
    await copyTo.press('Enter');
    await expect(copies.locator('.attached')).toHaveCount(2);
    await expect(copyTo).toHaveValue('');
    await composer.getByRole('textbox', { name: t.compose }).fill(said.answer);
    // The box scrolls by itself, so the page would not notice something too wide in it.
    const wide = () => composer.evaluate((box) => box.scrollWidth - box.clientWidth);
    expect(await wide()).toBe(0);
    await screen('email-reply');
    await page.setViewportSize({ width: 360, height: 740 });

    // A note goes to the team alone, so it has no copies. The reply keeps the ones that were chosen.
    await composer.getByRole('checkbox', { name: t.note }).check();
    await expect(copies).toHaveCount(0);
    await composer.getByRole('checkbox', { name: t.note }).uncheck();
    await page.reload();
    await expect(copies.locator('summary')).toContainText('boss@example.test');
    await copies.locator('summary').click();
    await button(copies, fill(t.removeCopy, { address: 'boss@example.test' })).click();
    await copies.getByRole('textbox', { name: t.addCopyTo }).fill('partner@');
    const send = button(composer, fill(t.sendOn, { channel: 'Shop mail' }));
    await send.click();
    await expect(toast).toContainText(t.copyInvalid);
    // An address nobody added yet still gets its copy.
    await copies.getByRole('textbox', { name: t.addCopyTo }).fill('partner@example.test');
    await composer.locator('.attach input').setInputFiles({
      name: 'prices.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 synthetic'),
    });
    await expect(composer).toContainText('prices.pdf');
    await send.click();
    const reply = thread.locator('.message.outgoing').first();
    await expect(reply).toContainText(t.sentState);
    await expect(reply).toContainText('accounts@example.test');
    await expect(composer.getByRole('textbox', { name: t.compose })).toHaveValue('');
    expect(server.letters.at(-1)).toMatchObject({
      from: `Corner Bicycles <${address}>`,
      to: mona,
      cc: ['accounts@example.test', 'partner@example.test'],
      subject: `Re: ${said.subject}`,
      files: ['prices.pdf'],
    });
    for (const line of [said.answer, 'Rana Owner', ...said.signature.split('\n')])
      expect(server.letters.at(-1)!.html).toContain(line);
    // The next reply starts again from the customer's own letter, with the list closed.
    await expect(copies.getByRole('textbox')).toBeHidden();
    await expect(copies.locator('summary')).toContainText('partner@example.test');
    await expect(copies.locator('summary')).not.toContainText('accounts@example.test');

    // An answer by machine is marked, and one that came back says why and what helps.
    await writes({
      subject: `Automatic reply: ${said.subject}`,
      auto: true,
      text: 'I am away until Monday.',
    });
    const auto = thread.locator('.message.incoming').nth(1);
    await expect(auto).toContainText(t.mailAuto);
    await expect(auto.locator('.mail-subject')).toHaveText(`Automatic reply: ${said.subject}`);
    const daemon = { id: customer.id + 1, name: 'Mail server', email: 'mailer-daemon@example.test' };
    const comesBack = (address: string) =>
      writes(
        {
          subject: 'Undelivered Mail Returned to Sender',
          from: daemon.email,
          auto: true,
          answers: [server.messages.findLast(({ content }) => content === said.answer)!.source_id],
          text: `<${address}>: host mx.example.test said: 550 5.1.1 User unknown`,
        },
        server.chat(inbox.account_id, inbox.id, daemon, 'bounce'),
      );
    await comesBack(mona);
    await expect(reply).toContainText(t.mailCameBack);
    await expect(reply).toContainText(t.mailNobody);
    await expect(reply).toContainText(t.mailCopiesWent.split('}')[1]);
    await expect(reply).toContainText(t.mailCameBackHelp);
    for (const copy of ['accounts@example.test', 'partner@example.test']) await comesBack(copy);
    await expect(reply).toContainText(t.mailMissed.split('{')[0]);
    await expect(reply).not.toContainText(t.mailCopiesWent.split('}')[1]);
    await expect(button(reply, t.sendAgain)).toHaveCount(0);
    await screen('email-thread');
    await reply.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`email-returned-${locale}.png`) });
    await page.setViewportSize({ width: 360, height: 740 });
    await reply.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`email-returned-360-${locale}.png`) });

    // A letter to more people than one reply can copy says so before anybody is left out.
    await expect(composer.getByText(t.mailMore)).toHaveCount(0);
    await writes({
      subject: `Re: ${said.subject}`,
      cc: Array.from({ length: 12 }, (_, index) => `guest-${index}@example.test`),
      text: said.asks,
    });
    await expect(composer.getByText(t.mailMore)).toBeVisible();
    expect(await wide()).toBe(0);
    await page.screenshot({ path: info.outputPath(`email-crowd-360-${locale}.png`) });
    await page.goto('/inbox');
    await expect(row.filter({ hasText: said.subject })).toHaveCount(1);
    await screen('email-list');

    expect(problems).toEqual([]);
    expect(outside).toEqual([]);
  });
