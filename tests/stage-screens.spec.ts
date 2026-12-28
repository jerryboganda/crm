import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

/** Someone who has just signed up, in a browser of their own. */
async function signUp(
  browser: Browser,
  origin: string,
  name: string,
  { locale, theme, problems }: { locale: string; theme: 'light' | 'dark'; problems: string[] },
) {
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror', (error) => problems.push(error.message));
  const post = async (path: string, data: object, workspace = '') => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  };
  const email = `stages-${crypto.randomUUID()}@example.test`;
  const { user } = await post('/api/auth/sign-up/email', {
    email,
    name,
    password: 'stage-screen-only-password',
  });
  return { page, post, email, context, id: user.id as string };
}

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const) {
  test(`PH-D3, PH-W2, PH-R7 · a business edits its stages, and conversion leaves out what was marked, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const problems: string[] = [];
    const log: string[] = [];
    const enter = (name: string) => signUp(browser, origin, name, { locale, theme, problems });
    const owner = await enter('Nour Owner');
    const { page } = owner;
    const { id: workspace } = await owner.post('/api/workspace', {
      action: 'create',
      name: 'Harbour language school',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'education',
    });
    const act = (action: object) => owner.post('/api/workspace', action, workspace);
    const rana = await enter('Rana One');
    const { url } = await act({ action: 'invite', email: rana.email, role: 'agent' });
    await rana.post(
      '/api/workspace',
      { action: 'join', token: new URL(url).hash.split('.')[1] ?? url.split('.').at(-1) },
      workspace,
    );
    const start = await whole(page.request, workspace);
    const conversation = start.conversations[0].id as string;
    await act({ action: 'assign', conversation, member: rana.id, note: 'Better placed to help' });

    const button = (name: string | RegExp, within: Page | Locator = page) =>
      within.getByRole('button', { name, exact: true });
    const summary = (name: string, within: Page | Locator = page) =>
      within.locator('summary').getByText(name, { exact: true });
    const sees = (text: string | RegExp, within: Page | Locator = page) =>
      expect(within.getByText(text).first()).toBeVisible();
    const press = async (target: Locator, outcome: () => Promise<unknown>) => {
      const name = await target.evaluate((element) =>
        (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
      );
      await target.click();
      await outcome();
      log.push(`${new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/, ':id')} | ${name}`);
    };
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const screen = (name: string, on = page) => checkScreen(on, name, shot);
    /** The chat at every width, then this opportunity in the sheet that holds it on a phone. */
    const dealScreen = async (name: string, on: Page, deal: Locator, form?: string) => {
      await screen(name, on);
      await on.setViewportSize({ width: 360, height: 900 });
      await button(t.customerAndOffers, on).click();
      if (form) await summary(form, deal).click();
      await deal.scrollIntoViewIfNeeded();
      const wide = await deal.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(wide, `${name} overflows in the sheet`).toBeLessThanOrEqual(0);
      const low = await deal
        .locator('button:visible, summary:visible, select:visible')
        .evaluateAll((items) => items.filter((item) => item.getBoundingClientRect().height < 44).length);
      expect(low, `${name} has small targets in the sheet`).toBe(0);
      await on.screenshot({ path: shot(`${name}-sheet`) });
      await button(t.close, on.getByRole('dialog')).click();
      await on.setViewportSize({ width: 1280, height: 800 });
    };
    const word = (english: string, arabic: string) => (locale === 'ar' ? arabic : english);
    const trying = word('Trying us out', 'يجرّب معنا');
    const trial = word('Trial lesson', 'درس تجريبي');
    const book = word('Book a trial lesson', 'احجز درسًا تجريبيًا');

    // An agent has the chat open while the owner changes the words.
    await rana.page.goto(`/inbox/${conversation}`);
    await rana.page.locator('summary').getByText(t.addDeal, { exact: true }).click();
    await rana.page.getByLabel(t.dealName).fill('Evening course');
    await rana.page.getByLabel(t.intentAsk).selectOption('buy');
    await button(t.addDeal, rana.page).click();
    const hers = rana.page.getByRole('article', { name: 'Evening course', exact: true });
    await expect(hers.locator('.stage')).toHaveText(t.new);
    await sees(
      fill(t.nextStep, { step: word('Ask what the customer needs', 'اسأل العميل عمّا يحتاج إليه') }),
      hers,
    );
    await expect(hers.getByLabel(t.intentAsk)).toHaveValue('buy');
    await button(t.markInterested, hers).click();
    await expect(hers.locator('.stage')).toHaveText(t.interested);
    // It is often clear only later, so an open opportunity can still be told.
    await hers.getByLabel(t.intentAsk).selectOption('question');
    await expect(hers.getByLabel(t.intentAsk)).toBeEnabled();
    await expect(hers.getByLabel(t.intentAsk)).toHaveValue('question');
    await hers.getByLabel(t.intentAsk).selectOption('buy');
    await expect(hers.getByLabel(t.intentAsk)).toBeEnabled();

    // Loading fails, then works.
    await page.route('**/api/stages', (route) => route.abort());
    await page.goto('/settings');
    await press(page.getByRole('link', { name: t.stagesTitle, exact: true }), () => sees(t.stagesLoadError));
    await page.unroute('**/api/stages');
    await press(button(t.retry), () =>
      expect(page.getByRole('heading', { name: t.stagesOpen, exact: true })).toBeVisible(),
    );
    const open = page.getByRole('region', { name: t.stagesOpen });
    const names = () => open.locator('.lines > li strong').allTextContents();
    expect(await names()).toEqual([t.new, t.interested, t.offered, t.paymentDue]);
    await expect(button(new RegExp(`^${t.stageHide}: `), open)).toHaveCount(1);
    await screen('stages');

    // Words of their own, which the agent's open screen picks up.
    const line = (name: string) =>
      page.locator('.lines > li').filter({ has: page.locator('strong').getByText(name, { exact: true }) });
    await press(line(t.interested).locator('summary'), () =>
      expect(line(t.interested).getByLabel(t.stageNameEn)).toHaveValue('Interested'),
    );
    await line(t.interested).getByLabel(t.stageNameEn).fill('Offer sent');
    await press(button(t.saveFlow, line(t.interested)), () => sees(t.stageNameTaken));
    await line(t.interested).getByLabel(t.stageNameEn).fill('Trying us out');
    await line(t.interested).getByLabel(t.stageNameAr).fill('يجرّب معنا');
    await line(t.interested).getByLabel(t.stageNextEn).fill('Book a trial lesson');
    await line(t.interested).getByLabel(t.stageNextAr).fill('احجز درسًا تجريبيًا');
    await screen('stages-change');
    await press(button(t.saveFlow, line(t.interested)), () => sees(trying, open));
    await sees(fill(t.stageKind, { kind: t.interested }), line(trying));
    await expect(hers.locator('.stage')).toHaveText(trying, { timeout: 20_000 });
    await sees(fill(t.nextStep, { step: book }), hers);

    // A second stage of the same kind, moved with the keyboard.
    await press(summary(t.stageAdd), () => expect(page.getByLabel(t.stageAddKind)).toHaveValue('Interested'));
    const adding = page.locator('form').filter({ has: page.getByLabel(t.stageAddKind) });
    await adding.getByLabel(t.stageNameEn).fill('Trial lesson');
    await adding.getByLabel(t.stageNameAr).fill('درس تجريبي');
    await screen('stages-add');
    await press(button(t.stageAdd, adding), () =>
      expect.poll(names).toEqual([t.new, trying, trial, t.offered, t.paymentDue]),
    );
    const earlier = button(`${t.stageUp}: ${trial}`);
    await earlier.focus();
    await page.keyboard.press('Enter');
    await expect.poll(names).toEqual([t.new, trial, trying, t.offered, t.paymentDue]);
    await expect(earlier).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(names).toEqual([trial, t.new, trying, t.offered, t.paymentDue]);
    await expect(button(`${t.stageDown}: ${trial}`)).toBeFocused();
    await expect(earlier).toBeDisabled();
    await press(button(`${t.stageDown}: ${trial}`), () =>
      expect.poll(names).toEqual([t.new, trial, trying, t.offered, t.paymentDue]),
    );

    // With two stages of one kind the agent chooses, on the deal and on the board.
    await expect(hers.getByRole('combobox', { name: t.stage })).toBeVisible({ timeout: 20_000 });
    await hers.getByRole('combobox', { name: t.stage }).selectOption({ label: trial });
    await expect(hers.locator('.stage')).toHaveText(trial);
    await rana.page.locator('summary').getByText(t.addDeal, { exact: true }).click();
    await rana.page.getByLabel(t.dealName).fill('evening  course');
    await button(t.addDeal, rana.page).click();
    const second = rana.page.getByRole('article', { name: 'evening course', exact: true });
    await sees(t.twinFound, second);
    await expect(second.getByRole('link', { name: 'Evening course', exact: true })).toBeVisible();
    await dealScreen('deal-twin', rana.page, second, t.leaveOut);
    await button(t.twinMark, second).click();
    await sees(t.leftOutDuplicate, second);
    await sees(new RegExp('Rana One'), second);
    await expect(second.getByText(t.twinFound)).toHaveCount(0);
    await button(t.countAgain, second).click();
    await sees(t.twinFound, second);
    await second.locator('summary').getByText(t.leaveOut, { exact: true }).click();
    await second.getByLabel(t.leaveOutReason, { exact: true }).fill('Asked for a new password');
    await rana.page.screenshot({ path: shot('deal-leave-out') });
    await button(t.leaveOutSave, second).click();
    await sees(t.leftOutSupport, second);
    await sees(/Asked for a new password/, second);
    await dealScreen('deal-left-out', rana.page, second);

    await page.goto('/sales?view=board');
    const column = (name: string) => page.getByRole('region', { name, exact: true });
    await expect(column(trial).getByRole('link', { name: 'Evening course', exact: true })).toBeVisible();
    await sees(t.leftOutSupport, column(t.new));
    await expect(page.locator('.board-column').first()).toHaveAttribute('aria-label', t.new);
    await screen('stages-board');
    const card = page
      .locator('.board-card')
      .filter({ has: page.getByRole('link', { name: 'Evening course', exact: true }) });
    await card.getByRole('combobox').selectOption({ label: trying });
    await expect(column(trying).getByRole('link', { name: 'Evening course', exact: true })).toBeVisible();
    await press(button(t.undo), () =>
      expect(column(trial).getByRole('link', { name: 'Evening course', exact: true })).toBeVisible(),
    );
    await press(button(t.asList), () => expect(page.locator('.board')).toHaveCount(0));
    await summary(t.dealFilters).click();
    await page.getByRole('combobox', { name: t.stage, exact: true }).selectOption({ label: trying });
    await sees(t.noDealsMatch);
    await page.getByRole('combobox', { name: t.stage, exact: true }).selectOption({ label: trial });
    await sees('Evening course');

    // Hiding a stage that holds an opportunity asks where it goes.
    await page.goto('/settings/stages');
    await sees(fill(t.stageDeals, { count: new Intl.NumberFormat(locale).format(1) }), line(trial));
    const dialog = page.getByRole('dialog');
    await press(button(`${t.stageHide}: ${trial}`), () =>
      expect(dialog.getByLabel(t.stageGoesTo)).toBeVisible(),
    );
    await screen('stages-hide');
    await press(button(t.cancel, dialog), () => expect(dialog).toHaveCount(0));
    await button(`${t.stageHide}: ${trial}`).click();
    await dialog.getByLabel(t.stageGoesTo).selectOption({ label: trying });
    await press(button(t.stageHide, dialog), () =>
      expect(page.getByRole('region', { name: t.stagesHidden })).toContainText(trial),
    );
    await sees(fill(t.stageDeals, { count: new Intl.NumberFormat(locale).format(1) }), line(trying));
    await screen('stages-hidden');
    await expect(hers.locator('.stage')).toHaveText(trying, { timeout: 20_000 });
    await press(button(`${t.stageShow}: ${trial}`), () =>
      expect(page.getByRole('region', { name: t.stagesHidden })).toHaveCount(0),
    );
    expect(await names()).toEqual([t.new, trying, trial, t.offered, t.paymentDue]);

    // An empty stage goes at once. One that somebody filled in the meantime does not.
    const filled = (await whole(page.request, workspace)).opportunities.find(
      ({ name }: { name: string }) => name === 'Evening course',
    );
    await button(`${t.stageHide}: ${trial}`).click();
    await expect(dialog.getByLabel(t.stageGoesTo)).toHaveCount(0);
    await page.route('**/api/live?*', (route) => route.abort());
    const { stages } = await (
      await page.request.get('/api/stages', { headers: { 'x-workspace': workspace } })
    ).json();
    await act({
      action: 'stage',
      opportunity: filled.id,
      stage: stages.find((stage: { en: string }) => stage.en === 'Trial lesson').id,
    });
    await press(button(t.stageHide, dialog), () => sees(t.stageHoldsDeals));
    await page.unroute('**/api/live?*');

    // A paid sale is confirmed, and says what is left to check.
    const quote = await act({ action: 'quote', opportunity: filled.id, product: start.products[0].id });
    await act({ action: 'assign', conversation, member: owner.id, note: 'Better placed to help' });
    const record = await (
      await page.request.get(`/api/conversations/${conversation}`, { headers: { 'x-workspace': workspace } })
    ).json();
    await act({
      action: 'reply',
      conversation,
      text: `Here is the offer ${quote.url}`,
      lastMessage: record.messages.at(-1).id,
      request: crypto.randomUUID(),
    });
    await act({ action: 'sandbox-payment', ref: quote.ref });
    await page.goto(`/inbox/${conversation}?deal=${filled.id}`);
    const paid = page.getByRole('article', { name: 'Evening course', exact: true });
    await expect(paid.locator('.stage')).toHaveText(t.paidStage);
    await sees(t.checkActivation, paid);
    await sees(fill(t.intentSaid, { intent: t.intentBuy }), paid);
    await dealScreen('deal-paid', page, paid);
    // Money that went back in full leaves nothing to activate.
    const thread = new RegExp(`/api/conversations/${conversation}(\\?|$)`);
    await page.route(thread, async (route) => {
      const answer = await route.fetch();
      const body = await answer.json();
      for (const order of body.orders) order.refunded = order.amount;
      await route.fulfill({ response: answer, json: body });
    });
    await page.reload();
    await expect(paid.locator('.stage')).toHaveText(t.paidStage);
    await expect(paid.getByText(t.checkActivation)).toHaveCount(0);
    // The open chat also reads by itself, so an answer may still be on its way through the route.
    await page.unrouteAll({ behavior: 'wait' });
    await page.reload();
    await sees(t.checkActivation, paid);
    await press(button(t.markActive, paid), () => expect(paid.locator('.stage')).toHaveText(t.activeStage));
    await expect(paid.getByText(t.checkActivation)).toHaveCount(0);

    // Reports divide by qualified opportunities and open the ones left out.
    await page.goto('/overview');
    const path = page.getByRole('region', { name: t.repPath });
    const share = new Intl.NumberFormat(locale, { style: 'percent' }).format(1);
    await sees(fill(t.repPaidShare, { share }), path);
    await screen('overview-qualified');
    const facts = path.locator('dl');
    await press(facts.getByRole('link').first(), () =>
      expect(page.getByRole('heading', { name: t.repQualified, exact: true })).toBeVisible(),
    );
    await sees('Evening course');
    await page.goBack();
    await press(facts.getByRole('link').last(), () =>
      expect(page.getByRole('heading', { name: t.repLeftOut, exact: true })).toBeVisible(),
    );
    await sees(t.aSupportMatter);
    await screen('records-left-out');
    await page.goto('/overview/team');
    // The deal stays with whoever had the chat when it was opened, also after the chat moved on.
    await expect(page.getByRole('row', { name: /Rana One/ })).toContainText('1/1');
    await screen('team-qualified');

    // A manager of one team may read the stages but not change them.
    await page.route('**/api/stages', async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ json: { ...(await answer.json()), mayEdit: false } });
    });
    await page.goto('/settings/stages');
    await sees(t.stagesLead);
    await expect(summary(t.stageEdit)).toHaveCount(0);
    await expect(button(new RegExp(`^${t.stageHide}: `))).toHaveCount(0);
    await screen('stages-read');

    // The log says what was done, and by whom.
    await page.goto('/settings/activity');
    for (const said of [t.did_stages, t.did_dealExcluded, t.did_dealIncluded]) await sees(said);

    // An agent finds no such setting, and the address answers with a refusal in words.
    await rana.page.goto('/settings');
    await expect(rana.page.getByRole('link', { name: t.stagesTitle, exact: true })).toHaveCount(0);
    await rana.page.goto('/settings/stages');
    await sees(t.denied, rana.page);

    writeFileSync(info.outputPath(`clicks-${locale}.txt`), log.join('\n'));
    expect(problems).toEqual([]);
    for (const { context } of [owner, rana]) await context.close();
  });

  test(`PH-D3, PH-R7 · long names stay inside every screen, and the board settles a duplicate, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const problems: string[] = [];
    const { page, post, context } = await signUp(browser, origin, 'Nour Owner', { locale, theme, problems });
    const { id: workspace } = await post('/api/workspace', {
      action: 'create',
      name: 'Harbour bicycles',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const act = (action: object) => post('/api/workspace', action, workspace);
    const stages = (action: object) => post('/api/stages', action, workspace);
    const settings = async () =>
      (await page.request.get('/api/stages', { headers: { 'x-workspace': workspace } })).json();
    const kept = async (kind: string) =>
      (await settings()).stages.find((stage: { kind: string }) => stage.kind === kind).id as string;
    const conversation = (await whole(page.request, workspace)).conversations[0].id as string;
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const word = (english: string, arabic: string) => (locale === 'ar' ? arabic : english);
    // The longest a business may write, with nowhere to break it.
    const long = {
      en: 'Werkstattterminbestätigungsrückmeldungserwartungszeitraumende'.slice(0, 60),
      ar: 'بانتظار_تأكيد_الورشة_لموعد_التجربة_والتسليم_في_الفرع_الرئيسي'.slice(0, 60),
    };
    const next = `${word('Send the map:', 'أرسل الخريطة:')} https://example.test/${'a'.repeat(150)}`;

    // One stage of each kind leaves one likely move, and its button uses the word of the business.
    const deal = async (name: string) =>
      (await act({ action: 'opportunity', conversation, name })).id as string;
    const first = await deal('City bicycle');
    await stages({
      action: 'save',
      id: await kept('Interested'),
      en: 'Test ride booked',
      ar: 'حُجزت تجربة القيادة',
      nextEn: null,
      nextAr: null,
    });
    await page.goto(`/inbox/${conversation}?deal=${first}`);
    const card = page.getByRole('article', { name: 'City bicycle', exact: true });
    const ride = word('Test ride booked', 'حُجزت تجربة القيادة');
    await expect(card.getByRole('button', { name: t.markInterested, exact: true })).toHaveCount(0);
    await card.getByRole('button', { name: fill(t.moveToStage, { stage: ride }), exact: true }).click();
    await expect(card.locator('.stage')).toHaveText(ride);

    await stages({ action: 'add', kind: 'Interested', ...long, nextEn: next, nextAr: next });
    for (let step = 1; step <= 6; step++)
      await stages({
        action: 'add',
        kind: 'Interested',
        en: `Visit number ${step}`,
        ar: `الزيارة رقم ${step}`,
        nextEn: null,
        nextAr: null,
      });
    const longest = (await settings()).stages.find((stage: { en: string }) => stage.en === long.en).id;
    await act({ action: 'stage', opportunity: first, stage: longest });
    const second = await deal('City bicycle');
    await page.reload();
    await expect(card.first().locator('.stage')).toHaveText(long[locale]);
    await screen('long-deal');
    await page.setViewportSize({ width: 360, height: 900 });
    await page.getByRole('button', { name: t.customerAndOffers, exact: true }).click();
    for (const each of await card.all())
      expect(await each.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(
        0,
      );
    await page.screenshot({ path: info.outputPath(`long-deal-sheet-${locale}.png`) });
    await page.goto('/settings/stages');
    await screen('long-stages');
    await page.goto('/sales');
    await expect(page.locator('.stage').getByText(long[locale])).toBeVisible();
    await screen('long-sales');
    await page.goto('/sales?view=board');
    await expect(page.getByRole('region', { name: long[locale], exact: true })).toBeVisible();
    await screen('long-board');

    // On the board, the same two marks as beside the chat.
    const fresh = page.getByRole('region', { name: t.new, exact: true });
    await fresh
      .getByRole('combobox', { name: fill(t.moveTo, { name: 'City bicycle' }), exact: true })
      .selectOption({ label: t.leaveOut });
    const dialog = page.getByRole('dialog', { name: t.leaveOut });
    await dialog.getByRole('combobox', { name: t.leaveOutAs }).selectOption('duplicate');
    await dialog.getByLabel(t.leaveOutReason, { exact: true }).fill('Asked twice');
    await screen('board-leave-out');
    await dialog.getByRole('button', { name: t.leaveOutSave, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(fresh.getByText(t.leftOutDuplicate, { exact: true })).toBeVisible();
    const seen = await (
      await page.request.get(`/api/conversations/${conversation}`, { headers: { 'x-workspace': workspace } })
    ).json();
    expect(seen.opportunities.find(({ id }: { id: string }) => id === second)).toMatchObject({
      excluded_as: 'duplicate',
      excluded_reason: 'Asked twice',
      excluded_by: 'Nour Owner',
    });
    await fresh.getByRole('button', { name: `${t.countAgain}: City bicycle`, exact: true }).click();
    await expect(fresh.getByText(t.leftOutDuplicate, { exact: true })).toHaveCount(0);

    // Every stage it may go to is offered while a card is in the air, and each stays wide enough to read.
    await page.setViewportSize({ width: 1280, height: 800 });
    // A card is also taken by its name, and letting go of it there does not open the conversation.
    const grip = fresh.getByRole('link', { name: 'City bicycle', exact: true });
    await grip.scrollIntoViewIfNeeded();
    const box = (await grip.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 60, { steps: 6 });
    const places = page.locator('.board-tray > div');
    await expect(places).toHaveCount(9);
    const narrow = await places.evaluateAll(
      (items) => items.filter((item) => item.clientWidth < 120 || item.scrollWidth > item.clientWidth).length,
    );
    expect(narrow, 'places that are too narrow for their name').toBe(0);
    await page.screenshot({ path: info.outputPath(`long-tray-${locale}.png`) });
    await page.mouse.move(box.x + 8, box.y + 4, { steps: 3 });
    await page.mouse.up();
    await expect(places).toHaveCount(0);
    await expect(page).toHaveURL(/\/sales\?view=board/);

    expect(problems).toEqual([]);
    await context.close();
  });
}
