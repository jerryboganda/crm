import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { fakeDns } from './fake-dns';
import { png } from './png';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });

const records = new Map<string, string>();
let dns: Awaited<ReturnType<typeof fakeDns>>;
test.beforeAll(async () => {
  dns = await fakeDns(records, Number(new URL(process.env.CRM_TEST_ORIGIN!).port) + 1000);
});
test.afterAll(() => dns.close());

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`S1.03 · an owner brands the business and opens it at its own address in ${locale}`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const saved = () => expect(page.getByText(t.saved, { exact: true })).toBeVisible();
    const logo = page.locator('.rail').getByRole('img', { name: 'Violet books' });
    const leaf = () =>
      page.locator('html').evaluate((root) => {
        const probe = root.appendChild(document.createElement('i'));
        probe.style.color = 'var(--brand)';
        const { color } = getComputedStyle(probe);
        probe.remove();
        return color;
      });

    const origin = new URL(info.project.use.baseURL!).origin;
    const email = `look-${crypto.randomUUID()}@example.test`;
    const password = 'branding-screen-only-password';
    const post = async (path: string, data: object) => {
      const answer = await page.request.post(path, { headers: { origin }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    await post('/api/auth/sign-up/email', { email, name: 'Brand Owner', password });
    const create = (name: string) =>
      post('/api/workspace', {
        action: 'create',
        name,
        locale,
        currency: 'USD',
        timeZone: 'UTC',
        template: 'blank',
      });
    await create('Books');
    await create('Untouched');
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);

    await page.goto('/settings/workspace');
    await expect(page.getByRole('heading', { name: t.businessDetails })).toBeVisible({ timeout: 20_000 });
    await page.getByLabel(t.business, { exact: true }).fill('Violet books');
    await page.getByLabel(t.senderName).fill('Violet team');
    await page.getByLabel(t.currency).selectOption('EGP');
    await page.getByLabel(t.timeZone).selectOption('Africa/Cairo');
    await button(t.saveBusiness).click();
    await saved();
    await screen('settings-business');

    await page.getByRole('link', { name: t.look, exact: true }).click();
    await expect(page.getByRole('heading', { name: t.look })).toBeVisible();
    const file = page.getByLabel(t.chooseLogo);
    await file.setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
    await expect(page.getByText(t.logoUnsupported)).toBeVisible();
    await file.setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(600_000) });
    await expect(page.getByText(t.logoTooLarge)).toBeVisible();
    await file.setInputFiles({
      name: 'logo.png',
      mimeType: 'image/png',
      buffer: png(150, 48, [106, 27, 154]),
    });
    await expect(logo).toBeVisible();
    expect(await logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(150);
    const green = await leaf();
    await page.getByLabel(t.pickColour).fill('#ba68c8');
    await expect(page.getByText(t.colourAdjusted.split('{')[0])).toBeVisible();
    expect(await leaf()).toBe(green);
    await button(t.saveColour).click();
    await saved();
    const violet = await leaf();
    expect(violet).not.toBe(green);
    await screen('settings-look');

    await page.locator('#rail-workspace').selectOption({ label: 'Untouched' });
    await expect(page.getByRole('heading', { name: t.today })).toBeVisible();
    await expect(logo).toHaveCount(0);
    expect(await leaf()).toBe(green);
    await page.locator('#rail-workspace').selectOption({ label: 'Violet books' });
    await expect(logo).toBeVisible();

    await page.goto('/settings/address');
    await page.getByLabel(t.addressName).fill('www');
    await button(t.useAddress).click();
    await expect(page.getByText(t.addressInvalid)).toBeVisible();
    const name = `violet-${crypto.randomUUID().slice(0, 8)}`;
    await page.getByLabel(t.addressName).fill(name);
    await button(t.useAddress).click();
    await expect(page.getByText(t.openOnce)).toBeVisible();

    const domain = `help.${name}.test`;
    await page.locator('[name=host]').fill('not a domain');
    await button(t.addDomain).click();
    await expect(page.getByText(t.addressInvalid)).toBeVisible();
    await page.locator('[name=host]').fill(domain);
    await button(t.addDomain).click();
    await expect(page.getByText(t.domainWaiting)).toBeVisible();
    await button(t.checkNow).click();
    await expect(page.getByText(t.lastChecked.split('{')[0])).toBeVisible();
    await screen('settings-address');
    const proof = page.getByRole('group', { name: t.ownershipRecord });
    records.set(
      await proof.getByRole('textbox', { name: t.recordName }).inputValue(),
      await proof.getByRole('textbox', { name: t.recordValue }).inputValue(),
    );
    await button(t.checkNow).click();
    await expect(page.getByText(t.domainReady)).toBeVisible();
    await screen('settings-address-ready');

    // The client's own address, before anyone has signed in there.
    await page.context().clearCookies({ name: 'crm-locale' });
    const home = `http://${name}.clients.localhost:${new URL(origin).port}`;
    await page.goto(home);
    await expect(page).toHaveTitle(new RegExp('Violet books'));
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.getByRole('img', { name: 'Violet books' })).toBeVisible();
    expect(await leaf()).toBe(violet);
    await screen('own-address-sign-in');
    await page.getByLabel(t.email).fill(email);
    await page.getByLabel(t.password, { exact: true }).fill(password);
    await button(t.signIn).click();
    await expect(page.getByRole('heading', { name: t.today })).toBeVisible();
    await expect(page.locator('#rail-workspace')).toHaveCount(0);
    await screen('own-address-today');
    const seen = await page.evaluate(async () => (await fetch('/api/workspace')).json());
    expect(seen.workspaces.map((workspace: { name: string }) => workspace.name)).toEqual(['Violet books']);
    await page.goto(`${home}/setup/new`);
    await expect(page.getByText(t.newWorkspaceElsewhere)).toBeVisible();
    await page.goto(`${home}/settings/address`);
    await expect(page.getByText(t.addressInUse)).toBeVisible();
    await button(t.removeAddress).last().click();
    await page.getByRole('dialog').getByRole('button', { name: t.removeAddress }).click();
    await expect(page.getByText(domain)).toHaveCount(0);

    await page.goto(`${home}/settings/look`);
    await button(t.removeLogo).click();
    await page.getByRole('dialog').getByRole('button', { name: t.removeLogo }).click();
    await expect(page.locator('.rail').getByText('Violet books')).toBeVisible();
    await button(t.standardColour).click();
    await expect(button(t.standardColour)).toHaveCount(0);

    const other = `other-${crypto.randomUUID()}@example.test`;
    await button(t.account).click();
    await button(t.signOut).click();
    await button(t.signUp).click();
    await page.getByLabel(t.name, { exact: true }).fill('Visitor');
    await page.getByLabel(t.email).fill(other);
    await page.getByLabel(t.password, { exact: true }).fill(password);
    await button(t.signUp).click();
    await expect(
      page.getByRole('heading', { name: t.notInBusiness.replace('{business}', 'Violet books') }),
    ).toBeVisible();
    await screen('own-address-stranger');
    expect(problems.filter((text) => !/40[01]|41[35]/.test(text))).toEqual([]);
  });
