import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkReply } from '../src/ai/checks';
import { runJobs } from '../src/jobs';
import { takesTurns } from './people';
import { checkScreen } from './screens';
import { whole } from './whole';

// The queue on PostgreSQL is shared between specs, and its server leaves background work to them.
takesTurns(test);
const helps = !!process.env.CRM_TEST_OWNER_URL;

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
  'base64',
);

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

for (const [locale, theme, t] of looks)
  test(`PH-Q5 · a guide is written, a reply is drawn and judged by it, and its writer answers, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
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
      const email = `quality-${crypto.randomUUID()}@example.test`;
      const { user } = await post('/api/auth/sign-up/email', {
        email,
        name,
        password: 'quality-screen-password',
      });
      return { page, post, email, id: user.id as string };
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
      await person.post('/api/learning', { action: 'mark', mark: 'welcome' }, id);
      return person;
    };
    const [lead, rana] = [await join('Omar Lead', 'manager'), await join('Rana One', 'agent')];
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const button = (name: string, within: Page | Locator) =>
      within.getByRole('button', { name, exact: true });
    const [reply, thanks] = ['The city bicycle comes with lights.', 'You are welcome.'];

    // Someone who may not change the guide reads that there is none.
    await rana.page.goto('/settings/quality');
    await expect(rana.page.getByText(t.guideNoneYet)).toBeVisible();
    await expect(button(t.guideWrite, rana.page)).toHaveCount(0);

    const { page } = owner;
    await page.route('**/api/quality*', (route) => route.abort());
    await page.goto('/settings');
    await page.getByRole('link', { name: t.guideTitle, exact: true }).click();
    await expect(page.getByText(t.guideLoadError)).toBeVisible();
    await page.unroute('**/api/quality*');
    await button(t.retry, page).click();
    await expect(page.getByText(t.guideNone)).toBeVisible();
    await checkScreen(page, 'guide-empty', shot);
    await button(t.guideWrite, page).click();
    const rule = (number: number) =>
      page.getByRole('group', {
        name: fill(t.guideRuleNumber, { number: new Intl.NumberFormat(locale).format(number) }),
      });
    await rule(1).getByLabel(t.guideRuleTitle).fill('Name every part');
    await rule(1).getByLabel(t.guideRuleBody).fill('Say what comes with a bicycle.\nLights and locks too.');
    await button(t.guideAdd, page).press('Enter');
    await expect(rule(2).getByLabel(t.guideRuleTitle)).toBeFocused();
    await page.keyboard.type('Greet the customer');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Use their name once.');
    await checkScreen(page, 'guide-write', shot);
    await button(t.guidePublish, page).click();
    await expect(page.getByText('Use their name once.')).toBeVisible();
    await expect(button(t.guidePublish, page)).toHaveCount(0);
    await page.getByLabel(t.shareStaff).fill('100');
    await page.getByLabel(t.shareAgent).fill('20');
    await button(t.sharesSave, page).click();
    await expect(page.getByText(t.saved, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(t.shareStaff)).toHaveValue('100');
    await expect(page.getByLabel(t.shareCheck)).toHaveValue('100');
    await checkScreen(page, 'guide', shot);

    // Two replies go out, and both are drawn although no AI service is connected.
    const conversation = (await whole(owner.page.request, id)).conversations[0].id as string;
    await owner.post(
      '/api/workspace',
      { action: 'assign', conversation, member: rana.id, note: 'She knows this frame' },
      id,
    );
    const upload = await rana.page.request.post('/api/attachments', {
      headers: {
        origin,
        'content-type': 'image/png',
        'x-workspace': id,
        'x-conversation': conversation,
        'x-file-name': 'lights.png',
        'x-reply': '1',
      },
      data: png,
    });
    expect(upload.ok(), await upload.text()).toBeTruthy();
    const picture = (await upload.json()).id as string;
    for (const text of [reply, thanks]) {
      const { latest } = await (
        await rana.page.request.get(`/api/conversations/${conversation}`, { headers: { 'x-workspace': id } })
      ).json();
      const files = text === thanks ? [picture] : [];
      const sent = { conversation, text, files, lastMessage: latest, request: crypto.randomUUID() };
      await rana.post('/api/workspace', { action: 'reply', private: false, offers: [], ...sent }, id);
    }
    await expect
      .poll(
        async () => {
          if (helps) await runJobs({ 'reply.check': checkReply });
          const answer = await owner.page.request.get('/api/reviews?state=drawn', {
            headers: { 'x-workspace': id },
          });
          return (await answer.json()).waiting?.drawn;
        },
        { timeout: 20_000 },
      )
      .toBe(2);

    // The supervisor finds them from the first page.
    const desk = lead.page;
    await desk.goto('/today');
    await desk.getByRole('link', { name: t.reviewTitle }).click();
    // Nothing is to settle, so the page opens on the sample, which is what waits.
    await expect(
      button(`${t.reviewDrawn} (${new Intl.NumberFormat(locale).format(2)})`, desk),
    ).toHaveAttribute('aria-pressed', 'true');
    await button(t.reviewOpen, desk).click();
    await expect(desk.getByText(t.reviewNoneOpen)).toBeVisible();
    await button(t.reviewToSample, desk).click();
    const one = desk.locator('.verdict').filter({ hasText: reply });
    await expect(one).toBeVisible();
    // What was sent beside the words is part of what is judged.
    await expect(desk.getByRole('img', { name: fill(t.picture, { name: 'lights.png' }) })).toBeVisible();
    await checkScreen(desk, 'review-sample', shot);
    await desk.setViewportSize({ width: 360, height: 800 });
    await desk.screenshot({ path: shot('review-sample-360'), fullPage: true });
    await desk.setViewportSize({ width: 1280, height: 800 });
    await one.getByText(fill(t.reviewGuide, { version: new Intl.NumberFormat(locale).format(1) })).click();
    await expect(one.getByText('Lights and locks too.')).toBeVisible();
    await one.locator('summary').getByText(t.reviewReport, { exact: true }).click();
    await one.getByLabel(t.reviewCategory).selectOption('guide');
    await one.getByLabel(t.reviewExcerpt).fill('with lights');
    await one.getByLabel(t.findingFix).fill('It comes with lights and a lock.');
    await one.getByLabel(t.findingWhy).fill('The lock is missing.');
    // Without a rule nothing is saved, and the choice says so.
    await button(t.reviewSaveReport, one).click();
    await expect(one.getByLabel(t.guideRule)).toBeFocused();
    await one.getByLabel(t.guideRule).selectOption({ label: 'Name every part' });
    await checkScreen(desk, 'review-report', shot);
    await button(t.reviewSaveReport, one).click();
    await expect(one).toHaveCount(0);
    const other = desk.locator('.verdict').filter({ hasText: thanks });
    await other.getByLabel(t.reviewClearWhy).fill('Short and friendly');
    await button(t.reviewClear, other).click();
    await expect(desk.getByText(t.reviewNoneDrawn)).toBeVisible();

    // The writer sees it beside the message, and answers.
    const own = rana.page;
    await own.goto(`/inbox/${conversation}`);
    await own.getByRole('link', { name: t.correctedAnswer }).click();
    await expect(own.getByRole('heading', { name: t.reviewMineTitle, level: 1 })).toBeVisible({
      timeout: 30_000,
    });
    const said = own.locator('.verdict').filter({ hasText: 'The lock is missing.' });
    await expect(said.getByText(fill(t.guideCited, { rule: 'Name every part' }))).toBeVisible();
    await expect(button(t.reviewClear, own)).toHaveCount(0);
    await said.locator('summary').getByText(t.findingAnswer, { exact: true }).click();
    await said.getByLabel(t.findingAnswerWords).fill('Locks are sold apart.');
    await button(t.reviewSendAnswer, said).click();
    await expect(said.getByText('Locks are sold apart.')).toBeVisible();
    await own.goto('/review');
    await expect(said).toBeVisible();
    await expect(own.getByRole('group', { name: t.view })).toHaveCount(0);
    await checkScreen(own, 'review-mine', shot);

    await desk.goto('/review');
    await expect(
      button(`${t.reviewAnswered} (${new Intl.NumberFormat(locale).format(1)})`, desk),
    ).toHaveAttribute('aria-pressed', 'true');
    const answered = desk.locator('.verdict').filter({ hasText: 'Locks are sold apart.' });
    await expect(answered).toBeVisible();
    await checkScreen(desk, 'review-answered', shot);
    await answered.getByLabel(t.findingWhy).first().fill('The list says it is included.');
    await button(t.reviewKeepWhy, answered).click();
    await expect(desk.getByText(t.reviewNoneAnswered)).toBeVisible();

    // A new version leaves the old one readable.
    await page.reload();
    await button(t.guideChange, page).click();
    await button(`${t.guideRemove}: Greet the customer`, page).click();
    await button(t.guidePublish, page).click();
    await expect(page.getByRole('heading', { name: t.guideOlder })).toBeVisible();
    await page.locator('details summary').first().click();
    await expect(page.getByText('Use their name once.')).toBeVisible();
    await checkScreen(page, 'guide-versions', shot);
    expect(faults).toEqual([]);
  });
