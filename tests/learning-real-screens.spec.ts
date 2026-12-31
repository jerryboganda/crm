import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { contentOf } from '../app/ui/learn/content';
import { type Lesson, lessonsFor, type Member } from '../src/learning/catalogue';
import { whole } from './whole';

test.use({ actionTimeout: 15_000 });
test.describe.configure({ mode: 'parallel' });
const password = 'learning-real-only-password';

/** What this business does not have, so the light says what to do first. Each was seen in one that has it. */
const service = 'a message server, which only the live tests have';
const needs: Record<string, string> = {
  ...Object.fromEntries(
    [
      ...['channels', 'messenger', 'email-channel', 'web-telegram', 'live-check'],
      ...['old-chats', 'channel-voice', 'lost-channel'],
    ].map((lesson) => [lesson, service]),
  ),
  'ai-limits': 'a connected AI service',
  'sales-to-meta': 'a connected ad account',
  'same-person': 'two customers who look like one person',
  'decide-sale': 'a colleague who asks for a sale',
};

const roles = ['owner', 'manager', 'agent', 'finance'] as const;
/** The lessons are many and each opens a page, so each role is split over a few workers. */
const parts = { owner: 4, manager: 3, agent: 2, finance: 1 };

for (const role of roles)
  for (let part = 0; part < parts[role]; part++)
    test(`LEARN-27 · the light finds the first control of each lesson on the real page, for the role ${role}, part ${part + 1}`, async ({
      browser,
    }, info) => {
      test.setTimeout(420_000);
      const origin = new URL(info.project.use.baseURL!).origin;
      const locale = part % 2 ? 'ar' : 'en';
      const t = locale === 'ar' ? ar : en;
      async function somebody(name: string) {
        const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce' });
        await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
        const page: Page = await context.newPage();
        const post = async (path: string, data: object, workspace = '') => {
          const answer = await page.request.post(path, {
            headers: { origin, 'x-workspace': workspace },
            data,
          });
          expect(answer.ok(), await answer.text()).toBeTruthy();
          return answer.json();
        };
        const email = `${name}-${crypto.randomUUID()}@example.test`;
        const { user } = await post('/api/auth/sign-up/email', { email, name, password });
        return { page, post, email, id: user.id as string };
      }
      const owner = await somebody('Real-Owner');
      const about = { name: 'Real Store', locale, currency: 'EUR', timeZone: 'UTC', template: 'retail' };
      const { id } = await owner.post('/api/workspace', { action: 'create', ...about });
      const act = (data: object) => owner.post('/api/workspace', data, id);
      const sell = (data: object) => owner.post('/api/sales', data, id);
      const { conversations } = await whole(owner.page.request, id);
      const conversation = conversations[0].id;
      const { products } = await (
        await owner.page.request.get('/api/workspace', { headers: { 'x-workspace': id } })
      ).json();
      // One deal without an offer, one that waits for the money, one that says it is paid, and one that is.
      const refs: string[] = [];
      for (const name of ['Open', 'Waits', 'Says', 'Paid']) {
        const { id: opportunity } = await act({ action: 'opportunity', conversation, name });
        if (name === 'Open') continue;
        const { ref, url } = await act({ action: 'quote', opportunity, product: products[0].id });
        const chat = await whole(owner.page.request, id);
        const request = crypto.randomUUID();
        const lastMessage = chat.messages.at(-1)!.id;
        await act({ action: 'reply', conversation, text: url, lastMessage, request });
        refs.push(ref);
      }
      await sell({ action: 'claim-payment', ref: refs[1] });
      const found = { method: 'bank', reference: 'SLIP-77001', paidAt: new Date().toISOString() };
      const { id: payment } = await sell({ action: 'record-payment', ref: refs[2], ...found });
      await sell({ action: 'review-payment', payment, approve: true });

      const colleague = await somebody('Real-Person');
      const joins = role === 'owner' ? 'agent' : role;
      const { url } = await act({ action: 'invite', email: colleague.email, role: joins });
      await colleague.page.goto(url);
      await colleague.page.getByRole('button', { name: t.accept, exact: true }).click();
      await expect(colleague.page.getByRole('dialog')).toBeVisible();
      const all = ['verify_payments', 'export_data', 'change_targets'];
      if (joins !== 'finance') await act({ action: 'member', member: colleague.id, permissions: all });
      const { page, post, id: me } = role === 'owner' ? owner : colleague;
      if (role !== 'finance') {
        // The chat is theirs, so they can write in it, and there is something to do in it.
        if (role !== 'owner') await act({ action: 'assign', conversation, member: me, note: 'Yours' });
        const due = new Date(Date.now() + 3_600_000).toISOString();
        await post('/api/workspace', { action: 'followup', conversation, due, note: 'Ring back' }, id);
      }
      await post('/api/learning', { action: 'mark', mark: 'welcome' }, id);
      await page.goto('/today');
      await expect(page.getByRole('heading', { name: t.today, level: 1 })).toBeVisible();

      const scope = role === 'agent' ? 'own' : 'all';
      const permissions = role === 'finance' ? ['verify_payments', 'export_data'] : all;
      const member = { role, deputy: false, scope, permissions } as unknown as Member;
      const mine = lessonsFor(member).filter(({ when }: Lesson) => !when);
      const missed: string[] = [];
      const asked = await Promise.all(
        mine.map(async (one) => ({ lesson: one.id, real: (await contentOf(one.chapter, one.id)).real })),
      );
      const pages = [...new Set(asked.map(({ real }) => real.href))].sort();
      const card = page.getByRole('region', { name: t.learnTour });
      const point = (stops: unknown) =>
        page.evaluate((detail) => window.dispatchEvent(new CustomEvent('crm:tour', { detail })), stops);
      const shows = (timeout: number) =>
        page
          .locator('.spotlight.is-found')
          .waitFor({ timeout })
          .then(
            () => true,
            () => false,
          );
      for (const href of pages.filter((_, index) => index % parts[role] === part)) {
        let left = asked.filter(({ lesson, real }) => real.href === href && !needs[lesson]);
        if (!left.length) continue;
        await page.goto(href);
        // The page listens once it has started.
        await expect(async () => {
          await point(left[0].real.stops);
          await expect(card).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 45_000 });
        await shows(8000);
        const look = async () => {
          const missing = [];
          for (const one of left) {
            await page.keyboard.press('Escape');
            await expect(card).toHaveCount(0);
            await point(one.real.stops);
            await expect(card).toBeVisible();
            if (!(await shows(6000))) missing.push(one);
          }
          return missing;
        };
        left = await look();
        // On a list the control may stand inside a chat or on the page of a customer.
        const row = page.locator('.thread-row, main a.line').first();
        if (left.length && /^\/(inbox|customers)$/.test(href) && (await row.isVisible())) {
          await page.keyboard.press('Escape');
          await row.click();
          await page.waitForURL((url) => url.pathname !== href);
          await page.waitForLoadState('networkidle');
          left = await look();
        }
        missed.push(...left.map(({ lesson, real }) => `${lesson}: ${real.stops[0].at} on ${href}`));
      }
      expect(missed).toEqual([]);
    });
