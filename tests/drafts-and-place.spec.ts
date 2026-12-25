import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

test.use({ actionTimeout: 7000 });

const origin = () => process.env.CRM_TEST_ORIGIN ?? 'http://127.0.0.1:3101';

async function send(client: APIRequestContext, data: object, workspace = '') {
  const response = await client.post('/api/workspace', {
    headers: { origin: origin(), 'x-workspace': workspace },
    data,
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

async function shop(page: Page, locale: 'en' | 'ar' = 'en') {
  const signedUp = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin: origin() },
    data: {
      email: `place-${crypto.randomUUID()}@example.test`,
      password: 'place-only-password',
      name: 'Mona Owner',
    },
  });
  expect(signedUp.ok()).toBeTruthy();
  const { id: workspace } = await send(page.request, {
    action: 'create',
    name: 'Bicycle shop',
    template: 'retail',
    locale,
    currency: 'GBP',
    timeZone: 'UTC',
  });
  await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin() }]);
  const { conversations } = await whole(page.request, workspace);
  const read = async (id: string) =>
    (await page.request.get(`/api/conversations/${id}`, { headers: { 'x-workspace': workspace } })).json();
  return {
    workspace: workspace as string,
    chat: conversations[0].id as string,
    read,
    /** Writes numbered messages of uneven length, so a wrong place cannot look right. */
    async talk(chat: string, from: number, to: number) {
      let last = (await read(chat)).latest;
      for (let index = from; index <= to; index++)
        last = (
          await send(
            page.request,
            {
              action: 'reply',
              conversation: chat,
              text: `Message ${index}.${' More about the bicycle.'.repeat(index % 7)}`,
              lastMessage: last,
              request: crypto.randomUUID(),
            },
            workspace,
          )
        ).id;
    },
  };
}

/** The demo holds one chat, so the browser is shown a short copy of it as a second one. */
async function beside(page: Page, chat: string) {
  const other = crypto.randomUUID();
  await page.route(
    (url) => url.pathname.startsWith(`/api/conversations/${other}`),
    async (route) => {
      const address = route.request().url();
      if (address.endsWith('/presence')) return route.fulfill({ json: [] });
      const record = await (await route.fetch({ url: address.replace(other, chat) })).json();
      record.conversation.id = other;
      await route.fulfill({
        json: { ...record, messages: record.messages.slice(0, 1), earlier: false },
      });
    },
  );
  await page.route(
    (url) => url.pathname === '/api/inbox',
    async (route) => {
      const list = await (await route.fetch()).json();
      list.rows.push({ ...list.rows[0], key: other, conversation: other });
      await route.fulfill({ json: list });
    },
  );
  return other;
}

const composer = (page: Page) => page.locator('.composer');
const reply = (page: Page, t = en) => composer(page).getByRole('textbox', { name: t.compose });
const note = (page: Page, t = en) => composer(page).getByRole('textbox', { name: t.note });
const mode = (page: Page, t = en) => composer(page).getByRole('checkbox', { name: t.note });
const button = (within: Page | Locator, name: string) => within.getByRole('button', { name, exact: true });
const row = (page: Page, chat: string) => page.locator(`.thread-row[href^="/inbox/${chat}"]`).first();

/** Gives the box a file the way a paste or a drop does. */
const hand = (page: Page, event: 'paste' | 'drop', text = '') =>
  composer(page)
    .getByRole('textbox')
    .evaluate(
      (element, [kind, words]) => {
        const carried = new DataTransfer();
        carried.items.add(new File(['synthetic'], 'price-list.txt', { type: 'text/plain' }));
        if (words) carried.setData('text/plain', words);
        const given =
          kind === 'paste'
            ? new ClipboardEvent('paste', { clipboardData: carried, bubbles: true, cancelable: true })
            : new DragEvent('drop', { dataTransfer: carried, bubbles: true, cancelable: true });
        element.dispatchEvent(given);
        return given.defaultPrevented;
      },
      [event, text],
    );

test('PH-C11 · an unfinished private note comes back as a note, and never as a reply', async ({ page }) => {
  const { chat, read } = await shop(page);
  const other = await beside(page, chat);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/inbox/${chat}`);
  await reply(page).fill('Yes, it is in stock.');

  // Each has its own words, and nothing is carried over.
  await mode(page).check();
  await expect(note(page)).toHaveValue('');
  await expect(composer(page)).toContainText(en.replyKept);
  await note(page).fill('She asked for a discount twice.');
  await expect(reply(page)).toHaveCount(0);
  await mode(page).uncheck();
  await expect(composer(page)).toContainText(en.noteKept);
  await reply(page).press('Control+z');
  await expect(reply(page)).toHaveValue('Yes, it is in stock.');
  await mode(page).check();
  await expect(note(page)).toHaveValue('She asked for a discount twice.');

  const stillNote = async () => {
    await expect(mode(page)).toBeChecked();
    await expect(note(page)).toHaveValue('She asked for a discount twice.');
    await expect(button(composer(page), en.send)).toHaveCount(0);
  };
  await row(page, other).click();
  await expect(page).toHaveURL(new RegExp(other));
  await expect(reply(page)).toHaveValue('');
  await expect(mode(page)).not.toBeChecked();
  await row(page, chat).click();
  await stillNote();
  await page.reload();
  await stillNote();

  // Saving the note leaves the half-written reply alone, and it can go out without a review.
  await button(composer(page), en.saveNote).click();
  await expect(page.locator('.message.note')).toContainText('She asked for a discount twice.');
  await expect(note(page)).toHaveValue('');
  await mode(page).uncheck();
  await expect(reply(page)).toHaveValue('Yes, it is in stock.');
  await expect(composer(page).getByText(en.changed)).toHaveCount(0);

  // The reverse: a reply goes out and the unfinished note stays.
  await mode(page).check();
  await note(page).fill('Ask Sara about the lock.');
  await mode(page).uncheck();
  await button(composer(page), en.send).click();
  await expect(page.locator('.message.outgoing')).toContainText('Yes, it is in stock.');
  await expect(reply(page)).toHaveValue('');
  await mode(page).check();
  await expect(note(page)).toHaveValue('Ask Sara about the lock.');

  const written = (await read(chat)).messages.map(({ direction, text }: any) => `${direction}: ${text}`);
  expect(written.slice(-2)).toEqual([
    'note: She asked for a discount twice.',
    'outgoing: Yes, it is in stock.',
  ]);

  // A finished note leaves nothing behind, so the chat opens on the reply next time.
  await note(page).fill('');
  await row(page, other).click();
  await expect(page).toHaveURL(new RegExp(other));
  await row(page, chat).click();
  await expect(mode(page)).not.toBeChecked();
});

test('PH-C11 · a note never has to review the latest message, and a stale reply still does', async ({
  page,
}) => {
  const { chat, talk } = await shop(page);
  await page.goto(`/inbox/${chat}`);
  await reply(page).fill('We open at nine.');
  await talk(chat, 1, 1);
  await expect(page.locator('.timeline')).toContainText('Message 1.');
  await expect(button(composer(page), en.send)).toBeDisabled();
  await mode(page).check();
  await expect(button(composer(page), en.reviewLatest)).toHaveCount(0);
  await note(page).fill('Two of us are writing here.');
  await button(composer(page), en.saveNote).click();
  await expect(page.locator('.message.note')).toContainText('Two of us are writing here.');
  await mode(page).uncheck();
  await expect(reply(page)).toHaveValue('We open at nine.');
  await expect(button(composer(page), en.send)).toBeDisabled();
  await button(composer(page), en.reviewLatest).click();
  await button(composer(page), en.send).click();
  await expect(page.locator('.message.outgoing').last()).toContainText('We open at nine.');
});

test('PH-C11 · pasting, dropping, stored files and offers never turn a note into a reply', async ({
  page,
}) => {
  const { chat, workspace, read } = await shop(page);
  await send(page.request, { action: 'opportunity', conversation: chat, name: 'Tote order' }, workspace);
  await page.goto(`/inbox/${chat}`);
  const files = composer(page).locator('details').filter({ hasText: en.attachments });
  await files.locator('summary').click();
  await files.getByLabel(en.chooseFile).setInputFiles({
    name: 'size-guide.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('synthetic size guide'),
  });
  await button(files, en.addFile).click();
  const useStored = button(files, `${en.useInReply}: size-guide.txt`);
  await expect(useStored).toBeVisible();

  await mode(page).check();
  await note(page).fill('Only for us.');
  await expect(files).toContainText('size-guide.txt');
  await expect(useStored).toHaveCount(0);
  await expect(composer(page).locator('summary').getByText('Saved replies')).toHaveCount(0);
  await expect(button(composer(page), en.recordVoice)).toHaveCount(0);
  const refused = async () => {
    await expect(page.locator('.toast')).toContainText(en.noteTextOnly);
    await expect(mode(page)).toBeChecked();
    await expect(note(page)).toHaveValue('Only for us.');
    await expect(page.locator('.attached')).toHaveCount(0);
    await button(page.locator('.toast'), en.dismiss).click();
  };
  for (const event of ['paste', 'drop'] as const) {
    expect(await hand(page, event), `${event} is held back from the browser`).toBe(true);
    await refused();
  }
  // Cells copied from a sheet carry a picture beside their text. The text is what a note can hold.
  expect(await hand(page, 'paste', 'Row 4')).toBe(false);
  await expect(page.locator('.toast.is-shown')).toHaveCount(0);

  // Using an offer is a deliberate step to the reply. The note keeps its own words.
  const deal = page.getByRole('article', { name: 'Tote order' });
  await deal.locator('summary').getByText(en.prepareOffer, { exact: true }).click();
  await button(deal, en.quote).click();
  await button(deal, en.attachOffer).click();
  await expect(mode(page)).not.toBeChecked();
  await expect(reply(page)).toHaveValue(/Tote order|tote/);
  await expect(reply(page)).not.toHaveValue(/Only for us/);
  await useStored.click();
  await hand(page, 'paste');
  await expect(page.locator('.attached')).toHaveCount(3);
  await mode(page).check();
  await expect(note(page)).toHaveValue('Only for us.');
  await expect(page.locator('.attached')).toHaveCount(0);
  await button(composer(page), en.saveNote).click();
  await expect(page.locator('.message.note')).toContainText('Only for us.');
  await mode(page).uncheck();
  await expect(page.locator('.attached')).toHaveCount(3);

  const { messages } = await read(chat);
  expect(messages.at(-1)).toMatchObject({ direction: 'note', text: 'Only for us.', files: [] });
});

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-C11 · the note box has its own colour and save button in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const { chat } = await shop(page, locale);
    await page.goto(`/inbox/${chat}`);
    const colour = (target: Locator, name: 'background-color' | 'border-top-style') =>
      target.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), name);
    const sendButton = button(composer(page), t.send);
    const [plain, green] = [
      await colour(composer(page), 'background-color'),
      await colour(sendButton, 'background-color'),
    ];
    await reply(page, t).fill('Hello');
    await mode(page, t).check();
    await note(page, t).fill('Call after five.');
    const save = button(composer(page), t.saveNote);
    await expect(sendButton).toHaveCount(0);
    await expect(composer(page)).toContainText(t.noteForTeam);
    await expect(composer(page)).toContainText(t.replyKept);
    expect(await colour(composer(page), 'background-color')).not.toBe(plain);
    expect(await colour(composer(page), 'border-top-style')).toBe('dashed');
    expect(await colour(save, 'background-color')).not.toBe(green);
    await checkScreen(page, 'note', (file) => info.outputPath(`${file}-${locale}.png`));

    // By keyboard alone: into the box, saved, and the colour of the box matches the note in the thread.
    await note(page, t).press('Control+Enter');
    const saved = page.locator('.message.note');
    await expect(saved).toContainText('Call after five.');
    expect(await colour(saved, 'background-color')).toBe(await colour(composer(page), 'background-color'));
    await mode(page, t).focus();
    await page.keyboard.press('Space');
    await expect(reply(page, t)).toHaveValue('Hello');
    expect(await colour(composer(page), 'background-color')).toBe(plain);
  });

const timeline = (page: Page) => page.locator('ol.timeline');
/** The message at the top edge of the thread, and how far it stands from that edge. */
const place = (page: Page) =>
  timeline(page).evaluate((pane) => {
    const edge = pane.getBoundingClientRect().top;
    const at = [...pane.querySelectorAll<HTMLElement>('[data-message]')].find(
      (element) => element.getBoundingClientRect().bottom > edge,
    )!;
    return {
      text: /Message \d+\./.exec(at.textContent ?? '')?.[0],
      offset: Math.round(at.getBoundingClientRect().top - edge),
    };
  });
/** Scrolls until a message stands this far above the top edge. */
async function readAt(page: Page, text: string, above: number) {
  await timeline(page).evaluate(
    (pane, [words, by]) => {
      const at = [...pane.querySelectorAll('[data-message]')].find((element) =>
        element.textContent?.includes(words as string),
      )!;
      pane.scrollTop += at.getBoundingClientRect().top - pane.getBoundingClientRect().top + (by as number);
    },
    [text, above] as const,
  );
  await expect.poll(() => place(page)).toEqual({ text, offset: -above });
}

for (const [device, viewport] of [
  ['a computer', { width: 1280, height: 720 }],
  ['a phone', { width: 390, height: 844 }],
] as const)
  test(`PH-M9 · on ${device} the thread reopens on the message being read, however it was left`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const { chat, talk } = await shop(page);
    const other = await beside(page, chat);
    await talk(chat, 1, 130);
    await page.setViewportSize(viewport);
    const away = async () => {
      if (viewport.width < 720) await page.locator('.thread-head .back').click();
      await row(page, other).click();
      await expect(page).toHaveURL(new RegExp(other));
      await expect(timeline(page)).toBeVisible();
    };
    const back = async () => {
      if (viewport.width < 720) await page.locator('.thread-head .back').click();
      await row(page, chat).click();
      await expect(page).toHaveURL(new RegExp(chat));
    };

    await page.goto(`/inbox/${chat}`);
    await expect(timeline(page).getByText('Message 130.')).toBeInViewport();
    await readAt(page, 'Message 60.', 11);
    await away();
    await back();
    await expect.poll(() => place(page)).toEqual({ text: 'Message 60.', offset: -11 });
    await page.reload();
    await expect.poll(() => place(page)).toEqual({ text: 'Message 60.', offset: -11 });

    // Older messages load above, and what is being read does not move.
    await timeline(page).evaluate((pane) => (pane.scrollTop = 0));
    await expect.poll(async () => (await place(page)).text).toBe('Message 31.');
    const height = () =>
      timeline(page)
        .getByText('Message 31.')
        .evaluate((element) => Math.round(element.getBoundingClientRect().top));
    const before = await height();
    await button(timeline(page), en.earlier).click();
    await expect(timeline(page).getByText('Message 7.', { exact: true })).toBeAttached();
    expect(await height()).toBe(before);

    // A place among the older messages holds too, though a fresh page starts without them.
    await readAt(page, 'Message 12.', 7);
    await away();
    await back();
    await expect.poll(() => place(page)).toEqual({ text: 'Message 12.', offset: -7 });
    await page.reload();
    await expect.poll(() => place(page)).toEqual({ text: 'Message 12.', offset: -7 });
    await expect(timeline(page).getByText('Message 12.', { exact: false })).toHaveCount(1);

    // Whoever reads the newest message sees what arrived meanwhile.
    await timeline(page).evaluate((pane) => (pane.scrollTop = pane.scrollHeight));
    await expect(timeline(page).getByText('Message 130.')).toBeInViewport();
    await away();
    await talk(chat, 131, 131);
    await back();
    await expect(timeline(page).getByText('Message 131.')).toBeInViewport();
  });

test('PH-M9 · a link to one message opens it once, and the place read after that is kept', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const { chat, talk, read } = await shop(page);
  await talk(chat, 1, 30);
  const { messages } = await read(chat);
  const tenth = messages.find(({ text }: { text: string }) => text.startsWith('Message 10.')).id;
  await page.goto(`/inbox/${chat}?message=${tenth}&queue=unanswered`);
  const sought = page.locator('.message.is-sought');
  await expect(sought).toContainText('Message 10.');
  await expect(sought).toBeInViewport();
  await expect(page).toHaveURL(new RegExp(`/inbox/${chat}\\?queue=unanswered$`));
  await readAt(page, 'Message 20.', 5);
  await page.reload();
  await expect.poll(() => place(page)).toEqual({ text: 'Message 20.', offset: -5 });
});

test('PH-M9 · a long silence leaves no hole in the thread', async ({ page }) => {
  test.setTimeout(90_000);
  const { chat, talk } = await shop(page);
  await talk(chat, 1, 20);
  await page.goto(`/inbox/${chat}`);
  await readAt(page, 'Message 8.', 3);
  await page.getByRole('link', { name: en.customers, exact: true }).click();
  await expect(page).toHaveURL(/customers/);
  await talk(chat, 21, 150);
  await page.getByRole('link', { name: new RegExp(`^${en.inbox}`) }).click();
  await expect(timeline(page).getByText('Message 150.')).toBeAttached();
  await expect.poll(() => place(page)).toEqual({ text: 'Message 8.', offset: -3 });
  const shown = await timeline(page)
    .locator('[data-message]')
    .evaluateAll((all) => all.map((element) => Number(/Message (\d+)\./.exec(element.textContent!)?.[1])));
  const numbered = shown.filter(Boolean);
  expect(numbered).toEqual(numbered.map((_, index) => numbered[0] + index));
});

test('PH-M9 · a phone returns to the same place in the list, after a chat, a reload and another screen', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { chat, workspace } = await shop(page);
  for (let index = 1; index <= 24; index++) {
    const { id } = await send(
      page.request,
      { action: 'opportunity', conversation: chat, name: `Order ${index}` },
      workspace,
    );
    await send(
      page.request,
      {
        action: 'followup',
        opportunity: id,
        due: `2040-01-${String(index).padStart(2, '0')}T10:00`,
        note: `Call ${index}`,
      },
      workspace,
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/inbox?queue=scheduled');
  const target = page.locator('.thread-row').filter({ hasText: 'Call 14' });
  await expect(target).toBeAttached();
  const scrolled = () => page.evaluate(() => window.scrollY);
  await target.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect.poll(scrolled).toBeGreaterThan(300);
  const at = await scrolled();
  const kept = () => expect.poll(scrolled).toBe(at);

  await target.click();
  await expect(reply(page)).toBeVisible();
  await page.locator('.thread-head .back').click();
  await expect(target).toBeVisible();
  await kept();
  await target.click();
  await expect(reply(page)).toBeVisible();
  await page.goBack();
  await expect(target).toBeVisible();
  await kept();
  await page.reload();
  await expect(target).toBeVisible();
  await kept();
  await page.getByRole('link', { name: en.today, exact: true }).click();
  await expect(page.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
  await page.getByRole('link', { name: new RegExp(`^${en.inbox}`) }).click();
  await expect(target).toBeVisible();
  await kept();
});
