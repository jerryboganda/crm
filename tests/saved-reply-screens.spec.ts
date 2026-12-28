import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

const words = {
  en: {
    edit: 'Change \u2068Opening hours\u2069',
    title: 'Reply title',
    message: 'Reply text',
    save: 'Save changes',
    cancel: 'Cancel',
    archive: 'Archive',
    archived: 'Reply archived.',
    saved: 'Saved. Everyone now uses the new text.',
    taken: 'This language already has an active reply with that title.',
    changed: 'Somebody else changed or archived this reply.',
    insert: 'Insert into draft',
    compose: en.compose,
    library: 'Saved replies',
  },
  ar: {
    edit: 'تعديل \u2068Opening hours\u2069',
    title: 'عنوان الرد',
    message: 'نص الرد',
    save: 'حفظ التعديلات',
    cancel: 'إلغاء',
    archive: 'أرشفة',
    archived: 'تمت أرشفة الرد.',
    saved: 'تم الحفظ. يستخدم الجميع النص الجديد الآن.',
    taken: 'يوجد رد نشط بهذا العنوان في هذه اللغة.',
    changed: 'غيّر شخص آخر هذا الرد أو أرشفه.',
    insert: 'إدراج في المسودة',
    compose: ar.compose,
    library: 'الردود المحفوظة',
  },
};

for (const [locale, theme] of [
  ['en', 'light'],
  ['ar', 'dark'],
] as const)
  test(`PH-C9 · the owner edits a saved reply in its place, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(150_000);
    const t = words[locale];
    const origin = new URL(info.project.use.baseURL!).origin;
    const context = await browser.newContext({
      baseURL: origin,
      reducedMotion: 'reduce',
      colorScheme: theme,
    });
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const page = await context.newPage();
    const faults: string[] = [];
    page.on('pageerror', (error) => faults.push(error.message));
    const post = async (path: string, data: object, workspace = '') => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    await post('/api/auth/sign-up/email', {
      email: `replies-${crypto.randomUUID()}@example.test`,
      name: 'Nour Owner',
      password: 'saved-reply-screen-password',
    });
    const { id } = await post('/api/workspace', {
      action: 'create',
      name: 'Bicycle shop',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const add = (title: string, body: string) =>
      post('/api/saved-replies', { action: 'create', language: 'en', title, body }, id);
    const hours = await add('Opening hours', 'We open at ten.');
    await add('Parking', 'Behind the shop.');

    await page.goto('/settings/replies');
    const edit = page.getByRole('button', { name: t.edit });
    const line = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: t.save }) });
    await edit.focus();
    await page.keyboard.press('Enter');
    await expect(line.getByLabel(t.title)).toBeFocused();
    await expect(line.getByLabel(t.title)).toHaveValue('Opening hours');
    await checkScreen(page, `saved-reply-edit-${locale}`, (file) => info.outputPath(`${file}.png`));

    // Another form would close this one and lose what was typed in it.
    const parking = page.getByRole('listitem').filter({ hasText: 'Behind the shop.' });
    await expect(parking.getByRole('button').first()).toBeDisabled();

    // A name that is taken keeps the words on the screen.
    await line.getByLabel(t.title).fill('Parking');
    await line.getByLabel(t.message).fill('We open at nine.');
    await line.getByRole('button', { name: t.save }).click();
    await expect(line.getByRole('status')).toHaveText(t.taken);
    await expect(line.getByLabel(t.message)).toHaveValue('We open at nine.');
    await line.getByLabel(t.title).fill('Opening hours');
    await line.getByRole('button', { name: t.save }).click();
    await expect(page.getByText(t.saved)).toBeVisible();
    await expect(page.getByText('We open at nine.')).toBeVisible();
    await expect(page.getByText('We open at ten.')).toHaveCount(0);
    await expect(edit).toBeFocused();

    // Another owner's screen edits it first. The words typed here stay until this person has read that.
    const [now] = await (
      await page.request.get('/api/saved-replies', { headers: { 'x-workspace': id } })
    ).json();
    expect(now).toMatchObject({ title: 'Opening hours', body: 'We open at nine.' });
    expect(now.id).not.toBe(hours.id);
    await edit.click();
    await post('/api/saved-replies', { action: 'update', ...now, body: 'We open at eight.' }, id);
    await line.getByLabel(t.message).fill('We open at seven.');
    await line.getByRole('button', { name: t.save }).click();
    await expect(line.getByRole('status')).toContainText(t.changed);
    await expect(line.getByLabel(t.message)).toHaveValue('We open at seven.');
    await line.getByRole('button', { name: t.cancel }).click();
    await expect(page.getByText('We open at eight.')).toBeVisible();

    // Archiving takes a text away from the whole team, so it asks first.
    const question = page.getByRole('dialog');
    await parking.getByRole('button', { name: t.archive }).click();
    await question.getByRole('button', { name: t.cancel }).click();
    await expect(parking).toBeVisible();
    await parking.getByRole('button', { name: t.archive }).click();
    await question.getByRole('button', { name: t.archive }).click();
    await expect(page.getByText(t.archived)).toBeVisible();
    await expect(parking).toHaveCount(0);

    // The new words are what the reply box offers.
    await page.goto('/inbox');
    await page
      .getByRole('link', { name: /Sam Example/ })
      .first()
      .click();
    const library = page.locator('details').filter({ hasText: t.library });
    await library.locator('summary').click();
    await library
      .getByRole('listitem')
      .filter({ hasText: 'Opening hours' })
      .getByRole('button', { name: t.insert })
      .click();
    await expect(page.getByLabel(t.compose)).toHaveValue('We open at eight.');
    expect(faults).toEqual([]);
    await context.close();
  });
