import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { periodOf } from '../src/target-periods';
import { checkScreen } from './screens';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });

for (const [locale, theme, t] of [
  ['en', 'dark', en],
  ['ar', 'light', ar],
] as const)
  test(`PH-D2, PH-D8, PH-R9 · work is offered to people who can open it, and marks who is off shift, in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    let workspace = '';
    const post = async (path: string, data: object, from: Page = page) => {
      const answer = await from.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const act = (action: object, from?: Page) => post('/api/workspace', action, from);
    const enter = (who: Page, name: string) => {
      const email = `give-${crypto.randomUUID()}@example.test`;
      return post('/api/auth/sign-up/email', { email, name, password: 'give-screen-password' }, who).then(
        () => email,
      );
    };
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);

    await enter(page, 'Olive Owner');
    const shop = { name: 'Bicycle shop', locale, currency: 'GBP', timeZone: 'UTC', template: 'retail' };
    workspace = (await act({ action: 'create', ...shop })).id;
    for (const name of ['Nick North', 'Sara South']) {
      const desk = await browser.newContext({ baseURL: origin });
      const theirs = await desk.newPage();
      const email = await enter(theirs, name);
      const { url } = await act({ action: 'invite', email, role: 'agent' });
      await act({ action: 'join', token: url.split('.').at(-1) }, theirs);
      await desk.close();
    }
    const { conversations, staff } = await whole(page.request, workspace);
    const conversation = conversations[0].id;
    const idOf = (name: string): string => staff.find((one: { name: string }) => one.name === name).user_id;
    const [nick, sara] = [idOf('Nick North'), idOf('Sara South')];
    const { id: north } = await act({ action: 'team', name: 'North', members: [nick] });
    await act({ action: 'team', name: 'South', members: [sara] });
    await act({ action: 'assign', conversation, member: nick, team: north, note: 'Better placed to help' });
    const { id: opportunity } = await act({ action: 'opportunity', conversation, name: 'City bike' });
    await act({
      action: 'followup',
      opportunity,
      due: 'tomorrow',
      note: 'Ask about the size',
      assignedTo: nick,
    });
    await act({
      action: 'attendance-policy',
      policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
    });
    const off = (name: string) => fill(t.personOffShift, { name });

    /** The mark follows the name in the direction in which this language is read, also after a Latin name. */
    const marksAfter = async (line: Locator) => {
      const [name, mark] = await line.evaluate((element) => {
        const text = [...element.childNodes].find((node) => node.textContent?.includes('Nick'))!;
        return ['Nick', '('].map((part) => {
          const range = document.createRange();
          const start = text.textContent!.indexOf(part);
          range.setStart(text, start);
          range.setEnd(text, start + 1);
          return range.getBoundingClientRect();
        });
      });
      // A narrow panel may put the mark on the next line.
      expect(mark.y > name.y || mark.x > name.x === (locale === 'en')).toBe(true);
    };

    // The opportunity beside the chat.
    await page.goto(`/inbox/${conversation}`);
    const deal = page.getByRole('article', { name: 'City bike' });
    await deal.locator('summary').getByText(t.dealGive, { exact: true }).click();
    const owner = deal.getByRole('combobox', { name: t.dealGiveTo });
    await expect(owner.locator('option')).toHaveText([t.chooseColleague, off('Olive Owner')]);
    await expect(deal.getByText(t.dealGiveHelp)).toBeVisible();
    await screen('give-deal');
    // Both forms close up, beside the chat and in the sheet of a phone.
    const near = async (width: number) => {
      // Another width draws the panel anew, with everything in it closed.
      if (!(await owner.isVisible()))
        await deal.locator('summary').getByText(t.dealGive, { exact: true }).click();
      const hand = page.locator('form').filter({ has: page.getByLabel(t.handOverTo) });
      for (const [name, form] of [
        ['give-form', deal.locator('form').filter({ has: page.getByLabel(t.dealGiveWhy) })],
        ['hand-over-form', hand],
      ] as const) {
        await expect(form).toBeVisible();
        await form.screenshot({ path: info.outputPath(`${name}-${width}-${locale}.png`) });
      }
    };
    await near(1280);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByRole('button', { name: t.customerAndOffers, exact: true }).click();
    await expect(deal).toBeVisible();
    await near(360);
    await page.setViewportSize({ width: 1280, height: 800 });
    const wrong = { action: 'deal-owner', opportunity, to: sara, reason: 'Knows the customer' };
    const refused = await page.request.post('/api/workspace', {
      headers: { origin, 'x-workspace': workspace },
      data: wrong,
    });
    expect([refused.status(), (await refused.json()).error]).toEqual([409, 'cannotOpen']);

    // A private note calls only people who can open the chat. The last one there is Olive herself.
    await page.goto(`/inbox/${conversation}`);
    await page.getByLabel(t.note, { exact: true }).check();
    const called = page.getByRole('combobox', { name: t.mention }).locator('option');
    await expect(called.filter({ hasText: 'Nick North' })).toHaveCount(1);
    await expect(called.filter({ hasText: 'Sara South' })).toHaveCount(0);

    // The list of follow-ups says who has gone home, and offers only people who can open the chosen ones.
    await page.goto('/overview/records?measure=planned');
    const marked = page.getByRole('listitem').getByText(off('Nick North'));
    await expect(marked).toBeVisible();
    await marksAfter(marked);
    await page.getByLabel(t.recChooseAll).check();
    await expect(page.getByRole('combobox', { name: t.dealGiveTo }).locator('option')).toHaveText([
      t.chooseColleague,
      off('Nick North'),
      off('Olive Owner'),
    ]);
    await screen('give-followups');

    // An earlier commission rule keeps its last day beside the one that took over.
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
    const { from } = periodOf('month', today, -1);
    await post('/api/targets', { action: 'set-commission', from, rate: 500 });
    await post('/api/targets', { action: 'set-commission', from: today, rate: 900 });
    await page.goto('/settings/targets');
    const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
    const until = fill(t.commissionUntil, { day: day.format(new Date(yesterday)) });
    const rules = page
      .locator('section')
      .filter({ has: page.locator('#commission') })
      .locator('.lines > li');
    await expect(rules).toHaveCount(2);
    await expect(rules.filter({ hasText: until })).toHaveCount(1);
    await expect(rules.getByRole('button')).toHaveCount(1);
    await screen('earlier-rule');
  });
