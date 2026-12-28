import { expect, test, type Locator } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ar, en } from '../app/language';
import { neutralNames } from '../src/platform-names';
import { png } from './png';
import { checkScreen } from './screens';
import { openWorkbook, values } from './workbook';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

for (const [locale, theme, t] of [
  ['en', 'dark', en],
  ['ar', 'light', ar],
] as const)
  test(`PH-R10, PH-W5, PH-B05b · reports and lists leave as a workbook or a page for paper in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const origin = new URL(info.project.use.baseURL!).origin;
    let workspace = '';
    const post = async (path: string, data: object) => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const get = async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    const act = (action: object) => post('/api/workspace', action);
    const button = (name: string | RegExp, within: Locator | typeof page = page) =>
      within.getByRole('button', { name, exact: true });
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const screen = (name: string) => checkScreen(page, name, shot);
    const summary = page.locator('summary').getByText(t.fileExport, { exact: true });

    await post('/api/auth/sign-up/email', {
      email: `exports-${crypto.randomUUID()}@example.test`,
      name: 'Olive Owner',
      password: 'report-screen-only-password',
    });
    workspace = (
      await act({
        action: 'create',
        name: 'Harbour cycles',
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'retail',
      })
    ).id;
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    await page.goto('/settings/look');
    await page
      .getByLabel(t.chooseLogo)
      .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png(150, 48, [106, 27, 154]) });
    await expect(page.locator('.rail').getByRole('img', { name: 'Harbour cycles' })).toBeVisible();
    const conversation = (await get('/api/inbox')).rows[0].conversation;
    const deal = async (name: string) =>
      (await act({ action: 'opportunity', conversation, name })).id as string;
    for (const [name, reason] of [
      ['دراجة المدينة', 'price'],
      ['Child seat', 'timing'],
    ])
      await act({ action: 'stage', opportunity: await deal(name), stage: 'Lost', reason });
    await deal('Touring bike');
    await act({
      action: 'attendance-policy',
      policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
    });
    await act({ action: 'start-shift' });

    // The list of lost deals says what was lost and where it came from, and is one step from the report.
    await page.goto('/overview/losses');
    await page.getByRole('link', { name: t.fileAllLost, exact: true }).click();
    await expect(page.getByRole('heading', { name: t.repLostTotal, exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByRole('listitem').first()).toContainText(t.jUnknown);
    // The keyboard opens the choices, and each button says what it makes.
    await summary.focus();
    await page.keyboard.press('Enter');
    const excel = button(`${t.filePrepare}: ${t.fileExcel}`);
    await expect(excel).toBeVisible();
    await screen('export-lost');

    // The PostgreSQL test server runs no worker, so no file gets built there.
    if (!process.env.CRM_TEST_DATABASE_URL) {
      await excel.click();
      const ready = button(new RegExp(`^${t.fileDownload}: `));
      await expect(ready).toBeVisible();
      const saving = page.waitForEvent('download');
      await ready.click();
      const saved = await saving;
      expect(saved.suggestedFilename()).toBe('records.xlsx');
      const { sheets } = openWorkbook(readFileSync(await saved.path()));
      expect(sheets[1].rightToLeft).toBe(locale === 'ar');
      const lost = values(sheets[1].rows);
      expect(lost).toHaveLength(3);
      expect(lost.flat()).toContain('دراجة المدينة');
      expect(lost.flat()).toContain(t.lossTiming);

      await button(`${t.filePrepare}: ${t.filePage}`).click();
      const open = page.getByRole('link', { name: new RegExp(`^${t.fileOpen}: `) });
      await open.click();
      const paper = page.getByRole('article');
      await expect(paper.getByRole('heading', { level: 1, name: t.repLostTotal })).toBeVisible();
      await expect(paper).toContainText('Harbour cycles');
      await expect(paper).toContainText('Olive Owner');
      // Beside the business stands the service, by its name while it has no logo.
      await expect(paper.locator('header')).toContainText(neutralNames[locale]);
      expect(await paper.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(150);
      await expect(paper).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await expect(paper.getByRole('row')).toHaveCount(3);
      await screen('paper');

      // On paper there is only the sheet, black on white, whatever the theme of the screen.
      await page.emulateMedia({ media: 'print', colorScheme: theme });
      await expect(page.getByRole('navigation', { name: t.mainNavigation })).toBeHidden();
      await expect(button(t.filePrint)).toBeHidden();
      await expect(paper).toHaveCSS('color', 'rgb(0, 0, 0)');
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await page.screenshot({ path: shot('paper-print'), fullPage: true });
      const pdf = await page.pdf({ path: info.outputPath(`paper-${locale}.pdf`), preferCSSPageSize: true });
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      await page.emulateMedia({ media: 'screen', colorScheme: theme });

      // The same page in the other language of the screen keeps the language it was made in.
      const address = page.url();
      const other = locale === 'ar' ? 'en' : 'ar';
      await page.context().addCookies([{ name: 'crm-locale', value: other, url: origin }]);
      await page.goto(address);
      await expect(paper.getByRole('heading', { level: 1, name: t.repLostTotal })).toBeVisible();
      await expect(paper.locator('header')).toContainText(neutralNames[locale]);
      await expect(paper.locator('header')).not.toContainText(neutralNames[other]);
      await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);

      // A page that was deleted says so.
      await post('/api/exports', { action: 'discard', export: address.split('/').at(-1) });
      await page.goto(address);
      await expect(page.getByRole('main').getByRole('alert')).toContainText(t.filePageGone);
      // The refused request itself is what the browser writes down here.
      problems.splice(0, problems.length, ...problems.filter((text) => !text.includes('404')));

      // The figures of a whole report, with a table for each part of it.
      await page.goto('/overview');
      await summary.click();
      await button(`${t.filePrepare}: ${t.filePage}`).click();
      await open.click();
      await expect(paper.getByRole('heading', { level: 2, name: t.repActivity })).toBeVisible();
      await expect(paper.getByRole('table')).toHaveCount(2);
      await screen('paper-overview');
      await page.emulateMedia({ media: null, colorScheme: theme });
      await page.pdf({ path: info.outputPath(`paper-overview-${locale}.pdf`), preferCSSPageSize: true });

      // The day of the team, which names itself among the downloads as well.
      await page.goto('/shift/team');
      await summary.click();
      await button(`${t.filePrepare}: ${t.filePage}`).click();
      await expect(open).toBeVisible();
      await screen('export-attendance');
      await open.click();
      await expect(paper.getByRole('heading', { level: 1, name: t.shiftTeamTitle })).toBeVisible();
      await expect(paper.getByRole('row').nth(1)).toContainText('Olive Owner');
      await expect(paper.getByRole('row').nth(1)).toContainText(t.shiftIs_available);
      await screen('paper-attendance');
    }

    // Every place that shows a report or a list offers the three files.
    for (const path of [
      '/overview',
      '/overview/team',
      '/overview/campaigns',
      '/overview/stalled',
      '/customers',
      '/sales',
      '/shift/team',
      '/settings/costs',
      '/sales/targets',
    ]) {
      await page.goto(path);
      await summary.click();
      await expect(button(new RegExp(`^${t.filePrepare}: `))).toHaveCount(3);
      // Only the list of customers says that their numbers are shortened in the file.
      await expect(page.getByText(t.fileShortened)).toHaveCount(path === '/customers' ? 1 : 0);
    }
    await screen('export-targets');
    await page.goto('/settings/costs');
    await summary.click();
    await screen('export-costs');
    await page.goto('/downloads');
    await page.locator('summary').getByText(t.repMore, { exact: true }).click();
    await screen('downloads-filters');
    await page.goto(`/downloads/${crypto.randomUUID()}`);
    await expect(page.getByRole('main').getByRole('alert')).toContainText(t.filePageGone);
    problems.splice(0, problems.length, ...problems.filter((text) => !text.includes('404')));

    // Somebody without the permission sees the list and no way to take it out.
    const email = `rep-${crypto.randomUUID()}@example.test`;
    const invitation = await act({ action: 'invite', email, role: 'agent' });
    const desk = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce' });
    await desk.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const rep = await desk.newPage();
    for (const [path, data] of [
      ['/api/auth/sign-up/email', { email, name: 'Sam Rep', password: 'report-screen-only-password' }],
      ['/api/workspace', { action: 'join', token: invitation.url.split('.').at(-1) }],
    ] as const)
      expect(
        (await rep.request.post(path, { headers: { origin, 'x-workspace': workspace }, data })).ok(),
      ).toBeTruthy();
    await rep.goto('/sales');
    await expect(rep.getByRole('region', { name: t.offers })).toBeVisible();
    await expect(rep.locator('summary').getByText(t.fileExport, { exact: true })).toHaveCount(0);
    await desk.close();
    expect(problems).toEqual([]);
  });
