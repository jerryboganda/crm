import { expect, test } from '@playwright/test';
import { type LiveAgent, liveAgents } from './agent-shop';
import { turnOf } from './fake-ai';
import { asOwner, takesTurns } from './people';
import { settleTime, confirmed, type TimeRead } from '../src/ai/agreed-time';
import type { Line } from '../src/ai/drafts';
import { conversationConsent } from '../src/consent';
import { sendOutreach } from '../src/outreach';

takesTurns(test);
const agents = liveAgents(test);
const { live, turn, sent, handovers, settle } = agents;
/** A business whose agent answers. Nobody is quiet here, so these pass at any hour. */
async function open(name: string) {
  const at = await agents.open(name);
  await asOwner(
    `update workspaces set outreach_policy=outreach_policy||'{"quietFrom":"00:00","quietTo":"00:00"}' where id=$1`,
    [at.workspace],
  );
  return at;
}

const none = { agreed: false, said: '', date: '', time: '' };
const chats = (at: LiveAgent) => {
  at.service.reply = () => turnOf('Thank you!', { purpose: 'other', topic: 'none' });
};
/** What the model makes of a message that names a time, with the customer's own words. */
const names = (at: LiveAgent, said: string, date: string, time: string, lives = { place: '', zone: '' }) => {
  at.service.reply = () =>
    turnOf('Good idea.', {
      ...{ purpose: 'other', topic: 'none', followup: { agreed: true, said, date, time }, lives },
    });
};
const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
type Row = {
  id: string;
  state: string;
  reason: string | null;
  due_at: Date;
  purpose: string;
  time_zone: string;
  created_by: string | null;
  agreed_message_id: string;
  text: string;
};
const agreed = (at: LiveAgent) =>
  live.query<Row>(
    at.workspace,
    `select id,state,reason,due_at,purpose,time_zone,created_by,agreed_message_id,text from outreach
     where workflow='agreed' order by created_at,id`,
  );
const states = async (at: LiveAgent) => (await agreed(at)).map(({ state, reason }) => [state, reason]);
const tasks = (at: LiveAgent) =>
  live.query<{ due: Date }>(at.workspace, "select due_at due from tasks where status='scheduled'");
const wall = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(at);
/** The customer asks for a time and says yes to it. */
async function agrees(at: LiveAgent, day = ahead(3), time = '17:00') {
  const said = `Write to me on ${day} at ${time}`;
  names(at, said, day, time);
  await turn(at, said);
  chats(at);
  await turn(at, 'Yes please');
  return { day, time };
}
const messageWith = async (at: LiveAgent, text: string) =>
  (await live.query<{ id: string }>(at.workspace, 'select id from messages where text=$1', [text]))[0].id;

test('PH-AI14 · the agent repeats the day, the date, the time and the zone, and records only after a yes', async () => {
  const at = await open('Agreeing bikes');
  const day = ahead(3);
  const said = `Write to me on ${day} at 17:00`;
  names(at, said, day, '17:00');
  await turn(at, said);
  const weekday = new Date(`${day}T12:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  expect(sent(at)[0]).toContain(weekday);
  expect(sent(at)[0]).toMatch(/17:00 Eastern European (Summer )?Time\. Is that right\?$/);
  expect(await agreed(at)).toEqual([]);
  expect(await tasks(at)).toEqual([]);

  chats(at);
  await turn(at, 'Yes please');
  const [one] = await agreed(at);
  expect(one).toMatchObject({
    ...{ state: 'scheduled', time_zone: 'Africa/Cairo', created_by: null, purpose: said },
    agreed_message_id: await messageWith(at, 'Yes please'),
  });
  expect(wall(one.due_at, 'Africa/Cairo')).toBe(`${day} 17:00`);
  // The model is not asked about a plain yes, and the customer reads the time once more.
  expect(sent(at)[1]).toContain('17:00');
  expect(sent(at)[1]).not.toMatch(/\?/);
  const { conversation } = await live.only(at);
  expect((await conversationConsent(at.owner.id, at.workspace, conversation.id)).current).toMatchObject({
    'sales-followup': { status: 'opt-in', source: 'Customer message' },
    marketing: null,
  });
  expect(await tasks(at)).toEqual([]);

  await asOwner('update outreach set due_at=now() where id=$1', [one.id]);
  await sendOutreach({ workspace_id: at.workspace, subject: one.id } as never);
  await settle(at);
  expect(await states(at)).toEqual([['sent', null]]);
  expect(sent(at)).toHaveLength(3);
});

test('PH-AI14 · it asks for what is missing: the hour, and where the customer lives', async () => {
  const at = await open('Asking bikes');
  // A number from a country with several time zones says nothing about the clock of its owner.
  const abroad = { id: 4711, name: 'Mona Adel', phone_number: '+12025550123' };
  const says = async (text: string) => {
    await at.deliver((await at.says(text, {}, abroad)).event);
    await settle(at);
  };
  const day = ahead(3);
  names(at, `Write to me on ${day}`, day, '');
  await says(`Write to me on ${day}`);
  expect(sent(at)[0]).toMatch(/Which day and which time suit you\?$/);
  names(at, 'At 17:00', '', '17:00');
  await says('At 17:00');
  expect(sent(at)[1]).toMatch(/Which city or country are you in\?/);
  at.service.reply = () =>
    turnOf('Lovely.', {
      ...{ purpose: 'other', topic: 'none', followup: none },
      lives: { place: 'Chicago', zone: 'America/Chicago' },
    });
  await says('I live in Chicago');
  expect(sent(at)[2]).toMatch(/17:00 Central (Standard |Daylight )?Time\. Is that right\?$/);
  expect(await agreed(at)).toEqual([]);
  chats(at);
  await says('ok');
  const [one] = await agreed(at);
  expect(wall(one.due_at, 'America/Chicago')).toBe(`${day} 17:00`);
});

test('PH-AI13 · a customer in another time zone hears from us on their own clock', async () => {
  const at = await open('Distant bikes');
  const day = ahead(4);
  const said = `I am in Toronto, write to me on ${day} at 14:00`;
  names(at, said, day, '14:00', { place: 'Toronto', zone: 'America/Toronto' });
  await turn(at, said);
  expect(sent(at)[0]).toMatch(/14:00 Eastern (Standard |Daylight )?Time/);
  chats(at);
  await turn(at, 'yes');
  const [one] = await agreed(at);
  expect(one.time_zone).toBe('America/Toronto');
  expect(wall(one.due_at, 'America/Toronto')).toBe(`${day} 14:00`);
  const [contact] = await live.query<{ zone: string }>(
    at.workspace,
    "select time_zone zone from contacts where name='Mona Adel'",
  );
  expect(contact.zone).toBe('America/Toronto');
});

test('PH-AI13 · a new time replaces the old one only after a yes, and an answer in between changes nothing', async () => {
  const at = await open('Moving bikes');
  const { day } = await agrees(at);
  chats(at);
  await turn(at, 'Thanks a lot');
  // The customer wrote and got an answer, so the promise stands.
  expect(await states(at)).toEqual([['scheduled', null]]);

  const said = `Better on ${day} at 18:00`;
  names(at, said, day, '18:00');
  await turn(at, said);
  expect((await agreed(at)).map(({ state, due_at }) => [state, wall(due_at, 'Africa/Cairo')])).toEqual([
    ['scheduled', `${day} 17:00`],
  ]);
  chats(at);
  await turn(at, 'Yes');
  const rows = await agreed(at);
  expect(rows.map(({ state }) => state)).toEqual(['stopped', 'scheduled']);
  expect(wall(rows[1].due_at, 'Africa/Cairo')).toBe(`${day} 18:00`);
});

test('PH-AI13 · a no, a request to stop and a payment end it, and nobody writes after that', async () => {
  for (const [name, words, reason] of [
    ['Refusing bikes', 'No thanks', 'refused'],
    ['Leaving bikes', 'Do not write to me again', 'optedOut'],
  ] as const) {
    const at = await open(name);
    await agrees(at);
    chats(at);
    await turn(at, words);
    const [one] = await agreed(at);
    expect([one.state, one.reason]).toEqual(['stopped', reason]);
    expect(await tasks(at)).toEqual([]);
  }
  const at = await open('Paying bikes');
  await agrees(at);
  at.service.reply = () => turnOf('Thank you!', { purpose: 'payment', topic: 'none', paid: true });
  await turn(at, 'I have paid');
  expect(await handovers(at)).toMatchObject([{ reason: 'payment' }]);
  expect(await states(at)).toEqual([['stopped', 'replied']]);
  expect(await tasks(at)).toEqual([]);
});

test('PH-AI13 · a no to the repeated time records nothing', async () => {
  const at = await open('Hesitant bikes');
  const day = ahead(3);
  const said = `Write to me on ${day} at 17:00`;
  names(at, said, day, '17:00');
  await turn(at, said);
  chats(at);
  await turn(at, 'No, that does not suit me');
  expect(await agreed(at)).toEqual([]);
  // The question is over, so a later yes means something else.
  await turn(at, 'Yes');
  expect(await agreed(at)).toEqual([]);
});

test('PH-AI13 · a person who takes over gets the agreed time as a task, never both', async () => {
  const at = await open('Handed bikes');
  await agrees(at);
  await turn(at, 'Can I talk to a person?');
  expect(await handovers(at)).toMatchObject([{ reason: 'asked' }]);
  expect(await states(at)).toEqual([['stopped', 'replied']]);
  const [task] = await tasks(at);
  expect(wall(task.due, 'Africa/Cairo')).toMatch(/17:00$/);
});

test('PH-AI13 · a day after the customer last wrote, WhatsApp takes no plain message, so a colleague gets the task', async () => {
  const at = await open('Patient bikes');
  await agrees(at);
  const [{ id }] = await agreed(at);
  await asOwner(
    "update messages set created_at=created_at-interval '25 hours' where workspace_id=$1 and direction='incoming'",
    [at.workspace],
  );
  await asOwner('update outreach set due_at=now() where id=$1', [id]);
  const before = sent(at).length;
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never);
  await settle(at);
  expect(await states(at)).toEqual([['task', 'noTemplate']]);
  expect(await tasks(at)).toHaveLength(1);
  expect(sent(at)).toHaveLength(before);
});

test('PH-AI13 · nothing automatic runs beside an agreed time', async () => {
  const at = await open('Single bikes');
  await agrees(at);
  const open_ = await live.query<{ workflow: string }>(
    at.workspace,
    "select workflow from outreach where state='scheduled'",
  );
  expect(open_).toEqual([{ workflow: 'agreed' }]);
});

test.describe('the clock', () => {
  const zone = 'Europe/London';
  const offset = (at: Date) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'longOffset' })
      .formatToParts(at)
      .find(({ type }) => type === 'timeZoneName')!.value;
  /** The next day on which the clocks of that zone go forward. */
  const forward = () => {
    for (let day = 1; day < 370; day++) {
      const at = new Date(Date.now() + day * 86_400_000);
      const before = new Date(at.getTime() - 86_400_000);
      if (offset(before) !== 'GMT+01:00' && offset(at) === 'GMT+01:00')
        return [before, at]
          .map((one) => one.toLocaleDateString('sv-SE', { timeZone: zone }))
          .find((one) => offset(new Date(`${one}T00:00Z`)) !== offset(new Date(`${one}T12:00Z`)))!;
    }
    throw new Error('no change of the clocks');
  };
  const clock = { zone, zoneKnown: true, quiet: { from: '00:00', to: '00:00' } };
  const line = (text: string): Line => ({ from: 'customer', text, id: text });
  const read = (said: string, date: string, time: string): TimeRead => ({
    ...{ agreed: true, said, date, time, place: '', zone: '' },
  });
  const asks = (day: string, time: string, quiet = clock.quiet) => {
    const said = `Write to me on ${day} at ${time}`;
    return settleTime(read(said, day, time), [line(said)], null, { ...clock, quiet }, 'en')!;
  };

  test('PH-AI13 · nine stays nine after the clocks change, and an hour that does not exist is asked again', () => {
    const day = forward();
    const next = new Date(Date.parse(`${day}T12:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const proposed = asks(next, '09:00');
    expect(proposed.followup).toMatchObject({ open: 'yes', zone });
    const yes = confirmed(proposed.followup, { id: 'y', said: 'Yes' }, clock, 'en')!;
    expect(yes.record!.at).toMatch(new RegExp(`^${next}T08:00`));
    const skipped = asks(day, '01:30');
    expect(skipped.followup).toMatchObject({ open: 'when', at: null });
    expect(skipped.says).toMatch(/\?$/);
  });

  test('PH-AI13 · an hour in the quiet time is not promised', () => {
    const night = asks(ahead(3), '23:00', { from: '21:00', to: '08:00' });
    expect(night.followup).toMatchObject({ open: 'when', at: null });
    expect(night.says).toContain('08:00');
  });

  test('PH-AI14 · only a plain yes confirms', () => {
    const { followup } = asks(ahead(3), '17:00');
    const says = (said: string) => !!confirmed(followup, { id: 'x', said }, clock, 'en');
    expect(['yes', 'Yes please', 'ok', 'تمام', 'أيوه'].map(says)).toEqual(Array(5).fill(true));
    expect(['yes but at 18:00', 'No', 'Yes, but Friday', 'What does it cost?'].map(says)).toEqual(
      Array(4).fill(false),
    );
  });
});
