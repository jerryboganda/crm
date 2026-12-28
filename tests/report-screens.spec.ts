import { expect, test, type Locator } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const sheet = (rows: string[]) => ({
  name: 'costs.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(['Platform,Campaign,Date,Cost,Currency', ...rows].join('\n')),
});

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`5.01 to 5.06 · reports, lists, costs, rates and downloads work in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const problems: string[] = [];
    const log: string[] = [];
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
    const get = async (path: string) => {
      const answer = await page.request.get(path, { headers: { 'x-workspace': workspace } });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const act = (action: object) => post('/api/workspace', action);
    const button = (name: string | RegExp, within: Locator | typeof page = page) =>
      within.getByRole('button', { name, exact: true });
    const sees = (text: string | RegExp, within: Locator | typeof page = page) =>
      expect(within.getByText(text).first()).toBeVisible();
    const press = async (target: Locator, outcome: () => Promise<unknown>) => {
      const name = await target.evaluate((element) =>
        (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
      );
      await target.click();
      await outcome();
      log.push(`${new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/, ':id')} | ${name}`);
    };
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const screen = (name: string) => checkScreen(page, name, shot);
    const tab = (name: string) =>
      page.getByRole('navigation', { name: t.overview }).getByRole('link', { name, exact: true });
    const summary = (name: string) => page.locator('summary').getByText(name, { exact: true });

    await post('/api/auth/sign-up/email', {
      email: `reports-${crypto.randomUUID()}@example.test`,
      name: 'Report Owner',
      password: 'report-screen-only-password',
    });
    workspace = (
      await act({
        action: 'create',
        name: 'Harbour goods',
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'retail',
      })
    ).id;
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);

    // One answered enquiry, one paid deal, and three lost for two reasons.
    const { products } = await get('/api/workspace');
    const conversation = (await get('/api/inbox')).rows[0].conversation;
    const deal = async (name: string) =>
      (await act({ action: 'opportunity', conversation, name })).id as string;
    const bought = await deal('Tote order');
    const quote = await act({ action: 'quote', opportunity: bought, product: products[0].id });
    await act({
      action: 'reply',
      conversation,
      text: `Here is the offer ${quote.url}`,
      lastMessage: (await get(`/api/conversations/${conversation}`)).messages.at(-1).id,
      request: crypto.randomUUID(),
    });
    await act({ action: 'sandbox-payment', ref: quote.ref });
    for (const [name, reason] of [
      ['Gift set', 'price'],
      ['Card pack', 'price'],
    ])
      await act({ action: 'stage', opportunity: await deal(name), stage: 'Lost', reason });
    const oneTap = await deal('Late order');

    // One tap closes a deal, and Undo takes it back.
    await page.goto(`/inbox/${conversation}?deal=${oneTap}`);
    const card = page.getByRole('article', { name: 'Late order' });
    await press(card.locator('summary').getByText(t.markLost, { exact: true }), () =>
      expect(card.getByRole('group', { name: t.lossReason })).toBeVisible(),
    );
    const closed = () => expect(card.getByText(t.lost, { exact: true })).toBeVisible();
    await press(button(t.lossTiming, card), closed);
    await press(button(t.undo), () => sees(t.markInterested, card));
    await card.locator('summary').getByText(t.markLost, { exact: true }).click();
    await press(button(t.lossTiming, card), closed);

    // Whole business
    await press(page.getByRole('link', { name: t.overview, exact: true }), () =>
      expect(page.getByRole('region', { name: t.repPath })).toBeVisible(),
    );
    const path = page.getByRole('region', { name: t.repPath }).getByRole('listitem');
    await expect(path.nth(2)).toContainText('4');
    await expect(path.nth(3)).toContainText(/£|GBP/);
    await screen('overview');
    await press(button(t.rep30), () => expect(page).toHaveURL(/days=30/));
    await press(button(t.rep90), () => expect(page).toHaveURL(/days=90/));
    await press(page.getByLabel(t.repCompare), () => sees(new RegExp(t.repBefore.split('{')[0])));
    await press(button(t.repOwnDates), () =>
      expect(page.getByLabel(t.repFrom, { exact: true })).toBeVisible(),
    );
    await page.getByLabel(t.repFrom, { exact: true }).fill(day(-3));
    await sees(t.repPeriodError);
    await page.getByLabel(t.repFrom, { exact: true }).fill(day(20));
    await expect(page.getByText(t.repPeriodError)).toHaveCount(0);
    await press(summary(t.repMore), () =>
      expect(page.getByRole('combobox', { name: t.repPerson, exact: true })).toBeVisible(),
    );
    await page.getByRole('combobox', { name: t.repPerson, exact: true }).selectOption('none');
    await expect(page.getByText(t.repNoReplies).first()).toBeVisible({ timeout: 30_000 });
    await screen('overview-filtered');
    await press(button(t.clearChoices), () => expect(page.getByText(t.repNoReplies)).toHaveCount(0));
    await press(button(t.rep7), () => expect(page).not.toHaveURL(/days=/));

    // The plot answers a pointer, and the table under it carries the same numbers.
    const plot = page.locator('.plot');
    // The plot is drawn again when the week's figures arrive, so the pointer may have to come back.
    await expect(async () => {
      const box = (await plot.boundingBox())!;
      await page.mouse.move(0, 0);
      await plot.hover({ position: { x: locale === 'ar' ? 5 : box.width - 5, y: 20 } });
      await expect(plot.locator('.is-near')).toHaveCount(1, { timeout: 1000 });
    }).toPass();
    await expect(page.locator('.reading')).toContainText('1');
    await button(t.repOpportunities, page.getByRole('group', { name: t.repShow, exact: true })).click();
    await expect(page.locator('.reading')).toContainText('4');
    await press(summary(t.repAsTable), () => expect(page.getByRole('table').first()).toBeVisible());
    await press(summary(t.repHow), () => sees(t.repHowNet));
    await screen('overview-table');

    // From a number to its rows, to the customer, and back.
    await press(path.nth(2).getByRole('link'), () =>
      expect(page.getByRole('heading', { name: t.repOpportunities, exact: true })).toBeVisible(),
    );
    await sees(fill(t.recTotal, { count: '4' }));
    await screen('records');
    await press(page.locator('.lines a').first(), () => expect(page).toHaveURL(/\/inbox\//));
    await page.goBack();
    await press(page.getByRole('link', { name: t.recBack }), () =>
      expect(page.getByRole('region', { name: t.repPath })).toBeVisible(),
    );
    await page.goto('/overview/records?measure=nonsense');
    await sees(t.recNone);

    // Team
    await page.goto('/overview');
    await press(tab(t.repTeam), () => expect(page.getByRole('table')).toBeVisible());
    await expect(page.getByRole('row', { name: /Report Owner/ })).toContainText('1');
    const byReplies = button(fill(t.repSortBy, { column: t.repFirstReplies }));
    await press(byReplies, () =>
      expect(page.locator('[aria-sort="descending"]')).toContainText(t.repFirstReplies),
    );
    await press(byReplies, () =>
      expect(page.locator('[aria-sort="ascending"]')).toContainText(t.repFirstReplies),
    );
    await screen('report-team');

    // Lost deals
    await press(tab(t.repLosses), () => sees(t.lossTiming));
    await expect(page.locator('.reason-bars > li').first()).toContainText('2');
    await screen('report-losses');
    await press(button(t.repBySource), () => sees(t.jUnknown, page.getByRole('table')));
    await press(button(t.repByPerson), () => sees('Report Owner', page.getByRole('table')));
    await press(page.locator('.reason-bars a').first(), () => sees(fill(t.recTotal, { count: '2' })));
    await sees(t.lossPrice);

    // Campaign costs: a wrong file, a corrected one, and the same file again.
    await page.goto('/overview/campaigns');
    await sees(t.repNoReturn);
    await press(summary(t.spendTitle), () => expect(page.getByLabel(t.spendFile)).toBeVisible());
    const file = page.getByLabel(t.spendFile);
    await file.setInputFiles(sheet([`facebook,Autumn sale,${day(2)},twelve,USD`]));
    await press(button(t.spendCheck), () => sees(t.csvMapping));
    const column = (label: string) =>
      page.getByRole('group', { name: t.spendMatch }).getByRole('combobox', { name: label, exact: true });
    const map = async () => {
      await column(t.spendSource).selectOption('Platform');
      await column(t.spendCampaign).selectOption('Campaign');
      await column(t.spendDate).selectOption('Date');
      await column(t.spendAmount).selectOption('Cost');
      await column(t.spendCurrency).selectOption('Currency');
    };
    await map();
    await press(button(t.spendCheck), () => sees(new RegExp(t.csvValue)));
    await screen('spend-problem');
    const right = sheet([
      `facebook,Autumn sale,${day(2)},40.00,USD`,
      `facebook,Autumn sale,${day(1)},10.00,GBP`,
      `google,Gift ideas,${day(1)},0,GBP`,
    ]);
    const importing = async (counts: Record<string, string>, changed: string) => {
      await file.setInputFiles(right);
      await button(t.spendCheck).click();
      await sees(t.csvMapping);
      await map();
      await press(button(t.spendCheck), () => sees(fill(t.spendCounts, counts)));
      // Nothing was spent in the days before the file begins.
      await page.getByLabel(t.spendFirstDay).fill(day(9));
      if (changed === '3') await screen('spend-ready');
      await press(button(t.spendCommit), () =>
        sees(changed === '0' ? t.spendSame : fill(t.spendDone, { count: changed })),
      );
    };
    await importing({ add: '3', update: '0', same: '0' }, '3');
    await importing({ add: '0', update: '0', same: '3' }, '0');
    await sees('Autumn sale', page.getByRole('table').first());
    await sees(t.repNoCostRate);
    await sees(t.repZeroSpend);
    await expect(
      page
        .getByRole('group', { name: t.repCampaigns, exact: true })
        .getByRole('columnheader', { name: t.repQualified, exact: true }),
    ).toBeVisible();
    await screen('report-campaigns');

    // The rate that report asks for.
    await page.goto('/settings/rates');
    await sees(fill(t.ratesMissing, { currencies: 'USD' }));
    await expect(page.locator('select[name="currency"]')).toHaveValue('USD');
    await page.locator('input[name="day"]').fill(day(10));
    await page.locator('input[name="rate"]').fill('0.8');
    await press(button(t.ratesSave), () =>
      sees(fill(t.ratesLine, { currency: 'USD', rate: '0.8', home: 'GBP' })),
    );
    await screen('settings-rates');
    await page.goto('/overview/campaigns');
    await expect(page.getByRole('row', { name: /Autumn sale/ })).toContainText('0.0×');
    // The whole cost beside a part of the sales would say too little came back.
    await page.goto('/overview/campaigns?source=facebook');
    await sees(t.repSpendFiltered);
    await expect(page.getByRole('row', { name: /Autumn sale/ })).toHaveCount(0);
    await expect(page.getByText(t.spendTitle)).toBeVisible();
    await screen('report-campaigns-filtered');
    await page.goto('/settings/rates');
    await button(new RegExp(`^${t.remove}: `)).click();
    await press(button(t.remove, page.getByRole('dialog')), () =>
      sees(fill(t.ratesMissing, { currencies: 'USD' })),
    );

    // Downloads
    await page.goto('/overview');
    await press(tab(t.filesTitle), () => sees(t.filesNone));
    await screen('downloads-empty');
    // The PostgreSQL test server runs no worker, so no file gets built there.
    if (!process.env.CRM_TEST_DATABASE_URL) {
      await press(button(t.filePrepare), () => sees(new RegExp(`^${t.fileReady.split('{')[0]}`)));
      await page.getByRole('radio', { name: new RegExp(`^${t.fileCustomers}`) }).check();
      await page.getByLabel(new RegExp(`^${t.fileFull}`)).check();
      await button(t.fileCsv).click();
      await press(button(t.filePrepare), () =>
        expect(button(new RegExp(`^${t.fileDownload}: `))).toHaveCount(2),
      );
      await screen('downloads');
      const saving = page.waitForEvent('download');
      await press(button(`${t.fileDownload}: ${t.fileCustomers}`), async () => {
        const saved = await saving;
        expect(saved.suggestedFilename()).toBe('customers.csv');
        expect(readFileSync(await saved.path(), 'utf8')).toContain('Sam Example');
      });
      await press(button(`${t.fileDiscard}: ${t.fileCustomers}`), () => sees(t.fileGone));
    }

    // Finance takes out sales and sees no other kind, and no report.
    const email = `money-${crypto.randomUUID()}@example.test`;
    const invitation = await act({ action: 'invite', email, role: 'finance' });
    const desk = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
    await desk.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const clerk = await desk.newPage();
    for (const [address, data] of [
      ['/api/auth/sign-up/email', { email, name: 'Fin Clerk', password: 'report-screen-only-password' }],
      ['/api/workspace', { action: 'join', token: invitation.url.split('.').at(-1) }],
    ] as const)
      expect(
        (await clerk.request.post(address, { headers: { origin, 'x-workspace': workspace }, data })).ok(),
      ).toBeTruthy();
    await clerk.goto('/today');
    await expect(clerk.getByRole('region', { name: t.sales })).toContainText('1');
    await checkScreen(clerk, 'today-finance', shot);
    await clerk.goto('/downloads');
    await expect(clerk.getByText(t.filesNone)).toBeVisible();
    await expect(clerk.getByRole('radio')).toHaveCount(0);
    await clerk.goto('/overview/team');
    await expect(clerk.getByText(t.denied)).toBeVisible();
    await desk.close();

    // Whoever left keeps a name in the filters and above a list, and an unknown id is never shown.
    const clerkId = (await get('/api/reports/names')).people.find(
      ({ name }: { name: string }) => name === 'Fin Clerk',
    ).id;
    await act({ action: 'revoke', member: clerkId });
    await page.goto(`/overview/records?measure=opportunities&staff=${clerkId}&team=${crypto.randomUUID()}`);
    const facts = page.locator('.facts');
    await expect(facts).toContainText('Fin Clerk');
    await expect(facts).toContainText(t.repPersonLeft.split(/[ \u2069](?=\()/)[1]);
    await expect(facts).toContainText(t.repGone);
    await expect(facts).not.toContainText(clerkId);
    await screen('records-past');

    writeFileSync(info.outputPath(`clicks-${locale}.txt`), log.join('\n'));
    expect(problems).toEqual([]);
  });
