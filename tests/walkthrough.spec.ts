import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { ar, en } from '../app/language';

test.use({ actionTimeout: 5000 });
test.describe.configure({ mode: 'parallel' });

async function small(page: Page) {
  return page
    .locator(
      'button:visible, summary:visible, select:visible, nav a:visible, a.button:visible, a.line:visible',
    )
    .evaluateAll((items) =>
      items
        .filter((item) => item.getBoundingClientRect().height < 44)
        .map((item) => `${item.tagName} ${item.textContent}`.slice(0, 60)),
    );
}

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`0.06, 1.07, 1.09, 1.10 and 3.02 · every control works in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const run = crypto.randomUUID().slice(0, 8);
    const problems: string[] = [];
    const log: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });

    const press = async (target: Locator, outcome: () => Promise<unknown>) => {
      const name = await target.evaluate((element) =>
        (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
      );
      await target.click();
      await outcome();
      log.push(`${new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/, ':id')} | ${name}`);
    };
    const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
    const link = (name: string | RegExp) => page.getByRole('link', { name, exact: true });
    const summary = (name: string) => page.locator('summary').getByText(name, { exact: true });
    const sees = (text: string | RegExp) => () => expect(page.getByText(text).first()).toBeVisible();
    const heading = (name: string) => () =>
      expect(page.getByRole('heading', { name, exact: true }).first()).toBeVisible();
    const field = (label: string) => page.getByLabel(label, { exact: true });
    const screen = async (name: string) => {
      for (const width of [360, 390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const widest = await page.locator('body').evaluate((body) => body.scrollWidth);
        expect(widest, `${name} overflows at ${width}px`).toBeLessThanOrEqual(width);
        if (width === 390 || width === 1440) {
          // Colours are measured once fades have finished and stayed finished.
          await page.waitForFunction(
            () => {
              const moving = document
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
          expect(await small(page), `${name} has small targets at ${width}px`).toEqual([]);
          const { violations } = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
          expect(
            violations.map(
              ({ id, nodes }) =>
                `${name} ${width}: ${id} ${nodes[0].html.slice(0, 160)} ${nodes[0].failureSummary}`,
            ),
          ).toEqual([]);
          await page.screenshot({ path: info.outputPath(`${name}-${width}-${locale}.png`), fullPage: true });
        }
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    };

    await page.goto('/');
    await expect(button(en.signUp)).toBeVisible();
    if (locale === 'ar')
      await press(button('العربية'), () => expect(page.locator('html')).toHaveAttribute('dir', 'rtl'));
    await screen('sign-in');
    await press(button(t.signUp), heading(t.signUp));
    await press(button(t.signIn), heading(t.signIn));
    await button(t.signUp).click();
    await field(t.name).fill('Walk Owner');
    await field(t.email).fill(`walk-${locale}-${run}@example.test`);
    await field(t.password).fill('walkthrough-only-password');
    await press(button(t.signUp), heading(t.setup));
    await screen('setup');
    await field(t.business).fill('Walkthrough store');
    await page.getByLabel(t.template).selectOption('retail');
    await press(button(t.create), heading(t.today));
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
    await screen('today');

    // Today
    const next = page.getByRole('region', { name: t.nextUp });
    await press(next.getByRole('link'), () => expect(page).toHaveURL(/\/inbox\/.+queue=unanswered/));
    const inboxAddress = page.url();
    await link(t.today).click();
    await press(page.getByRole('link', { name: new RegExp(`^${t.newEnquiries}`) }), () =>
      expect(page).toHaveURL(/queue=new/),
    );

    // Inbox
    await page.goto('/inbox');
    await screen('inbox');
    await field(t.search).fill('nobody by this name');
    await expect(page.getByText(t.noMatches)).toBeVisible();
    await press(button(t.clearFilters), () => expect(page.locator('.thread-row').first()).toBeVisible());
    await press(page.locator('summary').filter({ hasText: t.filters }), () =>
      expect(page.getByLabel(t.pendingOnly)).toBeVisible(),
    );
    await page.getByLabel(t.pendingOnly).check();
    await page.getByRole('combobox', { name: t.stage }).selectOption('New');
    await page.getByRole('combobox', { name: t.stage }).selectOption('');
    await page.getByLabel(t.viewName).fill('Waiting');
    await page.getByLabel(t.shareView).check();
    await press(button(t.saveView), sees(t.viewSaved));
    const views = page.getByRole('combobox', { name: t.savedView });
    await views.selectOption('');
    await expect(page.getByLabel(t.pendingOnly)).not.toBeChecked();
    await views.selectOption({ label: 'Waiting' });
    await expect(page.getByLabel(t.pendingOnly)).toBeChecked();
    await screen('inbox-filters');
    await press(button(t.removeView), sees(t.viewRemoved));
    await page.getByRole('combobox', { name: t.queue }).selectOption('unanswered');
    await expect(page).toHaveURL(/queue=unanswered/);

    // Conversation
    await press(page.getByRole('link', { name: /Sam Example/ }).first(), () =>
      expect(page.getByLabel(t.compose)).toBeVisible(),
    );
    await press(summary(t.addDeal), () => expect(page.getByLabel(t.dealName)).toBeVisible());
    await page.getByLabel(t.dealName).fill('Walk order');
    const deal = page.getByRole('article', { name: 'Walk order' });
    await press(button(t.addDeal), () => expect(deal).toBeVisible());
    await press(deal.getByRole('button', { name: t.markInterested }), () =>
      expect(deal.getByText(t.interested, { exact: true })).toBeVisible(),
    );
    await press(deal.locator('summary').getByText(t.prepareOffer, { exact: true }), () =>
      expect(deal.getByLabel(t.product)).toBeVisible(),
    );
    await press(deal.getByRole('button', { name: t.quote }), () =>
      expect(deal.getByRole('button', { name: t.attachOffer })).toBeVisible(),
    );
    await press(deal.getByRole('button', { name: t.attachOffer }), sees(t.attachedOffer));
    await press(page.locator('.attached').getByRole('button'), () =>
      expect(page.locator('.attached')).toHaveCount(0),
    );
    await press(deal.getByRole('button', { name: t.copyDraft }), () =>
      expect(page.getByLabel(t.compose)).toHaveValue(/checkout=/),
    );
    await screen('conversation');
    await press(button(t.send), () => expect(page.getByLabel(t.compose)).toHaveValue(''));
    await page.getByLabel(t.note, { exact: true }).check();
    await page.getByRole('textbox', { name: t.note }).fill('Prefers blue');
    await press(button(t.saveNote), () =>
      expect(page.locator('.message.note').getByText('Prefers blue')).toBeVisible(),
    );
    await press(deal.locator('summary').getByText(t.staffTask, { exact: true }), () =>
      expect(deal.getByLabel(t.taskNote)).toBeVisible(),
    );
    await deal.getByLabel(t.taskNote).fill('Check stock');
    await press(deal.getByRole('button', { name: t.task }), () =>
      expect(deal.getByText('Check stock')).toBeVisible(),
    );
    await press(deal.locator('.task summary'), () => expect(deal.getByLabel(t.newTime)).toBeVisible());
    await deal.getByLabel(t.newTime).fill('2040-03-04T10:00');
    await press(deal.locator('.task form').getByRole('button'), () =>
      expect(deal.locator('.task').getByText(/2040|٢٠٤٠/)).toBeVisible(),
    );
    await press(deal.getByRole('button', { name: t.done, exact: true }), () =>
      expect(deal.locator('.task').getByText(new RegExp(t.completed))).toBeVisible(),
    );
    await press(summary(locale === 'ar' ? 'الموافقة على التواصل' : 'Outreach consent'), () =>
      expect(page.locator('select[name="status"]')).toBeVisible(),
    );
    await page.locator('select[name="status"]').selectOption('opt-in');
    await page.locator('input[name="source"]').fill('Walkthrough phone call');
    await press(
      button(locale === 'ar' ? 'تسجيل الموافقة' : 'Record consent'),
      sees(/Walkthrough phone call/),
    );
    await press(button(t.editProfile), () => expect(page.getByLabel(t.profession)).toBeVisible());
    await press(button(t.cancel), () => expect(page.getByLabel(t.profession)).toHaveCount(0));
    await button(t.editProfile).click();
    await page.getByLabel(t.profession).fill('Designer');
    await press(button(t.saveProfile), sees('Designer'));
    await press(summary(t.addPhone), () => expect(field(t.phone)).toBeVisible());
    await field(t.phone).fill('+44 7700 900123');
    await press(button(t.addPhone), sees('+447700900123'));
    await press(page.getByRole('button', { name: /447700900123/ }), () =>
      expect(page.getByText('+447700900123')).toHaveCount(0),
    );
    await press(summary(t.addEmail), () => expect(field(t.email)).toBeVisible());
    await field(t.email).fill('sam@example.test');
    await press(button(t.addEmail), sees('sam@example.test'));

    // Checkout
    await press(deal.getByRole('button', { name: new RegExp(t.showCheckout) }), () =>
      expect(page.getByRole('dialog')).toBeVisible(),
    );
    await screen('checkout');
    await press(page.getByRole('dialog').getByRole('button', { name: t.testPayment }), () =>
      expect(page.getByRole('dialog', { name: t.positive })).toBeVisible(),
    );
    await press(page.getByRole('dialog').getByRole('button', { name: t.close }), () =>
      expect(page.getByRole('dialog')).toHaveCount(0),
    );

    // Customers
    await press(link(t.openCustomer), heading(t.history));
    await expect(page.locator('.history > li')).toHaveCount(5);
    await screen('customer');
    await press(link(t.backToCustomers), heading(t.customers));
    await field(t.searchCustomers).fill('nobody');
    await expect(page.getByText(t.customersNoMatch)).toBeVisible();
    await press(button(t.clearSearch), () =>
      expect(page.getByRole('link', { name: /Sam Example/ })).toBeVisible(),
    );
    await screen('customers');

    // Overview
    await press(link(t.overview), heading(t.overview));
    const apply = button(locale === 'ar' ? 'تطبيق الفلاتر' : 'Apply filters');
    await expect(apply).toBeEnabled();
    await page.locator('select[name="grain"]').selectOption('week');
    await press(apply, () => expect(page.getByRole('table').first()).toBeVisible());
    await screen('overview');
    const saving = page.waitForEvent('download');
    await press(button(t.exportSales), async () =>
      expect((await saving).suggestedFilename()).toBe('settled-sales.csv'),
    );

    // Settings
    await press(link(t.settings), heading(t.preferences));
    await screen('settings');
    await page
      .locator('#main')
      .getByRole('combobox', { name: t.theme })
      .selectOption(theme === 'dark' ? 'light' : 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme === 'dark' ? 'light' : 'dark');
    await screen('settings-other-theme');
    await page.locator('#main').getByRole('combobox', { name: t.theme }).selectOption('system');
    await press(button(t.signOutOthers), sees(t.otherSessionsRevoked));
    const section = page.getByRole('navigation', { name: t.settings });

    await press(section.getByRole('link', { name: t.catalogue }), heading(t.catalogue));
    await field(t.name).fill('Large tote');
    await field(t.sku).fill('TOTE-L');
    await page.locator('input[name="price"]').fill('12.345');
    await press(button(t.saveProduct), () => expect(page.locator('#price-error')).toBeVisible());
    await page.locator('input[name="price"]').fill('12.50');
    await press(button(t.saveProduct), sees('Large tote'));
    await press(summary(locale === 'ar' ? 'استيراد كتالوج CSV' : 'Import catalogue CSV'), () =>
      expect(page.locator('input[type="file"]')).toBeVisible(),
    );
    await page.locator('input[type="file"]').setInputFiles({
      name: 'items.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('sku,name,amount_minor\nMUG-1,Mug,900\n'),
    });
    await press(button(locale === 'ar' ? 'معاينة' : 'Preview'), () =>
      expect(page.getByRole('table')).toBeVisible(),
    );
    await screen('settings-catalogue');
    await press(button(locale === 'ar' ? 'استيراد المنتجات' : 'Import products'), () =>
      expect(page.getByRole('list').getByText('Mug')).toBeVisible(),
    );

    await press(section.getByRole('link', { name: t.team, exact: true }), heading(t.team));
    const email = `walk-staff-${locale}-${run}@example.test`;
    await field(t.email).fill(email);
    await page.getByLabel(t.role).selectOption('manager');
    await press(button(t.invite), () => expect(page.getByLabel(t.invitation)).toHaveValue(/#invite=/));
    const staff = await browser.newContext({ baseURL: info.project.use.baseURL });
    try {
      const visitor = await staff.newPage();
      const origin = new URL(page.url()).origin;
      const data = { email, password: 'walkthrough-only-password', name: 'Walk Manager' };
      expect(
        (await visitor.request.post('/api/auth/sign-up/email', { headers: { origin }, data })).ok(),
      ).toBeTruthy();
      await visitor.goto(await page.getByLabel(t.invitation).inputValue());
      await visitor.getByRole('button', { name: en.accept }).click();
      await expect(visitor.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
      log.push('invitation | accept');
    } finally {
      await staff.close();
    }

    await press(section.getByRole('link', { name: t.teams, exact: true }), heading(t.teams));
    await page.reload();
    await press(summary(t.addTeam), () => expect(page.getByLabel(t.teamName)).toBeVisible());
    await page.getByLabel(t.teamName).fill('Front desk');
    await page.getByLabel('Walk Owner').check();
    await press(button(t.saveTeam), () => expect(summary('Front desk')).toBeVisible());
    await page.getByRole('combobox', { name: 'Walk Manager' }).selectOption('teams');
    await expect(page.getByRole('combobox', { name: 'Walk Manager' })).toHaveValue('teams');
    await screen('settings-teams');

    await press(section.getByRole('link', { name: t.team, exact: true }), heading(t.team));
    await press(page.getByRole('button', { name: `${t.revoke}: Walk Manager` }), () =>
      expect(page.getByRole('dialog')).toBeVisible(),
    );
    await screen('settings-team');
    await press(page.getByRole('dialog').getByRole('button', { name: t.cancel }), () =>
      expect(page.getByRole('dialog')).toHaveCount(0),
    );
    await page.getByRole('button', { name: `${t.revoke}: Walk Manager` }).click();
    await press(page.getByRole('dialog').getByRole('button', { name: t.revoke }), () =>
      expect(page.getByText('Walk Manager')).toHaveCount(0),
    );

    await press(section.getByRole('link', { name: t.escalationSettings }), heading(t.escalationSettings));
    await page.getByLabel(t.warningMinutes).fill('4');
    await press(button(t.saveEscalationSettings), sees(t.saved));
    await screen('settings-hours');

    await press(section.getByRole('link', { name: t.manageReplies }), heading(t.manageReplies));
    await page.locator('input[name="title"]').fill('Hello');
    await page.locator('textarea[name="body"]').fill('Thanks for writing to us.');
    await press(
      button(locale === 'ar' ? 'اعتماد وحفظ' : 'Approve and save'),
      sees('Thanks for writing to us.'),
    );
    await screen('settings-replies');

    await press(section.getByRole('link', { name: t.connections }), heading(t.connections));
    // The demo payment above already set up the signed shop connection.
    await expect(page.getByLabel(t.webhookAddress)).toBeVisible();
    const key = page.getByLabel(t.copyKeyNow);
    await press(button(t.newCommerceKey), () => expect(key).toHaveValue(/^[a-f0-9]{64}$/));
    const first = await key.inputValue();
    await expect(page.getByLabel(t.webhookAddress)).toHaveValue(/\/api\/webhooks\/merchant\/[a-f0-9-]{36}$/);
    await press(button(t.newCommerceKey), () => expect(key).not.toHaveValue(first));
    await expect(page.getByText(new RegExp(`^${t.oldKeyUntil}`))).toBeVisible();
    await page.getByLabel(t.stopOldKey).check();
    await press(button(t.newCommerceKey), () =>
      expect(page.getByText(new RegExp(`^${t.oldKeyUntil}`))).toHaveCount(0),
    );
    await expect(page.getByLabel(t.stopOldKey)).not.toBeChecked();
    await screen('settings-connections');
    await press(button(t.disconnect), () => expect(page.getByRole('dialog')).toBeVisible());
    await press(page.getByRole('dialog').getByRole('button', { name: t.disconnect }), sees(t.noConnections));
    await page.route('**/api/integrations', (route) => route.abort());
    await button(t.newCommerceKey).click();
    await expect(page.getByText(t.connectionsError)).toBeVisible();
    await page.unroute('**/api/integrations');
    await press(button(t.retry), () => expect(page.getByText(t.connectionsError)).toHaveCount(0));

    await press(section.getByRole('link', { name: t.plan }), heading(t.plan));
    await press(button(locale === 'ar' ? 'بدء الفترة التجريبية' : 'Start trial'), () =>
      expect(button(locale === 'ar' ? 'حفظ الحد المسموح' : 'Save allowance')).toBeVisible(),
    );
    await page.locator('input[name="seatLimit"]').fill('5');
    await press(
      button(locale === 'ar' ? 'حفظ الحد المسموح' : 'Save allowance'),
      sees(locale === 'ar' ? 'تم حفظ الحد المسموح للمقاعد.' : 'Seat allowance saved.'),
    );
    await screen('settings-plan');

    await press(section.getByRole('link', { name: t.timeZone }), heading(t.timeZone));
    await page.locator('select[name="timeZone"]').selectOption('Africa/Cairo');
    await press(button(t.saveTimeZone), sees(t.saved));
    await screen('settings-workspace');

    // Saved reply inside a conversation, then closing the opportunity path and private files
    await page.goto(inboxAddress);
    const replies = page
      .locator('details')
      .filter({ hasText: locale === 'ar' ? 'الردود المحفوظة' : 'Saved replies' });
    await press(replies.locator('summary'), () =>
      expect(replies.getByText('Thanks for writing to us.')).toBeVisible(),
    );
    await press(replies.getByRole('button'), () =>
      expect(page.getByLabel(t.compose)).toHaveValue('Thanks for writing to us.'),
    );
    await press(summary(t.attachments), sees(t.noFiles));

    // Account menu, phone sheet, unknown addresses and sign-out
    await press(button(t.account), () => expect(button(t.signOut)).toBeVisible());
    await press(page.getByRole('link', { name: t.newWorkspace }), heading(t.setup));
    await screen('setup-second');
    await page.goto(inboxAddress);
    await page.setViewportSize({ width: 390, height: 844 });
    await press(button(t.customerAndOffers), () => expect(page.getByRole('dialog')).toBeVisible());
    await page.screenshot({ path: info.outputPath(`phone-sheet-${locale}.png`) });
    await press(page.getByRole('dialog').getByRole('button', { name: t.close }), () =>
      expect(page.getByRole('dialog')).toBeHidden(),
    );
    const [composer, tabs] = await Promise.all(
      [page.locator('.composer'), page.locator('.rail')].map((part) => part.boundingBox()),
    );
    expect(composer!.y + composer!.height, 'the navigation covers the reply box').toBeLessThanOrEqual(
      tabs!.y,
    );
    await press(link(t.back), () => expect(field(t.search)).toBeVisible());
    await press(button(t.more), () => expect(link(t.settings)).toBeVisible());
    await press(link(t.settings), heading(t.preferences));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/no-such-page');
    await screen('not-found');
    await press(link(t.goToday), heading(t.today));

    await page.keyboard.press('Tab');
    await expect(page.locator('.skip')).toBeFocused();
    await page.keyboard.press('Enter');
    for (let step = 0; step < 12; step++) {
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const element = document.activeElement!;
        return element === document.body ? 'page' : getComputedStyle(element).outlineStyle;
      });
      expect(ring).not.toBe('none');
    }
    await button(t.account).click();
    await press(button(t.signOut), heading(t.signIn));

    writeFileSync(info.outputPath(`controls-${locale}.txt`), `${log.join('\n')}\n`);
    expect(
      problems.filter((text) => !/ERR_FAILED|401|404/.test(text)),
      'browser console',
    ).toEqual([]);
  });
