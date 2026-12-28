import { createHmac } from 'node:crypto';
import { expect, test, type Browser, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { asOwner, takesTurns } from './people';
import { checkScreen } from './screens';
import { whole } from './whole';
import { live } from '../playwright.config';
import { leaveLinks } from '../src/unsubscribe';

/** Only the database owner can appoint an operator, and an embedded server's database is out of reach from here. */
const postgres = !!process.env.CRM_TEST_OWNER_URL;
// The service has one set of public pages, so nobody else may touch them meanwhile.
takesTurns(test);
test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ actionTimeout: 20_000 });

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
type Look = (typeof looks)[number];
const paths = ['/privacy', '/terms', '/data-deletion'];

async function visitor(browser: Browser, info: TestInfo, [locale, theme]: Look, origin?: string) {
  origin ??= new URL(info.project.use.baseURL!).origin;
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  // The first visit to a page also builds it.
  page.setDefaultNavigationTimeout(30_000);
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  let workspace = '';
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, {
      headers: { origin, 'x-workspace': workspace },
      data,
    });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  };
  return {
    page,
    context,
    problems,
    post,
    async screen(name: string) {
      // These pages can be read before their scripts run, and the check leaves a mark that React would trip over.
      await page.waitForFunction(() =>
        Object.keys(document.querySelector('button') ?? {}).some((key) => key.startsWith('__reactProps')),
      );
      await checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    },
    heading: (name: string) =>
      expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible(),
    async join(name: string) {
      const { user } = await post('/api/auth/sign-up/email', {
        email: `${name.toLowerCase().replaceAll(' ', '-')}-${crypto.randomUUID()}@example.test`,
        name,
        password: 'meta-review-only-password',
      });
      return user.id as string;
    },
    async open(name: string) {
      workspace = (
        await post('/api/workspace', {
          action: 'create',
          name,
          locale,
          currency: 'GBP',
          timeZone: 'UTC',
          template: 'retail',
        })
      ).id;
      return workspace;
    },
    async snapshot() {
      return (await page.request.get('/api/workspace', { headers: { 'x-workspace': workspace } })).json();
    },
  };
}

for (const look of looks) {
  const [locale, theme, t] = look;

  test(`PH-W8 · visitors are told that a page is not published, and a wrong code gets a plain answer, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    if (postgres) await asOwner('delete from service_pages');
    const { page, context, screen, heading } = await visitor(browser, info, look);
    for (const path of paths) {
      expect((await page.goto(path))!.status()).toBe(404);
      await heading(t.pagesAbsent);
    }
    await screen('legal-absent');
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation', { name: t.legalNav })).toHaveCount(0);

    expect((await page.goto('/data-deletion/not-a-code'))!.status()).toBe(404);
    await heading(t.requestUnknown);
    await screen('deletion-unknown');
    // The form works from the keyboard and leads to the address Meta would show.
    const code = 'ABCDEF0123456789abcd';
    await page.getByLabel(t.deletionCode).fill(code);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/data-deletion/${code.toLowerCase()}$`));
    await heading(t.requestUnknown);
    await context.close();
  });

  test(`PH-W8 · the links in an email stop it with one press or one click, in ${locale}, ${theme} theme`, async ({
    browser,
    request,
  }, info) => {
    const { page, context, problems, post, screen, heading, join, open, snapshot } = await visitor(
      browser,
      info,
      look,
    );
    const owner = await join('Mail Reader');
    const business = locale === 'en' ? 'Harbour bicycles' : 'دراجات الميناء';
    const workspace = await open(business);
    const says = (text: string) => fill(text, { name: business });
    await post('/api/workspace', { action: 'digest', on: true });

    // The address in the header only opens the page, because mail scanners open every link.
    const digest = await leaveLinks({ digest: owner, workspace });
    const path = (link: string) => new URL(link).pathname;
    await page.goto(path(digest.click));
    await expect(page).toHaveURL(new RegExp(`${path(digest.page)}$`));
    await heading(says(t.leaveDigest));
    expect((await snapshot()).care.digest).toBe(true);
    await screen('unsubscribe-email');

    const stop = page.getByRole('button', { name: t.leaveDigestGo });
    await page.route('**/api/unsubscribe/*', (route) => route.fulfill({ status: 500, json: {} }));
    await stop.click();
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.leaveFailed);
    expect((await snapshot()).care.digest).toBe(true);
    await page.unroute('**/api/unsubscribe/*');
    problems.length = 0;
    await stop.focus();
    await page.keyboard.press('Enter');
    await heading(t.leaveDone);
    await expect(page.getByText(says(t.leaveDigestDone))).toBeVisible();
    expect((await snapshot()).care.digest).toBe(false);
    await page.reload();
    await heading(t.leaveDone);
    await screen('unsubscribe-done');

    // What a mail program sends when its own button is pressed: no session, no origin and no redirect to follow.
    const conversation = (await whole(page.request, workspace)).conversations[0].id;
    const messages = await leaveLinks({ conversation, workspace });
    await page.goto(path(messages.page));
    await heading(says(t.leaveMessages));
    await screen('unsubscribe-messages');
    const answer = await request.post(path(messages.click), {
      form: { 'List-Unsubscribe': 'One-Click' },
      maxRedirects: 0,
    });
    expect(answer.status()).toBe(200);
    expect(await answer.json()).toMatchObject({ what: 'messages', left: true });
    await page.reload();
    await expect(page.getByText(says(t.leaveMessagesDone))).toBeVisible();
    const consent = await page.request.get(`/api/consent?conversation=${conversation}`, {
      headers: { 'x-workspace': workspace },
    });
    expect((await consent.json()).current).toMatchObject({
      marketing: { status: 'opt-out', byLink: true },
      'sales-followup': { status: 'opt-out', byLink: true },
    });
    expect(problems).toEqual([]);

    await page.goto('/unsubscribe/nothing');
    await heading(t.leaveMissing);
    await screen('unsubscribe-missing');
    await context.close();
  });

  test(`PH-W8 · the operator fills in the public pages, shows them and takes them down, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.skip(!postgres, 'needs PostgreSQL');
    test.setTimeout(180_000);
    await asOwner('delete from service_pages');
    const { page, context, problems, screen, heading, join } = await visitor(browser, info, look);
    await asOwner('insert into operators (user_id) values ($1)', [await join('Pages Operator')]);
    await page.goto('/operator');
    await page.getByRole('link', { name: t.pagesTitle }).click();
    await heading(t.pagesTitle);
    await expect(page.getByText(t.pagesHidden)).toBeVisible();
    const show = page.getByRole('button', { name: t.pagesShow });
    await expect(show).toBeDisabled();
    await screen('operator-pages-empty');

    const both = async (label: string, words: [string, string]) => {
      const group = page.getByRole('group', { name: label });
      await group.getByLabel(t.english).fill(words[0]);
      await group.getByLabel(t.arabic).fill(words[1]);
    };
    await both(t.pagesCompany, ['Harbour Bicycles Ltd', 'شركة هاربور للدراجات']);
    await both(t.pagesAddress, ['1 Harbour Road, Bristol', '1 طريق الميناء، بريستول']);
    await both(t.pagesLaw, ['England and Wales', 'إنجلترا وويلز']);
    await both(t.pagesHosting, ['Germany', 'ألمانيا']);
    await page.getByLabel(t.pagesEmail).fill('privacy@harbour.example.test');
    await page.getByLabel(t.pagesBackup).fill('30');
    const missing = page.locator('#pages-missing').getByRole('listitem');
    await expect(missing).toHaveText([
      `${t.pagesSuppliers} (${t.english})`,
      `${t.pagesSuppliers} (${t.arabic})`,
    ]);
    await expect(show).toBeDisabled();
    await page.getByRole('button', { name: t.saveDraft }).click();
    await expect(page.getByRole('status').filter({ hasText: t.saved })).toBeVisible();
    expect((await page.request.get('/privacy')).status()).toBe(404);

    // The draft is still there tomorrow, and the preview shows where it has a gap.
    await page.reload();
    await expect(page.getByRole('group', { name: t.pagesCompany }).getByLabel(t.english)).toHaveValue(
      'Harbour Bicycles Ltd',
    );
    await page.locator('summary').filter({ hasText: t.privacyTitle }).click();
    const preview = page.locator('.legal-preview').first();
    await expect(preview).toContainText('[…]');
    await both(t.pagesSuppliers, [
      'Example Hosting: the server\nExample Mail: account emails',
      'شركة الاستضافة: الخادم\nخدمة البريد: رسائل الحسابات',
    ]);
    await expect(preview).not.toContainText('[…]');
    await screen('operator-pages');
    await show.click();
    await expect(page.getByText(t.pagesShown)).toBeVisible();
    await expect(page.getByText(t.metaAppNoSecret)).toBeVisible();
    expect(problems).toEqual([]);

    // Anyone reads them, on the address Meta is given, in the language they choose.
    const guest = await visitor(browser, info, look);
    await guest.page.goto('/');
    const nav = guest.page.getByRole('navigation', { name: t.legalNav });
    await nav.getByRole('link', { name: t.privacyTitle }).click();
    await guest.heading(t.privacyTitle);
    await expect(guest.page.getByRole('main')).toContainText(
      locale === 'en' ? 'Harbour Bicycles Ltd runs' : 'تدير شركة هاربور للدراجات',
    );
    await expect(guest.page.getByRole('main')).not.toContainText('[…]');
    await guest.screen('legal-privacy');
    await nav.getByRole('link', { name: t.termsTitle }).click();
    await guest.heading(t.termsTitle);
    await guest.screen('legal-terms');
    await nav.getByRole('link', { name: t.deletionTitle }).click();
    await guest.heading(t.deletionTitle);
    await guest.screen('legal-deletion');
    await guest.page.getByRole('button', { name: t.language }).click();
    const other = locale === 'en' ? ar : en;
    await guest.heading(other.deletionTitle);
    await expect(guest.page.locator('html')).toHaveAttribute('dir', locale === 'en' ? 'rtl' : 'ltr');
    await guest.page.goto('/today?join=1');
    await expect(guest.page.getByRole('navigation', { name: other.legalNav })).toBeVisible();
    const robots = await (await guest.page.request.get('/robots.txt')).text();
    for (const path of paths) expect(robots).toContain(`Allow: ${path}$`);
    // The sign-in screen asks who is there and is told nobody, which the browser logs as a 401.
    expect(guest.problems.filter((text) => !text.includes('401'))).toEqual([]);
    await guest.context.close();

    await page.getByRole('button', { name: t.pagesHide }).click();
    await expect(page.getByText(t.pagesHidden)).toBeVisible();
    expect((await page.request.get('/privacy')).status()).toBe(404);

    await page.route('**/api/operator/pages', (route) => route.fulfill({ status: 500, json: {} }));
    await page.reload();
    await expect(page.getByText(t.pagesError)).toBeVisible();
    await page.unroute('**/api/operator/pages');
    await page.getByRole('button', { name: t.retry }).click();
    await expect(page.getByText(t.pagesHidden)).toBeVisible();
    await asOwner('delete from service_pages');
    await context.close();
  });

  test(`PH-W8 · an owner reads which channel Meta ended, and the person who asked follows the request, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.skip(!postgres, 'needs PostgreSQL');
    const { page, context, problems, screen, heading, join, open } = await visitor(browser, info, look);
    const operator = await join('Channel Owner');
    const workspace = await open(`Bicycles ${crypto.randomUUID().slice(0, 6)}`);
    const [integration, channel, code] = [
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID().replaceAll('-', '').slice(0, 20),
    ];
    await asOwner(
      "insert into integrations (workspace_id,id,kind,external_id,status) values ($1,$2,'chatwoot',$3,'disconnected')",
      [workspace, integration, integration],
    );
    await asOwner(
      `insert into channels (workspace_id,id,integration_id,external_id,kind,name,address,archived_at)
       values ($1,$2,$3,'7','whatsapp',$4,'+201000000007',now())`,
      [workspace, channel, integration, 'Shop number'],
    );
    await asOwner("insert into meta_requests (code,kind,digest) values ($1,'deletion',$2)", [
      code,
      createHmac('sha256', 'x').update(code).digest('hex'),
    ]);
    await asOwner(
      `insert into meta_grants (workspace_id,channel_id,account,person,opened_at,ended_at,ended_how,request)
       values ($1,$2,'100200300','400500600',now(),now(),'deletion',$3)`,
      [workspace, channel, code],
    );

    await page.goto('/today');
    const title = fill(t.removalTitle, { channel: 'Shop number' });
    const notice = page.locator('section').filter({ has: page.getByRole('heading', { name: title }) });
    await expect(notice).toContainText(t.removalDeletion);
    await screen('today-removal');
    await notice.getByRole('link', { name: t.removalAgain }).click();
    await heading(t.channelsTitle);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await screen('channels-removal');
    await page.getByRole('button', { name: t.linkMadeRead }).click();
    await expect(page.getByRole('heading', { name: title })).toHaveCount(0);

    await page.goto(`/data-deletion/${code}`);
    await heading(t.requestWaiting);
    await screen('deletion-waiting');
    await asOwner('update meta_grants set person=null,cleared_at=now() where channel_id=$1', [channel]);
    await page.reload();
    await heading(t.requestDone);
    await expect(page.getByText(t.requestStaysChats)).toBeVisible();
    await screen('deletion-done');

    await asOwner('insert into operators (user_id) values ($1)', [operator]);
    await page.goto('/operator/pages');
    const link = page.getByRole('link', { name: `${t.metaAppStatus}: ${code}` });
    await expect(page.getByRole('listitem').filter({ has: link })).toContainText(
      fill(t.metaAppDone, { count: new Intl.NumberFormat(locale).format(1) }),
    );
    await link.click();
    await heading(t.requestDone);
    expect(problems).toEqual([]);
    await context.close();
  });

  test(`PH-W8 · Meta gets an address and a code for a signed request, and the address answers, in ${locale}, ${theme} theme`, async ({
    browser,
    request,
  }, info) => {
    test.skip(postgres, 'the server with an app at Meta runs without PostgreSQL');
    const secret = 'local-only-app-secret';
    const words = Buffer.from(
      JSON.stringify({
        algorithm: 'HMAC-SHA256',
        issued_at: Math.floor(Date.now() / 1000),
        user_id: String(crypto.getRandomValues(new Uint32Array(1))[0] + 1000),
      }),
    ).toString('base64url');
    const seal = createHmac('sha256', secret).update(words).digest('base64url');
    const ask = (signed: string, path = 'data-deletion') =>
      request.post(`${live.origin}/api/meta/${path}`, { form: { signed_request: signed } });
    expect((await ask(`${'A'.repeat(43)}.${words}`)).status()).toBe(401);
    const answer = await ask(`${seal}.${words}`);
    expect(answer.status()).toBe(200);
    const { url, confirmation_code } = await answer.json();
    expect(url).toBe(`${live.origin}/data-deletion/${confirmation_code}`);
    expect((await (await ask(`${seal}.${words}`, 'deauthorize')).json()).status).toBe('received');

    const { page, context, problems, screen, heading } = await visitor(browser, info, look, live.origin);
    await page.goto(url);
    await heading(t.requestNothing);
    await screen('deletion-nothing');
    expect(problems).toEqual([]);

    const token = createHmac('sha256', secret).update('webhook-address-v1').digest('hex').slice(0, 40);
    const verify = (word: string) =>
      request.get(
        `${live.origin}/api/webhooks/meta?hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=${word}`,
      );
    expect((await verify('wrong')).status()).toBe(403);
    expect(await (await verify(token)).text()).toBe('1158201444');
    await context.close();
  });
}
