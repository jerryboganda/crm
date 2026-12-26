import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

for (const [locale, theme, t] of looks)
  test(`PH-S7 · a chat changes hands with a reason, and the screen shows who had it and for how long, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const faults: string[] = [];
    const enter = async (from: Browser, name: string) => {
      const context = await from.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
      await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
      const page = await context.newPage();
      page.on('pageerror', (error) => faults.push(error.message));
      const post = async (path: string, data: object, workspace = '') => {
        const answer = await page.request.post(path, {
          headers: { origin, 'x-workspace': workspace },
          data,
        });
        expect(answer.ok(), await answer.text()).toBeTruthy();
        return answer.json();
      };
      const email = `transfer-${crypto.randomUUID()}@example.test`;
      await post('/api/auth/sign-up/email', { email, name, password: 'transfer-screen-password' });
      return { page, post, email, context };
    };
    const owner = await enter(browser, 'Nour Owner');
    const { id } = await owner.post('/api/workspace', {
      action: 'create',
      name: 'Shared bicycles',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const join = async (name: string, role: string) => {
      const person = await enter(browser, name);
      const { url } = await owner.post('/api/workspace', { action: 'invite', email: person.email, role }, id);
      await person.post('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, id);
      return person;
    };
    const [manager, rana] = [await join('Omar Lead', 'manager'), await join('Rana One', 'agent')];
    const { staff, conversations } = await whole(owner.page.request, id);
    const hers = staff.find(({ name }: { name: string }) => name === 'Rana One')!.user_id;
    await owner.post('/api/workspace', { action: 'team', name: 'Repairs', members: [hers] }, id);
    const conversation = conversations[0].id;
    const { page } = manager;
    const button = (name: string, within: Page | ReturnType<Page['locator']> = page) =>
      within.getByRole('button', { name, exact: true });
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    // The name may say that the person is away, so the option is found by it and picked by its value.
    const choose = async (within: ReturnType<Page['locator']>, name: string) => {
      const list = within.getByLabel(t.handOverTo);
      const value = await list.locator('option', { hasText: name }).getAttribute('value');
      await list.selectOption(value);
    };

    // The owner has it from the start, so the manager says why before it moves. Enter does what the button does.
    await page.goto(`/inbox/${conversation}`);
    await expect(
      page.getByRole('complementary', { name: t.customerAndOffers }).getByText(t.transfersNone),
    ).toBeVisible();
    await page.getByLabel(t.compose).fill('It is ready to collect.');
    const composer = page.locator('.composer');
    const why = composer.getByLabel(t.takeOverReason);
    await button(t.takeOver, composer).click();
    await expect(why).toBeFocused();
    await why.fill('   ');
    await button(t.takeOver, composer).click();
    await expect(composer.getByText(fill(t.ownedByOther, { name: 'Nour Owner' }))).toBeVisible();
    await checkScreen(page, 'take-over', shot);
    await why.fill('Nour is at the fair');
    await why.press('Enter');
    await expect(why).toHaveCount(0);
    await expect(page.getByLabel(t.compose)).toHaveValue('It is ready to collect.');
    await expect(page.locator('.timeline').getByText('Nour is at the fair')).toBeVisible();
    // Their own reason is nothing they have yet to read, so the reply can go out at once.
    await expect(button(t.send)).toBeEnabled();

    // Every move says why, also one to another team. Left as it stands, the form asks for nothing.
    const side = page.getByRole('complementary', { name: t.customerAndOffers });
    const reason = side.getByLabel(t.handOverNote);
    await expect(side.getByText(t.handOverOptional)).toBeVisible();
    await side.getByRole('combobox', { name: t.assignedTeam }).selectOption({ label: 'Repairs' });
    await expect(side.getByText(t.handOverHint)).toBeVisible();
    await button(t.handOver, side).click();
    await expect(reason).toBeFocused();
    await reason.fill('The chain is a repair');
    await button(t.handOver, side).click();
    await expect(
      page.locator('.timeline').getByText(fill(t.threadMoved, { by: 'Omar Lead', team: 'Repairs' })),
    ).toBeVisible();

    // The same for another person.
    await choose(side, 'Rana One');
    await expect(side.getByText(t.handOverHint)).toBeVisible();
    await button(t.handOver, side).click();
    await expect(reason).toBeFocused();
    await reason.fill('She knows this frame');
    await button(t.handOver, side).click();
    await expect(
      page.locator('.timeline').getByText(fill(t.threadGiven, { by: 'Omar Lead', to: 'Rana One' })),
    ).toBeVisible();

    // Time and transfers stand beside the conversation.
    const table = side.getByRole('table', { name: t.handlingCaption });
    for (const name of [t.sharedQueue, 'Nour Owner', 'Omar Lead', 'Rana One'])
      await expect(table.getByRole('rowheader', { name, exact: true })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: t.handlingNow })).toBeVisible();
    const opener = side.getByText(fill(t.transfers, { count: new Intl.NumberFormat(locale).format(3) }));
    await opener.press('Enter');
    const lines = side.locator('.transfer');
    await expect(lines).toHaveCount(3);
    await expect(lines.nth(0)).toContainText(fill(t.changedHands, { from: 'Omar Lead', to: 'Rana One' }));
    await expect(lines.nth(0)).toContainText(fill(t.transferHandedOver, { by: 'Omar Lead' }));
    await expect(lines.nth(0)).toContainText('She knows this frame');
    await expect(lines.nth(1)).toContainText(fill(t.transferTeam, { from: t.noTeam, to: 'Repairs' }));
    await expect(lines.nth(1)).toContainText(fill(t.transferTeamBy, { by: 'Omar Lead' }));
    await expect(lines.nth(1)).toContainText('The chain is a repair');
    await expect(lines.nth(2)).toContainText(t.transferTakenOver);
    await expect(lines.nth(2)).toContainText('Nour is at the fair');
    // The panel is built anew when the width changes, so the open list is checked on its own.
    let looked = 0;
    const open = async (on: Page) => {
      const { violations } = await new AxeBuilder({ page: on }).include('.context').analyze();
      expect(violations.map(({ id, nodes }) => `${id} ${nodes[0].html.slice(0, 160)}`)).toEqual([]);
      await on
        .locator('.context section')
        .filter({ has: on.locator('.transfer') })
        .screenshot({ path: shot(`section-${on.viewportSize()!.width}-${(looked += 1)}`) });
    };
    await open(page);
    await checkScreen(page, 'transfers', shot);

    // On a phone the same section is in the sheet. Rana, who has it now, finds it there as well.
    const phone = rana.page;
    await phone.setViewportSize({ width: 360, height: 800 });
    await phone.goto(`/inbox/${conversation}`);
    await button(t.customerAndOffers, phone).click();
    const sheet = phone.getByRole('dialog', { name: t.customerAndOffers });
    const again = sheet.getByRole('table', { name: t.handlingCaption });
    await again.scrollIntoViewIfNeeded();
    await expect(again.getByRole('rowheader', { name: 'Rana One', exact: true })).toBeVisible();
    await sheet.getByText(fill(t.transfers, { count: new Intl.NumberFormat(locale).format(3) })).click();
    await expect(sheet.locator('.transfer')).toHaveCount(3);
    expect(await phone.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(360);
    await phone.screenshot({ path: shot('sheet-360') });
    await open(phone);

    // A customer who came back several times, partly outside opening hours and before transfers were recorded.
    const hours = (elapsed: number, working: number) => ({
      elapsed: elapsed * 3600,
      working: working * 3600,
    });
    const ranaId = await sheet.getByLabel(t.handOverTo).evaluate(
      async (_, place) => {
        const answer = await fetch(`/api/conversations/${place.conversation}`, {
          headers: { 'x-workspace': place.id },
        });
        return (await answer.json()).conversation.assignee as string;
      },
      { conversation, id },
    );
    let waited = false;
    await phone.route(`**/api/conversations/${conversation}`, async (route) => {
      const answer = await route.fetch();
      const record = await answer.json();
      if (!waited) {
        const none = { queue: hours(0, 0), unknown: hours(0, 0), people: [] };
        record.handling = { transfers: [], earlier: false, waits: 0, now: null, all: none };
        return route.fulfill({ response: answer, json: record });
      }
      const at = new Date().toISOString();
      const people = (time: object) => [{ id: ranaId, name: 'Rana One', ...time }];
      const first = record.handling.transfers.at(-1);
      record.handling = {
        ...record.handling,
        transfers: [
          ...record.handling.transfers,
          {
            ...first,
            id: 'first',
            cause: 'carried_over',
            from: null,
            to: 'Nour Owner',
            by: null,
            reason: null,
          },
        ],
        waits: 4,
        now: {
          queue: hours(3, 1),
          unknown: hours(0, 0),
          people: people(hours(2, 2)),
          since: at,
          at,
          running: ranaId,
          openUntil: null,
        },
        all: { queue: hours(30, 8), unknown: hours(5, 4), people: people(hours(12, 6)) },
      };
      await route.fulfill({ response: answer, json: record });
    });
    await phone.reload();
    await button(t.customerAndOffers, phone).click();
    await expect(sheet.getByText(t.handlingNone)).toBeVisible();
    await expect(again).toHaveCount(0);
    waited = true;
    await phone.reload();
    await button(t.customerAndOffers, phone).click();
    const long = (value: number) =>
      new Intl.NumberFormat(locale, { style: 'unit', unit: 'hour', unitDisplay: 'long' }).format(value);
    const cells = (name: string) => again.getByRole('row').filter({ hasText: name }).getByRole('cell');
    await expect(again.getByRole('columnheader')).toHaveText([
      t.handlingWho,
      t.handlingNow,
      fill(t.handlingAll, { count: new Intl.NumberFormat(locale).format(4) }),
    ]);
    await expect(cells(t.sharedQueue).nth(0)).toContainText(long(3));
    await expect(cells(t.sharedQueue).nth(0)).toContainText(fill(t.handlingOpen, { time: long(1) }));
    await expect(cells('Rana One').nth(1)).toContainText(long(12));
    await expect(cells(t.handlingUnknown).nth(1)).toContainText(long(5));
    // The line that the log began with says who had the chat then. It is no transfer, so it is not counted as one.
    await sheet.getByText(fill(t.transfers, { count: new Intl.NumberFormat(locale).format(3) })).click();
    await expect(sheet.locator('.transfer')).toHaveCount(4);
    await expect(sheet.locator('.transfer').last()).toContainText(fill(t.transferHeld, { to: 'Nour Owner' }));
    await open(phone);
    expect(await phone.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(360);
    await phone.unrouteAll({ behavior: 'wait' });

    // An agent who gives a chat away says why as well.
    await choose(sheet, 'Omar Lead');
    await sheet.getByLabel(t.handOverNote).fill('My shift ends');
    await button(t.handOver, sheet).click();
    await expect(phone).toHaveURL(/\/inbox$/);
    expect(faults).toEqual([]);
    for (const { context } of [owner, manager, rana]) await context.close();
  });
