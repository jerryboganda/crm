import { expect, test } from '@playwright/test';
import { act, sell } from './commerce';
import { liveShops, planNow, type LiveShop } from './live-shop';
import { asOwner, takesTurns } from './people';
import { conversationConsent } from '../src/consent';
import { actMatch, compareContacts, readMatches } from '../src/merges';
import { sendOutreach } from '../src/outreach';
import { type ManualPreview, previewManual, previewMessage } from '../src/outreach-manual';
import { outreachSettings, outreachSettingsAction } from '../src/outreach-settings';
import { usual } from '../src/outreach-text';
import { changeContact, contactChange, readContact } from '../src/records';
import { actStaff } from '../src/staff';
import { asksToStop, refuses } from '../src/stop-words';

takesTurns(test);
const live = liveShops(test);
const { shop, work, only, reply, query } = live;

const say = async (at: LiveShop, text: string, contact?: typeof at.customer) =>
  at.deliver((await at.says(text, {}, contact)).event);
/** A customer who said when they want to hear from us. Nobody is quiet here, so these pass at any hour. */
async function asked(name: string) {
  const at = await shop(name);
  await asOwner(
    `update workspaces set outreach_policy=outreach_policy||'{"quietFrom":"00:00","quietTo":"00:00","perDay":5,"perWeek":14,"consent":"recorded"}' where id=$1`,
    [at.workspace],
  );
  await say(at, 'How much is the city bicycle?');
  await reply(at, 'It is 300 pounds. When shall we ask you again?');
  await work();
  await say(at, 'Write to me when I am paid, please');
  const { conversation, messages } = await only(at);
  const message = messages.filter(({ direction }) => direction === 'incoming').at(-1)!.id;
  return { ...at, conversation: conversation.id, contact: conversation.contact_id, message };
}
type Asked = Awaited<ReturnType<typeof asked>>;

const zone = 'Africa/Cairo';
const wall = (at: Date, timeZone = zone) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' })
    .format(at)
    .replace(' ', 'T');
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const plan = (at: Asked, fields: object = {}) => ({
  conversation: at.conversation,
  message: at.message,
  purpose: 'The city bicycle, once the salary is in',
  due: wall(later(60)),
  timeZone: zone,
  text: 'Hi {name}, you asked us to write about the city bicycle.',
  ...fields,
});
const show = (at: Asked, fields: object = {}): Promise<ManualPreview> =>
  previewManual(
    at.owner.id,
    at.workspace,
    previewMessage.parse({ action: 'preview-agreed', ...plan(at, fields) }),
  );
const agree = (at: Asked, fields: object = {}) =>
  act(at.owner, at.workspace, {
    ...{ action: 'agree-followup', request: crypto.randomUUID(), replaces: null, ...plan(at, fields) },
  });
type Row = {
  id: string;
  state: string;
  reason: string | null;
  due_at: Date;
  purpose: string;
  task_id: string | null;
};
const rows = (at: LiveShop) =>
  query<Row>(
    at.workspace,
    "select id,state,reason,due_at,purpose,task_id from outreach where workflow='agreed' order by created_at,id",
  );
const states = async (at: LiveShop) => (await rows(at)).map(({ state, reason }) => [state, reason]);

test('PH-AI14 · an agreed follow-up is shown before it is saved, with its day, time and zone', async () => {
  const at = await asked('Shown shop');
  const due = later(60);
  const seen = await show(at);
  expect(seen).toMatchObject({
    do: 'send',
    text: 'Hi Mona, you asked us to write about the city bicycle.',
    agreed: { said: 'Write to me when I am paid, please', zone, ownZone: false, replaces: null },
  });
  expect(Math.abs(Date.parse(seen.at) - due.getTime())).toBeLessThan(61_000);
  expect(await rows(at), 'looking saves nothing').toEqual([]);
  await agree(at);
  const [entry] = (await only(at)).outreach;
  expect(entry).toMatchObject({
    ...{ workflow: 'agreed', state: 'scheduled', planned_by: 'Shown shop owner', time_zone: zone },
    purpose: 'The city bicycle, once the salary is in',
    agreed_in: { text: 'Write to me when I am paid, please' },
  });
  expect(Math.abs(Date.parse(entry.due_at) - due.getTime())).toBeLessThan(61_000);
});

test('PH-AI14 · the time counts on the clock of the customer, and a clock that changed meanwhile is asked about', async () => {
  const at = await asked('Zone shop');
  const { contact } = await readContact(at.owner.id, at.workspace, at.contact);
  await changeContact(
    at.owner.id,
    at.workspace,
    contact.id,
    contactChange.parse({ action: 'time-zone', value: 'Asia/Tokyo' }),
  );
  await expect(agree(at)).rejects.toMatchObject({ status: 409, code: 'zoneChanged' });
  const due = later(180);
  const tokyo = { due: wall(due, 'Asia/Tokyo'), timeZone: 'Asia/Tokyo' };
  expect(await show(at, tokyo)).toMatchObject({ agreed: { zone: 'Asia/Tokyo', ownZone: true } });
  await agree(at, tokyo);
  expect(Math.abs((await rows(at))[0].due_at.getTime() - due.getTime())).toBeLessThan(61_000);
  await expect(show(at, { ...tokyo, due: '2020-01-01T10:00' })).rejects.toMatchObject({ code: 'past' });
});

test('PH-AI13 · it goes out in the name of whoever agreed it, on the word of the customer alone', async () => {
  const at = await asked('Sending shop');
  await agree(at);
  // This business wants recorded consent. The message in which the customer agreed is that, for this one time.
  expect(
    (await conversationConsent(at.owner.id, at.workspace, at.conversation)).current['sales-followup'],
  ).toBeNull();
  const [{ id, due_at }] = await rows(at);
  await act(at.owner, at.workspace, { action: 'resolve', conversation: at.conversation });
  expect(await states(at), 'closing the chat breaks no promise').toEqual([['scheduled', null]]);
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never, due_at);
  expect(await states(at)).toEqual([['sent', null]]);
  expect((await only(at)).messages.at(-1)).toMatchObject({ scheduled: true, author: 'Sending shop owner' });
});

test('PH-AI13 · only a message in which this customer agreed will do', async () => {
  const at = await asked('Proof shop');
  const ours = (await only(at)).messages.find(({ direction }) => direction === 'outgoing')!.id;
  for (const message of [ours, crypto.randomUUID()])
    await expect(agree(at, { message })).rejects.toMatchObject({ status: 404 });
  await say(at, 'No thanks, not interested');
  await expect(agree(at)).rejects.toMatchObject({ status: 409, code: 'notAgreed' });
  await expect(show(at)).rejects.toMatchObject({ code: 'notAgreed' });
  await say(at, 'Actually yes, ask me on Friday');
  const message = (await only(at)).messages.at(-1)!.id;
  await agree(at, { message });
  expect(await states(at)).toEqual([['scheduled', null]]);
  const rep = await live.colleague(at, 'Other rep');
  await expect(
    act(rep, at.workspace, {
      ...{ action: 'agree-followup', request: crypto.randomUUID(), replaces: null },
      ...plan(at),
    }),
  ).rejects.toMatchObject({ code: expect.any(String) });
});

test('PH-AI13 · a second one replaces the first only when somebody saw the first', async () => {
  const at = await asked('Second shop');
  await agree(at);
  const [first] = await rows(at);
  await expect(agree(at, { purpose: 'Another reason' })).rejects.toMatchObject({
    status: 409,
    code: 'agreedExists',
  });
  const seen = await show(at, { purpose: 'Another reason' });
  expect(seen.agreed?.replaces).toMatchObject({
    id: first.id,
    purpose: first.purpose,
    by: 'Second shop owner',
  });
  await agree(at, { purpose: 'Another reason', replaces: first.id });
  expect(await states(at)).toEqual([
    ['stopped', 'replaced'],
    ['scheduled', null],
  ]);
  // Somebody else agreed another time meanwhile, so the one they saw is gone.
  await expect(agree(at, { replaces: first.id })).rejects.toMatchObject({ code: 'agreedExists' });
});

test('PH-AI13 · a reply cancels it so that somebody looks again, in whichever chat it comes', async () => {
  const at = await asked('Reply shop');
  await agree(at);
  await say(at, 'One more question about the brakes');
  expect(await states(at)).toEqual([['stopped', 'replied']]);
  // The words from before still say yes, and now somebody has read the new ones.
  await agree(at);
  const other = crypto.randomUUID();
  await query(
    at.workspace,
    "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Second chat')",
    [at.workspace, other, at.contact],
  );
  await query(
    at.workspace,
    "insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming','Hello')",
    [at.workspace, other],
  );
  const [, { id, due_at }] = await rows(at);
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never, due_at);
  expect((await states(at)).at(-1)).toEqual(['stopped', 'replied']);
});

test('PH-AI13 · a refusal, a request to stop and a payment end it for good, each with its own reason', async () => {
  const refusing = await asked('Refused shop');
  await agree(refusing);
  await say(refusing, 'مش عايز، شكرا');
  expect(await states(refusing)).toEqual([['stopped', 'refused']]);
  await expect(agree(refusing)).rejects.toMatchObject({ code: 'notAgreed' });

  const leaving = await asked('Left shop');
  await agree(leaving);
  await say(leaving, 'Stop messaging me');
  expect(await states(leaving)).toEqual([['stopped', 'optedOut']]);

  const paying = await asked('Paid shop');
  const { id: opportunity } = await act(paying.owner, paying.workspace, {
    ...{ action: 'opportunity', conversation: paying.conversation, name: 'Bicycle' },
  });
  const [product] = await query<{ id: string }>(
    paying.workspace,
    'select id from products where active limit 1',
  );
  const quote = await act(paying.owner, paying.workspace, {
    action: 'quote',
    opportunity,
    product: product.id,
  });
  await reply(paying, quote.url);
  await agree(paying);
  // Anything else planned about no deal in particular ends with the payment too.
  await conversationConsent(paying.owner.id, paying.workspace, paying.conversation, {
    ...{ purpose: 'sales-followup', status: 'opt-in', source: 'Phone' },
  });
  await act(paying.owner, paying.workspace, {
    ...{ action: 'plan-message', conversation: paying.conversation, request: crypto.randomUUID() },
    ...{ due: later(90).toISOString(), text: 'Still thinking?' },
  });
  await act(paying.owner, paying.workspace, { action: 'sandbox-payment', ref: quote.ref });
  expect(await states(paying)).toEqual([['stopped', 'paid']]);
  expect(await query(paying.workspace, "select state,reason from outreach where workflow='manual'")).toEqual([
    { state: 'stopped', reason: 'paid' },
  ]);
});

test('PH-AI13 · nothing automatic is planned or sent while a time is agreed', async () => {
  const at = await asked('Silent shop');
  await reply(at, 'Of course, we will write then.');
  await work();
  await asOwner(
    "update messages set created_at=created_at-interval '2 hours' where workspace_id=$1 and conversation_id=$2",
    [at.workspace, at.conversation],
  );
  await outreachSettings(
    at.owner.id,
    at.workspace,
    outreachSettingsAction.parse({
      ...{ action: 'save-workflow', on: true, kind: 'unanswered', delay: 60, acts: 'send', channels: [] },
      ...{ en: usual.unanswered.en, ar: usual.unanswered.ar, templates: {} },
    }),
  );
  await asOwner("update outreach_workflows set enabled_at=now()-interval '7 days' where workspace_id=$1", [
    at.workspace,
  ]);
  const automatic = () =>
    query<{ state: string; reason: string | null }>(
      at.workspace,
      "select state,reason from outreach where workflow='unanswered'",
    );
  await planNow();
  expect(await automatic()).toMatchObject([{ state: 'scheduled' }]);
  await agree(at);
  expect(await automatic()).toMatchObject([{ state: 'stopped', reason: 'agreed' }]);
  await asOwner("delete from outreach where workflow='unanswered' and workspace_id=$1", [at.workspace]);
  await planNow();
  expect(await automatic()).toEqual([]);
});

test('PH-AI13 · joining two profiles keeps the time agreed last, and undoing brings the other back', async () => {
  const at = await asked('Joined shop');
  await agree(at, { purpose: 'First' });
  await say(at, 'Friday is fine', { id: 990017, name: 'Mona A', phone_number: at.customer.phone_number });
  const [other] = await query<{ conversation: string; contact: string; message: string }>(
    at.workspace,
    `select c.id conversation,c.contact_id contact,m.id message from conversations c join messages m on m.conversation_id=c.id
     where m.text='Friday is fine'`,
  );
  expect(other.contact).not.toBe(at.contact);
  await agree(at, { conversation: other.conversation, message: other.message, purpose: 'Second' });
  const found = await compareContacts(at.owner.id, at.workspace, at.contact, other.contact);
  await actMatch(at.owner.id, at.workspace, found.kept.id, {
    ...{ action: 'merge', other: found.merged.id },
    revisions: { [found.kept.id]: found.kept.updated_at, [found.merged.id]: found.merged.updated_at },
    choices: Object.fromEntries(found.differences.map(({ key }) => [key, found.kept.id])),
  });
  expect(await states(at)).toEqual([
    ['stopped', 'replaced'],
    ['scheduled', null],
  ]);
  const { merges } = await readMatches(at.owner.id, at.workspace, found.kept.id);
  await actMatch(at.owner.id, at.workspace, found.kept.id, { action: 'undo', merge: merges[0].id });
  expect(await states(at)).toEqual([
    ['scheduled', null],
    ['scheduled', null],
  ]);
});

test('PH-AI13 · a promise of somebody who leaves becomes a follow-up for the others', async () => {
  const at = await asked('Leaving shop');
  const rep = await live.colleague(at, 'Lina Rep');
  await act(at.owner, at.workspace, {
    ...{ action: 'assign', conversation: at.conversation, member: rep.id, note: 'Yours' },
  });
  await act(rep, at.workspace, {
    ...{ action: 'agree-followup', request: crypto.randomUUID(), replaces: null, ...plan(at) },
  });
  await actStaff(at.owner.id, at.workspace, { action: 'revoke', member: rep.id });
  const [row] = await rows(at);
  expect(row).toMatchObject({ state: 'task', reason: 'staffLeft' });
  // The others read why it is theirs now, what was agreed, and when.
  const [task] = await query<{ note: string; owner_id: string; due_at: Date }>(
    at.workspace,
    'select note,owner_id,due_at from tasks where id=$1',
    [row.task_id],
  );
  expect(task).toMatchObject({ owner_id: at.owner.id, due_at: row.due_at });
  expect(task.note).toContain('no longer writes to customers');
  expect(task.note).toContain(row.purpose);
  expect(
    await query(
      at.workspace,
      "select actor,detail->>'reason' reason from tenant_audit where action='outreach.task'",
    ),
  ).toEqual([{ actor: at.owner.id, reason: 'staffLeft' }]);
});

test('PH-AI13 · an agreed time that could not be kept becomes a task that says so, never a silence', async () => {
  const at = await asked('Held shop');
  await agree(at);
  await act(at.owner, at.workspace, { action: 'hold', conversation: at.conversation, on: true });
  const [{ id, due_at }] = await rows(at);
  await sendOutreach(
    { workspace_id: at.workspace, subject: id } as never,
    new Date(due_at.getTime() + 73 * 3_600_000),
  );
  const [row] = await rows(at);
  expect(row).toMatchObject({ state: 'task', reason: 'tooLate' });
  const [{ note }] = await query<{ note: string }>(at.workspace, 'select note from tasks where id=$1', [
    row.task_id,
  ]);
  expect(note).toContain('its time passed');
  expect(note).toContain(row.purpose);
  expect(note).toContain('you asked us to write about the city bicycle');
});

test('PH-B03, PH-AI13 · a promised message that the channel refuses becomes one task with the reason', async () => {
  const at = await asked('Undelivered shop');
  await agree(at);
  const [{ id, due_at }] = await rows(at);
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never, due_at);
  await work();
  expect(await states(at)).toEqual([['sent', null]]);
  const failed = () =>
    query(at.workspace, "update messages set state='failed',failure='refused' where outreach_id=$1", [id]);
  await failed();
  await work();
  const [row] = await rows(at);
  expect(row).toMatchObject({ state: 'task', reason: 'notDelivered' });
  await query(at.workspace, "update messages set state='sending' where outreach_id=$1", [id]);
  await failed();
  await work();
  const tasks = await query<{ note: string }>(at.workspace, 'select note from tasks');
  expect(tasks).toHaveLength(1);
  expect(tasks[0].note).toContain('was not delivered');
});

test('PH-AI13 · a no is told apart from a question, a later time and a request to stop', () => {
  for (const text of [
    'Not interested',
    'no thanks!',
    'Sorry, I am no longer interested, thank you',
    'لا شكرا',
    'لأ، شكرًا',
    'مش مهتمة',
    'خلاص مش عايز',
    'صرفت نظر',
  ]) {
    expect(refuses(text), text).toBe(true);
    expect(asksToStop(text), text).toBe(false);
  }
  for (const text of [
    'Not interested in the red one, do you have blue?',
    'No',
    'Yes please, on Thursday',
    'مش عايز الأحمر',
    'لا أعرف بعد',
    'Is there no discount?',
    'ابعتلي يوم الخميس',
  ])
    expect(refuses(text), text).toBe(false);
});
