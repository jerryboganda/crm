import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { contentOf } from '../app/ui/learn/content';
import { conditions, type Learner, type Lesson, lessons } from '../src/learning/catalogue';
import { sideways } from './screens';

test.use({ actionTimeout: 10_000 });
test.describe.configure({ mode: 'parallel' });
const password = 'learning-every-only-password';
const parts = 9;

/** The role that the page is told, so that one account can open the lessons of everybody. The server is not asked. */
const roles: Partial<Record<Learner, object>> = {
  visitor: { role: 'support' },
  finance: { role: 'finance' },
  agent: { role: 'agent', scope: 'own' },
  lead: { role: 'manager', scope: 'teams' },
  manager: { role: 'manager' },
  admin: { deputy: true },
};

/** What of the drawn screen cannot be read: a light outside it, or a part that is wider than it. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const stage = document.querySelector('.lesson-stage')!;
    const { left, right, top, bottom } = stage.getBoundingClientRect();
    const ring = stage.querySelector('.stage-ring')?.getBoundingClientRect();
    if (!ring) return 'nothing is lit';
    if (Math.min(ring.width, ring.height) < 8 || ring.bottom > bottom + 4 || ring.top < top - 4)
      return 'the light is cut off';
    const wide = [...stage.querySelectorAll('.stage-body *')].find((one) => {
      const box = one.getBoundingClientRect();
      return box.width > 1 && (box.right > right + 1 || box.left < left - 1);
    });
    return wide ? `${wide.className || wide.tagName} is wider than the stage` : '';
  });

for (const [locale, theme, size, t] of [
  ['en', 'light', { width: 1180, height: 800 }, en],
  ['ar', 'dark', { width: 360, height: 780 }, ar],
] as const)
  for (let part = 0; part < parts; part++)
    test(`LEARN-28 · every lesson can be watched and done in ${locale}, ${theme} theme, part ${part + 1}`, async ({
      browser,
    }, info) => {
      test.setTimeout(420_000);
      const origin = new URL(info.project.use.baseURL!).origin;
      const context = await browser.newContext({
        ...{ baseURL: origin, viewport: size, colorScheme: theme, reducedMotion: 'reduce' },
      });
      await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
      const page = await context.newPage();
      const post = async (path: string, data: object) => {
        const answer = await page.request.post(path, { headers: { origin }, data });
        expect(answer.ok(), await answer.text()).toBeTruthy();
      };
      const email = `every-${crypto.randomUUID()}@example.test`;
      await post('/api/auth/sign-up/email', { email, name: 'Every Lesson', password });
      const about = { name: 'Every Store', locale, currency: 'EUR', timeZone: 'UTC', template: 'retail' };
      await post('/api/workspace', { action: 'create', ...about });

      let learner: Learner = 'owner';
      const wrong: string[] = [];
      let now = '';
      page.on('pageerror', (error) => wrong.push(`${now}: ${error.message}`));
      page.on('console', (message) => message.type() === 'error' && wrong.push(`${now}: ${message.text()}`));
      await page.route('**/api/workspace*', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const answer = await route.fetch({ timeout: 30_000 });
        const body = await answer.json();
        Object.assign(body.active, roles[learner]);
        body.learning = { done: [], known: null, suggested: [], on: [...conditions] };
        await route.fulfill({ response: answer, json: body });
      });
      const saved: string[] = [];
      await page.route(/\/api\/(operator\/)?learning$/, (route) => {
        if (route.request().method() === 'POST') saved.push(route.request().postDataJSON().lesson);
        return route.fulfill({ json: { done: [] } });
      });

      for (const lesson of (lessons as readonly Lesson[]).filter((_, index) => index % parts === part)) {
        const { id, chapter } = lesson;
        now = id;
        learner = lesson.for[0];
        const { scenes, practice, check } = await contentOf(chapter, id);
        await test.step(id, async () => {
          const readable = async (where: string) => {
            const { violations } = await new AxeBuilder({ page })
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
              .disableRules(['target-size'])
              .analyze();
            for (const { id: rule, nodes } of violations)
              wrong.push(`${id} ${where}: ${rule} ${nodes[0].html.slice(0, 140)}`);
            for (const one of await sideways(page)) wrong.push(`${id} ${where} scrolls sideways: ${one}`);
          };
          const next = page.getByRole('button', { name: t.learnNext, exact: true });
          const stage = page.locator('.lesson-stage');
          await page.goto(`${learner === 'operator' ? '/operator' : ''}/learn/${id}`);
          await expect(page.locator('.player-say')).toBeVisible({ timeout: 30_000 });
          for (const [index] of scenes.entries()) {
            await expect
              .poll(() => cutOff(page), { timeout: 2500 })
              .toBe('')
              .catch(async () => wrong.push(`${id} scene ${index + 1}: ${await cutOff(page)}`));
            if (index === 0) await readable('scene 1');
            await next.click();
          }
          await readable('practice');
          for (const { press, into, writes } of practice.tasks) {
            if (into || writes)
              await stage
                .locator('textarea, input')
                .first()
                .fill(locale === 'ar' ? 'كلمات' : 'Words');
            const control = stage.locator(`[data-spot="${press}"]`).filter({ visible: true }).first();
            // On a phone the list of the menu is folded.
            const side = stage.locator('[data-spot="side"]').first();
            if (!(await control.count()) && (await side.count())) await side.click();
            await control.click();
          }
          await next.click();
          if (check) {
            const answers = page.locator('.player-answers > button');
            await readable('question');
            await answers.nth(check.answers.findIndex(({ right }) => right)).click();
            await next.click();
          }
          await expect(page.getByRole('heading', { name: t.learnEnd })).toBeFocused();
          // Whoever visits to help has no progress of their own.
          if (learner === 'visitor') expect(saved).not.toContain(id);
          else expect(saved.at(-1)).toBe(id);
        });
      }
      // An answer that is still on its way would fail whichever test runs next.
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      expect(wrong).toEqual([]);
    });
