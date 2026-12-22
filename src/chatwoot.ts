import { z } from 'zod';

const number = z.number().int().positive();
const record = z.object({ id: number });
const named = record.extend({ name: z.string() });
const message = record.extend({ content: z.string().nullable(), private: z.boolean() });
export const chatwootMessageEvents = ['message_created', 'message_updated'] as const;

export class Chatwoot {
  readonly #origin: string;
  readonly #fetch: typeof fetch;

  constructor(url: string, transport: typeof fetch = fetch) {
    const origin = new URL(url);
    if (
      !['http:', 'https:'].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      origin.href !== `${origin.origin}/`
    ) {
      throw new Error('Chatwoot requires a bare origin URL');
    }
    this.#origin = origin.origin;
    this.#fetch = transport;
  }

  async #request<T>(
    shape: z.ZodType<T>,
    path: string,
    { token, body }: { token?: string; body?: object } = {},
  ) {
    const response = await this.#fetch(`${this.#origin}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Chatwoot returned HTTP ${response.status}`);
    return shape.parse(await response.json());
  }

  accounts(platformToken: string) {
    return this.#request(
      z.array(record.extend({ custom_attributes: z.record(z.string(), z.unknown()).nullish() })),
      '/platform/api/v1/accounts',
      { token: platformToken },
    );
  }

  createAccount(platformToken: string, name: string, details: object = {}) {
    return this.#request(record, '/platform/api/v1/accounts', {
      token: platformToken,
      body: { name, ...details },
    });
  }

  createUser(platformToken: string, name: string, email: string, password: string) {
    return this.#request(record.extend({ access_token: z.string().min(1) }), '/platform/api/v1/users', {
      token: platformToken,
      body: { name, email, password },
    });
  }

  addAccountAdmin(platformToken: string, account: number, user: number) {
    return this.#request(
      z.object({ account_id: number, user_id: number }),
      `/platform/api/v1/accounts/${number.parse(account)}/account_users`,
      {
        token: platformToken,
        body: { user_id: number.parse(user), role: 'administrator' },
      },
    );
  }

  teams(account: number, token: string) {
    return this.#request(z.array(named), `/api/v1/accounts/${number.parse(account)}/teams`, { token });
  }

  createTeam(account: number, token: string, name: string, description: string) {
    return this.#request(record, `/api/v1/accounts/${number.parse(account)}/teams`, {
      token,
      body: { team: { name, description, allow_auto_assign: false } },
    });
  }

  async inboxes(account: number, token: string) {
    const path = `/api/v1/accounts/${number.parse(account)}/inboxes`;
    return (await this.#request(z.object({ payload: z.array(named) }), path, { token })).payload;
  }

  async webhooks(account: number, token: string) {
    const path = `/api/v1/accounts/${number.parse(account)}/webhooks`;
    const shape = z.object({
      payload: z.object({ webhooks: z.array(record.extend({ url: z.string(), secret: z.string() })) }),
    });
    return (await this.#request(shape, path, { token })).payload.webhooks;
  }

  createTestInbox(account: number, token: string, name: string) {
    return this.#request(
      record.extend({ inbox_identifier: z.string().min(1) }),
      `/api/v1/accounts/${number.parse(account)}/inboxes`,
      {
        token,
        body: { name, enable_auto_assignment: false, channel: { type: 'api' } },
      },
    );
  }

  async subscribeMessageEvents(account: number, token: string, callback: string) {
    const accountId = number.parse(account);
    const url = new URL(callback);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
      throw new Error('Invalid Chatwoot webhook destination');
    }
    const webhook = record.extend({ account_id: z.literal(accountId), secret: z.string().min(24) });
    const result = await this.#request(
      z.object({ payload: z.object({ webhook }) }),
      `/api/v1/accounts/${accountId}/webhooks`,
      {
        token,
        body: {
          webhook: { name: 'Conversation Sales', url: url.href, subscriptions: chatwootMessageEvents },
        },
      },
    );
    return result.payload.webhook;
  }

  #publicContact(inbox: string, source: string) {
    return `/public/api/v1/inboxes/${encodeURIComponent(inbox)}/contacts/${encodeURIComponent(source)}`;
  }

  createTestContact(inbox: string, name: string) {
    return this.#request(
      z.object({ source_id: z.string().min(1) }),
      `/public/api/v1/inboxes/${encodeURIComponent(inbox)}/contacts`,
      {
        body: { name, identifier: crypto.randomUUID() },
      },
    );
  }

  openConversation(inbox: string, source: string) {
    return this.#request(record, `${this.#publicContact(inbox, source)}/conversations`, { body: {} });
  }

  customerMessage(inbox: string, source: string, conversation: number, content: string) {
    return this.#request(
      record,
      `${this.#publicContact(inbox, source)}/conversations/${number.parse(conversation)}/messages`,
      { body: { content } },
    );
  }

  messages(account: number, token: string, conversation: number) {
    return this.#request(
      z.object({ payload: z.array(message) }),
      `/api/v1/accounts/${number.parse(account)}/conversations/${number.parse(conversation)}/messages`,
      { token },
    );
  }

  reply(account: number, token: string, conversation: number, content: string, privateNote = false) {
    return this.#request(
      message,
      `/api/v1/accounts/${number.parse(account)}/conversations/${number.parse(conversation)}/messages`,
      {
        token,
        body: { content, message_type: 'outgoing', private: privateNote },
      },
    );
  }
}
