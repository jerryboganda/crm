import { expect, test, type Locator } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

for (const [locale, theme, t] of looks)
  test(`PH-C12 · the settings say who gets a chat and who would get the next one, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const faults: string[] = [];
    const enter = async (name: string) => {
      const context = await browser.newContext({
        baseURL: origin,
        reducedMotion: 'reduce',
        colorScheme: theme,
      });
      await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
      const page = await context.newPage();
      page.on('pageerror', (error) => faults.push(error.message));
      const post = async (path: string, data: object, workspace = '') => {
        const answer = await page.request.post(path, {
          headers: { origin, 'x-workspace': workspace },
          data,
        });
        expect(answer.ok(), await answer.text()).toBeTruthy();
        return answer.json();
      };
      const email = `routing-${crypto.randomUUID()}@example.test`;
      await post('/api/auth/sign-up/email', { email, name, password: 'routing-screen-password' });
      return { page, post, email };
    };
    const owner = await enter('Nour Owner');
    const { id } = await owner.post('/api/workspace', {
      action: 'create',
      name: 'Shared bicycles',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const join = async (name: string, role: string) => {
      const one = await enter(name);
      const { url } = await owner.post('/api/workspace', { action: 'invite', email: one.email, role }, id);
      await one.post('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, id);
      // Only somebody who has opened the app is here.
      await one.page.request.get('/api/workspace', { headers: { 'x-workspace': id } });
      return one;
    };
    await join('Rana One', 'agent');
    await join('Sami Two', 'agent');
    const manager = await join('Omar Lead', 'manager');
    await owner.post(
      '/api/workspace',
      { action: 'product', sku: 'ROAD-54', name: 'Road bike 54', amount: 90000 },
      id,
    );
    await owner.post('/api/labels', { action: 'create', name: 'Hire', colour: '#336699' }, id);
    const { page } = owner;
    const button = (name: string, within: Locator = page.locator('main')) =>
      within.getByRole('button', { name, exact: true });
    const section = (name: string) => page.getByRole('region', { name, exact: true });
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const saved = () => expect(page.getByText(t.saved, { exact: true }).first()).toBeVisible();

    await page.goto('/settings/sharing');
    const result = section(t.shareResult);
    await expect(result.getByText(t.shareSayCapacity)).toBeVisible();
    await expect(result.getByText(t.shareSayStays)).toBeVisible();
    await expect(page.getByText(t.subjectsNone)).toBeVisible();

    // The words follow what is ticked, before anything is saved.
    const turn = page.getByRole('radio', { name: t.shareTurn });
    await page.getByRole('radio', { name: t.shareCapacity }).focus();
    await page.keyboard.press('ArrowUp');
    await expect(turn).toBeChecked();
    await expect(result.getByText(t.shareSayTurn)).toBeVisible();
    await page.getByLabel(t.sharePassOn).check();
    await page.getByLabel(t.shareMinutes).fill('20');
    const count = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-GB').format(20);
    await expect(result.getByText(/20|٢٠/)).toBeVisible();
    expect([fill(t.shareSayPassOn, { minutes: '20' }), fill(t.shareSayPassOn, { minutes: count })]).toContain(
      await result.getByRole('listitem').last().innerText(),
    );
    await page.getByLabel(t.shareLimit).fill('8');
    await button(t.saveRouting).click();
    await saved();
    await page.reload();
    await expect(turn).toBeChecked();
    await expect(page.getByLabel(t.shareLimit)).toHaveValue('8');
    await expect(page.getByLabel(t.shareMinutes)).toHaveValue('20');

    // A subject, and what points to it.
    const subjects = section(t.subjects);
    await subjects.getByText(t.subjectAdd).click();
    await subjects.getByLabel(t.name, { exact: true }).fill('Hiring');
    const add = subjects.getByLabel(t.subjectPointerAdd);
    await add.selectOption({ label: 'Hire' });
    await add.selectOption({ label: 'Road bike 54' });
    await expect(subjects.getByRole('list', { name: t.subjectPointers }).getByRole('listitem')).toHaveCount(
      2,
    );
    await checkScreen(page, 'subject-form', shot);
    await button(t.subjectSave, subjects).click();
    await expect(subjects.getByText('Hiring', { exact: true })).toBeVisible();
    await expect(page.getByText(t.subjectsNone)).toHaveCount(0);

    // One person takes it, with a limit of their own.
    const people = section(t.sharePeople);
    const rowOf = (name: string) => people.getByRole('listitem').filter({ hasText: name });
    const sami = rowOf('Sami Two');
    await sami.getByText(t.shareChange, { exact: true }).click();
    await sami.getByLabel(t.shareOwnLimit).fill('3');
    await sami.getByLabel('Hiring').check();
    await button(t.shareSave, sami).click();
    await expect(sami.getByText(/Hiring/).first()).toBeVisible();
    await expect(sami.getByLabel(t.shareOwnLimit)).toBeHidden();

    // The preview answers for the chat that is described.
    const next = section(t.shareNext);
    await next.getByRole('combobox', { name: t.shareLabel, exact: true }).selectOption({ label: 'Hire' });
    await expect(next.getByText(fill(t.shareNextIs, { name: 'Sami Two' }))).toBeVisible();
    await expect(next.getByText(fill(t.shareNextSubject, { name: 'Hiring' }))).toBeVisible();
    await button(fill(t.shareSetBusyNamed, { name: 'Sami Two' }), sami).click();
    await expect(sami.getByText(t.shareSkipBusy).first()).toBeVisible();
    await expect(next.getByText(fill(t.shareNextIs, { name: 'Rana One' }))).toBeVisible();
    await button(fill(t.shareSetBusyNamed, { name: 'Rana One' })).click();
    await expect(next.getByText(t.shareNextNobody)).toBeVisible();
    await next.getByText(t.shareNextOrder).click();
    await expect(next.getByRole('listitem').filter({ hasText: t.shareSkipRole })).toHaveCount(2);
    await checkScreen(page, 'sharing', shot);
    await button(fill(t.shareSetBackNamed, { name: 'Rana One' })).click();
    await expect(next.getByText(fill(t.shareNextIs, { name: 'Rana One' }))).toBeVisible();

    // Whoever works in the inbox says there that they are busy.
    await page.goto('/inbox');
    await button(t.goAway).click();
    await expect(page.getByText(t.awayNow)).toBeVisible();
    await checkScreen(page, 'inbox-busy', shot);
    await button(t.comeBack).click();
    await expect(page.getByText(t.availableNow)).toBeVisible();
    await page.goto('/settings/sharing');

    // Removing asks first.
    await button(fill(t.subjectRemoveNamed, { name: 'Hiring' }), subjects).click();
    await button(t.cancel, page.getByRole('dialog')).click();
    await expect(subjects.getByText('Hiring', { exact: true })).toBeVisible();

    // A list that does not load says so, and can be asked for again.
    await page.route('**/api/sharing', (route) => route.abort());
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/settings/sharing');
    await expect(page.getByText(t.shareNextError).first()).toBeVisible();
    await page.unroute('**/api/sharing');
    await button(t.retry).first().click();
    await expect(section(t.sharePeople)).toBeVisible();

    // A manager of the whole business reads the rules and sets people, and cannot change the rules.
    await manager.page.goto('/settings/sharing');
    const main = manager.page.locator('main');
    await expect(main.getByText(t.shareSayTurn)).toBeVisible();
    await expect(main.getByText(t.sharePeople, { exact: true })).toBeVisible();
    await expect(main.getByRole('button', { name: t.saveRouting })).toHaveCount(0);
    await checkScreen(manager.page, 'sharing-manager', shot);
    expect(faults).toEqual([]);
  });
