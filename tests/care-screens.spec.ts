import { expect, test, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { writeFileSync } from 'node:fs';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { asOwner } from './people';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const password = 'care-screens-only-password';
const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
// The PostgreSQL test server runs no worker, so nothing queued finishes there.
const works = !process.env.CRM_TEST_DATABASE_URL;

async function desk(browser: Browser, info: TestInfo, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const origin = new URL(info.project.use.baseURL!).origin;
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const problems: string[] = [];
  const log: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  const self = {
    page,
    problems,
    log,
    workspace: '',
    async post(path: string, data: object) {
      const answer = await page.request.post(path, {
        headers: { origin, 'x-workspace': self.workspace },
        data,
      });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    },
    async join(name: string) {
      const email = `${name.replaceAll(' ', '-')}-${crypto.randomUUID()}@example.test`;
      const { user } = await self.post('/api/auth/sign-up/email', { email, name, password });
      return { id: user.id as string, email };
    },
    async open(name: string) {
      self.workspace = (
        await self.post('/api/workspace', {
          action: 'create',
          name,
          locale,
          currency: 'GBP',
          timeZone: 'UTC',
          template: 'retail',
        })
      ).id;
    },
    button: (name: string | RegExp, within: Locator | Page = page) =>
      within.getByRole('button', { name, exact: true }),
    sees: (text: string | RegExp, within: Locator | Page = page) =>
      expect(within.getByText(text).first()).toBeVisible(),
    async press(target: Locator, outcome: () => Promise<unknown>) {
      const name = await target.evaluate((element) =>
        (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
      );
      await target.click();
      await outcome();
      log.push(`${new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/, ':id')} | ${name}`);
    },
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
  };
  return self;
}

for (const [locale, theme, t] of looks) {
  test(`S2.05 · an owner gives a system access and takes it away in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const heard: { event: string }[] = [];
    let answer = 200;
    const client = createServer(async (request, response) => {
      let raw = '';
      for await (const part of request) raw += part;
      heard.push(JSON.parse(raw));
      response.writeHead(answer).end();
    });
    await new Promise<void>((done) => client.listen(0, '127.0.0.1', done));
    const address = `http://127.0.0.1:${(client.address() as AddressInfo).port}/updates`;

    const owner = await desk(browser, info, locale, theme);
    const { page, press, button, sees } = owner;
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await owner.join('Key Owner');
    await owner.open('Keyed goods');
    await page.goto('/settings');
    await press(page.getByRole('link', { name: t.devTitle, exact: true }), () => sees(t.devKeysNone));
    await owner.screen('developers-empty');

    const maker = page.locator('details').filter({ hasText: t.devKeyNameHint });
    await press(maker.locator('summary'), () => expect(maker.getByLabel(t.devKeyName)).toBeVisible());
    await maker.getByLabel(t.devKeyName).fill('Till');
    await press(button(t.devMakeKey), () => sees(t.devNeedScope));
    await maker.getByLabel(t.scope_contacts_read).check();
    await maker.getByLabel(t.scope_catalogue_write).check();
    await maker.getByRole('combobox').selectOption('90');
    const once = page.getByLabel(t.devCopyNow);
    await press(button(t.devMakeKey), () => expect(once).toBeFocused());
    const key = await once.inputValue();
    await press(button(t.devCopy), () => sees(t.devCopied));
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(key);
    await owner.screen('developers-key');

    // The key works over HTTP for what it may do, and an item code may hold any character.
    const with_ = { headers: { authorization: `Bearer ${key}` } };
    const people = await page.request.get('/api/v1/contacts', with_);
    expect(people.status(), await people.text()).toBe(200);
    expect((await page.request.get('/api/v1/orders', with_)).status()).toBe(403);
    const description = page.getByRole('link', { name: t.devOpenApi });
    await expect(description).toHaveAttribute('href', '/api/v1/openapi.json');
    expect((await (await page.request.get('/api/v1/openapi.json')).json()).openapi).toBe('3.1.0');
    const code = 'TEA 100% / جديد';
    const saved = await page.request.put(`/api/v1/catalogue/${encodeURIComponent(code)}`, {
      ...with_,
      data: { name: 'Whole leaf', amount: 900, currency: 'GBP', stock: 4 },
    });
    expect(saved.status(), await saved.text()).toBe(200);
    expect(await saved.json()).toMatchObject({ id: code, amount: 900 });

    await press(button(t.devDone), () => expect(once).toHaveCount(0));
    await page.reload();
    await sees(t.devKeyUsed.split('{')[0].replace('\u2068', '').trim());
    await press(button(`${t.devRevoke}: Till`), () => expect(page.getByRole('dialog')).toBeVisible());
    await press(button(t.devRevoke, page.getByRole('dialog')), () => sees(t.devKeysNone));
    expect((await page.request.get('/api/v1/contacts', with_)).status()).toBe(401);

    const adder = page.locator('details').filter({ hasText: t.devTellAbout });
    await press(adder.locator('summary'), () => expect(adder.getByLabel(t.devAddress)).toBeVisible());
    await adder.getByLabel(t.devAddress).fill(address);
    await press(button(t.devAddAddress), () => sees(t.devNeedEvent));
    await adder.getByLabel(t.event_order_changed).check();
    await press(button(t.devAddAddress), () => expect(once).toBeFocused());
    await press(button(t.devDone), () => expect(once).toHaveCount(0));
    const state = (text: string) => page.getByText(text, { exact: true });
    const recent = page.locator('details').filter({ hasText: t.devRecentNone });
    await press(recent.locator('summary'), () => sees(t.devRecentNone));
    await press(button(`${t.devTry}: ${address}`), () =>
      // Specs share one queue on PostgreSQL, so another one may have sent it already.
      expect(
        works ? state(t.sent_delivered) : state(t.sent_waiting).or(state(t.sent_delivered)),
      ).toBeVisible(),
    );
    if (works) {
      expect(heard.map(({ event }) => event)).toEqual(['test']);
      answer = 500;
      await press(button(`${t.devTry}: ${address}`), () => expect(state(t.sent_failed)).toBeVisible());
      await sees(new RegExp(fill(t.devAnswered, { status: '500' }).slice(0, -1)));
      answer = 200;
      await press(button(new RegExp(`^${t.devResend}: `)).first(), () =>
        expect(state(t.sent_delivered)).toHaveCount(2),
      );
    }
    await owner.screen('developers');
    await press(button(`${t.devNewSecret}: ${address}`), () => sees(t.devNewSecretHelp));
    await press(button(t.devNewSecret, page.getByRole('dialog')), () => expect(once).toBeFocused());
    await sees(t.devOldSecret.split('{')[0].replace('\u2068', '').trim());
    await press(button(`${t.devRemove}: ${address}`), () => sees(t.devRemoveHelp));
    await press(button(t.devRemove, page.getByRole('dialog')), () => sees(t.devUpdatesNone));

    client.close();
    writeFileSync(info.outputPath(`clicks-${locale}.txt`), owner.log.join('\n'));
    expect(owner.problems).toEqual([]);
    await page.context().close();
  });

  test(`S2.08 · an owner takes a copy, sets limits, removes a customer and closes in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const owner = await desk(browser, info, locale, theme);
    const { page, press, button, sees } = owner;
    await owner.join('Data Owner');
    await owner.open('Closing goods');

    await page.goto('/settings');
    const daily = page.getByLabel(t.digestOn);
    await expect(daily).not.toBeChecked();
    await press(daily, () => expect(daily).toBeChecked());
    await page.reload();
    await expect(daily).toBeChecked();
    await owner.screen('settings');

    await press(page.getByRole('link', { name: t.dataTitle, exact: true }), () => sees(t.dataCopy));
    await owner.screen('data');
    await press(button(t.dataCopyMake), () => sees(t.dataCopyStarted));
    await press(page.getByRole('link', { name: t.dataCopySee }), () => page.waitForURL('**/downloads'));
    if (works) {
      const file = button(new RegExp(`^${t.fileDownload}: `));
      await expect(file).toHaveCount(1);
      await owner.screen('downloads');
      const saving = page.waitForEvent('download');
      await press(file, async () => expect((await saving).suggestedFilename()).toBe('business-records.zip'));
    }

    await page.goto('/settings/data');
    await page.getByLabel(t.dataKeepFiles).selectOption('12');
    await press(button(t.dataKeepSave), () => sees(t.dataKeepAsk));
    await press(button(t.cancel), () => expect(page.getByRole('dialog')).toHaveCount(0));
    await press(button(t.dataKeepSave), () => sees(t.dataKeepAsk));
    await press(button(t.dataKeepConfirm), () => sees(t.saved));
    await page.reload();
    await expect(page.getByLabel(t.dataKeepFiles)).toHaveValue('12');

    await page.goto('/customers');
    await page.locator('a.line').first().click();
    await press(button(t.forgetCustomer), () => sees(t.forgetHelp));
    await press(button(t.forgetConfirm), () => sees(t.forgetStarted));
    if (works)
      await expect(async () => {
        await page.reload();
        await expect(page.getByText(t.forgotten)).toBeVisible({ timeout: 1500 });
      }).toPass();
    if (works) {
      await expect(button(t.forgetCustomer)).toHaveCount(0);
      await expect(button(t.editProfile)).toHaveCount(0);
      await owner.screen('customer-removed');
    }

    await page.goto('/settings/data');
    await page.getByLabel(fill(t.dataNameAgain, { name: 'Closing goods' })).fill('Another shop');
    await press(button(t.dataCloseNow), () => sees(t.nameDiffers));
    await page.getByLabel(fill(t.dataNameAgain, { name: 'Closing goods' })).fill('Closing goods');
    await press(button(t.dataCloseNow), () =>
      expect(page.getByRole('heading', { name: t.dataClosing })).toBeVisible(),
    );
    await owner.screen('data-closing');
    await page.goto('/today');
    await press(page.getByRole('link', { name: t.bannerReview }), () => page.waitForURL('**/settings/data'));
    await press(button(t.dataReopen), () => sees(t.dataReopened));
    await expect(page.getByRole('link', { name: t.bannerReview })).toHaveCount(0);

    writeFileSync(info.outputPath(`clicks-${locale}.txt`), owner.log.join('\n'));
    // The browser logs the refusal of the wrong name.
    expect(owner.problems.filter((text) => !/422/.test(text))).toEqual([]);
    await page.context().close();
  });

  test(`S2.07 · support pauses one kind of work and everyone it concerns is told in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.skip(works, 'only the database owner can appoint an operator');
    test.setTimeout(180_000);
    const [owner, manager, staff] = [
      await desk(browser, info, locale, theme),
      await desk(browser, info, locale, theme),
      await desk(browser, info, locale, theme),
    ];
    const name = `Held goods ${crypto.randomUUID().slice(0, 6)}`;
    await owner.join('Held Owner');
    await owner.open(name);
    const { email } = await manager.join('Held Manager');
    const { url } = await owner.post('/api/workspace', { action: 'invite', email, role: 'manager' });
    await manager.page.goto(url);
    await manager.button(t.accept).click();
    await expect(manager.page.getByRole('heading', { name: t.today })).toBeVisible();
    await asOwner('insert into operators (user_id) values ($1)', [(await staff.join('Held Staff')).id]);
    // Another spec's health round clears whatever it finds no cause for, in every business.
    const raise = () =>
      asOwner(
        `insert into health_alerts (workspace_id,code)
         select $1,unnest(array['channel','website','updates','sending','ai','work'])
         on conflict (workspace_id,code) do update set cleared_at=null`,
        [owner.workspace],
      );
    const raised = (look: () => Promise<unknown>) =>
      expect(async () => {
        await raise();
        await look();
      }).toPass({ timeout: 30_000 });

    const line = (text: string) => staff.page.getByRole('listitem').filter({ hasText: `${text} · ${name}` });
    await raised(async () => {
      await staff.page.goto('/operator');
      await expect(line(t.code_channel)).toBeVisible({ timeout: 3000 });
    });
    const form = staff.page.locator('details').filter({ hasText: t.opsHoldReason });
    await staff.press(form.locator('summary'), () => expect(form.getByLabel(t.opsHoldReason)).toBeVisible());
    await form.getByLabel(t.opsClient).selectOption({ label: name });
    await form.getByLabel(t.opsHoldWhat).selectOption('ai');
    await form.getByLabel(t.opsHoldReason).fill('Costs jumped, we are checking');
    await staff.press(staff.button(t.opsHold, form), () => expect(line(t.target_ai)).toBeVisible());
    await staff.screen('operator');

    await raised(async () => {
      await owner.page.goto('/today');
      await expect(owner.page.locator('.setup-prompt').filter({ hasText: t.trouble_work })).not.toContainText(
        t.troubleYours,
        { timeout: 3000 },
      );
      await expect(
        owner.page.locator('.setup-prompt').filter({ hasText: t.trouble_channel }),
      ).toHaveAttribute('href', '/settings/channels', { timeout: 3000 });
    });
    await owner.sees(/Costs jumped/);
    await owner.screen('today-troubles');
    await raised(async () => {
      await manager.page.goto('/today');
      await expect(manager.page.getByText(t.troubleOwner).first()).toBeVisible({ timeout: 3000 });
    });
    await expect(manager.page.getByRole('link', { name: t.trouble_channel })).toHaveCount(0);

    await staff.press(staff.button(`${t.opsResume}: ${t.target_ai}, ${name}`), () =>
      expect(line(t.target_ai)).toHaveCount(0),
    );
    await raised(async () => {
      await owner.page.reload();
      await expect(owner.page.getByText(t.trouble_channel).first()).toBeVisible({ timeout: 3000 });
    });
    await expect(owner.page.getByText(/Costs jumped/)).toHaveCount(0);
    await owner.post('/api/data', { action: 'close', name });
    await staff.page.reload();
    await expect(
      staff.page
        .getByRole('listitem')
        .filter({ hasText: name })
        .filter({ hasText: new RegExp(fill(t.opsClosingDates, { asked: '.+', date: '.+' })) }),
    ).toBeVisible();

    await staff.screen('operator-closing');

    writeFileSync(info.outputPath(`clicks-${locale}.txt`), staff.log.join('\n'));
    for (const one of [owner, manager, staff]) {
      expect(one.problems).toEqual([]);
      await one.page.context().close();
    }
  });
}
