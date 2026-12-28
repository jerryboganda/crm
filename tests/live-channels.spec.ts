import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import { fakeMeta } from './fake-meta';
import { button, fill, liveApp } from './live-app';
import { checkScreen } from './screens';

test.use({ baseURL: live.origin, actionTimeout: 20_000 });
const app = liveApp(test);
let meta: Awaited<ReturnType<typeof fakeMeta>>;
test.beforeAll(async () => void (meta = await fakeMeta(live.metaPort)));
test.afterAll(() => meta.close());

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
/** Stands in for Meta's script. Its window is a page of this test that says what the person did. */
const facebook = `window.FB = {
  init() {},
  login(done, options) {
    window.asked = options;
    window.open('https://www.facebook.com/dialog', '_blank', 'width=400,height=400');
    window.addEventListener('message', ({ data }) => data?.answer && done(data.answer), { once: true });
  },
};
window.fbAsyncInit();`;
const answered = (code?: string) =>
  `opener.postMessage(${JSON.stringify({ answer: { authResponse: code ? { code } : null } })}, '*')`;
const digits = (length = 12) => Array.from({ length }, () => 1 + Math.floor(Math.random() * 9)).join('');

const problemsOn = (page: Page) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  return () => problems.filter((text) => !/status of 4(00|09)/.test(text));
};

for (const [locale, theme, t] of looks) {
  test(`PH-H1 · PH-C14 · PH-C6 · an owner checks a channel, says how the number is used, and sees why TikTok is off in ${locale}`, async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const problems = problemsOn(page);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const at = await app.shop(page, locale);
    const mona = at.customer('Mona Adel');
    await page.goto('/settings/channels');
    const card = page.getByRole('region', { name: t.kindWhatsapp, exact: true });
    await expect(card.getByText(t.checkPending, { exact: true })).toBeVisible();
    await expect(card.getByText(t.stepIn, { exact: false }).first()).toBeVisible();

    await card
      .locator('summary')
      .filter({ hasText: t.checkTitle.split('{')[0] })
      .click();
    const step = (title: string) => card.getByRole('listitem').filter({ hasText: title });
    await expect(step(t.stepInTitle)).toContainText(t.checkWaiting);
    // Nothing arrived, so the answer says what to do instead of taking the word for it.
    await step(t.stepInTitle).locator('summary').click();
    await expect(button(step(t.stepInTitle), t.checkWorked)).toBeDisabled();
    await mona.says('Hello');
    await page.reload();
    await card
      .locator('summary')
      .filter({ hasText: t.checkTitle.split('{')[0] })
      .click();
    await expect(step(t.stepInTitle).getByRole('link', { name: t.checkOpen })).toHaveAttribute(
      'href',
      /\/inbox\//,
    );
    await step(t.stepInTitle).locator('summary').press('Enter');
    await button(step(t.stepInTitle), t.checkWorked).press('Enter');
    await expect(step(t.stepInTitle)).toContainText('Mona Owner');
    await expect(step(t.stepInTitle).getByRole('link', { name: t.checkOpen })).toBeVisible();

    await step(t.stepNameTitle).locator('summary').click();
    await button(step(t.stepNameTitle), t.checkBroke).click();
    await expect(page.getByText(t.checkNote)).toBeVisible();
    await step(t.stepNameTitle).getByLabel(t.checkNoteLabel).fill('The phone shows an old name.');
    await button(step(t.stepNameTitle), t.checkBroke).click();
    await expect(step(t.stepNameTitle)).toContainText('The phone shows an old name.');
    await expect(card.getByText(t.checkPending, { exact: true })).toBeVisible();
    await screen('check');

    await button(card, t.checkRestart).click();
    await button(page.getByRole('dialog'), t.checkRestart).click();
    await expect(step(t.stepInTitle)).toContainText(t.checkWaiting);
    await card
      .locator('summary')
      .filter({ hasText: t.checkPast.split('(')[0].trim() })
      .click();
    await expect(card.getByText('The phone shows an old name.')).toBeVisible();

    // How the number is used can be said later, and a move needs a name.
    await card.locator('summary').filter({ hasText: t.numberTitle }).click();
    const form = card.locator('form').filter({ has: button(page, t.numberSave) });
    await form.getByLabel(t.numberMoves).check();
    await expect(form.getByText(t.numberBefore)).toBeVisible();
    await button(form, t.numberSave).click();
    await expect(form.getByLabel(t.numberApprover)).toBeFocused();
    await form.getByLabel(t.numberApprover).fill('Salma Adel');
    await form.getByLabel(t.numberAgreed).check();
    await screen('number');
    await button(form, t.numberSave).click();
    await expect(card).toContainText(t.numberIsMoves);
    await expect(card).toContainText('Salma Adel');

    // Meta paused the number because its app is being set up again on a phone.
    await page.route('**/api/channels', async (route) => {
      const response = await route.fetch();
      const seen = await response.json();
      for (const one of seen.channels.filter(({ kind }: any) => kind === 'whatsapp'))
        Object.assign(one, { state: 'attention', phone_off: true });
      await route.fulfill({ response, json: seen });
    });
    await page.reload();
    await expect(card.getByText(t.numberAway)).toBeVisible();
    await expect(card).not.toContainText(t.checkFree);
    await screen('away');
    await expect(card.getByText(t.channelStepSame)).toHaveCount(0);
    await page.unroute('**/api/channels');

    // A lost connection says on the card what to do, in the order to do it.
    await page.route('**/api/channels', async (route) => {
      const response = await route.fetch();
      const seen = await response.json();
      for (const one of seen.channels.filter(({ kind }: any) => kind === 'whatsapp'))
        Object.assign(one, { state: 'attention', phone_off: false });
      await route.fulfill({ response, json: seen });
    });
    await page.reload();
    await expect(card.locator('.steps > li')).toHaveText([
      t.channelStepSame,
      t.channelStepWait,
      t.channelStepCheck,
    ]);
    await screen('lost');
    await page.unroute('**/api/channels');

    // The greeting of the website chat can be changed after connecting.
    await app.post(
      page,
      '/api/channels',
      {
        action: 'connect-web',
        name: 'Website',
        site: `https://${locale}-greets.example.com`,
        greeting: 'Hello',
      },
      at.workspace,
    );
    await page.reload();
    const web = page.getByRole('region', { name: t.kindWeb, exact: true });
    await web.locator('summary').filter({ hasText: t.channelDetails }).click();
    await web.locator('.channel-card').getByLabel(t.siteGreeting).fill('We answer today');
    await button(web, t.greetingSave).click();
    await expect
      .poll(
        async () =>
          (await at.read('/api/channels')).channels.find(({ kind }: any) => kind === 'web').greeting,
      )
      .toBe('We answer today');

    const clip = page.getByRole('region', { name: t.kindTiktok, exact: true });
    await expect(clip.getByText(t.tiktokOff, { exact: true })).toBeVisible();
    await expect(clip.getByText(t.tiktokWhy)).toBeVisible();
    await expect(clip.getByText(/2026|٢٠٢٦/)).toBeVisible();
    await clip.locator('summary').filter({ hasText: t.accessTitle }).click();
    await clip.getByLabel(t.accessReason).fill('Our account is registered in London.');
    await button(clip, t.saveAccess).click();
    await expect(clip.locator('p').filter({ hasText: 'Our account is registered in London.' })).toBeVisible();
    await expect(clip.getByText(t.tiktokWhy)).toHaveCount(0);
    await screen('tiktok');
    expect(problems()).toEqual([]);
  });

  test(`PH-W8 · PH-C4 · PH-C5 · an owner connects a Page by signing in, and a chat shows the account and the story in ${locale}`, async ({
    page,
    context,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const problems = problemsOn(page);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const at = await app.shop(page, locale);
    let inWindow = answered();
    await context.route('https://connect.facebook.net/**', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: facebook }),
    );
    await context.route('https://www.facebook.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: `<script>${inWindow};window.close()</script>` }),
    );
    const signsIn = (
      ...pages: { id: string; name: string; instagram?: { id: string; username: string } }[]
    ) => {
      const code = `code-${crypto.randomUUID()}`;
      meta.people.set(code, { id: digits(16), pages });
      app.server.pages.set(`person-${code}`, pages);
      inWindow = answered(code);
    };

    await page.goto('/connect/messenger');
    await expect(page.getByText(t.pageClosed)).toBeVisible();
    await page.goto('/settings/channels');
    const messenger = page.getByRole('region', { name: t.kindMessenger, exact: true });
    const instagram = page.getByRole('region', { name: t.kindInstagram, exact: true });
    await expect(instagram.getByText(t.instagramHelp)).toBeVisible();
    await messenger.getByRole('link', { name: t.pageConnect }).click();
    await button(page, t.waStart).click();
    await expect(page.getByText(t.pageStop)).toBeVisible();
    expect(await page.evaluate(() => (window as any).asked)).toMatchObject({
      config_id: '5556667778',
      response_type: 'code',
    });
    signsIn();
    await button(page, t.waStart).click();
    await expect(page.getByText(t.pageNone)).toBeVisible();

    const shop = {
      id: digits(),
      name: 'Harbour Bicycles',
      instagram: { id: digits(15), username: `harbour_${locale}` },
    };
    signsIn(shop, { id: digits(), name: 'Harbour Club' });
    await button(page, t.waStart).click();
    await expect(page.getByText(`@${shop.instagram.username}`)).toBeVisible();
    await screen('page-choose');
    await page.getByRole('radio', { name: /Harbour Bicycles/ }).check();
    await button(page, t.pageGo).click();
    await page.waitForURL('**/settings/channels');
    await expect(messenger.locator('.channel-card')).toContainText('Harbour Bicycles');
    await expect(instagram.locator('.channel-card')).toContainText(`@${shop.instagram.username}`);
    await expect(instagram.getByText(t.checkPending, { exact: true })).toBeVisible();
    await screen('page-connected');

    // A chat on Instagram names the account, and shows which story it answers.
    const inbox = app.server.items.inboxes.find(({ page_id }) => page_id === shop.id)!;
    const chat = app.server.chat(inbox.account_id, inbox.id, { id: Number(digits(8)), name: 'Omar Said' });
    chat.additional_attributes = { type: 'instagram_direct_message' };
    const message = app.server.addMessage(chat, {
      content: 'Lovely!',
      content_attributes: { image_type: 'ig_story_reply' },
      attachments: [{ id: 5, file_type: 'ig_story', external_url: 'https://cdn.example.com/story.jpg' }],
    });
    await at.deliver(app.server.event('message_created', chat, message));
    await page.goto('/inbox?queue=all');
    await page.locator('.thread-row').filter({ hasText: 'Omar Said' }).click();
    const facts = page.locator('.thread-facts');
    await expect(facts).toContainText(`@${shop.instagram.username}`);
    await expect(facts).toContainText(t.kindInstagram);
    await expect(page.locator('.message-about')).toContainText(t.storyReply);
    await expect(page.getByRole('link', { name: `${t.contextOpen}: ${t.storyReply}` })).toHaveAttribute(
      'href',
      'https://cdn.example.com/story.jpg',
    );
    await screen('story');

    // A colleague takes the alerts of this business.
    const desk = await browser.newContext({ baseURL: live.origin });
    await desk.addCookies([{ name: 'crm-locale', value: locale, url: live.origin }]);
    const lead = await desk.newPage();
    const email = `lead-${crypto.randomUUID()}@example.test`;
    const signUp = { email, name: 'Laila Lead', password: 'live-app-only-password' };
    const { user } = await app.post(lead, '/api/auth/sign-up/email', signUp);
    const invited = { action: 'invite', email, role: 'manager' };
    await lead.goto((await app.post(page, '/api/workspace', invited, at.workspace)).url);
    await button(lead, t.accept).click();
    await expect(lead.getByRole('heading', { name: t.today })).toBeVisible();
    await desk.close();
    const named = { action: 'alerts', contact: user.id, lateFollowups: 20 };
    await app.post(page, '/api/workspace', named, at.workspace);

    // Meta ends the sign-in, and the same card takes a new one without a second channel.
    inbox.reauthorization_required = true;
    await page.goto('/settings/channels');
    const card = messenger.locator('.channel-card');
    await expect(card).toContainText(t.channelAttention, { timeout: 90_000 });
    // The card also says who has it.
    await expect(card).toContainText(fill(t.troubleWith, { name: 'Laila Lead' }));
    await screen('page-cut');
    await card.getByRole('link', { name: t.waRenew }).click();
    signsIn(shop);
    await button(page, t.waStart).click();
    await page.waitForURL('**/settings/channels');
    await expect(card).toContainText(t.channelConnected);
    await expect(card).toHaveCount(1);
    expect((await page.request.get('/connect/messenger')).headers()['cross-origin-opener-policy']).toBe(
      'same-origin-allow-popups',
    );
    expect(problems()).toEqual([]);
  });
}
