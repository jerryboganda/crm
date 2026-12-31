import { expect, test, type Locator } from '@playwright/test';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import { draftOf, fakeAi } from './fake-ai';
import { fakeMeta, type MetaPage } from './fake-meta';
import { button, fill, liveApp } from './live-app';
import { commentNews, digits, signedBy } from './meta-comments';
import { checkScreen } from './screens';

test.use({ baseURL: live.origin, actionTimeout: 20_000 });
const app = liveApp(test);
let meta: Awaited<ReturnType<typeof fakeMeta>>;
let ai: Awaited<ReturnType<typeof fakeAi>>;
test.beforeAll(async () => void ([meta, ai] = await Promise.all([fakeMeta(live.metaPort), fakeAi()])));
test.afterAll(() => Promise.all([meta.close(), ai.stop()]));
const { onFacebook, onInstagram } = commentNews(() => meta);

const deliver = async ({ body }: { body: string }) => {
  const answer = await fetch(`${live.origin}/api/webhooks/meta`, {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json', ...signedBy('local-only-app-secret', body) },
  });
  expect(answer.ok, await answer.text()).toBeTruthy();
};

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-B04 · staff answer comments in public and in private, hide and delete them, and a manager approves an automatic answer, in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const shop = await app.shop(page, locale);
    const post = (path: string, data: object) => app.post(page, path, data, shop.workspace);

    // Without a Page there is nothing to answer, and the settings say what is needed.
    await page.goto('/settings/comments');
    await expect(page.getByText(t.commentLinesNone)).toBeVisible();
    await expect(page.locator('.rail').getByRole('link', { name: t.comments })).toHaveCount(0);

    const place: MetaPage = {
      ...{ id: digits(), name: 'Harbour Bicycles' },
      instagram: { id: digits(15), username: `harbour_${locale}` },
    };
    const code = `code-${crypto.randomUUID()}`;
    const signIn = async () => {
      meta.people.set(code, { id: digits(16), pages: [place] });
      app.server.pages.set(`person-${code}`, [{ id: place.id, name: place.name }]);
      const { offered } = await post('/api/channels', { action: 'list-pages', code });
      await post('/api/channels', { action: 'sign-in-page', ticket: offered.ticket, page: place.id });
    };
    meta.allow(null);
    await signIn();
    await page.goto('/comments');
    await expect(page.getByText(t.commentsNone)).toBeVisible();
    await button(page.getByRole('group', { name: t.commentsView }), t.commentsAll).click();
    await expect(page.getByText(t.commentsNoneYet)).toBeVisible();
    await screen('empty');

    // A manager writes and approves one text.
    await page.goto('/settings/comments');
    await expect(page.getByText(t.commentLineReady)).toHaveCount(2);
    await expect(page.getByText(t.topicsNone)).toBeVisible();
    await page.locator('summary').filter({ hasText: t.commentTopicAdd }).click();
    await page.getByLabel(t.topicName, { exact: true }).fill('Opening hours');
    await page.getByLabel(t.topicWords).fill('hours\nمواعيد');
    await page.getByLabel(t.topicEnglish).fill('It costs £20.');
    await button(page, t.topicSave).click();
    await expect(page.getByText(t.topicPrice)).toBeVisible();
    await page.getByLabel(t.topicEnglish).fill('We are open from ten to eight.');
    await page.getByLabel(t.topicArabic).fill('نفتح من العاشرة إلى الثامنة.');
    await button(page, t.topicSave).click();
    await expect(page.getByText(t.topicOff)).toBeVisible();
    await page.getByRole('button', { name: t.commentTopicApprove }).click();
    await expect(page.getByText(/Mona Owner/).first()).toBeVisible();
    await expect(page.getByText(/hours/).first()).toBeVisible();
    await screen('settings');

    const answers = (comment: string) =>
      [...meta.comments.values()]
        .filter(({ under, from }) => under === comment && [place.id, place.instagram!.id].includes(from))
        .map(({ text }) => text);
    const said = (list: Locator, text: string) => list.locator('.thread-row').filter({ hasText: text });
    // Without a model that agrees with the matched word, a person answers every comment.
    ai.reply = () => ({ answers: true });
    await post('/api/ai', {
      ...{ action: 'connect', purpose: 'text', provider: 'compatible', endpoint: ai.address },
      ...{ key: ai.key, model: 'steady-1', agreed: true },
    });
    await post('/api/ai', {
      ...{ action: 'save', drafts: true, voice: false, checks: 'off', arabic: 'egyptian' },
      ...{ textCap: 1_000_000, speechMinutes: 60 },
    });
    await page.goto('/comments');
    const auto = onInstagram({ page: place }, locale === 'en' ? 'What are your hours?' : 'ما هي مواعيدكم؟');
    await deliver(auto);
    await expect.poll(() => answers(auto.id).length, { timeout: 30_000 }).toBe(1);

    // A comment arrives while the list is open, without a reload.
    const asked = onFacebook({ page: place }, 'Can you fix my brakes?', { dark: true });
    meta.posts.set(asked.post, { message: 'Spring service week', is_published: false });
    await deliver(asked);
    const list = page.locator('.inbox-list');
    await expect(said(list, 'Can you fix my brakes?')).toBeVisible({ timeout: 30_000 });
    await expect(said(list, 'hours')).toHaveCount(0);
    await expect(page.locator('.rail .tab-comments .tab-count')).toContainText('1');
    await page.getByRole('combobox', { name: t.commentsPlatform, exact: true }).selectOption('instagram');
    await expect(page.getByText(t.commentsNoMatch)).toBeVisible();
    await page.getByRole('combobox', { name: t.commentsPlatform, exact: true }).selectOption('');
    await page.getByRole('combobox', { name: t.commentsWhere, exact: true }).selectOption('ad');
    await said(list, 'Can you fix my brakes?').click();

    const thread = page.locator('.thread');
    await expect(thread.locator('.thread-subject')).toContainText(t.commentAd);
    await expect(thread.getByRole('link', { name: t.commentOpenAd })).toHaveAttribute(
      'href',
      /facebook\.com/,
    );
    await expect(thread.getByText('Spring service week')).toBeVisible({ timeout: 30_000 });
    await expect(thread.getByRole('radio', { name: t.commentPublic })).toBeChecked();
    const box = thread.getByLabel(t.commentWrite);
    await box.fill('Yes. Call Mona on 0100 555 0147.');
    await page.reload();
    await expect(box).toHaveValue('Yes. Call Mona on 0100 555 0147.');
    await button(thread, t.commentSendPublic).click();
    await expect(page.getByText(t.personalInPublic)).toBeVisible();
    expect(answers(asked.id)).toEqual([]);
    await box.fill('Yes, bring it to us.');
    await box.press('Control+Enter');
    await expect(thread.locator('.message.outgoing')).toContainText('Yes, bring it to us.', {
      timeout: 30_000,
    });
    await expect(box).toHaveValue('');
    expect(answers(asked.id)).toEqual(['Yes, bring it to us.']);
    await expect(button(thread, t.commentReopen)).toBeVisible();

    await thread.getByRole('radio', { name: t.commentPrivate }).check();
    await box.fill('Please send us your address here.');
    await button(thread, t.commentSendPrivate).click();
    await expect(thread.getByText(`${t.commentEntryPrivate}: ${t.commentStateSent}`)).toBeVisible({
      timeout: 30_000,
    });
    await expect(thread.getByText(t.commentPrivateUsed)).toBeVisible();
    await expect(thread.getByRole('radio', { name: t.commentPrivate })).toBeDisabled();
    await screen('thread');

    // A colleague's screen would show the same: a shown number is pointed out, and the comment can be hidden.
    const shown = onFacebook({ page: place }, 'My number is 0100 555 0199', {
      from: '900100200',
      name: 'Omar Said',
    });
    await deliver(shown);
    await page.goto('/comments');
    await said(list, '0100 555 0199').click();
    await expect(thread.getByText(t.commentPersonal)).toBeVisible();
    await expect(thread.getByRole('radio', { name: t.commentPrivate })).toBeChecked();
    await button(thread, t.commentHide).click();
    await expect(thread.getByText(t.commentHidden)).toBeVisible({ timeout: 30_000 });
    expect(meta.comments.get(shown.id)!.hidden).toBe(true);

    // Another comment comes in while somebody writes. The words stay for the same person, and stay private.
    await box.fill('Omar, we call you.');
    const cut = onFacebook({ page: place }, '', {
      ...{ post: shown.post, under: shown.id, from: '900100202', name: 'Nadia Fathy' },
    });
    await deliver(cut);
    await expect(thread.getByText(t.commentNoText)).toBeVisible({ timeout: 30_000 });
    await expect(thread.getByText(fill(t.commentAnswering, { name: '\u2068Omar Said\u2069' }))).toBeVisible();
    await expect(thread.getByRole('radio', { name: t.commentPrivate })).toBeChecked();
    await page.reload();
    await expect(box).toHaveValue('Omar, we call you.');
    await expect(thread.getByText(fill(t.commentAnswering, { name: '\u2068Omar Said\u2069' }))).toBeVisible();
    await expect(thread.getByRole('radio', { name: t.commentPrivate })).toBeChecked();

    // Meta says no, and the screen says which permission is missing and offers its own page.
    meta.refuse(10);
    await thread.getByRole('radio', { name: t.commentPublic }).check();
    await box.fill('Thank you, Omar.');
    await button(thread, t.commentSendPublic).click();
    await expect(thread.getByText(`${t.commentEntryReply}: ${t.commentStateFailed}`)).toBeVisible({
      timeout: 30_000,
    });
    await expect(thread.locator('.comment-entry.is-stuck')).toContainText('pages_manage_engagement');
    await expect(
      thread.locator('.comment-entry.is-stuck').getByRole('link', { name: t.commentOnFacebook }),
    ).toHaveAttribute('href', /comment_id=/);
    await screen('refused');
    await button(thread, t.commentReuse).click();
    await expect(box).toHaveValue('Thank you, Omar.');

    ai.reply = () => draftOf('We are glad to help.');
    await page.reload();
    await box.fill('');
    await button(thread, t.suggestReply).click();
    await expect(thread.getByText('We are glad to help.')).toBeVisible();
    await button(thread, t.suggestUse).click();
    await expect(box).toHaveValue('We are glad to help.');

    await button(thread, t.commentDone).click();
    await expect(page.getByText(t.commentSettled)).toBeVisible();
    await thread.locator('summary').filter({ hasText: t.commentMore }).first().click();
    await button(thread, t.commentDelete).click();
    await button(page.getByRole('dialog'), t.commentDelete).click();
    // The answers under it go along, as they do at Meta.
    await expect(thread.getByText(t.commentWasDeleted)).toHaveCount(2, { timeout: 30_000 });
    expect(meta.comments.get(shown.id)!.gone).toBe(true);

    // On a phone the waiting comments are one tap from the inbox and from the menu.
    const late = onFacebook({ page: place }, 'Anybody there?', { from: '900100201', name: 'Hany Samir' });
    await deliver(late);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/inbox');
    const count = new Intl.NumberFormat(locale).format(1);
    await page
      .locator('#main')
      .getByRole('link', { name: fill(t.commentsWaiting, { count }) })
      .click();
    await page.waitForURL('**/comments');
    await said(list, 'Anybody there?').click();
    await expect(box).toBeInViewport();
    await thread.getByRole('link', { name: t.commentsBack }).click();
    await expect(said(list, 'Anybody there?')).toBeVisible();

    // The list cannot load, and says so.
    await page.route('**/api/comments?*', (route) => route.abort());
    await button(page.getByRole('group', { name: t.commentsView }), t.commentsMine).click();
    await expect(page.getByText(t.queueError)).toBeVisible();
    await page.unroute('**/api/comments?*');
    await button(page.getByRole('alert').filter({ hasText: t.queueError }), t.retry).click();
    await expect(page.getByText(t.queueError)).toHaveCount(0);
    expect(problems.filter((text) => !/status of 4(00|04|09)|ERR_FAILED/.test(text))).toEqual([]);
  });
