import {
  chromium,
  expect,
  test,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import { fakePush, type Shown } from './fake-push';
import { asOwner, holdName } from './people';
import { checkScreen } from './screens';
import { whole } from './whole';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
// The PostgreSQL test server runs no worker, so nothing queued finishes there.
const works = !process.env.CRM_TEST_DATABASE_URL;
const password = 'phone-app-only-password';

// The small headless browser that the other specs use refuses every notification. The whole one shows them.
test.use({ channel: 'chromium' });

let push: Awaited<ReturnType<typeof fakePush>>;
test.beforeAll(async () => {
  push = await fakePush();
});
test.afterAll(() => push.close());
test.afterEach(() => expect(push.faults).toEqual([]));

/**
 * The test browser may not register with its maker's push service, so its address comes from the stand-in. Everything
 * after that is real: the permission, the service worker, the notification it shows and the page it opens.
 */
const addressed = (address: PushSubscriptionJSON) => {
  const place = 'test:push';
  const made = (kept: { key: number[] }) => ({
    endpoint: address.endpoint,
    options: { userVisibleOnly: true, applicationServerKey: Uint8Array.from(kept.key).buffer },
    toJSON: () => address,
    unsubscribe: async () => {
      localStorage.removeItem(place);
      return true;
    },
  });
  Object.assign(PushManager.prototype, {
    subscribe: async (options: PushSubscriptionOptionsInit) => {
      const kept = { key: [...new Uint8Array(options.applicationServerKey as unknown as ArrayBuffer)] };
      localStorage.setItem(place, JSON.stringify(kept));
      return made(kept);
    },
    getSubscription: async () => {
      const kept = localStorage.getItem(place);
      return kept ? made(JSON.parse(kept)) : null;
    },
  });
};
/** Counts how often the browser was asked for permission. */
const counted = () => {
  const asked = window as unknown as { asked: number };
  asked.asked = 0;
  const ask = Notification.requestPermission.bind(Notification);
  Notification.requestPermission = () => {
    asked.asked++;
    return ask();
  };
};
const timesAsked = (page: Page) => page.evaluate(() => (window as unknown as { asked: number }).asked);

type Options = BrowserContextOptions & { locale?: 'en' | 'ar'; theme?: 'light' | 'dark'; origin: string };
async function visitor(browser: Browser, { origin, locale = 'en', theme = 'light', ...options }: Options) {
  const context = await browser.newContext({
    baseURL: origin,
    reducedMotion: 'reduce',
    colorScheme: theme,
    serviceWorkers: 'allow',
    ...options,
  });
  return visiting(context, origin, locale);
}
async function visiting(context: BrowserContext, origin: string, locale: 'en' | 'ar') {
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page = await context.newPage();
  const faults: string[] = [];
  page.on('pageerror', (error) => faults.push(error.message));
  const post = async (path: string, data: object, workspace = '') => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  };
  const email = `phone-${crypto.randomUUID()}@example.test`;
  const signUp = (name: string) => post('/api/auth/sign-up/email', { email, name, password });
  const open = (name: string) =>
    post('/api/workspace', {
      action: 'create',
      name,
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    }).then(({ id }) => id as string);
  return { context, page, faults, post, email, signUp, open };
}
type Visitor = Awaited<ReturnType<typeof visitor>>;
const originOf = (info: { project: { use: { baseURL?: string } } }) =>
  new URL(info.project.use.baseURL!).origin;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const section = (page: Page, name: string) =>
  page.locator('main section').filter({ has: page.getByRole('heading', { name, exact: true }) });

/** Hands a notice to the page's own service worker, the way the browser does when a push arrives. */
async function deliver({ context, page }: Visitor, notice: Shown) {
  const cdp = await context.newCDPSession(page);
  const found = new Promise<string>((resolve) =>
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const [here] = registrations.filter(({ isDeleted }) => !isDeleted);
      if (here) resolve(here.registrationId);
    }),
  );
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.deliverPushMessage', {
    origin: new URL(page.url()).origin,
    registrationId: await found,
    data: JSON.stringify(notice),
  });
  await cdp.detach();
}
const shown = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return ((await registration?.getNotifications()) ?? []).map(({ title, body, tag, lang, dir }) => ({
      title,
      body,
      tag,
      lang,
      dir,
    }));
  });
/** Presses the notification. Answers with the address of a new window, if one had to be opened. */
async function press({ context }: Visitor) {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return worker.evaluate(async () => {
    const scope = self as unknown as EventTarget & {
      registration: ServiceWorkerRegistration;
      clients: { openWindow: (url: string) => Promise<null> };
      NotificationEvent: new (type: string, about: { notification: Notification }) => Event;
    };
    const [notification] = await scope.registration.getNotifications();
    const opened: string[] = [];
    // Only a real finger lets a service worker open a window.
    scope.clients.openWindow = async (url) => {
      opened.push(String(url));
      return null;
    };
    const event = new scope.NotificationEvent('notificationclick', { notification });
    let done: Promise<unknown> = Promise.resolve();
    Object.defineProperty(event, 'waitUntil', { value: (work: Promise<unknown>) => (done = work) });
    scope.dispatchEvent(event);
    await done;
    return opened;
  });
}

test('PH-M4 · the app installs under its own name and in either direction', async ({ browser }, info) => {
  const letGo = await holdName(info);
  const origin = originOf(info);
  const { page, context } = await visitor(browser, { origin });
  for (const [locale, , t] of looks) {
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    await page.goto('/');
    const link = await page.locator('link[rel="manifest"]').getAttribute('href');
    const answer = await page.request.get(link!);
    expect(answer.headers()['content-type']).toContain('application/manifest+json');
    const manifest = await answer.json();
    expect(manifest).toMatchObject({
      id: '/',
      name: t.brand,
      short_name: t.brand,
      lang: locale,
      dir: locale === 'ar' ? 'rtl' : 'ltr',
      start_url: '/today',
      scope: '/',
      display: 'standalone',
    });
    expect(
      manifest.icons.map(({ sizes, purpose }: { sizes: string; purpose: string }) => [sizes, purpose]),
    ).toEqual(
      expect.arrayContaining([
        ['192x192', 'any'],
        ['512x512', 'any'],
        ['512x512', 'maskable'],
      ]),
    );
    const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    for (const [src, sizes] of [
      ...manifest.icons.map((icon: { src: string; sizes: string }) => [icon.src, icon.sizes]),
      [apple, '180x180'],
    ]) {
      const picture = await page.request.get(src);
      expect(picture.headers()['content-type'], src).toBe('image/png');
      const file = await picture.body();
      expect(`${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`, src).toBe(sizes);
    }
    // Chrome reads the same manifest and says what would keep it from being installed.
    const cdp = await context.newCDPSession(page);
    const { errors } = await cdp.send('Page.getAppManifest');
    expect(errors).toEqual([]);
    await cdp.detach();
  }
  await letGo();
  await context.close();
});

test('PH-M4 · the service worker keeps nothing, takes over at once and says when there is no connection', async ({
  browser,
}, info) => {
  const { page, context, signUp, open } = await visitor(browser, { origin: originOf(info) });
  const file = await page.request.get('/sw.js');
  expect(file.headers()['cache-control']).not.toMatch(/immutable|max-age=[1-9]/);
  await signUp('Nour Owner');
  await open('Bicycle shop');
  await page.goto('/today');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.goto('/inbox');
  await expect(page.getByRole('link', { name: en.today }).first()).toBeVisible();
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  await context.setOffline(true);
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'There is no connection' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'لا يوجد اتصال' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('link').click();
  await expect(page.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
  await context.close();
});

for (const [locale, theme, t] of looks) {
  test(`PH-M5 · This device explains each phone and never asks by itself in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const origin = originOf(info);
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
    const makers = {
      iphone:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
      android:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
    };
    const owner = await visitor(browser, { origin, locale, theme });
    await owner.signUp('Nour Owner');
    await owner.open('Bicycle shop');
    const state = await owner.context.storageState();

    // An iPhone gives a page in Safari no notifications at all.
    const iphone = await visitor(browser, {
      origin,
      locale,
      theme,
      ...phone,
      userAgent: makers.iphone,
      storageState: state,
    });
    await iphone.page.addInitScript(() => {
      Reflect.deleteProperty(window, 'PushManager');
      Reflect.deleteProperty(window, 'Notification');
    });
    await iphone.page.goto('/settings');
    await iphone.page.getByRole('link', { name: t.thisDevice, exact: true }).click();
    await expect(iphone.page.getByText(t.deviceNeedsHome, { exact: true })).toBeVisible();
    await expect(button(iphone.page, t.deviceTurnOn)).toHaveCount(0);
    await expect(section(iphone.page, t.installTitle).getByRole('listitem')).toHaveText([
      t.installShare,
      t.installAddHome,
      t.installAdd,
    ]);
    await checkScreen(iphone.page, 'device-iphone', shot);

    // An Android phone offers to install the app, or shows where its browser keeps that.
    const android = await visitor(browser, {
      origin,
      locale,
      theme,
      ...phone,
      userAgent: makers.android,
      storageState: state,
    });
    await android.page.addInitScript(counted);
    await android.page.goto('/settings/device');
    const install = section(android.page, t.installTitle);
    await expect(install.getByRole('listitem')).toHaveText([
      t.installDots,
      t.installAddAndroid,
      t.installOpen,
    ]);
    await android.page.evaluate(() => {
      const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => {
          document.documentElement.dataset.offered = 'yes';
          return { outcome: 'dismissed' };
        },
      });
      window.dispatchEvent(offer);
    });
    await install.getByRole('button', { name: t.installNow, exact: true }).click();
    await expect(android.page.locator('html')).toHaveAttribute('data-offered', 'yes');
    await expect(install.getByRole('listitem')).toHaveCount(3);
    expect(await timesAsked(android.page)).toBe(0);

    // Somebody who said no has to change that in the browser. The page says where, and Today still says it.
    const blocked = await visitor(browser, { origin, locale, theme, storageState: state });
    await blocked.page.addInitScript(() =>
      Object.defineProperty(Notification, 'permission', { get: () => 'denied' }),
    );
    await blocked.page.goto('/today');
    await expect(blocked.page.getByText(t.deviceBlocked)).toBeVisible();
    await blocked.page.getByRole('main').getByRole('link', { name: t.thisDevice, exact: true }).click();
    await expect(section(blocked.page, t.deviceNotices).getByRole('listitem')).toHaveText([
      t.allowAddress,
      t.allowPermit,
      t.allowReturn,
    ]);
    await expect(blocked.page.getByText(t.deviceInside, { exact: true })).toBeVisible();
    await checkScreen(blocked.page, 'device-blocked', shot);

    // Safari on a Mac keeps this in its settings, and an installed app has no address to press beside.
    const mac = await visitor(browser, {
      origin,
      locale,
      theme,
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
      storageState: state,
    });
    const installed = await visitor(browser, { origin, locale, theme, storageState: state });
    await installed.page.addInitScript(() => {
      const ask = window.matchMedia.bind(window);
      window.matchMedia = (query) =>
        query === '(display-mode: standalone)'
          ? Object.defineProperty(ask(query), 'matches', { value: true })
          : ask(query);
    });
    for (const [{ page }, steps] of [
      [mac, [t.allowSafari, t.allowSafariSite, t.allowReturn]],
      [installed, [t.allowMenu, t.allowPermit, t.allowReturn]],
    ] as const) {
      await page.addInitScript(() =>
        Object.defineProperty(Notification, 'permission', { get: () => 'denied' }),
      );
      await page.goto('/settings/device');
      await expect(section(page, t.deviceNotices).getByRole('listitem')).toHaveText([...steps]);
    }
    await expect(installed.page.getByText(t.installDone, { exact: true })).toBeVisible();

    for (const { context, faults } of [owner, iphone, android, blocked, mac, installed]) {
      expect(faults).toEqual([]);
      await context.close();
    }
  });

  test(`PH-M6 · a person turns a device on, chooses, removes it and signs out in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const origin = originOf(info);
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const owner = await visitor(browser, { origin, locale, theme });
    const { page, context } = owner;
    await context.grantPermissions(['notifications'], { origin });
    await page.addInitScript(addressed, push.phone(`owner ${locale}`));
    await page.addInitScript(counted);
    await owner.signUp('Nour Owner');
    await owner.open('Bicycle shop');
    const devices = async () => (await page.request.get('/api/devices')).json();

    await page.goto('/today');
    await expect(page.getByText(t.deviceOff)).toBeVisible();
    await checkScreen(page, 'today-silent', shot);
    await page.getByRole('main').getByRole('link', { name: t.thisDevice, exact: true }).click();
    const mine = section(page, t.yourDevices);
    await expect(mine.getByText(t.yourDevicesNone, { exact: true })).toBeVisible();
    // Even a browser that would say yes is not asked before the press.
    expect(await timesAsked(page)).toBe(0);
    expect((await devices()).devices).toEqual([]);
    await button(page, t.deviceTurnOn).click();
    await expect(page.getByText(t.deviceOn, { exact: true })).toBeVisible();
    await expect(mine.getByRole('listitem')).toHaveCount(1);
    await expect(mine.getByRole('listitem')).toContainText(t.thisDevice);
    expect((await devices()).devices).toMatchObject([{ current: true }]);
    await checkScreen(page, 'device-on', shot);

    // What to hear about and when is kept for the person, on every device.
    await page.getByLabel(t.pushSales, { exact: true }).uncheck();
    await page.getByLabel(t.quietHours, { exact: true }).check();
    await page.getByLabel(t.quietStart, { exact: true }).fill('21:30');
    await page.getByLabel(t.quietEnd, { exact: true }).fill('06:45');
    await checkScreen(page, 'device-quiet', shot);
    await button(page, t.saveChoices).click();
    await expect(page.locator('.toast').getByText(t.saved, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(t.pushSales, { exact: true })).not.toBeChecked();
    await expect(page.getByLabel(t.pushMessages, { exact: true })).toBeChecked();
    await expect(page.getByLabel(t.quietStart, { exact: true })).toHaveValue('21:30');
    expect((await devices()).choices).toMatchObject({
      muted: ['sales'],
      quiet: { from: '21:30', until: '06:45' },
    });

    // The owner alone decides whether a locked screen may show a customer.
    await expect(page.getByText(t.deviceSays, { exact: true })).toBeVisible();
    await page.goto('/settings/workspace');
    await expect(page.getByLabel(t.namesOn, { exact: true })).not.toBeChecked();
    await page.getByLabel(t.namesOn, { exact: true }).click();
    await expect(page.getByLabel(t.namesOn, { exact: true })).toBeChecked();
    await checkScreen(page, 'names-in-notices', shot);
    await page.goto('/settings/device');
    await expect(page.getByText(t.deviceSaysNames, { exact: true })).toBeVisible();

    // Ended somewhere else, the browser gives its address up and says so.
    const [{ id }] = (await devices()).devices;
    await owner.post('/api/devices', { action: 'remove', device: id });
    await page.reload();
    await expect(page.getByText(t.deviceOff, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('test:push'))).toBeNull();

    await button(page, t.deviceTurnOn).click();
    await expect(page.getByText(t.deviceOn, { exact: true })).toBeVisible();
    await mine.getByRole('button', { name: /./ }).click();
    await expect(page.getByText(t.deviceOff, { exact: true })).toBeVisible();
    expect((await devices()).devices).toEqual([]);

    // The browser may have dropped its address by itself. Its line can still be taken away.
    await button(page, t.deviceTurnOn).click();
    await expect(page.getByText(t.deviceOn, { exact: true })).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('test:push'));
    await page.reload();
    await expect(page.getByText(t.deviceOff, { exact: true })).toBeVisible();
    await expect(mine.getByRole('listitem')).toContainText(t.thisDevice);
    await mine.getByRole('button', { name: /./ }).click();
    await expect(mine.getByText(t.yourDevicesNone, { exact: true })).toBeVisible();

    // Signing out leaves nothing behind for the next person at this browser.
    await button(page, t.deviceTurnOn).click();
    await expect(page.getByText(t.deviceOn, { exact: true })).toBeVisible();
    await page.locator('.rail-account').click();
    await button(page, t.signOut).click();
    await expect(page.getByLabel(t.email, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('test:push'))).toBeNull();
    await owner.post('/api/auth/sign-in/email', { email: owner.email, password });
    expect((await devices()).devices).toEqual([]);
    expect(owner.faults).toEqual([]);
    await context.close();
  });
}

test('PH-M6 · quiet hours say which time zone they follow, and need two different times', async ({
  browser,
}, info) => {
  const origin = originOf(info);
  for (const [locale, theme, t] of looks) {
    const owner = await visitor(browser, { origin, locale, theme, timezoneId: 'Africa/Cairo' });
    const { page } = owner;
    await owner.signUp('Nour Owner');
    await owner.open('Bicycle shop');
    const quiet = { from: '22:00', until: '07:00', timeZone: 'Asia/Tokyo' };
    await owner.post('/api/devices', { action: 'choose', muted: [], quiet });
    await page.goto('/settings/device');
    // They were chosen on another device, far away. Until this one saves, that zone counts.
    const zone = page.getByText(fill(t.quietZone, { zone: 'Asia/Tokyo' }));
    await expect(zone).toBeVisible();
    const moves = page.getByText(fill(t.quietZoneMoves, { zone: 'Africa/Cairo' }));
    await expect(moves).toBeVisible();
    await checkScreen(page, 'device-zone', (file) => info.outputPath(`${file}-${locale}.png`));
    await page.getByLabel(t.quietEnd, { exact: true }).fill('22:00');
    await button(page, t.saveChoices).click();
    await expect(page.locator('.toast').getByText(t.quietSame, { exact: true })).toBeVisible();
    await page.getByLabel(t.quietEnd, { exact: true }).fill('06:00');
    await button(page, t.saveChoices).click();
    await expect(page.locator('.toast').getByText(t.saved, { exact: true })).toBeVisible();
    await expect(page.getByText(fill(t.quietZone, { zone: 'Africa/Cairo' }))).toBeVisible();
    await expect(moves).toHaveCount(0);
    const { choices } = await (await page.request.get('/api/devices')).json();
    expect(choices.quiet).toEqual({ from: '22:00', until: '06:00', timeZone: 'Africa/Cairo' });
    expect(owner.faults).toEqual([]);
    await owner.context.close();
  }
});

for (const [locale, theme, t] of looks)
  test(`PH-M6 · an operator without a business turns a phone on in the service console in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.skip(!process.env.CRM_TEST_OWNER_URL, 'Only the database owner can appoint an operator');
    test.setTimeout(90_000);
    const origin = originOf(info);
    const staff = await visitor(browser, { origin, locale, theme });
    const { page, context } = staff;
    await context.grantPermissions(['notifications'], { origin });
    await page.addInitScript(addressed, push.phone(`console ${locale}`));
    await staff.signUp('Sam Support');
    const devices = async () => (await page.request.get('/api/devices')).json();
    await asOwner('insert into operators (user_id) select id from "user" where email=$1', [staff.email]);
    // Chosen while this person still worked in a business. What is not shown here stays as it was.
    await staff.post('/api/devices', { action: 'choose', muted: ['messages'], quiet: null });
    await page.goto('/operator');
    await page.getByRole('link', { name: t.thisDevice, exact: true }).click();
    await expect(page.getByRole('heading', { name: t.thisDevice, exact: true })).toBeVisible();
    await button(page, t.deviceTurnOn).click();
    await expect(page.getByText(t.deviceOn, { exact: true })).toBeVisible();
    expect((await devices()).devices).toMatchObject([{ current: true }]);
    // Only trouble reaches someone who answers no chats, so only that can be chosen.
    await expect(page.getByLabel(t.pushTrouble, { exact: true })).toBeChecked();
    await expect(page.getByLabel(t.pushMessages, { exact: true })).toHaveCount(0);
    await checkScreen(page, 'console-device', (file) => info.outputPath(`${file}-${locale}.png`));
    await page.getByLabel(t.pushTrouble, { exact: true }).uncheck();
    await button(page, t.saveChoices).click();
    await expect(page.locator('.toast').getByText(t.saved, { exact: true })).toBeVisible();
    expect((await devices()).choices.muted.toSorted()).toEqual(['messages', 'trouble']);
    // Signing out here leaves nothing for the next person either.
    await button(page, t.signOut).click();
    await expect(page.getByLabel(t.email, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('test:push'))).toBeNull();
    expect(staff.faults).toEqual([]);
    await context.close();
  });

test('PH-M1 · whoever works in two businesses comes back to the one that was open', async ({
  browser,
}, info) => {
  const owner = await visitor(browser, { origin: originOf(info) });
  const { page } = owner;
  await owner.signUp('Nour Owner');
  const shop = await owner.open('Bicycle shop');
  const school = await owner.open('Language school');
  const picker = page.locator('#rail-workspace');
  await page.goto('/today');
  for (const business of [school, shop]) {
    await picker.selectOption(business);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('crm:active'))).toBe(business);
    for (const path of ['/today', '/settings/device']) {
      await page.goto(path);
      await expect(picker).toHaveValue(business);
    }
  }
  await owner.context.close();
});

test('PH-M1 · a tap opens the right business and chat, from another business, signed out and with the app closed', async ({
  browser,
}, info) => {
  test.skip(!works, 'This server runs no worker');
  test.setTimeout(180_000);
  const origin = originOf(info);
  const owner = await visitor(browser, { origin });
  await owner.signUp('Nour Owner');
  const shop = await owner.open('Bicycle shop');
  const conversation = (await whole(owner.page.request, shop)).conversations[0];
  const agent = await visitor(browser, { origin, locale: 'ar' });
  const { page, context } = agent;
  await context.grantPermissions(['notifications'], { origin });
  await page.addInitScript(addressed, push.phone('agent'));
  await agent.signUp('Rana One');
  const { url } = await owner.post(
    '/api/workspace',
    { action: 'invite', email: agent.email, role: 'agent' },
    shop,
  );
  const token = new URL(url).hash.split('.')[1];
  await agent.post('/api/workspace', { action: 'join', token }, shop);
  const school = await agent.open('Language school');

  await page.goto(`/settings/device?workspace=${school}`);
  await button(page, ar.deviceTurnOn).click();
  await expect(page.getByText(ar.deviceOn, { exact: true })).toBeVisible();
  const { viewer } = await whole(page.request, shop);
  const give = async () => {
    for (const member of [null, viewer])
      await owner.post(
        '/api/workspace',
        { action: 'assign', conversation: conversation.id, member, note: 'Passing it on' },
        shop,
      );
  };
  await give();
  await expect.poll(() => push.on('agent').length, { timeout: 30_000 }).toBeGreaterThan(0);
  const notice = push.on('agent').at(-1)!;
  // The words follow the language of the phone. The business is named and the customer is not.
  expect(notice).toMatchObject({ body: 'Bicycle shop', title: ar.noticeAssigned, lang: 'ar', dir: 'rtl' });
  expect(JSON.stringify(notice)).not.toContain(conversation.name);

  const [first] = (await whole(owner.page.request, shop)).messages;
  const withMessage = { ...notice, url: `${notice.url}&message=${first.id}` };
  const main = page.getByRole('main');
  const arrived = async () => {
    await expect(main.getByRole('heading', { name: conversation.name })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/inbox/${conversation.id}`);
    await expect(page.locator('.timeline').getByText(first.text, { exact: true })).toBeVisible();
    // What the address said is done, so going back or reloading does not move the person again.
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await expect(page.locator('#rail-workspace')).toHaveValue(shop);
  };

  // The language school is open.
  await expect(page.locator('#rail-workspace')).toHaveValue(school);
  await deliver(agent, withMessage);
  await expect.poll(() => shown(page)).toMatchObject([{ body: 'Bicycle shop', lang: 'ar', dir: 'rtl' }]);
  // It changes page inside the open app, so nothing that was being written is lost.
  await page.evaluate(() => (document.documentElement.dataset.same = 'page'));
  expect(await press(agent)).toEqual([]);
  await arrived();
  await expect(page.locator('html')).toHaveAttribute('data-same', 'page');

  // The app takes a notification away once nothing in its chat is unread, so each one here comes with new work.
  const told = async () => {
    await page.goto(`/today?workspace=${shop}`);
    await expect(page.locator('#rail-workspace')).toHaveValue(shop);
    await give();
    await expect(page).toHaveTitle(/^\(1\) /);
    await deliver(agent, withMessage);
    await expect.poll(async () => (await shown(page)).length).toBe(1);
  };

  // Opening the chat in the app takes its notification away.
  await told();
  await page.goto(`/inbox/${conversation.id}`);
  await expect.poll(() => shown(page)).toEqual([]);

  // Signed out, it waits behind the sign-in.
  await told();
  await page.evaluate(() =>
    fetch('/api/auth/sign-out', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );
  await page.reload();
  await expect(page.getByLabel(ar.email, { exact: true })).toBeVisible();
  expect(await press(agent)).toEqual([]);
  await page.getByLabel(ar.email, { exact: true }).fill(agent.email);
  await page.getByLabel(ar.password, { exact: true }).fill(password);
  await button(page, ar.signIn).click();
  await arrived();

  // Closed, it opens a window at the same place. The customer's own page is never taken over.
  await told();
  await page.goto('/pay/none');
  const [opened] = await press(agent);
  expect(opened).toBe(new URL(withMessage.url, origin).href);
  await page.goto(opened);
  await arrived();

  // A link to a business this person does not work in says so, and changes nothing.
  const elsewhere = await owner.open('Violet books');
  await page.goto(`/inbox/${conversation.id}?workspace=${elsewhere}`);
  await expect(page.locator('.toast').getByText(ar.otherBusiness, { exact: true })).toBeVisible();
  await expect(page.locator('#rail-workspace')).toHaveValue(shop);
  await expect(page).toHaveURL(/\/today$/);

  expect(agent.faults).toEqual([]);
  await owner.context.close();
  await context.close();
});

test('PH-M7 · without notifications the app says so, and its title counts what waits', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const letGo = await holdName(info);
  const origin = originOf(info);
  const owner = await visitor(browser, { origin });
  await owner.signUp('Nour Owner');
  const shop = await owner.open('Bicycle shop');
  const [{ id: conversation, name }] = (await whole(owner.page.request, shop)).conversations;
  const agent = await visitor(browser, { origin });
  const { page } = agent;
  await agent.signUp('Rana One');
  const { url } = await owner.post(
    '/api/workspace',
    { action: 'invite', email: agent.email, role: 'agent' },
    shop,
  );
  await agent.post('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, shop);
  await agent.post('/api/learning', { action: 'mark', mark: 'welcome' }, shop);
  const { viewer } = await whole(page.request, shop);
  const give = async () => {
    await owner.post(
      '/api/workspace',
      { action: 'assign', conversation, member: null, note: 'Passing it on' },
      shop,
    );
    await owner.post(
      '/api/workspace',
      { action: 'assign', conversation, member: viewer, note: 'Passing it on' },
      shop,
    );
  };
  const mention = async (text: string) => {
    const record = await owner.page.request.get(`/api/conversations/${conversation}`, {
      headers: { 'x-workspace': shop },
    });
    await owner.post(
      '/api/workspace',
      {
        action: 'reply',
        conversation,
        text,
        private: true,
        mentions: [viewer],
        lastMessage: (await record.json()).latest,
        request: crypto.randomUUID(),
      },
      shop,
    );
  };

  await page.goto('/today');
  await expect(page.getByText(en.deviceOff)).toBeVisible();
  await expect(page).toHaveTitle(`${en.today} · ${en.brand}`);
  await give();
  await expect(page).toHaveTitle(`(1) ${en.today} · ${en.brand}`);
  const waiting = page.getByRole('region', { name: en.alerts });
  await expect(waiting).toContainText(name);
  await mention('The red one is back in stock.');
  await expect(page).toHaveTitle(`(2) ${en.today} · ${en.brand}`);
  await expect(waiting.getByRole('listitem')).toHaveCount(2);

  // Another page has another title and the same number.
  await page.getByRole('link', { name: en.settings, exact: true }).first().click();
  await expect(page).toHaveTitle(`(2) ${en.preferences} · ${en.brand}`);
  // What is read counts no more.
  await page.goto(`/inbox/${conversation}`);
  await expect.poll(async () => (await whole(page.request, shop)).notices).toEqual([]);
  await expect(page).toHaveTitle(`${name} · ${en.brand}`);

  // Behind another tab nothing loads, and the number still goes up, for this chat as well. A load that was already on
  // its way when the tab was left takes nothing off the number, and reads nothing for a person who is not looking.
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(
    (url) => url.pathname === '/api/workspace',
    async (route) => {
      if (route.request().method() === 'GET') await held;
      await route.continue();
    },
  );
  const asked = page.waitForRequest(
    (request) => request.method() === 'GET' && new URL(request.url()).pathname === '/api/workspace',
  );
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await asked;
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await mention('Could you call them today?');
  await expect(page).toHaveTitle(/^\(1\) /);
  const late = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/workspace',
  );
  release();
  await (await late).finished();
  await page.waitForTimeout(1500);
  await expect(page).toHaveTitle(/^\(1\) /);
  expect((await whole(page.request, shop)).notices).toHaveLength(1);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page).toHaveTitle(`${name} · ${en.brand}`);
  expect(agent.faults).toEqual([]);
  await letGo();
  await owner.context.close();
  await agent.context.close();
});

test('PH-M6 · a server without keys says plainly that it has no notifications yet', async ({ browser }) => {
  test.skip(!works, 'Only one server runs beside a database server');
  const owner = await visitor(browser, { origin: live.origin });
  await owner.signUp('Nour Owner');
  await owner.open('Bicycle shop');
  await owner.page.goto('/settings/device');
  await expect(owner.page.getByText(en.deviceNoServer, { exact: true })).toBeVisible();
  await expect(owner.page.getByText(en.deviceInside, { exact: true })).toBeVisible();
  await expect(button(owner.page, en.deviceTurnOn)).toHaveCount(0);
  await expect(section(owner.page, en.installTitleDesktop)).toBeVisible();
  await owner.page.goto('/today');
  await expect(owner.page.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
  await expect(owner.page.getByText(en.deviceOff)).toHaveCount(0);
  await owner.context.close();
});

/** Goes through the push service of the browser's own maker, so it runs only when somebody asks for it. */
test('PH-M6 · a real push service brings a notice to a real browser', async ({ browser }, info) => {
  test.skip(
    !process.env.CRM_TEST_REAL_PUSH || !works,
    'Set CRM_TEST_REAL_PUSH=1 to reach a real push service',
  );
  test.setTimeout(120_000);
  const origin = originOf(info);
  const owner = await visitor(browser, { origin });
  await owner.signUp('Nour Owner');
  const shop = await owner.open('Bicycle shop');
  const [{ id: conversation }] = (await whole(owner.page.request, shop)).conversations;
  // A private window may not register, so this person keeps a profile.
  const profile = await chromium.launchPersistentContext(info.outputPath('profile'), {
    channel: 'chromium',
    baseURL: origin,
    serviceWorkers: 'allow',
  });
  const agent = await visiting(profile, origin, 'en');
  const { page } = agent;
  await profile.grantPermissions(['notifications'], { origin });
  await agent.signUp('Rana One');
  const { url } = await owner.post(
    '/api/workspace',
    { action: 'invite', email: agent.email, role: 'agent' },
    shop,
  );
  await agent.post('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, shop);
  const { viewer } = await whole(page.request, shop);
  await page.goto('/settings/device');
  await button(page, en.deviceTurnOn).click();
  await expect(page.getByText(en.deviceOn, { exact: true })).toBeVisible({ timeout: 30_000 });
  await owner.post(
    '/api/workspace',
    { action: 'assign', conversation, member: null, note: 'Passing it on' },
    shop,
  );
  await owner.post(
    '/api/workspace',
    { action: 'assign', conversation, member: viewer, note: 'Passing it on' },
    shop,
  );
  await expect
    .poll(() => shown(page), { timeout: 60_000 })
    .toMatchObject([{ title: en.noticeAssigned, body: 'Bicycle shop', tag: conversation }]);
  await button(page, en.deviceTurnOff).click();
  await expect(page.getByText(en.deviceOff, { exact: true })).toBeVisible();
  await profile.close();
  await owner.context.close();
});
