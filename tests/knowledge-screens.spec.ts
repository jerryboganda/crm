import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { draftOf, type FakeAi, fakeAi } from './fake-ai';
import { asOwner, takesTurns } from './people';
import { checkScreen } from './screens';

takesTurns(test);

// The server keeps the embedded database to itself, so what a spec writes beside it needs PostgreSQL.
const reachable = !!process.env.CRM_TEST_OWNER_URL;

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const languages = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

/** A real picture in one colour, so the browser can draw it. */
function picture(red: number, green: number, blue: number, width = 280, height = 200) {
  const crcOf = (bytes: Buffer) => {
    let crc = ~0;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return ~crc >>> 0;
  };
  const part = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
    const [size, check] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    check.writeUInt32BE(crcOf(body));
    return Buffer.concat([size, body, check]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    ...Array.from({ length: width }, () => Buffer.from([red, green, blue])),
  ]);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    part('IHDR', head),
    part('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    part('IEND', Buffer.alloc(0)),
  ]);
}
const photo = (name: string, ...colour: [number, number, number]) => ({
  name,
  mimeType: 'image/png',
  buffer: picture(...colour),
});

async function visit(
  page: Page,
  info: TestInfo,
  [locale, theme]: ['en' | 'ar', 'light' | 'dark'],
  template: 'blank' | 'retail',
) {
  const t = locale === 'en' ? en : ar;
  const problems: string[] = [];
  const log: string[] = [];
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      !message.text().startsWith('Failed to load resource') &&
      problems.push(message.text()),
  );
  page.on('pageerror', (error) => problems.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  const origin = new URL(info.project.use.baseURL!).origin;
  let workspace = '';
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  };
  const read = async (path: string) =>
    (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
  const { user } = await post('/api/auth/sign-up/email', {
    email: `knowledge-${crypto.randomUUID()}@example.test`,
    name: 'Lina Owner',
    password: 'knowledge-screen-only-password',
  });
  workspace = (
    await post('/api/workspace', {
      action: 'create',
      name: 'Corner Bikes',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template,
    })
  ).id;
  await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const button = (name: string, within: Page | Locator = page) =>
    within.getByRole('button', { name, exact: true });
  const summary = (name: string, within: Page | Locator = page) =>
    within.locator('summary').getByText(name, { exact: true });
  const field = (name: string, within: Page | Locator = page) =>
    within.getByLabel(new RegExp(`^${name.replace(/[?.()]/g, '\\$&')}`));
  const sees = (text: string | RegExp, within: Page | Locator = page) =>
    expect(within.getByText(text).first()).toBeVisible({ timeout: 15_000 });
  const press = async (target: Locator, outcome: () => Promise<unknown>) => {
    const name = await target.evaluate((element) =>
      (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
    );
    await target.click();
    await outcome();
    log.push(`${new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/, ':id')} | ${name}`);
  };
  return {
    ...{ t, user, workspace, post, read, button, summary, field, sees, press },
    sell: (name: string, amount: number) =>
      post('/api/workspace', {
        action: 'product',
        name,
        sku: name.toUpperCase().replace(/\W/g, '-'),
        amount,
      }),
    agree: (name: string, outcome: () => Promise<unknown>) =>
      press(button(name, page.getByRole('dialog')), outcome),
    async helped(service: FakeAi) {
      await post('/api/ai', {
        ...{ action: 'connect', purpose: 'text', provider: 'compatible', endpoint: service.address },
        ...{ key: service.key, model: 'steady-1', agreed: true },
      });
      await post('/api/ai', {
        ...{ action: 'save', drafts: true, voice: false, checks: 'off', arabic: 'egyptian' },
        ...{ textCap: 1_000_000, speechMinutes: 60 },
      });
    },
    async upload(details: object, bytes: Buffer) {
      const answer = await page.request.post('/api/library/pictures', {
        headers: {
          ...{ origin, 'x-workspace': workspace },
          'x-details': encodeURIComponent(JSON.stringify(details)),
        },
        data: bytes,
      });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    },
    /** One item with a picture, a link that counts and one that has ended. Returns the first chat. */
    async stocked() {
      await this.sell('City bike', 30000);
      const products = (await read('/api/workspace')).products
        .filter(({ name }: any) => name === 'City bike')
        .map(({ id }: any) => id);
      await this.upload(
        { caption: 'City bike in blue', products, language: 'both', source: null },
        picture(40, 90, 200),
      );
      const link = { action: 'save', language: 'both', needs: null };
      await post('/api/links', {
        ...{ ...link, purpose: 'account', title: 'Open an account', url: 'https://bikes.example/join' },
        needs: 'An email address',
      });
      await post('/api/links', {
        ...{ ...link, purpose: 'other', title: 'Old offer page', url: 'https://bikes.example/old' },
        validUntil: '2020-01-01T00:00:00Z',
      });
      return (await read('/api/inbox?queue=all')).rows[0].conversation as string;
    },
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
    finish() {
      writeFileSync(info.outputPath(`clicks-${locale}.txt`), log.join('\n'));
      expect(problems).toEqual([]);
    },
  };
}

for (const [locale, theme] of languages) {
  test(`PH-Q4 and PH-AI4 · an owner approves answers, links and pictures with their dates and items in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const crm = await visit(page, info, [locale, theme], 'blank');
    const { t, button, summary, field, sees, press } = crm;
    const rows = page.locator('.lines > li');
    // Language, source and dates stand behind one button, as most approvals need none of them.
    const unfold = (within?: Locator) => button(t.approvalMore, within).click();

    // A picture shows something for sale, so an empty catalogue comes first.
    await page.goto('/settings');
    await press(page.getByRole('link', { name: t.libraryTitle, exact: true }), () => sees(t.libraryEmpty));
    await sees(t.libraryNoProducts);
    await crm.screen('library-start');
    await crm.sell('City bike', 30000);
    await crm.sell('Road bike', 40000);

    await page.goto('/settings/library');
    const form = page.locator('details').filter({ has: summary(t.imageAdd) });
    await field(t.imageFile, form).setInputFiles(photo('city.png', 40, 90, 200));
    await field(t.imageCaption, form).fill('City bike in blue');
    await press(button(t.saveAnswer, form), () => sees(t.imageProductsNone));
    await form.getByRole('checkbox', { name: 'City bike' }).check();
    await press(button(t.saveAnswer, form), () => expect(rows).toHaveCount(1));
    await press(summary(t.imageAdd), () => expect(field(t.imageFile, form)).toBeVisible());
    // A name that ends in .png does not make a picture.
    await field(t.imageFile, form).setInputFiles({
      ...{ name: 'notes.png', mimeType: 'image/png' },
      buffer: Buffer.from('only words'),
    });
    await field(t.imageCaption, form).fill('City bike £300, Road bike £400');
    await form.getByRole('checkbox', { name: 'City bike' }).check();
    await form.getByRole('checkbox', { name: 'Road bike' }).check();
    await unfold(form);
    await field(t.approvalSource, form).fill('Photo day');
    await press(button(t.saveAnswer, form), () => sees(t.imageUnsupported));
    await field(t.imageFile, form).setInputFiles(photo('both.png', 200, 90, 40));
    await press(button(t.saveAnswer, form), () => expect(rows).toHaveCount(2));
    const both = rows.filter({ hasText: 'City bike £300, Road bike £400' });
    await sees(fill(t.approvalCameFrom, { source: 'Photo day' }), both);
    await sees(/City bike.*Road bike/, both);
    await expect
      .poll(() => both.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(280);
    await crm.screen('library');
    // A new caption makes a new version of the same picture.
    const city = rows.filter({ hasText: 'City bike in blue' });
    await press(city.locator('summary'), () => expect(field(t.imageCaption, city)).toBeVisible());
    await field(t.imageCaption, city).fill('City bike in deep blue');
    const deep = rows.filter({ hasText: 'City bike in deep blue' });
    await press(button(t.saveAnswer, city), () =>
      sees(new RegExp(t.answerVersion.split('{version}')[0] + '2'), deep),
    );
    await deep.locator('summary').click();
    await press(button(t.answerRetire, deep), () => sees(t.imageRetireConfirm));
    await crm.agree(t.answerRetire, () => expect(deep).toHaveCount(0));

    await page.goto('/settings/links');
    await sees(t.linksEmpty);
    await crm.screen('links-start');
    await field(t.linkTitleField).fill('Find your size');
    await field(t.linkAddress).fill('https://bikes.example/size');
    await field(t.linkNeeds).fill('Your height');
    await unfold();
    await field(t.approvalLanguage).selectOption('both');
    await press(button(t.saveAnswer), () => sees('https://bikes.example/size'));
    const more = page.locator('details').filter({ has: summary(t.linkAdd) });
    await press(summary(t.linkAdd), () => expect(field(t.linkAddress, more)).toBeVisible());
    await field(t.linkTitleField, more).fill('Another size guide');
    await field(t.linkAddress, more).fill('https://bikes.example/other');
    await press(button(t.saveAnswer, more), () => sees(t.linkTaken));
    await field(t.linkPurpose, more).selectOption('account');
    await unfold(more);
    await field(t.approvalFrom, more).fill('2039-01-01T10:00');
    await field(t.answerUntil, more).fill('2038-01-01T10:00');
    await press(button(t.saveAnswer, more), () => sees(t.datesCrossed));
    await field(t.answerUntil, more).fill('2040-01-01T10:00');
    await press(button(t.saveAnswer, more), () => expect(rows).toHaveCount(2));
    const later = rows.filter({ hasText: 'Another size guide' });
    await sees(new RegExp(t.approvalStarts.split('{time}')[0].replace(/[\u2066-\u2069]/g, '')), later);
    await crm.screen('links');
    await later.locator('summary').click();
    await press(button(t.answerRetire, later), () => sees(t.approvalDrop));
    await crm.agree(t.answerRetire, () => expect(later).toHaveCount(0));

    // The version in force stays on the page beside the one that takes over later.
    await page.goto('/settings/answers');
    await field(t.answerTitle).fill('Can I bring a bike back?');
    await field(t.answerBody).fill('Yes, within 14 days.');
    await unfold();
    await field(t.answerWords).fill('return, refund، استرجاع');
    await field(t.answerProduct).selectOption({ label: 'City bike' });
    await field(t.approvalSource).fill('Shop handbook');
    await press(button(t.saveAnswer), () => sees('Yes, within 14 days.'));
    await sees(fill(t.approvalCameFrom, { source: 'Shop handbook' }));
    // An answer serves customers in both languages, whichever it is written in.
    await sees(fill(t.approvalIn, { language: t.english }));
    const { answers } = await crm.read('/api/answers');
    expect(answers).toMatchObject([
      { keywords: ['return', 'refund', 'استرجاع'], product: 'City bike', source: 'Shop handbook' },
    ]);
    await press(rows.locator('summary'), () => expect(field(t.answerBody, rows)).toBeVisible());
    await field(t.answerBody, rows).fill('Yes, within 30 days.');
    await field(t.approvalFrom, rows).fill('2039-01-01T10:00');
    await press(button(t.saveAnswer, rows), () => expect(rows).toHaveCount(2));
    const now = rows.filter({ hasText: 'within 14 days' });
    await sees(new RegExp(t.approvalReplaced.split('{time}')[0].replace(/[\u2066-\u2069]/g, '')), now);
    await expect(now.locator('summary')).toHaveCount(0);
    await crm.screen('answers-versions');
    // Dropping the plan leaves the version that customers get today.
    const next = rows.filter({ hasText: 'within 30 days' });
    await next.locator('summary').click();
    await press(button(t.answerRetire, next), () => sees(t.approvalDrop));
    await crm.screen('answers-drop');
    await crm.agree(t.answerRetire, () => expect(rows).toHaveCount(1));
    await sees('Yes, within 14 days.');
    await expect(rows.locator('summary')).toHaveCount(1);

    await page.goto('/settings/catalogue');
    await summary(t.change).first().click();
    await sees(new RegExp(t.answerVersion.split('{version}')[0] + '1.*Lina Owner'));

    // An agent reads all of it and changes nothing.
    if (!reachable) return crm.finish();
    await asOwner("update memberships set role='agent' where workspace_id=$1 and user_id=$2", [
      crm.workspace,
      crm.user.id,
    ]);
    for (const [path, shown] of [
      ['library', 'City bike £300, Road bike £400'],
      ['links', 'Find your size'],
    ]) {
      await page.goto(`/settings/${path}`);
      await sees(shown);
      for (const gone of [t.change, t.imageAdd, t.linkAdd]) await expect(summary(gone)).toHaveCount(0);
    }
    crm.finish();
  });

  test(`PH-B01 · a suggestion shows its sources, times and picture, or the reason a person takes over in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.skip(!reachable, 'needs a database that the spec can reach as well');
    test.setTimeout(180_000);
    const service = await fakeAi();
    const crm = await visit(page, info, [locale, theme], 'retail');
    const { t, button, summary, field, sees, press } = crm;
    const chat = await crm.stocked();
    await crm.helped(service);
    const hears = (text: string) =>
      asOwner(
        `insert into messages (workspace_id,id,conversation_id,direction,text)
         values ($1,gen_random_uuid(),$2,'incoming',$3)`,
        [crm.workspace, chat, text],
      );
    await hears(
      locale === 'en' ? 'Can you send me a photo of the City bike?' : 'ممكن تبعتلي صورة City bike لو سمحت',
    );
    service.reply = ({ prompt }) => {
      const { offers } = JSON.parse(prompt.split('\n')[1]);
      const offer = offers.find(({ name }: any) => name === 'City bike');
      return draftOf(`City bike: ${offer.price}`, [offer.id]);
    };
    await page.goto(`/inbox/${chat}`);
    const reply = page.getByRole('textbox', { name: t.compose });
    const panel = page.getByRole('region', { name: t.suggestTitle });
    await press(button(t.suggestReply), () => sees(t.suggestPicture, panel));
    await sees(/City bike: .*300/, panel);
    await sees(new RegExp(t.sourcePriceVersion.split('{version}')[0] + '1'), panel);
    await sees(new RegExp(t.sourceImage.split('{version}')[0] + '1'), panel);
    await sees(new RegExp(t.suggestTimes.split('{lookup}')[0]), panel);
    await crm.screen('suggestion-sources');
    await press(button(t.suggestUse, panel), () => expect(page.locator('.attached')).toHaveCount(1));
    await expect(reply).toHaveValue(/City bike: .*300/);
    await expect(reply).toHaveValue(/City bike in blue/);

    // Two approved answers that disagree stop the suggestion, and the reason is on the page.
    for (const [body, title] of [
      ['Delivery costs £10.', 'Delivery'],
      ['Delivery costs £15.', 'Delivery'],
    ])
      await crm.post('/api/answers', { action: 'save', kind: 'faq', title, body });
    await hears(locale === 'en' ? 'What does delivery cost?' : 'كام سعر delivery عندكم؟');
    service.reply = ({ prompt }) => {
      const { approved_answers: known } = JSON.parse(prompt.split('\n')[1]);
      return draftOf('Delivery is £10.', [known[0]?.id].filter(Boolean));
    };
    await page.reload();
    await press(button(t.suggestReply), () => sees(t.helpConflict, panel));
    // On a phone the bar with Send leaves the attached picture in sight, so nobody sends it unawares.
    await page.setViewportSize({ width: 390, height: 900 });
    const [chip, foot] = await Promise.all(
      ['.attached', '.composer-foot'].map((part) => page.locator(part).boundingBox()),
    );
    expect(chip!.y + chip!.height).toBeLessThanOrEqual(foot!.y + 1);
    await crm.screen('suggestion-conflict');

    crm.finish();
    await service.stop();
  });

  test(`PH-Q4 and PH-AI4 · a reply takes approved pictures and links, and provider terms and other topics are plain in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const service = await fakeAi();
    const crm = await visit(page, info, [locale, theme], 'retail');
    const { t, button, summary, field, sees, press } = crm;
    const chat = await crm.stocked();
    await crm.helped(service);
    await page.goto(`/inbox/${chat}`);
    const reply = page.getByRole('textbox', { name: t.compose });

    // Somebody who writes the reply takes from the same list. What has ended is not in it.
    await press(summary(t.approvedPick), () => sees('Open an account'));
    await expect(page.getByText('Old offer page')).toHaveCount(0);
    await press(button(`${t.approvedPickLink}: Open an account`), () =>
      expect(reply).toHaveValue(/https:\/\/bikes\.example\/join\nAn email address/),
    );
    await press(button(`${t.useInReply}: City bike in blue`), () =>
      expect(page.locator('.attached')).toHaveCount(1),
    );
    await expect(reply).toHaveValue(/City bike in blue/);
    await crm.screen('approved-material');
    await press(button(t.send), () => expect(reply).toHaveValue(''));
    await expect(page.locator('.timeline .picture img')).toBeVisible();

    // The terms of a provider are read before anybody agrees to send chats there.
    await page.goto('/settings/ai');
    const text = page.getByRole('region', { name: t.aiText, exact: true });
    await sees(t.trainingOwn, text);
    if (await text.locator('summary').count()) await text.locator('summary').first().click();
    const provider = text.getByRole('combobox', { name: t.aiProvider });
    await provider.selectOption('google');
    const plain = (words: string) =>
      words
        .replace(/[\u2066-\u2069]/g, '')
        .split('{provider}')
        .at(-1)!
        .trim();
    await sees(plain(t.trainingPaid).slice(0, 30), text);
    await expect(text.locator('a[href*="ai.google.dev"]')).toBeVisible();
    await provider.selectOption('deepseek');
    await sees(plain(t.trainingAsk).slice(0, 30), text);
    await crm.screen('ai-training');

    // A topic that is not about buying says so, because sales reminders are held in its chats.
    await page.goto('/settings/agent');
    const section = page.getByRole('region', { name: t.topicsTitle, exact: true });
    const add = section.locator('details').last();
    await press(summary(t.topicAdd, section), () => expect(field(t.stageNameEn, add)).toBeVisible());
    await field(t.stageNameEn, add).fill('Repair lessons');
    await field(t.stageNameAr, add).fill('دروس التصليح');
    await add.getByLabel(t.topicAbout).fill('How to fix a bicycle at home');
    await add.getByLabel(t.topicSells).uncheck();
    await crm.screen('topic-not-sales');
    await press(button(t.topicAdd, add), () => sees(t.topicNoSales, section));

    // Trying the agent shows the picture that a customer would get, too.
    const who = page.getByRole('region', { name: t.agentWho, exact: true });
    for (const [label, value] of [
      [t.stageNameEn, 'Robin'],
      [t.stageNameAr, 'روبن'],
      [t.agentRoleEn, 'bike advisor'],
      [t.agentRoleAr, 'مستشار الدراجات'],
      [t.agentBrandAr, 'دراجات الركن'],
    ])
      await field(label, who).fill(value);
    const trial = page.getByRole('region', { name: t.agentTry, exact: true });
    service.reply = () => ({ ...draftOf('City bike.', []), topic: 'none' });
    await trial
      .getByLabel(t.agentQuestion)
      .fill(locale === 'en' ? 'Can you send a photo of the City bike?' : 'ممكن صورة City bike');
    await press(button(t.agentAsk, trial), () => sees(t.suggestPicture, trial));
    await expect
      .poll(() => trial.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(280);
    await crm.screen('trial-picture');
    crm.finish();
    await service.stop();
  });
}
