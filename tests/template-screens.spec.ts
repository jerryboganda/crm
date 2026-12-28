import { expect, test } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
const [shop, branch] = [crypto.randomUUID(), crypto.randomUUID()];
/** What WhatsApp's own list looks like once it has been copied here. This server has no message server to copy from. */
const template = (name: string, fields: object = {}) => ({
  id: crypto.randomUUID(),
  channel_id: shop,
  name,
  language: 'en_GB',
  category: 'MARKETING',
  status: 'APPROVED',
  body: 'Hello, this is about your order.',
  fields: [],
  usable: true,
  ...fields,
});
const templates = [
  template('order_update', { category: 'UTILITY' }),
  template('spring_offer'),
  template('branch_offer', { channel_id: branch }),
  template('waiting_offer', { status: 'PENDING' }),
];
const channels = [
  { id: shop, kind: 'whatsapp', name: 'Shop number' },
  { id: branch, kind: 'whatsapp', name: 'Branch number' },
];

for (const [locale, theme, t] of looks)
  test(`PH-AI15 · pickers offer only templates that may be sent in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const context = await browser.newContext({
      baseURL: origin,
      reducedMotion: 'reduce',
      colorScheme: theme,
    });
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const page = await context.newPage();
    const post = async (path: string, data: object) => {
      const answer = await page.request.post(path, { headers: { origin }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
    };
    await post('/api/auth/sign-up/email', {
      email: `templates-${crypto.randomUUID()}@example.test`,
      name: 'Template Owner',
      password: 'template-screen-password',
    });
    await post('/api/workspace', {
      action: 'create',
      name: 'Bicycle shop',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const order = { en: { name: 'order_update', values: {} } };
    for (const path of ['**/api/outreach', '**/api/broadcasts?view=list'])
      await page.route(path, async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        if (body.workflows)
          body.workflows = body.workflows.map((flow: { kind: string }) =>
            flow.kind === 'interested' ? { ...flow, templates: order } : flow,
          );
        await route.fulfill({ response, json: { ...body, channels, templates } });
      });
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const english = { language: t.english };
    const names = (box: ReturnType<typeof page.getByRole>) => box.locator('option').allTextContents();

    await page.goto('/settings/followups');
    const flow = (name: string) =>
      page.locator('.flow').filter({ has: page.getByRole('heading', { name, exact: true }) });
    const open = async (name: string) => {
      await flow(name).locator('summary').filter({ hasText: t.changeFlow }).click();
      return flow(name).getByRole('combobox', { name: fill(t.templateFor, english) });
    };
    // One chosen before it lost its purpose is shown with the reason, and can be taken out.
    const sale = await open(t.flowInterested);
    expect(await names(sale)).toEqual([t.noTemplateChosen, 'order_update', 'spring_offer', 'branch_offer']);
    await expect(sale).toHaveValue('order_update');
    await expect(flow(t.flowInterested).getByText(t.why_wrongTemplate)).toBeVisible();
    await page.getByRole('region', { name: t.templatesTitle }).locator('summary').click();
    await expect(page.getByText(t.templateService)).toBeVisible();
    await checkScreen(page, 'followup-templates', shot);
    await sale.selectOption('');
    expect(await names(sale)).toEqual([t.noTemplateChosen, 'spring_offer', 'branch_offer']);
    await expect(flow(t.flowInterested).getByText(t.why_wrongTemplate)).toHaveCount(0);
    await flow(t.flowInterested).getByRole('checkbox', { name: 'Shop number' }).check();
    expect(await names(sale)).toEqual([t.noTemplateChosen, 'spring_offer']);
    await expect(flow(t.flowInterested).getByText(t.noMarketingTemplate)).toBeVisible();
    expect(await names(await open(t.flowSurvey))).toEqual([
      t.noTemplateChosen,
      'order_update',
      'spring_offer',
      'branch_offer',
    ]);

    await page.goto('/settings/broadcasts');
    await page.getByRole('button', { name: t.broadcastNew }).click();
    const form = page.locator('form').filter({ has: page.getByLabel(t.broadcastName) });
    const where = form.getByRole('combobox', { name: t.broadcastOn });
    await where.selectOption(shop);
    const wide = form.getByRole('combobox', { name: fill(t.broadcastTemplateFor, english) });
    expect(await names(wide)).toEqual([t.broadcastTemplateNone, 'spring_offer']);
    await checkScreen(page, 'broadcast-templates', shot);
    await where.selectOption(branch);
    expect(await names(wide)).toEqual([t.broadcastTemplateNone, 'branch_offer']);
    await context.close();
  });
