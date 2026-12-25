import { expect, test } from '@playwright/test';
import { liveShops, planNow, type LiveShop } from './live-shop';
import { asOwner, person, takesTurns } from './people';
import { fakeSite } from './fake-site';
import { quietUntil } from '../src/calendar.mjs';
import { catchUp } from '../src/catch-up';
import { conversationConsent } from '../src/consent';
import { scoped } from '../src/db';
import { commerceKey, integrationAction, integrations } from '../src/integrations';
import { listInbox } from '../src/inbox';
import { sendOutreach } from '../src/outreach';
import { previewManual, previewMessage } from '../src/outreach-manual';
import {
  type DryRun,
  historyFilters,
  outreachHistory,
  type OutreachSettings,
  outreachSettings,
  outreachSettingsAction,
} from '../src/outreach-settings';
import { render, usual, type WorkflowKind } from '../src/outreach-text';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { asksToStop, ratingIn } from '../src/stop-words';
import { startPayment } from '../src/pay';
import { act, shop as demoShop } from './commerce';

takesTurns(test);
const live = liveShops(test);
const { shop, work, now, query, only, reply, state, sentTimes, colleague } = live;

/** Planning runs once a minute, so each call here is a later minute. */
const plan = planNow;
const set = (at: LiveShop, data: object, by = at.owner) =>
  outreachSettings(by.id, at.workspace, outreachSettingsAction.parse(data));
const day = {
  quietFrom: '00:00',
  quietTo: '00:00',
  perDay: 5,
  perWeek: 14,
  perDeal: 1,
  consent: 'wroteFirst',
};
const open = (at: LiveShop, policy: object = {}) =>
  set(at, { action: 'save-policy', policy: { ...day, ...policy } });
const flow = (kind: WorkflowKind, fields: object = {}) => ({
  kind,
  delay: 60,
  acts: 'send',
  channels: [],
  en: usual[kind].en,
  ar: usual[kind].ar,
  templates: {},
  ...fields,
});
/** Turns a workflow on as if that had happened last week. */
async function switchOn(at: LiveShop, kind: WorkflowKind, fields: object = {}) {
  await set(at, { action: 'save-workflow', on: true, ...flow(kind, fields) });
  await asOwner("update outreach_workflows set enabled_at=now()-interval '7 days' where workspace_id=$1", [
    at.workspace,
  ]);
}
const age = (at: LiveShop, hours: number) =>
  asOwner(
    'update messages set created_at=created_at-make_interval(hours=>$2::int) where workspace_id=$1 and conversation_id in (select id from conversations where channel_id is not null)',
    [at.workspace, hours],
  );
type Planned = {
  id: string;
  state: string;
  reason: string | null;
  text: string | null;
  message_id: string | null;
};
const planned = (at: LiveShop, workflow = '%') =>
  query<Planned>(
    at.workspace,
    'select id,state,reason,text,message_id from outreach where workflow like $1 order by created_at,id',
    [workflow],
  );
const say = async (at: LiveShop, text: string, fields?: object, contact?: typeof at.customer) =>
  at.deliver((await at.says(text, fields, contact)).event);
/** A customer who asked, was answered, and has been quiet for two hours. */
async function quiet(name: string, policy: object = {}) {
  const at = await shop(name);
  await open(at, policy);
  await say(at, 'How much is the leather bag?');
  await reply(at, 'It is 45 pounds.');
  await work();
  await age(at, 2);
  return at;
}
const chatOf = async (at: LiveShop) => (await only(at)).conversation.id;
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const schedule = async (at: LiveShop, fields: object = {}) =>
  act(at.owner, at.workspace, {
    action: 'plan-message',
    conversation: await chatOf(at),
    due: later(60),
    text: 'Hi {name}, shall I hold the bag for you?',
    request: crypto.randomUUID(),
    ...fields,
  });
const dueNow = (at: LiveShop) =>
  asOwner("update outreach set due_at=now(),first_due_at=now() where workspace_id=$1 and state='scheduled'", [
    at.workspace,
  ]);
const run = async (at: LiveShop) => {
  await dueNow(at);
  await now(at.workspace);
  await work();
};

test('3.06 · stop requests in English and Arabic are recognised, and ordinary messages are not', () => {
  for (const text of [
    'STOP',
    'stop.',
    'Please stop messaging me',
    'unsubscribe',
    'Opt out please',
    "don't message me again",
    'إلغاء الاشتراك',
    'أوقفوا الرسائل من فضلكم',
    'مش عايز رسايل',
    'مش عايزة رسايل تاني لو سمحت',
    'كفاية رسايل',
    'لا تراسلوني',
    'وقف',
    'متبعتليش رسايل',
  ])
    expect(asksToStop(text), text).toBe(true);
  for (const text of [
    'Where is the bus stop?',
    'Can you stop by tomorrow?',
    "Please don't stop messaging me, I am interested",
    'I want to stop my order, how do I get the money back?',
    'ممكن توقف الطلب لحد بكرة؟',
    'عايز رسايل بالعروض',
    'الرسالة وصلت',
    'لا أريد اللون الأسود',
    '',
  ])
    expect(asksToStop(text), text).toBe(false);
});

test('3.09 · a rating is one number on its own, in either script', () => {
  expect(ratingIn('5')).toEqual({ score: 5, comment: false });
  expect(ratingIn(' ٤ ')).toEqual({ score: 4, comment: false });
  expect(ratingIn('1, nobody answered me')).toEqual({ score: 1, comment: true });
  expect(ratingIn('4/5')).toEqual({ score: 4, comment: false });
  expect(ratingIn('⭐⭐⭐')).toEqual({ score: 3, comment: false });
  for (const text of ['2 bags please', '10', '0', '5:30 works', 'yes', '1.5'])
    expect(ratingIn(text), text).toBeNull();
});

test('3.06 · quiet hours end at the business’s own morning, across midnight and clock changes', () => {
  const until = (at: string, zone = 'Africa/Cairo') => quietUntil(at, zone, '21:00', '09:00');
  expect(until('2026-12-21T20:30:00Z')).toBe('2026-12-22T07:00:00Z');
  expect(until('2026-12-22T05:00:00Z')).toBe('2026-12-22T07:00:00Z');
  expect(until('2026-12-22T07:00:00Z')).toBeNull();
  expect(until('2026-12-22T12:00:00Z')).toBeNull();
  expect(until('2026-03-28T22:00:00Z', 'Europe/London')).toBe('2026-03-29T08:00:00Z');
  expect(quietUntil('2026-12-22T12:00:00Z', 'UTC', '12:00', '14:00')).toBe('2026-12-22T14:00:00Z');
  expect(quietUntil('2026-12-22T12:00:00Z', 'UTC', '09:00', '09:00')).toBeNull();
});

test('3.04 · a planned message is previewed as it will read, goes once, and is not a human answer', async () => {
  const at = await quiet('Preview shop');
  const conversation = await chatOf(at);
  const preview = await previewManual(
    at.owner.id,
    at.workspace,
    previewMessage.parse({
      action: 'preview-message',
      conversation,
      due: later(60),
      text: 'Hi {name}, shall I hold the bag for you?',
    }),
  );
  expect(preview).toMatchObject({ do: 'send', text: 'Hi Mona, shall I hold the bag for you?', reason: null });
  expect(await planned(at)).toEqual([]);
  const request = crypto.randomUUID();
  await schedule(at, { request });
  await schedule(at, { request });
  expect(await planned(at)).toMatchObject([{ state: 'scheduled', reason: null }]);
  await expect(schedule(at, { text: 'Pay here {link}' })).rejects.toMatchObject({ code: 'fieldUnavailable' });
  await expect(schedule(at, { text: 'Hi {nickname}' })).rejects.toMatchObject({ code: 'unknownField' });
  await expect(schedule(at, { due: '2020-01-01T10:00' })).rejects.toMatchObject({ code: 'past' });
  await run(at);
  await run(at);
  expect(
    live.server.messages.filter(
      ({ content, account_id }) =>
        account_id === at.account && content === 'Hi Mona, shall I hold the bag for you?',
    ),
  ).toHaveLength(1);
  const [row] = await planned(at);
  expect(row).toMatchObject({ state: 'sent', reason: null });
  expect(await state(at, row.message_id!)).toEqual({ state: 'sent', failure: null });
  const record = await only(at);
  expect(record.messages.at(-1)).toMatchObject({
    automated: true,
    scheduled: true,
    author: 'Preview shop owner',
  });
  expect(record.outreach).toMatchObject([{ workflow: 'manual', state: 'sent' }]);
  const [{ first }] = await query<{ first: Date }>(
    at.workspace,
    'select first_reply_at first from conversations where id=$1',
    [conversation],
  );
  expect(first.getTime()).toBeLessThan(Date.now() - 3_600_000);
});

test('3.04 · a reply, a stop request, a sale, closing the deal or the chat each stop it, and the reason is kept', async () => {
  const at = await quiet('Stopping shop');
  const conversation = await chatOf(at);
  const last = async () => (await planned(at)).at(-1)!;

  await schedule(at);
  await say(at, 'Yes, still thinking');
  expect(await last()).toMatchObject({ state: 'stopped', reason: 'replied' });

  const { id: lost } = await act(at.owner, at.workspace, {
    action: 'opportunity',
    conversation,
    name: 'Bag',
  });
  await schedule(at, { opportunity: lost });
  await act(at.owner, at.workspace, {
    action: 'stage',
    opportunity: lost,
    stage: 'Lost',
    reason: 'Too expensive',
  });
  expect(await last()).toMatchObject({ state: 'stopped', reason: 'closed' });
  await act(at.owner, at.workspace, { action: 'undo-stage', opportunity: lost });
  expect(await last()).toMatchObject({ state: 'scheduled', reason: null });

  const [product] = await query<{ id: string }>(at.workspace, 'select id from products where active limit 1');
  const quote = await act(at.owner, at.workspace, {
    action: 'quote',
    opportunity: lost,
    product: product.id,
  });
  await reply(at, quote.url);
  await work();
  expect(await last(), 'a planned message survives our own reply').toMatchObject({ state: 'scheduled' });
  await act(at.owner, at.workspace, { action: 'sandbox-payment', ref: quote.ref });
  expect(await last()).toMatchObject({ state: 'stopped', reason: 'paid' });

  await schedule(at);
  await act(at.owner, at.workspace, { action: 'resolve', conversation });
  expect(await last()).toMatchObject({ state: 'stopped', reason: 'resolved' });
  await act(at.owner, at.workspace, { action: 'reopen', conversation });
  expect(await last()).toMatchObject({ state: 'scheduled' });
  await act(at.owner, at.workspace, { action: 'cancel-message', id: (await last()).id });
  expect(await last()).toMatchObject({ state: 'stopped', reason: 'cancelled' });

  await schedule(at);
  await say(at, 'Stop messaging me');
  expect(await last()).toMatchObject({ state: 'stopped', reason: 'optedOut' });
  await expect(schedule(at)).rejects.toMatchObject({ code: 'why_optedOut' });
  const messages = live.server.messages.length;
  await run(at);
  expect(live.server.messages).toHaveLength(messages);
  await reply(at, 'Understood, you will not hear from us again.');
});

test('3.04 · a hold keeps the message back until someone releases it', async () => {
  const at = await quiet('Holding shop');
  const conversation = await chatOf(at);
  await schedule(at);
  await act(at.owner, at.workspace, { action: 'hold', conversation, on: true });
  await run(at);
  expect(await planned(at)).toMatchObject([{ state: 'scheduled', reason: 'held' }]);
  expect((await only(at)).conversation.held_by).toBe('Holding shop owner');
  await act(at.owner, at.workspace, { action: 'hold', conversation, on: false });
  await run(at);
  expect(await planned(at)).toMatchObject([{ state: 'sent', reason: null }]);
});

test('3.04 · a customer who answers while the message is queued is not written to', async () => {
  const at = await quiet('Racing shop');
  await schedule(at);
  await dueNow(at);
  const [{ id }] = await planned(at);
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never);
  expect(await planned(at)).toMatchObject([{ state: 'sent' }]);
  await say(at, 'I bought one elsewhere');
  await now(at.workspace);
  await work();
  const [row] = await planned(at);
  expect(row).toMatchObject({ state: 'stopped', reason: 'replied' });
  expect(await state(at, row.message_id!)).toEqual({ state: 'failed', failure: 'heldBack' });
  await expect(
    act(at.owner, at.workspace, { action: 'delivery', message: row.message_id, step: 'resend' }),
  ).rejects.toMatchObject({ code: 'heldBack' });
});

test('3.10 · switching a workflow on follows only later silences, and one deal gets one reminder', async () => {
  const at = await quiet('Quiet shop');
  await set(at, { action: 'save-workflow', on: true, ...flow('unanswered') });
  await plan();
  expect(await planned(at)).toEqual([]);
  await switchOn(at, 'unanswered');
  await plan();
  await plan();
  expect(await planned(at)).toMatchObject([{ state: 'scheduled' }]);
  await run(at);
  expect(await planned(at)).toMatchObject([
    {
      state: 'sent',
      text: 'Hi Mona, just checking you saw our reply. Is there anything else you would like to know?',
    },
  ]);
  await reply(at, 'We also have it in brown.');
  await work();
  await age(at, 2);
  await plan();
  await run(at);
  expect((await planned(at)).filter(({ state }) => state === 'sent')).toHaveLength(1);
});

test('3.06 · without recorded consent nothing goes, and a recorded yes on this chat allows it', async () => {
  const at = await quiet('Consent shop', { consent: 'recorded' });
  await switchOn(at, 'unanswered');
  await plan();
  await run(at);
  expect(await planned(at)).toMatchObject([{ state: 'stopped', reason: 'noConsent' }]);
  const conversation = await chatOf(at);
  await conversationConsent(at.owner.id, at.workspace, conversation, {
    purpose: 'sales-followup',
    status: 'opt-in',
    source: 'Said yes on the phone',
  });
  await schedule(at);
  await run(at);
  expect((await planned(at, 'manual'))[0]).toMatchObject({ state: 'sent' });
});

test('3.06 · a stop request is recorded with its message and silences every chat with that person', async () => {
  const at = await quiet('Silence shop');
  const conversation = await chatOf(at);
  const [{ contact_id }] = await query<{ contact_id: string }>(
    at.workspace,
    'select contact_id from conversations where id=$1',
    [conversation],
  );
  const other = crypto.randomUUID();
  await query(
    at.workspace,
    "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Second chat')",
    [at.workspace, other, contact_id],
  );
  await query(
    at.workspace,
    "insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming','Hello')",
    [at.workspace, other],
  );
  await schedule(at, { conversation: other });
  await say(at, 'أوقفوا الرسائل');
  expect(await planned(at)).toMatchObject([{ state: 'stopped', reason: 'optedOut' }]);
  const consent = await conversationConsent(at.owner.id, at.workspace, conversation);
  expect(consent.current).toMatchObject({
    marketing: { status: 'opt-out', recordedBy: null },
    'sales-followup': { status: 'opt-out', recordedBy: null },
  });
  await expect(schedule(at, { conversation: other })).rejects.toMatchObject({ code: 'why_optedOut' });
});

test('3.06 · quiet hours and the daily limit delay a message instead of dropping it', async () => {
  const at = await quiet('Limits shop', { quietFrom: '21:00', quietTo: '09:00', perDay: 1 });
  await schedule(at);
  const [{ id }] = await planned(at);
  const night = new Date();
  night.setUTCHours(21, 0, 0, 0);
  if (night.getTime() < Date.now()) night.setUTCDate(night.getUTCDate() + 1);
  await asOwner('update outreach set due_at=$2,first_due_at=$2 where id=$1', [id, night.toISOString()]);
  // Late evening is a day after the customer wrote, so the chat is moved closer to keep the window open.
  await asOwner(
    "update messages set created_at=$2::timestamptz-interval '1 hour' where workspace_id=$1 and direction='incoming' and external_id is not null",
    [at.workspace, night.toISOString()],
  );
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never, night);
  expect(await planned(at)).toMatchObject([{ state: 'scheduled', reason: 'quietHours' }]);
  const [{ due_at }] = await query<{ due_at: Date }>(
    at.workspace,
    'select due_at from outreach where id=$1',
    [id],
  );
  expect(due_at.getTime()).toBeGreaterThan(night.getTime());
  await open(at, { perDay: 1 });
  await asOwner("update messages set created_at=now()-interval '2 hours' where workspace_id=$1", [
    at.workspace,
  ]);
  await run(at);
  expect(await planned(at)).toMatchObject([{ state: 'sent' }]);
  await schedule(at, { text: 'One more thing' });
  await run(at);
  expect((await planned(at)).at(-1)).toMatchObject({ state: 'scheduled', reason: 'enoughToday' });
  await query(at.workspace, "update outreach set settled_at=now()-interval '25 hours' where state='sent'");
  await run(at);
  expect((await planned(at)).at(-1)).toMatchObject({ state: 'sent' });
});

const template = (fields: object = {}) => ({
  name: 'still_interested',
  language: 'en_GB',
  category: 'MARKETING',
  status: 'APPROVED',
  components: [{ type: 'BODY', text: 'Hello {{1}}, {{2}} still has what you asked about.' }],
  ...fields,
});

test('3.07 · after 24 hours only an approved template goes, and without one a person gets the task', async () => {
  const at = await quiet('Window shop', { consent: 'recorded' });
  const conversation = await chatOf(at);
  await conversationConsent(at.owner.id, at.workspace, conversation, {
    purpose: 'sales-followup',
    status: 'opt-in',
    source: 'Ticked the box in the shop',
  });
  const { id: opportunity } = await act(at.owner, at.workspace, {
    action: 'opportunity',
    conversation,
    name: 'Bag',
  });
  await age(at, 30);
  await schedule(at, { opportunity });
  await run(at);
  expect(await planned(at)).toMatchObject([{ state: 'task', reason: 'noTemplate' }]);
  const record = await only(at);
  expect(record.tasks).toMatchObject([
    { status: 'scheduled', note: expect.stringContaining('approved template') },
  ]);

  at.inbox.message_templates = [
    template(),
    template({ name: 'waiting', status: 'PENDING' }),
    template({
      name: 'picture',
      components: [
        { type: 'HEADER', format: 'IMAGE' },
        { type: 'BODY', text: 'Look' },
      ],
    }),
  ];
  await catchUp({ workspace_id: at.workspace } as never);
  const offered = (await only(at)).templates;
  expect(offered.map(({ name }) => name)).toEqual(['still_interested']);
  await switchOn(at, 'interested', {
    templates: { en: { name: 'still_interested', values: { 1: 'name', 2: 'business' } } },
  });
  await act(at.owner, at.workspace, { action: 'stage', opportunity, stage: 'Interested' });
  await plan();
  await run(at);
  expect((await planned(at, 'interested'))[0]).toMatchObject({
    state: 'sent',
    text: 'Hello Mona, Window shop still has what you asked about.',
  });
  expect(live.server.messages.at(-1)).toMatchObject({
    content: 'Hello Mona, Window shop still has what you asked about.',
    template_params: {
      name: 'still_interested',
      language: 'en_GB',
      category: 'MARKETING',
      processed_params: { body: { 1: 'Mona', 2: 'Window shop' } },
    },
  });

  await schedule(at, { text: undefined, template: { id: offered[0].id, values: { 1: 'Mona', 2: 'us' } } });
  at.inbox.message_templates = [];
  await catchUp({ workspace_id: at.workspace } as never);
  await run(at);
  expect((await planned(at, 'manual')).at(-1)).toMatchObject({ state: 'task', reason: 'noTemplate' });
});

test('PH-D8 · a follow-up that needs a person goes to one who can open the chat, not to whoever had it first', async () => {
  const at = await quiet('Moved shop');
  const [first, second] = [await colleague(at, 'First rep'), await colleague(at, 'Second rep')];
  const conversation = await chatOf(at);
  await conversationConsent(at.owner.id, at.workspace, conversation, {
    purpose: 'sales-followup',
    status: 'opt-in',
    source: 'Ticked the box in the shop',
  });
  const give = (member: string) =>
    act(at.owner, at.workspace, {
      action: 'assign',
      conversation,
      member,
      note: 'Better placed',
    }) as Promise<unknown>;
  await give(first.id);
  const { id: opportunity } = await act(first, at.workspace, {
    action: 'opportunity',
    conversation,
    name: 'Bag',
  });
  await give(second.id);
  await age(at, 30);
  await act(second, at.workspace, {
    action: 'plan-message',
    conversation,
    opportunity,
    due: later(60),
    text: 'Hi {name}, shall I hold the bag for you?',
    request: crypto.randomUUID(),
  });
  await run(at);
  expect(await planned(at, 'manual')).toMatchObject([{ state: 'task', reason: 'noTemplate' }]);
  expect(await query(at.workspace, 'select owner_id from tasks')).toEqual([{ owner_id: second.id }]);
});

/** Long silent, agreed to follow-ups, with an interested deal and this list of approved templates. */
async function pastWindow(name: string, templates: object[]) {
  const at = await quiet(name, { consent: 'recorded' });
  const conversation = await chatOf(at);
  await conversationConsent(at.owner.id, at.workspace, conversation, {
    purpose: 'sales-followup',
    status: 'opt-in',
    source: 'Ticked the box in the shop',
  });
  const { id: opportunity } = await act(at.owner, at.workspace, {
    action: 'opportunity',
    conversation,
    name: 'Bag',
  });
  await act(at.owner, at.workspace, { action: 'stage', opportunity, stage: 'Interested' });
  await age(at, 30);
  const files = async (list: object[]) => {
    at.inbox.message_templates = list;
    await catchUp({ workspace_id: at.workspace } as never);
  };
  await files(templates);
  return { at, conversation, opportunity, files };
}
const chosen = (name: string) => ({ en: { name, values: { 1: 'name', 2: 'business' } } });
const wrong = { status: 409, code: 'why_wrongTemplate' };

test('PH-AI15 · selling needs a marketing template, and only a rating question may use another', async () => {
  const service = template({ name: 'order_update', category: 'UTILITY' });
  const { at, conversation } = await pastWindow('Template shop', [template(), service]);
  expect((await only(at)).templates.map(({ name }) => name)).toEqual(['still_interested']);
  const [{ id }] = await query<{ id: string }>(
    at.workspace,
    "select id from message_templates where name='order_update'",
  );
  const message = { conversation, due: later(60), template: { id, values: { 1: 'Mona', 2: 'us' } } };
  await expect(schedule(at, { text: undefined, template: message.template })).rejects.toMatchObject(wrong);
  await expect(
    previewManual(at.owner.id, at.workspace, previewMessage.parse({ action: 'preview-message', ...message })),
  ).rejects.toMatchObject(wrong);

  const asked = flow('interested', { templates: chosen('order_update') });
  await expect(set(at, { action: 'save-workflow', on: true, ...asked })).rejects.toMatchObject(wrong);
  // Turning it off is always possible, whatever it held.
  await set(at, { action: 'save-workflow', on: false, ...asked });

  await switchOn(at, 'survey', { delay: 0, templates: chosen('order_update') });
  await act(at.owner, at.workspace, { action: 'resolve', conversation });
  await run(at);
  expect(await planned(at, 'survey')).toMatchObject([
    { state: 'sent', text: 'Hello Mona, Template shop still has what you asked about.' },
  ]);
  expect(live.server.messages.at(-1)).toMatchObject({ template_params: { category: 'UTILITY' } });
});

test('PH-AI15 · a template that WhatsApp moved out of marketing stops the message and says why', async () => {
  const { at, files, opportunity } = await pastWindow('Moved shop', [template()]);
  const moved = template({ category: 'UTILITY' });
  await switchOn(at, 'interested', { templates: chosen('still_interested') });
  await plan();
  const [{ id }] = (await only(at)).templates;
  const own = { text: undefined, opportunity, template: { id, values: { 1: 'Mona', 2: 'us' } } };
  await schedule(at, own);
  const before = live.server.messages.length;
  await files([moved]);
  await run(at);
  expect(await planned(at)).toMatchObject([
    { state: 'task', reason: 'wrongTemplate' },
    { state: 'task', reason: 'wrongTemplate' },
  ]);
  expect(live.server.messages).toHaveLength(before);
  expect((await only(at)).tasks.map(({ note }) => note)).toEqual(
    expect.arrayContaining([expect.stringContaining('marketing template')]),
  );

  // One that is already on its way out gets the same last look.
  await files([template()]);
  await schedule(at, own);
  await dueNow(at);
  const [last] = (await planned(at, 'manual')).slice(-1);
  await sendOutreach({ workspace_id: at.workspace, subject: last.id } as never);
  expect((await planned(at, 'manual')).at(-1)).toMatchObject({ state: 'sent' });
  await files([moved]);
  await work();
  expect((await planned(at, 'manual')).at(-1)).toMatchObject({ state: 'task', reason: 'wrongTemplate' });
  expect(live.server.messages).toHaveLength(before);
});

test('PH-AI15 · a message that failed goes again only while its template may still carry it', async () => {
  const { at, files } = await pastWindow('Second try shop', [template()]);
  const [{ id }] = (await only(at)).templates;
  await schedule(at, { text: undefined, template: { id, values: { 1: 'Mona', 2: 'us' } } });
  await run(at);
  const [{ message_id: message }] = await planned(at, 'manual');
  await query(at.workspace, "update messages set state='failed',failure='refused' where id=$1", [message]);
  Object.assign(live.server.messages.at(-1)!, { status: 'failed' });
  const again = () => act(at.owner, at.workspace, { action: 'delivery', message, step: 'resend' });

  await files([template({ category: 'UTILITY' })]);
  await expect(again()).rejects.toMatchObject(wrong);
  await files([]);
  await expect(again()).rejects.toMatchObject({ status: 409, code: 'templateUnavailable' });
  expect(await state(at, message!)).toEqual({ state: 'failed', failure: 'refused' });
  await files([template()]);
  await again();
  await work();
  expect(await state(at, message!)).toEqual({ state: 'sent', failure: null });
});

test('PH-AI15 · of two dialects the one that may be sent goes, and a planned wording never changes dialect', async () => {
  const service = template({ category: 'UTILITY' });
  const american = template({
    language: 'en_US',
    components: [{ type: 'BODY', text: 'Hi {{1}}, {{2}} kept it for you.' }],
  });
  const { at, files } = await pastWindow('Dialect shop', [service, american]);
  await switchOn(at, 'interested', { templates: chosen('still_interested') });
  await plan();
  await run(at);
  expect(await planned(at, 'interested')).toMatchObject([
    { state: 'sent', text: 'Hi Mona, Dialect shop kept it for you.' },
  ]);
  expect(live.server.messages.at(-1)).toMatchObject({
    template_params: { language: 'en_US', category: 'MARKETING' },
  });

  const [{ id }] = (await only(at)).templates;
  await schedule(at, { text: undefined, template: { id, values: { 1: 'Mona', 2: 'us' } } });
  await files([template()]);
  const before = live.server.messages.length;
  await run(at);
  expect(await planned(at, 'manual')).toMatchObject([{ state: 'task', reason: 'noTemplate' }]);
  expect(live.server.messages).toHaveLength(before);
});

test('PH-AI15 · a template that is not used never stops a follow-up from being saved', async () => {
  const service = template({ name: 'order_update', category: 'UTILITY' });
  const { at } = await pastWindow('Task shop', [service, template()]);
  const asked = flow('interested', { templates: chosen('order_update') });
  await set(at, { action: 'save-workflow', on: true, ...asked, acts: 'task' });

  // Templates of a number that is no longer connected cannot be sent, so they are not offered either.
  const names = async () =>
    ((await outreachSettings(at.owner.id, at.workspace)) as OutreachSettings).templates.map(
      ({ name }) => name,
    );
  expect(await names()).toEqual(['order_update', 'still_interested']);
  await asOwner('update channels set archived_at=now() where workspace_id=$1', [at.workspace]);
  expect(await names()).toEqual([]);
  await set(at, { action: 'save-workflow', on: true, ...asked });
});

/** A business whose own website takes the money, with one customer who opened the checkout and left. */
async function abandoned(name: string) {
  const at = await quiet(name);
  const site = await fakeSite();
  site.offers = [{ id: 'bag', name: 'Leather bag', amount: 4500, currency: 'GBP' }];
  site.key = await scoped('', at.workspace, (tx) => commerceKey(tx, at.workspace));
  await integrations(
    at.owner.id,
    at.workspace,
    integrationAction.parse({ action: 'commerce-site', endpoint: site.address, paymentLink: null }),
  );
  return { at, site };
}

test('3.05 · an opened checkout gets one reminder, checked against the website just before it goes', async () => {
  const { at, site } = await abandoned('Checkout shop');
  try {
    const conversation = await chatOf(at);
    await now(at.workspace);
    await work();
    const { id: opportunity } = await act(at.owner, at.workspace, {
      action: 'opportunity',
      conversation,
      name: 'Bag',
    });
    const [product] = await query<{ id: string }>(
      at.workspace,
      "select id from products where sku='bag' and active",
    );
    const quote = await act(at.owner, at.workspace, { action: 'quote', opportunity, product: product.id });
    await reply(at, `Leather bag\n${quote.url}`);
    await work();
    await startPayment(quote.ref);
    await age(at, 2);
    await asOwner(
      "update orders set opened_at=now()-interval '2 hours' where workspace_id=$1 and opened_at is not null",
      [at.workspace],
    );
    await switchOn(at, 'awaiting-payment');
    await switchOn(at, 'abandoned-checkout');
    await plan();
    expect(await planned(at, 'awaiting-payment')).toEqual([]);
    expect(await planned(at, 'abandoned-checkout')).toMatchObject([{ state: 'scheduled' }]);

    site.down = true;
    await run(at);
    expect(await planned(at)).toMatchObject([{ state: 'scheduled', reason: 'financeUnavailable' }]);
    expect(
      await query(
        at.workspace,
        "select code from sales_issues where kind='connection' and resolved_at is null",
      ),
    ).toHaveLength(1);

    site.down = false;
    await run(at);
    expect(await planned(at)).toMatchObject([{ state: 'sent' }]);
    expect((await planned(at))[0].text).toContain(quote.url);
    expect(
      await query(
        at.workspace,
        "select code from sales_issues where kind='connection' and resolved_at is null",
      ),
    ).toEqual([]);
    await plan();
    expect(await planned(at)).toHaveLength(1);
  } finally {
    await site.stop();
  }
});

test('3.05 · a payment the website has not reported yet is found first, so a paying customer is not chased', async () => {
  const { at, site } = await abandoned('Paid shop');
  try {
    const conversation = await chatOf(at);
    await now(at.workspace);
    await work();
    const { id: opportunity } = await act(at.owner, at.workspace, {
      action: 'opportunity',
      conversation,
      name: 'Bag',
    });
    const [product] = await query<{ id: string }>(
      at.workspace,
      "select id from products where sku='bag' and active",
    );
    const quote = await act(at.owner, at.workspace, { action: 'quote', opportunity, product: product.id });
    await reply(at, `Leather bag\n${quote.url}`);
    await work();
    await startPayment(quote.ref);
    await age(at, 2);
    await asOwner(
      "update orders set opened_at=now()-interval '2 hours' where workspace_id=$1 and opened_at is not null",
      [at.workspace],
    );
    await switchOn(at, 'abandoned-checkout');
    await plan();
    site.events.push({
      id: 'late-payment',
      ref: quote.ref,
      orderId: 'site-1',
      event: 'payment',
      occurredAt: new Date().toISOString(),
      amount: 4500,
      currency: 'GBP',
    });
    const messages = live.server.messages.length;
    await run(at);
    expect(await planned(at)).toMatchObject([{ state: 'stopped', reason: 'paid' }]);
    expect(live.server.messages).toHaveLength(messages);
    expect((await only(at)).opportunities[0].stage).toBe('Paid');
  } finally {
    await site.stop();
  }
});

test('3.09 · closing a chat asks once in the customer’s language, and a low score reaches a supervisor', async () => {
  const at = await quiet('Survey shop', { consent: 'recorded' });
  await say(at, 'شكرا، وصلت الشنطة');
  await reply(at, 'العفو');
  await work();
  await switchOn(at, 'survey', { delay: 0 });
  const conversation = await chatOf(at);
  await act(at.owner, at.workspace, { action: 'resolve', conversation });
  await act(at.owner, at.workspace, { action: 'resolve', conversation });
  await run(at);
  const asked = await planned(at, 'survey');
  expect(asked).toMatchObject([
    { state: 'sent', text: render(usual.survey.ar, { business: 'Survey shop' }) },
  ]);

  await say(at, '٥');
  let record = await only(at);
  expect(record.messages.at(-1)).toMatchObject({ text: '٥', score: 5 });
  expect(record.conversation.resolved_at).not.toBeNull();
  const inbox = await listInbox(at.owner.id, at.workspace, { queue: 'unanswered' });
  expect(inbox.rows.some((row) => row.conversation === conversation)).toBe(false);
  await say(at, '1');
  record = await only(at);
  expect(record.messages.at(-1)).toMatchObject({ text: '1', score: null });

  await act(at.owner, at.workspace, { action: 'resolve', conversation });
  await run(at);
  expect((await planned(at, 'survey')).at(-1)).toMatchObject({ state: 'stopped', reason: 'askedRecently' });

  const second = await quiet('Unhappy shop');
  await switchOn(second, 'survey', { delay: 0 });
  await act(second.owner, second.workspace, { action: 'resolve', conversation: await chatOf(second) });
  await run(second);
  await say(second, '2 - nobody told me it was late');
  expect((await only(second)).conversation.resolved_at).toBeNull();
  expect(await query(second.workspace, "select user_id from notifications where kind='rating'")).toEqual([
    { user_id: second.owner.id },
  ]);
  const settings = (await outreachSettings(second.owner.id, second.workspace)) as OutreachSettings;
  expect(settings.ratings).toEqual({ asked: 1, answered: 1, good: 0, low: 1 });
});

test('3.10 · pausing a workflow, a channel or everything holds messages, while staff still reply', async () => {
  const at = await quiet('Pausing shop');
  const [{ id: channel }] = await query<{ id: string }>(
    at.workspace,
    "select id from channels where kind='whatsapp'",
  );
  for (const target of ['all', 'workflow:manual', `channel:${channel}`]) {
    await set(at, { action: 'pause', target, on: true });
    await schedule(at, { text: `Held by ${target}` });
    await run(at);
    expect((await planned(at)).at(-1), target).toMatchObject({ state: 'scheduled', reason: 'paused' });
    await reply(at, `Written by hand during ${target}`);
    await work();
    expect(sentTimes(`Written by hand during ${target}`)).toBe(1);
    await set(at, { action: 'pause', target, on: false });
    await run(at);
    expect((await planned(at)).at(-1), target).toMatchObject({ state: 'sent' });
  }
});

test('3.10 · a preview runs the real rules on real chats and sends nothing, and history explains each outcome', async () => {
  const at = await quiet('Rehearsal shop');
  const before = live.server.messages.length;
  const dry = (await set(at, {
    action: 'preview-workflow',
    ...flow('unanswered', { en: 'Hello {name} from {business}' }),
  })) as DryRun;
  expect(dry).toMatchObject({
    total: 1,
    samples: [{ name: 'Mona Adel', do: 'send', text: 'Hello Mona from Rehearsal shop' }],
  });
  expect(live.server.messages).toHaveLength(before);
  expect(await planned(at)).toEqual([]);
  expect(() =>
    outreachSettingsAction.parse({ action: 'preview-workflow', ...flow('unanswered', { en: 'Pay {link}' }) }),
  ).toThrow();

  await switchOn(at, 'unanswered');
  await plan();
  await set(at, { action: 'save-workflow', on: false, ...flow('unanswered') });
  await schedule(at);
  const read = (when: string) =>
    outreachHistory(at.owner.id, at.workspace, historyFilters.parse({ view: 'history', when }));
  expect((await read('done')).rows).toMatchObject([
    {
      workflow: 'unanswered',
      state: 'stopped',
      reason: 'turnedOff',
      by: 'Rehearsal shop owner',
      name: 'Mona Adel',
    },
  ]);
  expect((await read('planned')).rows).toMatchObject([{ workflow: 'manual', state: 'scheduled' }]);

  const agent = await colleague(at, 'Rehearsal Agent');
  await expect(outreachSettings(agent.id, at.workspace)).rejects.toMatchObject({ code: 'denied' });
  const lead = await colleague(at, 'Team Lead', 'manager');
  await asOwner("update memberships set scope='teams' where user_id=$1", [lead.id]);
  expect(await outreachSettings(lead.id, at.workspace)).toMatchObject({ mayEdit: false });
  await expect(set(at, { action: 'pause', target: 'all', on: true }, lead)).rejects.toMatchObject({
    code: 'denied',
  });
  const stranger = await person('Other business');
  await expect(outreachSettings(stranger.id, at.workspace)).rejects.toMatchObject({ code: 'denied' });
});

test('3.02 · a closed chat leaves the waiting list and its report until the customer writes again', async () => {
  const at = await shop('Closing shop');
  await say(at, 'Thanks, all good');
  const conversation = await chatOf(at);
  const waiting = async () => {
    const report = await overview(at.owner.id, at.workspace, reportFilters(new URLSearchParams()));
    const { rows } = await listInbox(at.owner.id, at.workspace, {
      queue: 'unanswered',
      channel: 'Closing shop WhatsApp',
    });
    return [rows.length, report.pending.unanswered];
  };
  const [, all] = await waiting();
  expect(await waiting()).toEqual([1, all]);
  await act(at.owner, at.workspace, { action: 'resolve', conversation });
  expect(await waiting()).toEqual([0, all - 1]);
  await act(at.owner, at.workspace, { action: 'reopen', conversation });
  expect(await waiting()).toEqual([1, all]);
  await act(at.owner, at.workspace, { action: 'resolve', conversation });
  await say(at, 'One more question');
  expect(await waiting()).toEqual([1, all]);
  expect((await only(at)).conversation.resolved_at).toBeNull();
});

test('3.10 · follow-ups work on demo chats without a message server', async () => {
  const demo = await demoShop(await person('Demo owner'), 'Demo follow-ups');
  await outreachSettings(
    demo.owner.id,
    demo.id,
    outreachSettingsAction.parse({ action: 'save-policy', policy: day }),
  );
  await act(demo.owner, demo.id, {
    action: 'plan-message',
    conversation: demo.conversation,
    due: later(60),
    text: 'Any questions?',
    request: crypto.randomUUID(),
  });
  await scoped('', demo.id, (tx) => tx.query('update outreach set due_at=now()'));
  await now(demo.id);
  await work();
  expect((await demo.chat()).messages.at(-1)).toMatchObject({
    text: 'Any questions?',
    automated: true,
    state: null,
  });
});
