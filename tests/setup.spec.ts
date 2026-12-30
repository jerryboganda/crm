import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const password = 'setup-guide-only-password';
async function signUp(page: Page, name: string) {
  const email = `setup-${crypto.randomUUID()}@example.test`;
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const answer = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin },
    data: { email, name, password },
  });
  expect(answer.ok(), await answer.text()).toBeTruthy();
  return email;
}

for (const [locale, theme, t] of [
  ['en', 'dark', en],
  ['ar', 'light', ar],
] as const)
  test(`S1.09 · an owner finishes setup without help in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const step = (name: string) => page.locator('.guide > li').filter({ hasText: name });
    const settled = (name: string, state: string) =>
      expect(step(name).getByText(state, { exact: true })).toBeVisible();

    await signUp(page, 'Guided Owner');
    await page.goto('/today');
    if (locale === 'ar') await button('العربية').click();
    await page.getByLabel(t.business).fill('Guided shop');
    await button(t.create).click();
    await expect(
      page.getByRole('heading', { name: t.setupTitle.replace('{business}', 'Guided shop') }),
    ).toBeVisible();
    await screen('guide-start');

    await page.getByLabel(t.name, { exact: true }).fill('Canvas tote');
    await page.getByLabel(t.sku, { exact: true }).fill('TOTE-1');
    await page.locator('input[name="price"]').fill('12.50');
    await button(t.saveProduct).click();
    await settled(t.stepCatalogue, t.stepDone);

    const pipeline = step(t.stepPipeline);
    await expect(pipeline.locator('summary')).toBeFocused();
    await pipeline.getByRole('radio', { name: t.pipelineAccess }).check();
    await expect(pipeline.getByText(t.threadAccess, { exact: true })).toBeVisible();
    await screen('guide-pipeline');
    await button(t.savePipeline).click();
    await settled(t.stepPipeline, t.stepDone);

    await button(t.addPractice).click();
    await settled(t.stepChannel, t.stepDone);

    await page.reload();
    await expect(step(t.stepTeam).locator('details')).toHaveAttribute('open', '');
    await button(t.skipStep).click();
    await settled(t.stepTeam, t.stepSkipped);
    await step(t.stepTeam).locator('summary').click();
    const invited = `staff-${crypto.randomUUID()}@example.test`;
    await page.getByLabel(t.email).fill(invited);
    await button(t.invite).click();
    await settled(t.stepTeam, t.stepDone);
    await expect(page.getByLabel(t.linkToShare)).toHaveValue(/#invite=/);
    await screen('guide-invited');

    await step(t.stepReply).locator('summary').click();
    await page.getByRole('link', { name: t.openPractice }).click();
    await page.getByLabel(t.compose).fill('Our canvas tote is in stock.');
    await button(t.send).click();
    await expect(page.locator('.timeline').getByText('Our canvas tote is in stock.')).toBeVisible();

    await page.goto('/today');
    await expect(page.locator('.setup-prompt')).toContainText(
      t.setupReady.replace('{business}', 'Guided shop'),
    );
    await screen('today-unfinished');
    await page.locator('.setup-prompt').click();
    const finish = page.locator('.guide-finish');
    await expect(finish.getByText(t.setupReadyHelp)).toBeVisible();
    await screen('guide-finished');
    await finish.getByRole('button', { name: t.goToday }).click();
    await expect(page.getByRole('heading', { name: t.today, exact: true })).toBeVisible();
    // Its place goes to the next lesson.
    await expect(page.locator('.setup-prompt[href="/setup"]')).toHaveCount(0);

    await page.goto('/settings/team');
    await expect(page.getByRole('heading', { name: t.pendingInvitations })).toBeVisible();
    await expect(page.getByText(t.inviteDemo)).toBeVisible();
    await page.getByRole('button', { name: `${t.inviteLink}: ${invited}` }).click();
    await expect(page.getByLabel(`${t.linkToShare}: ${invited}`)).toHaveValue(/#invite=/);
    await screen('team-pending');
    await page.getByRole('button', { name: `${t.inviteCancel}: ${invited}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: t.inviteCancel }).click();
    await expect(page.getByText(invited)).toHaveCount(0);
    expect(problems).toEqual([]);
  });

test('S1.01 · a lost answer while creating a business is retried without a duplicate', async ({ page }) => {
  await signUp(page, 'Unlucky Owner');
  await page.goto('/today');
  await page.getByLabel(en.business).fill('Only one shop');
  await page.getByLabel(en.currency).selectOption('EGP');
  let lose = true;
  await page.route('**/api/workspace', async (route) => {
    if (!lose || route.request().method() !== 'POST') return route.fallback();
    lose = false;
    await route.fetch();
    await route.abort();
  });
  const create = page.getByRole('button', { name: en.create });
  await create.click();
  await expect(page.getByRole('status')).toHaveText(en.noAnswer);
  await create.click();
  await expect(page.getByRole('heading', { name: 'Get Only one shop ready' })).toBeVisible();
  const { workspaces } = await (await page.request.get('/api/workspace')).json();
  expect(workspaces).toHaveLength(1);
  expect(workspaces[0].currency).toBe('EGP');
});

test('S1.01 · an invitation link explains itself to someone who is signed out', async ({ page, browser }) => {
  await signUp(page, 'Inviting Owner');
  await page.goto('/today');
  await page.getByLabel(en.business).fill('Inviting shop');
  await page.getByRole('button', { name: en.create }).click();
  await page.goto('/settings/team');
  const email = `invited-${crypto.randomUUID()}@example.test`;
  await page.getByLabel(en.email).fill(email);
  await page.getByLabel(en.role).selectOption('manager');
  await page.getByRole('button', { name: en.invite }).click();
  const link = await page.getByLabel(en.linkToShare).inputValue();
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const visitor = await context.newPage();
    await visitor.goto(link);
    await expect(visitor.getByText(en.invitationNotice)).toBeVisible();
    await visitor.getByRole('button', { name: en.signUp }).click();
    await visitor.getByLabel(en.name, { exact: true }).fill('Invited Manager');
    await visitor.getByLabel(en.email).fill(email);
    await visitor.getByLabel(en.password).fill(password);
    await visitor.getByRole('button', { name: en.signUp }).click();
    await visitor.getByRole('button', { name: en.accept }).click();
    await expect(visitor.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
    await visitor.goto('/setup');
    await expect(visitor.getByText(en.denied)).toBeVisible();
    await visitor.goto(link);
    await visitor.getByRole('button', { name: en.accept }).click();
    await expect(visitor.getByRole('status')).toHaveText(en.invitationClosed);
  } finally {
    await context.close();
  }
});
