import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const password = 'result-screen-only-password';

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-R3, PH-R4, PH-R5, PH-R11 · the team report, a person's results and a saved shift work in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    const origin = new URL(info.project.use.baseURL!).origin;
    const prepare = async (screen: Page) => {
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
    const get = async (path: string, from = page) =>
      (await from.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    const screen = (name: string, on: Page) =>
      checkScreen(on, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const button = (name: string, within: Page | Locator) =>
      within.getByRole('button', { name, exact: true });
    const sees = (text: string | RegExp, within: Page | Locator) =>
      expect(within.getByText(text).first()).toBeVisible();
    const number = new Intl.NumberFormat(locale);
    const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });

    await post('/api/auth/sign-up/email', {
      email: `results-${crypto.randomUUID()}@example.test`,
      name: 'Olive Owner',
      password,
    });
    workspace = (
      await act({
        action: 'create',
        name: 'Bicycle shop',
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'retail',
      })
    ).id;
    const join = async (name: string, role: string) => {
      const email = `${role}-${crypto.randomUUID()}@example.test`;
      const { url } = await act({ action: 'invite', email, role });
      const joined = await (await browser.newContext({ baseURL: origin })).newPage();
      await prepare(joined);
      await post('/api/auth/sign-up/email', { email, name, password }, joined);
      await act({ action: 'join', token: url.split('.').at(-1) }, joined);
      return joined;
    };
    const rep = await join('Sam Rep', 'agent');
    await join('Kit Rep', 'agent');
    const mia = await join('Mia Manager', 'manager');
    const books = await join('Finn Finance', 'finance');
    await act({
      action: 'attendance-policy',
      policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
    });
    const { colleagues, products } = await get('/api/workspace');
    const idOf = (name: string) => colleagues.find((one: { name: string }) => one.name === name).user_id;
    const { conversation } = (await get('/api/inbox')).rows[0];
    await act({ action: 'assign', conversation, member: idOf('Sam Rep'), note: 'Knows this customer' });
    const today = new Date().toISOString().slice(0, 10);
    await post('/api/targets', {
      action: 'set-target',
      person: idOf('Sam Rep'),
      period: 'day',
      day: today,
      deals: 3,
      value: null,
    });

    // Before anything is saved the page says when it will be.
    await page.goto('/overview/results/saved');
    await sees(t.resSavedNone, page);

    // Sam works a shift: one customer is answered and one bicycle is sold.
    await act({ action: 'start-shift' }, rep);
    const deal = await act({ action: 'opportunity', conversation, name: 'City bike' }, rep);
    const quote = await act({ action: 'quote', opportunity: deal.id, product: products[0].id }, rep);
    await rep.goto(`/inbox/${conversation}`);
    await rep.getByLabel(t.compose).fill(quote.url);
    await button(t.send, rep).click();
    await expect(rep.getByLabel(t.compose)).toHaveValue('');
    const paid = await post(
      '/api/sales',
      {
        action: 'record-payment',
        ref: quote.ref,
        method: 'bank',
        reference: 'BANK-1',
        paidAt: new Date().toISOString(),
      },
      rep,
    );
    await post('/api/sales', { action: 'review-payment', payment: paid.id, approve: true });

    // The table of the owner, and what stands behind one of its figures.
    await page.goto('/overview');
    await page.getByRole('link', { name: t.resTitle, exact: true }).click();
    const lineOf = (name: string) => page.locator('tr').filter({ hasText: name });
    const cells = (name: string) => lineOf(name).getByRole('cell');
    await expect(cells('Sam Rep').nth(5)).toHaveText(number.format(1));
    await expect(cells('Sam Rep').nth(6)).toHaveText(number.format(3));
    await expect(cells('Sam Rep').nth(7)).toHaveText(share.format(0.333));
    await expect(cells('Kit Rep').nth(6)).toHaveText(t.targetNotSet);
    await expect(cells(t.repEveryone).nth(5)).toHaveText(number.format(1));
    await sees(t.resSummed, page);
    await page.locator('summary').getByText(t.repHow, { exact: true }).click();
    await screen('team-results', page);
    await cells('Sam Rep').nth(5).getByRole('link').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.lines > li')).toHaveCount(1);
    await sees(fill(t.recTotal, { count: number.format(1) }), page);
    await screen('result-list', page);
    await page.getByRole('link', { name: t.recBack }).click();
    await expect(cells('Sam Rep').nth(5)).toBeVisible();

    // The shift that began today, a period of one's own, and one that nobody can have meant.
    await button(t.resShift, page).focus();
    await page.keyboard.press('Enter');
    await expect(lineOf('Kit Rep')).toHaveCount(0);
    await expect(cells('Sam Rep').nth(5)).toHaveText(number.format(1));
    await button(t.targetBack, page).click();
    await sees(t.resNoShift, page);
    await button(t.repOwnDates, page).click();
    await sees(t.resNoTargetOwn, page);
    await expect(cells('Sam Rep').nth(6)).toHaveText(t.targetNotSet);
    await page.getByLabel(t.repFrom, { exact: true }).fill('2020-01-01');
    await sees(fill(t.resPeriodError, { count: number.format(93) }), page);
    await screen('result-dates', page);
    await button(t.targetMonth, page).click();
    await lineOf('Sam Rep').getByRole('link', { name: 'Sam Rep' }).click();
    await expect(page.getByRole('heading', { name: 'Sam Rep' })).toBeVisible();
    await sees(t.resAttendance, page);

    // Sam reads the same about himself and about nobody else.
    await rep.goto('/sales');
    await rep.getByRole('link', { name: t.resMine, exact: true }).click();
    await expect(rep.getByRole('heading', { name: t.resMine })).toBeVisible();
    const figure = (label: string) =>
      rep
        .locator('.tally > div')
        .filter({ has: rep.getByText(label, { exact: true }) })
        .first();
    await expect(figure(t.resSent).locator('dd')).toHaveText(number.format(1));
    await expect(figure(t.targetReached).locator('dd')).toHaveText(share.format(0.333));
    await expect(rep.getByText(t.resQuality)).toHaveCount(0);
    await screen('my-results', rep);
    await figure(t.resSent).getByRole('link').click();
    await expect(rep.locator('.lines > li')).toHaveCount(1);
    await rep.getByRole('link', { name: t.recBack }).click();
    await expect(figure(t.resSent)).toBeVisible();
    await rep.goto(`/overview/results/${idOf('Kit Rep')}`);
    await sees(t.repLoadError, rep);

    // The shift ends and is saved. Then the sale turns out to be Kit's.
    await act({ action: 'end-shift' }, rep);
    const { id: request } = await post(
      '/api/sales',
      { action: 'ask-owner', ref: quote.ref, to: idOf('Kit Rep'), reason: 'Kit showed the bike' },
      rep,
    );
    await post('/api/sales', { action: 'decide-owner', request, approve: true }, mia);
    await mia.goto('/overview/results');
    await mia.getByRole('link', { name: t.resSaved, exact: true }).click();
    await sees(t.resSavedToday, mia);
    const shift = mia.locator('details').filter({ hasText: 'Sam Rep' }).last();
    await shift.locator('summary').first().focus();
    await mia.keyboard.press('Enter');
    const deals = shift.locator('tr').filter({ hasText: t.targetDeals }).getByRole('cell');
    await expect(deals).toHaveText([number.format(1), `\u2212${number.format(1)}`, number.format(0)]);
    await sees('Kit Rep', shift);
    await screen('saved-shift', mia);
    // In a business with a second channel each can be looked at alone. The sale did not come through this one.
    await mia.route('**/api/workspace', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const answer = await (await route.fetch()).json();
      await route.fulfill({ json: { ...answer, channels: [...answer.channels, 'Phone line'] } });
    });
    await mia.reload();
    const channel = mia.getByRole('combobox', { name: t.channel, exact: true });
    await channel.selectOption('Phone line');
    await shift.locator('summary').first().click();
    await expect(deals).toHaveText([number.format(0), t.resSame, number.format(0)]);
    await channel.selectOption('');
    await expect(deals.first()).toHaveText(number.format(1));
    await deals.first().getByRole('link').click();
    await sees(t.resOriginal, mia);
    await expect(mia.locator('.lines > li')).toHaveCount(1);
    await mia.getByRole('link', { name: t.recBack }).click();
    await sees(t.resSavedShifts, mia);

    // A whole day, in which an unanswered customer went from Kit to Sam after it was saved.
    await mia.route('**/api/reports/saved?*', async (route) => {
      const saved = await (await route.fetch()).json();
      const [one] = saved.shifts;
      const none = { ...one.total.original, waits: 0, inTime: 0, late: 0, unanswered: 0, share: null };
      const had = { ...none, waits: 1, unanswered: 1, share: 0 };
      const row = (name: string, original: object, present: object) => ({
        ...one.rows[0],
        id: name,
        name,
        original,
        present,
      });
      await route.fulfill({
        json: {
          ...saved,
          shifts: [],
          report: {
            ...one,
            shift: false,
            rows: [row('Kit Rep', had, none), row('Sam Rep', none, had)],
            total: { ...one.total, kind: 'everyone', original: had, present: had },
            changes: { orders: [], hours: [], answered: 0 },
          },
        },
      });
    });
    await mia.reload();
    await sees(t.resMoved, mia);
    await expect(mia.getByText(t.resUnchanged)).toHaveCount(0);
    await mia.locator('details').first().locator('summary').click();
    await screen('saved-day', mia);

    // Whoever counts the money does not judge how people work.
    await books.goto('/overview/results');
    await sees(t.denied, books);

    // A line that drops says so and tries again.
    await page.route('**/api/reports/results?*', (route) => route.abort());
    await page.goto('/overview/results');
    await sees(t.repLoadError, page);
    await page.unroute('**/api/reports/results?*');
    await button(t.retry, page).click();
    await expect(lineOf('Kit Rep')).toBeVisible();
    expect(problems).toEqual([]);
  });
