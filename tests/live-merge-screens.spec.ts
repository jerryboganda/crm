import { expect, test, type Locator, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import type { Contact, ContactRecord } from '../src/records';
import { live } from '../playwright.config';
import { button, liveApp } from './live-app';
import { checkScreen } from './screens';

test.use({ baseURL: live.origin, actionTimeout: 20_000 });
const app = liveApp(test);

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-D1 PH-D4 PH-D6 · staff compare two profiles, merge them, undo it and keep each chat's consent, in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const { workspace, read, customer } = await app.shop(page, locale);
    const post = (path: string, data: object) => app.post(page, path, data, workspace);
    const profile = async (name: string): Promise<Contact> => {
      const { rows } = await read(`/api/contacts?q=${encodeURIComponent(name)}`);
      return ((await read(`/api/contacts/${rows[0].id}`)) as ContactRecord).contact;
    };
    const named = locale === 'ar' ? ['ليلى نور', 'ليلى من العمل'] : ['Layla Nour', 'Layla at work'];
    for (const name of named) await customer(name).says(`Hello from ${name}`);
    const [first, second] = [await profile(named[0]), await profile(named[1])];
    const details = { action: 'profile', language: null, interests: [] };
    await post(`/api/contacts/${first.id}`, {
      ...{ ...details, name: named[0], country: 'EG', interests: ['Tandems'] },
      revision: first.updated_at,
    });
    await post(`/api/contacts/${second.id}`, {
      ...{ ...details, name: named[1], country: 'GB', interests: ['Helmets'] },
      revision: second.updated_at,
    });

    // Nothing is said while nothing is shared.
    await page.goto('/customers');
    await expect(page.getByRole('link', { name: named[0] })).toBeVisible();
    await expect(page.getByText(t.maybeSamePerson)).toHaveCount(0);

    // Staff write down the other number as people write it here, without a plus or a country code.
    const { value: number } = second.identities[0];
    await post(`/api/contacts/${first.id}`, { action: 'add-phone', value: `0${number.slice(3)}` });
    await page.reload();
    const suggestions = page.locator('summary').filter({ hasText: t.maybeSamePerson });
    await suggestions.focus();
    await page.keyboard.press('Enter');
    const compare = (within: Page | Locator, name: string) =>
      within.getByRole('link', { name: new RegExp(`${t.compareProfiles}.*${name}`) });
    await expect(compare(page, named[1])).toBeVisible();
    // A list that was cut says so.
    const list = '**/api/contacts/matches';
    await page.route(list, async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...(await answer.json()), more: true } });
    });
    await page.reload();
    await suggestions.click();
    await expect(page.locator('summary').getByText(/\(\D*1\+\D*\)/)).toBeVisible();
    await expect(page.getByText(t.moreSamePeople)).toBeVisible();
    await screen('customers-suggested');
    await page.unrouteAll({ behavior: 'wait' });
    await compare(page, named[1]).focus();
    await page.keyboard.press('Enter');

    // Side by side. Nothing is chosen for anybody, and nothing merges while a choice is missing.
    await expect(page.getByRole('heading', { name: t.compareTitle })).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(4);
    await expect(page.locator('#main input:checked')).toHaveCount(0);
    // A word in the other script starts at the same edge as everything else in its column.
    const edges = await page.locator('td', { hasText: 'Tandems' }).evaluate((cell) => {
      const [box, word] = [cell, cell.querySelector('bdi')!].map((one) => one.getBoundingClientRect());
      return document.dir === 'rtl' ? box.right - word.right : word.left - box.left;
    });
    expect(edges).toBeLessThan(24);
    await screen('compare');
    await button(page, t.mergeProfiles).click();
    await expect(page).toHaveURL(/\/compare\//);
    expect((await profile(named[1])).id).toBe(second.id);
    const country = (code: string) => new Intl.DisplayNames(locale, { type: 'region' }).of(code)!;
    await page.getByRole('radio', { name: named[0] }).focus();
    await page.keyboard.press('Space');
    await page.getByRole('radio', { name: country('GB') }).check();
    await button(page, t.mergeProfiles).click();
    await expect(page.getByText(t.peopleMerged)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/customers/${first.id}$`));

    // One person now: both chats, the chosen country, every interest, and the merge on record.
    const same = page.getByRole('region', { name: t.samePerson, exact: true });
    await expect(same.getByText(named[1], { exact: true })).toBeVisible();
    const joined = await profile(named[0]);
    expect(joined.conversations).toHaveLength(2);
    expect(joined).toMatchObject({ country: 'GB', interests: ['Tandems', 'Helmets'] });

    // An answer belongs to one chat. The other says that it has none.
    const consent = page.getByRole('region', {
      name: locale === 'en' ? 'Outreach consent' : 'الموافقة على التواصل',
    });
    const words =
      locale === 'en'
        ? { yes: 'Opted in', none: 'No confirmed consent', save: 'Record consent' }
        : { yes: 'وافق على التواصل', none: 'لا توجد موافقة مؤكدة', save: 'تسجيل الموافقة' };
    await expect(consent.locator('dd').getByText(words.none)).toHaveCount(6);
    await consent.locator('summary').first().click();
    await consent.locator('select[name=status]').selectOption('opt-in');
    await consent.locator('input[name=source]').fill('Ticked the box in the shop');
    await button(consent, words.save).click();
    await expect(consent.locator('dd').getByText(words.yes)).toHaveCount(1);
    await expect(consent.locator('dd').getByText(words.none)).toHaveCount(5);
    for (const { value } of [first.identities[0], second.identities[0]])
      await expect(consent.getByRole('listitem').getByText(value).first()).toBeVisible();
    await screen('merged-profile');

    // A link to the profile that went away leads to the person.
    await page.goto(`/customers/${second.id}`);
    await expect(page).toHaveURL(new RegExp(`/customers/${first.id}$`));

    // Separate again. The dialog closes with Escape and nothing happens.
    const undo = same.getByRole('button', { name: `${t.undoMerge}: ${named[1]}` });
    await undo.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(t.undoMergeHelp)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await undo.click();
    await button(dialog, t.undoMerge).click();
    await expect(page.getByText(t.mergeUndone)).toBeVisible();
    expect((await profile(named[1])).id).toBe(second.id);
    expect(await profile(named[0])).toMatchObject({ country: 'EG', interests: ['Tandems'] });

    // The profile suggests the other one again, also beside the chat, until somebody says no.
    const maybe = page.getByRole('region', { name: t.maybeSamePerson, exact: true });
    await expect(compare(maybe, named[1])).toBeVisible();
    await page.goto(`/inbox/${first.conversations[0].id}`);
    await expect(compare(maybe, named[1])).toBeVisible();
    await compare(maybe, named[1]).click();
    await button(page, t.notSamePerson).click();
    await expect(page.getByText(t.keptApart)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/customers/${first.id}$`));
    await same.locator('summary').getByText(t.notSamePeople).click();
    const again = same.getByRole('button', { name: `${t.suggestPairAgain}: ${named[1]}` });
    await expect(again).toBeVisible();
    await screen('kept-apart');

    // An account that somebody else has is one more reason to look, so the suggestions are asked for again.
    const [record, accounts] = [`**/api/contacts/${first.id}`, '**/api/accounts'];
    await page.route(record, async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...(await answer.json()), site: true } });
    });
    await page.route(accounts, (route) => route.fulfill({ status: 409, json: { error: 'accountTaken' } }));
    await page.reload();
    await page.locator('summary').getByText(t.findAccount, { exact: true }).click();
    const asked = page.waitForRequest((request) => request.url().endsWith(`/${first.id}/matches`));
    await button(page, t.findAccount).click();
    await asked;
    await expect(page.getByText(t.accountTaken)).toBeVisible();
    await page.unrouteAll({ behavior: 'wait' });
    await page.reload();

    // An old address of the comparison says why there is nothing to compare.
    expect(problems.filter((text) => !/status of 409/.test(text))).toEqual([]);
    await page.goto(`/customers/${first.id}/compare/${second.id}`);
    await expect(page.getByText(t.compareGone)).toBeVisible();
    await page.getByRole('link', { name: t.backToCustomer }).click();
    await same.locator('summary').getByText(t.notSamePeople).click();
    await again.click();
    await expect(compare(maybe, named[1])).toBeVisible();

    // Without an answer the screens say so, and one button asks again.
    const matches = '**/api/contacts/*/matches*';
    await page.route(matches, (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
    await page.reload();
    await expect(same.getByText(t.samePersonError)).toBeVisible();
    await page.goto(`/customers/${first.id}/compare/${second.id}`);
    await expect(page.getByText(t.recordError)).toBeVisible();
    await page.unroute(matches);
    await button(page, t.retry).click();
    await expect(button(page, t.mergeProfiles)).toBeVisible();
    expect(problems.filter((text) => !/status of (404|409|503)/.test(text))).toEqual([]);
  });
