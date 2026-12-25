import { expect, test, type Browser, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

for (const [locale, theme, t] of looks)
  test(`PH-C13 · staff see who has a chat, take it over and follow its trail in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const faults: string[] = [];
    const enter = async (from: Browser, name: string) => {
      const context = await from.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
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
      const email = `trail-${crypto.randomUUID()}@example.test`;
      await post('/api/auth/sign-up/email', { email, name, password: 'ownership-screen-password' });
      return { page, post, email, context };
    };
    const owner = await enter(browser, 'Nour Owner');
    const { id } = await owner.post('/api/workspace', {
      action: 'create',
      name: 'Shared bicycles',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const join = async (name: string, role: string) => {
      const person = await enter(browser, name);
      const { url } = await owner.post('/api/workspace', { action: 'invite', email: person.email, role }, id);
      await person.post('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, id);
      return person;
    };
    const [manager, rana, sami] = [
      await join('Omar Lead', 'manager'),
      await join('Rana One', 'agent'),
      await join('Sami Two', 'agent'),
    ];
    const conversation = (await whole(owner.page.request, id)).conversations[0].id;
    const awayReply = { on: false, en: '', ar: '' };
    await owner.post('/api/workspace', { action: 'routing', autoAssign: false, awayReply }, id);
    await owner.post(
      '/api/workspace',
      { action: 'assign', conversation, member: null, note: 'Better placed to help' },
      id,
    );
    const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
    const said = (page: Page, text: string) => page.locator('.toast').getByText(text, { exact: true });
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);

    // Sami's screen hears nothing by itself, so he presses the button on a chat that Rana already has.
    await sami.page.route('**/api/live?*', (route) => route.abort());
    await sami.page.goto(`/inbox/${conversation}`);
    await expect(button(sami.page, t.take)).toBeVisible();
    await rana.page.goto(`/inbox/${conversation}`);
    await button(rana.page, t.take).click();
    await expect(rana.page.getByText(t.handledByYou, { exact: true })).toBeVisible();
    await button(sami.page, t.take).click();
    const taken = fill(t.alreadyTaken, { name: 'Rana One' });
    await expect(said(sami.page, taken)).toBeVisible();
    await expect(sami.page.locator('.timeline').getByText(taken, { exact: true })).toBeVisible();
    await expect(sami.page.getByText(t.takenHelp, { exact: true })).toBeVisible();
    await checkScreen(sami.page, 'taken-by-another', shot);

    // A manager can read it and leave a note, and writes to the customer only after taking it over.
    const { page } = manager;
    await page.goto(`/inbox/${conversation}`);
    const composer = page.locator('.composer');
    await expect(
      composer.getByText(fill(t.ownedByOther, { name: 'Rana One' }), { exact: true }),
    ).toBeVisible();
    await page.getByLabel(t.compose).fill('It is ready to collect.');
    await expect(button(page, t.send)).toBeDisabled();
    await checkScreen(page, 'held-by-another', shot);
    await composer.getByLabel(t.note, { exact: true }).check();
    await expect(composer.getByRole('button', { name: t.takeOver })).toHaveCount(0);
    // A note has words of its own, so the reply waits untouched behind it.
    const note = page.getByRole('textbox', { name: t.note });
    await expect(note).toHaveValue('');
    await note.fill('Ask him about the frame.');
    await expect(button(page, t.saveNote)).toBeEnabled();
    await composer.getByRole('checkbox').uncheck();
    await composer.getByLabel(t.takeOverReason).fill('Rana is at lunch');
    await composer.getByRole('button', { name: t.takeOver, exact: true }).click();
    await expect(page.getByLabel(t.compose)).toHaveValue('It is ready to collect.');
    await button(page, t.send).click();
    const thread = page.locator('.timeline');
    await expect(thread.getByText('It is ready to collect.')).toBeVisible();
    await expect(
      thread.getByText(fill(t.threadTakenOver, { by: 'Omar Lead', from: 'Rana One' })),
    ).toBeVisible();
    await expect(
      rana.page.locator('.timeline').getByText(fill(t.alreadyTaken, { name: 'Omar Lead' }), { exact: true }),
    ).toBeVisible({ timeout: 20_000 });

    // Closing it and opening it again leave their marks in the thread as well.
    await button(page, t.closeConversation).first().click();
    await expect(thread.getByText(fill(t.threadClosed, { by: 'Omar Lead' }))).toBeVisible();
    await button(page, t.openAgain).click();
    await expect(thread.getByText(fill(t.threadReopened, { by: 'Omar Lead' }))).toBeVisible();
    await checkScreen(page, 'thread-trail', shot);

    await owner.page.goto('/settings');
    await owner.page.getByRole('link', { name: t.activityTitle, exact: true }).click();
    await expect(
      owner.page.getByText(fill(t.changedHands, { from: 'Rana One', to: 'Omar Lead' })),
    ).toBeVisible();
    await expect(
      owner.page.getByText(fill(t.changedHands, { from: t.sharedQueue, to: 'Rana One' })),
    ).toBeVisible();
    await checkScreen(owner.page, 'owner-changes', shot);
    expect(faults).toEqual([]);
    for (const { context } of [owner, manager, rana, sami]) await context.close();
  });
