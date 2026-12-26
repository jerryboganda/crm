import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { fakeAi, noFindings } from './fake-ai';
import { asOwner, person, takesTurns, type User } from './people';
import { answerAction, approvedAnswers } from '../src/ai/answers';
import { checkReply } from '../src/ai/checks';
import { checkLinks, linksIn } from '../src/ai/links';
import { actReview, qualityBetween, readReviews, reviewAction, reviewFilters } from '../src/ai/reviews';
import { aiAction, aiSettings } from '../src/ai/settings';
import { approvedLinks, linkAction } from '../src/approved-links';
import { digestFor } from '../src/digest';
import { scoped } from '../src/db';
import { personSummary, summaryFilters } from '../src/reports/results';
import { runJobs } from '../src/jobs';
import { sendOutreach } from '../src/outreach';
import { actTranscript } from '../src/ai/transcripts';
import { businessData, dataAction } from '../src/closure';
import { handlers } from '../src/worker';
import { quality, qualityAction } from '../src/quality';
import { overview } from '../src/reports/overview';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const services: { stop: () => Promise<unknown> }[] = [];
test.afterAll(() => Promise.all(services.map((service) => service.stop())));

const guide = (business: Shop, action?: object, user = business.owner) =>
  quality(user.id, business.id, action && qualityAction.parse(action));
const shares = (business: Shop, fields: object) =>
  guide(business, { action: 'shares', staffShare: 0, agentShare: 0, checkShare: 100, ...fields });
const publish = (business: Shop, seen: number, ...rules: object[]) =>
  guide(business, { action: 'publish', seen, rules });
const reviews = (business: Shop, fields: object = {}, user = business.owner) =>
  readReviews(user.id, business.id, reviewFilters.parse(fields));
const settle = (business: Shop, action: object, user = business.owner) =>
  actReview(user.id, business.id, reviewAction.parse(action));
const work = async (business: Shop) => {
  for (let turn = 0; turn < 20; turn++) {
    await asOwner('update jobs set run_at=now() where workspace_id=$1 and failed_at is null', [business.id]);
    await runJobs({ 'reply.check': checkReply });
    const waiting = await business.query(
      "select id from jobs where kind='reply.check' and failed_at is null",
    );
    if (!waiting.length) return;
  }
  throw new Error('Jobs never finished');
};
const sells = (business: Shop, name: string, amount: number, extra: object = {}) =>
  act(business.owner, business.id, {
    action: 'product',
    name,
    sku: name.toUpperCase().replace(/\W/g, '-'),
    amount,
    ...extra,
  });
/** What the agent sends by itself. */
const agentSays = async (business: Shop, text: string) => {
  const id = crypto.randomUUID();
  await business.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text,automated,by_ai) values ($1,$2,$3,'outgoing',$4,true,true)`,
    [business.id, id, business.conversation, text],
  );
  return id;
};
/** A message that `by` wrote ahead leaves now. */
const planned = async (business: Shop, by: User, text: string) => {
  const id = crypto.randomUUID();
  await act(by, business.id, {
    action: 'plan-message',
    conversation: business.conversation,
    due: 'tomorrow',
    text,
    request: id,
  });
  await asOwner(
    "update outreach set due_at=now()-interval '1 second' where workspace_id=$1 and state='scheduled'",
    [business.id],
  );
  const [plan] = await business.query<{ id: string }>("select id from outreach where state='scheduled'");
  await sendOutreach({ workspace_id: business.id, subject: plan.id } as never);
};
/** The checks run on their own service, and a figure or link is found without it. */
const checked = async (business: Shop, checks: 'silent' | 'on' = 'on') => {
  const service = await fakeAi();
  services.push(service);
  service.reply = () => noFindings;
  await aiSettings(
    business.owner.id,
    business.id,
    aiAction.parse({
      action: 'connect',
      purpose: 'text',
      provider: 'compatible',
      endpoint: service.address,
      key: service.key,
      model: 'steady-1',
      agreed: true,
    }),
  );
  await aiSettings(
    business.owner.id,
    business.id,
    aiAction.parse({
      action: 'save',
      drafts: false,
      voice: false,
      checks: 'silent',
      arabic: 'egyptian',
      textCap: 1_000_000,
      speechMinutes: 60,
    }),
  );
  // Turning trial checks on needs a tested model, which is not what these tests are about.
  if (checks === 'on')
    await asOwner("update ai_settings set checks='on' where workspace_id=$1", [business.id]);
  return service;
};
const withAgent = async (name: string) => {
  const [owner, rep] = await Promise.all([`${name} owner`, `${name} rep`].map(person));
  const business = await shop(owner, `${name} bicycles`);
  await business.join(rep, 'agent');
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: rep.id,
    note: 'Knows the workshop',
  });
  // Nobody is quiet here, so a planned message leaves at any hour.
  await asOwner(
    `update workspaces set outreach_policy=outreach_policy||'{"quietFrom":"00:00","quietTo":"00:00","perDay":5,"perWeek":14,"consent":"wroteFirst"}' where id=$1`,
    [business.id],
  );
  return { ...business, rep };
};
const polite = { title: 'Say what is included', body: 'Name the parts that come with a bicycle.' };

test('PH-Q5 · each business writes its own guide, and every version stays', async () => {
  const business = await withAgent('Guide');
  const other = await shop(await person('Other owner'), 'Other bicycles');
  expect(await guide(business)).toMatchObject({
    versions: [],
    shares: { staffShare: 0, agentShare: 0, checkShare: 100 },
    mayEdit: true,
  });
  const { versions: first } = await publish(business, 0, polite, { title: 'Greet', body: 'Use their name.' });
  const [included, greet] = first[0].rules;
  await expect(publish(business, 0, polite)).rejects.toMatchObject({ status: 409, code: 'guideMoved' });
  const { versions } = await publish(business, 1, { ...included, body: 'Name every part.' }, polite);
  expect(versions.map(({ version }) => version)).toEqual([2, 1]);
  expect(versions[0].rules[0]).toEqual({ ...included, body: 'Name every part.' });
  expect(versions[0].rules[1].id).not.toBe(included.id);
  expect(versions[1].rules).toEqual([included, greet]);
  // Saving the same words again is no new version, and an unknown id is never taken over.
  expect((await publish(business, 2, ...versions[0].rules)).versions).toHaveLength(2);
  const strange = crypto.randomUUID();
  expect((await publish(business, 2, { ...polite, id: strange })).versions[0].rules[0].id).not.toBe(strange);

  // Whoever is judged by it may read it. Only those who lead the whole business change it.
  expect(await guide(business, undefined, business.rep)).toMatchObject({ mayEdit: false });
  await expect(
    guide(business, { action: 'publish', seen: 3, rules: [polite] }, business.rep),
  ).rejects.toMatchObject({ status: 403 });
  expect((await guide(other)).versions).toEqual([]);
  expect(() => qualityAction.parse({ action: 'publish', seen: 0, rules: [] })).toThrow();
  expect(() =>
    qualityAction.parse({ action: 'shares', staffShare: 101, agentShare: 0, checkShare: 0 }),
  ).toThrow();
});

test('PH-Q5 · a share of what people and the agent send is drawn, planned messages included', async () => {
  const business = await withAgent('Draw');
  await business.say('Nobody set a share yet.', business.rep);
  await agentSays(business, 'Nor for the agent.');
  expect(await business.query('select 1 from message_checks')).toEqual([]);

  await shares(business, { staffShare: 100 });
  await business.say('Drawn from a person.', business.rep);
  await agentSays(business, 'Not drawn from the agent.');
  await planned(business, business.rep, 'Drawn from a plan.');
  await shares(business, { agentShare: 100 });
  await business.say('No longer drawn.', business.rep);
  const answer = await agentSays(business, 'Drawn from the agent.');
  // What a workflow sends in the name of the business is nobody's reply.
  await business.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text,automated) values ($1,gen_random_uuid(),$2,'outgoing','A reminder',true)`,
    [business.id, business.conversation],
  );
  await work(business);
  const {
    rows,
    waiting,
    shares: shown,
    quality: people,
    agent,
  } = await reviews(business, { state: 'drawn' });
  expect(rows.map(({ text, staff, agent, planned, drawn }) => [text, staff, agent, planned, drawn])).toEqual([
    ['Drawn from a person.', business.rep.name, false, false, true],
    ['Drawn from a plan.', business.rep.name, false, true, true],
    ['Drawn from the agent.', null, true, false, true],
  ]);
  expect(waiting).toEqual({ open: 0, drawn: 3, answered: 0 });
  expect(shown).toEqual({ staffShare: 0, agentShare: 100, checkShare: 100 });
  expect(people).toMatchObject({ sent: 4, drawn: 2, judged: 0 });
  expect(agent).toMatchObject({ sent: 3, drawn: 1, judged: 0 });
  expect((await readWorkspace(business.owner.id, business.id)).reviews).toBe(3);
  expect((await digestFor(business.owner.id, business.id)).lines).toContainEqual({
    name: 'reviews',
    count: 3,
  });

  await settle(business, { action: 'clear', message: answer, reason: 'It answers the question' });
  const after = await reviews(business, { state: 'drawn' });
  expect(after.agent).toMatchObject({ judged: 1, wrong: 0 });
  expect(after.quality, 'the agent says nothing about people').toMatchObject({ judged: 0 });
  expect(after.rows).toHaveLength(2);
});

test('PH-Q5 · a reply is drawn once, when it really leaves, and about as often as the share says', async () => {
  const business = await withAgent('Chance');
  await shares(business, { staffShare: 100 });
  const [once] = await business.query<{ id: string }>(
    `insert into messages (workspace_id,id,conversation_id,direction,actor,text,state)
     values ($1,gen_random_uuid(),$2,'outgoing',$3,'Waits','queued') returning id`,
    [business.id, business.conversation, business.rep.id],
  );
  const count = async () =>
    (await business.query<{ n: number }>('select count(*)::int n from message_checks'))[0].n;
  expect(await count()).toBe(0);
  await shares(business, { staffShare: 0 });
  await business.query("update messages set state='sent' where id=$1", [once.id]);
  expect(await count(), 'the share when it left counts').toBe(0);
  await shares(business, { staffShare: 100 });
  await business.query("update messages set state='delivered' where id=$1", [once.id]);
  expect(await count(), 'being delivered is no second chance').toBe(0);

  await shares(business, { staffShare: 30 });
  await business.query(
    `insert into messages (workspace_id,id,conversation_id,direction,actor,text)
     select $1::uuid,gen_random_uuid(),$2::uuid,'outgoing',$3,'Reply '||n from generate_series(1,1000) n`,
    [business.id, business.conversation, business.rep.id],
  );
  // Seven standard deviations to either side, so this fails about once in a hundred billion runs.
  expect(await count()).toBeGreaterThan(198);
  expect(await count()).toBeLessThan(402);
});

test('PH-Q5 · the reviewer sees the question, the facts and the guide of that moment, without any AI service', async () => {
  const business = await withAgent('Moment');
  await sells(business, 'City bicycle', 40000);
  const answers = (fields: object) =>
    approvedAnswers(business.owner.id, business.id, answerAction.parse(fields));
  await answers({ action: 'save', kind: 'policy', title: 'Returns', body: 'Within 14 days.' });
  const { versions } = await publish(business, 0, polite);
  await shares(business, { staffShare: 100 });
  await business.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming','How much is the City bicycle?')`,
    [business.id, business.conversation],
  );
  await business.say('The City bicycle is £400. Returns within 14 days.', business.rep);
  await work(business);
  await sells(business, 'City bicycle', 45000);
  await publish(business, 1, { ...versions[0].rules[0], body: 'Changed since' });

  const [reply] = (await reviews(business, { state: 'drawn' })).rows;
  expect(reply).toMatchObject({ question: 'How much is the City bicycle?', own: false, cleared: null });
  expect(reply.guide).toEqual({ version: 1, rules: versions[0].rules });
  expect(reply.facts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'offer', title: 'City bicycle', amounts: [40000], currency: 'GBP' }),
      expect.objectContaining({ kind: 'answer', title: 'Returns', body: 'Within 14 days.' }),
    ]),
  );
  expect(JSON.stringify(reply.facts)).not.toContain('45000');

  // Nothing is confirmed without a reason and a look at the guide.
  const report = {
    action: 'report',
    message: reply.message,
    category: 'guide',
    excerpt: 'City bicycle',
    correction: 'It comes with lights and a lock.',
    reason: 'The customer cannot tell what they get.',
  };
  expect(() => reviewAction.parse({ ...report, reason: ' ' })).toThrow();
  expect(() => reviewAction.parse({ action: 'clear', message: reply.message })).toThrow();
  await expect(settle(business, report)).rejects.toMatchObject({ status: 400, code: 'guideChoose' });
  await expect(settle(business, { ...report, rule: null })).rejects.toMatchObject({ code: 'guideChoose' });
  await expect(settle(business, { ...report, rule: crypto.randomUUID() })).rejects.toMatchObject({
    status: 404,
  });
  await settle(business, { ...report, rule: versions[0].rules[0].id });
  const [settled] = (await reviews(business, { state: 'decided' })).rows;
  expect(settled.findings[0].decisions).toMatchObject([
    { decision: 'accepted', rule: polite.title, reason: report.reason, by: business.owner.name },
  ]);
  expect((await reviews(business, { state: 'drawn' })).rows).toEqual([]);

  // A reply with nothing wrong keeps the reason as well.
  const fine = await business.say('You are welcome.', business.rep);
  await settle(business, { action: 'clear', message: fine.id, reason: 'Short and friendly' });
  expect((await reviews(business, { message: fine.id })).rows[0].cleared).toMatchObject({
    by: business.owner.name,
    reason: 'Short and friendly',
  });
});

test('PH-B01 · the reviewer sees how long the sources and the whole suggestion took, and nothing where neither was measured', async () => {
  const business = await withAgent('Timed');
  await publish(business, 0, polite);
  await shares(business, { staffShare: 100 });
  const used = async (text: string, lookup: number | null, total: number | null) => {
    const { id } = await business.say(text, business.rep);
    await business.query(
      `insert into ai_drafts (workspace_id,id,conversation_id,asked_by,language,text,sources,state,message_id,edited,lookup_ms,total_ms)
       values ($1,gen_random_uuid(),$2,$3,'en',$4,'[{"kind":"offer","id":"p","title":"City bicycle","at":"2030-01-01T10:00:00Z","until":null}]',
         'used',$5,false,$6,$7)`,
      [business.id, business.conversation, business.rep.id, text, id, lookup, total],
    );
    return id;
  };
  const draftOf = async (message: string) => (await reviews(business, { message })).rows[0].draft;
  const timed = await used('The City bicycle has lights.', 240, 1900);
  const older = await used('It comes with a lock.', null, null);
  await work(business);
  expect(await draftOf(timed)).toMatchObject({ edited: false, lookupMs: 240, totalMs: 1900 });
  expect(await draftOf(older)).toMatchObject({ lookupMs: null, totalMs: null });
});

test('PH-Q5 · the writer sees a confirmed error, answers once, and the supervisor keeps or reopens it', async () => {
  const business = await withAgent('Answer');
  const { rep, owner } = business;
  await shares(business, { staffShare: 100 });
  const { id: message } = await business.say('We open at eight.', rep);
  const mine = () => reviews(business, { state: 'mine' }, rep);
  expect((await mine()).rows, 'being drawn says nothing about anyone').toEqual([]);
  const { id: review } = await settle(business, {
    action: 'report',
    message,
    category: 'condition',
    excerpt: 'eight',
    correction: 'We open at nine.',
    reason: 'The doors open at nine.',
  });
  const own = await mine();
  expect(own.quality).toMatchObject({ sent: 1, judged: 1, wrong: 1 });
  expect([own.agent, own.waiting]).toEqual([null, null]);
  expect(own.rows[0].findings).toMatchObject([
    { correction: 'We open at nine.', answered: false, decisions: [{ reason: 'The doors open at nine.' }] },
  ]);
  const answer = { action: 'answer', review, reason: 'The sign says eight.' };
  await expect(settle(business, answer, owner)).rejects.toMatchObject({ status: 404 });
  await settle(business, answer, rep);
  await expect(settle(business, answer, rep)).rejects.toMatchObject({ status: 409, code: 'answeredAlready' });
  const told = async () =>
    business.query("select user_id from notifications where kind='correction-answer' and read_at is null");
  expect(await told()).toEqual([{ user_id: owner.id }]);
  const waits = await reviews(business, { state: 'answered' });
  expect(waits.waiting).toEqual({ open: 0, drawn: 0, answered: 1 });
  expect(waits.rows[0].findings[0]).toMatchObject({ answered: true });
  expect((await readWorkspace(owner.id, business.id)).reviews).toBe(1);

  await expect(settle(business, { action: 'uphold', review, reason: 'Mine' }, rep)).rejects.toMatchObject({
    status: 403,
  });
  await settle(business, { action: 'uphold', review, reason: 'The sign is from last year.' });
  await expect(settle(business, { action: 'uphold', review, reason: 'Twice' })).rejects.toMatchObject({
    code: 'alreadySettled',
  });
  expect(await told()).toEqual([]);
  expect((await reviews(business, { state: 'answered' })).rows).toEqual([]);
  expect((await mine()).rows[0].findings[0].decisions.map(({ decision }) => decision)).toEqual([
    'accepted',
    'answered',
    'upheld',
  ]);
  await expect(settle(business, answer, rep)).rejects.toMatchObject({ code: 'answeredAlready' });

  // Reopened, it counts against nobody until it is decided again, and then it can be answered again.
  await settle(business, { action: 'decide', review, decision: 'reopened', reason: 'The sign was still up' });
  expect((await mine()).quality).toMatchObject({ judged: 0, wrong: 0 });
  expect((await mine()).rows).toEqual([]);
  await settle(business, { action: 'decide', review, decision: 'accepted', reason: 'The website says nine' });
  await settle(business, answer, rep);

  // The person keeps what was said about them when the chat goes to somebody else, without the customer.
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: owner.id,
    note: 'I take it from here',
  });
  const [kept] = (await mine()).rows;
  expect(kept).toMatchObject({
    conversation: null,
    customer: null,
    question: null,
    text: 'We open at eight.',
  });
  expect(kept.findings).toHaveLength(1);
  await expect(reviews(business, {}, rep)).rejects.toMatchObject({ status: 403 });
});

test('PH-Q5 · a supervisor reviews their own team only, and nobody settles their own reply while another can', async () => {
  const [owner, north, south, nick, sara] = await Promise.all(
    ['Olive Owner', 'Nora North', 'Sami South', 'Nick Rep', 'Sara Rep'].map(person),
  );
  const business = await shop(owner, 'Two teams');
  for (const lead of [north, south]) await business.join(lead, 'manager');
  for (const rep of [nick, sara]) await business.join(rep, 'agent');
  const team = async (name: string, members: User[]) =>
    (await act(owner, business.id, { action: 'team', name, members: members.map(({ id }) => id) }))
      .id as string;
  const home = await team('North', [north, nick]);
  await team('South', [south, sara]);
  for (const lead of [north, south])
    await act(owner, business.id, { action: 'member', member: lead.id, scope: 'teams' });
  await shares(business, { staffShare: 100, agentShare: 100 });
  await asOwner('update conversations set team_id=$2,assignee=$3 where workspace_id=$1', [
    business.id,
    home,
    nick.id,
  ]);
  const said = async (by: User) => {
    const id = crypto.randomUUID();
    await business.query(
      `insert into messages (workspace_id,id,conversation_id,direction,actor,text) values ($1,$2,$3,'outgoing',$4,$5)`,
      [business.id, id, business.conversation, by.id, `From ${by.name}`],
    );
    return id;
  };
  const [byNick, bySara, byNorth, byOwner] = [
    await said(nick),
    await said(sara),
    await said(north),
    await said(owner),
  ];
  const byAgent = await agentSays(business, 'From the agent');
  const seen = async (who: User) =>
    (await reviews(business, { state: 'drawn' }, who)).rows.map(({ text }) => text).sort();
  expect(await seen(north), 'her own reply is for the owner').toEqual(['From Nick Rep', 'From the agent']);
  expect(await seen(south), 'her rep wrote in a chat of the other team').toEqual([]);
  expect(await seen(owner)).toEqual([
    'From Nick Rep',
    'From Nora North',
    'From Olive Owner',
    'From Sara Rep',
    'From the agent',
  ]);
  expect((await reviews(business, { message: byNorth }, north)).rows[0].own).toBe(true);
  expect((await reviews(business, {}, north)).quality, 'the figures are about the same people').toMatchObject(
    {
      sent: 2,
      drawn: 2,
    },
  );
  expect((await reviews(business)).quality).toMatchObject({ sent: 4, drawn: 4 });

  const clear = (message: string, who: User) =>
    settle(business, { action: 'clear', message, reason: 'Nothing wrong' }, who);
  await expect(clear(bySara, north)).rejects.toMatchObject({ status: 404 });
  await expect(clear(byNick, south)).rejects.toMatchObject({ status: 404 });
  await expect(clear(byNorth, north)).rejects.toMatchObject({ status: 403, code: 'ownReply' });
  await clear(byNick, north);
  await clear(byAgent, north);
  await clear(byNorth, owner);
  // Only an owner leads the owner here, so nobody else could settle this one.
  await clear(byOwner, owner);
  await expect(
    quality(north.id, business.id, { action: 'shares', staffShare: 0, agentShare: 0, checkShare: 0 }),
  ).rejects.toMatchObject({ status: 403 });
});

test('PH-Q5 · only what a supervisor confirms counts, for one person and in the report', async () => {
  const business = await withAgent('Score');
  await checked(business);
  await sells(business, 'City bicycle', 40000);
  await shares(business, { staffShare: 100 });
  await business.say('The City bicycle is £390.', business.rep);
  await work(business);
  const score = (person: User) =>
    scoped('', business.id, (tx) =>
      qualityBetween(
        tx,
        business.id,
        new Date(Date.now() - 86_400_000).toISOString(),
        new Date(Date.now() + 60_000).toISOString(),
        { person: person.id },
      ),
    );
  expect(await score(business.rep)).toMatchObject({ sent: 1, judged: 0, wrong: 0, waiting: 1 });
  const { rows, waiting } = await reviews(business);
  expect(waiting, 'a drawn reply with a finding waits once').toEqual({ open: 1, drawn: 0, answered: 0 });
  await settle(business, {
    action: 'decide',
    review: rows[0].findings[0].id,
    decision: 'accepted',
    reason: 'The list says £400',
  });
  await planned(business, business.rep, 'See you on Monday.');
  await work(business);
  const [plan] = (await reviews(business, { state: 'drawn' })).rows;
  await settle(business, { action: 'clear', message: plan.message, reason: 'Right day' });
  expect(await score(business.rep)).toMatchObject({ sent: 2, judged: 2, wrong: 1, waiting: 0 });
  expect(await score(business.owner)).toMatchObject({ sent: 0, judged: 0 });
  // The person and whoever leads them read the same figure in the summary of the day, and nobody else gets one.
  const summary = async (reader: User, query = {}) =>
    (await personSummary(reader.id, business.id, summaryFilters.parse({ person: business.rep.id, ...query })))
      .quality;
  expect(await summary(business.rep)).toEqual({ approved: 2, score: 500 });
  expect(await summary(business.owner)).toEqual({ approved: 2, score: 500 });
  expect(await summary(business.owner, { person: business.owner.id })).toBeNull();
  const today = new Date().toISOString().slice(0, 10);
  const report = await overview(business.owner.id, business.id, {
    grain: 'day',
    from: today,
    through: today,
  } as never);
  expect(JSON.stringify(report)).toContain('"judged":2');
});

test('PH-Q5 · a trial finding about a drawn reply counts once it is confirmed', async () => {
  const business = await withAgent('Trial');
  await checked(business, 'silent');
  await sells(business, 'City bicycle', 40000);
  await business.say('The City bicycle is £390.', business.rep);
  await shares(business, { staffShare: 100 });
  await business.say('The City bicycle is £380.', business.rep);
  await work(business);
  const { rows } = await reviews(business);
  expect(rows).toHaveLength(2);
  // Not even a number tells the writer about a finding that nobody confirmed.
  expect((await reviews(business, { state: 'mine' }, business.rep)).quality.waiting).toBeUndefined();
  for (const { findings } of rows)
    await settle(business, {
      action: 'decide',
      review: findings[0].id,
      decision: 'accepted',
      reason: 'The list says £400',
    });
  const own = await reviews(business, { state: 'mine' }, business.rep);
  expect(own.rows.map(({ text }) => text)).toEqual(['The City bicycle is £380.']);
  expect(own.quality).toMatchObject({ judged: 1, wrong: 1 });
});

test('PH-Q5 · a reply is either right or wrong, whatever was decided first, and one error is reported once', async () => {
  const business = await withAgent('Twice');
  const { versions } = await publish(business, 0, polite);
  const [{ id: broken }] = versions[0].rules;
  await shares(business, { staffShare: 100 });
  const { id: message } = await business.say('It comes with lights.', business.rep);
  const report = {
    action: 'report',
    message,
    category: 'guide',
    excerpt: 'with lights',
    correction: 'With lights and a lock.',
    reason: 'The lock is missing',
    rule: broken,
  };
  const { id: review } = await settle(business, report);
  await expect(settle(business, report)).rejects.toMatchObject({ status: 409, code: 'alreadySettled' });
  const decide = (decision: string, extra: object = {}) =>
    settle(business, { action: 'decide', review, decision, reason: `It is ${decision}`, ...extra });
  await decide('reopened');
  await expect(decide('accepted', { rule: null })).rejects.toMatchObject({ code: 'guideChoose' });
  await decide('dismissed');
  await settle(business, { action: 'clear', message, reason: 'Nobody asked about a lock' });
  await decide('reopened');
  const [open] = (await reviews(business, { message })).rows;
  expect(open.cleared, 'a reply that is judged again is not right any more').toBeNull();
  await decide('accepted', { rule: broken });
  const { rows, quality: seen } = await reviews(business, { state: 'decided' });
  expect(rows).toMatchObject([{ cleared: null, findings: [{ state: 'accepted' }] }]);
  expect(seen).toMatchObject({ judged: 1, wrong: 1 });
});

test('PH-Q5 · a picture that was sent or asked about is part of the exchange', async () => {
  const business = await withAgent('Picture');
  await shares(business, { staffShare: 100 });
  const put = async (direction: string, actor: string | null, name: string) => {
    const [message, file] = [crypto.randomUUID(), crypto.randomUUID()];
    await business.query(
      `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count)
       values ($1,$2,$3,$4,$5,'image/png',900)`,
      [business.id, file, business.conversation, business.owner.id, name],
    );
    await business.query(
      `insert into messages (workspace_id,id,conversation_id,direction,actor,text) values ($1,$2,$3,$4,$5,'')`,
      [business.id, message, business.conversation, direction, actor],
    );
    await business.query('update attachments set message_id=$2,ready_at=now() where id=$1', [file, message]);
    return file;
  };
  await put('incoming', null, 'my-frame.png');
  const file = await put('outgoing', business.rep.id, 'red-bicycle.png');
  await work(business);
  const [reply] = (await reviews(business, { state: 'drawn' })).rows;
  expect(reply.question).toBe('my-frame.png');
  expect(reply.files).toMatchObject([
    { id: file, name: 'red-bicycle.png', media_type: 'image/png', voice: false, ready: true },
  ]);
});

test('PH-Q5 · words typed for a drawn voice note bring its facts, without any AI service', async () => {
  const business = await withAgent('Spoken');
  await sells(business, 'City bicycle', 40000);
  await shares(business, { staffShare: 100 });
  const [message, file] = [crypto.randomUUID(), crypto.randomUUID()];
  await business.query(
    `insert into messages (workspace_id,id,conversation_id,direction,actor,text) values ($1,$2,$3,'outgoing',$4,'')`,
    [business.id, message, business.conversation, business.rep.id],
  );
  const read = async () => (await reviews(business, { message })).rows[0];
  expect(await read(), 'nothing was looked up yet, so nothing is missing').toMatchObject({
    pending: true,
    facts: [],
  });
  await business.query(
    `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count,voice)
     values ($1,$2,$3,$4,'note.ogg','audio/ogg',6000,true)`,
    [business.id, file, business.conversation, business.owner.id],
  );
  await business.query('update attachments set message_id=$2,ready_at=now() where id=$1', [file, message]);
  await work(business);
  expect(await read()).toMatchObject({ pending: false, facts: [] });
  await actTranscript(business.owner.id, business.id, {
    action: 'save-transcript',
    file,
    text: 'The City bicycle is £400',
  });
  await work(business);
  expect((await read()).facts[0]).toMatchObject({ kind: 'offer', title: 'City bicycle', amounts: [40000] });
});

test('PH-Q5 · erasing a customer takes the facts and the reasons with it, and nobody has to judge what is gone', async () => {
  const business = await withAgent('Erase');
  await sells(business, 'City bicycle', 40000);
  await shares(business, { staffShare: 100 });
  const { id } = await business.say('The City bicycle is £400.', business.rep);
  await business.say('The one that Pat Private asked about.', business.rep);
  await work(business);
  await settle(business, { action: 'clear', message: id, reason: 'Said to Pat Private before' });
  const third = await business.say('Come at noon.', business.rep);
  await settle(business, {
    action: 'report',
    message: third.id,
    category: 'condition',
    excerpt: 'noon',
    correction: 'Pat Private comes at one.',
    reason: 'Pat Private said one.',
  });
  expect((await reviews(business)).waiting).toMatchObject({ drawn: 1 });
  const [{ contact }] = await business.query<{ contact: string }>(
    'select contact_id contact from conversations where id=$1',
    [business.conversation],
  );
  await businessData(business.owner.id, business.id, dataAction.parse({ action: 'forget', contact }));
  for (let turn = 0; turn < 10; turn++) {
    await asOwner('update jobs set run_at=now() where workspace_id=$1 and failed_at is null', [business.id]);
    await runJobs({ 'customer.forget': handlers['customer.forget'] });
  }
  expect(
    await business.query('select compared,cleared_reason from message_checks where message_id=$1', [id]),
  ).toEqual([{ compared: [], cleared_reason: '[erased]' }]);
  const { waiting } = await reviews(business);
  expect(waiting).toEqual({ open: 0, drawn: 0, answered: 0 });
  expect((await reviews(business, { state: 'drawn' })).rows).toEqual([]);
  expect((await readWorkspace(business.owner.id, business.id)).reviews).toBe(0);
  for (const table of ['tenant_audit', 'message_checks', 'reviews', 'review_decisions'])
    expect(
      await business.query(`select 1 from ${table} t where to_jsonb(t)::text ~ 'Pat Private'`),
      table,
    ).toEqual([]);
});

test('PH-B02 · a wrong price in a message written ahead is found against the price when it left', async () => {
  const business = await withAgent('Ahead');
  await checked(business);
  await sells(business, 'City bicycle', 40000);
  await planned(business, business.rep, 'The City bicycle is £400.');
  await work(business);
  expect((await reviews(business)).rows).toEqual([]);
  // Right on the day it was written, and wrong on the day it is sent.
  await sells(business, 'City bicycle', 45000);
  await planned(business, business.rep, 'The City bicycle is £400.');
  await work(business);
  const { rows } = await reviews(business);
  expect(rows).toMatchObject([
    {
      planned: true,
      staff: business.rep.name,
      findings: [{ category: 'expiry', state: 'open', found_by: 'rule' }],
    },
  ]);
  expect(rows[0].findings[0].correction).toContain('£450');
});

test('PH-B02 · an offer is right until it ends and wrong after it', async () => {
  const business = await withAgent('Ending');
  await checked(business);
  await sells(business, 'City bicycle', 40000);
  await asOwner(
    `update products set price_until=now()+interval '1 hour' where workspace_id=$1 and name='City bicycle'`,
    [business.id],
  );
  await business.say('The City bicycle is £400.', business.rep);
  await work(business);
  expect((await reviews(business)).rows).toEqual([]);
  await asOwner(
    `update products set price_until=now()-interval '1 second' where workspace_id=$1 and name='City bicycle'`,
    [business.id],
  );
  await business.say('The City bicycle is still £400.', business.rep);
  await work(business);
  expect((await reviews(business)).rows).toMatchObject([
    { text: 'The City bicycle is still £400.', findings: [{ category: 'expiry' }] },
  ]);
});

test('PH-B02 · the AI service reads the stated share, and the rules look at every reply', async () => {
  const business = await withAgent('Share');
  const service = await checked(business);
  await sells(business, 'City bicycle', 40000);
  await shares(business, { checkShare: 0 });
  await business.say('The City bicycle is £390.', business.rep);
  await work(business);
  expect(service.asked).toEqual([]);
  const { rows, quality: seen, shares: shown } = await reviews(business);
  expect(rows).toMatchObject([{ reason: 'outsideShare', findings: [{ category: 'price' }] }]);
  expect(seen).toMatchObject({ sent: 1, checked: 0, partial: 1 });
  expect(shown.checkShare).toBe(0);
  await shares(business, { checkShare: 100 });
  await business.say('You are welcome.', business.rep);
  await work(business);
  expect(service.asked).toHaveLength(1);
});

test('PH-B02 · a link that is not approved is flagged, and an old one names the new one', async () => {
  const business = await withAgent('Link');
  await checked(business);
  const said = async (text: string) => {
    const { id } = await business.say(text, business.rep);
    await work(business);
    return (await reviews(business, { message: id })).rows[0];
  };
  // Before the business approved any link, none can be wrong.
  expect((await said('See https://shop.example/any')).findings).toEqual([]);

  const save = (fields: object) =>
    approvedLinks(
      business.owner.id,
      business.id,
      linkAction.parse({
        action: 'save',
        purpose: 'other',
        title: 'Sizes',
        needs: null,
        product: null,
        ...fields,
      }),
    );
  const { links } = await save({ url: 'https://shop.example/sizes' });
  const right = await said('Here: www.shop.example/sizes/?utm_source=chat.');
  expect(right.findings).toEqual([]);
  expect(right.facts.filter(({ kind }) => kind === 'link')).toMatchObject([
    { title: 'Sizes', body: 'https://shop.example/sizes' },
  ]);
  expect((await said('Or https://elsewhere.example/sizes.')).findings).toMatchObject([
    {
      category: 'link',
      excerpt: 'https://elsewhere.example/sizes',
      evidence: [],
      correction: null,
      found_by: 'rule',
    },
  ]);
  await save({ link: links[0].link_id, url: 'https://shop.example/fit' });
  // The exact old address is refused before it leaves. Typed another way it goes out, and is found here.
  expect((await said('Here: www.shop.example/sizes')).findings).toMatchObject([
    {
      category: 'link',
      confidence: 'high',
      correction: 'https://shop.example/fit',
      evidence: [{ over: 'replaced' }, { over: null, body: 'https://shop.example/fit' }],
    },
  ]);

  // The payment page of this chat is ours, and the customer may be sent back their own link.
  await sells(business, 'City bicycle', 40000);
  const [item] = (await readWorkspace(business.owner.id, business.id)).products!;
  const quote = await act(business.rep, business.id, {
    action: 'quote',
    opportunity: await business.deal('City bicycle', business.rep),
    product: item.id,
  });
  expect((await said(quote.url)).findings).toEqual([]);
  // The page of another customer's payment is refused here, but a phone can still send it.
  const phone = crypto.randomUUID();
  await business.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text,sent_from) values ($1,$2,$3,'outgoing',$4,'phone')`,
    [business.id, phone, business.conversation, quote.url.replace(quote.ref, '0'.repeat(quote.ref.length))],
  );
  await work(business);
  expect((await reviews(business, { message: phone })).rows[0].findings).toMatchObject([
    { category: 'link' },
  ]);
  await business.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming','Like https://pictures.example/red?')`,
    [business.id, business.conversation],
  );
  expect((await said('Yes, like https://pictures.example/red')).findings).toEqual([]);
});

test('PH-B02 · an address without https is a link too, since a phone opens it', () => {
  expect(linksIn('See bit.ly/2xYz, shop.com or red.shop.co.uk/a.')).toEqual([
    'bit.ly/2xYz',
    'shop.com',
    'red.shop.co.uk/a',
  ]);
  expect(
    linksIn('Write to me@shop.com or first.last@shop.com. Red and/or blue.Thanks for 1.5/2 e.g. this'),
  ).toEqual([]);
  expect(linksIn('https://shop.com/a?b=c.com')).toEqual(['https://shop.com/a?b=c.com']);
  expect(linksIn('shop.com.evil.ru/a'), 'never read as the shorter address').not.toContain('shop.com');
});

test('PH-B02 · links are read as people type them', () => {
  expect(linksIn('See (https://a.example/x), www.b.example. وهذا https://c.example/ي؟')).toEqual([
    'https://a.example/x',
    'www.b.example',
    'https://c.example/ي',
  ]);
  const known = {
    listed: [
      {
        link: 'https://a.example/x?size=2',
        title: 'X',
        at: '',
        until: null,
        id: 'x',
        version: 1,
        over: null,
      },
    ],
    open: [],
    leaving: ['shop.example/unsubscribe'],
  };
  const wrong = (text: string) => checkLinks(text, known).map(({ excerpt }) => excerpt);
  expect(wrong('http://WWW.a.example/x/?size=2&utm_campaign=y#top')).toEqual([]);
  expect(wrong('https://a.example/x?size=3')).toEqual(['https://a.example/x?size=3']);
  expect(wrong('https://shop.example/unsubscribe/abc')).toEqual([]);
  expect(wrong('https://a.example.evil.example/x?size=2')).toHaveLength(1);
});
