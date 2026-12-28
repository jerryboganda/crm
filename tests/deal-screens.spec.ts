import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const password = 'deal-screen-only-password';

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-D2, PH-D8, PH-B05c · deals, follow-ups and stalled deals work in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    const watch = (screen: Page) => {
      screen.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      screen.on('pageerror', (error) => problems.push(error.message));
    };
    watch(page);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const origin = new URL(info.project.use.baseURL!).origin;
    let workspace = '';
    const post = async (path: string, data: object, from = page) => {
      const answer = await from.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const get = async (path: string) => {
      const answer = await page.request.get(path, { headers: { 'x-workspace': workspace } });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const act = (action: object, from = page) => post('/api/workspace', action, from);
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const screen = (name: string) => checkScreen(page, name, shot);
    const button = (name: string, within: Page | Locator = page) =>
      within.getByRole('button', { name, exact: true });
    const summary = (name: string | RegExp, within: Page | Locator = page) =>
      within.locator('summary').getByText(name, { exact: true });
    const sees = (text: string | RegExp, within: Page | Locator = page) =>
      expect(within.getByText(text).first()).toBeVisible();
    const starts = (text: string) => new RegExp(`^${text.split(/[\u2068{(]/)[0].trim()}`);

    await post('/api/auth/sign-up/email', {
      email: `deals-${crypto.randomUUID()}@example.test`,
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
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const email = `rep-${crypto.randomUUID()}@example.test`;
    const invitation = await act({ action: 'invite', email, role: 'agent' });
    const desk = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
    await desk.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const rep = await desk.newPage();
    watch(rep);
    await post('/api/auth/sign-up/email', { email, name: 'Sam Rep', password }, rep);
    await act({ action: 'join', token: invitation.url.split('.').at(-1) }, rep);
    const { products, colleagues } = await get('/api/workspace');
    const sam = colleagues.find(({ name }: { name: string }) => name === 'Sam Rep').user_id;
    const { conversation } = (await get('/api/inbox')).rows[0];
    await act({ action: 'assign', conversation, member: sam, note: 'Better placed' });

    // A deal starts with its owner and a first follow-up, and says that nobody knows the source yet.
    await page.goto(`/inbox/${conversation}`);
    await summary(t.addDeal).click();
    await page.getByLabel(t.dealName).fill('City bike');
    await page.getByLabel(t.firstTask).selectOption('specific');
    await page.getByLabel(t.time, { exact: true }).fill('2040-01-01T10:00');
    await page.getByLabel(t.taskNote).fill('Ask about the size');
    await button(t.addDeal).click();
    const deal = page.getByRole('article', { name: 'City bike' });
    const fact = (name: string) =>
      deal.locator('.facts > div').filter({ has: page.locator('dt').getByText(name, { exact: true }) });
    await expect(fact(t.dealOwner)).toContainText('Sam Rep');
    await expect(fact(t.repSource)).toContainText(t.jUnknown);
    await expect(fact(t.dealNext)).toContainText(/2040|٢٠٤٠/);

    // Staff put the source right, for this deal alone.
    await summary(t.dealSourceFix, deal).click();
    await deal.getByLabel(t.heardWhere).selectOption('friend');
    await button(t.dealSourceFix, deal).click();
    await expect(fact(t.repSource)).toContainText(t.sourceFriend);
    await expect(fact(t.repSource)).toContainText(t.heardTold);

    // The owner gives it to somebody else and says why. The chat keeps both.
    await summary(t.dealGive, deal).click();
    await deal.getByLabel(t.dealGiveTo).selectOption({ label: 'Olive Owner' });
    await deal.getByLabel(t.dealGiveWhy).fill('A trade customer');
    await button(t.dealGive, deal).click();
    await expect(fact(t.dealOwner)).toContainText('Olive Owner');
    await sees('A trade customer', page.locator('.timeline'));
    await sees(/City bike/, page.locator('.timeline'));

    // Another date needs a reason, and the earlier date stays readable.
    const task = deal.locator('.task').filter({ hasText: 'Ask about the size' });
    await summary(t.reschedule, task).click();
    await task.getByLabel(t.newTime).fill('2040-02-02T10:00');
    await button(t.moveTaskSave, task).click();
    await expect(summary(starts(t.taskChanges), task)).toHaveCount(0);
    await task.getByLabel(t.taskWhyMove).fill('Away until February');
    await task.getByLabel(t.reminderOwner).selectOption({ label: 'Sam Rep' });
    await button(t.moveTaskSave, task).click();
    await task
      .locator('summary')
      .filter({ hasText: starts(t.taskChanges) })
      .click();
    await sees('Away until February', task);
    await sees(starts(t.taskNewDate), task);
    await sees(starts(t.taskNewOwner), task);

    // A follow-up about the chat alone ends with what came of it, by keyboard only.
    const others = page.getByRole('region', { name: t.otherTasks });
    await summary(t.taskForChat, others).focus();
    await page.keyboard.press('Enter');
    await others.getByLabel(t.taskNote).fill('Send the opening hours');
    // A colleague plans something in the same chat. It shows at once, and what is being written stays.
    await act(
      { action: 'followup', conversation, due: '2040-04-01T10:00:00Z', note: 'Ring the supplier' },
      rep,
    );
    await sees('Ring the supplier', others);
    await expect(others.getByLabel(t.taskNote)).toHaveValue('Send the opening hours');
    await button(t.task, others).focus();
    await page.keyboard.press('Enter');
    const loose = others.locator('.task').filter({ hasText: 'Send the opening hours' });
    await expect(loose).toBeVisible();
    await screen('chat-deal');
    await summary(t.done, loose).focus();
    await page.keyboard.press('Enter');
    await loose.getByLabel(t.taskWords).fill('Rang twice');
    await button(t.taskNoReply, loose).focus();
    await page.keyboard.press('Enter');
    await sees(/Rang twice/, loose);
    await sees(starts(t.taskClosedBy), loose);

    // Another one is dropped, and says why.
    await act({
      action: 'followup',
      opportunity: (await get('/api/sales')).rows[0].id,
      due: '2040-03-01T10:00:00Z',
      note: 'Offer a lock',
    });
    await page.reload();
    const lock = deal.locator('.task').filter({ hasText: 'Offer a lock' });
    await summary(t.cancelTask, lock).click();
    await lock.getByLabel(t.taskWhyCancel).fill('Bought one elsewhere');
    await button(t.cancelTask, lock).click();
    await sees('Bought one elsewhere', lock);
    await sees(starts(t.taskClosedBy), lock);

    // The customer's page shows the same facts, and takes a follow-up about the customer.
    await page.goto(`/customers/${(await get(`/api/conversations/${conversation}`)).contact.id}`);
    await sees(t.sourceFriend);
    const about = page.getByRole('region', { name: t.otherTasks });
    await summary(t.taskForCustomer, about).click();
    await about.getByLabel(t.taskNote).fill('Check the address');
    await button(t.task, about).click();
    await sees('Check the address', about);
    await screen('customer-tasks');

    // Sales finds deals by source and by having nothing planned, as a list and as a board.
    await act({ action: 'opportunity', conversation, name: 'Tandem' });
    await page.goto('/sales');
    const list = page.getByRole('region', { name: t.offers });
    await sees('Tandem', list);
    await sees(t.sourceFriend, list);
    await sees(t.noFollowup, list);
    // The name of a deal and what is said under it start at one edge, a Latin name in Arabic too.
    const edges = await list
      .getByRole('listitem')
      .first()
      .locator('.deal-who :is(strong, .small)')
      .evaluateAll((lines, rtl) => {
        const range = document.createRange();
        return lines.map((line) => {
          range.selectNodeContents(line);
          const { left, right } = range.getBoundingClientRect();
          return Math.round(rtl ? right : left);
        });
      }, locale === 'ar');
    expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(2);
    await screen('sales-list');
    await summary(t.dealFilters).click();
    await page.getByLabel(t.dealNext).selectOption('none');
    await expect(page).toHaveURL(/followup=none/);
    await expect(list.getByText('City bike')).toHaveCount(0);
    await sees('Tandem', list);
    await button(t.asBoard).click();
    await expect(page.locator('.board')).toContainText('Tandem');
    await expect(page.locator('.board').getByText('City bike')).toHaveCount(0);
    await screen('sales-board');
    await page.getByLabel(t.dealNext).selectOption('');
    await page.getByRole('combobox', { name: t.repSource, exact: true }).selectOption('unknown');
    await expect(page).toHaveURL(/source=unknown/);
    await expect(page.locator('.board')).toContainText('Tandem');

    // Whoever loses a deal without an offer says what it was about.
    await page.goto(`/inbox/${conversation}`);
    const tandem = page.getByRole('article', { name: 'Tandem' });
    await summary(t.markLost, tandem).click();
    await tandem.getByLabel(t.lossItem).selectOption(products[0].id);
    await button(t.lossPrice, tandem).click();
    await expect(tandem.getByText(t.lost, { exact: true })).toBeVisible();

    // Open deals by stage and time in it. Every number opens its deals.
    await page.goto('/overview');
    const tab = (name: string) =>
      page.getByRole('navigation', { name: t.overview }).getByRole('link', { name, exact: true });
    await tab(t.repStalled).click();
    const standing = page.getByRole('row', { name: new RegExp(`^${t.new}`) });
    await expect(standing.getByRole('link').first()).toBeVisible();
    await expect(page.getByRole('group', { name: t.repPeriod })).toHaveCount(0);
    await screen('report-stalled');
    await standing.getByRole('link').first().click();
    await sees(fill(t.recTotal, { count: '1' }));
    await sees(t.repAge0);
    await sees('City bike');
    await screen('records-standing');
    await page.getByRole('link', { name: t.recBack }).click();
    await expect(standing).toBeVisible();

    // Lost deals by campaign and by the stage they were lost from, with a list behind each number.
    await tab(t.repLosses).click();
    const item = page.getByRole('row', { name: new RegExp(`^${products[0].name}`) });
    await item.getByRole('link').first().click();
    await sees(products[0].name);
    await sees('Tandem');
    await page.goBack();
    await button(t.repCampaign).click();
    await sees(t.repNoCampaign, page.getByRole('table'));
    await button(t.repLostFrom).click();
    await screen('report-losses-stage');
    await page
      .getByRole('row', { name: new RegExp(`^${t.new}`) })
      .getByRole('link')
      .first()
      .click();
    await sees(t.repLostFrom);
    await sees('Tandem');

    // A manager sees who is away and gives several follow-ups to one person.
    await act({ action: 'away', away: true }, rep);
    await page.goto('/overview');
    await page.getByRole('link', { name: t.repPlanned }).click();
    await sees(fill(t.personAway, { name: 'Sam Rep' }));
    const box = page.getByLabel(
      fill(t.recChoose, { task: 'Ask about the size · City bike', customer: 'Sam Example' }),
    );
    await box.focus();
    await page.keyboard.press('Space');
    await sees(starts(t.recChosen));
    await screen('records-planned');
    await page.getByLabel(t.recChooseAll).check();
    await page.getByLabel(t.dealGiveTo).selectOption({ label: 'Olive Owner' });
    await page.getByLabel(t.taskWhyMove).fill('Sam is away this week');
    await button(t.recGive).click();
    await sees(t.recGiven);
    await expect(page.getByText(fill(t.personAway, { name: 'Sam Rep' }))).toHaveCount(0);

    // An agent corrects a source, but does not decide whose deal it is.
    await rep.goto(`/inbox/${conversation}`);
    const theirs = rep.getByRole('article', { name: 'City bike' });
    await expect(theirs).toBeVisible();
    await expect(summary(t.dealSourceFix, theirs)).toBeVisible();
    await expect(summary(t.dealGive, theirs)).toHaveCount(0);
    await rep.goto('/overview/stalled');
    await sees(t.denied, rep);
    await desk.close();
    expect(problems).toEqual([]);
  });
