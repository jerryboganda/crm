import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import { type FakeAi, fakeAi, turnOf } from './fake-ai';
import { button, fill, liveApp } from './live-app';
import { checkScreen } from './screens';

test.use({ baseURL: live.origin, actionTimeout: 20_000 });
const app = liveApp(test);
let service: FakeAi;
test.beforeAll(async () => void (service = await fakeAi()));
test.afterAll(() => service.stop());

const words = {
  ...{ nameEn: 'Robin', nameAr: 'روبن', roleEn: 'bike advisor', roleAr: 'مستشار الدراجات' },
  ...{ brandEn: 'Corner Bikes', brandAr: 'دراجات الركن', tone: '' },
  ...{ greetingEn: '', greetingAr: '', identityEn: '', identityAr: '' },
  ...{ language: null, dialect: 'standard' },
};

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-AI3 · in ${locale} a suggestion is ready when staff open the chat, and a person sends it`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const { workspace, customer } = await app.shop(page, locale);
    const post = (path: string, data: object) => app.post(page, path, data, workspace);
    await post('/api/ai', {
      ...{ action: 'connect', purpose: 'text', provider: 'compatible', endpoint: service.address },
      ...{ key: service.key, model: 'steady-1', agreed: true },
    });
    await post('/api/ai/profile', { action: 'publish', channel: null, seen: null, words });
    await post('/api/ai/topics', { action: 'mode', mode: 'drafts' });
    await post('/api/ai/topics', {
      ...{ action: 'topic', nameEn: 'Shop', nameAr: 'المتجر', about: 'The shop', route: 'agent' },
    });
    const hours = 'We are open from nine to five on weekdays.';
    await post('/api/answers', { action: 'save', kind: 'faq', title: 'Opening hours', body: hours });
    service.reply = () => turnOf(hours, { used: ['A1'] });

    const mona = customer('Mona Said');
    await mona.says('When are you open?');
    await page.goto('/inbox');
    await page.locator('.thread-row').filter({ hasText: 'Mona Said' }).click();
    const composer = page.locator('.composer');
    // Nobody pressed anything for this.
    await expect(composer.getByText(hours)).toBeVisible({ timeout: 40_000 });
    await checkScreen(page, 'agent-ready', (file) => info.outputPath(`${file}-${locale}.png`));
    expect(mona.got()).toEqual([]);
    await button(composer, t.suggestUse).click();
    await expect(composer.locator('textarea').first()).toHaveValue(new RegExp(hours));
    await button(composer, fill(t.sendOn, { channel: 'Main number' })).click();
    await expect.poll(() => mona.got(), { timeout: 40_000 }).toEqual([expect.stringContaining(hours)]);
    await expect(composer.locator('.suggestion')).toHaveCount(0);
  });
