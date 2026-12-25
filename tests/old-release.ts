import { createCipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';

/** The newest migration of the last release that went live. A database of that release has these and no later ones. */
export const lastRelease = '034-sign-up-links';

type Database = Pick<PGlite, 'query' | 'exec'>;
type Row = Record<string, unknown>;
const id = () => crypto.randomUUID();
const day = 86_400_000;
export const daysAgo = (days: number, minutes = 0) =>
  new Date(Date.now() - days * day + minutes * 60_000).toISOString();
export const digest = (text: string) => createHash('sha256').update(text).digest('hex');

export async function oldSchema(db: Database) {
  await db.exec('create table schema_migrations (id text primary key)');
  for (const name of readdirSync('migrations')
    .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file <= `${lastRelease}.sql`)
    .sort()) {
    await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
  }
}

/** Writes one row the way the old release stored it. Its own triggers run as they did. */
const putInto = (db: Database) => async (table: string, row: Row) => {
  const names = Object.keys(row);
  await db.query(
    `insert into "${table}" (${names.map((name) => `"${name}"`).join()}) values (${names.map((_, at) => `$${at + 1}`).join()})`,
    Object.values(row),
  );
};

/** Seals a secret exactly as the last release did, so the test proves that what was sealed then still opens. */
function sealed(context: string, value: string) {
  const key = Buffer.from(hkdfSync('sha256', process.env.AUTH_SECRET!, '', 'crm-local-credential-key', 32));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['1', ...[iv, body, cipher.getAuthTag()].map((part) => part.toString('base64url'))].join('.');
}

export async function oldPerson(db: Database, name: string) {
  const user = id();
  const email = `${name.toLowerCase().replaceAll(' ', '-')}-${user}@example.test`;
  const at = daysAgo(300);
  await putInto(db)('user', { id: user, name, email, createdAt: at, updatedAt: at });
  await putInto(db)('session', {
    id: id(),
    token: id(),
    userId: user,
    expiresAt: daysAgo(-7),
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
  });
  return { id: user, name, email, mfaVerified: true, mfaEnrolled: true };
}
export type Person = Awaited<ReturnType<typeof oldPerson>>;

export const channelKinds = [
  'whatsapp',
  'instagram',
  'messenger',
  'web',
  'email',
  'telegram',
  'sms',
  'test',
] as const;
export type Kind = (typeof channelKinds)[number];

/** Labels as people typed them. Some differ only in capitals and spaces, and some break the rules for new names. */
export const typed = {
  first: ['VIP', 'Hot, soon', 'Repair / waiting', 'عميل قديم', 'L'.repeat(60)],
  second: ['vip', 'Hot,  soon', 'عميل  قديم'],
  third: ['Vip'],
  /** Only a saved audience could name one this long. */
  long: `Came to the winter market and asked ${'again and '.repeat(5)}again`,
};

/** The numbers that the message server gave to things. A stand-in server can hand out its own. */
export type Wire = {
  account: number;
  token: string;
  inbox(kind: Kind): number;
  chat(kind: Kind, contact: { id: number; name: string; phone_number?: string }): number;
  message(chat: number, said: { text: string; incoming: boolean; at: string; status?: string }): number;
};
let number = 1000 + Math.floor(Math.random() * 1e9);
export const plainWire = (): Wire => ({
  account: number++,
  token: 'old-token',
  inbox: () => number++,
  chat: () => number++,
  message: () => number++,
});

export type Staff = Record<'owner' | 'manager' | 'lead' | 'agent' | 'colleague' | 'finance' | 'gone', Person>;
type Look = {
  name: string;
  locale: 'en' | 'ar';
  currency: string;
  zone: string;
  staff: Staff;
  wire?: Wire;
  words: { professions: [string, string]; customer: string; item: string };
};

const allDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ day: weekday, opens: '00:00', closes: '23:59' }));

/** One business as it stood on the last release, with rows for everything the newer migrations change or lean on. */
export async function oldBusiness(db: Database, look: Look) {
  const put = putInto(db);
  const { staff, words, wire = plainWire() } = look;
  const workspace_id = id();
  const own = (table: string, row: Row) => put(table, { workspace_id, ...row });
  await put('workspaces', {
    id: workspace_id,
    name: look.name,
    locale: look.locale,
    currency: look.currency,
    time_zone: look.zone,
    created_at: daysAgo(300),
    pipeline: 'retail',
    setup_finished_at: daysAgo(299),
    auto_assign: false,
    away_reply: { on: false, en: 'We are closed.', ar: 'نحن مغلقون الآن.' },
    escalation_policy: { hours: allDay, holidays: [], warningMinutes: 5, escalationMinutes: 10 },
    outreach_policy: {
      perDay: 5,
      consent: 'wroteFirst',
      perDeal: 3,
      perWeek: 14,
      quietTo: '00:00',
      quietFrom: '00:00',
    },
  });

  // People: every role, one who leads teams only, and one who left.
  const roles = {
    owner: 'owner',
    manager: 'manager',
    lead: 'manager',
    agent: 'agent',
    colleague: 'agent',
    finance: 'finance',
    gone: 'agent',
  } as const;
  for (const [part, role] of Object.entries(roles)) {
    const person = staff[part as keyof Staff];
    await own('memberships', {
      user_id: person.id,
      role,
      name: person.name,
      scope: part === 'lead' ? 'teams' : 'workspace',
      languages: ['en'],
      seen_at: daysAgo(1),
      revoked_at: part === 'gone' ? daysAgo(20) : null,
    });
  }
  const teams = { north: id(), south: id(), closed: id() };
  await own('teams', { id: teams.north, name: 'North' });
  await own('teams', { id: teams.south, name: 'South' });
  await own('teams', { id: teams.closed, name: 'Harbour', archived_at: daysAgo(40) });
  for (const [team, person] of [
    [teams.north, staff.lead],
    [teams.north, staff.agent],
    // The last release let finance staff be in a team.
    [teams.north, staff.finance],
    [teams.south, staff.colleague],
    [teams.closed, staff.gone],
  ] as const)
    await own('team_members', { team_id: team, user_id: person.id });
  const invitation = digest(id());
  await own('invitations', {
    id: id(),
    digest: digest(invitation),
    email: `invited-${workspace_id}@example.test`,
    role: 'manager',
    issuer: staff.owner.id,
  });

  // Connections and channels.
  const [chatwoot, commerce] = [id(), id()];
  await own('chatwoot_provisioning', { account_id: wire.account, created_at: daysAgo(290) });
  await own('integrations', {
    id: chatwoot,
    kind: 'chatwoot',
    external_id: String(wire.account),
    created_at: daysAgo(290),
    caught_up_at: daysAgo(3),
  });
  await own('integrations', { id: commerce, kind: 'commerce', created_at: daysAgo(290) });
  for (const [integration_id, purpose, secret] of [
    [chatwoot, 'api', wire.token],
    [chatwoot, 'signing', 'old-signing-secret'],
    [commerce, 'signing', 'old-commerce-secret'],
  ]) {
    const credential = id();
    await own('integration_credentials', {
      id: credential,
      integration_id,
      purpose,
      sealed: sealed(`integration:${workspace_id}:${integration_id}:${credential}`, secret),
    });
  }
  const channels = {} as Record<Kind, string>;
  for (const kind of channelKinds) {
    channels[kind] = id();
    await own('channels', {
      id: channels[kind],
      integration_id: chatwoot,
      external_id: String(wire.inbox(kind)),
      kind,
      name: `Old ${kind}`,
      asset: kind === 'test' ? null : `${kind}:${workspace_id}`,
      team_id: kind === 'whatsapp' ? teams.north : null,
      created_at: daysAgo(200),
      connected_at: daysAgo(200),
    });
  }
  await own('channels', {
    id: id(),
    integration_id: chatwoot,
    external_id: '1',
    kind: 'instagram',
    name: 'Closed',
    archived_at: daysAgo(100),
  });
  await own('channel_access', { kind: 'whatsapp', owner_id: staff.owner.id, approval: 'approved' });
  for (const language of ['en', 'ar'])
    await own('message_templates', {
      id: id(),
      channel_id: channels.whatsapp,
      name: 'spring_offer',
      language,
      category: 'MARKETING',
      status: 'APPROVED',
      body: 'Hello {{1}}, the spring collection is here.',
      fields: ['1'],
      usable: true,
    });
  await own('history_imports', {
    id: id(),
    channel_id: channels.whatsapp,
    requested_by: staff.owner.id,
    state: 'done',
    progress: 100,
    messages: 2,
    finished_at: daysAgo(199),
  });

  // Customers and their chats, one for each channel and more for the odd cases.
  type Chat = { conversation: string; contact: string; external: number | null };
  const contactOf = async (name: string, extra: Row = {}) => {
    const contact = id();
    await own('contacts', { id: contact, name, created_at: daysAgo(150), updated_at: daysAgo(30), ...extra });
    return contact;
  };
  let phones = 10_000_000 + (number++ % 1_000_000);
  const chatOf = async (
    kind: Kind | null,
    name: string,
    contact: Row = {},
    chat: Row = {},
  ): Promise<Chat> => {
    const person = await contactOf(name, contact);
    const phone = kind === 'whatsapp' ? `+2010${phones++}` : null;
    const source = number++;
    const external = kind && wire.chat(kind, { id: source, name, ...(phone && { phone_number: phone }) });
    if (phone)
      await own('contact_identities', {
        id: id(),
        contact_id: person,
        kind: 'phone',
        value: phone,
        verified_at: daysAgo(100),
      });
    if (kind)
      await own('contact_sources', { integration_id: chatwoot, external_id: source, contact_id: person });
    const conversation = id();
    await own('conversations', {
      id: conversation,
      contact_id: person,
      channel: kind ? `Old ${kind}` : 'Walk-in',
      channel_id: kind && channels[kind],
      external_id: external,
      person_key: phone && `phone:${phone.slice(1)}`,
      created_at: daysAgo(100),
      ...chat,
    });
    return { conversation, contact: person, external };
  };
  const say = async (
    chat: Chat,
    direction: 'incoming' | 'outgoing' | 'note',
    at: string,
    extra: Row = {},
  ) => {
    const message = id();
    const text = String(
      extra.text ?? (direction === 'incoming' ? 'Do you have this in blue?' : 'Yes, we do.'),
    );
    const sent = direction === 'outgoing' && chat.external && !extra.sent_from;
    const state = extra.state ?? (direction === 'outgoing' && chat.external ? 'read' : null);
    const known = chat.external && direction !== 'note' && !['queued', 'sending'].includes(String(state));
    await own('messages', {
      id: message,
      conversation_id: chat.conversation,
      direction,
      text,
      created_at: at,
      ...(known && {
        external_id: wire.message(chat.external!, {
          text,
          incoming: direction === 'incoming',
          at,
          status: state ? String(state) : undefined,
        }),
      }),
      ...(sent && { attempted_at: at }),
      ...(direction === 'outgoing' && !extra.sent_from && { request_id: id() }),
      ...(direction === 'outgoing' && !extra.sent_from && !extra.automated && { actor: staff.agent.id }),
      ...extra,
      state,
    });
    return message;
  };

  const [cook, driver] = words.professions;
  const sale = await chatOf(
    'whatsapp',
    words.customer,
    { profession: cook, country: 'EG', language: look.locale, interests: ['city'], labels: typed.first },
    { assignee: staff.agent.id, assigned_at: daysAgo(90), team_id: teams.north, language: look.locale },
  );
  await say(sale, 'incoming', daysAgo(90));
  await say(sale, 'outgoing', daysAgo(90, 4));
  await say(sale, 'note', daysAgo(90, 5), { actor: staff.manager.id, text: 'A regular.' });
  for (const [step, state] of ['sent', 'delivered', 'read', 'failed', 'unsure', 'sending'].entries())
    await say(sale, 'outgoing', daysAgo(60 - step), {
      state,
      text: `Reply that is ${state}`,
      failure: state === 'failed' ? 'refused' : null,
    });
  await say(sale, 'outgoing', daysAgo(50), {
    sent_from: 'phone',
    state: 'delivered',
    text: 'From the shop phone',
  });
  await say(sale, 'outgoing', daysAgo(49), {
    sent_from: 'chatwoot',
    state: 'delivered',
    text: 'From another tab',
  });
  const picture = await say(sale, 'incoming', daysAgo(0, -300), { text: 'Like this one' });
  const files = { picture: id(), voice: id(), pair: [id(), id()] };
  const file = (fileId: string, message: string, chat: Chat, extra: Row = {}) =>
    own('attachments', {
      id: fileId,
      conversation_id: chat.conversation,
      message_id: message,
      name: 'bicycle.png',
      media_type: 'image/png',
      byte_count: 8,
      ready_at: daysAgo(1),
      ...extra,
    });
  await file(files.picture, picture, sale);
  await file(files.voice, picture, sale, {
    name: 'voice.ogg',
    media_type: 'audio/ogg',
    voice: true,
    failure: null,
  });

  const south = await chatOf(
    'instagram',
    `${words.customer} 2`,
    { profession: driver, country: 'JO', labels: typed.third },
    { assignee: staff.colleague.id, assigned_at: daysAgo(30), team_id: teams.south },
  );
  await say(south, 'incoming', daysAgo(30));
  await say(south, 'outgoing', daysAgo(30, 20), { actor: staff.colleague.id });

  const waiting = await chatOf('messenger', `${words.customer} 3`, { country: 'SA' });
  await say(waiting, 'incoming', daysAgo(0, -90));

  const closed = await chatOf('web', `${words.customer} 4`, { profession: cook });
  await say(closed, 'incoming', daysAgo(40));
  await say(closed, 'outgoing', daysAgo(40, 30));
  await db.query('update conversations set resolved_at=$2,resolved_by=$3 where id=$1', [
    closed.conversation,
    daysAgo(39),
    staff.agent.id,
  ]);

  const others: Chat[] = [];
  for (const kind of ['email', 'telegram', 'sms', 'test'] as const) {
    const chat = await chatOf(
      kind,
      `${words.customer} ${kind}`,
      {},
      { assignee: staff.manager.id, assigned_at: daysAgo(25) },
    );
    await say(chat, 'incoming', daysAgo(25));
    others.push(chat);
  }
  const walkIn = await chatOf(
    null,
    `${words.customer} 5`,
    {},
    { assignee: staff.agent.id, assigned_at: daysAgo(35) },
  );
  await say(walkIn, 'incoming', daysAgo(35));
  await say(walkIn, 'outgoing', daysAgo(35, 2));

  const imported = await chatOf(
    'whatsapp',
    `${words.customer} 6`,
    {},
    { imported: true, created_at: daysAgo(201) },
  );
  await say(imported, 'incoming', daysAgo(260), { imported: true });
  await say(imported, 'outgoing', daysAgo(260, 9), { imported: true, sent_from: 'phone', state: 'read' });

  const left = await chatOf(
    'sms',
    `${words.customer} 7`,
    {},
    // Somebody who left the business keeps the closed chats they had.
    { assignee: staff.gone.id, assigned_at: daysAgo(80), team_id: teams.closed },
  );
  await say(left, 'incoming', daysAgo(80));
  await say(left, 'outgoing', daysAgo(80, 5), { actor: staff.gone.id });

  // Sales: a deal in every stage of the last release, with what the last release wrote around it.
  const product = id();
  await own('products', {
    id: product,
    sku: 'CITY-1',
    name: words.item,
    amount: 45_000,
    currency: look.currency,
  });
  const deals: Record<string, string> = {};
  const refs: Record<string, string> = {};
  type Deal = {
    days: number;
    quoted?: number;
    sent?: number;
    settled?: number;
    refunded?: number;
    status?: string;
  };
  const deal = async (key: string, stage: string, about: Deal, chat = sale) => {
    deals[key] = id();
    const at = about.days;
    await own('opportunities', {
      id: deals[key],
      conversation_id: chat.conversation,
      name: `${words.item} ${key}`,
      stage,
      created_at: daysAgo(at),
      lost_reason: stage === 'Lost' ? 'Price' : null,
      // The last release credited a sale to whoever sent its first offer.
      sales_owner: about.sent === undefined ? null : staff.agent.id,
    });
    if (stage === 'Lost')
      await own('opportunity_losses', {
        id: id(),
        opportunity_id: deals[key],
        actor_id: staff.agent.id,
        reason: 'Price',
        lost_at: daysAgo(at - 2),
      });
    if (about.quoted === undefined) return;
    await quote(key, 'initial', about);
  };
  const quote = async (
    key: string,
    kind: string,
    { days, quoted, sent, settled, refunded = 0, status }: Deal,
    ref = id(),
  ) => {
    refs[`${key}${kind === 'initial' ? '' : ` ${kind}`}`] = ref;
    await own('quotes', {
      id: ref,
      opportunity_id: deals[key],
      name: words.item,
      amount: 45_000,
      currency: look.currency,
      kind,
      created_at: daysAgo(days - quoted!),
      expires_at: daysAgo(days - quoted! - 30),
    });
    await own('quote_lines', {
      quote_id: ref,
      position: 1,
      product_id: product,
      sku: 'CITY-1',
      name: words.item,
      unit_amount: 45_000,
      quantity: 1,
    });
    await own('orders', {
      ref,
      quote_id: ref,
      status: status ?? (settled === undefined ? 'awaiting' : 'paid'),
      sent_at: sent === undefined ? null : daysAgo(days - sent),
      settled_at: settled === undefined ? null : daysAgo(days - settled),
      fulfilled_at: status === 'fulfilled' ? daysAgo(days - settled! - 1) : null,
      refunded,
    });
    if (refunded)
      await own('refunds', { ref, refund_id: `refund-${ref}`, amount: refunded, refunded_at: daysAgo(1) });
  };
  await deal('new', 'New', { days: 8 });
  await deal('interested', 'Interested', { days: 12 });
  await deal('offered', 'Offer sent', { days: 14, quoted: 1 });
  await deal('awaiting', 'Awaiting payment', { days: 16, quoted: 1, sent: 1 });
  await deal('paid', 'Paid', { days: 18, quoted: 1, sent: 1, settled: 3 });
  await deal('active', 'Active', { days: 20, quoted: 1, sent: 1, settled: 2, status: 'fulfilled' });
  await deal('fulfilled', 'Fulfilled', { days: 22, quoted: 1, sent: 1, settled: 2, status: 'fulfilled' });
  await deal('slow', 'Fulfilled', { days: 55, quoted: 1, sent: 2, settled: 40, status: 'fulfilled' });
  await deal('lost', 'Lost', { days: 24 });
  await deal('refused', 'Lost', { days: 26, quoted: 2, sent: 2 });
  await deal('part', 'Fulfilled', {
    days: 28,
    quoted: 1,
    sent: 1,
    settled: 4,
    status: 'fulfilled',
    refunded: 5_000,
  });
  await deal('refunded', 'Paid', { days: 30, quoted: 1, sent: 1, settled: 4, refunded: 45_000 });
  await deal('walked in', 'New', { days: 9 }, walkIn);
  await deal('history', 'Interested', { days: 40 }, imported);
  await quote('fulfilled', 'renewal', { days: 22, quoted: 12, sent: 12, settled: 13 });
  const log = (actor: string, action: string, subject: string, at: string, detail: Row | null = null) =>
    own('tenant_audit', { id: id(), actor, action, subject, occurred_at: at, detail });
  await log(staff.agent.id, 'opportunity.Interested', deals.interested, daysAgo(11), {
    before: { stage: 'New' },
    after: { stage: 'Interested' },
  });
  await log(staff.agent.id, 'opportunity.Lost', deals.lost, daysAgo(22), {
    before: { stage: 'New' },
    after: { stage: 'Lost' },
    reason: 'Price',
  });
  await log(staff.owner.id, 'staff.revoked', staff.gone.id, daysAgo(20));
  await log('system', 'conversation.routed', sale.conversation, daysAgo(90));
  const tasks = { due: id(), done: id() };
  await own('tasks', {
    id: tasks.due,
    opportunity_id: deals.awaiting,
    owner_id: staff.agent.id,
    due_at: daysAgo(0, 300),
    note: 'Ask about the colour',
  });
  await own('tasks', {
    id: tasks.done,
    opportunity_id: deals.paid,
    owner_id: staff.agent.id,
    due_at: daysAgo(17),
    note: 'Pack it',
    status: 'done',
  });
  await own('manual_payments', {
    id: id(),
    ref: refs.awaiting,
    method: 'bank',
    reference: `BANK-${workspace_id.slice(0, 8)}`,
    paid_at: daysAgo(2),
    recorded_by: staff.agent.id,
  });
  await own('sales_issues', {
    id: id(),
    kind: 'missing',
    subject: refs.paid,
    code: 'notFound',
    ref: refs.paid,
  });
  const campaign = id();
  await own('campaigns', { id: campaign, family: 'facebook', name: 'Spring' });
  await own('campaign_keys', { family: 'facebook', key: '1001', campaign_id: campaign, proof: 'id' });
  await own('ad_spend', {
    campaign_id: campaign,
    day: daysAgo(20).slice(0, 10),
    currency: look.currency,
    amount: 9_000,
  });
  await own('touches', {
    conversation_id: south.conversation,
    source: 'facebook',
    medium: 'ad',
    campaign: 'Spring',
    campaign_ref: '1001',
    evidence: 'platform',
    occurred_at: daysAgo(30),
  });
  await own('fx_rates', {
    currency: 'USD',
    home: look.currency,
    day: daysAgo(60).slice(0, 10),
    rate: '1.5',
    set_by: staff.owner.id,
  });

  // Consent, follow-ups and broadcasts.
  const agree = (chat: Chat, status: string, at: string, purpose = 'marketing') =>
    own('conversation_consent_events', {
      conversation_id: chat.conversation,
      id: id(),
      purpose,
      status,
      source: 'Asked in the shop',
      verified_at: at,
      recorded_at: at,
      recorded_by: staff.agent.id,
    });
  const reader = await chatOf('whatsapp', `${words.customer} 8`, {
    profession: driver,
    language: 'en',
    labels: typed.second,
  });
  const stranger = await chatOf('whatsapp', `${words.customer} 9`, { language: 'en' });
  const refuser = await chatOf('whatsapp', `${words.customer} 10`, { profession: cook });
  for (const chat of [reader, stranger, refuser]) await say(chat, 'incoming', daysAgo(5));
  for (const chat of [sale, reader, stranger]) await agree(chat, 'opt-in', daysAgo(4));
  await agree(refuser, 'opt-in', daysAgo(4));
  await agree(refuser, 'opt-out', daysAgo(3));
  const broadcasts = {
    chosen: id(),
    nobody: id(),
    everyone: id(),
    sent: id(),
    labelled: id(),
    strange: id(),
  };
  const audience = (professions: string[], labels: string[]) => ({
    language: 'any',
    labels,
    interests: [],
    professions,
    countries: [],
    stages: [],
    bought: 'any',
    product: null,
    wroteWithin: null,
    silentFor: null,
  });
  const templates = {
    en: { name: 'spring_offer', values: { 1: 'name' } },
    ar: { name: 'spring_offer', values: { 1: 'name' } },
  };
  for (const [key, professions, labels] of [
    ['chosen', [cook, driver], []],
    ['nobody', ['Nobody has this one'], []],
    ['everyone', [], []],
    ['sent', [driver], []],
    ['labelled', [], ['Hot, soon', 'عميل قديم', 'VIP', 'vip', 'Vip', 'Hot,  soon']],
    ['strange', [], [typed.long]],
  ] as const)
    await own('broadcasts', {
      id: broadcasts[key],
      name: `Spring ${key}`,
      channel_id: channels.whatsapp,
      audience: audience([...professions], [...labels]),
      templates,
      per_minute: 60,
      created_by: staff.manager.id,
      ...(key === 'chosen' && { asked_by: staff.manager.id }),
      ...(key === 'sent' && {
        asked_by: staff.manager.id,
        approved_by: staff.owner.id,
        approved_at: daysAgo(6),
        started_at: daysAgo(6),
        planned_at: daysAgo(6),
      }),
    });
  await own('outreach_workflows', {
    kind: 'unanswered',
    enabled_at: null,
    delay_minutes: 1440,
    text_en: 'Hi {name}, did you see our reply?',
    text_ar: 'أهلًا {name}، وصلك ردنا؟',
    templates: {},
    updated_by: staff.owner.id,
  });
  const anchor = async (chat: Chat) =>
    (
      await db.query<{ last: string }>(
        'select coalesce(max(arrival),0)::text last from messages where conversation_id=$1',
        [chat.conversation],
      )
    ).rows[0].last;
  const plans = { goes: id(), stops: id(), sent: id(), spread: id() };
  const plan = async (key: keyof typeof plans, chat: Chat, extra: Row) =>
    own('outreach', {
      id: plans[key],
      workflow: 'manual',
      conversation_id: chat.conversation,
      send_key: `manual:${plans[key]}`,
      anchor: await anchor(chat),
      text: 'As you asked, a word from us.',
      created_by: staff.agent.id,
      created_at: daysAgo(2),
      due_at: daysAgo(0, -1),
      first_due_at: daysAgo(0, -1),
      ...extra,
    });
  await plan('goes', sale, {});
  await plan('stops', south, { created_by: staff.colleague.id });
  // The customer wrote again after it was planned, so it may not go.
  await say(south, 'incoming', daysAgo(1));
  const planned = await say(sale, 'outgoing', daysAgo(10), {
    automated: true,
    text: 'A planned word',
    state: 'delivered',
  });
  await plan('sent', sale, {
    state: 'sent',
    settled_at: daysAgo(10),
    message_id: planned,
    created_at: daysAgo(11),
    text: 'A planned word',
  });
  await db.query('update messages set outreach_id=$2 where id=$1', [planned, plans.sent]);
  await plan('spread', reader, {
    workflow: 'broadcast',
    broadcast_id: broadcasts.sent,
    send_key: `broadcast:${broadcasts.sent}:${reader.contact}`,
    text: null,
    created_by: null,
    state: 'stopped',
    reason: 'windowClosed',
    settled_at: daysAgo(6),
  });
  for (const key of ['goes', 'stops'] as const)
    await own('jobs', { kind: 'outreach.send', subject: plans[key], run_at: daysAgo(0, -1) });

  // Everything that stands around the work.
  for (const [kind, person] of [
    ['mention', staff.manager],
    ['assigned', staff.agent],
    ['unassigned', staff.owner],
    ['failed', staff.agent],
    ['paid', staff.agent],
    ['access', staff.owner],
    ['rating', staff.manager],
    ['followup', staff.agent],
    ['correction', staff.agent],
  ] as const)
    await own('notifications', {
      id: id(),
      user_id: person.id,
      kind,
      conversation_id: sale.conversation,
      message_id: kind === 'failed' ? picture : null,
      created_at: daysAgo(2),
    });
  await own('saved_replies', { id: id(), title: 'Welcome', body: 'Hello and welcome.', language: 'en' });
  const views = { offered: id() };
  await own('saved_views', {
    id: views.offered,
    owner_id: staff.agent.id,
    name: 'Offers out',
    filters: { queue: 'all', stage: 'Offer sent' },
  });
  const hook = id();
  await own('webhook_endpoints', {
    id: hook,
    url: 'https://reader.example.test/hook',
    events: ['contact.changed', 'conversation.changed', 'opportunity.changed', 'order.changed'],
    sealed: sealed(`webhook:${workspace_id}:${hook}`, 'whsec'),
    created_by: staff.owner.id,
  });
  await own('retention_rules', { files_months: 24, people_months: 60, updated_by: staff.owner.id });

  // Somebody asked to be forgotten, and the last release did that with its own function.
  const erased = await chatOf('whatsapp', 'Ruth Example', {
    profession: cook,
    country: 'EG',
    language: 'en',
  });
  await say(erased, 'incoming', daysAgo(70));
  await say(erased, 'outgoing', daysAgo(70, 5));
  await deal('erased', 'Interested', { days: 65 }, erased);
  await db.exec(
    `begin; set local crm.workspace='${workspace_id}'; select forget_customer('${erased.contact}'); commit`,
  );

  return {
    ...look,
    id: workspace_id,
    teams,
    channels,
    chats: {
      sale,
      south,
      waiting,
      closed,
      walkIn,
      imported,
      left,
      erased,
      reader,
      stranger,
      refuser,
      others,
    },
    product,
    deals,
    refs,
    tasks,
    broadcasts,
    plans,
    views,
    files,
    invitation,
  };
}
export type OldBusiness = Awaited<ReturnType<typeof oldBusiness>>;

/** A business with one customer and nothing else. Every one has an id of its own, which other ids are made from. */
export async function smallBusiness(db: Database, owner: Person, profession: string | null) {
  const put = putInto(db);
  const [home, contact, conversation] = [id(), id(), id()];
  await put('workspaces', { id: home, name: 'Small shop', locale: 'en', currency: 'GBP' });
  await put('memberships', { workspace_id: home, user_id: owner.id, role: 'owner', name: owner.name });
  await put('contacts', { workspace_id: home, id: contact, name: 'Only customer', profession });
  await put('conversations', {
    workspace_id: home,
    id: conversation,
    contact_id: contact,
    channel: 'Walk-in',
  });
  return { id: home, contact, conversation, profession };
}
