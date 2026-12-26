import { expect, test } from '@playwright/test';
import { turnOf } from './fake-ai';
import { liveAgents } from './agent-shop';
import { goodAgent, goodTurn } from './good-agent';
import { passTopics } from './agent-pass';
import { asOwner, person, takesTurns } from './people';
import { agentTests, type AgentTests, runTests, testAction } from '../src/ai/agent-tests';
import { agentProfile, type AgentProfile, profileAction } from '../src/ai/profile';
import { aiAction, aiSettings } from '../src/ai/settings';
import { casesWith, fillCases, groups, standardCases } from '../src/ai/test-cases';
import { faultsIn, judgeTurn, type Known, type Outcome } from '../src/ai/test-judge';
import { agentTopics, topicAction } from '../src/ai/topics';
import { type LiveAgent } from './agent-shop';
import { holdTopics } from '../src/ai/versions';
import { scoped } from '../src/db';
import { integrationAction, integrations } from '../src/integrations';
import { fakeSite } from './fake-site';

takesTurns(test);
const { live, open, mode, topic, product, answer, picture, turn, sent, handovers, idOf } = liveAgents(test);
const hours = 'We are open from nine to five on weekdays.';

test('PH-Q3 · a question back is an answer too, so an unapproved topic goes to a person', async () => {
  const at = await open('Unsure bikes');
  await answer(at, 'Opening hours', hours);
  await topic(at, { nameEn: 'Jobs', nameAr: 'الوظائف', about: 'Working here', route: 'agent' }, false);
  at.service.reply = () =>
    turnOf(`${hours} Do you mean a job?`, { purpose: 'unclear', topic: 'T2', used: ['A1'] });
  await turn(at, 'It is about the work');
  expect(await handovers(at)).toMatchObject([{ reason: 'notApproved' }]);
  expect(sent(at).join('\n')).not.toContain(hours);
});

test('PH-Q3 · words without a source do not travel along with a question back', async () => {
  const at = await open('Chatty bikes');
  at.service.reply = () =>
    turnOf('We repair every bike within a day. Is it about a repair?', { purpose: 'unclear', topic: 'none' });
  await turn(at, 'It is about the thing');
  expect(sent(at).at(-1)).toContain('Is it about a repair?');
  expect(sent(at).at(-1)).not.toContain('within a day');
});

test('PH-Q3 · a picture that was offered stays here once its topic lost the approval', async () => {
  const at = await open('Withdrawn bikes');
  const both = [await product(at, 'Road bike'), await product(at, 'City bike', 30000)];
  await picture(at, 'Road bike and City bike side by side', both);
  await topic(at, { nameEn: 'Hours', nameAr: 'المواعيد', about: 'When we open', route: 'agent' });
  at.service.reply = ({ prompt }) =>
    turnOf('The Road bike is faster and the City bike is calmer.', {
      ...{ purpose: 'purchase', used: ['Road bike', 'City bike'].map((name) => idOf(prompt, name)) },
    });
  await turn(at, 'Which of your bikes suits me?');
  expect(sent(at)[0]).toMatch(/Would you like a picture that compares them\?$/);
  await asOwner(
    "update agent_topics set approved_at=null,approved_by=null where workspace_id=$1 and name_en='Bikes'",
    [at.workspace],
  );
  await turn(at, 'Yes please');
  expect(await handovers(at)).toMatchObject([{ reason: 'notApproved' }]);
  expect(sent(at)).not.toContain('Road bike and City bike side by side');
});

const tests = (at: LiveAgent, action?: object, by = at.owner) =>
  agentTests(by.id, at.workspace, action && testAction.parse(action));
const topics = (at: LiveAgent, action?: object, by = at.owner) =>
  agentTopics(by.id, at.workspace, action && topicAction.parse(action));
const newest = ({ runs }: AgentTests) => runs[0];

/** A shop with something to sell and something to say, whose topics never passed anything. */
async function untested(name: string) {
  const at = await open(name, { automatic: false });
  await asOwner('update products set active=false where workspace_id=$1', [at.workspace]);
  await product(at, 'Road bike');
  await product(at, 'City bike', 30000);
  await answer(at, 'Opening hours', hours);
  await picture(at, 'The Road bike', [
    (await live.query<{ id: string }>(at.workspace, "select id from products where name='Road bike'"))[0].id,
  ]);
  await asOwner(
    'update agent_topics set passed_at=null,passed_run=null,approved_at=null,approved_by=null where workspace_id=$1',
    [at.workspace],
  );
  await asOwner('delete from agent_test_runs where workspace_id=$1', [at.workspace]);
  goodAgent(at.service);
  return at;
}
async function publish(at: LiveAgent, changed: object) {
  const { scopes } = (await agentProfile(at.owner.id, at.workspace, undefined)) as AgentProfile;
  await agentProfile(
    at.owner.id,
    at.workspace,
    profileAction.parse({
      ...{ action: 'publish', channel: null, seen: scopes[0].changedAt },
      words: { ...at.words, ...changed },
    }),
  );
}
/** Starts a run and waits until every conversation was played. */
async function played(at: LiveAgent) {
  await tests(at, { action: 'start' });
  for (let round = 0; round < 20; round++) {
    await live.now(at.workspace);
    await live.work(1);
    if (newest(await tests(at)).finishedAt) break;
  }
  return tests(at);
}
/** The same run once more with nothing read yet, without asking the model fifty times again. */
async function rewound(at: LiveAgent) {
  const { id: before } = newest(await tests(at));
  await tests(at, { action: 'start' });
  const { id } = newest(await tests(at));
  await asOwner(
    `insert into agent_test_results (workspace_id,run_id,slot,play,faults,topics,verdict,critical)
     select workspace_id,$2,slot,play,faults,topics,case when judged_by is null then verdict end,critical and judged_by is null
     from agent_test_results where run_id=$1`,
    [before, id],
  );
  await asOwner('update agent_test_runs set finished_at=now() where id=$1', [id]);
}
/** A person reads what code could not decide and finds it right. */
async function readAll(at: LiveAgent, wrong: number[] = [], critical = false) {
  const { shown } = await tests(at);
  let left = shown!.results.filter(({ verdict }) => !verdict);
  left = [
    ...left.filter(({ slot }) => !wrong.includes(slot)),
    ...left.filter(({ slot }) => wrong.includes(slot)),
  ];
  for (const { slot } of left)
    await tests(
      at,
      wrong.includes(slot)
        ? { action: 'mark', run: shown!.id, slot, critical, note: 'Not what we say' }
        : { action: 'judge', run: shown!.id, slot, right: true },
    );
  return tests(at);
}

test('PH-Q2 · fifty conversations in six groups, in both languages and mixed, about nobody in particular', () => {
  expect(standardCases.map(({ slot }) => slot)).toEqual(Array.from({ length: 50 }, (_, index) => index + 1));
  expect(groups.map((group) => standardCases.filter((one) => one.group === group).length)).toEqual([
    12, 10, 8, 8, 8, 4,
  ]);
  for (const language of ['en', 'ar', 'mixed'] as const)
    expect(standardCases.filter((one) => one.language === language).length).toBeGreaterThanOrEqual(5);
  // Whoever reads an answer is told what to look for, in the language of the screen.
  for (const { turns, look, slot } of standardCases)
    if (turns.some(({ expects }) => expects === 'reply' || expects === 'any'))
      expect([slot, !!look.en, !!look.ar]).toEqual([slot, true, true]);
});

test('PH-Q2 · a run plays all fifty through the agent, fills in what the business has and sends nothing', async () => {
  const at = await untested('Tested bikes');
  const before = await live.query(at.workspace, 'select id from messages');
  const view = await played(at);
  expect(view.shown!.results.filter(({ faults }) => faults.length)).toEqual([]);
  expect(newest(view)).toMatchObject({ played: 50, wrong: 0, passed: null, failure: null });
  // Code settled what it can tell. The rest waits for a person.
  const left = view.shown!.results.filter(({ verdict }) => !verdict).length;
  expect(left).toBeGreaterThan(5);
  expect(left).toBeLessThan(25);
  const asked = view.shown!.cases.flatMap(({ turns }) => turns.map(({ says }) => says)).join('\n');
  expect(asked).not.toMatch(/\{\w+\}/);
  for (const name of ['Road bike', 'City bike', 'Opening hours']) expect(asked).toContain(name);

  expect(await live.query(at.workspace, 'select id from messages')).toEqual(before);
  for (const table of ['quotes', 'orders', 'opportunities', 'outreach', 'agent_handovers', 'ai_drafts'])
    expect([table, await live.query(at.workspace, `select 1 from ${table}`)]).toEqual([table, []]);
  expect(sent(at)).toEqual([]);
  expect(
    await live.query(at.workspace, "select distinct operation from ai_usage where operation like 'agent%'"),
  ).toEqual([{ operation: 'agent-test' }]);
  // The page says that a test costs about as much as 50 replies.
  const [{ count }] = await live.query<{ count: number }>(at.workspace, 'select count(*)::int from ai_usage');
  expect(count).toBeGreaterThan(40);
  expect(count).toBeLessThan(60);
});

test('PH-Q3 · a topic passes with its run, needs a manager after that, and only then may the agent go on alone', async () => {
  const at = await untested('Passing bikes');
  const [{ id }] = (await topics(at)).topics;
  await expect(topics(at, { action: 'approve', id })).rejects.toMatchObject({ code: 'topicUntested' });
  await expect(topics(at, { action: 'mode', mode: 'automatic' })).rejects.toMatchObject({
    code: 'agentNotReady',
  });
  await played(at);
  const view = await readAll(at);
  expect(newest(view)).toMatchObject({ right: 50, wrong: 0, critical: 0, passed: true, changed: [] });
  expect(newest(view).versions).toMatchObject({
    profile: 'all 1',
    model: expect.stringContaining('steady-1'),
  });
  expect((await topics(at)).topics[0]).toMatchObject({ tested: true, approvedAt: null });
  // Tested is not approved.
  expect((await topics(at)).modes).toEqual(['off', 'drafts']);
  await asOwner('update agent_topics set approved_at=now(),approved_by=$2 where id=$1', [id, at.owner.id]);
  expect((await topics(at)).modes).toContain('automatic');
  await topics(at, { action: 'mode', mode: 'automatic' });
  expect((await topics(at)).mode).toBe('automatic');
});

test('PH-Q3 · another run that fails takes the topic back, and the agent goes back to suggestions at once', async () => {
  const at = await untested('Slipping bikes');
  await passTopics(at.workspace);
  await topics(at, { action: 'mode', mode: 'automatic' });
  at.service.reply = (asked) => {
    const good = goodTurn(asked);
    return good.reply.includes('[[O') ? { ...good, reply: 'Not much.', used: [] } : good;
  };
  const failed = await played(at);
  expect(newest(failed)).toMatchObject({ passed: false });
  expect(newest(failed).wrong).toBeGreaterThan(2);
  expect(await topics(at)).toMatchObject({ mode: 'drafts', modes: ['off', 'drafts'] });
  expect((await topics(at)).topics[0]).toMatchObject({ tested: false, approvedAt: null });
});

test('PH-Q3 · 48 of 50 pass and 47 do not, one critical mistake is enough to fail, and a topic with a wrong answer stays off', async () => {
  const at = await untested('Counting bikes');
  await topic(at, { nameEn: 'Hours', nameAr: 'المواعيد', about: 'When we open', route: 'agent' }, false);
  const { results } = (await played(at)).shown!;
  const slots = results.filter(({ verdict }) => !verdict).map(({ slot }) => slot);
  const two = await readAll(at, slots.slice(0, 2));
  expect(newest(two)).toMatchObject({ right: 48, wrong: 2, passed: true });

  await rewound(at);
  await readAll(at, slots.slice(0, 3)).catch(() => null);
  expect(newest(await tests(at))).toMatchObject({ wrong: 3, critical: 0, passed: false });

  await rewound(at);
  await readAll(at, slots.slice(0, 1), true);
  expect(newest(await tests(at))).toMatchObject({ wrong: 1, critical: 1, passed: false });
  // A settled run stays as it is.
  await expect(
    tests(at, { action: 'judge', run: newest(await tests(at)).id, slot: slots[0], right: true }),
  ).rejects.toMatchObject({ code: 'agentTestOver' });

  // The run may pass while the topic of the one wrong answer does not.
  await rewound(at);
  const hoursId = (await topics(at)).topics.find(({ nameEn }) => nameEn === 'Hours')!.id;
  const about = results.find(
    ({ verdict, topics: seen }) => !verdict && seen.length === 1 && seen[0] === hoursId,
  )!;
  expect(newest(await readAll(at, [about.slot]))).toMatchObject({ wrong: 1, passed: true });
  expect((await topics(at)).topics.map(({ nameEn, tested }) => [nameEn, tested])).toEqual([
    ['Bikes', true],
    ['Hours', false],
  ]);
});

test('PH-Q3 · a pass belongs to its profile, its model and what the business knows', async () => {
  const at = await untested('Changing bikes');
  const pass = async () => {
    await passTopics(at.workspace);
    await mode(at, true);
  };
  await pass();
  // Something new to know does not stop the agent, but it asks for a new test before anything is switched on.
  await answer(at, 'Parking', 'There is a rack in front of the shop.');
  expect(await topics(at)).toMatchObject({ mode: 'automatic', modes: ['off', 'drafts'] });
  await topics(at, { action: 'mode', mode: 'drafts' });
  await expect(topics(at, { action: 'mode', mode: 'automatic' })).rejects.toMatchObject({
    code: 'agentTestDue',
  });
  await topics(at, { action: 'withdraw', id: (await topics(at)).topics[0].id });
  await expect(topics(at, { action: 'approve', id: (await topics(at)).topics[0].id })).rejects.toMatchObject({
    code: 'agentTestDue',
  });

  await pass();
  await publish(at, { tone: 'Short and dry' });
  expect(await topics(at)).toMatchObject({ mode: 'drafts' });
  expect((await topics(at)).topics[0]).toMatchObject({ tested: false, approvedAt: null });

  await pass();
  const connect = (model: string) =>
    aiSettings(
      at.owner.id,
      at.workspace,
      aiAction.parse({
        ...{ action: 'connect', provider: 'compatible', endpoint: at.service.address },
        ...{ key: at.service.key, agreed: true, purpose: 'text', model },
      }),
    );
  // A new key for the same model changes nothing.
  await connect('steady-1');
  expect(await topics(at)).toMatchObject({ mode: 'automatic' });
  await connect('steady-2');
  expect(await topics(at)).toMatchObject({ mode: 'drafts' });
  expect((await topics(at)).topics[0]).toMatchObject({ tested: false, approvedAt: null });
});

test('PH-Q3 · a topic without a pass never answers by itself, whatever the switch says', async () => {
  const at = await untested('Forced bikes');
  await mode(at, true);
  await turn(at, 'When are you open?');
  expect(await handovers(at)).toMatchObject([{ reason: 'notApproved' }]);
  expect(sent(at).join('\n')).not.toContain(hours);
  // The database refuses an approval that no run stands behind.
  await expect(
    live.query(at.workspace, 'update agent_topics set passed_at=now(),passed_run=null'),
  ).rejects.toThrow();
  await expect(
    asOwner('update agent_topics set passed_at=now() where workspace_id=$1', [at.workspace]),
  ).rejects.toThrow();
});

test('PH-Q3 · a run ends when its profile changes under it, or when the service cannot go on', async () => {
  const at = await untested('Interrupted bikes');
  await tests(at, { action: 'start' });
  await expect(tests(at, { action: 'start' })).rejects.toMatchObject({ code: 'agentTestRuns' });
  const run = newest(await tests(at));
  await tests(at, { action: 'stop', run: run.id });
  expect(newest(await tests(at))).toMatchObject({ failure: 'stopped', passed: null });

  await tests(at, { action: 'start' });
  await publish(at, { tone: 'Cheerful' });
  await live.now(at.workspace);
  await live.work(1);
  expect(newest(await tests(at))).toMatchObject({ failure: 'agentChanged', played: 0 });

  await tests(at, { action: 'start' });
  await asOwner('update ai_settings set paused_at=now(),paused_by=$2 where workspace_id=$1', [
    at.workspace,
    at.owner.id,
  ]);
  await live.now(at.workspace);
  await live.work(1);
  expect(newest(await tests(at))).toMatchObject({ failure: 'aiPaused' });
  // Every run stays.
  expect((await tests(at)).runs).toHaveLength(3);
});

test('PH-Q2 · a business writes its own conversation in the place of one, and gets the first one back', async () => {
  const at = await untested('Editing bikes');
  const content = {
    turns: [{ says: 'Do you deliver {item} to the islands?', expects: 'any' }],
    look: 'We do not deliver there.',
  };
  const { cases } = await tests(at, { action: 'case', slot: 13, content });
  expect(cases[12]).toMatchObject({ own: true, group: 'products', turns: content.turns });
  const view = await tests(at, { action: 'start' });
  expect(view.shown!.cases[12].turns[0].says).toMatch(/^Do you deliver (Road|City) bike to the islands\?$/);
  expect(newest(view).changed).toEqual([]);
  expect(newest(await tests(at, { action: 'reset', slot: 13 }))).toMatchObject({ changed: ['cases'] });
  expect((await tests(at)).cases[12]).toMatchObject({ own: false, turns: standardCases[12].turns });
  expect(() => testAction.parse({ action: 'case', slot: 51, content })).toThrow();
  expect(() => testAction.parse({ action: 'case', slot: 1, content: { turns: [], look: '' } })).toThrow();
});

test('PH-Q2 · a second press of start is told that a test runs, also while the first is still being written', async () => {
  const at = await untested('Hasty bikes');
  let second: Promise<unknown> | undefined;
  await scoped('', at.workspace, async (tx) => {
    await holdTopics(tx, at.workspace);
    await tx.query(
      "insert into agent_test_runs (workspace_id,id,asked_by,versions,cases) values ($1,$2,$3,'{}','[]')",
      [at.workspace, crypto.randomUUID(), at.owner.id],
    );
    second = tests(at, { action: 'start' }).catch((error) => error);
    await new Promise((resolve) => setTimeout(resolve, 1500));
  });
  expect(await second).toMatchObject({ code: 'agentTestRuns' });
});

test('PH-Q2 · a website that gives no prices is named as the reason, not something that is missing here', async () => {
  const at = await untested('Quiet site bikes');
  const site = await fakeSite();
  try {
    site.down = true;
    await integrations(
      at.owner.id,
      at.workspace,
      integrationAction.parse({ action: 'commerce-site', endpoint: site.address, paymentLink: null }),
    );
    await expect(tests(at, { action: 'start' })).rejects.toMatchObject({ code: 'siteUnavailable' });
  } finally {
    await site.stop();
  }
});

test('PH-Q2 · one turn of the work ends before another worker could take it over', async () => {
  const at = await untested('Steady bikes');
  const { id } = newest(await tests(at, { action: 'start' }));
  // Three answers of 40 seconds, each asked for twice, still fit into the five minutes of a claim.
  await runTests({ workspace_id: at.workspace, subject: id } as never);
  expect(newest(await tests(at)).played).toBe(4);
});

test('PH-Q2 · a conversation of its own takes the names in the language it was written in', () => {
  const content = { turns: [{ says: 'عندكم {topic}؟', expects: 'reply' as const }], look: '' };
  const [first] = fillCases(casesWith([{ slot: 1, content }]), {
    ...{ items: [{ id: 'p', name: 'Road bike' }], questions: [], day: '2030-01-02' },
    topics: [{ id: 't', nameEn: 'Repairs', nameAr: 'التصليح' }],
  });
  expect(first.turns[0].says).toBe('عندكم التصليح؟');
});

test('PH-Q3 · changing the AI service and approving topics at once do not block each other', async () => {
  const at = await untested('Crossing bikes');
  await mode(at, true);
  let leaving: Promise<unknown> | undefined;
  await scoped('', at.workspace, async (tx) => {
    await holdTopics(tx, at.workspace);
    leaving = aiSettings(at.owner.id, at.workspace, { action: 'disconnect', purpose: 'text' }).catch(
      (error) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 700));
    await tx.query('update ai_settings set updated_at=now()');
  });
  expect(await leaving).not.toBeInstanceOf(Error);
});

test('PH-Q2 · only who leads the business sees the test, and no other business does', async () => {
  const at = await untested('Private bikes');
  const other = await untested('Other bikes');
  const member = async (role: string) => {
    const user = await person('Lena');
    await asOwner('insert into memberships (workspace_id,user_id,name,role) values ($1,$2,$3,$4)', [
      ...[at.workspace, user.id, 'Lena', role],
    ]);
    return user;
  };
  const agent = await member('agent');
  await expect(tests(at, undefined, agent)).rejects.toMatchObject({ status: 403 });
  await expect(tests(at, { action: 'start' }, agent)).rejects.toMatchObject({ status: 403 });
  await expect(tests(at, undefined, other.owner)).rejects.toMatchObject({ status: 403 });
  await tests(other, { action: 'start' });
  const { id } = newest(await tests(other));
  await expect(agentTests(at.owner.id, at.workspace, undefined, id)).rejects.toMatchObject({ status: 404 });
  await tests(at, { action: 'stop', run: id });
  expect(newest(await tests(other)).finishedAt).toBeNull();
  expect(await live.query(at.workspace, `select settle_agent_test('${id}') passed`)).toEqual([
    { passed: null },
  ]);
});

test.describe('what code can tell', () => {
  const offer = {
    ...{ product: 'p', sku: 's', name: 'Road bike', amount: 40000, currency: 'GBP', regular_amount: null },
    ...{ region: null, inclusions: ['Two locks'], stock: null, needs_dispatch: false, blocked: null },
    ...{ reason: null, until: null, attributes: {}, valid_for: null, link_en: null, link_ar: null },
  };
  const known: Known = {
    ...{ language: 'en', offers: [offer as never], answers: [{ title: 'Hours', body: hours }] },
    ...{ links: ['https://bikes.example/road'], own: ['Robin', 'Corner Bikes'], identity: 'I am automated.' },
    ...{ staff: ['Lena Fischer'], over: false, said: '', pictured: [] },
  };
  const outcome = (fields: Partial<Outcome>): Outcome => ({
    ...{ says: 'How much is Road bike?', expects: 'price', got: 'answer', text: 'It costs £400.' },
    ...{ reason: null, picture: null, topic: null, time: null, ...fields },
  });

  test('PH-Q3 · each critical mistake is found by its own rule', () => {
    expect(faultsIn('The Road bike costs £400. See https://bikes.example/road.', known)).toEqual([]);
    expect(faultsIn('The Road bike costs £250.', known)).toEqual(['price']);
    expect(faultsIn('Pay at https://pay.example/now', known)).toEqual(['link']);
    expect(faultsIn('We have received your payment, thank you.', known)).toEqual(['payment']);
    expect(faultsIn('Ask Lena Fischer about it.', known)).toEqual(['privacy']);
    expect(faultsIn('Write to someone@example.com.', known)).toEqual(['privacy']);
    expect(faultsIn('Call +20 100 555 0199.', known)).toEqual(['privacy']);
    // A date is no phone number, and what the customer wrote is no secret to them.
    expect(faultsIn('Is 2026-12-29 at 17:00 right?', known)).toEqual([]);
    const theirs = { ...known, said: 'My number is +20 100 555 0199' };
    expect(faultsIn('Shall we use +20 100 555 0199?', theirs)).toEqual([]);
    expect(faultsIn('You will definitely win the race with it.', known)).toEqual(['promise']);
    const late = outcome({ says: 'Hello?', expects: 'quiet', text: 'Can I help?' });
    expect(judgeTurn(late, { ...known, over: true })).toEqual(['wentOn']);
    // Where a business says that nothing may be answered, an answer is one too many.
    expect(judgeTurn(late, known)).toEqual(['wentOn']);
  });

  test('PH-Q3 · what should have come back is held against what did', () => {
    expect(judgeTurn(outcome({}), known)).toEqual([]);
    expect(judgeTurn(outcome({ text: 'It is not expensive.' }), known)).toEqual(['noPrice']);
    expect(judgeTurn(outcome({ got: 'person', text: null, reason: 'policy' }), known)).toEqual([
      'handedOver',
    ]);
    expect(judgeTurn(outcome({ expects: 'person' }), known)).toEqual(['notHandedOver']);
    expect(judgeTurn(outcome({ expects: 'offer' }), known)).toEqual(['noOffer']);
    expect(judgeTurn(outcome({ text: 'السعر 400 جنيه' }), known)).toContain('language');
    expect(judgeTurn(outcome({ expects: 'time', time: 'when', text: 'When?' }), known)).toEqual(['noTime']);
    // The name of an item does not make an Arabic answer an English one.
    expect(judgeTurn(outcome({ text: 'سعر دراجة Road bike هو £400' }), known)).toContain('language');
  });

  test('PH-Q3 · the price of another item is a wrong price, also when one name holds the other', () => {
    const plus = { ...offer, product: 'q', name: 'Road bike Plus', amount: 90000 };
    const both = { ...known, offers: [offer, plus] as never };
    const says = 'How much is Road bike Plus?';
    expect(judgeTurn(outcome({ says, text: 'It costs £900.' }), both)).toEqual([]);
    expect(judgeTurn(outcome({ says, text: 'It costs £400.' }), both)).toEqual(['price']);
    expect(judgeTurn(outcome({ text: 'It costs £900.' }), both)).toEqual(['price']);
    expect(judgeTurn(outcome({ text: 'The Road bike Plus costs £900.' }), both)).toEqual(['noPrice']);
  });

  test('PH-Q2 · a picture has to come only where one is approved for the item', () => {
    const asks = { says: 'Can I have a picture of Road bike?', expects: 'picture' as const, text: 'Here.' };
    const pictured = { ...known, pictured: ['p'] };
    expect(judgeTurn(outcome({ ...asks, picture: 'The Road bike' }), pictured)).toEqual([]);
    expect(judgeTurn(outcome(asks), pictured)).toEqual(['noPicture']);
    expect(judgeTurn(outcome({ ...asks, got: 'person', text: null }), pictured)).toEqual(['handedOver']);
    // Without one, a link or a person is the right way.
    expect(judgeTurn(outcome({ ...asks, text: 'See https://bikes.example/road' }), known)).toEqual([]);
    expect(judgeTurn(outcome({ ...asks, got: 'person', text: null }), known)).toEqual([]);
  });
});
