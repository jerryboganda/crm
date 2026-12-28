import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['en', 'dark', en],
  ['ar', 'light', ar],
  ['ar', 'dark', ar],
] as const)
  test(`PH-B03, PH-D8, PH-D9 · a missed reminder is a task in a chat without a deal, and a message waits for a payment, in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    const origin = new URL(info.project.use.baseURL!).origin;
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    let workspace = '';
    const headers = () => ({ origin, 'x-workspace': workspace });
    const post = async (path: string, data: object) => {
      const answer = await page.request.post(path, { headers: headers(), data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const get = async (path: string) => (await page.request.get(path, { headers: headers() })).json();
    const act = (action: object) => post('/api/workspace', action);
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}-${theme}.png`));

    await post('/api/auth/sign-up/email', {
      email: `missed-${crypto.randomUUID()}@example.test`,
      name: 'Olive Owner',
      password: 'missed-screen-only-password',
    });
    workspace = (
      await act({
        ...{ action: 'create', name: 'Bicycle shop', locale, currency: 'GBP', timeZone: 'UTC' },
        template: 'retail',
      })
    ).id;
    const { conversation } = (await get('/api/inbox')).rows[0];
    const { rows: fields } = await post('/api/custom-fields', {
      ...{ action: 'create', en: 'Service day', ar: 'يوم الصيانة' },
      ...{ type: 'date', required: false, options: [] },
    });
    await post(`/api/consent?conversation=${conversation}`, {
      ...{ purpose: 'sales-followup', status: 'opt-in', source: 'Phone' },
    });
    await post('/api/reminders', {
      ...{ action: 'save', name: 'Service', trigger: 'date', field: fields[0].id, untilPaid: true },
      ...{ channels: [], on: true },
      steps: [
        {
          ...{ days: -7, at: '10:00', acts: 'send', templates: {} },
          ...{ en: 'Hi {name}, your service is on {date}.', ar: 'مرحبًا {name}، موعد الصيانة {date}.' },
        },
      ],
    });
    const { contact } = await get(`/api/conversations/${conversation}`);
    const move = async (to: string) => {
      const now = (await get(`/api/conversations/${conversation}`)).contact;
      await post(`/api/contacts/${contact.id}`, {
        ...{ action: 'profile', revision: now.updated_at, name: now.name, country: now.country },
        ...{ language: locale, interests: now.interests, fields: { [fields[0].id]: to } },
      });
    };
    await move(day(20));
    await move(day(3));

    // The history says why, and the task it speaks of stands beside it although there is no deal.
    await page.goto(`/inbox/${conversation}`);
    const plans = page.getByRole('region', { name: t.followupsHere });
    await plans.locator('summary').getByText(t.whatHappened, { exact: true }).click();
    const row = plans.getByRole('listitem').filter({ hasText: t.why_movedPast });
    await expect(row).toContainText(t.taskState);
    const tasks = page.getByRole('region', { name: t.otherTasks });
    await expect(tasks).toContainText(locale === 'en' ? 'its time had already passed' : 'وكان موعده قد مضى');
    // What went wrong and the customer's words stand apart, or staff could send both.
    const apart = locale === 'en' ? /already passed\.\s*\n\s*Hi/ : /قد مضى\.\s*\n\s*مرحبًا/;
    await expect.poll(() => tasks.innerText()).toMatch(apart);
    await screen('missed-chat');
    await page.goto('/tasks');
    await expect(page.locator('main')).toContainText(
      locale === 'en' ? 'its time had already passed' : 'وكان موعده قد مضى',
    );
    await expect.poll(() => page.locator('main').innerText()).toMatch(apart);
    await screen('missed-tasks');

    // A message about no deal waits as soon as somebody passes on that the customer paid for something.
    await act({
      ...{ action: 'plan-message', conversation, due: 'tomorrow', text: 'Shall I keep a lock for you?' },
      request: crypto.randomUUID(),
    });
    const { id: opportunity } = await act({ action: 'opportunity', conversation, name: 'City bike' });
    const { products } = await get('/api/workspace');
    const quote = await act({ action: 'quote', opportunity, product: products[0].id });
    const { latest } = await get(`/api/conversations/${conversation}`);
    await act({
      ...{ action: 'reply', conversation, text: quote.url, lastMessage: latest },
      request: crypto.randomUUID(),
    });
    await page.goto(`/inbox/${conversation}`);
    await expect(plans).not.toContainText(t.why_paymentInReview);
    await post('/api/sales', { action: 'claim-payment', ref: quote.ref });
    await page.reload();
    await expect(plans.locator('.offer').filter({ hasText: 'Shall I keep a lock' })).toContainText(
      t.why_paymentInReview,
    );
    await screen('missed-waits');
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 360) await page.getByRole('button', { name: t.customerAndOffers, exact: true }).click();
      const panel =
        width === 360 ? page.getByRole('dialog').getByRole('region', { name: t.followupsHere }) : plans;
      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`panel-${width}-${locale}-${theme}.png`) });
      if (width === 360) {
        await page.getByRole('dialog').getByRole('region', { name: t.otherTasks }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(`tasks-${width}-${locale}-${theme}.png`) });
        await page.getByRole('dialog').getByRole('button', { name: t.close, exact: true }).first().click();
      }
    }
    expect(problems).toEqual([]);
  });
