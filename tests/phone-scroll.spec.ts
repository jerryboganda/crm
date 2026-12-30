import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { shop } from './phone-shop';

/**
 * A finger's swipe through the browser's own touch handling. Setting the scroll position, or a mouse wheel, would
 * hide the fault. A positive `by` moves towards the end of the page.
 */
async function swipe(page: Page, selector: string, by: number) {
  const box = (await page.locator(selector).boundingBox())!;
  const { height } = page.viewportSize()!;
  // The finger stays on the part itself, inside what the screen shows and clear of the bottom bar.
  const top = Math.max(box.y, 0) + 4;
  const bottom = Math.min(box.y + box.height, height - 90) - 4;
  const way = Math.min(Math.abs(by), bottom - top) * Math.sign(by);
  const x = Math.round(box.x + box.width / 2);
  const from = (top + bottom + way) / 2;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] });
  await touch('touchStart', from);
  for (let step = 1; step <= 12; step++) {
    await touch('touchMove', from - (way * step) / 12);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd');
  await cdp.detach();
  // The page keeps gliding for a moment after the finger lifts.
  await page.waitForTimeout(700);
}

const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));
const furthest = (page: Page) =>
  page.evaluate(() => Math.round(document.documentElement.scrollHeight - innerHeight));
const toTop = (page: Page) => page.evaluate(() => scrollTo(0, 0));

/** Swipes until the page stops moving, and says where that was. */
async function swipeToEnd(page: Page, selector: string, by: number) {
  let at = await scrolled(page);
  for (let turn = 0; turn < 40; turn++) {
    await swipe(page, selector, by);
    const now = await scrolled(page);
    if (now === at) return now;
    at = now;
  }
  return at;
}

/**
 * Chrome on Android keeps a swipe inside a part that has `overscroll-behavior` set, even when that part has nothing of
 * its own to scroll. The page behind it then stays where it is.
 */
const traps = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((element) => {
        const { overflowY, overscrollBehaviorY } = getComputedStyle(element);
        if (overflowY === 'visible' || overflowY === 'clip' || overscrollBehaviorY === 'auto') return false;
        // A dialog keeps the page behind it still on purpose.
        if (element.closest('dialog, [popover]')) return false;
        const page = document.documentElement.scrollHeight > innerHeight + 1;
        return page && element.checkVisibility() && element.scrollHeight <= element.clientHeight + 1;
      })
      .map((element) => `${element.tagName}.${element.className}`),
  );

test('M2 · no part of a phone screen holds a swipe it cannot use', async ({ browser }) => {
  test.setTimeout(240_000);
  const at = await shop(browser, 'en');
  const { page } = at;
  // The welcome opens over Today, and this looks at the screen under it.
  await at.post('/api/learning', { action: 'mark', mark: 'welcome' });
  const found: string[] = [];
  const places = [
    // A chat that holds one message, before the next steps fill it.
    `/inbox/${at.chat}`,
    ...['/today', '/inbox', '/customers', `/customers/${at.contact.id}`, '/tasks', '/cases'],
    ...[
      '/sales',
      '/shift',
      '/overview',
      '/overview/team',
      '/review',
      '/learn',
      '/learn/team',
      '/settings',
      '/settings/catalogue',
    ],
    ...['/settings/team', '/settings/connections', '/settings/rates'],
    `filled /inbox/${at.chat}`,
  ];
  for (const entry of places) {
    const place = entry.replace('filled ', '');
    if (entry !== place) {
      await at.say('Yes, we have it in blue.');
      await at.offer('City bike');
    }
    await page.goto(place);
    await expect(page.locator('#main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    // Upright, with a keyboard's worth of height gone, and turned on its side.
    for (const [width, height] of [
      [360, 740],
      [360, 420],
      [740, 360],
    ]) {
      await page.setViewportSize({ width, height });
      for (const trap of await traps(page)) found.push(`${place} at ${width}x${height}: ${trap}`);
    }
    await page.setViewportSize({ width: 360, height: 740 });
  }
  expect(found).toEqual([]);
  await at.close();
});

for (const [locale, t] of [
  ['en', en],
  ['ar', ar],
] as const)
  test(`M1 and M2 · a finger reaches every setting on a phone, in ${locale}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const at = await shop(browser, locale);
    const { page } = at;
    const list = '.settings-list';
    const scrolls = async (where: string) => {
      await toTop(page);
      await swipe(page, list, 300);
      // A phone on its side leaves the finger little room, so any real movement counts. A held swipe moves nothing.
      await expect.poll(() => scrolled(page), `${where}: a swipe moves the list`).toBeGreaterThan(40);
    };
    const openSettings = async () => {
      await page.getByRole('button', { name: t.more }).click();
      await page.locator('#account').getByRole('link', { name: t.settings, exact: true }).click();
      await expect(page).toHaveURL(/\/settings/);
      await expect(page.locator(`${list} a`).first()).toBeVisible();
    };

    await page.goto('/inbox');
    await openSettings();
    await scrolls('first visit');

    // From the first row to the last and back, five times, over rows and the gaps between the groups.
    const links = page.locator(`${list} a`);
    /** On the screen as a whole, above the bottom bar. */
    const clear = async () => {
      const [row, bar] = [(await links.last().boundingBox())!, (await page.locator('.rail').boundingBox())!];
      return row.y >= 0 && row.y + row.height <= bar.y;
    };
    const downToLast = async () => {
      for (let turn = 0; turn < 30 && !(await clear()); turn++) await swipe(page, list, 300);
      expect(await clear(), 'the finger reaches the last setting, clear of the bar').toBe(true);
    };
    for (let round = 0; round < 5; round++) {
      await downToLast();
      expect(await swipeToEnd(page, '#main', -500), 'and the start again').toBeLessThanOrEqual(2);
    }
    await expect(page, 'no swipe opened a page').toHaveURL(/\/settings(#.*)?$/);
    await downToLast();
    // Below the menu stand the person's own preferences, and the finger reaches their end too.
    expect(await swipeToEnd(page, '#main', 500)).toBeGreaterThanOrEqual((await furthest(page)) - 2);
    await swipeToEnd(page, '#main', -500);

    // The first and the last page, and back.
    for (const which of ['first', 'last'] as const) {
      await (which === 'first' ? links.first() : links.last()).click();
      await expect(page.locator('.settings.has-open')).toBeVisible();
      await page.locator('.back-link').click();
      await expect(page.locator(`${list} a`).first()).toBeVisible();
      await scrolls(`back from the ${which} page`);
    }

    await openSettings();
    await scrolls('opened again from More');

    await page.setViewportSize({ width: 740, height: 360 });
    await scrolls('turned on its side');
    await page.setViewportSize({ width: 360, height: 740 });
    await scrolls('turned back');

    await toTop(page);
    await page.getByRole('searchbox').focus();
    await page.getByRole('searchbox').blur();
    await scrolls('after the keyboard closed');
    await at.close();
  });
