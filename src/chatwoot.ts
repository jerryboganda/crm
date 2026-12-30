import { z } from 'zod';
import type { TemplateUse } from './templates.ts';

const number = z.number().int().positive();
const record = z.object({ id: number });
const named = record.extend({ name: z.string() });
const message = record.extend({ content: z.string().nullable(), private: z.boolean() });
/** Messages in one page read forwards, fixed by the pinned version. */
export const forwardPage = 100;
export const chatwootMessageEvents = ['message_created', 'message_updated'] as const;
export const chatwootTypingEvents = ['conversation_typing_on', 'conversation_typing_off'] as const;
const subscriptions: string[] = [...chatwootMessageEvents, ...chatwootTypingEvents];

/** `refused` means the server answered and did nothing. Any other failure may have happened after the work was done. */
export class ChatwootError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`Chatwoot returned HTTP ${status}`);
    this.status = status;
  }
  get refused() {
    return this.status >= 400 && this.status < 500 && this.status !== 408;
  }
}

const text = z.string().nullish();
/** Fields this app reads from a message, however it arrived. The list API numbers its types and dates, webhooks spell them. */
export const wireMessage = record.extend({
  content: text,
  private: z.boolean().default(false),
  message_type: z.union([
    z.enum(['incoming', 'outgoing', 'activity', 'template']),
    z
      .number()
      .int()
      .min(0)
      .max(3)
      .transform((kind) => (['incoming', 'outgoing', 'activity', 'template'] as const)[kind]),
  ]),
  status: z.enum(['sent', 'delivered', 'read', 'failed']).nullish(),
  source_id: text,
  created_at: z.union([
    z.iso.datetime({ offset: true }),
    z.number().transform((seconds) => new Date(seconds * 1000).toISOString()),
  ]),
  content_attributes: z
    .looseObject({
      crm_message: z.unknown(),
      /** On a customer's email: its subject, everybody on it and its words, as `src/email.ts` reads them. */
      email: z.unknown(),
      cc_emails: z.unknown(),
      external_echo: z.unknown(),
      external_error: z.unknown(),
      is_unsupported: z.unknown(),
      referral: z.unknown(),
      /** `story_mention` or `ig_story_reply`, on a message about a story. */
      image_type: z.unknown(),
    })
    .partial()
    .nullish()
    .catch(null),
  /** Names the template that staff sent on the message server's own screens. */
  additional_attributes: z.looseObject({ template_params: z.unknown() }).partial().nullish().catch(null),
  sender: z.looseObject({ id: number.optional(), type: text, name: text }).nullish().catch(null),
  attachments: z
    .array(
      z.looseObject({
        id: number,
        file_type: text,
        extension: text,
        data_url: text,
        external_url: text,
        file_size: z.number().nullish(),
        fallback_title: text,
        coordinates_lat: z.number().nullish(),
        coordinates_long: z.number().nullish(),
      }),
    )
    .max(50)
    .nullish(),
});
export type WireMessage = z.infer<typeof wireMessage>;
export const wireContact = record.extend({
  name: text,
  email: text,
  phone_number: text,
  identifier: text,
});
export type WireContact = z.infer<typeof wireContact>;
/** Says which page a visitor wrote from, and that a chat of a Page is an Instagram one. */
export const chatAttributes = z
  .looseObject({ referer: z.unknown(), type: z.unknown() })
  .partial()
  .nullish()
  .catch(null);
const wireConversation = record.extend({
  inbox_id: number,
  additional_attributes: chatAttributes,
  meta: z.looseObject({ sender: wireContact.nullable().catch(null) }),
  last_activity_at: z.number().nullish(),
});
const inboxDetail = named.extend({
  channel_type: z.string().default('Channel::Api'),
  phone_number: text,
  email: text,
  bot_name: text,
  page_id: text,
  instagram_id: text,
  website_url: text,
  website_token: text,
  welcome_tagline: text,
  business_id: text,
  web_widget_script: text,
  medium: text,
  provider: text,
  reauthorization_required: z.boolean().nullish(),
  provider_config: z.looseObject({}).nullish().catch(null),
  message_templates: z.array(z.unknown()).nullish().catch(null),
  sender_name_type: text,
  business_name: text,
  additional_attributes: z.looseObject({ crm_mailbox: text }).nullish().catch(null),
});
export type Inbox = z.infer<typeof inboxDetail>;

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
    {
      token,
      body,
      method,
      patience = body instanceof FormData ? 60_000 : 10_000,
    }: { token?: string; body?: object | FormData; method?: 'PATCH' | 'DELETE'; patience?: number } = {},
  ) {
    const response = await this.#fetch(`${this.#origin}${path}`, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}),
      },
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(patience),
    });
    if (!response.ok) throw new ChatwootError(response.status);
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
    return (await this.#request(z.object({ payload: z.array(inboxDetail) }), path, { token })).payload;
  }

  async webhooks(account: number, token: string) {
    const path = `/api/v1/accounts/${number.parse(account)}/webhooks`;
    const shape = z.object({
      payload: z.object({
        webhooks: z.array(
          record.extend({ url: z.string(), secret: z.string(), subscriptions: z.array(z.string()) }),
        ),
      }),
    });
    return (await this.#request(shape, path, { token })).payload.webhooks;
  }

  /** Asks an existing webhook for every event this app reads. Its secret stays the same. */
  async completeSubscription(
    account: number,
    token: string,
    { id, subscriptions: held }: { id: number; subscriptions: string[] },
  ) {
    if (subscriptions.every((event) => held.includes(event))) return;
    await this.#request(
      z.unknown(),
      `/api/v1/accounts/${number.parse(account)}/webhooks/${number.parse(id)}`,
      {
        token,
        method: 'PATCH',
        body: { webhook: { subscriptions } },
      },
    );
  }

  /** The chat a letter opens in an inbox that the app fills itself, for a sender the server may know already. */
  async openChat(
    account: number,
    token: string,
    inbox: number,
    person: { name: string } & ({ email: string } | { phone: string }),
  ) {
    const base = `/api/v1/accounts/${number.parse(account)}`;
    const source = z.looseObject({ source_id: z.string(), inbox: record });
    const contact = record.extend({
      email: text,
      phone_number: text,
      contact_inboxes: z.array(source).nullish(),
    });
    const address = 'email' in person ? { email: person.email } : { phone_number: person.phone };
    const [value] = Object.values(address);
    const { payload } = await this.#request(
      z.object({ payload: z.array(contact) }),
      `${base}/contacts/search?q=${encodeURIComponent(value)}`,
      { token },
    );
    const known = payload.find((one) =>
      'email' in person ? one.email?.toLowerCase() === person.email : one.phone_number === person.phone,
    );
    let id = known?.id;
    let sourceId = known?.contact_inboxes?.find((one) => one.inbox.id === inbox)?.source_id;
    if (id === undefined) {
      const made = await this.#request(
        z.object({
          payload: z.object({ contact: record, contact_inbox: z.object({ source_id: z.string() }) }),
        }),
        `${base}/contacts`,
        { token, body: { inbox_id: inbox, name: person.name.slice(0, 200), ...address } },
      );
      id = made.payload.contact.id;
      sourceId = made.payload.contact_inbox.source_id;
    } else if (!sourceId)
      ({ source_id: sourceId } = await this.#request(source, `${base}/contacts/${id}/contact_inboxes`, {
        token,
        // WhatsApp knows a person by the digits of their number. An inbox of the app takes any name for them.
        body: {
          inbox_id: inbox,
          source_id: 'phone' in person ? person.phone.slice(1) : crypto.randomUUID(),
        },
      }));
    const chat = await this.#request(record, `${base}/conversations`, {
      token,
      body: { inbox_id: inbox, contact_id: id, source_id: sourceId },
    });
    return { chat: chat.id, contact: id };
  }

  /** What a customer sent, put into an inbox that the app fills itself. `email` is kept as the message's own. */
  incomingMessage(
    account: number,
    token: string,
    conversation: number,
    {
      content,
      source,
      email,
      files,
    }: {
      content: string;
      source: string;
      email: object;
      files: { name: string; type: string; bytes: Uint8Array }[];
    },
  ) {
    const path = `/api/v1/accounts/${number.parse(account)}/conversations/${number.parse(conversation)}/messages`;
    const attributes = { email };
    if (!files.length)
      return this.#request(record, path, {
        token,
        body: { content, message_type: 'incoming', source_id: source, content_attributes: attributes },
      });
    const form = new FormData();
    form.set('content', content);
    form.set('message_type', 'incoming');
    form.set('source_id', source);
    form.set('content_attributes', JSON.stringify(attributes));
    for (const { name, type, bytes } of files)
      form.append('attachments[]', new Blob([new Uint8Array(bytes)], { type }), name);
    return this.#request(record, path, { token, body: form });
  }

  createTestInbox(account: number, token: string, name: string) {
    return this.#request(
      inboxDetail.extend({ inbox_identifier: z.string().min(1) }),
      `/api/v1/accounts/${number.parse(account)}/inboxes`,
      {
        token,
        body: { name, enable_auto_assignment: false, channel: { type: 'api' } },
      },
    );
  }

  async subscribeEvents(account: number, token: string, callback: string) {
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
          webhook: { name: 'CRM', url: url.href, subscriptions },
        },
      },
    );
    return result.payload.webhook;
  }

  createInbox(
    account: number,
    token: string,
    name: string,
    channel: { type: string } & Record<string, unknown>,
    details: Record<string, string> = {},
  ) {
    return this.#request(inboxDetail, `/api/v1/accounts/${number.parse(account)}/inboxes`, {
      token,
      body: { name, enable_auto_assignment: false, ...details, channel },
    });
  }

  /** The message server trades the code for the client's own key, registers the number and turns its deliveries on. */
  signInWhatsapp(
    account: number,
    token: string,
    signed: { code: string; waba_id: string; phone_number_id?: string; is_coexistence: boolean },
    inbox?: number,
  ) {
    return this.#request(record, `/api/v1/accounts/${number.parse(account)}/whatsapp/authorization`, {
      token,
      body: { ...signed, ...(inbox && { inbox_id: number.parse(inbox) }) },
      patience: 60_000,
    });
  }

  /** Trades the key of one person's sign-in for a longer one, and lists the Pages they manage with a key for each. */
  async facebookPages(account: number, token: string, signedIn: string) {
    const shape = z.object({
      data: z.object({
        page_details: z.array(z.object({ id: z.coerce.string(), name: z.string(), access_token: text })),
        user_access_token: z.string().min(1),
      }),
    });
    const { data } = await this.#request(
      shape,
      `/api/v1/accounts/${number.parse(account)}/callbacks/facebook_pages`,
      { token, body: { omniauth_token: signedIn }, patience: 30_000 },
    );
    return { pages: data.page_details, key: data.user_access_token };
  }

  /** The answer says little when it goes wrong, so the caller looks at the inboxes afterwards. */
  async registerPage(
    account: number,
    token: string,
    page: { page_id: string; page_access_token: string; user_access_token: string; inbox_name: string },
  ) {
    await this.#request(
      z.unknown(),
      `/api/v1/accounts/${number.parse(account)}/callbacks/register_facebook_page`,
      { token, body: page, patience: 30_000 },
    );
  }

  /** Puts a new key on the Page's own inbox. Refused when the person does not manage that Page. */
  async renewPage(account: number, token: string, inbox: number, signedIn: string) {
    await this.#request(z.unknown(), `/api/v1/accounts/${number.parse(account)}/callbacks/reauthorize_page`, {
      token,
      body: { omniauth_token: signedIn, inbox_id: number.parse(inbox) },
      patience: 30_000,
    });
  }

  async deleteInbox(account: number, token: string, inbox: number) {
    await this.#request(
      z.unknown(),
      `/api/v1/accounts/${number.parse(account)}/inboxes/${number.parse(inbox)}`,
      { token, method: 'DELETE' },
    );
  }

  async updateInbox(account: number, token: string, inbox: number, fields: object) {
    await this.#request(
      z.unknown(),
      `/api/v1/accounts/${number.parse(account)}/inboxes/${number.parse(inbox)}`,
      { token, method: 'PATCH', body: fields },
    );
  }

  /** These answer with an empty page, and the work itself goes on after the answer. */
  async #erase(token: string, path: string) {
    const response = await this.#fetch(`${this.#origin}${path}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new ChatwootError(response.status);
  }

  /** The customer's own number at Meta in one inbox, as `contacts/_contact.json.jbuilder` lists it. */
  async addressIn(account: number, token: string, contact: number, inbox: number) {
    const shape = z.object({
      payload: z.object({
        contact_inboxes: z.array(z.object({ source_id: z.string(), inbox: z.object({ id: number }) })),
      }),
    });
    const path = `/api/v1/accounts/${number.parse(account)}/contacts/${number.parse(contact)}`;
    const { payload } = await this.#request(shape, path, { token });
    return payload.contact_inboxes.find((one) => one.inbox.id === inbox)?.source_id ?? null;
  }

  deleteContact(account: number, token: string, contact: number) {
    return this.#erase(token, `/api/v1/accounts/${number.parse(account)}/contacts/${number.parse(contact)}`);
  }

  deleteAccount(platformToken: string, account: number) {
    return this.#erase(platformToken, `/platform/api/v1/accounts/${number.parse(account)}`);
  }

  /** Every conversation touched in the last `seconds`, unpaged. */
  async conversationsSince(account: number, token: string, seconds: number) {
    // After a long break this can be every chat of the business in one answer.
    const path = `/api/v1/accounts/${number.parse(account)}/conversations?status=all&assignee_type=all&updated_within=${Math.ceil(seconds)}`;
    const shape = z.object({ data: z.object({ payload: z.array(wireConversation) }) });
    return (await this.#request(shape, path, { token, patience: 60_000 })).data.payload;
  }

  async #messageList(account: number, token: string, conversation: number, query = '') {
    const path = `/api/v1/accounts/${number.parse(account)}/conversations/${number.parse(conversation)}/messages${query}`;
    return (await this.#request(z.object({ payload: z.array(wireMessage) }), path, { token })).payload;
  }

  /** The newest 20 messages, or the 20 just before one message. */
  messagePage(account: number, token: string, conversation: number, before?: number) {
    return this.#messageList(account, token, conversation, before ? `?before=${number.parse(before)}` : '');
  }

  /** The first messages written after one message, oldest first. A shorter page than `forwardPage` is the last. */
  messagesAfter(account: number, token: string, conversation: number, after: number) {
    return this.#messageList(account, token, conversation, `?after=${Math.max(0, after)}`);
  }

  /**
   * `marker` comes back with the message in every later read, which is how a send with a lost answer is found again.
   * Chatwoot treats a message carrying a source id as already sent, so none is ever given.
   */
  sendMessage(
    account: number,
    token: string,
    conversation: number,
    marker: string,
    {
      content,
      private: note = false,
      files = [],
      template,
      mail,
    }: {
      content: string;
      private?: boolean;
      template?: TemplateUse | null;
      /** Only on an email. Without `html` the server would read the words as marked up text of its own kind. */
      mail?: { cc: string[]; subject: string | null; html: string };
      files?: { name: string; type: string; bytes: Uint8Array; voice?: boolean }[];
    },
  ) {
    const path = `/api/v1/accounts/${number.parse(account)}/conversations/${number.parse(conversation)}/messages`;
    const fields = {
      content,
      message_type: 'outgoing',
      private: note,
      ...(mail && {
        email_html_content: mail.html,
        ...(mail.cc.length && { cc_emails: mail.cc.join(',') }),
        ...(mail.subject && { subject: mail.subject }),
      }),
    };
    const attributes = { crm_message: marker };
    if (!files.length)
      return this.#request(wireMessage, path, {
        token,
        body: {
          ...fields,
          content_attributes: attributes,
          ...(template && {
            template_params: {
              name: template.name,
              language: template.language,
              category: template.category,
              processed_params: { body: template.values },
            },
          }),
        },
      });
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, String(value));
    form.set('content_attributes', JSON.stringify(attributes));
    if (files.length === 1 && files[0].voice) form.set('is_voice_message', 'true');
    for (const { name, type, bytes } of files)
      form.append('attachments[]', new Blob([new Uint8Array(bytes)], { type }), name);
    return this.#request(wireMessage, path, { token, body: form });
  }

  /** Works only on a message Chatwoot itself marked failed, and claims it so two calls send once. */
  retryMessage(account: number, token: string, conversation: number, message: number) {
    return this.#request(
      z.unknown(),
      `/api/v1/accounts/${number.parse(account)}/conversations/${number.parse(conversation)}/messages/${number.parse(message)}/retry`,
      { token, body: {} },
    );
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
