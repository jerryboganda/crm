import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import type { LabelRow } from '../src/labels';
import { checkScreen } from './screens';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const names = {
  wholesale: { en: 'Wholesale', ar: 'جملة' },
  repair: { en: 'In for repair', ar: 'في الصيانة' },
  parts: { en: 'Waiting for parts', ar: 'بانتظار قطع' },
};
const password = 'label-screens-password';

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-D7 · a manager defines labels, and one tap puts one on a customer in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const problems: string[] = [];
    const watch = (page: Page) => {
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('pageerror', (error) => problems.push(error.message));
    };
    watch(page);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const poster =
      (page: Page) =>
      async (path: string, data: object, workspace = '') => {
        const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
        expect(answer.ok(), await answer.text()).toBeTruthy();
        return answer.json();
      };
    const post = poster(page);
    const email = `labels-${locale}-${crypto.randomUUID()}@example.test`;
    await post('/api/auth/sign-up/email', { email, name: 'Label Owner', password });
    const { id: workspace } = await post('/api/workspace', {
      ...{ action: 'create', name: 'Bicycle shop', locale, currency: 'GBP', timeZone: 'UTC' },
      template: 'retail',
    });
    const [{ id: conversation, contact_id: contact }] = (await whole(page.request, workspace)).conversations;
    const headers = { 'x-workspace': workspace };
    const rows = async (): Promise<LabelRow[]> =>
      (await (await page.request.get('/api/labels', { headers })).json()).rows;
    const held = async () => {
      const answer = await page.request.get(`/api/contacts/${contact}`, { headers });
      return (await answer.json()).contact.labels.map(({ name }: { name: string }) => name);
    };

    const button = (name: string | RegExp, within: Locator | Page = page) =>
      within.getByRole('button', { name, exact: true });
    const box = (name: string, within: Locator | Page = page) => within.getByLabel(name, { exact: true });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const called = (text: string, name: string) => fill(text, { name });
    const number = (value: number) => new Intl.NumberFormat(locale).format(value);
    const { wholesale, repair, parts } = {
      wholesale: names.wholesale[locale],
      repair: names.repair[locale],
      parts: names.parts[locale],
    };

    // Before there are any, the conversation says where they come from.
    await page.goto(`/inbox/${conversation}`);
    const labels = page.getByRole('region', { name: t.labels, exact: true });
    await expect(labels.getByText(t.labelsNone)).toBeVisible();
    await labels.getByRole('link', { name: t.labelsMake }).click();

    // Settings
    await expect(page.getByRole('heading', { name: t.labels, exact: true })).toBeVisible();
    await expect(page.getByText(t.labelsNone)).toBeVisible();
    const list = page.getByRole('list', { name: t.labels, exact: true });
    const add = async (name: string, colour: string, more?: () => Promise<unknown>) => {
      await button(t.labelAdd).click();
      await box(t.name).fill(name);
      await box(t.labelColour).fill(colour);
      await more?.();
      await button(t.labelSave).click();
    };
    await add(wholesale, '#ffd400', () => screen('label-form'));
    await expect(list.getByText(wholesale, { exact: true })).toBeVisible();
    await expect(button(t.labelAdd)).toBeFocused();
    await add(` ${wholesale.toUpperCase()} `, '#123456');
    await expect(page.getByText(t.labelExists)).toBeVisible();
    await box(t.name).fill(`${parts}, ${repair}`);
    await button(t.labelSave).click();
    await expect(page.getByText(t.labelName)).toBeVisible();
    await box(t.name).fill(parts);
    await button(t.labelSave).click();
    await expect(list.getByText(parts, { exact: true })).toBeVisible();
    await add('Repiar', '#0b1a5e');
    await button(called(t.fieldEditNamed, 'Repiar')).click();
    // The form that added it closes a moment after the list shows it.
    await box(t.name, list).fill(repair);
    await box(t.labelColour, list).fill('#8b1e3f');
    await button(t.labelSave).click();
    await expect(button(called(t.fieldEditNamed, repair))).toBeFocused();
    await button(called(t.fieldArchiveNamed, parts)).click();
    await expect(list.getByText(parts, { exact: true })).toHaveCount(0);
    await page.locator('summary').getByText(t.labelsArchived, { exact: true }).click();
    await screen('labels');
    await button(called(t.fieldRestoreNamed, parts)).click();
    await expect(list.getByText(parts, { exact: true })).toBeVisible();

    // One tap beside the conversation, and one more takes it off again.
    await page.goto(`/inbox/${conversation}`);
    const pick = (name: string, within: Locator = labels) => button(name, within);
    const on = (name: string, within?: Locator) =>
      expect(pick(name, within)).toHaveAttribute('aria-pressed', 'true');
    const off = (name: string, within?: Locator) =>
      expect(pick(name, within)).toHaveAttribute('aria-pressed', 'false');
    await off(repair);
    await pick(repair).click();
    await on(repair);
    await expect.poll(held).toEqual([repair]);
    // The keyboard stays where it was, and quick taps are all kept, in their order.
    await expect(pick(repair)).toBeFocused();
    await page.keyboard.press('Space');
    await pick(wholesale).click();
    await pick(parts).click();
    await pick(parts).click();
    await off(repair);
    await on(wholesale);
    await off(parts);
    await expect.poll(held).toEqual([wholesale]);
    await pick(repair).click();
    await expect.poll(async () => (await held()).length).toBe(2);
    await screen('conversation-labels');
    await page.reload();
    await on(repair);
    await on(wholesale);

    // A slow copy of the chat, asked for before a tap, arrives after the tap was saved. It must not show the old labels.
    const slow: (() => void)[] = [];
    const chat = `**/api/conversations/${conversation}`;
    await page.route(chat, async (route) => {
      const response = await route.fetch();
      await new Promise<void>((resolve) => slow.push(resolve));
      await route.fulfill({ response }).catch(() => undefined);
    });
    await pick(wholesale).click();
    await expect.poll(() => slow.length).toBeGreaterThan(0);
    await expect.poll(held).toEqual([repair]);
    const before = slow.length;
    await pick(parts).click();
    await expect.poll(async () => (await held()).length).toBe(2);
    await expect.poll(() => slow.length).toBeGreaterThan(before);
    const arrived = page.waitForResponse(chat);
    slow.splice(0, before).forEach((release) => release());
    await (await arrived).finished();
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await on(parts);
    await pick(parts).click();
    await expect.poll(held).toEqual([repair]);
    await page.unroute(chat);
    slow.splice(0).forEach((release) => release());
    await off(parts);
    await pick(wholesale).click();
    await expect.poll(async () => (await held()).length).toBe(2);
    await on(wholesale);
    await off(parts);

    // A label that a colleague archived a moment ago is refused, and leaves the screen.
    const at = Object.fromEntries((await rows()).map(({ name, id }) => [name, id]));
    await post('/api/labels', { action: 'archive', id: at[parts] }, workspace);
    if (await pick(parts).isVisible())
      await pick(parts)
        .click({ timeout: 500 })
        .catch(() => undefined);
    await expect(pick(parts)).toHaveCount(0);
    expect((await held()).length).toBe(2);
    await post('/api/labels', { action: 'restore', id: at[parts] }, workspace);

    // One tap of several is refused. What was said about it stays when the next one is saved.
    await page.reload();
    await on(repair);
    let refuse = true;
    let both = () => {};
    const tapped = new Promise<void>((done) => (both = done));
    await page.route('**/api/contacts/*', async (route) => {
      if (route.request().method() !== 'POST' || !refuse) return route.fallback();
      refuse = false;
      await tapped;
      await route.fulfill({ status: 503, json: { error: 'unavailable' } });
    });
    await pick(parts).click();
    await pick(wholesale).click();
    both();
    await expect.poll(held).toEqual([repair]);
    await expect(page.locator('.toast')).toContainText(t.unavailable);
    await off(parts);
    await off(wholesale);
    await page.unroute('**/api/contacts/*');
    await pick(wholesale).click();
    await expect.poll(async () => (await held()).length).toBe(2);

    // When the list of labels does not load, the customer's own ones still show, and one button tries again.
    await page.route('**/api/labels', (route) =>
      route.fulfill({ status: 503, json: { error: 'unavailable' } }),
    );
    await page.reload();
    await expect(labels.getByText(t.labelsError)).toBeVisible();
    await on(repair);
    await page.unroute('**/api/labels');
    await button(t.retry, labels).click();
    await off(parts);
    await expect(labels.getByText(t.labelsError)).toHaveCount(0);

    // An archived label still counts in an audience that has it, so the form says what it is.
    await post(
      '/api/broadcasts',
      {
        ...{ action: 'save', id: crypto.randomUUID(), revision: null, name: 'Spring bikes', channel: null },
        audience: {
          ...{ language: 'en', labels: [at[parts]], interests: [], fields: [], countries: [], stages: [] },
          ...{ bought: 'any', product: null, wroteWithin: null, silentFor: null },
        },
        ...{ en: 'Our spring bikes are here.', ar: null, templates: {}, due: null, perMinute: 60 },
      },
      workspace,
    );
    await post('/api/labels', { action: 'archive', id: at[parts] }, workspace);
    await page.goto('/settings/broadcasts');
    await button(t.editDraft).click();
    await page
      .locator('summary')
      .filter({ hasText: new RegExp(`^${t.labels}`) })
      .click();
    await expect(
      page.getByRole('checkbox', { name: fill(t.repTeamArchived, { name: parts }) }),
    ).toBeChecked();
    await screen('broadcast-archived-label');
    await post('/api/labels', { action: 'restore', id: at[parts] }, workspace);
    await page.goto(`/inbox/${conversation}`);
    await on(repair);

    // On a phone the same labels are the first thing in the sheet.
    await page.setViewportSize({ width: 360, height: 800 });
    await button(t.customerAndOffers).click();
    const sheet = page.getByRole('dialog').getByRole('region', { name: t.labels, exact: true });
    await on(repair, sheet);
    await expect(pick(parts, sheet)).toBeInViewport();
    await pick(parts, sheet).click();
    await on(parts, sheet);
    await expect.poll(async () => (await held()).length).toBe(3);
    expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(360);
    await page.screenshot({ path: info.outputPath(`sheet-${locale}.png`) });
    await pick(parts, sheet).click();
    await expect.poll(async () => (await held()).length).toBe(2);
    await page.setViewportSize({ width: 1280, height: 800 });

    // The list of customers
    const byLabel = page.getByRole('combobox', { name: t.labels });
    const person = page.getByRole('link', { name: /Sam Example/ });
    await page.goto('/customers');
    await expect(person.getByText(wholesale, { exact: true })).toBeVisible();
    await byLabel.selectOption(parts);
    await expect(page.getByText(t.customersNoMatch)).toBeVisible();
    await button(t.customersShowAll).click();
    await expect(person).toBeVisible();
    await byLabel.selectOption(wholesale);
    await expect(person).toBeVisible();
    await screen('customers-by-label');

    // The inbox, and a view of it that keeps the label
    await page.goto('/inbox');
    const talk = page.locator('.thread-row');
    await expect(talk.first()).toBeVisible();
    await page.locator('summary').getByText(t.filters).first().click();
    await byLabel.selectOption(parts);
    await expect(page.getByText(t.noMatches)).toBeVisible();
    await byLabel.selectOption(repair);
    await expect(talk.first()).toBeVisible();
    await page.getByLabel(t.viewName).fill('Shop floor');
    await button(t.saveView).click();
    await expect(page.getByText(t.viewSaved)).toBeVisible();
    await byLabel.selectOption('');
    await page.getByRole('combobox', { name: t.savedView }).selectOption('Shop floor');
    await expect(byLabel).toHaveValue(at[repair]);

    // The audience of a broadcast
    await page.goto('/settings/broadcasts');
    await button(t.broadcastNew).click();
    await page.locator('summary').getByText(t.labels, { exact: true }).click();
    await page.getByRole('checkbox', { name: wholesale, exact: true }).check();
    await screen('audience-by-label');

    // A corrected sheet says which labels it would add before it adds them.
    await page.goto('/settings/fields');
    const sheetFile = async (text: string) => {
      const file = { name: 'customers.csv', mimeType: 'text/csv', buffer: Buffer.from(text) };
      await page.getByLabel(t.importChoose).setInputFiles(file);
      await button(t.importCheck).click();
    };
    await post('/api/labels', { action: 'archive', id: at[parts] }, workspace);
    await sheetFile(`phone,labels\n+12025550101,${parts}`);
    await expect(page.getByText(t.importLabel)).toBeVisible();
    await sheetFile(`phone,labels\n+12025550101,${wholesale} / Trade fair`);
    await expect(page.getByText(called(t.importLabels, '').slice(0, 12))).toContainText('Trade fair');
    await screen('import-labels');
    await button(t.importSave).click();
    await expect(page.getByText(fill(t.importDone, { count: number(1) }))).toBeVisible();
    expect(await held()).toEqual(expect.arrayContaining([wholesale, 'Trade fair']));

    // With many labels the common ones come first, and the rest can be searched.
    for (let place = 1; place <= 14; place++)
      await post('/api/labels', { action: 'create', name: `Route ${place}`, colour: '#2e7d32' }, workspace);
    await page.goto('/customers');
    await byLabel.selectOption('');
    await person.click();
    await on('Trade fair');
    await expect(pick('Route 7')).toBeHidden();
    await labels.locator('summary').click();
    await box(t.labelFind).fill('route 99');
    await expect(labels.getByText(t.labelNoMatch)).toBeVisible();
    await box(t.labelFind).fill('route 7');
    await expect(pick('Route 8')).toHaveCount(0);
    await pick('Route 7').click();
    await on('Route 7');
    await expect.poll(held).toContain('Route 7');
    await expect(pick('Route 7')).toBeFocused();
    await screen('customer-labels');
    await labels.locator('summary').click();
    await on('Route 7');
    await expect(pick('Route 8')).toBeHidden();

    // Staff put labels on customers too, and find no way to change the labels themselves.
    const staff = await browser.newContext({ baseURL: origin, colorScheme: theme, reducedMotion: 'reduce' });
    await staff.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const desk = await staff.newPage();
    watch(desk);
    const call = poster(desk);
    const hired = `labels-staff-${locale}-${crypto.randomUUID()}@example.test`;
    const { url } = await post(
      '/api/workspace',
      { action: 'invite', email: hired, role: 'agent' },
      workspace,
    );
    await call('/api/auth/sign-up/email', { email: hired, name: 'Shop Staff', password });
    await call('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, workspace);
    await post(
      '/api/workspace',
      { action: 'assign', conversation, member: null, note: 'Passing it on' },
      workspace,
    );
    await desk.goto(`/inbox/${conversation}`);
    const theirs = desk.getByRole('region', { name: t.labels, exact: true });
    await on(wholesale, theirs);
    await pick(wholesale, theirs).click();
    await off(wholesale, theirs);
    await expect.poll(held).not.toContain(wholesale);
    await desk.goto('/settings');
    await expect(desk.getByRole('link', { name: t.preferences, exact: true })).toBeVisible();
    await expect(desk.getByRole('link', { name: t.labels, exact: true })).toHaveCount(0);
    await staff.close();

    // What was refused on purpose, and nothing else.
    expect(problems.filter((text) => !/\b(400|409|503)\b/.test(text))).toEqual([]);
  });
