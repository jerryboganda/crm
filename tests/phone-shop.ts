import { expect, type Browser } from '@playwright/test';
import { whole } from './whole';

export const phone = { width: 360, height: 740 };

/** A bicycle shop whose owner, on a phone, has one sample customer. */
export async function shop(browser: Browser, locale: 'en' | 'ar', colorScheme: 'light' | 'dark' = 'light') {
  const origin = process.env.CRM_TEST_ORIGIN!;
  const context = await browser.newContext({
    baseURL: origin,
    reducedMotion: 'reduce',
    colorScheme,
    viewport: phone,
    hasTouch: true,
  });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  let id = '';
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': id }, data });
    expect(answer.ok(), `${path} ${await answer.text()}`).toBeTruthy();
    return answer.json();
  };
  const act = (data: object) => post('/api/workspace', data);
  const email = `phone-${crypto.randomUUID()}@example.test`;
  await post('/api/auth/sign-up/email', { email, name: 'Olive Owner', password: 'phone-screens-password' });
  id = (
    await act({
      ...{ action: 'create', name: 'Bicycle shop', template: 'retail', locale },
      ...{ currency: 'GBP', timeZone: 'UTC' },
    })
  ).id;
  const { conversations, products } = await whole(page.request, id);
  const chat = conversations[0].id as string;
  const read = async () => {
    const answer = await page.request.get(`/api/conversations/${chat}`, { headers: { 'x-workspace': id } });
    return answer.json();
  };
  const say = async (text: string, more: object = {}) =>
    act({
      ...{ action: 'reply', conversation: chat, text, private: false },
      ...{ lastMessage: (await read()).latest, request: crypto.randomUUID(), ...more },
    });
  /** Prepares an offer and sends its link. */
  const offer = async (name: string) => {
    const deal = await act({ action: 'opportunity', conversation: chat, name });
    const quote = await act({ action: 'quote', opportunity: deal.id, product: products[0].id });
    await say(quote.url);
    return { deal: deal.id as string, ref: quote.ref as string, url: quote.url as string };
  };
  const contact = (await read()).contact as { id: string; name: string };
  return { page, id, chat, contact, act, post, read, say, offer, close: () => context.close() };
}
