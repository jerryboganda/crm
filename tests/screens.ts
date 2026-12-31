import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

async function small(page: Page) {
  return page
    .locator(
      'button:visible, summary:visible, select:visible, nav a:visible, a.button:visible, a.line:visible, a.setup-prompt:visible',
    )
    .evaluateAll((items) =>
      items
        .filter((item) => item.getBoundingClientRect().height < 44)
        .map((item) => `${item.tagName} ${item.textContent}`.slice(0, 60)),
    );
}

/** What a finger has to push sideways to see all of it, the page itself included. */
export const sideways = (page: Page) =>
  page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll<HTMLElement>('body, body *')]
      .filter((element) => {
        if (element.scrollWidth <= element.clientWidth + 1) return false;
        if (element === document.documentElement) return true;
        return element.checkVisibility() && /auto|scroll/.test(getComputedStyle(element).overflowX);
      })
      .map(
        (element) => `${element.tagName}.${element.className} ${element.scrollWidth}>${element.clientWidth}`,
      ),
  );

/** The innermost parts that reach past the edge of the window, named for whoever has to repair them. */
const beyond = (page: Page) =>
  page.evaluate(() => {
    const out = [...document.querySelectorAll<HTMLElement>('body *')].filter((element) => {
      const { left, right, width } = element.getBoundingClientRect();
      return width > 0 && (right > document.documentElement.clientWidth + 1 || left < -1);
    });
    return out
      .filter((element) => !out.some((other) => other !== element && element.contains(other)))
      .slice(0, 5)
      .map((element) => `${element.parentElement?.className} > ${element.tagName}.${element.className}`)
      .join(' | ');
  });

/** A part under a bar that stays in place is no fault, as long as it comes clear once the page is scrolled. */
async function staysCovered(page: Page, selector: string) {
  await page.locator(selector).evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const { violations } = await new AxeBuilder({ page }).include(selector).withRules('target-size').analyze();
  return violations.length > 0;
}

/**
 * A picture of one part. For a part taller than the window the browser makes the window one pixel wide for a moment,
 * and the page then changes to its narrow layout and closes open forms. So the window is made tall enough first.
 */
export async function shotOf(part: Locator, path: string) {
  const page = part.page();
  const size = page.viewportSize()!;
  const { height } = (await part.boundingBox())!;
  // On a phone the narrow layout is there already, and a window that gets lower again looks like an open keyboard.
  if (size.width >= 720 && height + 200 > size.height)
    await page.setViewportSize({ width: size.width, height: Math.ceil(height) + 200 });
  await part.screenshot({ path });
  await page.setViewportSize(size);
}

/** Checks overflow at eight widths, then target size, contrast and markup on a phone and a wide screen. */
export async function checkScreen(page: Page, name: string, shot: (file: string) => string) {
  for (const width of [360, 390, 720, 768, 1100, 1280, 1366, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const widest = await page.locator('body').evaluate((body) => body.scrollWidth);
    const out = widest > width ? await beyond(page) : '';
    expect(widest, `${name} overflows at ${width}px ${out}`).toBeLessThanOrEqual(width);
    if (width === 360) expect(await sideways(page), `${name} scrolls sideways at 360px`).toEqual([]);
    if (width !== 390 && width !== 1440) continue;
    // Colours are measured once fades have finished and stayed finished. The title streams in after the page,
    // and a change of language replaces it.
    await page.waitForFunction(
      () => {
        const moving =
          !document.title ||
          document
            .getAnimations()
            .some(
              ({ playState, effect }) =>
                playState === 'running' && effect?.getComputedTiming().iterations !== Infinity,
            );
        // Not a mark on the page: React compares the page with what the server sent and would report it.
        const held = window as { stillSince?: number };
        if (moving) held.stillSince = undefined;
        else held.stillSince ??= performance.now();
        return !moving && performance.now() - held.stillSince! > 250;
      },
      undefined,
      { polling: 50 },
    );
    await page.evaluate(() => delete (window as { stillSince?: number }).stillSince);
    // A notice can still be growing into its place. What stays too small fails all the same.
    await expect.poll(() => small(page), `${name} has small targets at ${width}px`).toEqual([]);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    for (const violation of violations.filter(({ id }) => id === 'target-size')) {
      const place = await page.evaluate(() => scrollY);
      const still = [];
      for (const node of violation.nodes)
        if (node.target.length > 1 || (await staysCovered(page, String(node.target[0])))) still.push(node);
      violation.nodes = still;
      await page.evaluate((top) => scrollTo(0, top), place);
    }
    expect(
      violations
        .filter(({ nodes }) => nodes.length)
        .map(
          ({ id, nodes }) =>
            `${name} ${width}: ${id} ${nodes[0].html.slice(0, 160)} ${nodes[0].failureSummary}`,
        ),
    ).toEqual([]);
    await page.screenshot({ path: shot(`${name}-${width}`), fullPage: true, timeout: 30_000 });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => innerWidth === 1280);
}

/** Closes the sign-in pop-up about the authenticator whenever it is in the way, for a test about something else. */
export const notNow = (page: import('@playwright/test').Page) =>
  page.addLocatorHandler(page.locator('dialog.authenticator-ask'), (box) =>
    box.locator('button.quiet').click(),
  );
