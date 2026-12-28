import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import { button, liveApp } from './live-app';
import { png } from './png';

test.use({ baseURL: live.origin, actionTimeout: 20_000 });
const app = liveApp(test);

const password = 'second-business-only';
const phone = () => `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`;
const digits = () => String(Math.floor(1e11 + Math.random() * 8.9e11));

for (const [locale, t] of [
  ['en', en],
  ['ar', ar],
] as const)
  test(`PH-A01 · PH-H5 · a second business sets itself up on the screens alone, and the first one stays as it was and closed, in ${locale}`, async ({
    page: first,
    browser,
  }) => {
    test.setTimeout(300_000);
    const word = (english: string, arabic: string) => (locale === 'ar' ? arabic : english);
    const box = (name: string, within: Page | Locator) => within.getByLabel(name, { exact: true });

    // The first business is already at work: it has its look, its words, a customer, a file and a list to take away.
    const one = await app.shop(first, locale, 'Harbour Bicycles');
    const act = (path: string, data: object) => app.post(first, path, data, one.workspace);
    await act('/api/branding', { action: 'accent', accent: '#6a1b9a' });
    await act('/api/channels', {
      action: 'connect-web',
      name: 'Website',
      site: `https://harbour-${digits()}.example.com`,
      greeting: 'Welcome to the harbour',
    });
    await act('/api/labels', { action: 'create', name: 'Wholesale', colour: '#0b6b4d' });
    await act('/api/ai/profile', {
      action: 'publish',
      channel: null,
      seen: null,
      words: {
        ...{ nameEn: 'Robin', nameAr: 'روبن', roleEn: 'bike advisor', roleAr: 'مستشار الدراجات' },
        ...{ brandEn: 'Harbour Bicycles', brandAr: 'دراجات الميناء', tone: '' },
        ...{ greetingEn: 'Ahoy, I am {name}.', greetingAr: 'مرحبًا، معك {name}.' },
        ...{ identityEn: '', identityAr: '', language: null, dialect: 'gulf' },
      },
    });
    await one.customer('Mona Adel').says('Is the touring bike in stock?');
    const chat = (await one.read('/api/inbox')).rows[0].conversation as string;
    const contact = (await one.read('/api/contacts')).rows[0].id as string;
    const filed = await first.request.post('/api/attachments', {
      headers: {
        origin: live.origin,
        'x-workspace': one.workspace,
        'x-conversation': chat,
        'x-file-name': 'receipt.png',
      },
      data: png(40, 40, [10, 20, 30]),
    });
    expect(filed.ok(), await filed.text()).toBeTruthy();
    const file = (await filed.json()).id as string;
    const { id: list } = await act('/api/exports', {
      action: 'request',
      kind: 'customers',
      filters: { grain: 'day' },
      fullContacts: true,
    });
    /** Opening a stored file or a prepared list, for whoever asks and in whichever business. */
    const opens = async (reader: Page, workspace: string) => {
      const paths = [`/api/attachments/${file}`, `/api/exports/${list}`];
      const answers = paths.map((path) =>
        reader.request.post(path, {
          headers: { origin: live.origin, 'x-workspace': workspace },
          data: { action: 'grant' },
        }),
      );
      return (await Promise.all(answers)).map((answer) => answer.status());
    };
    await expect.poll(() => opens(first, one.workspace), { timeout: 30_000 }).toEqual([200, 200]);
    const settings = async () => {
      const read = await Promise.all(
        ['/api/labels', '/api/stages', '/api/custom-fields', '/api/branding', '/api/ai/profile'].map(
          one.read,
        ),
      );
      const { channels } = await one.read('/api/channels');
      const { products, staff, active } = await one.read('/api/workspace');
      return JSON.stringify([read, channels, products, staff, active]);
    };
    const before = await settings();
    for (const kept of ['Wholesale', 'Welcome to the harbour', 'Ahoy', '#6a1b9a', 'Mona Owner'])
      expect(before).toContain(kept);

    // Another owner starts from the front door. From here on, everything is done on the screens.
    const desk = await browser.newContext({ baseURL: live.origin, reducedMotion: 'reduce' });
    await desk.addCookies([{ name: 'crm-locale', value: locale, url: live.origin }]);
    const page = await desk.newPage();
    page.setDefaultTimeout(7000);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    const enter = async (at: Page, name: string, email: string) => {
      await button(at, t.signUp).click();
      await box(t.name, at).fill(name);
      await at.getByLabel(t.email).fill(email);
      await at.getByLabel(t.password).fill(password);
      await button(at, t.signUp).click();
    };
    await page.goto('/today');
    await enter(page, 'Salma Owner', `second-${crypto.randomUUID()}@example.test`);
    const school = word('Lantern Languages', 'فانوس اللغات');
    await page.getByLabel(t.business).fill(school);
    await page.getByRole('radio', { name: t.blank }).check();
    await page.getByLabel(t.currency).selectOption('EGP');
    await page.getByLabel(t.timeZone).selectOption('Africa/Cairo');
    await button(page, t.create).click();
    await expect(page.getByRole('heading', { name: fill(t.setupTitle, { business: school }) })).toBeVisible();

    // Catalogue
    const course = word('Evening course', 'دورة مسائية');
    await box(t.name, page).fill(course);
    await box(t.sku, page).fill('EVENING-1');
    await page.locator('input[name="price"]').fill('950');
    await button(page, t.saveProduct).click();
    await expect(page.locator('[data-step="catalogue"]')).toHaveClass(/is-done/);

    // Brand
    await page.goto('/settings/look');
    await page
      .getByLabel(t.chooseLogo)
      .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png(120, 40, [200, 80, 0]) });
    await expect(page.locator('.rail').getByRole('img', { name: school })).toBeVisible();
    await page.getByLabel(t.pickColour).fill('#b3261e');
    await button(page, t.saveColour).click();
    await expect(button(page, t.standardColour)).toBeVisible();

    // Fields, stages and labels
    const saved = page.getByRole('list');
    const level = word('Level', 'المستوى');
    await page.goto('/settings/fields');
    await button(page, t.fieldAdd).click();
    await box(t.fieldNameEn, page).fill('Level');
    await box(t.fieldNameAr, page).fill('المستوى');
    await page.getByLabel(t.fieldKind).selectOption('text');
    await button(page, t.fieldSave).click();
    await expect(saved.getByText(level, { exact: true })).toBeVisible();

    const trial = word('Trial lesson', 'درس تجريبي');
    await page.goto('/settings/stages');
    await page.locator('summary').getByText(t.stageAdd, { exact: true }).click();
    const added = page.locator('details[open] form');
    await box(t.stageNameEn, added).fill('Trial lesson');
    await box(t.stageNameAr, added).fill('درس تجريبي');
    await added.locator('button.primary').click();
    await expect(saved.getByText(trial, { exact: true })).toBeVisible();

    const label = word('Beginner', 'مبتدئ');
    await page.goto('/settings/labels');
    await button(page, t.labelAdd).click();
    await box(t.name, page).fill(label);
    await box(t.labelColour, page).fill('#ffd400');
    await button(page, t.labelSave).click();
    await expect(saved.getByText(label, { exact: true })).toBeVisible();

    // Channels: a website chat with its own greeting, and a WhatsApp number of its own
    const channel = (kind: string) => page.getByRole('region', { name: kind, exact: true });
    const greeting = word('Hello from the school', 'أهلًا بك في المدرسة');
    const mine = phone();
    await page.goto('/settings/channels');
    await channel(t.kindWeb)
      .locator('summary')
      .filter({ hasText: fill(t.connectChannel, { channel: t.kindWeb }) })
      .click();
    await channel(t.kindWeb).getByLabel(t.siteAddress).fill(`https://lantern-${digits()}.example.com`);
    await channel(t.kindWeb).getByLabel(t.siteGreeting).fill(greeting);
    await button(channel(t.kindWeb), fill(t.connectChannel, { channel: t.kindWeb })).click();
    await expect(channel(t.kindWeb).locator('.channel-card')).toBeVisible();
    const whatsapp = channel(t.kindWhatsapp);
    await whatsapp.locator('summary').filter({ hasText: t.waKeys }).click();
    await whatsapp.getByLabel(t.whatsappPhone).fill(mine);
    await whatsapp.getByLabel(t.whatsappNumberId).fill(digits());
    await whatsapp.getByLabel(t.whatsappAccountId).fill(digits());
    await whatsapp.getByLabel(t.whatsappToken).fill('synthetic-provider-token');
    await whatsapp.getByLabel(t.whatsappSecret).fill('a1b2c3d4'.repeat(4));
    await whatsapp.getByLabel(t.numberUnused).check();
    await button(whatsapp, fill(t.connectChannel, { channel: t.kindWhatsapp })).click();
    await expect(whatsapp.locator('.channel-card')).toBeVisible();

    // The first words of its agent
    const typed = (name: string, within: Page | Locator = page) =>
      within.getByLabel(new RegExp(`^${name.replace(/[?.()]/g, '\\$&')}`));
    const who = page.getByRole('region', { name: t.agentWho, exact: true });
    const publishes = async (english: string, arabic: string) => {
      await page.goto('/settings/agent');
      await typed(t.stageNameEn, who).fill('Noor');
      await typed(t.stageNameAr, who).fill('نور');
      await typed(t.agentRoleEn).fill('course advisor');
      await typed(t.agentRoleAr).fill('مستشارة الدورات');
      await typed(t.agentBrandEn).fill('Lantern Languages');
      await typed(t.agentBrandAr).fill('فانوس اللغات');
      await typed(t.agentGreetingEn).fill(english);
      await typed(t.agentGreetingAr).fill(arabic);
      await button(page, t.agentPublish).click();
      await expect(page.getByText(t.agentPublished).first()).toBeVisible();
    };
    await publishes('Welcome, I am {name}.', 'أهلًا بك، معك {name}.');

    // Staff: a colleague joins with a link
    const email = `teacher-${crypto.randomUUID()}@example.test`;
    await page.goto('/settings/team');
    await page.getByLabel(t.email).fill(email);
    await page.getByLabel(t.role).selectOption('agent');
    await button(page, t.invite).click();
    const link = await page.getByLabel(t.linkToShare).inputValue();
    const second = await browser.newContext({ baseURL: live.origin });
    await second.addCookies([{ name: 'crm-locale', value: locale, url: live.origin }]);
    const colleague = await second.newPage();
    colleague.setDefaultTimeout(7000);
    await colleague.goto(link);
    await enter(colleague, 'Tarek Teacher', email);
    await button(colleague, t.accept).click();
    await expect(colleague.getByRole('heading', { name: t.today, exact: true })).toBeVisible();

    // Its own customer arrives here and nowhere else.
    await app.line(mine).customer('Omar Said').says('When does the evening course start?');
    await page.goto('/inbox?queue=all');
    const rows = page.locator('.thread-row');
    await expect(rows.filter({ hasText: 'Omar Said' })).toBeVisible({ timeout: 30_000 });
    await expect(rows).toHaveCount(1);
    await first.goto('/inbox?queue=all');
    await expect(first.locator('.thread-row').filter({ hasText: 'Mona Adel' })).toBeVisible();
    await expect(first.locator('.thread-row').filter({ hasText: 'Omar Said' })).toHaveCount(0);

    // It changes its greetings later, and the first business keeps every word, item, person and channel it had.
    await publishes('Good to see you, I am {name}.', 'سعداء بك، معك {name}.');
    await page.goto('/settings/channels');
    await channel(t.kindWeb).locator('summary').filter({ hasText: t.channelDetails }).click();
    await channel(t.kindWeb).locator('.channel-card').getByLabel(t.siteGreeting).fill('Changed');
    await button(channel(t.kindWeb), t.greetingSave).click();
    await page.reload();
    await channel(t.kindWeb).locator('summary').filter({ hasText: t.channelDetails }).click();
    await expect(channel(t.kindWeb).locator('.channel-card').getByLabel(t.siteGreeting)).toHaveValue(
      'Changed',
    );
    expect(await settings()).toBe(before);

    // The addresses of the first business show nothing to the second, neither in its own name nor in the other's.
    for (const path of [`/inbox/${chat}`, `/customers/${contact}`]) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.locator('body')).not.toContainText('Mona Adel');
      await expect(page.locator('body')).not.toContainText('touring bike');
    }
    await page.goto('/overview');
    await expect(page.getByRole('main')).not.toContainText('Harbour');
    const own = (await (await page.request.get('/api/workspace')).json()).active.id as string;
    expect(own).not.toBe(one.workspace);
    const closed = [
      ...['/api/inbox', '/api/contacts', '/api/sales', '/api/exports', '/api/reports/overview'],
      ...['/api/labels', '/api/stages', '/api/custom-fields', '/api/channels', '/api/ai/profile'],
      ...[`/api/conversations/${chat}`, `/api/contacts/${contact}`, `/api/attachments?conversation=${chat}`],
    ];
    const status = async (reader: Page, path: string, workspace: string) =>
      (await reader.request.get(path, { headers: { 'x-workspace': workspace } })).status();
    for (const path of closed) {
      // Each of them opens for the business it belongs to, so a refusal below means something.
      expect(await status(first, path, one.workspace), path).toBe(200);
      for (const reader of [page, colleague])
        expect(await status(reader, path, one.workspace), path).toBe(403);
    }
    for (const path of [`/api/conversations/${chat}`, `/api/contacts/${contact}`])
      expect(await status(page, path, own), path).toBe(404);
    expect(await opens(page, one.workspace)).toEqual([403, 403]);
    expect(await opens(page, own)).toEqual([404, 404]);

    // Somebody who is let go is signed out at once.
    await page.goto('/settings/team');
    await page.getByRole('button', { name: `${t.revoke}: Tarek Teacher` }).click();
    await button(page.getByRole('dialog'), t.revoke).click();
    await expect(page.getByText('Tarek Teacher')).toHaveCount(0);
    await colleague.goto('/inbox');
    await expect(button(colleague, t.signIn).first()).toBeVisible();
    expect(await settings()).toBe(before);
    expect(problems).toEqual([]);
    await Promise.all([desk.close(), second.close()]);
  });
