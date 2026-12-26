import { expect, test } from '@playwright/test';
import { act, sell, shop, type Shop } from './commerce';
import { planNow } from './live-shop';
import { asOwner, person, takesTurns, type User } from './people';
import { actCase, caseAction } from '../src/cases';
import { forgetCustomer } from '../src/care';
import { conversationConsent } from '../src/consent';
import { customFieldAction, customFields } from '../src/custom-fields';
import { actMatch, compareContacts, readMatches } from '../src/merges';
import { sendOutreach } from '../src/outreach';
import {
  reminderAction,
  type ReminderPreview,
  type ReminderSettings,
  reminderSettings,
} from '../src/reminder-settings';
import { changeContact, contactChange, readContact } from '../src/records';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

/** A bicycle shop that keeps the day of the next service. Nobody is quiet here, so these pass at any hour. */
async function garage(name: string, policy: object = {}) {
  const owner = await person(`${name} owner`);
  const at = await shop(owner, name);
  await asOwner('update workspaces set outreach_policy=outreach_policy||$2::jsonb where id=$1', [
    at.id,
    JSON.stringify({
      quietFrom: '00:00',
      quietTo: '00:00',
      perDay: 5,
      perWeek: 14,
      consent: 'wroteFirst',
      ...policy,
    }),
  ]);
  const field = (
    await customFields(
      owner.id,
      at.id,
      customFieldAction.parse({
        ...{
          action: 'create',
          en: 'Next service',
          ar: 'الصيانة القادمة',
          type: 'date',
          required: false,
          options: [],
        },
      }),
    )
  ).rows.at(-1)!.id;
  return { ...at, field };
}
type Garage = Awaited<ReturnType<typeof garage>>;

const step = (fields: object = {}) => ({
  days: 0,
  at: '10:00',
  acts: 'send',
  en: 'Hi {name}, your bicycle is due on {date}.',
  ar: 'أهلًا {name}، موعد دراجتك {date}.',
  templates: {},
  ...fields,
});
const rule = (at: Garage, fields: object = {}) => ({
  name: 'Service day',
  trigger: 'date',
  field: at.field,
  untilPaid: true,
  channels: [],
  steps: [step()],
  ...fields,
});
const change = async (at: Shop, data: object, by: User = at.owner) =>
  (await reminderSettings(by.id, at.id, reminderAction.parse(data))) as ReminderSettings;
const save = async (at: Garage, fields: object = {}) =>
  (await change(at, { action: 'save', on: true, ...rule(at, fields) })).rules.at(-1)!;
const preview = async (at: Garage, fields: object = {}, by: User = at.owner) =>
  (await reminderSettings(
    by.id,
    at.id,
    reminderAction.parse({ action: 'preview', ...rule(at, fields) }),
  )) as ReminderPreview;

const day = (ahead: number, from = new Date()) =>
  new Date(from.getTime() + ahead * 86_400_000).toISOString().slice(0, 10);
/** A day and a time that come round within the hour, whatever the hour is now. */
const soon = () => {
  const at = new Date(Date.now() + 40 * 60_000).toISOString();
  return { day: at.slice(0, 10), at: at.slice(11, 16) };
};
async function note(at: Garage, value: string | null, extra: object = {}, contact = at.contact) {
  const { contact: found } = await readContact(at.owner.id, at.id, contact);
  return changeContact(
    at.owner.id,
    at.id,
    contact,
    contactChange.parse({
      ...{ action: 'profile', revision: found.updated_at, name: found.name, country: found.country },
      ...{ language: found.language, interests: found.interests, fields: { [at.field]: value } },
      ...extra,
    }),
  );
}
type Row = { id: string; state: string; reason: string | null; due_at: Date; text: string | null };
const planned = (at: Shop) =>
  at.query<Row>(
    "select id,state,reason,due_at,text from outreach where workflow='rule' order by state<>'scheduled',due_at,id",
  );
const states = async (at: Shop) => (await planned(at)).map(({ state, reason }) => [state, reason]);
/** Lets the first planned one come due at its own time. */
async function come(at: Shop, late = 0) {
  const [row] = await planned(at);
  await sendOutreach(
    { workspace_id: at.id, subject: row.id } as never,
    new Date(row.due_at.getTime() + late * 60_000),
  );
  return (await at.query<Row>('select id,state,reason,due_at,text from outreach where id=$1', [row.id]))[0];
}
const tasks = (at: Shop) =>
  at.query<{
    note: string;
    owner_id: string | null;
    conversation_id: string | null;
    opportunity_id: string | null;
  }>('select note,owner_id,conversation_id,opportunity_id from tasks order by due_at,id');

test('PH-B03 · each step of a rule waits for its own day and hour on the clock of the customer', async () => {
  const at = await garage('Clock garage');
  await save(at, { steps: [step({ days: -7, at: '18:30' }), step({ days: 2, at: '09:15', acts: 'task' })] });
  await note(at, day(12), { timeZone: 'Asia/Tokyo' });
  const tokyo = (await planned(at)).map(({ due_at }) =>
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Tokyo',
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(due_at),
  );
  expect(tokyo).toEqual([`${day(5)} 18:30`, `${day(14)} 09:15`]);
  // Living somewhere else moves both. Nothing is planned twice, however often the planner looks.
  await note(at, day(12), { timeZone: 'Europe/London' });
  await planNow();
  await planNow();
  const rows = await planned(at);
  expect(rows.map(({ state }) => state)).toEqual(['scheduled', 'scheduled']);
  expect(
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/London',
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(rows[0].due_at),
  ).toBe(`${day(5)} 18:30`);
});

test('PH-B03 · a changed or removed date moves or cancels what was planned, also when it is changed back', async () => {
  const at = await garage('Moving garage');
  await save(at);
  await note(at, day(5));
  const [first] = await planned(at);
  await note(at, day(9));
  expect(await states(at)).toEqual([
    ['scheduled', null],
    ['stopped', 'dateChanged'],
  ]);
  await note(at, day(5));
  const [back] = await planned(at);
  expect(back).toMatchObject({ id: first.id, state: 'scheduled', reason: null });
  expect(back.due_at).toEqual(first.due_at);
  await note(at, null);
  expect(await states(at)).toEqual([
    ['stopped', 'dateRemoved'],
    ['stopped', 'dateChanged'],
  ]);
  await note(at, day(9));
  expect((await planned(at))[0]).toMatchObject({ state: 'scheduled', reason: null });
});

test('PH-B03 · a date moved so close that a step is already late leaves one task that says so', async () => {
  const at = await garage('Closer garage');
  await save(at, { steps: [step({ days: -7 }), step({ days: -1 })] });
  await note(at, day(20));
  await note(at, day(5));
  expect(await states(at)).toEqual([
    ['scheduled', null],
    ['task', 'movedPast'],
    ['stopped', 'dateChanged'],
    ['stopped', 'dateChanged'],
  ]);
  const [task, ...more] = await tasks(at);
  expect(more).toEqual([]);
  expect(task).toMatchObject({ conversation_id: at.conversation, owner_id: at.owner.id });
  expect(task.note).toContain('its time had already passed');
  expect(task.note).toContain('your bicycle is due on');
  // Looking again, saving again and going back and forth bring no second one, and the old date still has its reminder.
  await planNow();
  await note(at, day(5));
  await note(at, day(20));
  expect((await states(at)).filter(([state]) => state === 'scheduled')).toHaveLength(2);
  await note(at, day(5));
  await planNow();
  expect(await tasks(at)).toHaveLength(1);
});

test('PH-B03 · a date too far away to be planned yet leaves the task too when it moves close', async () => {
  const at = await garage('Far garage');
  await save(at, { steps: [step({ days: -7 })] });
  await note(at, day(90));
  expect(await planned(at)).toEqual([]);
  await note(at, day(5));
  expect(await states(at)).toEqual([['task', 'movedPast']]);
  expect(await tasks(at)).toHaveLength(1);
  // A first date and one that is taken out are no move.
  const first = await garage('First garage');
  await save(first, { steps: [step({ days: -7 })] });
  await note(first, day(5));
  await note(first, null);
  expect(await tasks(first)).toEqual([]);
});

test('PH-B03 · an end of access that moves close and a clock that moves on leave a task too', async () => {
  const at = await garage('Shorter garage');
  await access(at);
  const { ref } = await sold(at);
  await sell(at.owner, at.id, { action: 'complete-order', ref, accessUntil: day(20) });
  await planNow();
  await sell(at.owner, at.id, { action: 'access-end', ref, accessUntil: day(1) });
  await planNow();
  expect((await states(at)).sort()).toEqual([
    ['stopped', 'dateChanged'],
    ['task', 'movedPast'],
  ]);
  expect((await tasks(at)).filter(({ note }) => note.includes('already passed'))).toHaveLength(1);

  // The same hour of the same day came earlier where the customer lives now.
  const east = await garage('Eastern garage');
  const when = soon();
  await save(east, { steps: [step({ at: when.at })] });
  await note(east, when.day);
  await note(east, when.day, { timeZone: 'Asia/Tokyo' });
  const [row] = await planned(east);
  expect(row.state).toBe('scheduled');
  await sendOutreach({ workspace_id: east.id, subject: row.id } as never);
  expect(await states(east)).toEqual([['task', 'movedPast']]);
  expect(await tasks(east)).toHaveLength(1);
});

test('PH-D9 · a rule that runs until payment waits for one that is looked for, and others go on', async () => {
  const at = await garage('Checking garage');
  const when = soon();
  await save(at, { name: 'Buy', steps: [step({ at: when.at })] });
  await save(at, { name: 'Visit', untilPaid: false, steps: [step({ at: when.at })] });
  await access(at, { steps: [step({ days: 0, at: when.at })] });
  const { ref: bought, product } = await sold(at);
  await sell(at.owner, at.id, { action: 'complete-order', ref: bought, accessUntil: when.day });
  await note(at, when.day);
  const { ref } = await at.offer(await at.deal('Repair'), { product });
  await planNow();
  const claim = () => sell(at.owner, at.id, { action: 'claim-payment', ref });
  await claim();
  const read = () =>
    at.query<{ id: string; name: string; state: string; reason: string | null; due_at: Date }>(
      `select o.id,r.name,o.state,o.reason,o.due_at from outreach o join reminder_steps s on s.id=o.step_id
       join reminder_rules r on r.id=s.rule_id order by r.name`,
    );
  const before = await read();
  expect(before.map(({ name, reason }) => [name, reason])).toEqual([
    ['Access ends', null],
    ['Buy', 'paymentInReview'],
    ['Visit', null],
  ]);
  for (const { id, due_at } of before)
    await sendOutreach({ workspace_id: at.id, subject: id } as never, new Date(due_at));
  expect((await read()).map(({ name, state }) => [name, state])).toEqual([
    ['Access ends', 'sent'],
    ['Buy', 'scheduled'],
    ['Visit', 'sent'],
  ]);
});

test('PH-B03 · the message carries the date in words, and the same date never brings it twice', async () => {
  const at = await garage('Words garage');
  const when = soon();
  await save(at, { steps: [step({ at: when.at })] });
  await note(at, when.day);
  const sent = await come(at);
  const words = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(when.day),
  );
  expect(sent).toMatchObject({
    state: 'sent',
    text: expect.stringContaining(`your bicycle is due on ${words}.`),
  });
  await note(at, day(9));
  await note(at, when.day);
  await planNow();
  expect((await planned(at)).filter(({ id }) => id === sent.id)).toMatchObject([{ state: 'sent' }]);
  // It answers nobody and does not use up the one reminder a silent chat gets.
  expect((await planned(at)).filter(({ state }) => state === 'sent')).toHaveLength(1);
});

test('PH-B03 · an answer and a closed chat leave a date reminder standing, and a payment, an open case and a refusal end it', async () => {
  const at = await garage('Ending garage');
  const when = soon();
  await save(at, { steps: [step({ at: when.at })] });
  await note(at, when.day);
  await at.say('We look forward to it.');
  await act(at.owner, at.id, { action: 'resolve', conversation: at.conversation });
  expect(await states(at)).toEqual([['scheduled', null]]);

  const { id: open } = await actCase(
    at.owner.id,
    at.id,
    caseAction.parse({
      ...{
        action: 'open',
        conversation: at.conversation,
        note: 'The brake squeaks',
        due: '2040-01-01T10:00:00Z',
      },
      category: (await readWorkspace(at.owner.id, at.id)).caseCategories![0].id,
    }),
  );
  expect(await come(at)).toMatchObject({ state: 'stopped', reason: 'caseOpen' });
  expect(open).toBeTruthy();
  expect(await tasks(at)).toEqual([]);

  const paying = await garage('Paying garage');
  await save(paying);
  await note(paying, day(5));
  const deal = await paying.deal('Service');
  const [{ id: product }] = await paying.query<{ id: string }>(
    'select id from products where active limit 1',
  );
  const { ref } = await paying.offer(deal, { product });
  await act(paying.owner, paying.id, { action: 'sandbox-payment', ref });
  expect(await states(paying)).toEqual([['stopped', 'paid']]);
  await planNow();
  expect(await states(paying)).toEqual([['stopped', 'paid']]);
  // A date written down after the payment is a new fact, and a rule may also ignore payments.
  await note(paying, day(6));
  expect((await planned(paying))[0]).toMatchObject({ state: 'scheduled' });

  const refusing = await garage('Refusing garage');
  await save(refusing);
  await note(refusing, day(5));
  await conversationConsent(refusing.owner.id, refusing.id, refusing.conversation, {
    ...{ purpose: 'sales-followup', status: 'opt-out', source: 'Phone' },
  });
  expect(await states(refusing)).toEqual([['stopped', 'optedOut']]);
  await planNow();
  expect(await states(refusing)).toEqual([['stopped', 'optedOut']]);
});

test('PH-B03 · whatever may not go becomes a task that says why in words and holds the message', async () => {
  const at = await garage('Blocked garage');
  const when = soon();
  await save(at, { steps: [step({ at: when.at })] });
  await note(at, when.day);
  await act(at.owner, at.id, { action: 'hold', conversation: at.conversation, on: true });
  expect(await come(at)).toMatchObject({ state: 'task', reason: 'held' });
  const [task] = await tasks(at);
  expect(task).toMatchObject({ conversation_id: at.conversation, opportunity_id: null });
  expect(task.note).toContain('because follow-ups to this customer are on hold.');
  expect(task.note).toContain('your bicycle is due on');

  for (const [name, policy, prepare, reason, words] of [
    ['Silent garage', { consent: 'recorded' }, async () => {}, 'noConsent', 'nobody recorded'],
    [
      'Paused garage',
      {},
      (one: Garage) =>
        one.query(
          "insert into outreach_pauses (workspace_id,target,paused_by) values ($1,'workflow:rule',$2)",
          [one.id, one.owner.id],
        ),
      'paused',
      'follow-ups were paused',
    ],
  ] as const) {
    const one = await garage(name, policy);
    await save(one, { steps: [step({ at: when.at })] });
    await note(one, when.day);
    await prepare(one);
    expect(await come(one)).toMatchObject({ state: 'task', reason });
    expect((await tasks(one))[0].note).toContain(words);
  }

  const late = await garage('Late garage');
  await save(late, { steps: [step({ at: when.at })] });
  await note(late, when.day);
  expect(await come(late, 25 * 60)).toMatchObject({ state: 'task', reason: 'tooLate' });

  const quiet = await garage('Night garage', { quietFrom: when.at, quietTo: '23:59' });
  await save(quiet, { steps: [step({ at: when.at })] });
  await note(quiet, when.day);
  if (when.at < '23:59')
    expect(await come(quiet), 'quiet hours only put it off').toMatchObject({
      state: 'scheduled',
      reason: 'quietHours',
    });
});

test('PH-B03 · a step can leave a task for staff, in the words of the business', async () => {
  const at = await garage('Task garage');
  const when = soon();
  await save(at, {
    steps: [step({ at: when.at, acts: 'task', en: 'Ring {name} about {date}.', ar: 'اتصل بالعميل {name}.' })],
  });
  await note(at, when.day);
  expect(await come(at)).toMatchObject({ state: 'task', reason: 'byHand' });
  expect((await tasks(at))[0].note).toMatch(/^Ring .+ about \d+ \w+ \d{4}\.$/);
  expect(await at.query('select 1 from messages where outreach_id is not null')).toEqual([]);
});

const access = (at: Garage, fields: object = {}) =>
  save(at, {
    ...{ name: 'Access ends', trigger: 'access-end', field: null },
    steps: [step({ days: -3, en: '{offer} ends on {date}, {name}.', ar: 'ينتهي {offer} في {date}.' })],
    ...fields,
  });
async function sold(at: Garage) {
  const deal = await at.deal('Lessons');
  const [{ id: product }] = await at.query<{ id: string }>('select id from products where active limit 1');
  const { ref } = await at.offer(deal, { product });
  await act(at.owner, at.id, { action: 'sandbox-payment', ref });
  return { ref, product };
}

test('PH-B03 · access recorded by hand takes an end date, and the reminder goes by it until it is renewed', async () => {
  const at = await garage('Access garage');
  await access(at);
  const { ref, product } = await sold(at);
  await expect(
    sell(at.owner, at.id, { action: 'complete-order', ref, accessUntil: day(-3) }),
  ).rejects.toMatchObject({ code: 'past' });
  await sell(at.owner, at.id, { action: 'complete-order', ref, accessUntil: day(20) });
  expect((await at.order(ref)).access_until).toBeTruthy();
  await planNow();
  const [first] = await planned(at);
  expect(first.due_at.toISOString()).toBe(`${day(17)}T10:00:00.000Z`);

  await sell(at.owner, at.id, { action: 'access-end', ref, accessUntil: day(25) });
  await planNow();
  expect(await states(at)).toEqual([
    ['scheduled', null],
    ['stopped', 'dateChanged'],
  ]);
  await sell(at.owner, at.id, { action: 'access-end', ref, accessUntil: null });
  expect((await states(at)).map(([, reason]) => reason).sort()).toEqual(['dateChanged', 'dateRemoved']);
  await sell(at.owner, at.id, { action: 'access-end', ref, accessUntil: day(20) });
  await planNow();
  expect((await planned(at))[0]).toMatchObject({ id: first.id, state: 'scheduled' });

  // The next purchase of the same thing carries on where this one ends.
  const again = await at.offer(await at.deal('More lessons'), { product });
  await act(at.owner, at.id, { action: 'sandbox-payment', ref: again.ref });
  expect((await planned(at)).find(({ id }) => id === first.id)).toMatchObject({ reason: 'renewed' });
  await sell(at.owner, at.id, { action: 'complete-order', ref: again.ref, accessUntil: day(29) });
  await planNow();
  const open = (await planned(at)).filter(({ state }) => state === 'scheduled');
  expect(open.map(({ due_at }) => due_at.toISOString())).toEqual([`${day(26)}T10:00:00.000Z`]);
});

test('PH-B03 · an unpaid order is followed until it is paid, lost or replaced', async () => {
  const at = await garage('Unpaid garage');
  await save(at, {
    ...{ name: 'Not paid yet', trigger: 'unpaid', field: null },
    steps: [step({ days: 2, en: 'Hi {name}, {offer} for {amount}: {link}', ar: 'أهلًا {name}: {link}' })],
  });
  const deal = await at.deal('Bicycle');
  const [{ id: product }] = await at.query<{ id: string }>('select id from products where active limit 1');
  const first = await at.offer(deal, { product });
  await planNow();
  expect((await planned(at))[0]).toMatchObject({ state: 'scheduled' });
  expect((await planned(at))[0].due_at.toISOString()).toBe(`${day(2)}T10:00:00.000Z`);
  await act(at.owner, at.id, { action: 'stage', opportunity: deal, stage: 'Lost', reason: 'Too far' });
  await planNow();
  expect(await states(at)).toEqual([['stopped', 'closed']]);
  await act(at.owner, at.id, { action: 'undo-stage', opportunity: deal });
  await planNow();
  expect(await states(at)).toEqual([['scheduled', null]]);
  const second = await at.offer(deal, { product });
  await planNow();
  expect(await states(at)).toEqual([
    ['scheduled', null],
    ['stopped', 'newerOffer'],
  ]);
  await act(at.owner, at.id, { action: 'sandbox-payment', ref: second.ref });
  expect((await states(at)).map(([, reason]) => reason).sort()).toEqual(['newerOffer', 'paid']);
  expect(first.ref).not.toBe(second.ref);
});

test('PH-B03 · the preview names who comes next and why others are left out, and writes nothing', async () => {
  const at = await garage('Preview garage');
  const add = async (name: string, value: string | null, chat = true) => {
    const id = crypto.randomUUID();
    await at.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [at.id, id, name]);
    if (chat) {
      const conversation = crypto.randomUUID();
      await at.query(
        "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Demo inbox')",
        [at.id, conversation, id],
      );
      await at.query(
        "insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming','Hello')",
        [at.id, conversation],
      );
    }
    if (value)
      await at.query(
        'insert into contact_field_values (workspace_id,contact_id,field_id,date_value) values ($1,$2,$3,$4)',
        [at.id, id, at.field, value],
      );
  };
  const when = soon();
  await add('Nadia Next', when.day);
  await add('Paul Past', day(-30));
  await add('Nora NoChat', day(3), false);
  const steps = [step({ at: when.at }), step({ days: 5, acts: 'task', en: 'Ring {name}', ar: 'اتصل' })];
  const before = await at.query(
    'select (select count(*) from outreach) o,(select count(*) from messages) m,(select count(*) from jobs) j',
  );
  const seen = await preview(at, { steps });
  expect(seen.next).toMatchObject([
    { name: 'Nadia Next', days: 0, do: 'send', text: expect.stringContaining('Hi Nadia') },
    { name: 'Nadia Next', days: 5, do: 'task', reason: 'byHand' },
  ]);
  const left = Object.fromEntries(seen.left.map(({ reason, names }) => [reason, names]));
  expect(left).toMatchObject({ datePassed: ['Paul Past'], noChat: ['Nora NoChat'] });
  expect(left.noDate).toHaveLength(1);
  expect(
    await at.query(
      'select (select count(*) from outreach) o,(select count(*) from messages) m,(select count(*) from jobs) j',
    ),
  ).toEqual(before);
  expect((await change(at, { action: 'save', on: false, ...rule(at) })).rules[0]).toMatchObject({
    on: false,
    waiting: 0,
  });
});

test('PH-B03 · the preview of a reminder leaves out whoever a colleague took off it', async () => {
  const at = await garage('Taken off garage');
  const kept = await save(at);
  await note(at, day(5));
  const [{ id }] = await planned(at);
  await act(at.owner, at.id, { action: 'cancel-message', id });
  const seen = await preview(at, { id: kept.id, steps: kept.steps });
  expect(seen).toMatchObject({ next: [], more: 0, left: [{ reason: 'cancelled', count: 1 }] });
  // A new date is a new reminder.
  await note(at, day(6));
  expect((await preview(at, { id: kept.id, steps: kept.steps })).next).toHaveLength(1);
});

test('PH-B03 · a reminder whose hour moves just before it leaves goes at the new hour', async () => {
  const at = await garage('Moved garage');
  await save(at);
  await note(at, day(5));
  // A change that nobody told the planner about, found by the last look before the send.
  await at.query("update contacts set time_zone='America/New_York' where id=$1", [at.contact]);
  expect(await come(at)).toMatchObject({ state: 'scheduled', reason: 'dateChanged' });
  expect(await come(at)).toMatchObject({ state: 'sent' });
});

test('PH-B03 · a task about a sale that is done can still be moved by staff', async () => {
  const at = await garage('Renewal garage');
  const when = soon();
  await access(at, { steps: [step({ days: 0, at: when.at, acts: 'task', en: 'Ring {name}', ar: 'اتصل' })] });
  const { ref } = await sold(at);
  await sell(at.owner, at.id, { action: 'complete-order', ref, accessUntil: when.day });
  await planNow();
  expect(await come(at)).toMatchObject({ state: 'task' });
  const [task] = await at.query<{ id: string }>("select id from tasks where note like 'Ring%'");
  await act(at.owner, at.id, {
    ...{ action: 'followup', task: task.id, due: `${day(2)}T10:00:00.000Z`, note: 'Ring again' },
    reason: 'No answer',
  });
});

test('PH-B03 · only somebody who leads the whole business changes a rule, and each is checked before it is kept', async () => {
  const at = await garage('Rights garage');
  const rep = await person('Rita Rep');
  await at.join(rep, 'agent');
  await expect(change(at, { action: 'save', on: true, ...rule(at) }, rep)).rejects.toMatchObject({
    status: 403,
  });
  await expect(reminderSettings(rep.id, at.id)).rejects.toMatchObject({ status: 403 });
  const stranger = await person('Sid Stranger');
  await expect(reminderSettings(stranger.id, at.id)).rejects.toMatchObject({ status: 403 });
  for (const wrong of [
    { steps: [step({ en: 'Pay {link}' })] },
    { field: null },
    { trigger: 'unpaid', field: null, steps: [step({ days: -1, en: 'x', ar: 'x' })] },
    { steps: [] },
  ])
    expect(reminderAction.safeParse({ action: 'save', on: true, ...rule(at, wrong) }).success).toBe(false);
  await expect(save(at, { field: crypto.randomUUID() })).rejects.toMatchObject({ code: 'reminderField' });

  await note(at, day(5));
  const kept = await save(at);
  expect(await states(at)).toEqual([['scheduled', null]]);
  // Another hour moves it, the same step keeps its place, and switching off and on brings it back.
  const [was] = await planned(at);
  await change(at, {
    ...{ action: 'save', on: true, ...rule(at, { steps: [{ ...kept.steps[0], at: '11:30' }] }), id: kept.id },
  });
  expect(await planned(at)).toMatchObject([{ id: was.id, state: 'scheduled' }]);
  expect((await planned(at))[0].due_at.toISOString()).toBe(`${day(5)}T11:30:00.000Z`);
  await change(at, { action: 'switch', id: kept.id, on: false });
  expect(await states(at)).toEqual([['stopped', 'turnedOff']]);
  await change(at, { action: 'switch', id: kept.id, on: true });
  expect(await states(at)).toEqual([['scheduled', null]]);
  // A field that is no longer kept takes its reminders along, and brings them back.
  const keep = (action: string) =>
    customFields(at.owner.id, at.id, customFieldAction.parse({ action, id: at.field }));
  await keep('archive');
  await planNow();
  expect(await states(at)).toEqual([['stopped', 'dateRemoved']]);
  await expect(save(at)).rejects.toMatchObject({ code: 'reminderField' });
  await keep('restore');
  await planNow();
  expect(await states(at)).toEqual([['scheduled', null]]);
  expect((await change(at, { action: 'remove', id: kept.id })).rules).toEqual([]);
  await planNow();
  expect(await states(at)).toEqual([['stopped', 'turnedOff']]);
  expect(
    (
      await at.query<{ action: string }>(
        "select action from tenant_audit where action like 'outreach.rule%' order by occurred_at",
      )
    ).map(({ action }) => action),
  ).toEqual([
    'outreach.rule_made',
    'outreach.rule_changed',
    'outreach.rule_off',
    'outreach.rule_on',
    'outreach.rule_removed',
  ]);
});

test('PH-B03 · a merge ends the reminder of the merged profile, the remaining one gets it once, and undoing gives it back', async () => {
  const at = await garage('Merging garage');
  await save(at, { untilPaid: false });
  const twin = crypto.randomUUID();
  await at.query(
    "insert into contacts (workspace_id,id,name,created_at) values ($1,$2,'Twin',now()+interval '1 minute')",
    [at.id, twin],
  );
  await at.query(
    "insert into conversations (workspace_id,id,contact_id,channel) values ($1,gen_random_uuid(),$2,'Demo inbox')",
    [at.id, twin],
  );
  for (const contact of [at.contact, twin])
    await at.query(
      `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at) values ($1,gen_random_uuid(),$2,'phone','+201005550001',now())`,
      [at.id, contact],
    );
  await note(at, day(5), {}, twin);
  expect(await states(at)).toEqual([['scheduled', null]]);
  const found = await compareContacts(at.owner.id, at.id, at.contact, twin);
  await actMatch(at.owner.id, at.id, found.kept.id, {
    ...{ action: 'merge', other: found.merged.id },
    revisions: { [found.kept.id]: found.kept.updated_at, [found.merged.id]: found.merged.updated_at },
    choices: Object.fromEntries(found.differences.map(({ key }) => [key, found.kept.id])),
  });
  expect(await states(at)).toEqual([
    ['scheduled', null],
    ['stopped', 'merged'],
  ]);
  const { merges } = await readMatches(at.owner.id, at.id, found.kept.id);
  await actMatch(at.owner.id, at.id, found.kept.id, { action: 'undo', merge: merges[0].id });
  expect(await states(at)).toEqual([
    ['scheduled', null],
    ['stopped', 'dateRemoved'],
  ]);
});

test('PH-B03 · one business never sees or plans for another, and forgetting a customer takes the date with it', async () => {
  const [one, two] = [await garage('First garage'), await garage('Second garage')];
  await save(one);
  await note(one, day(5));
  await note(two, day(5));
  await planNow();
  expect(await planned(two)).toEqual([]);
  expect(((await reminderSettings(two.owner.id, two.id)) as ReminderSettings).rules).toEqual([]);
  const [{ id: rule1 }] = await one.query<{ id: string }>('select id from reminder_rules');
  for (const action of [
    { action: 'switch', id: rule1, on: false },
    { action: 'remove', id: rule1 },
  ])
    await expect(change(two, action)).rejects.toMatchObject({ status: 404 });
  await expect(change(two, { action: 'save', on: true, ...rule(two), id: rule1 })).rejects.toMatchObject({
    status: 404,
  });
  await expect(save(two, { field: one.field })).rejects.toMatchObject({ code: 'reminderField' });
  const [{ key }] = await one.query<{ key: string }>('select send_key "key" from outreach');
  expect(key).toContain(day(5));
  await forgetCustomer({ workspace_id: one.id, subject: one.contact } as never);
  expect(await one.query('select state,reason,send_key like $1 erased from outreach', ['erased:%'])).toEqual([
    { state: 'stopped', reason: 'erased', erased: true },
  ]);
  await planNow();
  expect(await planned(one)).toHaveLength(1);
});
