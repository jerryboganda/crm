import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { runJobs } from '../src/jobs';
import { periodText } from '../src/period';
import { reconcile } from '../src/reconcile';
import { fakeSite } from './fake-site';
import './people';
import { checkScreen, shotOf } from './screens';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const languages = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
const road = { en: 'Road bike', ar: 'دراجة طريق' };
const city = { en: 'City bike', ar: 'دراجة مدينة' };
const cargo = { en: 'Cargo bike', ar: 'دراجة شحن' };
const fields = {
  bike: { en: 'Bike type', ar: 'نوع الدراجة' },
  height: { en: 'Height in cm', ar: 'الطول بالسم' },
  trip: { en: 'Trip ends', ar: 'نهاية الرحلة' },
};
const names = {
  made: { en: 'Made for', ar: 'مناسبة لـ' },
  rider: { en: 'Shortest rider in cm', ar: 'أقصر راكب بالسم' },
  colour: { en: 'Frame colour', ar: 'لون الإطار' },
};
const link = { en: 'https://shop.example.test/road', ar: 'https://shop.example.test/ar/road' };
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Signs up a bicycle shop that already keeps three facts about its customers. */
async function visit(page: Page, info: TestInfo, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const origin = new URL(info.project.use.baseURL!).origin;
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  let workspace = '';
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  };
  const email = `attributes-${crypto.randomUUID()}@example.test`;
  await post('/api/auth/sign-up/email', {
    email,
    name: 'Shop Owner',
    password: 'attribute-screens-password',
  });
  workspace = (
    await post('/api/workspace', {
      ...{ action: 'create', name: 'Bicycle shop', locale, currency: 'GBP', timeZone: 'UTC' },
      template: 'retail',
    })
  ).id;
  for (const [name, type, options] of [
    [fields.bike, 'choice', [road, city]],
    [fields.height, 'number', []],
    [fields.trip, 'date', []],
  ] as const)
    await post('/api/custom-fields', { action: 'create', ...name, type, options, required: false });
  const [{ id: conversation }] = (await whole(page.request, workspace)).conversations;
  const button = (name: string, within: Locator | Page = page) =>
    within.getByRole('button', { name, exact: true });
  const box = (name: string, within: Locator | Page = page) => within.getByLabel(name, { exact: true });
  const summary = (name: string, within: Locator | Page = page) =>
    within.locator('summary').getByText(name, { exact: true });
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  const screen = (name: string) =>
    checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
  return { workspace, conversation, post, problems, button, box, summary, number, screen };
}

for (const [locale, theme, t] of languages)
  test(`PH-AI9 · a business says what its items are like and an offer shows which suit a customer in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const { workspace, conversation, post, problems, button, box, summary, number, screen } = await visit(
      page,
      info,
      locale,
      theme,
    );
    const called = (text: string, name: string) => fill(text, { name });

    // Settings
    await page.goto('/settings');
    await page.getByRole('link', { name: t.attributes, exact: true }).click();
    await expect(page.getByText(t.attributesNone)).toBeVisible();
    const list = page.getByRole('list', { name: t.attributes, exact: true });
    const add = async (name: { en: string; ar: string }, kind: string, more?: () => Promise<unknown>) => {
      await button(t.attributeAdd).click();
      await box(t.fieldNameEn).fill(name.en);
      await box(t.fieldNameAr).fill(name.ar);
      await page.getByLabel(t.fieldKind).selectOption(kind);
      await more?.();
      await button(t.attributeSave).click();
      await expect(list.getByText(name[locale], { exact: true })).toBeVisible();
      // The form closes a moment after its row shows, and then gives the focus back.
      await expect(button(t.attributeAdd)).toBeFocused();
    };
    await add(names.made, 'choice', async () => {
      await button(t.choiceAdd).click();
      for (const [place, name] of [road, city, cargo].entries()) {
        await box(fill(t.choiceEn, { count: number(place + 1) })).fill(name.en);
        await box(fill(t.choiceAr, { count: number(place + 1) })).fill(name.ar);
      }
      const match = page.getByLabel(t.attributeMatch);
      // Only a field that holds the same kind of answer can be compared.
      await expect(match.locator('option')).toHaveText([t.attributeNoMatch, fields.bike[locale]]);
      await expect(page.getByLabel(t.attributeDiffers)).toBeChecked();
      await match.selectOption({ label: fields.bike[locale] });
      await expect(page.getByLabel(t.attributeMatters)).toBeChecked();
      await expect(page.locator('.notice')).toContainText(cargo[locale]);
      await expect(page.locator('.notice')).not.toContainText(road[locale]);
      await screen('attribute-form');
    });
    await add(names.rider, 'number', async () => {
      await page.getByLabel(t.attributeMatch).selectOption({ label: fields.height[locale] });
      await page.getByLabel(t.attributeRule).selectOption({ label: t.ruleLess });
    });
    await add(names.colour, 'text');
    const row = (name: string) => list.getByRole('listitem').filter({ hasText: name });
    await expect(row(names.rider[locale])).toContainText(t.attributeDecides);
    await expect(row(names.colour[locale])).toContainText(t.attributeCompares);

    // By keyboard: a move keeps its button, and closing a form gives the focus back to what opened it.
    const up = button(called(t.fieldUpNamed, names.colour[locale]));
    await up.focus();
    await page.keyboard.press('Enter');
    await expect(list.getByRole('listitem').nth(1)).toContainText(names.colour[locale]);
    await expect(up).toBeFocused();
    const edit = button(called(t.fieldEditNamed, names.rider[locale]));
    await edit.focus();
    await page.keyboard.press('Enter');
    await expect(box(t.fieldNameEn)).toBeFocused();
    await expect(page.getByLabel(t.attributeRule)).toHaveValue('at_most');
    await button(t.cancel).focus();
    await page.keyboard.press('Enter');
    await expect(edit).toBeFocused();

    await button(called(t.fieldArchiveNamed, names.colour[locale])).click();
    await summary(t.attributesArchived).click();
    await button(called(t.fieldRestoreNamed, names.colour[locale])).click();
    await expect(row(names.colour[locale])).toBeVisible();
    await page.getByLabel(t.coverField).selectOption({ label: fields.trip[locale] });
    await button(t.coverSave).click();
    await page.reload();
    await expect(page.getByLabel(t.coverField).locator('option:checked')).toHaveText(fields.trip[locale]);
    await screen('attributes');

    // The catalogue
    await page.goto('/settings/catalogue');
    await button(t.addProduct).click();
    const form = page.locator('form').filter({ has: page.getByRole('heading', { name: t.addProduct }) });
    await box(t.name, form).fill('Road rental');
    await box(t.sku, form).fill('RENT-1');
    await form.locator('input[name="price"]').fill('40.00');
    await summary(names.made[locale], form).click();
    await box(road[locale], form).check();
    await form.getByLabel(names.rider[locale]).fill('165');
    await form.getByLabel(names.colour[locale]).fill('Blue');
    await form.getByLabel(t.validFor).selectOption({ label: t.months });
    await form.getByLabel(fill(t.validCount, { unit: t.months })).fill('3');
    await box(t.linkEn, form).fill(link.en);
    await box(t.linkAr, form).fill(link.ar);
    await screen('attribute-product');
    await button(t.saveProduct, form).click();
    const item = (sku: string) => page.locator('.lines > li').filter({ hasText: sku });
    await expect(item('RENT-1')).toContainText(periodText('P3M', locale));
    await expect(item('RENT-1')).toContainText(road[locale]);
    // A cleared form does not carry one item's details to the next.
    await expect(form.locator('input[type="hidden"]')).toHaveCount(0);
    await expect(form.getByLabel(t.validFor)).toHaveValue('');

    // A box that is emptied on a saved item takes the detail away, and the rest stays.
    await item('RENT-1').locator('summary').getByText(t.change, { exact: true }).click();
    await expect(item('RENT-1').getByLabel(names.rider[locale])).toHaveValue('165');
    await box(t.linkAr, item('RENT-1')).fill('');
    await button(t.saveProduct, item('RENT-1')).click();
    await expect(item('RENT-1').getByRole('link', { name: t.linkAr })).toHaveCount(0);
    await expect(item('RENT-1').getByRole('link', { name: t.linkEn })).toHaveAttribute('href', link.en);

    // The same details from a file
    const sheet = async (text: string) => {
      const files = page.locator('input[type="file"]');
      await files.setInputFiles({ name: 'items.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
      await page.locator('form').filter({ has: files }).locator('button').first().click();
    };
    const file = page.locator('details').filter({ has: page.locator('input[type="file"]') });
    await file.locator('summary').click();
    const head = 'sku,name,price,made_for,frame_colour,valid_for,stock\n';
    await sheet(`${head}RENT-2,Weekend rental,15,Hovercraft,Red,2 days,`);
    await expect(page.getByText(new RegExp(`${names.made[locale]} · `))).toBeVisible();
    await sheet(
      `${head}RENT-2,Weekend rental,15,Road bike,Red,2 days,\nRENT-3,City rental,20,City bike,,no end,\nRENT-4,Old rental,9,Road bike,,no end,0`,
    );
    await expect(page.locator('td').filter({ hasText: `${names.colour[locale]}: Red` })).toBeVisible();
    await screen('attribute-import');
    await file.locator('.primary').click();
    await expect(item('RENT-3')).toContainText(t.noEndDate);
    await screen('attribute-catalogue');

    // An offer to a customer whose height nobody has asked about yet
    const contact = (await whole(page.request, workspace)).conversations[0].contact_id;
    const { rows } = await (
      await page.request.get('/api/custom-fields', { headers: { 'x-workspace': workspace } })
    ).json();
    const [bike, height, trip] = rows.map(({ id }: { id: string }) => id);
    const know = async (values: object) => {
      const read = await page.request.get(`/api/contacts/${contact}`, {
        headers: { 'x-workspace': workspace },
      });
      const { contact: held } = await read.json();
      await post(`/api/contacts/${contact}`, {
        ...{ action: 'profile', revision: held.updated_at, name: held.name, country: '', language: '' },
        ...{ timeZone: '', interests: [], labels: [], fields: values },
      });
    };
    await know({ [bike]: 'Road bike', [trip]: inDays(45) });
    await page.goto(`/inbox/${conversation}`);
    await summary(t.addDeal).click();
    await page.getByLabel(t.dealName).fill('Summer trip');
    await button(t.addDeal).click();
    const deal = page.getByRole('article', { name: 'Summer trip' });
    await summary(t.prepareOffer, deal).click();
    const choice = deal.getByRole('combobox', { name: t.product, exact: true });
    const group = (label: string) => choice.locator(`optgroup[label="${label}"] option`);
    await expect(deal.getByText(fill(t.fitAsk, { names: fields.height[locale] }))).toBeVisible();
    await expect(group(t.fitUnsure).filter({ hasText: 'Road rental' })).toHaveCount(1);
    await expect(group(t.fitOut)).toHaveCount(2);
    // Something sold out may well suit this customer, so it does not stand among what does not.
    await expect(group(t.fitBlocked)).toHaveText([/Old rental/]);

    // A change of width puts the form somewhere else and closes it, so it is checked open at each width.
    const clear = async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map(({ id, nodes }) => `${id} ${nodes[0].html}`)).toEqual([]);
    };
    // Why something does not suit, before anybody promises it
    await choice.selectOption({ label: await group(t.fitOut).filter({ hasText: 'Weekend' }).innerText() });
    await expect(deal.locator('.offer-facts')).toContainText(periodText('P2D', locale));
    await expect(deal.locator('.is-late')).toHaveCount(1);
    await choice.selectOption({ label: await group(t.fitOut).filter({ hasText: 'City' }).innerText() });
    await expect(deal.locator('.is-late')).toContainText(city[locale]);
    await expect(deal.locator('.is-late')).toContainText(road[locale]);
    await clear();
    await shotOf(deal, info.outputPath(`offer-out-${locale}.png`));

    // The answer the customer gave counts at once, in the form that asked for it.
    const card = page.getByRole('region', { name: t.profile });
    await button(t.editProfile, card).click();
    await card.getByLabel(fields.height[locale]).fill('180');
    await button(t.saveProfile, card).click();
    await expect(group(t.fitSuits)).toHaveCount(1);
    await page.reload();
    await summary(t.prepareOffer, deal).click();
    // What suits comes first and is already chosen.
    await expect(group(t.fitSuits)).toHaveCount(1);
    await expect(choice.locator('option:checked')).toContainText('Road rental');
    await expect(deal.getByRole('link', { name: t.linkEn })).toHaveAttribute('href', link.en);
    await expect(deal.getByRole('button', { name: new RegExp(t.linkEn) })).toBeVisible();
    // The same form inside the phone sheet
    await page.setViewportSize({ width: 360, height: 800 });
    await button(t.customerAndOffers).click();
    const phone = page.getByRole('dialog');
    await summary(t.prepareOffer, phone).click();
    await expect(phone.getByRole('link', { name: t.linkEn })).toBeVisible();
    await page.waitForTimeout(400);
    expect(await phone.evaluate((sheet) => sheet.scrollWidth - sheet.clientWidth)).toBeLessThanOrEqual(0);
    await clear();
    await phone.getByRole('link', { name: t.linkEn }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`offer-phone-${locale}.png`) });

    // When nothing suits, the form says so and leaves the choice open.
    const { products, attributes } = await whole(page.request, workspace);
    await post('/api/workspace', {
      ...{
        action: 'product-details',
        product: products.find(({ sku }: { sku: string }) => sku === 'SAMPLE-001')!.id,
      },
      attributes: { [attributes.find(({ key }: { key: string }) => key === 'made_for')!.id]: [city.en] },
    });
    await know({ [bike]: 'Road bike', [trip]: inDays(45), [height]: 150 });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await summary(t.prepareOffer, deal).click();
    await expect(deal.getByText(t.fitNone)).toBeVisible();
    await expect(choice).toHaveValue('');
    await shotOf(deal, info.outputPath(`offer-none-${locale}.png`));
    expect(problems).toEqual([]);
  });

for (const [locale, theme, t] of languages)
  test(`PH-AI9 · what the website says about an item stays as it is, and the rest can be filled in here in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const { post, problems, button, box, summary, screen } = await visit(page, info, locale, theme);
    const site = await fakeSite();
    try {
      for (const [name, type, options] of [
        [names.made, 'choice', [road, city]],
        [names.rider, 'number', []],
        [names.colour, 'text', []],
      ] as const)
        await post('/api/product-attributes', {
          ...{ action: 'create', ...name, type, options, matters: false, field: null, rule: 'same' },
        });
      const said = { id: 'SITE-1', name: 'Website rental', amount: 9000, currency: 'GBP', validFor: 'P1M' };
      site.offers = [{ ...said, attributes: { frame_colour: 'Green', made_for: ['Hovercraft'] } }];
      await page.goto('/settings/connections');
      await page.getByLabel(t.shopAddress).fill(site.address);
      const saved = page.waitForResponse(
        (answer) => answer.url().endsWith('/api/integrations') && answer.request().method() === 'POST',
      );
      await button(t.saveSite).click();
      site.key = (await (await saved).json()).key;
      await expect(page.getByLabel(t.copyKeyNow)).toBeVisible();
      await page.reload();
      await expect(
        page.getByText(t.siteApproved.split('{time}')[0].replace('{by}', 'Shop Owner')),
      ).toBeVisible();
      await screen('site-approved');
      await button(t.checkSite).click();

      // A value that does not fit is reported where the other website problems are.
      const row = page.locator('.lines > li').filter({ hasText: 'SITE-1' });
      await expect(async () => {
        // The PostgreSQL test server runs no worker, so this process does its work.
        if (process.env.CRM_TEST_DATABASE_URL) await runJobs({ 'sales.reconcile': reconcile }, 50);
        await page.goto('/settings/catalogue');
        await expect(row).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 30_000 });
      await expect(row).toContainText('Green');
      await row.locator('summary').getByText(t.change, { exact: true }).click();
      // Whoever chose the website stands behind what comes from it.
      const [before, after] = t.productVersionSite.split('{by}');
      await expect(row).toContainText(before.split('{time}')[1]);
      await expect(row).toContainText(`Shop Owner${after}`);
      await expect(row.getByLabel(names.colour[locale])).toBeDisabled();
      await expect(row.getByLabel(t.validFor)).toBeDisabled();
      await expect(row.getByText(t.itemOnSite)).toBeVisible();
      await row.getByLabel(names.rider[locale]).fill('150');
      await box(t.linkEn, row).fill(link.en);
      await screen('attribute-site');
      await button(t.saveProfile, row).click();
      await expect(row.getByRole('link', { name: t.linkEn })).toHaveAttribute('href', link.en);
      await expect(row).toContainText('Green');

      await page.goto('/sales/review');
      await expect(page.getByText(t.whyOfferDetails)).toBeVisible();
      await expect(page.getByText('SITE-1: made_for')).toBeVisible();
      await screen('attribute-report');
      expect(problems).toEqual([]);
    } finally {
      await site.stop();
    }
  });
