import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { answersItself } from './agent-shop';
import { fakeAi } from './fake-ai';
import { asOwner, takesTurns } from './people';
import { checkScreen } from './screens';

takesTurns(test);
test.skip(!process.env.CRM_TEST_OWNER_URL, 'needs a database that the spec can reach as well');
test.use({ actionTimeout: 20_000 });

for (const [locale, theme, t, says, colour] of [
  ['en', 'light', en, 'I do long rides, 40 km', 'Red'],
  ['ar', 'dark', ar, 'بركب مسافات طويلة ٤٠ كم', 'أحمر'],
] as const)
  test(`PH-AI6 · in ${locale} staff read what the agent noted, follow it to its message and put it right`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const origin = new URL(info.project.use.baseURL!).origin;
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    let workspace = '';
    const post = async (path: string, data: object) => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const { user } = await post('/api/auth/sign-up/email', {
      email: `notes-${crypto.randomUUID()}@example.test`,
      name: 'Lina Owner',
      password: 'notes-screen-only-password',
    });
    const business = { currency: 'GBP', timeZone: 'UTC', template: 'retail' };
    workspace = (
      await post('/api/workspace', { action: 'create', name: 'Corner Bikes', locale, ...business })
    ).id;
    const service = await fakeAi();
    await answersItself({ owner: user, workspace }, service);
    const inbox = await page.request.get('/api/inbox?queue=all', { headers: { 'x-workspace': workspace } });
    const [{ conversation }] = (await inbox.json()).rows;
    const message = crypto.randomUUID();
    await asOwner(
      `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,$2,$3,'incoming',$4)`,
      [workspace, message, conversation, says],
    );
    await asOwner(
      'insert into agent_chats (workspace_id,conversation_id) values ($1,$2) on conflict do nothing',
      [workspace, conversation],
    );
    await page.goto(`/inbox/${conversation}`);
    const card = page.locator('section', { has: page.getByRole('heading', { name: t.notesTitle }) }).last();
    await expect(card).toContainText(t.notesEmpty);

    const at = new Date(Date.now() + 3 * 86_400_000).toISOString();
    // The card fills by itself while the chat is open.
    await asOwner(
      'update agent_chats set notes=$2::jsonb,notes_version=notes_version+1 where conversation_id=$1',
      [
        conversation,
        JSON.stringify({
          intent: { purpose: 'purchase', message },
          details: [{ name: locale === 'en' ? 'Rides' : 'الاستخدام', said: says, message }],
          product: {
            name: 'Road bike',
            why: locale === 'en' ? 'Made for long rides' : 'للمسافات الطويلة',
            message,
          },
          followup: { said: says, at, message },
        }),
      ],
    );
    await expect(card).toContainText('Road bike');
    await expect(card).toContainText(t.wantsPurchase);
    await expect(card).toContainText(t.notesUnknown);
    await checkScreen(page, 'notes', (file) => info.outputPath(`${file}-${locale}.png`));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme === 'light' ? 'dark' : 'light' });
    await checkScreen(page, 'notes-turned', (file) => info.outputPath(`${file}-${locale}.png`));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });

    await card.getByRole('link', { name: t.notesMessage }).first().focus();
    await page.keyboard.press('Enter');
    // The address lets go of the message at once, so the mark on it is what stays.
    await expect(page.locator('.message.is-sought')).toContainText(says);

    const change = card.getByRole('button', { name: t.notesEdit, exact: true });
    await change.focus();
    await page.keyboard.press('Enter');
    await expect(card.getByLabel(t.notesIntent)).toBeFocused();
    await card.getByLabel(t.notesIntent).selectOption('question');
    await card.getByRole('button', { name: t.notesAddDetail, exact: true }).click();
    await card
      .getByLabel(t.notesDetailName, { exact: true })
      .last()
      .fill(locale === 'en' ? 'Colour' : 'اللون');
    await card.getByLabel(t.notesDetailSaid, { exact: true }).last().fill(colour);

    // Something new comes in while the form is open. What was typed stays, and nothing newer is overwritten.
    await asOwner(
      'update agent_chats set notes_version=notes_version+1,notes=notes||$2::jsonb where conversation_id=$1',
      [conversation, JSON.stringify({ product: { name: 'City bike', why: '', message } })],
    );
    await expect(card.getByText(t.notesChanged)).toBeVisible();
    await expect(card.getByLabel(t.notesDetailSaid, { exact: true }).last()).toHaveValue(colour);
    await card.getByRole('button', { name: t.notesRenew, exact: true }).click();
    await expect(card.getByLabel(t.agentRecommended, { exact: true })).toHaveValue('City bike');
    await card.getByRole('button', { name: t.notesAddDetail, exact: true }).click();
    await card
      .getByLabel(t.notesDetailName, { exact: true })
      .last()
      .fill(locale === 'en' ? 'Colour' : 'اللون');
    await card.getByLabel(t.notesDetailSaid, { exact: true }).last().fill(colour);
    await card.getByRole('button', { name: t.notesKeep, exact: true }).click();
    await expect(page.getByText(t.notesKept)).toBeVisible();
    await expect(card).toContainText(colour);
    await expect(card).toContainText(t.notesByPerson);
    await expect(card).toContainText('Lina Owner');
    await checkScreen(page, 'notes-kept', (file) => info.outputPath(`${file}-${locale}.png`));

    // On a phone the notes lie in a sheet over the chat, which lets go of it to show a message.
    await page.setViewportSize({ width: 360, height: 780 });
    await page.getByRole('button', { name: t.customerAndOffers, exact: true }).click();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme });
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`notes-sheet-360-${locale}-${colorScheme}.png`) });
    }
    await card.getByRole('link', { name: t.notesMessage }).first().click();
    await expect(page.locator('.message.is-sought')).toBeInViewport();
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('button', { name: t.customerAndOffers, exact: true }).click();
    await card.getByRole('button', { name: t.notesEdit, exact: true }).click();
    await expect(card.getByLabel(t.notesIntent)).toBeVisible();
    await checkScreen(page, 'notes-form', (file) => info.outputPath(`${file}-${locale}.png`));
    expect(problems).toEqual([]);
    await service.stop();
  });
