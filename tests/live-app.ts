import { createHmac } from 'node:crypto';
import { expect, type Locator, type Page, type test as Test } from '@playwright/test';
import { live } from '../playwright.config';
import { fakeChatwoot } from './fake-chatwoot';

/**
 * A business with a live WhatsApp number in the app that has a message server. The stand-in server has one fixed
 * port, so only specs named `live-*` may use it. They run one after another.
 */
export function liveApp(test: typeof Test) {
  let server: Awaited<ReturnType<typeof fakeChatwoot>>;
  test.beforeAll(async () => void (server = await fakeChatwoot(live.platformToken, live.chatwootPort)));
  test.afterAll(() => server.close());

  async function post(page: Page, path: string, data: object, workspace = '') {
    const answer = await page.request.post(path, {
      headers: { origin: live.origin, 'x-workspace': workspace },
      data,
    });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  }

  /** The customers of one connected number, and the reports about it. */
  function line(phone: string) {
    const inbox = server.items.inboxes.find(({ phone_number }) => phone_number === phone)!;
    const hook = server.items.webhooks.find(({ account_id }) => account_id === inbox.account_id)!;
    /** Sends a signed report the way the message server does. */
    const deliver = async (event: object) => {
      const body = JSON.stringify(event);
      const stamp = String(Math.floor(Date.now() / 1000));
      const signature = createHmac('sha256', hook.secret).update(`${stamp}.${body}`).digest('hex');
      const answer = await fetch(hook.url, {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'x-chatwoot-timestamp': stamp,
          'x-chatwoot-signature': `sha256=${signature}`,
        },
      });
      expect(answer.ok, await answer.text()).toBeTruthy();
    };
    const customer = (called: string) => {
      const id = Math.floor(Math.random() * 1e8);
      const chat = server.chat(inbox.account_id, inbox.id, {
        id,
        name: called,
        phone_number: `+2011${String(id).padStart(8, '0')}`,
      });
      return {
        chat,
        says: (content: string, fields: object = {}) =>
          deliver(server.event('message_created', chat, server.addMessage(chat, { content, ...fields }))),
        /** What the customer's phone received, in order. */
        got: () =>
          server.reached
            .filter((one) => one.chat === chat.id)
            .map(({ text, file }) => (file ? `${text}[${file}]` : text)),
        /** Reports what became of the reply with this text or file. */
        async report(found: string, status: string, error?: string) {
          const message = server.messages.find(
            ({ conversation_id, content, attachments }) =>
              conversation_id === chat.id &&
              (content === found || attachments.some(({ name: file }: { name: string }) => file === found)),
          )!;
          message.status = status;
          if (error) message.content_attributes = { ...message.content_attributes, external_error: error };
          await deliver(server.event('message_updated', chat, message));
        },
      };
    };
    return { customer, deliver };
  }

  async function shop(page: Page, locale: 'en' | 'ar', name = `Live shop ${locale}`) {
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: live.origin }]);
    await post(page, '/api/auth/sign-up/email', {
      email: `live-${crypto.randomUUID()}@example.test`,
      name: 'Mona Owner',
      password: 'live-app-only-password',
    });
    const { id: workspace } = await post(page, '/api/workspace', {
      action: 'create',
      name,
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const read = async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    await expect.poll(async () => (await read('/api/channels')).ready, { timeout: 30_000 }).toBe(true);
    const phone = `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`;
    await post(
      page,
      '/api/channels',
      {
        action: 'connect-whatsapp',
        name: 'Main number',
        phone,
        phoneNumberId: '123456789',
        businessAccountId: '987654321',
        token: 'synthetic-provider-token',
        appSecret: 'a1b2c3d4'.repeat(4),
        number: { use: 'unused' },
      },
      workspace,
    );
    return { workspace, read, ...line(phone) };
  }
  return {
    shop,
    line,
    post,
    get server() {
      return server;
    },
  };
}

export const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
export const button = (place: Page | Locator, name: string) =>
  place.getByRole('button', { name, exact: true });
