import { expect, test, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

test.describe.configure({ mode: 'parallel' });

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

/** One business with its owner, and the shortest way to let more people in. */
async function business(
  browser: Browser,
  info: TestInfo,
  locale: 'en' | 'ar',
  colorScheme: 'light' | 'dark',
) {
  const origin = new URL(info.project.use.baseURL!).origin;
  const faults: string[] = [];
  const enter = async (name: string) => {
    const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme });
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const page = await context.newPage();
    page.on('pageerror', (error) => faults.push(error.message));
    const send = (path: string, data: object, workspace = '') =>
      page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
    const post = async (path: string, data: object, workspace = '') => {
      const answer = await send(path, data, workspace);
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const email = `staff-${crypto.randomUUID()}@example.test`;
    await post('/api/auth/sign-up/email', { email, name, password: 'staff-screen-password' });
    return { name, page, send, post, email, context };
  };
  const owner = await enter('Nour Owner');
  const { id } = await owner.post('/api/workspace', {
    action: 'create',
    name: 'Shared bicycles',
    locale,
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  });
  const act = (data: object) => owner.post('/api/workspace', data, id);
  await act({ action: 'routing', autoAssign: false, awayReply: { on: false, en: '', ar: '' } });
  const join = async (name: string, role: string) => {
    const person = await enter(name);
    const { url } = await act({ action: 'invite', email: person.email, role });
    await person.post('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, id);
    return person;
  };
  const idOf = async (name: string): Promise<string> =>
    (await whole(owner.page.request, id)).staff.find((one: { name: string }) => one.name === name).user_id;
  return { id, owner, act, join, idOf, faults };
}
/** What a request that goes round the screen gets back. */
const refusal = async (answer: { status: () => number; json: () => Promise<{ error?: string }> }) => [
  answer.status(),
  (await answer.json()).error,
];
const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true });
const lineOf = (page: Page, name: string) => page.locator('.lines > li').filter({ hasText: name });

for (const [locale, theme, t] of looks) {
  test(`PH-W2 · the owner changes roles and teams, names an admin and hands the business over in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const { id, owner, act, join, idOf, faults } = await business(browser, info, locale, theme);
    const [omar, rana] = [await join('Omar Lead', 'manager'), await join('Rana One', 'agent')];
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const north = (await act({ action: 'team', name: 'North', members: [] })).id;
    await act({ action: 'team', name: 'South', members: [] });

    // An agent becomes the supervisor of one team, without a mouse.
    const { page } = owner;
    await page.goto('/settings/team');
    const row = lineOf(page, 'Rana One');
    await row.locator('summary').focus();
    await page.keyboard.press('Enter');
    const role = row.getByLabel(t.role);
    await expect(role).toHaveValue('agent');
    await expect(row.getByRole('checkbox', { name: t.mayVerify })).not.toBeChecked();
    await role.selectOption('manager');
    await expect(row.getByRole('checkbox', { name: t.mayVerify })).toBeChecked();
    await row.getByLabel(t.managerAccess).selectOption('teams');
    await expect(row.getByText(t.noTeamsPicked)).toBeVisible();
    await row.getByRole('checkbox', { name: 'North' }).focus();
    await page.keyboard.press('Space');
    await expect(row.getByText(t.noTeamsPicked)).toHaveCount(0);
    await row.getByRole('checkbox', { name: t.mayExport }).focus();
    await page.keyboard.press('Space');
    await checkScreen(page, 'person', shot);
    // Two teams and the three rights: payments, targets and files.
    await expect(row.getByRole('checkbox', { name: t.mayTarget })).not.toBeChecked();
    await expect(row.getByRole('checkbox')).toHaveCount(5);
    await button(row, t.saveFlow).focus();
    await page.keyboard.press('Enter');
    await expect(row.getByText(`${t.ownTeams}: North`)).toBeVisible();
    await expect(page.locator('.toast').getByText(t.saved, { exact: true })).toBeVisible();

    // The second admin has the owner's pages. Closing and handing over stay with the owner, on screen and off it.
    const lead = lineOf(page, 'Omar Lead');
    await lead.locator('summary').click();
    await lead.getByLabel(t.role).selectOption('admin');
    await expect(lead.getByText(t.roleAdminHelp)).toBeVisible();
    await expect(lead.getByRole('checkbox', { name: t.mayVerify })).toHaveCount(0);
    await button(lead, t.saveFlow).click();
    await expect(lead.locator('.small').getByText(t.admin, { exact: true })).toBeVisible();
    await omar.page.goto('/settings/data');
    await expect(omar.page.getByText(fill(t.dataCloseOwner, { name: 'Nour Owner' }))).toBeVisible();
    await expect(button(omar.page, t.dataCloseNow)).toHaveCount(0);
    await checkScreen(omar.page, 'admin-data', shot);
    expect(
      await refusal(await omar.send('/api/data', { action: 'close', name: 'Shared bicycles' }, id)),
    ).toEqual([403, 'ownerOnly']);
    await omar.page.goto('/settings/team');
    await expect(lineOf(omar.page, 'Rana One').locator('summary')).toBeVisible();
    await expect(lineOf(omar.page, 'Nour Owner').getByRole('button')).toHaveCount(0);
    await expect(lineOf(omar.page, 'Omar Lead').getByRole('button')).toHaveCount(0);
    await expect(omar.page.getByText(t.handBusiness, { exact: true })).toHaveCount(0);
    const grab = { action: 'transfer-ownership', member: await idOf('Rana One'), name: 'Shared bicycles' };
    expect(await refusal(await omar.send('/api/workspace', grab, id))).toEqual([403, 'ownerOnly']);
    expect(await refusal(await rana.send('/api/workspace', grab, id))).toEqual([403, 'denied']);

    // A team goes away and comes back. The admin does it.
    await omar.page.goto('/settings/teams');
    await omar.page.locator('summary').getByText('North', { exact: true }).click();
    await omar.page.getByRole('button', { name: `${t.archiveTeam}: North` }).click();
    await expect(omar.page.getByRole('dialog').getByText(t.archiveTeamConfirm)).toBeVisible();
    await button(omar.page.getByRole('dialog'), t.archiveTeam).click();
    const back = omar.page.getByRole('button', { name: `${t.restoreTeam}: North` });
    await expect(back).toBeVisible();
    await expect(omar.page.locator('summary').getByText('North', { exact: true })).toHaveCount(0);
    await checkScreen(omar.page, 'archived-team', shot);
    await button(omar.page.locator('main'), t.addTeam).click();
    const added = omar.page.getByRole('region', { name: t.addTeam, exact: true });
    await added.getByLabel(t.teamName).fill('south');
    await button(added, t.saveTeam).click();
    await expect(omar.page.getByText(t.teamNameUsed)).toBeVisible();
    await back.click();
    await expect(omar.page.locator('summary').getByText('North', { exact: true })).toBeVisible();
    expect((await whole(omar.page.request, id)).teams.map((team: { id: string }) => team.id)).toContain(
      north,
    );

    // The business changes hands only when its name is typed as it is.
    await page.locator('summary').getByText(t.handBusiness, { exact: true }).click();
    const form = page.locator('details[open]').filter({ hasText: t.handBusinessHelp });
    await form.getByLabel(t.newOwner).selectOption({ label: 'Omar Lead' });
    const typed = form.getByLabel(fill(t.dataNameAgain, { name: 'Shared bicycles' }));
    await typed.fill('Shared bicycle');
    await button(form, t.handBusiness).click();
    await expect(page.getByText(t.nameDiffers)).toBeVisible();
    await checkScreen(page, 'hand-over', shot);
    await typed.fill('Shared bicycles');
    await button(form, t.handBusiness).click();
    await expect(lineOf(page, 'Nour Owner').getByText(t.admin, { exact: true })).toBeVisible();
    await expect(lineOf(page, 'Omar Lead').getByText(t.owner, { exact: true })).toBeVisible();
    await expect(page.locator('summary').getByText(t.handBusiness, { exact: true })).toHaveCount(0);

    await page.goto('/settings/activity');
    for (const text of [
      t.did_staffRole,
      t.did_staffTeams,
      t.did_staffRights,
      t.did_teamArchived,
      t.did_teamRestored,
      t.did_staffOwner,
      fill(t.activityAbout, { name: 'North' }),
      fill(t.changedHands, { from: t.agent, to: t.manager }),
      fill(t.changedHands, { from: t.admin, to: t.owner }),
      // What somebody may do since then can be read too, and not only that it changed.
      `${t.managerAccess}: ${t.ownTeams}`,
      `${t.teams}: North`,
      `${t.staffMayAlso}: ${t.mayVerify}`,
    ])
      await expect(page.getByText(text).first(), text).toBeVisible();
    await checkScreen(page, 'staff-changes', shot);
    expect(faults).toEqual([]);
    for (const { context } of [owner, omar, rana]) await context.close();
  });

  test(`PH-W3 · a team's supervisor finds only their own team on screen in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const { id, owner, act, join, idOf, faults } = await business(browser, info, locale, theme);
    const lead = await join('Nora North', 'manager');
    const [nick, sara] = [await join('Nick Rep', 'agent'), await join('Sara Rep', 'agent')];
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const team = async (name: string, members: string[]) =>
      (await act({ action: 'team', name, members: await Promise.all(members.map(idOf)) })).id as string;
    const teams = {
      north: await team('North', ['Nora North', 'Nick Rep']),
      south: await team('South', ['Sara Rep']),
    };
    await act({ action: 'member', member: await idOf('Nora North'), scope: 'teams' });
    const all = await whole(owner.page.request, id);
    const conversation = all.conversations[0].id;
    const product = all.products[0].id;
    await act({
      action: 'assign',
      conversation,
      member: await idOf('Nick Rep'),
      team: teams.north,
      note: 'Better placed to help',
    });

    // Handing over: the people and teams of North, and no way out of it.
    const { page } = lead;
    await page.goto(`/inbox/${conversation}`);
    const to = page.getByLabel(t.handOverTo);
    await expect(to).toBeVisible();
    expect(await to.locator('option').allTextContents()).toEqual([
      t.sharedQueue,
      expect.stringContaining('Nick Rep'),
      expect.stringContaining('Nora North'),
    ]);
    expect(await page.getByLabel(t.assignedTeam).locator('option').allTextContents()).toEqual(['North']);
    for (const data of [
      { member: await idOf('Sara Rep') },
      { member: null, team: teams.south },
      { member: null, team: null },
    ])
      expect(
        await refusal(await lead.send('/api/workspace', { action: 'assign', conversation, ...data }, id)),
      ).toEqual([403, 'outsideTeams']);
    // The owner sees the people of the chosen team, and gives a conversation away together with its team.
    await owner.page.goto(`/inbox/${conversation}`);
    const [anyone, ofTeam] = [t.handOverTo, t.assignedTeam].map((name) =>
      owner.page.getByRole('combobox', { name }),
    );
    const offered = anyone.locator('option').filter({ hasText: 'Sara Rep' });
    await expect(anyone.locator('option').filter({ hasText: 'Nick Rep' })).toHaveCount(1);
    await expect(offered).toHaveCount(0);
    await expect(owner.page.getByText(t.holdersOnly)).toBeVisible();
    await checkScreen(owner.page, 'hand-over-people', shot);
    await ofTeam.selectOption({ label: 'South' });
    await expect(offered).toHaveCount(1);
    await anyone.selectOption({ value: await idOf('Sara Rep') });
    await ofTeam.selectOption({ label: 'North' });
    await expect(anyone).toHaveValue('');
    await ofTeam.selectOption({ label: 'South' });
    await anyone.selectOption({ value: await idOf('Sara Rep') });
    await owner.page.getByLabel(t.handOverNote).fill('Better placed to help');
    await owner.page
      .locator('form')
      .filter({ has: anyone })
      .getByRole('button', { name: t.handOver })
      .click();
    await expect(anyone.locator('option:checked')).toHaveText(/Sara Rep/);
    await expect(ofTeam.locator('option:checked')).toHaveText('South');
    // Lent by its holder's team, it can be read here again, and the form says who has it.
    await act({
      action: 'assign',
      conversation,
      member: await idOf('Sara Rep'),
      team: teams.north,
      note: 'Better placed to help',
    });
    await page.reload();
    await expect(to.locator('option:checked')).toHaveText('Sara Rep');
    await checkScreen(page, 'team-hand-over', shot);

    // Both may keep a view of the inbox, and only the owner may put one in everybody's.
    for (const [who, shares] of [
      [page, 0],
      [owner.page, 1],
    ] as const) {
      await who.goto('/inbox');
      await who.locator('summary').getByText(t.filters).click();
      await who.getByLabel(t.stage).selectOption('New');
      await expect(who.getByLabel(t.viewName)).toBeVisible();
      await expect(who.getByLabel(t.shareView)).toHaveCount(shares);
    }

    // What concerns the whole business can be read and not changed.
    await page.goto('/settings/catalogue');
    await expect(page.locator('.lines > li').first()).toBeVisible();
    await expect(page.locator('.lines summary')).toHaveCount(0);
    await page.goto('/settings/answers');
    await expect(page.getByRole('heading', { level: 1, name: t.answersTitle })).toBeVisible();
    await expect(page.getByText(t.answersEmpty)).toBeVisible();
    await expect(page.locator('summary').getByText(t.addAnswer)).toHaveCount(0);
    await page.goto('/overview/campaigns');
    await expect(page.getByText(t.repSpendWhole)).toBeVisible();
    await expect(page.getByRole('columnheader', { name: t.repCost })).toHaveCount(0);
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await checkScreen(page, 'team-campaigns', shot);
    const today = new Date().toISOString().slice(0, 10);
    for (const [path, data] of [
      ['/api/sales', { action: 'count-stock', product, stock: 3 }],
      ['/api/answers', { action: 'save', kind: 'faq', title: 'Repairs', body: 'We repair any bicycle.' }],
      ['/api/spend', { action: 'preview', csv: `source,campaign,date,amount\nmeta,Spring,${today},10` }],
    ] as const)
      expect((await lead.send(path, data, id)).status(), path).toBe(403);

    // The staff report and its filters name North and nobody else.
    await act({
      action: 'assign',
      conversation,
      member: await idOf('Nick Rep'),
      note: 'Better placed to help',
    });
    await page.goto('/overview/team');
    await expect(page.getByRole('rowheader', { name: 'Nick Rep' }).first()).toBeVisible();
    await expect(page.getByText('Sara Rep')).toHaveCount(0);
    await expect(page.locator('option').getByText('South', { exact: true })).toHaveCount(0);
    await checkScreen(page, 'team-results', shot);
    expect(faults).toEqual([]);
    for (const { context } of [owner, lead, nick, sara]) await context.close();
  });

  test(`PH-W4 · each person sees the payments and files their own rights allow in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const { id, owner, act, join, idOf, faults } = await business(browser, info, locale, theme);
    const [lead, rana] = [await join('Omar Lead', 'manager'), await join('Rana One', 'agent')];
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const allow = async (name: string, ...permissions: string[]) =>
      act({ action: 'member', member: await idOf(name), permissions });

    // The owner sells something and writes down that it was paid.
    const all = await whole(owner.page.request, id);
    const conversation = all.conversations[0].id;
    await act({
      action: 'assign',
      conversation,
      member: await idOf('Nour Owner'),
      note: 'Better placed to help',
    });
    const deal = await act({ action: 'opportunity', conversation, name: 'City bicycle' });
    const quote = await act({ action: 'quote', opportunity: deal.id, product: all.products[0].id });
    const { latest } = await (
      await owner.page.request.get(`/api/conversations/${conversation}`, { headers: { 'x-workspace': id } })
    ).json();
    await act({
      action: 'reply',
      conversation,
      text: quote.url,
      lastMessage: latest,
      request: crypto.randomUUID(),
    });
    const { id: payment } = await owner.post(
      '/api/sales',
      {
        action: 'record-payment',
        ref: quote.ref,
        method: 'bank',
        reference: 'BANK-77',
        paidAt: new Date().toISOString(),
      },
      id,
    );
    const approve = { action: 'review-payment', payment, approve: true };
    const file = {
      action: 'request',
      kind: 'sales',
      filters: { grain: 'week', from: '2026-01-01', through: '2026-01-31' },
      fullContacts: false,
    };

    // A manager who keeps the chats and loses both rights.
    await allow('Omar Lead');
    await lead.page.goto('/sales');
    await expect(lead.page.getByRole('heading', { level: 1, name: t.sales })).toBeVisible();
    await expect(lead.page.getByText('City bicycle').first()).toBeVisible();
    await expect(lead.page.getByRole('link', { name: t.toReview })).toHaveCount(0);
    await expect(lead.page.getByRole('link', { name: t.filesTitle })).toHaveCount(0);
    await lead.page.goto('/overview');
    await expect(lead.page.getByRole('navigation', { name: t.overview }).getByRole('link')).not.toHaveCount(
      0,
    );
    await expect(lead.page.getByRole('link', { name: t.filesTitle })).toHaveCount(0);
    await lead.page.goto('/downloads');
    await expect(lead.page.getByText(t.denied)).toBeVisible();
    await lead.page.goto('/sales/review');
    await expect(lead.page.getByText(t.denied)).toBeVisible();
    expect((await lead.send('/api/sales', approve, id)).status()).toBe(403);
    expect((await lead.send('/api/exports', file, id)).status()).toBe(403);

    // An agent who gains both. The chat is the owner's, so the agent confirms the money and opens nothing.
    expect((await rana.send('/api/sales', approve, id)).status()).toBe(403);
    await allow('Rana One', 'verify_payments', 'export_data');
    const { page } = rana;
    await page.goto('/sales');
    await expect(page.getByRole('link', { name: t.filesTitle })).toBeVisible();
    await page.getByRole('link', { name: t.toReview }).click();
    await expect(page.getByText('BANK-77')).toBeVisible();
    await expect(page.getByText(all.products[0].name, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: all.products[0].name })).toHaveCount(0);
    await checkScreen(page, 'agent-verifies', shot);
    await button(page, t.confirmPayment).click();
    await expect(page.getByText(t.nothingToReview)).toBeVisible();
    await page.goto('/downloads');
    await expect(page.getByRole('radio')).toHaveCount(2);
    await expect(page.getByText(t.fileFull)).toHaveCount(0);
    await checkScreen(page, 'agent-files', shot);
    await button(page, t.filePrepare).click();
    await expect(page.locator('.lines').getByText(t.fileSales).first()).toBeVisible();
    expect(faults).toEqual([]);
    for (const { context } of [owner, lead, rana]) await context.close();
  });
}
