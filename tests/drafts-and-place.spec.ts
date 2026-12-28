import { expect, test, type APIRequestContext, type Locator, type Page, type Route } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });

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
      if (address.endsWith('/presence')) return route.fulfill({ json: { people: [], customer: false } });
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
  test.setTimeout(60_000);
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

test('PH-C11 · a note is saved once, whatever arrives or gets lost while it is on its way', async ({
  page,
}) => {
  const { chat, talk, read } = await shop(page);
  await page.goto(`/inbox/${chat}`);
  await reply(page).fill('We open at nine.');
  await mode(page).check();
  const saves = async (meanwhile: (route: Route) => Promise<void>) => {
    await page.unrouteAll({ behavior: 'wait' });
    let first = true;
    await page.route('**/api/workspace', async (route) => {
      const { action } = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
      if (action !== 'reply' || !first) return route.continue();
      first = false;
      await meanwhile(route);
    });
  };
  const notes = async () =>
    (await read(chat)).messages
      .filter(({ direction }: { direction: string }) => direction === 'note')
      .map(({ text }: { text: string }) => text);
  const toast = page.locator('.toast.is-shown');

  // Someone writes in the moment between pressing and saving. The note does not wait, and the reply does.
  await saves(async (route) => {
    await talk(chat, 1, 1);
    await route.continue();
  });
  await note(page).fill('Ask Sara about the lock.');
  await button(composer(page), en.saveNote).click();
  await expect(toast).toHaveText(new RegExp(en.saved));
  await expect(note(page)).toHaveValue('');
  expect(await notes()).toEqual(['Ask Sara about the lock.']);
  await mode(page).uncheck();
  await expect(composer(page).getByText(en.changed)).toBeVisible();
  await expect(button(composer(page), en.send)).toBeDisabled();
  await mode(page).check();

  // Keys held a little too long.
  await saves((route) => new Promise((done) => setTimeout(() => done(route.continue()), 500)));
  await note(page).fill('She prefers the red one.');
  await page.keyboard.down('Control');
  for (let press = 0; press < 3; press++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await page.keyboard.up('Control');
  await expect(note(page)).toHaveValue('');
  await expect(toast).toHaveText(new RegExp(en.saved));
  expect(await notes()).toEqual(['Ask Sara about the lock.', 'She prefers the red one.']);

  // The answer is lost after the note was saved. The thread shows it, so the box does not ask for it again.
  await saves(async (route) => {
    await route.fetch();
    await route.abort();
  });
  await note(page).fill('Call after five.');
  await button(composer(page), en.saveNote).click();
  await expect(toast).toContainText(en.noAnswer);
  await expect(page.locator('.message.note').last()).toContainText('Call after five.');
  await expect(note(page)).toHaveValue('');
  expect((await notes()).slice(2)).toEqual(['Call after five.']);
  // The same words on purpose are a second note.
  await note(page).fill('Call after five.');
  await button(composer(page), en.saveNote).click();
  await expect(note(page)).toHaveValue('');
  expect((await notes()).slice(2)).toEqual(['Call after five.', 'Call after five.']);
});

test('PH-C11 · a recording is neither thrown away by a note nor left running behind it', async ({ page }) => {
  // The microphone answers when the test says so, and its streams are kept to see whether they stopped.
  await page.addInitScript(() => {
    const mic = { streams: [] as MediaStream[], allow: () => {} };
    Object.assign(window, { mic });
    navigator.mediaDevices.getUserMedia = async () => {
      await new Promise<void>((allowed) => (mic.allow = allowed));
      const sound = new AudioContext();
      const voice = new OscillatorNode(sound);
      const microphone = new MediaStreamAudioDestinationNode(sound);
      voice.connect(microphone);
      voice.start();
      const { stream } = microphone;
      mic.streams.push(stream);
      return stream;
    };
  });
  const { chat } = await shop(page);
  const allow = () => page.evaluate(() => (window as any).mic.allow());
  const listening = () =>
    page.evaluate(() =>
      (window as any).mic.streams.map((stream: MediaStream) => stream.getTracks()[0].readyState),
    );
  await page.goto(`/inbox/${chat}`);
  const record = button(composer(page), en.recordVoice);
  const stop = button(composer(page), en.stopRecording);

  await record.click();
  await allow();
  await expect(stop).toBeVisible();
  await mode(page).click();
  await expect(page.locator('.toast.is-shown')).toContainText(en.recordingFirst);
  await expect(mode(page)).not.toBeChecked();
  await expect(composer(page)).toContainText('0:01');
  await stop.click();
  await expect(composer(page).locator('.attached audio')).toHaveCount(1);
  expect(await listening()).toEqual(['ended']);
  await mode(page).check();
  await hand(page, 'paste');
  await expect(page.locator('.toast.is-shown')).toContainText(en.noteTextOnly);
  // The message asked for this step, so it goes once the step is taken.
  await mode(page).uncheck();
  await expect(page.locator('.toast.is-shown')).toHaveCount(0);

  // Turned to a note, or away from the chat, before the browser has asked about the microphone.
  await record.click();
  await mode(page).check();
  await allow();
  await expect.poll(listening).toEqual(['ended', 'ended']);
  await mode(page).uncheck();
  await record.click();
  await page.getByRole('link', { name: en.customers, exact: true }).click();
  await expect(page.getByRole('heading', { name: en.customers, exact: true })).toBeVisible();
  await allow();
  await expect.poll(listening).toEqual(['ended', 'ended', 'ended']);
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
    // Rows have parts of a pixel and a scroll place has not, so the last pixel may round either way.
    expect(Math.abs((await height()) - before)).toBeLessThanOrEqual(1);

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

test('PH-M9 · a thread that is drawn again while somebody scrolls up stays where they are', async ({
  page,
}) => {
  // It sends 133 messages one after another.
  test.setTimeout(90_000);
  const { chat, talk } = await shop(page);
  await talk(chat, 1, 130);
  await page.goto(`/inbox/${chat}`);
  await expect(timeline(page).getByText('Message 130.')).toBeInViewport();
  // The press draws the thread before the browser has reported the scroll.
  const [read, drawn] = await timeline(page).evaluate(async (pane) => {
    pane.scrollTop = 500;
    pane.querySelector<HTMLElement>('.earlier button')!.click();
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    return [500, pane.scrollTop];
  });
  expect(drawn).toBe(read);

  // Whoever is a little above the end still follows what arrives.
  await timeline(page).evaluate((pane) => (pane.scrollTop = pane.scrollHeight));
  await timeline(page).evaluate(async (pane) => {
    pane.scrollTop -= 20;
    await new Promise((done) => pane.addEventListener('scroll', done, { once: true }));
  });
  await talk(chat, 131, 133);
  await expect(timeline(page).getByText('Message 133.')).toBeInViewport({ timeout: 30_000 });
});

test('PH-M9 · somebody who moves just as earlier messages arrive is not pulled back', async ({ page }) => {
  test.setTimeout(90_000);
  const { chat, talk } = await shop(page);
  await talk(chat, 1, 130);
  await page.goto(`/inbox/${chat}`);
  await expect(timeline(page).getByText('Message 130.')).toBeInViewport();
  await timeline(page).evaluate(async (pane) => {
    pane.scrollTop = 500;
    await new Promise((done) => pane.addEventListener('scroll', done, { once: true }));
    // The move comes after the answer has been read and before the browser does anything else.
    const read = Response.prototype.json;
    const moved = new Promise<void>((done) => {
      Response.prototype.json = async function () {
        const body = await read.call(this);
        if (this.url.includes('before='))
          void (async () => {
            for (let turn = 0; turn < 200; turn++) await Promise.resolve();
            pane.scrollTop = pane.scrollHeight;
            done();
          })();
        return body;
      };
    });
    pane.querySelector<HTMLElement>('.earlier button')!.click();
    await moved;
    Response.prototype.json = read;
  });
  await expect(timeline(page).getByText('Message 7.', { exact: true })).toBeAttached();
  await expect(timeline(page).getByText('Message 130.')).toBeInViewport();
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
  await page.getByRole('button', { name: en.more, exact: true }).click();
  await page
    .locator('#account')
    .getByRole('link', { name: new RegExp(`^${en.today}`) })
    .click();
  await expect(page.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
  await page.getByRole('link', { name: new RegExp(`^${en.inbox}`) }).click();
  await expect(target).toBeVisible();
  await kept();
});

test('PH-M9 · a long list keeps its place past the first page, in each queue and for each search', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { chat, workspace } = await shop(page);
  for (let index = 1; index <= 70; index++) {
    const { id } = await send(
      page.request,
      { action: 'opportunity', conversation: chat, name: `Order ${index}` },
      workspace,
    );
    const due = new Date(Date.UTC(2040, 0, index, 10)).toISOString().slice(0, 16);
    await send(page.request, { action: 'followup', opportunity: id, due, note: `Call ${index}.` }, workspace);
  }
  const target = page.locator('.thread-row').filter({ hasText: 'Call 64.' });
  const list = page.locator('.inbox-scroll');
  const phone = () => page.evaluate(() => window.scrollY);
  const wide = () => list.evaluate((element) => element.scrollTop);
  for (const [viewport, scrolled] of [
    [{ width: 390, height: 844 }, phone],
    [{ width: 1280, height: 720 }, wide],
  ] as const) {
    await page.setViewportSize(viewport);
    await page.goto('/inbox?queue=scheduled');
    await expect(page.locator('.thread-row').first()).toBeVisible();
    if (!(await target.count())) await button(list, en.showMore).click();
    await expect(target).toBeAttached();
    await target.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await expect.poll(scrolled).toBeGreaterThan(3000);
    const at = await scrolled();
    await page.reload();
    await expect(target).toBeInViewport();
    await expect.poll(scrolled).toBe(at);
  }

  // Another queue starts at its top, and the first one is where it was. The queues are among the filters.
  const filters = list.locator('summary').filter({ hasText: en.filters });
  await filters.click();
  await target.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect.poll(wide).toBeGreaterThan(3000);
  // The filters open in steps, and the list moves down with them until they stand.
  await list.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map(({ finished }) => finished.catch(() => null))),
  );
  let at = -1;
  await expect
    .poll(async () => {
      const before = at;
      return (at = await wide()) === before;
    })
    .toBe(true);
  const queue = page.getByRole('combobox', { name: en.queue });
  // The second turn finds both lists already loaded.
  for (let turn = 0; turn < 2; turn++) {
    await queue.selectOption('all');
    await expect(target).toHaveCount(0);
    await expect.poll(wide).toBe(0);
    await queue.selectOption('scheduled');
    await expect(target).toBeInViewport();
    await expect.poll(wide).toBe(at);
  }

  // A search keeps its own place, and the next search starts at its best match.
  await filters.click();
  const search = list.getByRole('searchbox');
  await search.fill('Sam');
  await expect.poll(() => page.locator('.thread-row').count()).toBe(50);
  await expect.poll(wide).toBe(0);
  const found = page.locator('.thread-row').filter({ hasText: 'Call 14.' });
  await found.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect.poll(wide).toBeGreaterThan(900);
  const searched = await wide();
  await found.click();
  await expect(reply(page)).toBeVisible();
  expect(await wide()).toBe(searched);
  await page.reload();
  await expect(search).toHaveValue('');
  await search.fill('Example');
  await expect.poll(() => page.locator('.thread-row').count()).toBe(50);
  await expect.poll(wide).toBe(0);

  // Signing out leaves neither words nor places on the device.
  await mode(page).check();
  await note(page).fill('Only for us.');
  const left = () =>
    page.evaluate(() =>
      [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) =>
        /^crm:(draft|place):/.test(key),
      ),
    );
  expect((await left()).length).toBeGreaterThan(3);
  await button(page, en.account).click();
  await button(page, en.signOut).click();
  await expect(page.getByRole('button', { name: en.signIn }).first()).toBeVisible();
  expect(await left()).toEqual([]);
});
