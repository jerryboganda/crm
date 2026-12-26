import { expect, test } from '@playwright/test';
import { act, sales, sell, shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { answerAction, approvedAnswers } from '../src/ai/answers';
import { agentTests } from '../src/ai/agent-tests';
import { agentProfile } from '../src/ai/profile';
import { agentTopics, readExamples, topicAction } from '../src/ai/topics';
import { aiSettings } from '../src/ai/settings';
import { readReviews, reviewFilters } from '../src/ai/reviews';
import { approvedLinks, linkAction } from '../src/approved-links';
import { listAttachments } from '../src/attachments';
import { actCase, caseAction, caseCategories, caseFilters, readCases } from '../src/cases';
import { type Broadcasts, broadcasts } from '../src/broadcasts';
import { labelAction, labels } from '../src/labels';
import { readCosts } from '../src/charges/costs';
import { readAttendance, readTeamAttendance } from '../src/attendance';
import { conversationConsent } from '../src/consent';
import { digestFor } from '../src/digest';
import { actExports, buildExport, exportAction, openExport } from '../src/exports';
import { inboxFilters, listInbox } from '../src/inbox';
import { openIssue } from '../src/issues';
import { runJobs } from '../src/jobs';
import { imageLibrary } from '../src/library';
import { scoped } from '../src/db';
import { listOffers } from '../src/offers';
import {
  historyFilters,
  outreachHistory,
  outreachSettings,
  type OutreachSettings,
} from '../src/outreach-settings';
import { listMatches, readMatches } from '../src/merges';
import { listContacts, readContact, readConversation } from '../src/records';
import { readRepairs } from '../src/repair';
import { campaignNames, campaignReport } from '../src/reports/campaigns';
import { reportFilters } from '../src/reports/filters';
import { lossReport } from '../src/reports/losses';
import { overview } from '../src/reports/overview';
import { stalledReport } from '../src/reports/stalled';
import { measureNames, recordFilters, reportRecords } from '../src/reports/records';
import {
  listFilters,
  personSummary,
  resultFilters,
  resultRecords,
  summaryFilters,
  teamResults,
} from '../src/reports/results';
import { readSaved, savedFilters } from '../src/reports/saved';
import { actSpend, readRates, spendAction, type SpendPreview } from '../src/reports/spend';
import { savedViews } from '../src/saved-views';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const denied = { status: 403 };
const missing = { status: 404 };
const today = () => new Date().toISOString().slice(0, 10);
const filters = (query: Record<string, string> = {}) => reportFilters(new URLSearchParams(query));

/**
 * Two teams that do not know each other. Every chat has a customer named after it: one that lies in the team, one that
 * a rep holds on a channel without a team, one that waits in the team, and three that belong to neither supervisor.
 */
async function twoTeams() {
  const [owner, north, south, nick, sara, nobody] = await Promise.all(
    ['Olive Owner', 'Nora North', 'Sami South', 'Nick Rep', 'Sara Rep', 'Otto Other'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop');
  for (const lead of [north, south]) await business.join(lead, 'manager');
  for (const rep of [nick, sara, nobody]) await business.join(rep, 'agent');
  const team = async (name: string, members: User[]) =>
    (await act(owner, business.id, { action: 'team', name, members: members.map(({ id }) => id) }))
      .id as string;
  const teams = { north: await team('North', [north, nick]), south: await team('South', [south, sara]) };
  for (const lead of [north, south])
    await act(owner, business.id, { action: 'member', member: lead.id, scope: 'teams' });
  await asOwner('update workspaces set auto_assign=false where id=$1', [business.id]);
  const chat = async (name: string, { by, team }: { by?: User; team?: string } = {}) => {
    const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
    await asOwner('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
      business.id,
      contact,
      name,
    ]);
    await asOwner(
      `insert into conversations (workspace_id,id,contact_id,channel,assignee,team_id,assigned_at)
       values ($1,$2,$3,'Demo inbox',$4,$5,case when $4::text is not null then now()-interval '1 hour' end)`,
      [business.id, conversation, contact, by?.id ?? null, team ?? null],
    );
    await asOwner(
      `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming',$3)`,
      [business.id, conversation, `Hello from ${name}`],
    );
    return { contact, conversation };
  };
  const chats = {
    northTeam: await chat('Lies in North', { by: nick, team: teams.north }),
    northRep: await chat('Held by Nick', { by: nick }),
    northWaits: await chat('Waits in North', { team: teams.north }),
    southTeam: await chat('Lies in South', { by: sara, team: teams.south }),
    southRep: await chat('Held by Sara', { by: sara }),
    southWaits: await chat('Waits in South', { team: teams.south }),
    elsewhere: await chat('Held by Otto', { by: nobody }),
    /** Nick has this one, and it is South's. */
    lent: await chat('Lent to South', { by: nick, team: teams.south }),
  };
  await act(owner, business.id, { action: 'assign', conversation: business.conversation, member: owner.id });
  const [item] = (await readWorkspace(owner.id, business.id)).products!;
  /** A sale in this chat, recorded by hand and either confirmed or still waiting. */
  const sold = async (conversation: string, by: User, reference: string, confirm = true) => {
    const { id: deal } = await act(by, business.id, { action: 'opportunity', conversation, name: reference });
    const quote = await act(by, business.id, { action: 'quote', opportunity: deal, product: item.id });
    await asOwner("update orders set sent_at=now()-interval '1 minute' where ref=$1", [quote.ref]);
    const { id: payment } = (await sell(by, business.id, {
      action: 'record-payment',
      ref: quote.ref,
      method: 'cash',
      reference,
      paidAt: new Date().toISOString(),
    })) as { id: string };
    if (confirm) await sell(owner, business.id, { action: 'review-payment', payment, approve: true });
    return { deal: deal as string, ref: quote.ref as string, payment, item };
  };
  return { ...business, north, south, nick, sara, nobody, teams, chats, chat, sold };
}
const northern = ['Held by Nick', 'Lies in North', 'Waits in North'];
const southern = ['Held by Sara', 'Lent to South', 'Lies in South', 'Waits in South'];

test('PH-W3 · each supervisor reads the chats of their own team, and those their reps hold without one', async () => {
  const { id, owner, north, south, nick, teams, chats, chat } = await twoTeams();
  const open = await chat('Waits for anyone');
  const names = async (user: User) =>
    (await listInbox(user.id, id, inboxFilters(new URLSearchParams()))).rows.map(({ name }) => name).sort();
  expect(await names(north)).toEqual([...northern, 'Waits for anyone'].sort());
  expect(await names(south)).toEqual([...southern, 'Waits for anyone'].sort());
  expect(await names(owner)).toHaveLength(10);
  const people = async (user: User) =>
    (await listContacts(user.id, id, {})).rows.map(({ name }) => name).sort();
  expect(await people(north)).toEqual(await names(north));

  for (const [lead, mine, theirs] of [
    [
      north,
      [chats.northTeam, chats.northRep, chats.northWaits, open],
      [chats.southTeam, chats.southRep, chats.lent],
    ],
    [
      south,
      [chats.southTeam, chats.southRep, chats.lent, open],
      [chats.northTeam, chats.northRep, chats.northWaits],
    ],
  ] as const) {
    for (const { conversation, contact } of mine) {
      await readConversation(lead.id, id, conversation);
      await readContact(lead.id, id, contact);
    }
    for (const { conversation, contact } of [...theirs, chats.elsewhere]) {
      await expect(readConversation(lead.id, id, conversation)).rejects.toMatchObject(missing);
      await expect(readContact(lead.id, id, contact)).rejects.toMatchObject(missing);
      for (const data of [
        { action: 'opportunity', conversation, name: 'Not theirs' },
        { action: 'take', conversation },
        { action: 'priority', conversation, priority: 'high' },
        { action: 'reply', conversation, text: 'Hi', lastMessage: null, request: crypto.randomUUID() },
        {
          action: 'reply',
          conversation,
          text: 'Hi',
          lastMessage: null,
          request: crypto.randomUUID(),
          private: true,
        },
      ])
        await expect(act(lead, id, data), data.action).rejects.toMatchObject({ status: /404|409/ });
    }
  }
  // A person who joins the team brings the chats they hold with them, and takes them along when they leave.
  await act(owner, id, { action: 'member', member: nick.id, teams: [teams.south] });
  expect(await names(south)).toEqual([...southern, 'Held by Nick', 'Waits for anyone'].sort());
  expect(await names(north)).toEqual(['Lies in North', 'Waits for anyone', 'Waits in North']);
});

test('PH-W3 · a supervisor sees and changes only the staff and teams they lead', async () => {
  const { id, owner, north, south, nick, sara, teams, join } = await twoTeams();
  const books = await person('Bea Books');
  await join(books, 'finance');
  const seen = async (user: User) => {
    const { staff, teams, colleagues } = await readWorkspace(user.id, id);
    return {
      staff: staff!.map(({ name }) => name),
      teams: teams!.map(({ name }) => name),
      colleagues: colleagues!.map(({ name }) => name),
      filter: (await sales(user, id)).people.map(({ name }) => name),
    };
  };
  const [ours, theirs] = [
    ['Nick Rep', 'Nora North'],
    ['Sami South', 'Sara Rep'],
  ];
  expect(await seen(north)).toEqual({ staff: ours, teams: ['North'], colleagues: ours, filter: ours });
  expect(await seen(south)).toEqual({ staff: theirs, teams: ['South'], colleagues: theirs, filter: theirs });
  expect((await seen(owner)).staff).toHaveLength(7);

  const speaks = (who: User, member: User) =>
    act(who, id, { action: 'languages', member: member.id, languages: ['en'] });
  await speaks(north, nick);
  await expect(speaks(north, sara)).rejects.toMatchObject(missing);
  await expect(speaks(south, nick)).rejects.toMatchObject(missing);
  for (const data of [
    { action: 'team', team: teams.north, name: 'North', members: [north.id, nick.id, sara.id] },
    { action: 'member', member: nick.id, role: 'manager' },
    { action: 'member', member: north.id, scope: 'workspace' },
    { action: 'archive-team', team: teams.south },
  ])
    await expect(act(north, id, data), data.action).rejects.toMatchObject(denied);
});

test('PH-W3 · a supervisor sees the hours of their own team, and approves corrections only there', async () => {
  const { id, owner, north, south, nick, sara, nobody, join } = await twoTeams();
  const whole = await person('Wanda Whole');
  await join(whole, 'manager');
  const policy = { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 };
  await act(owner, id, { action: 'attendance-policy', policy });
  const asked: Record<string, string> = {};
  for (const [name, rep] of Object.entries({ nick, sara, nobody })) {
    await act(rep, id, { action: 'start-shift' });
    const { id: shift } = await act(rep, id, { action: 'end-shift' });
    const [{ shifts }] = (await readAttendance(rep.id, id, {})).rows;
    const { startedAt, endedAt } = shifts[0].summary;
    const correction = {
      action: 'ask-correction',
      shift,
      startedAt: new Date(Date.parse(startedAt) - 3_600_000).toISOString(),
      endedAt,
      breaks: [],
      reason: `An hour earlier, says ${name}`,
    };
    asked[name] = (await act(rep, id, correction)).id;
  }
  const waits = async (user: User) => ({
    count: (await readWorkspace(user.id, id)).attendance!.toDecide,
    people: (await readTeamAttendance(user.id, id, {})).corrections.map(({ person }) => person),
  });
  expect(await waits(north)).toEqual({ count: 1, people: ['Nick Rep'] });
  expect(await waits(south)).toEqual({ count: 1, people: ['Sara Rep'] });
  for (const lead of [owner, whole]) expect((await waits(lead)).count).toBe(3);
  expect((await readTeamAttendance(north.id, id, {})).people.map(({ name }) => name)).toEqual([
    'Nick Rep',
    'Nora North',
  ]);
  await readAttendance(north.id, id, { person: nick.id });
  await expect(readAttendance(north.id, id, { person: sara.id })).rejects.toMatchObject(missing);
  await expect(readAttendance(nick.id, id, { person: north.id })).rejects.toMatchObject(missing);

  const decide = (who: User, correction: string, approve = true) =>
    act(who, id, { action: 'decide-correction', correction, approve, reason: 'Seen at the counter' });
  await expect(decide(north, asked.sara)).rejects.toMatchObject(missing);
  await expect(decide(north, asked.nobody)).rejects.toMatchObject(missing);
  await expect(decide(nick, asked.nick)).rejects.toMatchObject(denied);
  await decide(north, asked.nick);
  await decide(south, asked.sara, false);
  await decide(whole, asked.nobody);
  const [{ shifts }] = (await readAttendance(owner.id, id, { person: nick.id })).rows;
  expect(shifts[0].corrections).toMatchObject([
    { state: 'approved', decider: 'Nora North', decision_reason: 'Seen at the counter' },
  ]);
  const { before, after } = shifts[0].corrections[0];
  expect(Date.parse(before.startedAt) - Date.parse(after.startedAt)).toBe(3_600_000);
  expect(shifts[0].summary.startedAt).toBe(after.startedAt);
});

test('PH-W3 · assigning stays inside the supervisor’s teams', async () => {
  const { id, owner, north, south, nick, sara, teams, chats, chat } = await twoTeams();
  const outside = { status: 403, code: 'outsideTeams' };
  const give = (who: User, conversation: string, data: object) =>
    act(who, id, { action: 'assign', conversation, note: 'Better placed to help', ...data });
  const { conversation: mine } = chats.northTeam;
  await expect(give(north, mine, { member: sara.id })).rejects.toMatchObject(outside);
  await expect(give(north, mine, { member: owner.id })).rejects.toMatchObject(outside);
  await expect(give(north, mine, { member: nick.id, team: teams.south })).rejects.toMatchObject(outside);
  await expect(give(north, mine, { member: nick.id, team: null })).rejects.toMatchObject(outside);
  await expect(give(north, chats.southTeam.conversation, { member: nick.id })).rejects.toMatchObject(missing);
  await expect(give(north, chats.elsewhere.conversation, { member: nick.id })).rejects.toMatchObject({
    status: 409,
    code: 'alreadyTaken',
  });

  // Somebody from elsewhere who already has a chat of this team may keep it. That is not assigning.
  const { conversation: lent } = chats.lent;
  await give(south, lent, { member: nick.id, owner: nick.id, team: teams.south, note: 'He knows this one.' });
  await give(south, lent, { member: sara.id });
  await expect(give(south, lent, { member: nick.id })).rejects.toMatchObject(outside);

  // Within the team everything works: to a colleague, to oneself, back to the team's queue, and into the team.
  await give(north, mine, { member: north.id });
  await give(north, mine, { member: null });
  await give(north, mine, { member: nick.id });
  await give(north, chats.northRep.conversation, { member: north.id, team: teams.north });
  const open = await chat('Waits for anyone');
  await give(north, open.conversation, { member: nick.id });
  await expect(give(south, open.conversation, { member: sara.id })).rejects.toMatchObject({ status: 409 });
  // A chat nobody's team holds would fall out of the supervisor's hands into everyone's queue. That is allowed.
  await give(north, open.conversation, { member: null });
  await give(owner, mine, { member: sara.id, team: teams.south });
  await readConversation(south.id, id, mine);
  await expect(readConversation(north.id, id, mine)).rejects.toMatchObject(missing);

  // Tasks follow the same rule, and a mention never points at a closed door.
  const { id: deal } = await act(south, id, {
    action: 'opportunity',
    conversation: chats.southRep.conversation,
    name: 'Tandem',
  });
  const task = { action: 'followup', opportunity: deal, due: '2040-01-01T10:00:00Z', note: 'Call' };
  await act(south, id, { ...task, assignedTo: sara.id });
  await expect(act(south, id, { ...task, assignedTo: north.id })).rejects.toMatchObject(missing);
  const note = (people: User[]) => ({
    action: 'reply',
    conversation: chats.southRep.conversation,
    text: 'Please look',
    private: true,
    mentions: people.map(({ id }) => id),
    request: crypto.randomUUID(),
  });
  const latest = async () => (await readConversation(owner.id, id, chats.southRep.conversation)).latest;
  await expect(act(sara, id, { ...note([north]), lastMessage: await latest() })).rejects.toMatchObject({
    code: 'cannotOpen',
  });
  await act(sara, id, { ...note([south, owner]), lastMessage: await latest() });
  expect((await readWorkspace(south.id, id)).notices!.map(({ kind }) => kind)).toContain('mention');
});

test('PH-W3 · a task never stays with somebody who can no longer open its chat', async () => {
  const { id, owner, north, south, nick, teams, chats, chat } = await twoTeams();
  const plan = async (by: User, conversation: string, assignedTo?: User) => {
    const { id: deal } = await act(by, id, { action: 'opportunity', conversation, name: 'Tandem' });
    const { id: task } = await act(by, id, {
      action: 'followup',
      opportunity: deal,
      due: '2040-01-01T10:00:00Z',
      note: 'Call',
      ...(assignedTo && { assignedTo: assignedTo.id }),
    });
    return async () =>
      (
        await scoped('', id, (tx) =>
          tx.query<{ owner_id: string }>('select owner_id from tasks where id=$1', [task]),
        )
      ).rows[0].owner_id;
  };
  // Somebody who could never open the chat is not given a task in it.
  await expect(plan(owner, chats.northTeam.conversation, south)).rejects.toMatchObject({
    status: 409,
    code: 'cannotOpen',
  });
  const [open, moved] = [await chat('Waits too', { team: teams.north }), chats.northWaits.conversation];
  const [waits, held, idle] = [
    await plan(north, moved),
    await plan(north, chats.northTeam.conversation),
    await plan(north, open.conversation),
  ];
  // To another team, with nobody named: whoever decided it can open it and takes the task.
  await act(owner, id, {
    action: 'assign',
    conversation: moved,
    member: null,
    team: teams.south,
    note: 'Better placed to help',
  });
  expect(await waits()).toBe(owner.id);
  // A supervisor's reach shrinks: the holder of the chat goes on with it.
  await act(owner, id, { action: 'team', team: teams.north, name: 'North', members: [nick.id] });
  expect([await held(), await idle()]).toEqual([nick.id, owner.id]);

  await act(owner, id, { action: 'member', member: north.id, scope: 'workspace' });
  const wide = await plan(north, chats.northRep.conversation);
  await act(owner, id, { action: 'member', member: north.id, scope: 'teams' });
  expect(await wide()).toBe(nick.id);

  const lies = await plan(south, chats.lent.conversation);
  await act(owner, id, { action: 'archive-team', team: teams.south });
  expect(await lies()).toBe(nick.id);
});

test('PH-W3 · performance, sales, payments and files hold the supervisor’s own teams and nothing else', async () => {
  const { id, owner, north, south, nick, sara, nobody, teams, chats, chat, sold } = await twoTeams();
  await chat('Waits for anyone');
  await sold(chats.northRep.conversation, nick, 'NORTH-1');
  await sold(chats.southRep.conversation, sara, 'SOUTH-1');
  await sold(chats.southTeam.conversation, sara, 'SOUTH-2');
  await sold(chats.elsewhere.conversation, nobody, 'OTHER-1');
  const waits = {
    north: await sold(chats.northTeam.conversation, nick, 'NORTH-2', false),
    south: await sold(chats.lent.conversation, nick, 'SOUTH-3', false),
  };

  const report = await overview(north.id, id, filters());
  expect(report.enquiries).toBe(3);
  expect(report.staff.map(({ staffName }) => staffName)).toEqual(['Nick Rep', null]);
  const settled = ({ buckets }: { buckets: { settledOrders: number }[] }) =>
    buckets.reduce((total, { settledOrders }) => total + settledOrders, 0);
  expect(settled(report)).toBe(1);
  const other = await overview(south.id, id, filters());
  expect(other.enquiries).toBe(4);
  expect(settled(other)).toBe(2);
  expect(settled(await overview(owner.id, id, filters()))).toBe(4);
  // Naming another team or its people in a filter finds nothing.
  for (const query of [{ team: teams.south }, { staff: sara.id }] as Record<string, string>[])
    expect((await overview(north.id, id, filters(query))).enquiries).toBe(0);
  const range = { from: today(), through: today() };
  for (const measure of measureNames) {
    const { rows } = await reportRecords(north.id, id, recordFilters.parse({ ...range, measure }));
    expect(
      rows.filter(({ customer }) => !northern.includes(customer)),
      measure,
    ).toEqual([]);
  }
  expect((await sales(north, id)).rows.map(({ name }) => name).sort()).toEqual(['NORTH-1', 'NORTH-2']);
  expect((await sales(south, id)).rows).toHaveLength(3);

  const lines = async (user: User) =>
    Object.fromEntries((await digestFor(user.id, id)).lines.map(({ name, count }) => [name, count]));
  expect(await lines(north)).toMatchObject({ payments: 1 });
  expect(await lines(owner)).toMatchObject({ payments: 2 });

  expect((await readRepairs(north.id, id)).payments.map(({ reference }) => reference)).toEqual(['NORTH-2']);
  const approve = ({ payment }: { payment: string }) => ({
    action: 'review-payment',
    payment,
    approve: true,
  });
  await expect(sell(north, id, approve(waits.south))).rejects.toMatchObject(missing);
  await sell(north, id, approve(waits.north));
  await expect(act(north, id, { action: 'sandbox-payment', ref: waits.south.ref })).rejects.toMatchObject(
    missing,
  );
  await sell(south, id, approve(waits.south));

  // A problem with another team's order, and one with no order at all, stay with those who can see it.
  const issue = (ref: string | null) =>
    scoped('', id, (tx) =>
      openIssue(tx, id, { kind: 'duplicate', subject: ref ?? 'nobody', code: 'paidTwice', ref }),
    );
  const [northern1, southern1, loose] = [
    (await issue(waits.north.ref))!,
    (await issue(waits.south.ref))!,
    (await issue(null))!,
  ];
  const settle = (user: User, which: string) =>
    sell(user, id, { action: 'resolve', issue: which, as: 'close', reason: 'Seen' });
  expect((await readRepairs(north.id, id)).issues.map(({ id }) => id)).toEqual([northern1]);
  for (const which of [southern1, loose])
    await expect(settle(north, which)).rejects.toMatchObject({ status: /404|409/ });
  await settle(north, northern1);
  await settle(owner, loose);

  const ask = async (kind: string) =>
    (await actExports(north.id, id, exportAction.parse({ action: 'request', kind }))).id;
  const files = [await ask('sales'), await ask('customers'), await ask('staff')];
  await runJobs({ 'export.build': buildExport });
  for (const file of files) {
    const text = Buffer.from((await openExport(north.id, id, file)).bytes).toString('utf8');
    expect(text).toContain('Nick Rep'.slice(0, 4));
    for (const word of ['Sara', 'South', 'Otto', 'Sami']) expect(text).not.toContain(word);
  }
  expect((await readReviews(north.id, id, reviewFilters.parse({}))).rows).toEqual([]);
});

test('PH-W3 · no page or action opens another team, its people or its customers, whichever id is sent', async () => {
  const { id, owner, north, south, nick, sara, chats, sold } = await twoTeams();
  // One customer writes to both teams. Each supervisor knows them, and only through their own team's chat.
  const both = crypto.randomUUID();
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel,assignee,team_id,assigned_at)
     select workspace_id,$2,contact_id,'Line of South',$3,(select id from teams where workspace_id=$1 and name='South'),now()
     from conversations where workspace_id=$1 and id=$4`,
    [id, both, sara.id, chats.northTeam.conversation],
  );
  await asOwner(
    "insert into messages (workspace_id,id,conversation_id,direction,actor,text) values ($1,gen_random_uuid(),$2,'outgoing',$3,'South says hello')",
    [id, both, sara.id],
  );
  const first = await sold(both, sara, 'SOUTH-1');
  const waits = await sold(chats.southTeam.conversation, sara, 'SOUTH-2', false);
  await sold(chats.northTeam.conversation, nick, 'NORTH-1');
  const lost = await act(sara, id, { action: 'opportunity', conversation: both, name: 'South tandem' });
  await act(sara, id, { action: 'stage', opportunity: lost.id, stage: 'Lost', reason: 'Price' });
  const task = { action: 'followup', due: '2040-01-01T10:00:00Z', note: 'Call about South' };
  const deal = await act(sara, id, { action: 'opportunity', conversation: both, name: 'South city bike' });
  await act(sara, id, { ...task, opportunity: deal.id });
  await act(sara, id, { ...task, conversation: both });
  const quote = await act(sara, id, { action: 'quote', opportunity: deal.id, product: first.item.id });
  await sell(sara, id, { action: 'claim-payment', ref: quote.ref });
  const change = (user: User, data: object) => actCase(user.id, id, caseAction.parse(data));
  const { categories } = await caseCategories(owner.id, id);
  const problem = { category: categories[0].id, note: 'South never answered', due: 'tomorrow' };
  await change(sara, { action: 'open', conversation: both, ...problem });
  await change(sara, { action: 'open', ref: first.ref, ...problem, owner: null });

  await act(owner, id, {
    action: 'attendance-policy',
    policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
  });
  for (const rep of [nick, sara]) await act(rep, id, { action: 'start-shift' });

  const { northTeam } = chats;
  const period = { from: today(), through: today() };
  const readers: Record<string, () => Promise<unknown>> = {
    workspace: () => readWorkspace(north.id, id),
    inbox: () => listInbox(north.id, id, inboxFilters(new URLSearchParams())),
    search: () => listInbox(north.id, id, inboxFilters(new URLSearchParams({ q: 'South' }))),
    contacts: () => listContacts(north.id, id, {}),
    contact: () => readContact(north.id, id, northTeam.contact),
    matches: () => listMatches(north.id, id),
    'matches of one': () => readMatches(north.id, id, northTeam.contact),
    conversation: () => readConversation(north.id, id, northTeam.conversation),
    sales: () => sales(north, id),
    repairs: () => readRepairs(north.id, id),
    cases: () => readCases(north.id, id, caseFilters.parse({})),
    'open cases': () => readCases(north.id, id, caseFilters.parse({ view: 'open' })),
    digest: () => digestFor(north.id, id),
    overview: () => overview(north.id, id, filters()),
    campaigns: () => campaignReport(north.id, id, filters()),
    names: () => campaignNames(north.id, id),
    losses: () => lossReport(north.id, id, filters()),
    stalled: () => stalledReport(north.id, id, filters()),
    reviews: () => readReviews(north.id, id, reviewFilters.parse({})),
    sample: () => readReviews(north.id, id, reviewFilters.parse({ state: 'drawn' })),
    followups: () => outreachHistory(north.id, id, historyFilters.parse({ view: 'history' })),
    files: () => listAttachments(north.id, id, northTeam.conversation),
    offers: () => listOffers(north.id, id, { conversation: northTeam.conversation, account: null }),
    consent: () => conversationConsent(north.id, id, northTeam.conversation),
    hours: () => readTeamAttendance(north.id, id, {}),
  };
  for (const measure of measureNames)
    readers[measure] = () => reportRecords(north.id, id, recordFilters.parse({ ...period, measure }));
  for (const period of ['shift', 'day', 'month'] as const)
    readers[`results of a ${period}`] = () => teamResults(north.id, id, resultFilters.parse({ period }));
  readers['own results'] = () => personSummary(north.id, id, summaryFilters.parse({ period: 'month' }));
  readers['saved days'] = () => readSaved(north.id, id, savedFilters.parse({ day: today() }));
  for (const figure of ['waits', 'inTime', 'late', 'unanswered', 'deals', 'orders'] as const)
    readers[`list of ${figure}`] = () =>
      resultRecords(north.id, id, listFilters.parse({ period: 'month', figure }));
  const theirs = new RegExp(`South|SOUTH|Sara|Sami|Otto|${sara.id}|${south.id}|${both}`);
  for (const [name, read] of Object.entries(readers))
    expect(JSON.stringify(await read()), name).not.toMatch(theirs);
  // Knowing the ids does not help either.
  const { tasks, cases } = await readConversation(sara.id, id, both);
  const [[{ id: tasked }], [{ id: theirCase }]] = [tasks, cases];
  const [{ id: claim }] = (await readRepairs(south.id, id)).claims;
  const { deal: theirDeal, ref, item } = first;
  const paidAt = new Date().toISOString();
  const cash = { method: 'cash', reference: 'NORTH-2', paidAt };
  for (const data of [
    { action: 'stage', opportunity: theirDeal, stage: 'Lost', reason: 'Price' },
    { action: 'undo-stage', opportunity: lost.id },
    { action: 'quote', opportunity: theirDeal, product: item.id },
    { action: 'deal-owner', opportunity: deal.id, to: nick.id, reason: 'North took it over' },
    { ...task, opportunity: theirDeal },
    { ...task, conversation: both },
    { ...task, contact: chats.southTeam.contact },
    { ...task, task: tasked, reason: 'Later' },
    { action: 'complete', task: tasked, outcome: 'reached' },
    { action: 'cancel-task', task: tasked, reason: 'Not needed' },
    { action: 'reassign-tasks', tasks: [tasked], to: nick.id, reason: 'North took it over' },
    { action: 'resolve', conversation: both },
    { action: 'heard-from', conversation: both, source: 'facebook' },
  ])
    await expect(act(north, id, data), data.action).rejects.toMatchObject(missing);
  for (const data of [
    { action: 'record-payment', ref: waits.ref, ...cash },
    { action: 'review-payment', payment: waits.payment, approve: true },
    { action: 'record-refund', ref, amount: 100, reference: 'BACK-1', reason: 'Scratched' },
    { action: 'dispatch', ref },
    { action: 'complete-order', ref },
    { action: 'claim-payment', ref: quote.ref },
    { action: 'settle-claim', claim, reason: 'Not on the statement' },
  ])
    await expect(sell(north, id, data), data.action).rejects.toMatchObject(missing);
  for (const data of [
    { action: 'open', conversation: both, ...problem },
    { action: 'open', contact: chats.southTeam.contact, ...problem },
    { action: 'open', ref: first.ref, ...problem },
    { action: 'update', case: theirCase, note: 'Mine now' },
    { action: 'update', case: theirCase, owner: nick.id },
  ])
    await expect(change(north, data), data.action).rejects.toMatchObject(missing);
  // The same page holds all of it for those it belongs to.
  for (const who of [south, owner])
    expect(JSON.stringify(await readContact(who.id, id, northTeam.contact))).toMatch(/South tandem/);
});

test('PH-W3 · answers, stock and ad spend for the whole company need the whole company', async () => {
  const { id, owner, north, nick, chats, sold } = await twoTeams();
  const answer = answerAction.parse({
    action: 'save',
    kind: 'faq',
    title: 'Opening hours',
    body: 'We open at nine.',
  });
  await approvedAnswers(owner.id, id, answer);
  const list = await approvedAnswers(north.id, id);
  expect(list).toMatchObject({ mayEdit: false, answers: [{ title: 'Opening hours' }] });
  await expect(approvedAnswers(north.id, id, answer)).rejects.toMatchObject(denied);
  await expect(
    approvedAnswers(
      north.id,
      id,
      answerAction.parse({ action: 'retire', answer: list.answers[0].answer_id }),
    ),
  ).rejects.toMatchObject(denied);

  const link = linkAction.parse({
    ...{ action: 'save', purpose: 'other', title: 'Size guide', url: 'https://bikes.example/size' },
    ...{ needs: null, product: null },
  });
  await approvedLinks(owner.id, id, link);
  expect(await approvedLinks(north.id, id)).toMatchObject({
    mayEdit: false,
    links: [{ title: 'Size guide' }],
  });
  await expect(approvedLinks(north.id, id, link)).rejects.toMatchObject(denied);
  expect(await imageLibrary(north.id, id)).toMatchObject({ mayEdit: false, images: [] });
  await expect(
    imageLibrary(north.id, id, { action: 'retire', image: crypto.randomUUID() }),
  ).rejects.toMatchObject(denied);

  // How the agent speaks and what it may answer is the same for every team's customers.
  const { topics } = await agentTopics(
    owner.id,
    id,
    topicAction.parse({
      action: 'topic',
      nameEn: 'Hours',
      nameAr: 'المواعيد',
      about: 'Opening',
      route: 'agent',
    }),
  );
  expect(await agentTopics(north.id, id)).toMatchObject({ mayEdit: false, topics: [{ nameEn: 'Hours' }] });
  for (const action of [
    { action: 'mode', mode: 'off' },
    { action: 'archive', id: topics[0].id },
    { action: 'approve', id: topics[0].id },
  ])
    await expect(agentTopics(north.id, id, topicAction.parse(action)), action.action).rejects.toMatchObject(
      denied,
    );
  // So is its test, which decides what it may answer.
  expect(await agentTests(north.id, id)).toMatchObject({ mayEdit: false, runs: [] });
  for (const action of [{ action: 'start' }, { action: 'reset', slot: 1 }] as const)
    await expect(agentTests(north.id, id, action)).rejects.toMatchObject(denied);
  // Examples come from everybody's chats.
  await expect(readExamples(north.id, id, topics[0].id)).rejects.toMatchObject(denied);
  expect(await agentProfile(north.id, id)).toMatchObject({ mayEdit: false });
  await expect(agentProfile(north.id, id, { action: 'discard', channel: null })).rejects.toMatchObject(
    denied,
  );

  const { item } = await sold(chats.northRep.conversation, nick, 'NORTH-1');
  const count = { action: 'count-stock', product: item.id, stock: 4 };
  await expect(sell(north, id, count)).rejects.toMatchObject(denied);
  await sell(owner, id, count);

  const csv = `source,campaign,id,date,amount\nFacebook,Spring,C-1,${today()},25.00\nFacebook,Secret,C-2,${today()},75.00\n`;
  // The file speaks for the whole week that the report covers.
  const covers = { from: new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10), through: today() };
  const { revision } = (await actSpend(
    owner.id,
    id,
    spendAction.parse({ action: 'preview', csv, covers }),
  )) as SpendPreview;
  await actSpend(owner.id, id, spendAction.parse({ action: 'commit', csv, covers, revision }));
  const { campaigns } = await campaignNames(owner.id, id);
  const spring = campaigns.find(({ name }) => name === 'Spring')!;
  await asOwner(
    `insert into touches (workspace_id,conversation_id,source,medium,campaign,campaign_ref,evidence,occurred_at)
     values ($1,$2,'facebook','cpc','Spring','C-1','link',now()-interval '1 day')`,
    [id, chats.northRep.conversation],
  );
  for (const data of [
    { action: 'preview', csv },
    { action: 'commit', csv, revision },
    { action: 'link', campaign: spring.id, key: 'spring sale' },
  ])
    await expect(actSpend(north.id, id, spendAction.parse(data))).rejects.toMatchObject(denied);
  // The team's own results stay, without what the whole company paid for the advert or the adverts others got.
  const seen = await campaignReport(north.id, id, filters());
  expect(seen).toMatchObject({ ratio: null, spendMinor: 0, companySpend: false });
  expect(seen.campaigns).toMatchObject([
    { name: 'Spring', orders: 1, spend: [], spendMinor: null, ratio: null, gap: null },
  ]);
  expect((await campaignNames(north.id, id)).campaigns.map(({ name }) => name)).toEqual(['Spring']);
  expect(await campaignReport(owner.id, id, filters())).toMatchObject({ companySpend: true, ratio: 1 });
  expect((await readRates(north.id, id)).used).toEqual([]);

  // A shared view stands in everyone's inbox. One they keep for themselves is theirs to make.
  const view = { action: 'save', name: 'Waiting', filters: {} } as const;
  await expect(savedViews(north.id, id, { ...view, shared: true })).rejects.toMatchObject(denied);
  expect(await savedViews(north.id, id, { ...view, shared: false })).toMatchObject([{ name: 'Waiting' }]);
  await savedViews(owner.id, id, { ...view, shared: true });

  // The follow-up figures count the team's own customers, and the cost of AI help is a company figure.
  for (const { conversation } of [chats.northRep, chats.southRep, chats.elsewhere])
    await asOwner(
      `insert into outreach (workspace_id,workflow,conversation_id,send_key,anchor,due_at,first_due_at)
       values ($1,'unanswered',$2,$3,1,now()+interval '1 day',now())`,
      [id, conversation, conversation],
    );
  const waiting = async (user: User) => {
    const { workflows } = (await outreachSettings(user.id, id)) as OutreachSettings;
    return workflows.reduce((total, workflow) => total + workflow.waiting, 0);
  };
  expect([await waiting(owner), await waiting(north)]).toEqual([3, 1]);
  await asOwner(
    `with s as (insert into ai_services (workspace_id,id,purpose,provider,model,secret,key_hint,input_price,output_price,connected_by)
         values ($1,gen_random_uuid(),'text','openai','small','sealed','1234',10,20,$2) returning workspace_id,id)
     insert into ai_usage (workspace_id,service_id,operation,state,input_tokens,output_tokens,finished_at)
       select workspace_id,id,'draft','done',1000000,1000000,now() from s`,
    [id, owner.id],
  );
  expect(await aiSettings(north.id, id)).toMatchObject({ mayEdit: false, used: null, spending: [] });
  expect(await readCosts(north.id, id)).toMatchObject({ mayEdit: false, ai: null });
  expect((await readCosts(owner.id, id)).ai).toMatchObject([{ operation: 'draft', calls: 1, cost: 30 }]);

  // So are the words written on everyone's customers. Every team shares the labels, so those they may see.
  await asOwner("update contacts set interests='{Secret bike}',country='QA' where id=$1", [
    chats.southRep.contact,
  ]);
  await labels(owner.id, id, labelAction.parse({ action: 'create', name: 'Trade', colour: '#1f6f8b' }));
  const { options } = (await broadcasts(north.id, id)) as Broadcasts;
  expect(options).toMatchObject({ labels: [{ name: 'Trade' }], interests: [], countries: [] });
  expect(((await broadcasts(owner.id, id)) as Broadcasts).options).toMatchObject({
    labels: [{ name: 'Trade' }],
    interests: ['Secret bike'],
    countries: ['QA'],
  });
});

test('PH-D2 · a conversation of a team goes only to somebody who can open what lies there', async () => {
  const { id, owner, north, nick, sara, nobody, teams, chats, chat } = await twoTeams();
  const closed = { status: 409, code: 'cannotHold' };
  const give = (who: User, conversation: string, data: object) =>
    act(who, id, { action: 'assign', conversation, note: 'Better placed to help', ...data });
  const { conversation } = chats.northTeam;
  const holds = async (at: string) => (await readConversation(owner.id, id, at)).conversation.assignee;

  for (const outsider of [sara, nobody]) {
    await expect(give(owner, conversation, { member: outsider.id })).rejects.toMatchObject(closed);
    await expect(give(nick, conversation, { member: outsider.id })).rejects.toMatchObject(closed);
    await expect(
      give(owner, chats.northRep.conversation, { member: outsider.id, team: teams.north }),
    ).rejects.toMatchObject(closed);
  }
  expect(await holds(conversation)).toBe(nick.id);
  expect(await holds(chats.northRep.conversation)).toBe(nick.id);

  // Somebody who runs the whole business opens every chat, and a chat outside every team is open to all.
  await give(owner, conversation, { member: owner.id });
  await give(owner, conversation, { member: north.id });
  await give(owner, chats.northRep.conversation, { member: sara.id });
  // The team may go along in the same step, and an archived team keeps nobody out.
  await give(owner, conversation, { member: sara.id, team: teams.south });
  const last = await chat('Left behind', { team: teams.north });
  await act(owner, id, { action: 'archive-team', team: teams.north });
  await give(owner, last.conversation, { member: sara.id });

  // What the lists on the screens go by.
  const { colleagues } = await readWorkspace(owner.id, id);
  const teamsOf = (who: User) => colleagues!.find(({ user_id }) => user_id === who.id)!.teams;
  expect(teamsOf(owner)).toBeNull();
  expect(teamsOf(sara)).toEqual([teams.south]);
  expect(teamsOf(nick)).toEqual([]);
});

test('PH-D2 · a deal and a follow-up are offered and given only to somebody who can open their chat', async () => {
  const { id, owner, north, south, nick, sara, chats } = await twoTeams();
  const closed = { status: 409, code: 'cannotOpen' };
  const { conversation, contact } = chats.northTeam;
  const { id: deal } = await act(nick, id, { action: 'opportunity', conversation, name: 'Tandem' });
  const give = (to: User) =>
    act(owner, id, { action: 'deal-owner', opportunity: deal, to: to.id, reason: 'Knows the frame' });
  await expect(give(sara)).rejects.toMatchObject(closed);
  await expect(give(south)).rejects.toMatchObject(closed);
  const read = () => readConversation(owner.id, id, conversation);
  expect((await read()).opportunities[0].owner?.id).toBe(nick.id);
  expect((await read()).messages.map(({ text }) => text)).not.toContain('Knows the frame');
  expect((await read()).helpers.sort()).toEqual([owner.id, north.id, nick.id].sort());
  await give(north);
  expect((await read()).opportunities[0].owner?.id).toBe(north.id);

  // One customer with a chat in each team: whoever opens one of them cannot be given what is about the other.
  await asOwner('update conversations set contact_id=$2 where id=$1', [
    chats.southTeam.conversation,
    contact,
  ]);
  const due = { due: '2040-01-01T10:00:00Z', assignedTo: owner.id };
  await act(owner, id, { action: 'followup', conversation, note: 'About north', ...due });
  await act(owner, id, {
    action: 'followup',
    conversation: chats.southTeam.conversation,
    note: 'About south',
    ...due,
  });
  await act(owner, id, { action: 'followup', contact, note: 'About both', ...due });
  const { tasks } = await readContact(owner.id, id, contact);
  const offered = (note: string) => tasks.find((task) => task.note === note)!.helpers.sort();
  expect(offered('About north')).toEqual([owner.id, north.id, nick.id].sort());
  expect(offered('About south')).toEqual([owner.id, south.id, sara.id].sort());
  expect(offered('About both')).toEqual([owner.id, north.id, nick.id, south.id, sara.id].sort());

  // The report hands over several at once, and says for each who could take it.
  const page = await reportRecords(owner.id, id, recordFilters.parse({ measure: 'planned' }));
  for (const task of tasks)
    expect(page.rows.find((row) => row.id === task.id)!.helpers!.sort()).toEqual(offered(task.note));
  const lead = await reportRecords(north.id, id, recordFilters.parse({ measure: 'planned' }));
  expect(lead.rows.flatMap(({ helpers }) => helpers!)).not.toContain(sara.id);
});
