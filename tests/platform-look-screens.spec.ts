import { expect, test, type Browser, type TestInfo } from '@playwright/test';
import { ar, en } from '../app/language';
import { neutralLook, neutralNames } from '../src/platform-names';
import { asOwner, holdName } from './people';
import { checkScreen } from './screens';
import { whole } from './whole';

/** Only the database owner can appoint an operator, and an embedded server's database is out of reach from here. */
const postgres = !!process.env.CRM_TEST_OWNER_URL;
test.use({ actionTimeout: 20_000 });
const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
const named = { en: 'Blue Lantern', ar: 'الفانوس الأزرق' };
const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
/** A report as the server hands it out, in a language of its own. */
const sheet = (locale: 'en' | 'ar') => ({
  ...{ business: { id: crypto.randomUUID(), name: 'Corner bicycles', logo: null }, title: 'July' },
  ...{ locale, zone: 'UTC', about: [], sheets: [], rows: 0 },
});
const logo = { name: 'logo.png', mimeType: 'image/png', buffer: picture };

async function member(browser: Browser, info: TestInfo, locale: string, theme: 'light' | 'dark') {
  const origin = new URL(info.project.use.baseURL!).origin;
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const joined = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin },
    data: {
      ...{ name: 'Look Operator', email: `look-${crypto.randomUUID()}@example.test` },
      password: 'platform-look-only-password',
    },
  });
  expect(joined.ok(), await joined.text()).toBeTruthy();
  return { context, page, id: (await joined.json()).user.id as string };
}

for (const [locale, theme, t] of looks) {
  test(`PH-W5 · the page for the name and look fits, and says when it cannot load or save, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    const { context, page } = await member(browser, info, locale, theme);
    let broken = true;
    const saved: object[] = [];
    let look: object = neutralLook;
    await page.route('**/api/operator/look', async (route) => {
      if (broken) return route.fulfill({ status: 500, json: {} });
      if (route.request().method() === 'POST') {
        const { nameEn, nameAr, accent, support } = route.request().postDataJSON();
        saved.push(route.request().postDataJSON());
        look = { ...neutralLook, names: { en: nameEn, ar: nameAr }, named: true, accent, support };
      }
      return route.fulfill({ json: { look, neutral: neutralNames } });
    });
    await page.goto('/operator/look');
    await expect(page.getByText(t.platformLookError)).toBeVisible();
    broken = false;
    await page.getByRole('button', { name: t.retry }).click();
    const group = page.getByRole('group', { name: t.platformName });
    await expect(group.getByLabel(t.english)).toHaveValue('');
    await checkScreen(page, 'platform-look', (file) => info.outputPath(`${file}-${locale}.png`));

    await group.getByLabel(t.english).fill(named.en);
    await page.getByRole('button', { name: t.platformSave }).click();
    await expect(page.getByRole('status').filter({ hasText: t.platformBothNames })).toBeVisible();
    expect(saved).toEqual([]);
    await group.getByLabel(t.arabic).fill(named.ar);
    await page.getByLabel(t.platformSupport).fill('help@lantern.test');
    await page.getByLabel(t.pickColour).fill('#1f6f8b');
    await page.getByRole('button', { name: t.platformSave }).click();
    await expect(page.getByRole('status').filter({ hasText: t.saved })).toBeVisible();
    const sent = { nameEn: named.en, nameAr: named.ar, accent: '#1f6f8b', support: 'help@lantern.test' };
    expect(saved).toEqual([{ action: 'save', ...sent }]);
    await context.close();
  });

  test(`PH-W5 · a printed report carries the name of the service and of the business, and none of the app, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    const { context, page } = await member(browser, info, locale, theme);
    const made = await page.request.post('/api/workspace', {
      headers: { origin: new URL(info.project.use.baseURL!).origin, 'x-workspace': '' },
      data: {
        ...{ action: 'create', name: 'Corner bicycles', locale, currency: 'GBP' },
        ...{ timeZone: 'UTC', template: 'retail' },
      },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    await page.goto('/overview');
    const onPaper = page.locator('.print-only .wordmark');
    await expect(page.getByRole('region', { name: t.repPath })).toBeVisible();
    await expect(onPaper).toBeHidden();
    await page.evaluate(() => (window.print = () => void (document.title = 'printed')));
    await page.getByRole('button', { name: t.printReport }).click();
    await expect(page).toHaveTitle('printed');
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 794, height: 1123 });
    await expect(onPaper).toBeVisible();
    await expect(onPaper).not.toBeEmpty();
    await expect(page.getByRole('heading', { name: t.overview, level: 1 })).toBeVisible();
    await expect(page.locator('main .print-only').first()).toContainText('Corner bicycles');
    for (const part of ['.rail', '.tabs']) await expect(page.locator(part)).toBeHidden();
    await expect(page.getByRole('button', { name: t.printReport })).toBeHidden();
    await expect(page.getByRole('button', { name: t.repOwnDates })).toBeHidden();
    await expect(page.getByText(t.repMore)).toBeHidden();
    // Pale letters of a dark screen would hardly show on paper.
    const ink = await page.locator('h1').evaluate((title) => getComputedStyle(title).color);
    expect(ink).toBe('rgb(0, 0, 0)');
    // A narrowed report says so on paper, where the lists that narrowed it are gone.
    const { staff } = await whole(page.request, (await made.json()).id);
    await page.goto(`/overview?staff=${staff[0].user_id}`);
    await expect(
      page.locator('.print-only').filter({ hasText: `${t.repPerson}: ${staff[0].name}` }),
    ).toBeVisible();
    await expect(page.getByRole('combobox', { name: t.repPerson })).toBeHidden();
    await page.screenshot({ path: info.outputPath(`report-on-paper-${locale}.png`) });
    await context.close();
  });

  test(`PH-W5 · an operator names the service, and visitors see it from the front page to the phone, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.skip(!postgres, 'needs PostgreSQL');
    test.setTimeout(180_000);
    const letGo = await holdName(info);
    const { context, page, id } = await member(browser, info, locale, theme);
    await asOwner('insert into operators (user_id) values ($1)', [id]);
    await page.goto('/operator');
    await page.getByRole('link', { name: t.platformLook }).click();
    const group = page.getByRole('group', { name: t.platformName });
    try {
      await group.getByLabel(t.english).fill(named.en);
      await group.getByLabel(t.arabic).fill(named.ar);
      await page.getByLabel(t.platformSupport).fill('help@lantern.test');
      await page.getByLabel(t.pickColour).fill('#7a1f5c');
      await page.getByRole('button', { name: t.platformSave }).click();
      await expect(page).toHaveTitle(`${t.platformLook} · ${named[locale]}`);

      const guest = await browser.newContext({
        ...{ baseURL: new URL(page.url()).origin, reducedMotion: 'reduce', colorScheme: theme },
      });
      await guest.addCookies([{ name: 'crm-locale', value: locale, url: new URL(page.url()).origin }]);
      const front = await guest.newPage();
      await front.goto('/');
      await expect(front).toHaveTitle(`${named[locale]} · ${t.landingTitle}`);
      await expect(front.getByRole('main')).toContainText(named[locale]);
      await expect(front.getByRole('contentinfo').getByRole('link', { name: 'help@' })).toBeVisible();
      const leaf = () =>
        front.evaluate(() => document.documentElement.style.getPropertyValue('--brand').toLowerCase());
      expect(await leaf()).not.toBe('');
      await front.goto('/today');
      await expect(front.locator('.wordmark')).toHaveText(named[locale]);
      await expect(front.getByRole('link', { name: 'help@lantern.test' })).toBeVisible();
      await checkScreen(front, 'sign-in-named', (file) => info.outputPath(`${file}-${locale}.png`));

      await page.getByLabel(t.chooseLogo).setInputFiles(logo);
      await expect(page.getByRole('status').filter({ hasText: t.saved })).toBeVisible();
      await front.reload();
      await expect(front.locator('.wordmark').getByAltText(named[locale])).toBeVisible();
      const link = await front.locator('link[rel="manifest"]').getAttribute('href');
      const app = await (await front.request.get(link!)).json();
      expect(app.name).toBe(named[locale]);
      const icon = await front.request.get(app.icons[0].src);
      expect(icon.headers()['content-type']).toBe('image/png');
      // Width and height stand in the first bytes of a PNG.
      expect([(await icon.body()).readUInt32BE(16), (await icon.body()).readUInt32BE(20)]).toEqual([
        512, 512,
      ]);
      // A report on paper carries the look of the service in the language of the file, whatever the screen speaks.
      const made = await page.request.post('/api/workspace', {
        headers: { origin: new URL(page.url()).origin, 'x-workspace': '' },
        data: {
          ...{ action: 'create', name: 'Corner bicycles', locale, currency: 'GBP' },
          ...{ timeZone: 'UTC', template: 'retail' },
        },
      });
      expect(made.ok(), await made.text()).toBeTruthy();
      for (const spoken of ['en', 'ar'] as const) {
        await front.context().addCookies(await context.cookies());
        await front.route('**/api/exports/*', (route) => route.fulfill({ json: sheet(spoken) }));
        await front.goto(`/downloads/${crypto.randomUUID()}`);
        const mark = front.getByRole('article').getByAltText(named[spoken]);
        await expect(mark).toBeVisible();
        expect(await mark.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
        await front.emulateMedia({ media: 'print' });
        await expect(mark).toBeVisible();
        await front.emulateMedia({ media: 'screen' });
        await front.unroute('**/api/exports/*');
      }
      await checkScreen(page, 'platform-look-full', (file) => info.outputPath(`${file}-${locale}.png`));
      await guest.close();

      await page.getByRole('button', { name: t.removeLogo }).click();
      await page.getByRole('dialog').getByRole('button', { name: t.removeLogo }).click();
      await expect(page.getByLabel(t.chooseLogo)).toBeVisible();
    } finally {
      // Through the app, because the server keeps the name for a minute.
      await page.request.post('/api/operator/look', {
        headers: { origin: new URL(page.url()).origin },
        data: { action: 'save', nameEn: '', nameAr: '', accent: null, support: '' },
      });
    }
    await context.close();
    await letGo();
  });
}
