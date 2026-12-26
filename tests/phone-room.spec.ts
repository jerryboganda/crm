import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { phone, shop } from './phone-shop';
import { png } from './png';
import { sideways } from './screens';

const languages = [
  ['en', en, 'light'],
  ['ar', ar, 'dark'],
] as const;
/** What a common phone leaves for the messages, and what a low one does. */
const room = { 740: 230, 640: 150 };

const suggestion = {
  id: crypto.randomUUID(),
  text: 'Yes, the city bike comes in blue and in green. It costs £300 with lights and a lock. Shall I keep one for you until Saturday?',
  language: 'en',
  sources: [
    { kind: 'answer', id: crypto.randomUUID(), title: 'Colours', at: '2026-01-05T10:00:00Z', until: null },
  ],
  ...{ help: null, question: null, image: null, topic: null },
  ...{ lookupMs: 40, totalMs: 1200 },
};

/** How high the messages are, and every control beside them that is covered, cut off or too low for a finger. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const faults: string[] = [];
    const pane = document.querySelector('.thread')!.getBoundingClientRect();
    const sent = document.querySelector('.composer-send .primary')!;
    const box = document.querySelector('.composer textarea')!;
    for (const [name, element] of [
      ['the reply box', box],
      ['Send', sent],
    ] as const) {
      const at = element.getBoundingClientRect();
      if (at.bottom > pane.bottom + 1) faults.push(`${name} ends below the screen`);
      for (const [x, y] of [
        [at.left + 8, at.top + 3],
        [at.right - 20, at.top + 3],
        [at.left + 8, at.bottom - 3],
        [at.right - 20, at.bottom - 3],
        [at.left + at.width / 2, at.top + at.height / 2],
      ]) {
        const top = document.elementFromPoint(x, y);
        if (!top || !(element.contains(top) || top.contains(element)))
          faults.push(`${name} is covered at ${Math.round(x)},${Math.round(y)}`);
      }
    }
    for (const control of document.querySelectorAll(
      '.thread :is(button, .button, summary, .toggle, textarea)',
    )) {
      const { height } = control.getBoundingClientRect();
      if (control.checkVisibility() && height < 43.5)
        faults.push(`${control.textContent || 'the reply box'} is ${height}px high`);
    }
    return { height: document.querySelector('.timeline')!.clientHeight, faults };
  });

for (const [locale, t, theme] of languages)
  test(`PH-M2 and PH-M3 · the messages keep their room on a phone and nothing covers the reply box, in ${locale}`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const at = await shop(browser, locale, theme);
    const { page } = at;
    for (const text of ['Yes, we have it in blue.', 'It is in the shop until six today.']) await at.say(text);

    const found: string[] = [];
    const look = async (state: string, least: Record<number, number> = room) => {
      for (const height of [640, 740]) {
        await page.setViewportSize({ ...phone, height });
        await page.waitForTimeout(400);
        const seen = await measure(page);
        await page.screenshot({ path: info.outputPath(`${state}-${height}-${locale}.png`) });
        for (const fault of [...seen.faults, ...(await sideways(page))])
          found.push(`${state} ${height}: ${fault}`);
        if (seen.height < least[height]) found.push(`${state} ${height}: messages have ${seen.height}px`);
      }
    };
    const box = page.locator('.composer textarea');
    const open = async () => {
      await page.goto(`/inbox/${at.chat}`);
      await expect(box).toBeVisible();
      await expect(page.locator('.message').first()).toBeAttached();
    };

    await open();
    await look('plain');
    await page
      .locator('.attach input')
      .setInputFiles({ name: 'blue-bike.png', mimeType: 'image/png', buffer: png(40, 30, [20, 90, 200]) });
    await expect(page.locator('.composer .attached')).toHaveCount(1);
    await look('picture');
    await page.locator('.composer .attached button').click();
    await expect(page.locator('.composer .attached')).toHaveCount(0);

    // An offer that waits for payment, and a case the team works on.
    await at.offer('City bike');
    const { categories } = await (
      await page.request.get('/api/case-categories', { headers: { 'x-workspace': at.id } })
    ).json();
    await at.post('/api/cases', {
      ...{ action: 'open', conversation: at.chat, category: categories[0].id },
      ...{ note: 'The lock came without a key', due: new Date(Date.now() + 86_400_000).toISOString() },
    });
    await open();
    await expect(page.getByRole('button', { name: t.saysPaid, exact: true })).toBeVisible();
    await look('deal-and-case');

    // The same chat once suggestions are on.
    await page.route(`**/api/conversations/${at.chat}*`, async (route) => {
      const answer = await route.fetch();
      const body = await answer.json();
      body.ai.drafts = true;
      await route.fulfill({ response: answer, json: body });
    });
    await page.route('**/api/ai/drafts', (route) => route.fulfill({ json: suggestion }));
    await open();
    await look('suggestions-on');
    await page.getByRole('button', { name: t.suggestReply, exact: true }).click();
    const panel = page.getByRole('region', { name: t.suggestTitle });
    await expect(panel).toContainText('comes in blue');
    // Nobody can use a text unread, so the messages give some of their room to it.
    await look('suggestion', { 740: 150, 640: 110 });
    const [reads, body] = [panel.locator('.reply-body'), panel.locator('.suggestion-body')];
    const [text, window] = [(await reads.boundingBox())!, (await body.boundingBox())!];
    expect(window.y + window.height - text.y, 'three lines of the suggestion').toBeGreaterThanOrEqual(72);
    // On a laptop the same suggestion leaves the box and its own button in sight.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`suggestion-wide-${locale}.png`) });
    expect((await measure(page)).faults.filter((fault) => fault.includes('covered'))).toEqual([]);
    await expect(panel.getByRole('button', { name: t.suggestUse, exact: true })).toBeInViewport({ ratio: 1 });
    await page.setViewportSize(phone);
    // Everything that stands back for the suggestion is one tap away.
    const tools = page.getByRole('button', { name: t.replyTools, exact: true });
    await expect(page.getByRole('checkbox', { name: t.note })).toBeHidden();
    await tools.click();
    await expect(tools).toHaveAttribute('aria-expanded', 'true');
    for (const part of [t.saysPaid, t.suggestReply, t.recordVoice])
      await expect(page.locator('.composer').getByRole('button', { name: part, exact: true })).toBeVisible();
    await expect(page.locator('.reply-tools summary')).toHaveCount(3);
    await expect(page.getByRole('checkbox', { name: t.note })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`tools-740-${locale}.png`) });
    await tools.click();
    const use = panel.getByRole('button', { name: t.suggestUse, exact: true });
    await expect(use).toBeInViewport({ ratio: 1 });
    await use.click();
    await expect(box).toHaveValue(/comes in blue/);
    await look('suggestion-used', { 740: 150, 640: 90 });
    await box.fill('');

    // Nobody has the chat, so the button that takes it stands above it too.
    await at.act({ action: 'routing', autoAssign: false, awayReply: { on: false, en: '', ar: '' } });
    await at.act({ action: 'assign', conversation: at.chat, member: null, note: 'Passing it on' });
    await open();
    await expect(page.getByRole('button', { name: t.take, exact: true })).toBeInViewport({ ratio: 1 });
    await look('unowned', { 740: 200, 640: 110 });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(found).toEqual([]);
    await at.close();
  });
