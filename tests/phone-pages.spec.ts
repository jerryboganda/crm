import { expect, test, type Locator, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { zoneName } from '../app/ui/clock';
import { whole } from './whole';
import { phone, shop } from './phone-shop';
import { sideways } from './screens';

const languages = [
  ['en', en, 'light'],
  ['ar', ar, 'dark'],
] as const;
const left = async (part: Locator) => (await part.boundingBox())!;

for (const [locale, t, theme] of languages)
  test(`PH-M11 and PH-M14 · no page on a phone has a bare label, a dead end or a value without its meaning, in ${locale}`, async ({
    browser,
  }, info) => {
    test.setTimeout(420_000);
    const at = await shop(browser, locale, theme);
    const { page } = at;
    await at.say('Yes, we have it in blue.');
    await at.offer('City bike');
    await at.post('/api/integrations', { action: 'new-commerce-key', stopOldKey: false });
    const exact = (words: string, within: Page | Locator = page) => within.getByText(words, { exact: true });

    /** Opens a page at the width of a phone, runs the check, and keeps a picture of it at both widths. */
    const visit = async (path: string, check: () => Promise<unknown>) => {
      await page.setViewportSize(phone);
      await page.goto(path);
      await expect(page.locator('h1, h2').first()).toBeVisible();
      await expect(exact(t.loading)).toHaveCount(0);
      await check();
      expect(await sideways(page), path).toEqual([]);
      const nameless = await page
        .locator('main a:visible, main option')
        .evaluateAll((all) =>
          all
            .filter((one) => !one.textContent!.trim() && !one.getAttribute('aria-label'))
            .map((one) => one.outerHTML.slice(0, 120)),
        );
      expect(nameless, `${path} has links or choices without words`).toEqual([]);
      for (const width of [360, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        const file = info.outputPath(`${path.replaceAll('/', '_').slice(1)}-${width}-${locale}.png`);
        await page.screenshot({ path: file, fullPage: true });
      }
    };

    await visit('/today', async () => {
      const row = page.locator('a[href="/inbox?queue=leads"]');
      const { conversations } = await whole(page.request, at.id);
      await expect(row.locator('.queue-count')).toContainText(String(conversations.length));
    });
    await visit('/overview', async () => {
      await expect(exact(t.repWaitHelp)).toBeVisible();
      await expect(page.getByText(zoneName('UTC', locale)).first()).toBeVisible();
    });
    await visit('/overview/team', () => expect(exact(t.repSort)).toBeVisible());
    await visit('/overview/results', async () => {
      await expect(page.locator('td').filter({ hasText: t.targetNotSet }).first()).toBeVisible();
      for (const cell of await page.locator(`td[data-label="${t.targetReached}"]`).all())
        await expect(cell).toBeHidden();
    });
    await visit('/overview/stalled', async () => {});
    await visit(`/customers/${at.contact.id}`, async () => {
      const chat = page.locator(`main a.line[href="/inbox/${at.chat}"]`);
      const [name, said] = [await left(chat.locator('strong')), await left(chat.locator('.small').first())];
      expect(said.y).toBeGreaterThanOrEqual(name.y + name.height);
    });

    await visit('/settings', async () => {
      await expect(page.locator('.settings-title')).toBeInViewport();
      const heading = page.getByRole('heading', { name: t.preferences, exact: true });
      await expect(heading).not.toBeInViewport();
      await page.locator('.settings nav').getByRole('link', { name: t.preferences, exact: true }).click();
      await expect(heading).toBeInViewport({ ratio: 1 });
    });
    await visit('/settings/comments', async () => {
      // Folded cells have no edges to compare.
      await page.locator('summary').filter({ hasText: t.supportShow }).click();
      const cell = page
        .locator('.support-table td')
        .filter({ has: page.locator('code + code') })
        .first();
      const edges = await cell
        .locator('code')
        .evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().left)));
      const right = await cell
        .locator('code')
        .evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().right)));
      expect(new Set(locale === 'ar' ? right : edges).size).toBe(1);
    });
    await visit('/settings/connections', () =>
      expect(page.getByRole('button', { name: t.devCopy, exact: true })).toBeVisible(),
    );
    await visit('/settings/plan', async () => {
      await expect(exact(t.planOpenTitle)).toBeVisible();
      await expect(page.getByRole('button', { name: t.planStartTrial })).toHaveCount(0);
    });
    await visit('/settings/channels', () =>
      expect(page.locator('main .stack.tight a[href="/settings/connections"]')).toBeVisible(),
    );
    await visit('/settings/followups', async () => {
      for (const head of await page.locator('.flow-head').all()) {
        const [title, state] = [await left(head.locator('h2')), await left(head.locator('strong'))];
        expect(state.y, 'the state stands beside the title').toBeLessThan(title.y + title.height);
      }
    });
    await visit('/settings/teams', () => expect(exact(t.teamsNone)).toBeVisible());
    await visit('/settings/shifts', async () => {
      const [box, words] = [
        await left(page.locator('[name=shifts]')),
        await left(page.locator('.toggle:has([name=shifts]) .hint')),
      ];
      expect(box.y + box.height).toBeLessThanOrEqual(words.y + 4);
    });
    await visit('/settings/workspace', () =>
      expect(page.locator('select[name=currency] option[value=EGP]')).toHaveText(
        `EGP · ${new Intl.DisplayNames(locale, { type: 'currency' }).of('EGP')}`,
      ),
    );
    await visit('/settings/catalogue', () => expect(exact(t.notCounted).first()).toBeVisible());
    await visit('/settings/hours', () =>
      expect(page.getByRole('button', { name: t.saveEscalationSettings, exact: true })).toBeVisible(),
    );
    await visit('/settings/alerts', () => expect(exact(t.alertsHelp)).toBeVisible());
    await visit('/settings/rates', () => expect(page.locator('[placeholder="0.79"]')).toHaveCount(0));
    for (const slug of ['answers', 'links', 'developers', 'quality', 'sharing', 'address'])
      await visit(`/settings/${slug}`, async () => {});
    await at.close();
  });
