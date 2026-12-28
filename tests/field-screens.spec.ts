import { expect, test, type Locator } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const names = {
  bike: { en: 'Bike type', ar: 'نوع الدراجة' },
  height: { en: 'Height in cm', ar: 'الطول بالسم' },
  service: { en: 'Next service', ar: 'الصيانة القادمة' },
  area: { en: 'Area', ar: 'المنطقة' },
  frame: { en: 'Frame size', ar: 'مقاس الإطار' },
};
const road = { en: 'Road bike', ar: 'دراجة طريق' };
const city = { en: 'City bike', ar: 'دراجة مدينة' };

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-D5 and PH-AI14 · a business makes its own fields, fills them in and finds people by them in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const post = async (path: string, data: object, workspace = '') => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const email = `fields-${locale}-${crypto.randomUUID()}@example.test`;
    await post('/api/auth/sign-up/email', { email, name: 'Field Owner', password: 'field-screens-password' });
    const { id: workspace } = await post('/api/workspace', {
      ...{ action: 'create', name: 'Bicycle shop', locale, currency: 'GBP', timeZone: 'UTC' },
      template: 'retail',
    });
    const [{ id: conversation }] = (await whole(page.request, workspace)).conversations;

    const button = (name: string, within: Locator | typeof page = page) =>
      within.getByRole('button', { name, exact: true });
    const box = (name: string, within: Locator | typeof page = page) =>
      within.getByLabel(name, { exact: true });
    const select = (name: string, within: Locator | typeof page = page) =>
      within.getByRole('combobox', { name });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const called = (text: string, name: string) => fill(text, { name });

    // Settings
    await page.goto('/settings');
    await page.getByRole('link', { name: t.customerFields, exact: true }).click();
    await expect(page.getByText(t.fieldsNone)).toBeVisible();
    const list = page.getByRole('list', { name: t.customerFields, exact: true });
    const add = async (name: { en: string; ar: string }, kind: string, more?: () => Promise<unknown>) => {
      await button(t.fieldAdd).click();
      await box(t.fieldNameEn).fill(name.en);
      await box(t.fieldNameAr).fill(name.ar);
      await page.getByLabel(t.fieldKind).selectOption(kind);
      await more?.();
      await button(t.fieldSave).click();
      await expect(list.getByText(name[locale], { exact: true })).toBeVisible();
    };
    await add(names.bike, 'choice', async () => {
      const choice = (place: number, name: { en: string; ar: string }) =>
        box(fill(t.choiceEn, { count: number(place + 1) }))
          .fill(name.en)
          .then(() => box(fill(t.choiceAr, { count: number(place + 1) })).fill(name.ar));
      await choice(0, road);
      await choice(1, road);
      await button(t.fieldSave).click();
      await expect(page.getByText(t.choiceRepeated)).toBeVisible();
      await choice(1, city);
      await button(t.choiceAdd).click();
      await button(fill(t.choiceRemove, { count: number(3) })).click();
      await screen('field-form');
    });
    await add(names.height, 'number', () => page.getByLabel(t.fieldMustHelp).check());
    await add(names.service, 'date');
    await add(names.area, 'text');
    await button(called(t.fieldUpNamed, names.area[locale])).click();
    await expect(list.getByRole('listitem').nth(2)).toContainText(names.area[locale]);
    // The same button takes the next step, without looking for it again.
    await expect(button(called(t.fieldUpNamed, names.area[locale]))).toBeFocused();
    await button(called(t.fieldEditNamed, names.area[locale])).click();
    await expect(page.locator('code').getByText('area', { exact: true })).toBeVisible();
    await box(t.fieldNameEn).fill('Part of town');
    await box(t.fieldNameAr).fill('الحي');
    await button(t.fieldSave).click();
    const area = { en: 'Part of town', ar: 'الحي' }[locale];
    await expect(list.getByText(area, { exact: true })).toBeVisible();
    await button(called(t.fieldArchiveNamed, area)).click();
    await expect(list.getByText(area, { exact: true })).toHaveCount(0);
    await page.locator('summary').getByText(t.fieldsArchived, { exact: true }).click();
    await screen('fields');
    await button(called(t.fieldRestoreNamed, area)).click();
    await expect(list.getByText(area, { exact: true })).toBeVisible();

    // Beside the conversation
    await page.goto(`/inbox/${conversation}`);
    const card = page.getByRole('region', { name: t.profile });
    await button(t.editProfile, card).click();
    await select(names.bike[locale], card).selectOption('City bike');
    await box(names.service[locale], card).fill('2027-03-09');
    await box(area, card).fill('Harbour');
    await select(t.country, card).selectOption('EG');
    // Nothing leaves while the required box is empty or holds something else than a number.
    const height = card.getByLabel(names.height[locale]);
    await button(t.saveProfile, card).click();
    await expect(height).toBeFocused();
    await height.fill('tall');
    await button(t.saveProfile, card).click();
    await expect(button(t.saveProfile, card)).toBeVisible();
    await height.fill('١٧٢٫٥');
    await button(t.saveProfile, card).click();
    await expect(height).toHaveCount(0);
    for (const fact of [city[locale], 'Harbour', number(172.5), day('2027-03-09')])
      await expect(card.getByText(fact, { exact: true })).toBeVisible();

    // The open form holds the zone too, so the suggestion waits until it is closed. A box that became required
    // meanwhile appears when the save is refused, and what was typed stays.
    await expect(button(t.zoneUse, card)).toBeVisible();
    await button(t.editProfile, card).click();
    await expect(button(t.zoneUse, card)).toHaveCount(0);
    await box(area, card).fill('Old Town');
    const frame = { action: 'create', ...names.frame, type: 'text', required: true, options: [] };
    await post('/api/custom-fields', frame, workspace);
    await button(t.saveProfile, card).click();
    await expect(page.getByText(t.fieldRequired, { exact: true })).toBeVisible();
    await card.getByLabel(names.frame[locale]).fill('Medium');
    await page.screenshot({ path: info.outputPath(`card-${locale}.png`) });
    await button(t.saveProfile, card).click();
    for (const fact of ['Old Town', 'Medium'])
      await expect(card.getByText(fact, { exact: true })).toBeVisible();

    // The country leaves no doubt about the time, so one press is enough.
    await expect(page.locator('.thread-head').getByText(plain(t.customerTime))).toHaveCount(0);
    await button(t.zoneUse, card).click();
    const there = new Intl.DateTimeFormat(locale, { timeZone: 'Africa/Cairo', timeZoneName: 'shortGeneric' });
    const zone = there.formatToParts().find(({ type }) => type === 'timeZoneName')!.value;
    await expect(card.locator('dd').filter({ hasText: zone })).toBeVisible();
    await expect(page.locator('.thread-head').getByText(plain(t.customerTime))).toBeVisible();
    await expect(button(t.zoneUse, card)).toHaveCount(0);
    await button(t.editProfile, card).click();
    await expect(card.getByLabel(t.customerZone)).toHaveValue('Africa/Cairo');
    await screen('conversation');
    // On a phone the same card is in the sheet, and the form in it fits.
    await page.setViewportSize({ width: 360, height: 800 });
    await button(t.customerAndOffers).click();
    const phone = page.getByRole('dialog').getByRole('region', { name: t.profile });
    await button(t.editProfile, phone).click();
    await expect(select(names.bike[locale], phone)).toHaveValue('City bike');
    expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(360);
    await select(names.bike[locale], phone).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`sheet-${locale}.png`) });
    await select(t.customerZone, phone).selectOption('');
    await button(t.saveProfile, phone).click();
    await expect(page.locator('.thread-head').getByText(plain(t.customerTime))).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 800 });

    // The list of customers
    const person = page.getByRole('link', { name: /Sam Example/ });
    await page.goto('/customers');
    await expect(person).toBeVisible();
    await box(t.searchCustomers).fill('old town');
    await expect(person).toBeVisible();
    await box(t.searchCustomers).fill('');
    await page.locator('summary').getByText(t.customersNarrow).click();
    await select(names.bike[locale]).selectOption('Road bike');
    await expect(page.getByText(t.customersNoMatch)).toBeVisible();
    await button(t.customersShowAll).first().click();
    await expect(person).toBeVisible();
    await select(names.bike[locale]).selectOption('City bike');
    const tall = page.getByRole('group', { name: names.height[locale] });
    await box(t.fieldFrom, tall).fill('170');
    await box(t.fieldTo, tall).fill('172');
    await expect(page.getByText(t.customersNoMatch)).toBeVisible();
    await box(t.fieldTo, tall).fill('172.5');
    await expect(person).toBeVisible();
    await screen('customers-narrowed');

    // The audience of a broadcast
    await page.goto('/settings/broadcasts');
    await button(t.broadcastNew).click();
    await page.locator('summary').getByText(names.bike[locale]).click();
    await page.getByRole('checkbox', { name: road[locale], exact: true }).check();
    await page.getByRole('checkbox', { name: city[locale], exact: true }).check();
    await page.locator('summary').getByText(names.height[locale]).click();
    await box(t.fieldFrom, page.getByRole('group', { name: names.height[locale] })).fill('170');
    await expect(page.locator('summary').getByText(number(170))).toBeVisible();
    await screen('audience');

    // A corrected sheet
    await page.goto('/settings/fields');
    const sheet = async (text: string) => {
      const buffer = Buffer.from(text);
      await page
        .getByLabel(t.importChoose)
        .setInputFiles({ name: 'customers.csv', mimeType: 'text/csv', buffer });
      await button(t.importCheck).click();
    };
    await sheet('phone,height_in_cm\n+12025550101,tall');
    await expect(page.getByText(t.importRefused)).toBeVisible();
    await sheet('phone,height_in_cm,colour\n+12025550101,180,red');
    await expect(page.getByText('180', { exact: true })).toBeVisible();
    await screen('import');
    await button(t.importSave).click();
    await expect(page.getByText(fill(t.importDone, { count: number(1) }))).toBeVisible();
    await sheet('phone,height_in_cm\n+12025550101,180');
    await expect(page.getByText(t.importSame)).toBeVisible();

    // The customer's own page has the same card.
    await page.goto('/customers');
    await person.click();
    await button(t.editProfile).click();
    await expect(page.getByLabel(names.height[locale])).toHaveValue('180');
    await screen('customer');

    // A filter that is still on can be seen and taken off, even when every field has been archived since.
    await page.goBack();
    await page.locator('summary').getByText(t.customersNarrow).click();
    await select(names.bike[locale]).selectOption('City bike');
    await expect(button(t.customersShowAll)).toBeVisible();
    const answer = await page.request.get('/api/custom-fields', { headers: { 'x-workspace': workspace } });
    for (const { id } of (await answer.json()).rows)
      await post('/api/custom-fields', { action: 'archive', id }, workspace);
    await page.getByRole('link', { name: t.settings, exact: true }).first().click();
    await page.waitForURL(/\/settings/);
    await page.getByRole('link', { name: t.customers, exact: true }).first().click();
    await page.waitForURL(/\/customers$/);
    await page.locator('summary').getByText(t.customersNarrow).click();
    await expect(select(names.frame[locale])).toHaveCount(0);
    await expect(select(names.bike[locale])).toHaveValue('City bike');
    await button(t.customersShowAll).click();
    await expect(page.locator('summary').getByText(t.customersNarrow)).toHaveCount(0);
    await expect(person).toBeVisible();
    // The one refusal is the save that lacked the new box.
    expect(problems).toEqual([expect.stringContaining('400')]);

    function number(value: number) {
      return new Intl.NumberFormat(locale).format(value);
    }
    function day(value: string) {
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
        new Date(value),
      );
    }
    /** The words before the time. */
    function plain(text: string) {
      return text.split('\u2068')[0].trim();
    }
  });
