import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

type Row = Record<string, any> & { id: number };
export type Fault = 'refuse' | 'lose-answer' | 'reject';
type Person = { id: number; name?: string; phone_number?: string; email?: string };
/** One email as somebody's mail program wrote it. */
export type Mail = {
  subject?: string;
  from?: string;
  to?: string[];
  cc?: string[];
  text?: string;
  html?: string;
  id?: string;
  answers?: string[];
  auto?: boolean;
  files?: object[];
  at?: Date;
};

/** Follows the create and list behaviour of the pinned Chatwoot v4.21.0 source, including what it does not deduplicate. */
export async function fakeChatwoot(platformToken: string, port = 0) {
  const accounts: Row[] = [];
  const users: Row[] = [];
  const items: Record<'teams' | 'inboxes' | 'webhooks', Row[]> = { teams: [], inboxes: [], webhooks: [] };
  const requests: { call: string; token: string }[] = [];
  // Account ids are unique across every business in one database, and test files share one.
  let nextId = 100 + Math.floor(Math.random() * 1e9);
  let fault: { at: number; kind: Fault } | undefined;
  let sendFault: Fault | undefined;
  let deaf = false;
  /** Chats whose messages cannot be read for now. */
  const unreadable = new Set<number>();
  const conversations: Row[] = [];
  const messages: Row[] = [];
  const relayed: { url: string; body: any }[] = [];
  /** What the customer's phone got, which is less than the message holds on some channels. */
  const reached: { chat: number; text: string; file: string | null }[] = [];
  /** What left by email, as the customer's mail program would show it. */
  const letters: Row[] = [];
  const downloads = new Map<string, Buffer>();
  /** The address Telegram holds for a bot that some system already uses, by token. */
  const botHooks = new Map<string, string>();
  /** Codes Meta gave out, and the number each one stands for. A code works once. */
  const signIns = new Map<string, string>();
  /** The Pages behind each person's key from Meta, each with a key of its own. */
  const pages = new Map<string, { id: string; name: string }[]>();
  /** Refuses what Meta sends, as a server that is being restarted does. */
  let hooksDown = false;
  const kinds = ['incoming', 'outgoing', 'activity', 'template'];
  const wire = (message: Row) => ({
    ...message,
    message_type: kinds.indexOf(message.message_type),
    created_at: Math.floor(message.created_at.getTime() / 1000),
  });

  const channelTypes: Record<string, string> = {
    web_widget: 'Channel::WebWidget',
    telegram: 'Channel::Telegram',
    email: 'Channel::Email',
    whatsapp: 'Channel::Whatsapp',
  };
  function inboxFields({ name, channel, sender_name_type = 'friendly', business_name = null }: any) {
    if (!channel) return { name };
    const { type, bot_token, ...fields } = channel;
    return {
      name,
      sender_name_type,
      business_name,
      channel_type: channelTypes[type] ?? 'Channel::Api',
      ...fields,
      ...(bot_token && { bot_name: `bot_${bot_token.split(':')[0]}` }),
      ...(type === 'web_widget' && { web_widget_script: `<script>/* ${fields.website_url} */</script>` }),
      ...(fields.provider_config && {
        provider_config: { ...fields.provider_config, webhook_verify_token: 'chatwoot-verify' },
      }),
    };
  }

  /** `whatsapp_cloud_service.rb` sends `attachments.first` and leaves the caption out when that file is sound. */
  function carry(chat: Row, message: Row) {
    const whatsapp = items.inboxes.some(
      ({ id, channel_type }) => id === chat.inbox_id && channel_type === 'Channel::Whatsapp',
    );
    const files = whatsapp ? message.attachments.slice(0, 1) : message.attachments;
    const text = whatsapp && files[0]?.file_type === 'audio' ? '' : (message.content ?? '');
    for (const file of files.length ? files : [null])
      reached.push({ chat: chat.id, text: file === files[0] || !file ? text : '', file: file?.name ?? null });
  }
  function addMessage(chat: Row, fields: Record<string, any>) {
    const message: Row = {
      content: null,
      message_type: 'incoming',
      private: false,
      status: 'sent',
      source_id: null,
      content_attributes: {},
      sender: null,
      attachments: [],
      created_at: new Date(),
      ...fields,
      id: nextId++,
      conversation_id: chat.id,
      account_id: chat.account_id,
    };
    messages.push(message);
    chat.updated_at = Date.now();
    return message;
  }
  const addressForm = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*$/;
  /**
   * `message_builder.rb` keeps the copies as a list and refuses a wrong address. `conversation_reply_mailer.rb` writes
   * the letter: its own user stands in front of the business unless the inbox names the business alone.
   */
  function mailOut(chat: Row, { cc_emails, subject, email_html_content: html, ...input }: Row) {
    const inbox = items.inboxes.find(({ id }) => id === chat.inbox_id);
    if (inbox?.channel_type !== 'Channel::Email') return addMessage(chat, input);
    const cc = String(cc_emails ?? '')
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean);
    if (!cc.every((one) => addressForm.test(one))) return null;
    // `should_process_email_content?` looks at no code of a letter that has no words beside it.
    const written = input.content?.trim() ? html : undefined;
    const attributes = {
      ...input.content_attributes,
      ...(cc.length && { cc_emails: cc }),
      ...((written || subject) && {
        email: { subject, ...(written && { html_content: { full: written, reply: written } }) },
      }),
    };
    const message = addMessage(chat, { ...input, content_attributes: attributes });
    if (message.private) return message;
    const business = inbox.business_name || inbox.name;
    message.source_id = `<conversation/${chat.id}/messages/${message.id}@mail.example.test>`;
    letters.push({
      id: message.id,
      from: `${inbox.sender_name_type === 'professional' ? business : `CRM service from ${business}`} <${inbox.email}>`,
      to: chat.contact.email,
      cc,
      subject:
        subject ??
        (chat.mail_subject ? `Re: ${chat.mail_subject}` : `[#${chat.id}] New messages on this conversation`),
      html: written ?? (message.content ? `<p>${message.content}</p>` : ''),
      files: (message.attachments ?? []).map(({ name }: Row) => name),
      answers: messages.findLast((one) => one.conversation_id === chat.id && one.message_type === 'incoming')
        ?.source_id,
    });
    return message;
  }
  /** Senders known to an inbox that an app fills itself, as `contacts_controller.rb` keeps them. */
  const senders: Row[] = [];
  const contactCard = (one: Row) => ({
    id: one.id,
    name: one.name,
    email: one.email,
    phone_number: one.phone_number,
    contact_inboxes: one.sources.map(({ inbox, source_id }: Row) => ({ source_id, inbox: { id: inbox } })),
  });
  function inContacts(method: string, url: URL, account: number, input: any): [number, unknown] {
    const mine = senders.filter((one) => one.account_id === account);
    if (method === 'GET' && url.pathname.endsWith('/search')) {
      const q = url.searchParams.get('q')!.toLowerCase();
      const found = mine.filter((one) => (one.email ?? one.phone_number).includes(q));
      return [200, { payload: found.map(contactCard) }];
    }
    const more = /\/contacts\/(\d+)\/contact_inboxes$/.exec(url.pathname);
    if (method === 'POST' && more) {
      const one = mine.find(({ id }) => id === Number(more[1]));
      if (!one) return [404, {}];
      one.sources.push({ inbox: input.inbox_id, source_id: input.source_id });
      return [200, { source_id: input.source_id, inbox: { id: input.inbox_id } }];
    }
    if (method === 'POST' && url.pathname.endsWith('/contacts')) {
      // The server holds one contact for each address.
      if (mine.some((one) => (one.email ?? one.phone_number) === (input.email ?? input.phone_number)))
        return [422, {}];
      const source_id = `source-${nextId++}`;
      const one: Row = {
        id: nextId++,
        account_id: account,
        name: input.name,
        email: input.email,
        phone_number: input.phone_number,
        sources: [{ inbox: input.inbox_id, source_id }],
      };
      senders.push(one);
      return [200, { payload: { contact: contactCard(one), contact_inbox: { source_id } } }];
    }
    return [404, {}];
  }
  function inConversation(method: string, path: string, account: number, input: any): [number, unknown] {
    const url = new URL(path, 'http://local');
    const list = /\/conversations$/.exec(url.pathname);
    if (list && method === 'POST') {
      const one = senders.find(({ id, account_id }) => id === input.contact_id && account_id === account);
      if (!one?.sources.some((from: Row) => from.source_id === input.source_id)) return [422, {}];
      const chat = {
        id: nextId++,
        account_id: account,
        inbox_id: input.inbox_id,
        contact: { id: one.id, name: one.name, email: one.email, phone_number: one.phone_number },
        thread: '',
        updated_at: Date.now(),
      };
      conversations.push(chat);
      return [200, { id: chat.id }];
    }
    if (list) {
      if (deaf) return [503, {}];
      const since = Date.now() - Number(url.searchParams.get('updated_within')) * 1000;
      const mine = conversations.filter((chat) => chat.account_id === account && chat.updated_at >= since);
      return [
        200,
        { data: { payload: mine.map(({ contact, ...chat }) => ({ ...chat, meta: { sender: contact } })) } },
      ];
    }
    const at = /\/conversations\/(\d+)\/messages(?:\/(\d+)\/retry)?$/.exec(url.pathname);
    const chat = conversations.find(({ id, account_id }) => id === Number(at?.[1]) && account_id === account);
    if (!at || !chat) return [404, {}];
    if (unreadable.has(chat.id) && method === 'GET') return [503, {}];
    const mine = messages.filter(({ conversation_id }) => conversation_id === chat.id);
    if (at[2]) {
      const failed = mine.find(({ id, status }) => id === Number(at[2]) && status === 'failed');
      if (!failed) return [422, {}];
      failed.status = 'sent';
      failed.content_attributes = { ...failed.content_attributes, external_error: null };
      return [200, wire(failed)];
    }
    if (method === 'GET') {
      const before = Number(url.searchParams.get('before') ?? Infinity);
      const after = url.searchParams.get('after');
      const page = after
        ? mine.filter(({ id }) => id > Number(after)).slice(0, 100)
        : mine.filter(({ id }) => id < before).slice(-20);
      return [200, { payload: page.map(wire) }];
    }
    const sent = mailOut(chat, { ...input, sender: { id: 1, type: 'user' } });
    if (!sent) return [422, {}];
    if (sent.message_type === 'outgoing' && !sent.private) carry(chat, sent);
    return [200, wire({ ...sent, source_id: null })];
  }

  const body = async (request: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const type = request.headers['content-type'] ?? '';
    if (!type.startsWith('multipart/')) return bytes.length ? JSON.parse(bytes.toString()) : {};
    const form = await new Response(bytes, { headers: { 'content-type': type } }).formData();
    const files = form.getAll('attachments[]') as File[];
    return {
      content: form.get('content'),
      message_type: form.get('message_type'),
      private: form.get('private') === 'true',
      content_attributes: JSON.parse(String(form.get('content_attributes'))),
      voice: form.get('is_voice_message') === 'true',
      ...(form.has('source_id') && { source_id: form.get('source_id') }),
      ...Object.fromEntries(
        ['cc_emails', 'subject', 'email_html_content'].flatMap((key) =>
          form.has(key) ? [[key, form.get(key)]] : [],
        ),
      ),
      attachments: await Promise.all(
        files.map(async (file) => ({
          id: nextId++,
          file_type: /^(image|audio|video)\//.exec(file.type)?.[1] ?? 'file',
          name: file.name,
          type: file.type,
          file_size: file.size,
        })),
      ),
    };
  };
  function answer(method: string, path: string, token: string, input: any): [number, unknown] {
    const platform = /^\/platform\/api\/v1\/(accounts|users)(?:\/(\d+)\/account_users)?$/.exec(path);
    if (platform) {
      if (token !== platformToken) return [401, { error: 'Invalid access_token' }];
      if (platform[2]) {
        const user = users.find(({ id }) => id === input.user_id)!;
        user.accounts.add(Number(platform[2]));
        return [200, { account_id: Number(platform[2]), user_id: user.id }];
      }
      if (platform[1] === 'accounts') {
        if (method === 'GET') return [200, accounts];
        accounts.push({ ...input, id: nextId++ });
        return [200, accounts.at(-1)];
      }
      let user = users.find(({ email }) => email === input.email);
      if (!user) {
        user = {
          id: nextId++,
          email: input.email,
          access_token: `user-token-${nextId}`,
          accounts: new Set(),
        };
        users.push(user);
      }
      return [200, { id: user.id, access_token: user.access_token }];
    }
    const chatAccount = /^\/api\/v1\/accounts\/(\d+)\/conversations/.exec(path);
    if (chatAccount) {
      const account = Number(chatAccount[1]);
      if (!users.find(({ access_token }) => access_token === token)?.accounts.has(account)) return [401, {}];
      return inConversation(method, path, account, input);
    }
    const filing = /^\/api\/v1\/accounts\/(\d+)\/contacts(\/search|\/\d+\/contact_inboxes)?(\?|$)/.exec(path);
    if (filing && (method === 'POST' || path.includes('/search'))) {
      const account = Number(filing[1]);
      if (!users.find(({ access_token }) => access_token === token)?.accounts.has(account)) return [401, {}];
      return inContacts(method, new URL(path, 'http://local'), account, input);
    }
    const person = /^\/api\/v1\/accounts\/(\d+)\/contacts\/(\d+)$/.exec(path);
    if (person && method === 'DELETE') {
      const account = Number(person[1]);
      if (!users.find(({ access_token }) => access_token === token)?.accounts.has(account)) return [401, {}];
      const left = conversations.filter(({ contact }) => contact?.id !== Number(person[2]));
      if (left.length === conversations.length) return [404, {}];
      conversations.splice(0, conversations.length, ...left);
      return [200, {}];
    }
    if (person && method === 'GET') {
      const account = Number(person[1]);
      if (!users.find(({ access_token }) => access_token === token)?.accounts.has(account)) return [401, {}];
      const theirs = conversations.filter(
        (chat) => chat.account_id === account && chat.contact?.id === Number(person[2]),
      );
      if (!theirs.length) return [404, {}];
      return [
        200,
        {
          payload: {
            ...theirs[0].contact,
            contact_inboxes: theirs.map(({ inbox_id, contact }) => ({
              source_id: `at-meta-${contact.id}`,
              inbox: { id: inbox_id },
            })),
          },
        },
      ];
    }
    const closed = /^\/platform\/api\/v1\/accounts\/(\d+)$/.exec(path);
    if (closed && method === 'DELETE') {
      if (token !== platformToken) return [401, {}];
      const at = accounts.findIndex(({ id }) => id === Number(closed[1]));
      return at < 0 ? [404, {}] : [200, accounts.splice(at, 1)[0]];
    }
    const gone = /^\/api\/v1\/accounts\/(\d+)\/inboxes\/(\d+)$/.exec(path);
    if (gone && method === 'DELETE') {
      const at = items.inboxes.findIndex(
        ({ id, account_id }) => id === Number(gone[2]) && account_id === Number(gone[1]),
      );
      return at < 0 ? [404, {}] : [200, items.inboxes.splice(at, 1)[0]];
    }
    if (gone && method === 'PATCH') {
      const mine = users.find(({ access_token }) => access_token === token)?.accounts.has(Number(gone[1]));
      const row = items.inboxes.find(
        ({ id, account_id }) => id === Number(gone[2]) && account_id === Number(gone[1]),
      );
      if (!row || !mine) return [404, {}];
      if (input.channel?.type) return [422, {}];
      // `inboxes_controller.rb` writes the fields of the channel on the channel, and the list shows them side by side.
      const { channel } = input;
      const { bot_token, ...changed } = channel ?? {};
      return [
        200,
        Object.assign(
          row,
          input,
          changed,
          bot_token && { bot_name: `bot_${bot_token.split(':')[0]}` },
          changed.provider_config && {
            provider_config: { ...changed.provider_config, webhook_verify_token: 'chatwoot-verify' },
          },
          channel && { reauthorization_required: false },
        ),
      ];
    }
    const facebook =
      /^\/api\/v1\/accounts\/(\d+)\/callbacks\/(facebook_pages|register_facebook_page|reauthorize_page)$/.exec(
        path,
      );
    if (facebook) {
      const account = Number(facebook[1]);
      if (!users.find(({ access_token }) => access_token === token)?.accounts.has(account)) return [401, {}];
      const mine = items.inboxes.filter(({ account_id }) => account_id === account);
      const theirs = pages.get(input.omniauth_token ?? input.user_access_token?.replace(/^long-/, ''));
      if (facebook[2] === 'facebook_pages')
        return theirs
          ? [
              200,
              {
                data: {
                  page_details: theirs.map((page) => ({
                    ...page,
                    access_token: `key-of-${page.id}`,
                    exists: mine.some(({ page_id }) => page_id === page.id),
                  })),
                  user_access_token: `long-${input.omniauth_token}`,
                },
              },
            ]
          : [500, {}];
      if (facebook[2] === 'reauthorize_page') {
        const row = mine.find(({ id }) => id === input.inbox_id);
        if (!row || !theirs?.some(({ id }) => id === row.page_id)) return [422, {}];
        return [200, { data: Object.assign(row, { reauthorization_required: false }) }];
      }
      if (input.page_access_token !== `key-of-${input.page_id}`) return [422, {}];
      // A Page is unique in one account only. A second account is not told that it is taken.
      if (mine.some(({ page_id }) => page_id === input.page_id)) return [500, {}];
      const row: Row = {
        id: nextId++,
        account_id: account,
        name: input.inbox_name,
        channel_type: 'Channel::FacebookPage',
        page_id: input.page_id,
        reauthorization_required: false,
      };
      items.inboxes.push(row);
      return [200, row];
    }
    const joining = /^\/api\/v1\/accounts\/(\d+)\/whatsapp\/authorization$/.exec(path);
    if (joining) {
      const account = Number(joining[1]);
      if (!users.find(({ access_token }) => access_token === token)?.accounts.has(account)) return [401, {}];
      const number = signIns.get(input.code);
      signIns.delete(input.code);
      const known = items.inboxes.find(({ phone_number }) => phone_number === number);
      if (!number || !input.waba_id || known?.id !== input.inbox_id) return [422, { success: false }];
      const row: Row = known ?? { id: nextId++, account_id: account };
      Object.assign(row, {
        name: 'Verified shop WhatsApp',
        channel_type: 'Channel::Whatsapp',
        phone_number: number,
        provider: 'whatsapp_cloud',
        reauthorization_required: false,
        provider_config: {
          api_key: `key-from-${input.code}`,
          phone_number_id: input.phone_number_id ?? '123456789',
          business_account_id: input.waba_id,
          source: 'embedded_signup',
          webhook_verify_token: 'chatwoot-verify',
        },
      });
      if (!known) items.inboxes.push(row);
      return [200, { success: true, id: row.id, name: row.name, channel_type: 'whatsapp' }];
    }
    const hook = method === 'PATCH' && /^\/api\/v1\/accounts\/(\d+)\/webhooks\/(\d+)$/.exec(path);
    if (hook) {
      const row = items.webhooks.find(
        ({ id, account_id }) => id === Number(hook[2]) && account_id === Number(hook[1]),
      );
      const mine = users.find(({ access_token }) => access_token === token)?.accounts.has(Number(hook[1]));
      if (!row || !mine) return [401, {}];
      return [200, { payload: { webhook: Object.assign(row, input.webhook) } }];
    }
    const scoped = /^\/api\/v1\/accounts\/(\d+)\/(teams|inboxes|webhooks)$/.exec(path);
    if (!scoped) return [404, {}];
    const account = Number(scoped[1]);
    if (!users.find(({ access_token }) => access_token === token)?.accounts.has(account)) return [401, {}];
    const kind = scoped[2] as keyof typeof items;
    const mine = items[kind].filter(({ account_id }) => account_id === account);
    const phone = kind === 'inboxes' && method === 'POST' && input.channel?.phone_number;
    if (phone && items.inboxes.some(({ phone_number }) => phone_number === phone)) return [422, {}];
    const mailbox = kind === 'inboxes' && method === 'POST' && input.channel?.email;
    if (mailbox && items.inboxes.some(({ email }) => email === mailbox)) return [422, {}];
    if (method === 'GET')
      return [
        200,
        { teams: mine, inboxes: { payload: mine }, webhooks: { payload: { webhooks: mine } } }[kind],
      ];
    const fields = {
      teams: input.team,
      inboxes: inboxFields(input),
      webhooks: input.webhook,
    }[kind];
    if (kind !== 'inboxes' && mine.some(({ name, url }) => (url ?? name) === (fields.url ?? fields.name)))
      return [422, {}];
    const row: Row = {
      ...fields,
      id: nextId++,
      account_id: account,
      ...(kind === 'webhooks' ? { secret: `signing-secret-for-account-${account}` } : {}),
      ...(kind === 'inboxes' ? { inbox_identifier: `inbox-${nextId}` } : {}),
    };
    items[kind].push(row);
    return [200, kind === 'webhooks' ? { payload: { webhook: row } } : row];
  }

  const server = createServer(async (request, response) => {
    if (request.url!.startsWith('/webhooks/whatsapp/')) {
      if (hooksDown) return void response.writeHead(503).end();
      relayed.push({ url: decodeURIComponent(request.url!), body: await body(request) });
      return void response.writeHead(200).end();
    }
    // `/bot` checks the older signature and the other address the newer one, both over the bytes as they came.
    const hook = { '/bot': 'sha1', '/webhooks/instagram': 'sha256' }[request.url!];
    if (hook) {
      if (hooksDown) return void response.writeHead(503).end();
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      const raw = Buffer.concat(chunks);
      const seal = `${hook}=${createHmac(hook, 'local-only-app-secret').update(raw).digest('hex')}`;
      if (request.headers[hook === 'sha1' ? 'x-hub-signature' : 'x-hub-signature-256'] !== seal)
        return void response.writeHead(400).end();
      relayed.push({ url: request.url!, body: JSON.parse(raw.toString()) });
      return void response.writeHead(200).end();
    }
    // Telegram, for the one question asked before a bot is connected.
    const bot = /^\/bot([^/]+)\/getWebhookInfo$/.exec(request.url!)?.[1];
    if (bot)
      return void response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ ok: true, result: { url: botHooks.get(bot) ?? '' } }));
    const file = downloads.get(request.url!);
    if (file) return void response.writeHead(200, { 'content-length': file.length }).end(file);
    if (request.url!.startsWith('/redirect/'))
      return void response.writeHead(302, { location: request.url!.slice('/redirect'.length) }).end();
    const token = (request.headers.authorization ?? '').replace('Bearer ', '');
    const input = await body(request);
    requests.push({ call: `${request.method} ${request.url}`, token });
    const failing = fault?.at === requests.length ? fault.kind : undefined;
    const sending =
      request.method === 'POST' && /\/messages(\/\d+\/retry)?$/.test(request.url!) ? sendFault : undefined;
    if (sending) sendFault = undefined;
    if (sending === 'refuse') return void response.writeHead(503).end();
    if (sending === 'reject') return void response.writeHead(422).end();
    if (failing === 'refuse') return void response.writeHead(503).end();
    const [status, result] = answer(request.method!, request.url!, token, input);
    if (failing || sending) return void response.destroy();
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(result));
  });
  // A test may pause for longer than the five seconds after which the server would hang up between two requests.
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    accounts,
    users,
    items,
    requests,
    conversations,
    messages,
    signIns,
    pages,
    botHooks,
    stopHooks: (stopped: boolean) => void (hooksDown = stopped),
    relayed,
    reached,
    unreadable,
    letters,
    /** What the customer or the business phone does outside this app. */
    chat(account: number, inbox: number, contact: Person, thread = '') {
      const existing = conversations.find(
        (chat) =>
          chat.account_id === account &&
          chat.inbox_id === inbox &&
          chat.contact.id === contact.id &&
          (chat.thread ?? '') === thread,
      );
      if (existing) return existing;
      conversations.push({
        id: nextId++,
        account_id: account,
        inbox_id: inbox,
        contact,
        thread,
        updated_at: Date.now(),
      });
      return conversations.at(-1)!;
    },
    addMessage,
    addInbox(account: number, fields: Record<string, unknown>) {
      const inbox: Row = { name: 'Inbox', ...fields, id: nextId++, account_id: account };
      items.inboxes.push(inbox);
      return inbox;
    },
    /** The address redirects, as the real server's file links do. */
    addFile(name: string, bytes: Buffer) {
      const path = `/files/${nextId++}/${encodeURIComponent(name)}`;
      downloads.set(path, bytes);
      return { id: nextId++, data_url: `${url}/redirect${path}`, file_size: bytes.length };
    },
    /** `imap/base_fetch_email_service.rb` puts the address of its own copy where the letter showed a picture. */
    addPicture(name: string, bytes: Buffer) {
      const path = `/rails/active_storage/blobs/redirect/${nextId++}/${name}`;
      downloads.set(path, bytes);
      return `${url}${path}`;
    },
    /**
     * A letter as `mail_presenter.rb` hands it on: the whole text part with everything quoted in it, and the names of
     * other letters without their brackets. Everybody's letters carry the contact who began the chat as their sender.
     */
    addLetter(chat: Row, { text, html, files = [], at, ...mail }: Mail) {
      const id = mail.id ?? `letter-${nextId++}@customer.example.test`;
      chat.mail_subject ??= mail.subject;
      const part = (full?: string) => (full === undefined ? {} : { full, reply: full, quoted: full });
      return addMessage(chat, {
        content: text ?? html?.replace(/<[^>]*>/g, ''),
        content_type: 'incoming_email',
        source_id: id,
        sender: { ...chat.contact, type: 'contact' },
        attachments: files,
        ...(at && { created_at: at }),
        content_attributes: {
          email: {
            subject: mail.subject ?? null,
            from: [mail.from ?? chat.contact.email],
            to: mail.to ?? [items.inboxes.find(({ id }) => id === chat.inbox_id)?.email],
            cc: mail.cc ?? null,
            bcc: null,
            date: new Date().toISOString(),
            message_id: id,
            in_reply_to: mail.answers?.at(-1)?.replace(/[<>]/g, '') ?? null,
            references: mail.answers?.map((one) => one.replace(/[<>]/g, '')) ?? null,
            multipart: html !== undefined,
            number_of_attachments: files.length,
            auto_reply: mail.auto ?? false,
            text_content: part(text),
            html_content: part(html),
          },
          cc_email: mail.cc ?? null,
          bcc_email: null,
        },
      });
    },
    event(name: 'message_created' | 'message_updated', chat: Row, message: Row) {
      return {
        ...message,
        event: name,
        created_at: message.created_at.toISOString(),
        account: { id: chat.account_id },
        inbox: { id: chat.inbox_id },
        conversation: {
          id: chat.id,
          inbox_id: chat.inbox_id,
          meta: { sender: chat.contact },
          ...(chat.additional_attributes && { additional_attributes: chat.additional_attributes }),
        },
      };
    },
    /** A contact comes without a type, while staff and bots name theirs. */
    typing: (on: boolean, chat: Row, user: object = chat.contact) => ({
      event: `conversation_typing_${on ? 'on' : 'off'}`,
      user,
      conversation: {
        id: chat.id,
        inbox_id: chat.inbox_id,
        account: { id: chat.account_id },
        meta: { sender: chat.contact },
      },
      is_private: false,
    }),
    failNextSend: (kind: Fault) => void (sendFault = kind),
    /** Refuses to list changed conversations, so nothing is recovered behind a test's back. */
    stopListing: (stopped: boolean) => void (deaf = stopped),
    failAt(at: number, kind: Fault) {
      requests.length = 0;
      fault = { at, kind };
    },
    recover: () => void (fault = undefined),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
