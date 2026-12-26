import { expect, test } from '@playwright/test';
import { generateVAPIDKeys } from 'web-push';
import { fakePush } from './fake-push';
import { liveShops, type LiveShop } from './live-shop';
import { mailFolder, withoutLetters } from './mail-folder';
import { asOwner, operator, takesTurns } from './people';
import { en } from '../app/language';
import { countsQuery, countedWith, differences, missingFrom } from '../src/backup-list';
import { watchHealth } from '../src/care';
import { database } from '../src/db';
import { actDevices, deviceAction } from '../src/devices';
import { runJobs } from '../src/jobs';
import { actConsole, consoleAction, readConsole } from '../src/operators';
import { pgTransaction, poolFor } from '../src/postgres';
import { recordService, tellService } from '../src/service-alerts';
import { handlers } from '../src/worker';
import { actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
const { shop, query, colleague } = live;

let push: Awaited<ReturnType<typeof fakePush>>;
let letters: Awaited<ReturnType<typeof mailFolder>>;
test.beforeAll(async () => {
  letters = await mailFolder();
  push = await fakePush();
  const keys = generateVAPIDKeys();
  process.env.CRM_VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.CRM_VAPID_PRIVATE_KEY = keys.privateKey;
});
test.afterAll(async () => {
  delete process.env.CRM_VAPID_PUBLIC_KEY;
  delete process.env.CRM_VAPID_PRIVATE_KEY;
  await push.close();
});
// One chosen operator would silence the operators of every later test.
test.afterEach(() => asOwner('update operators set takes_alerts=false where takes_alerts'));

let clock = Date.now() + 200 * 86_400_000;
const look = () => watchHealth((clock += 600_000));
const work = async (at: { workspace: string }) => {
  for (let round = 0; round < 6; round++) {
    await query(
      at.workspace,
      "update jobs set run_at=now() where failed_at is null and (kind='health.tell' or kind like 'push.%')",
    );
    await runJobs(handlers, 64);
  }
  expect(
    await query(
      at.workspace,
      "select kind,last_error from jobs where attempts>0 and (kind='health.tell' or kind like 'push.%')",
    ),
  ).toEqual([]);
};
async function phoneOf({ id }: { id: string }, name: string, more: object[] = []) {
  const session = crypto.randomUUID();
  await asOwner(
    `insert into session (id,token,"userId","expiresAt","createdAt","updatedAt")
     values ($1,$1,$2,now()+interval '12 hours',now(),now())`,
    [session, id],
  );
  const address = push.phone(name);
  for (const data of [{ action: 'on', address, locale: 'en' }, ...more])
    await actDevices(
      { id, sessionId: session },
      { place: null, agent: 'A test phone' },
      deviceAction.parse(data),
    );
}
const alerts = (at: LiveShop, contact: string | null, lateFollowups: number | null = 20, by = at.owner) =>
  actWorkspace(by, at.workspace, { action: 'alerts', contact, lateFollowups });
const purposes = async (who: { email: string }, about?: string) =>
  (await letters(who.email))
    .filter(({ subject }) => !about || subject.includes(about))
    .map(({ purpose }) => purpose)
    .sort();
const cut = (at: LiveShop) => query(at.workspace, "update channels set state='attention'");
const mend = (at: LiveShop) => query(at.workspace, "update channels set state='connected'");

test('PH-H6a · one named person hears of trouble by email and phone, and once more when it is over', async () => {
  const at = await shop('Named bicycles');
  const lead = await colleague(at, 'Alert lead', 'manager');
  await phoneOf(lead, 'lead phone');
  await phoneOf(at.owner, 'named owner phone');
  await alerts(at, lead.id);
  await cut(at);
  await look();
  await look();
  await work(at);
  expect(await purposes(lead)).toEqual(['needs-attention']);
  expect(await purposes(at.owner)).toEqual([]);
  expect(push.on('lead phone')).toMatchObject([
    { title: 'Named bicycles', body: en.trouble_channel, url: `/today?workspace=${at.workspace}` },
  ]);
  expect(push.on('named owner phone')).toEqual([]);
  // The letter says what it means, what to do and who has it.
  const [{ text }] = await letters(lead.email);
  expect(text).toContain('New messages may not arrive until it is connected again.');
  expect(text).toContain('This is with you');
  // Everyone who leads the business sees who has it.
  for (const who of [lead, at.owner])
    expect((await readWorkspace(who.id, at.workspace)).care).toMatchObject({
      troubles: ['channel'],
      alerts: { contact: lead.id, people: [{ id: lead.id, name: 'Alert lead' }] },
    });

  await mend(at);
  await look();
  await work(at);
  expect(await purposes(lead)).toEqual(['attention-over', 'needs-attention']);
  expect(push.on('lead phone')[1]).toMatchObject({ body: `Over: ${en.trouble_channel}` });
  expect(await purposes(at.owner)).toEqual([]);

  // It comes and goes all day long. Nobody hears that again.
  for (let round = 0; round < 3; round++) {
    await cut(at);
    await look();
    await mend(at);
    await look();
  }
  await work(at);
  expect(await purposes(lead)).toEqual(['attention-over', 'needs-attention']);
  expect(push.on('lead phone')).toHaveLength(2);
  // One that came back and stays is told after a day, although it was quiet at first.
  await cut(at);
  await look();
  await query(at.workspace, "update health_alerts set told_at=now()-interval '25 hours'");
  await look();
  await work(at);
  expect(await purposes(lead)).toEqual(['attention-over', 'needs-attention', 'needs-attention']);
  expect(await query(at.workspace, "select 1 from tenant_audit where action='health.told'")).toHaveLength(2);
});

test('PH-H6a · only an owner names the person, and the owners take over when that person leaves', async () => {
  const [at, other] = [await shop('Language school'), await shop('Other school')];
  const lead = await colleague(at, 'Leaving lead', 'manager');
  const agent = await colleague(at, 'School agent');
  await expect(alerts(at, lead.id, 20, lead)).rejects.toMatchObject({ status: 403 });
  await expect(alerts(at, agent.id)).rejects.toMatchObject({ status: 422, code: 'alertsNobody' });
  await expect(alerts(at, other.owner.id)).rejects.toMatchObject({ status: 422 });
  await alerts(at, lead.id, 7);
  await alerts(at, lead.id, 7);
  expect(
    await query(at.workspace, "select detail from tenant_audit where action='workspace.alerts'"),
  ).toHaveLength(1);
  expect((await readWorkspace(agent.id, at.workspace)).care?.alerts ?? null).toBeNull();

  await asOwner('update memberships set revoked_at=now() where workspace_id=$1 and user_id=$2', [
    at.workspace,
    lead.id,
  ]);
  expect((await readWorkspace(at.owner.id, at.workspace)).care!.alerts!.people).toMatchObject([
    { id: at.owner.id },
  ]);
  await cut(at);
  await look();
  await work(at);
  expect(await purposes(at.owner)).toEqual(['needs-attention']);
  expect(await purposes(lead)).toEqual([]);
});

test('PH-H6a · follow-ups that pile up and notices that stopped each raise an alert, and end', async () => {
  const at = await shop('Piled bicycles');
  await at.deliver((await at.says('Is the red one still there?')).event);
  await alerts(at, null, 2);
  const { conversation } = await live.only(at);
  const { id: opportunity } = (await actWorkspace(at.owner, at.workspace, {
    action: 'opportunity',
    conversation: conversation.id,
    name: 'Red bicycle',
  })) as { id: string };
  const late = (count: number) =>
    query(
      at.workspace,
      `insert into tasks (id,workspace_id,opportunity_id,note,due_at,status)
       select gen_random_uuid(),$1,$2,'Call back',now()-interval '2 days','scheduled' from generate_series(1,$3::int)`,
      [at.workspace, opportunity, count],
    );
  const troubles = async () => {
    await look();
    return (await readWorkspace(at.owner.id, at.workspace)).care!.troubles;
  };
  await late(1);
  expect(await troubles()).not.toContain('late');
  await late(1);
  expect(await troubles()).toContain('late');
  await alerts(at, null, null);
  expect(await troubles()).not.toContain('late');

  // Three messages were only found by reading the chats again, over half an hour.
  await asOwner(`update chatwoot_events set received_at=now()-interval '3 hours' where workspace_id=$1`, [
    at.workspace,
  ]);
  const found = (minutes: number, name = 'message_recovered') =>
    asOwner(
      `insert into chatwoot_events select (jsonb_populate_record(e,jsonb_build_object('event_name',$2::text,
         'body_sha256',md5(random()::text)||md5(random()::text),
         'message_id',floor(random()*1e9),'received_at',now()-make_interval(mins=>$3)))).*
       from chatwoot_events e where e.workspace_id=$1 and e.message_type='incoming' limit 1`,
      [at.workspace, name, minutes],
    );
  await found(5);
  await found(6);
  await found(7);
  // One catch-up after a pause brings many at once, which is no sign of trouble.
  expect(await troubles()).not.toContain('notices');
  await found(40);
  expect(await troubles()).toContain('notices');
  // The shop is quiet for two hours. That repairs nothing, so nobody hears that it is over.
  const pass = (hours: number) =>
    asOwner(
      `update chatwoot_events set received_at=received_at-make_interval(hours=>$2) where workspace_id=$1`,
      [at.workspace, hours],
    );
  await pass(2);
  expect(await troubles()).toContain('notices');
  await found(0, 'message_created');
  expect(await troubles()).not.toContain('notices');
});

test('PH-H6a · replies that failed are not over because nobody wrote since, only once one leaves', async () => {
  const at = await shop('Failing bicycles');
  await at.deliver((await at.says('Hello')).event);
  const { conversation } = await live.only(at);
  const troubles = async () => {
    await look();
    return (await readWorkspace(at.owner.id, at.workspace)).care!.troubles;
  };
  const sent = (state: string, minutes: number, count: number) =>
    asOwner(
      `insert into messages (workspace_id,id,conversation_id,direction,text,state,attempted_at)
       select $1,gen_random_uuid(),$2,'outgoing','Reply',$3,now()-make_interval(mins=>$4) from generate_series(1,$5::int)`,
      [at.workspace, conversation.id, state, minutes, count],
    );
  await sent('failed', 5, 3);
  expect(await troubles()).toContain('sending');
  await asOwner(
    "update messages set attempted_at=attempted_at-interval '3 hours' where workspace_id=$1 and state='failed'",
    [at.workspace],
  );
  expect(await troubles()).toContain('sending');
  await sent('sent', 0, 1);
  expect(await troubles()).not.toContain('sending');
});

test('PH-H6a · late work is with whoever runs the service, and the letter does not hand it to the business', async () => {
  const at = await shop('Slow bicycles');
  await asOwner(
    `insert into jobs (workspace_id,kind,subject,run_at,failed_at) values ($1,'test.none','x',now(),now())`,
    [at.workspace],
  );
  await look();
  await work(at);
  const [letter] = await letters(at.owner.email);
  expect(letter.subject).toContain('Background work is late');
  expect(letter.text).toContain('We are looking into it');
  expect(letter.text).not.toContain('This is with you');
});

test('PH-H6a · a second break on the same day is told as well when it lasts an hour', async () => {
  const at = await shop('Twice cut');
  await cut(at);
  await look();
  await work(at);
  await mend(at);
  await look();
  await work(at);
  await cut(at);
  await look();
  await work(at);
  expect(await purposes(at.owner)).toEqual(['attention-over', 'needs-attention']);
  await query(
    at.workspace,
    "update health_alerts set opened_at=now()-interval '61 minutes',told_at=now()-interval '3 hours'",
  );
  await look();
  await look();
  await work(at);
  expect(await purposes(at.owner)).toEqual(['attention-over', 'needs-attention', 'needs-attention']);
});

test('PH-H6a · a letter that cannot leave holds up no other, and comes later once', async () => {
  const staff = await operator('Unreachable operator');
  const at = await shop('Lost letter');
  await phoneOf(at.owner, 'letter phone');
  const tell = async () => {
    await query(at.workspace, "update jobs set run_at=now() where kind='health.tell'");
    await runJobs({ 'health.tell': handlers['health.tell'] }, 64);
  };
  await cut(at);
  await look();
  await withoutLetters(staff.email, tell);
  expect(await purposes(at.owner)).toEqual(['needs-attention']);
  expect(await query(at.workspace, "select 1 from jobs where kind='health.tell'")).toHaveLength(1);
  await tell();
  expect(await purposes(at.owner)).toEqual(['needs-attention']);
  expect(await purposes(staff, 'Lost letter')).toEqual(['client-trouble']);
  await work(at);
  expect(push.on('letter phone')).toHaveLength(1);
  // The worker stopped in the middle of a first try. The next one still rings and still knows whom to tell the end.
  await mend(at);
  await look();
  await query(at.workspace, "update jobs set attempts=1 where kind='health.tell'");
  await work(at);
  expect(push.on('letter phone')).toHaveLength(2);
  expect(await purposes(at.owner)).toEqual(['attention-over', 'needs-attention']);
});

test('PH-H6a · the service has one named person too, and one fault in many businesses makes one letter', async () => {
  const [chosen, spare] = [await operator('Chosen operator'), await operator('Spare operator')];
  const outsider = (await shop('Outside shop')).owner;
  const name = (person: string | null) => consoleAction.parse({ action: 'alert-operator', person });
  await expect(actConsole(outsider, name(chosen.id))).rejects.toMatchObject({ status: 403 });
  await expect(actConsole(chosen, name(outsider.id))).rejects.toMatchObject({ status: 404 });
  await actConsole(spare, name(chosen.id));
  expect((await readConsole(spare.id)).people).toContainEqual({
    id: chosen.id,
    name: 'Chosen operator',
    takes_alerts: true,
  });
  // Two people choose at the same moment. One choice wins, and nobody sees a failure.
  await Promise.all([actConsole(chosen, name(spare.id)), actConsole(spare, name(chosen.id))]);
  expect((await readConsole(spare.id)).people.filter(({ takes_alerts }) => takes_alerts)).toHaveLength(1);
  await actConsole(spare, name(chosen.id));
  const many = [];
  for (const place of ['Fault A', 'Fault B', 'Fault C', 'Fault D', 'Fault E']) many.push(await shop(place));
  for (const at of many) await cut(at);
  await look();
  for (const at of many) await work(at);
  const told = (await letters(chosen.email)).filter(({ subject }) => subject.includes('Fault'));
  expect(told).toHaveLength(1);
  for (const place of ['Fault A', 'Fault B', 'Fault C', 'Fault D', 'Fault E'])
    expect(told[0].text).toContain(place);
  expect(await letters(spare.email)).toEqual([]);
  // Each business still hears only about itself.
  for (const [index, at] of many.entries()) {
    const own = await letters(at.owner.email);
    expect(own).toHaveLength(1);
    expect(own[0].text).not.toContain(index ? 'Fault A' : 'Fault B');
  }
  for (const at of many) await mend(at);
  await look();
  for (const at of many) await work(at);
  expect(
    (await letters(chosen.email)).filter(({ purpose }) => purpose === 'client-trouble-over'),
  ).toHaveLength(1);
});

/** What the keeper has: the owner of the database. */
const keeperDb = () => ({
  query: ((sql: string, args?: unknown[]) => asOwner(sql, args)) as never,
});

test('PH-H6b · a failed backup is told to the named person, shown with its reason, and ends', async () => {
  const [chosen, spare] = [await operator('Backup operator'), await operator('Resting operator')];
  await actConsole(chosen, consoleAction.parse({ action: 'alert-operator', person: chosen.id }));
  await phoneOf(chosen, 'backup phone');
  const where = { fallback: 'fallback@example.test', origin: 'https://crm.example.test' };
  const told = await tellService(
    keeperDb(),
    { problems: ['backup-failed'], ended: [], details: { 'backup-failed': 'The storage is full' } },
    where,
  );
  expect(told).toMatchObject({ mails: 1, phones: 1, who: 'Backup operator' });
  const [letter] = await letters(chosen.email);
  expect(letter.text).toContain('Read the log of the keeper');
  expect(letter.text).toContain('Backup operator');
  expect(await letters(spare.email)).toEqual([]);
  expect(push.on('backup phone')).toMatchObject([{ url: '/operator' }]);
  const service = async () => (await readConsole(spare.id)).service;
  expect(await service()).toMatchObject([
    { code: 'backup-failed', told_to: 'Backup operator', detail: 'The storage is full' },
  ]);
  // Later rounds keep the list right without telling anybody again.
  await recordService(keeperDb(), ['backup-failed']);
  expect(await service()).toMatchObject([{ told_to: 'Backup operator' }]);
  await tellService(keeperDb(), { problems: [], ended: ['backup-failed'] }, where);
  expect(await service()).toEqual([]);
  expect((await letters(chosen.email)).at(-1)!.text + (await letters(chosen.email))[0].text).toContain(
    'Working again: the nightly backup.',
  );

  // With the database gone the address in the settings still hears.
  const gone = { query: () => Promise.reject(new Error('gone')) } as never;
  expect(await tellService(gone, { problems: ['worker'], ended: [] }, where)).toMatchObject({
    mails: 1,
    who: 'fallback@example.test',
  });
  expect(await letters('fallback@example.test')).toHaveLength(1);

  // Nobody was reached although mail is set up, so the keeper must say it again in its next round.
  const lost = await withoutLetters('', () => tellService(gone, { problems: ['worker'], ended: [] }, where));
  expect(lost).toMatchObject({ lost: true });
});

test('PH-H6b · the console says when copies arrived outside, or that they are off', async () => {
  const staff = await operator('Copies operator');
  const names = ['backup', 'backup-here', 'backup-seen', 'restore'];
  await asOwner('delete from worker_beats where name=any($1)', [names]);
  expect((await readConsole(staff.id)).copies).toEqual({
    outside_at: null,
    here_at: null,
    seen_at: null,
    restored_at: null,
  });
  await asOwner('insert into worker_beats (name,beat_at) select unnest($1::text[]),now()', [names]);
  expect(Object.values((await readConsole(staff.id)).copies).every(Boolean)).toBe(true);
  await asOwner('delete from worker_beats where name=any($1)', [names]);
});

test('PH-H6b · a copy with other numbers, or with a file missing, is not taken for a good one', async () => {
  const listed = { messages: 20, orders: 3, payments: 2 };
  expect(differences(listed, { ...listed })).toEqual([]);
  expect(differences(listed, { ...listed, messages: 19 })).toEqual([
    'messages: 20 in the list, 19 came back',
  ]);
  expect(differences({}, { messages: 1 })).toHaveLength(1);
  expect(differences(listed, { messages: 20, orders: 3 })).toHaveLength(1);
  const files = [
    { name: 'crm.dump', bytes: 100 },
    { name: 'chat.dump', bytes: 50 },
  ];
  expect(
    missingFrom(
      { files },
      files.map(({ name, bytes }) => ({ Name: name, Size: bytes })),
    ),
  ).toEqual([]);
  expect(missingFrom({ files }, [{ Name: 'crm.dump', Size: 99 }])).toEqual(['crm.dump', 'chat.dump']);

  const at = await shop('Counted bicycles');
  await at.deliver((await at.says('One')).event);
  const { rows } = await asOwner(countsQuery('crm.dump'));
  const counts = JSON.parse((rows[0] as { counts: string }).counts);
  expect(Object.keys(counts).sort()).toEqual([
    'conversations',
    'customers',
    'messages',
    'orders',
    'payments',
    'payments by hand',
    'refunds',
  ]);
  expect(counts.messages).toBeGreaterThan(0);
});

test('PH-H6b · the numbers are taken from the same moment as the dump, whatever arrives meanwhile', async () => {
  test.skip(!process.env.CRM_TEST_OWNER_URL, 'only PostgreSQL shares one view between two connections');
  await database();
  const at = await shop('Busy bicycles');
  await at.deliver((await at.says('Before')).event);
  const [counting, dumping] = [1, 2].map(() => poolFor(process.env.CRM_TEST_OWNER_URL!, 1));
  try {
    let seen = {};
    const listed = await pgTransaction(counting, (tx) =>
      countedWith(tx, 'crm.dump', async (snapshot) => {
        await at.deliver((await at.says('While the dump runs')).event);
        seen = await pgTransaction(dumping, async (other) => {
          await other.exec('set transaction isolation level repeatable read, read only');
          await other.exec(`set transaction snapshot '${snapshot}'`);
          return JSON.parse((await other.query<{ counts: string }>(countsQuery('crm.dump'))).rows[0].counts);
        });
      }),
    );
    expect(differences(listed, seen)).toEqual([]);
    const after = JSON.parse(((await asOwner(countsQuery('crm.dump'))).rows[0] as { counts: string }).counts);
    expect(differences(listed, after).join()).toContain('messages');
  } finally {
    await Promise.all([counting.end(), dumping.end()]);
  }
});
