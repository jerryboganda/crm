import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-B03, PH-AI13, PH-AI14 · reminders by date, an agreed follow-up and the last day of access work in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    const origin = new URL(info.project.use.baseURL!).origin;
    const prepare = async (screen: Page) => {
      screen.on(
        'console',
        (message) =>
          message.type() === 'error' && problems.push(`${message.text()} ${message.location().url}`),
      );
      screen.on('pageerror', (error) => problems.push(error.message));
      await screen.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
      await screen.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    };
    await prepare(page);
    let workspace = '';
    const post = async (path: string, data: object, from = page) => {
      const answer = await from.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const act = (action: object, from = page) => post('/api/workspace', action, from);
    const get = async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    const screen = (name: string, on: Page = page) =>
      checkScreen(on, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const button = (name: string, within: Page | Locator) =>
      within.getByRole('button', { name, exact: true });
    const summary = (name: string, within: Page | Locator) =>
      within.locator('summary').getByText(name, { exact: true });
    const sees = (text: string | RegExp, within: Page | Locator = page) =>
      expect(within.getByText(text).first()).toBeVisible();

    const password = 'reminder-screen-only-password';
    await post('/api/auth/sign-up/email', {
      email: `reminders-${crypto.randomUUID()}@example.test`,
      name: 'Olive Owner',
      password,
    });
    workspace = (
      await act({
        ...{ action: 'create', name: 'Language school', locale, currency: 'GBP', timeZone: 'UTC' },
        template: 'education',
      })
    ).id;
    const { conversation } = (await get('/api/inbox')).rows[0];
    const { contact } = await get(`/api/conversations/${conversation}`);

    // A failed load says so. With no dates kept yet, the form says where to add one.
    await page.route('**/api/reminders', (route) => route.abort());
    await page.goto('/settings/reminders');
    await sees(t.remindersError);
    await page.unroute('**/api/reminders');
    await button(t.retry, page).click();
    await sees(t.remindersNone);
    await summary(t.reminderAdd, page).click();
    await expect(page.getByLabel(t.reminderCounts)).toHaveValue('access-end');
    await sees(t.reminderNoFields.split('{name}')[0].trim());

    const { rows: fields } = await post('/api/custom-fields', {
      ...{
        action: 'create',
        en: 'Level test',
        ar: 'اختبار المستوى',
        type: 'date',
        required: false,
        options: [],
      },
    });
    await post(`/api/contacts/${contact.id}`, {
      ...{ action: 'profile', revision: contact.updated_at, name: contact.name, country: contact.country },
      ...{ language: contact.language, interests: contact.interests, fields: { [fields[0].id]: day(20) } },
    });
    await post(`/api/consent?conversation=${conversation}`, {
      ...{ purpose: 'sales-followup', status: 'opt-in', source: 'Phone' },
    });

    // Two steps, made with labels only, and the people they reach before anything is on.
    await page.reload();
    await summary(t.reminderAdd, page).click();
    await page.getByLabel(t.reminderName).fill('Test day');
    await expect(page.getByLabel(t.reminderCounts)).toHaveValue('date');
    const step = (number: number) =>
      page.getByRole('group', {
        name: fill(t.reminderStep, { number: new Intl.NumberFormat(locale).format(number) }),
      });
    await step(1).getByLabel(t.reminderDays).fill('7');
    await step(1).getByLabel(t.reminderAt).fill('18:30');
    await button(t.reminderStepAdd, page).click();
    await step(2).getByLabel(t.reminderDays).fill('2');
    await step(2).getByLabel(t.reminderSide).selectOption('1');
    await step(2).getByRole('combobox', { name: t.whatHappens }).selectOption('task');
    await step(2).getByRole('textbox', { name: t.englishTask }).fill('Ask {name} how the test went');
    await step(2).getByRole('textbox', { name: t.arabicTask }).fill('اسأل {name} عن الاختبار');
    await expect(button(t.turnOn, page)).toHaveCount(0);
    await button(t.checkFirst, page).focus();
    await page.keyboard.press('Enter');
    const next = page.getByRole('region', { name: t.reminderNext });
    await expect(next.getByRole('listitem').filter({ hasText: contact.name })).toHaveCount(2);
    await sees(t.dryNothingSent, next);
    await screen('reminder-preview');
    await button(t.turnOn, page).click();
    const rule = page.getByRole('listitem').filter({ hasText: 'Test day' }).first();
    await sees(t.reminderOn, rule);
    await screen('reminder-list');
    await button(fill(t.turnOffNamed, { name: 'Test day' }), rule).click();
    await expect(button(fill(t.turnOnNamed, { name: 'Test day' }), rule)).toBeVisible();
    await button(fill(t.turnOnNamed, { name: 'Test day' }), rule).click();
    await expect(button(fill(t.turnOffNamed, { name: 'Test day' }), rule)).toBeVisible();

    // The chat names the rule and the time on the clock of the customer.
    await page.goto(`/inbox/${conversation}`);
    const plans = page.getByRole('region', { name: t.followupsHere });
    await sees(/Test day/, plans);

    // On a phone the panel is a sheet, which starts afresh when the window changes its size.
    const sheet = async (name: string, open: string) => {
      await page.setViewportSize({ width: 360, height: 900 });
      await button(t.customerAndOffers, page).click();
      const dialog = page.getByRole('dialog');
      const panel = dialog.getByRole('region', { name: t.followupsHere });
      await summary(open, panel).click();
      await panel.scrollIntoViewIfNeeded();
      const wide = await panel.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(wide, `${name} overflows in the sheet`).toBeLessThanOrEqual(0);
      const low = await panel
        .locator('button:visible, summary:visible, select:visible, input:visible')
        .evaluateAll((items) => items.filter((item) => item.getBoundingClientRect().height < 44).length);
      expect(low, `${name} has small targets in the sheet`).toBe(0);
      await page.screenshot({ path: info.outputPath(`${name}-sheet-${locale}.png`) });
      await button(t.close, dialog).click();
      await page.setViewportSize({ width: 1280, height: 800 });
    };
    await sheet('agreed-form', t.agreeFollowup);

    // A yes that was spoken can be chosen too.
    const chat = `**/api/conversations/${conversation}*`;
    await page.route(chat, async (route) => {
      const json = await (await route.fetch()).json();
      const said = json.messages.findLast((one: { direction: string }) => one.direction === 'incoming');
      Object.assign(said, {
        text: '',
        files: [
          {
            ...{ id: said.id, message_id: said.id, name: 'voice.ogg', media_type: 'audio/ogg' },
            ...{ byte_count: 9, voice: true, ready: false, failure: null, transcript: null },
          },
        ],
      });
      await route.fulfill({ json });
    });
    await page.reload();
    await summary(t.agreeFollowup, plans).click();
    await expect(plans.getByLabel(t.agreeMessage).locator('option').first()).toContainText(t.voiceNote);
    await page.unrouteAll({ behavior: 'wait' });
    await page.reload();

    // What the customer agreed to is looked at before it is saved.
    const agree = async (purpose: string, ahead: number) => {
      await summary(t.agreeFollowup, plans).click();
      const form = plans.locator('details[open] form');
      await form.getByLabel(t.agreePurpose).fill(purpose);
      await form.getByLabel(t.agreeWhen).fill(`${day(ahead)}T17:00`);
      await form
        .getByRole('textbox', { name: t.messageLater, exact: true })
        .fill('Hi {name}, you asked us to write today.');
      await button(t.checkMessage, form).click();
      await sees(fill(t.agreedPurpose, { purpose }), form);
      return form;
    };
    const first = await agree('Evening course after payday', 3);
    await first.getByRole('status').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`agreed-check-${locale}.png`) });
    await button(t.agreeSave, plans).click();
    // The words stand in the preview too, so only the list says that it is saved.
    const saved = (purpose: string) =>
      expect(plans.locator('.offer').filter({ hasText: purpose })).toBeVisible();
    await saved('Evening course after payday');
    const form = await agree('Morning course instead', 5);
    await expect(form.getByText(/Evening course after payday/)).toBeVisible();
    await form.getByRole('status').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`agreed-replaces-${locale}.png`) });
    await button(t.agreeSaveInstead, form).click();
    await saved('Morning course instead');
    await summary(t.whatHappened, plans).click();
    await sees(new RegExp(t.why_replaced), plans);
    await screen('agreed-planned');
    await sheet('agreed-planned', t.whatHappened);

    // Access that somebody turns on by hand gets a last day, which can move later.
    const { id: opportunity } = await act({ action: 'opportunity', conversation, name: 'Evening course' });
    const { products } = await get('/api/workspace');
    const quote = await act({ action: 'quote', opportunity, product: products[0].id });
    const { latest } = await get(`/api/conversations/${conversation}`);
    await act({
      action: 'reply',
      conversation,
      text: quote.url,
      lastMessage: latest,
      request: crypto.randomUUID(),
    });
    await act({ action: 'sandbox-payment', ref: quote.ref });
    await page.goto(`/inbox/${conversation}?deal=${opportunity}`);
    const order = page.getByRole('article', { name: 'Evening course', exact: true }).locator('.order');
    await expect(order.getByLabel(t.accessLastDay)).toBeVisible();
    await screen('access-day');
    await order.getByLabel(t.accessLastDay).fill(day(40));
    await button(t.markActive, order).click();
    await summary(t.accessChangeEnd, order).click();
    await expect(order.getByLabel(t.accessLastDay)).toHaveValue(day(40));
    await order.getByLabel(t.accessLastDay).fill(day(50));
    await button(t.accessSaveEnd, order).click();
    await expect
      .poll(async () => (await get(`/api/conversations/${conversation}`)).orders[0].access_until)
      .toContain(day(50));

    // The payment ended the agreed one for good, and the history says why.
    await page.goto('/settings/history');
    await page.getByLabel(t.whichFollowup).selectOption('agreed');
    await sees(new RegExp(t.why_paid));

    // Removing a reminder asks first. A manager may do all this, and a rep never sees the page.
    await page.goto('/settings/reminders');
    await rule.getByText(t.changeReminder).click();
    await button(t.reminderRemove, rule).click();
    await button(t.remove, page.getByRole('dialog')).click();
    await sees(t.remindersNone);
    const email = `rep-${crypto.randomUUID()}@example.test`;
    const { url } = await act({ action: 'invite', email, role: 'agent' });
    const rep = await (await browser.newContext({ baseURL: origin })).newPage();
    await prepare(rep);
    await post('/api/auth/sign-up/email', { email, name: 'Sam Rep', password }, rep);
    await act({ action: 'join', token: url.split('.').at(-1) }, rep);
    await rep.goto('/settings/reminders');
    await sees(t.denied, rep);

    expect(problems.filter((problem) => !/ERR_FAILED/.test(problem))).toEqual([]);
  });
