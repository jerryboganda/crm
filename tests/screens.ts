import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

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

/** Checks overflow at eight widths, then target size, contrast and markup on a phone and a wide screen. */
export async function checkScreen(page: Page, name: string, shot: (file: string) => string) {
  for (const width of [360, 390, 720, 768, 1100, 1280, 1366, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const widest = await page.locator('body').evaluate((body) => body.scrollWidth);
    expect(widest, `${name} overflows at ${width}px`).toBeLessThanOrEqual(width);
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
        const root = document.documentElement;
        if (moving) root.dataset.still = '';
        else root.dataset.still ||= String(performance.now());
        return !moving && performance.now() - Number(root.dataset.still) > 250;
      },
      undefined,
      { polling: 50 },
    );
    await page.evaluate(() => delete document.documentElement.dataset.still);
    // A notice can still be growing into its place. What stays too small fails all the same.
    await expect.poll(() => small(page), `${name} has small targets at ${width}px`).toEqual([]);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      violations.map(
        ({ id, nodes }) =>
          `${name} ${width}: ${id} ${nodes[0].html.slice(0, 160)} ${nodes[0].failureSummary}`,
      ),
    ).toEqual([]);
    await page.screenshot({ path: shot(`${name}-${width}`), fullPage: true, timeout: 30_000 });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}
