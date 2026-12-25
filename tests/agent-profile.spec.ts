import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { draftOf, type FakeAi, fakeAi } from './fake-ai';
import { liveShops } from './live-shop';
import { asOwner, person, takesTurns, type User } from './people';
import { answerAction, approvedAnswers } from '../src/ai/answers';
import { draftAction, draftReply, passOn } from '../src/ai/drafts';
import { asksWho, faultIn, greet, introducesItself, usualWords, voiceIn } from '../src/ai/greeting';
import { type AgentProfile, agentProfile, profileAction, type Trial } from '../src/ai/profile';
import { aiAction, aiSettings } from '../src/ai/settings';
import { agentTopics, readExamples, topicAction } from '../src/ai/topics';
import { catchUp } from '../src/catch-up';
import { scoped } from '../src/db';
import { languageOf } from '../src/inbound';
import { queueReply } from '../src/outbox';
import { usualPermissions } from '../src/permissions';

takesTurns(test);
const live = liveShops(test);
const services: FakeAi[] = [];
test.afterAll(() => Promise.all(services.map((service) => service.stop())));

type Place = { owner: User; id: string };
const words = {
  nameEn: 'Robin',
  nameAr: 'روبن',
  roleEn: 'bike advisor',
  roleAr: 'مستشار الدراجات',
  brandEn: 'Corner Bikes',
  brandAr: 'دراجات الركن',
  greetingEn: '',
  greetingAr: '',
  identityEn: '',
  identityAr: '',
  language: null,
  dialect: 'standard',
  tone: '',
};
const greeting = "Hi Mona, I'm Robin, bike advisor at Corner Bikes.";

const profile = async (at: Place, fields?: object, user = at.owner) =>
  agentProfile(user.id, at.id, fields && profileAction.parse(fields)) as Promise<AgentProfile>;
const topics = async (at: Place, fields?: object, user = at.owner) =>
  agentTopics(user.id, at.id, fields && topicAction.parse(fields));
const seenIn = (overview: AgentProfile, channel: string | null = null) =>
  overview.scopes.find((scope) => scope.channel === channel)?.changedAt ?? null;
const publish = async (at: Place, extra: object = {}, channel: string | null = null) =>
  profile(at, {
    action: 'publish',
    channel,
    seen: seenIn(await profile(at), channel),
    words: { ...words, ...extra },
  });
const tryOut = async (at: Place, extra: object = {}, user = at.owner) =>
  agentProfile(
    user.id,
    at.id,
    profileAction.parse({ action: 'try', words, language: 'en', ...extra }),
  ) as Promise<Trial>;
const ai = (at: Place, fields: object, user = at.owner) => aiSettings(user.id, at.id, aiAction.parse(fields));

async function connect(at: Place, drafts = true) {
  const service = await fakeAi();
  services.push(service);
  await ai(at, {
    action: 'connect',
    purpose: 'text',
    provider: 'compatible',
    endpoint: service.address,
    key: service.key,
    model: 'steady-1',
    agreed: true,
  });
  if (drafts)
    await ai(at, {
      action: 'save',
      drafts: true,
      voice: false,
      checks: 'off',
      textCap: 1_000_000,
      speechMinutes: 60,
    });
  return service;
}
const hears = (business: Shop, text: string) =>
  business.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text) values ($1,gen_random_uuid(),$2,'incoming',$3)`,
    [business.id, business.conversation, text],
  );
const draft = (business: Shop, fields: object = {}, user = business.owner) =>
  draftReply(
    user.id,
    business.id,
    draftAction.parse({ action: 'draft', conversation: business.conversation, ...fields }) as never,
  );
async function colleague(at: Place, name: string, role: string, scope = 'workspace') {
  const user = await person(name);
  await asOwner(
    'insert into memberships (workspace_id,user_id,role,name,permissions,scope) values ($1,$2,$3,$4,$5,$6)',
    [at.id, user.id, role, name, usualPermissions(role), scope],
  );
  return user;
}
async function opened(name: string) {
  const business = await shop(await person(`${name} owner`), name, 'retail');
  await business.query("update contacts set name='Mona Adel'");
  return business;
}

test('PH-W6 · a profile starts empty, is tried and published, and an earlier version comes back', async () => {
  const business = await opened('Corner Bikes');
  const empty = await profile(business);
  expect(empty).toMatchObject({ mayEdit: true, connected: false, numbers: [] });
  expect(empty.scopes).toEqual([{ channel: null, changedAt: null, draft: null, versions: [] }]);
  // Nobody gets a name they did not choose.
  await expect(publish(business, { nameEn: '' })).rejects.toMatchObject({ code: 'agentUnfinished' });

  const half = await profile(business, {
    action: 'save',
    channel: null,
    seen: null,
    words: { ...words, roleAr: '' },
  });
  expect(half.scopes[0]).toMatchObject({ draft: { nameEn: 'Robin', roleAr: '' }, versions: [] });
  // Without a service there is still the part that the app writes itself.
  expect(await tryOut(business)).toMatchObject({
    greeting: "Hi, I'm Robin, bike advisor at Corner Bikes.",
    reply: null,
  });
  await publish(business);
  await publish(business, { greetingEn: 'Good to hear from you, {customer}. {name} from {brand} here.' });
  const both = (await profile(business)).scopes[0];
  expect(both.draft).toBeNull();
  expect(both.versions.map(({ version, current }) => [version, current])).toEqual([
    [2, true],
    [1, false],
  ]);
  // A draft that nobody published is not in force.
  await profile(business, {
    action: 'save',
    channel: null,
    seen: both.changedAt,
    words: { ...words, nameEn: 'Sky' },
  });
  expect((await profile(business)).scopes[0].versions[0].nameEn).toBe('Robin');

  const back = (await profile(business, { action: 'restore', channel: null, version: 1 })).scopes[0];
  expect(back.draft).toBeNull();
  expect(back.versions[0]).toMatchObject({ version: 3, current: true, greetingEn: '', restoredFrom: 1 });
  expect(back.versions).toHaveLength(3);
  await expect(profile(business, { action: 'restore', channel: null, version: 9 })).rejects.toMatchObject({
    status: 404,
  });
  // What was published stays as it was.
  await expect(business.query("update agent_profiles set name_en='Other' where version=1")).rejects.toThrow(
    'a published profile keeps its words',
  );
  const trail = await business.query<{ action: string }>(
    "select action from tenant_audit where action like 'agent.%' order by occurred_at",
  );
  expect(trail.map(({ action }) => action)).toEqual([
    'agent.saved',
    'agent.published',
    'agent.published',
    'agent.saved',
    'agent.restored',
  ]);
});

test('PH-W6 · a trial answers a typed question with the unpublished words and reaches nobody', async () => {
  const business = await opened('Trial Bikes');
  const service = await connect(business, false);
  await act(business.owner, business.id, {
    action: 'product',
    name: 'City bike',
    sku: 'CITY',
    amount: 25000,
  });
  await approvedAnswers(
    business.owner.id,
    business.id,
    answerAction.parse({ action: 'save', kind: 'faq', title: 'Opening hours', body: 'Nine to five.' }),
  );
  await publish(business);
  service.reply = ({ prompt }) => {
    const { offers, approved_answers: answers } = JSON.parse(prompt.split('\n')[1]);
    return draftOf(`The City bike is ${offers.find(({ name }: any) => name === 'City bike').price}.`, [
      answers[0].id,
    ]);
  };
  const before = (await business.chat()).messages.length;
  const trial = await tryOut(business, {
    question: 'How much is the City bike? My mail is mona@example.com',
    words: { ...words, nameEn: 'Sky', tone: 'Short and cheerful, with no exclamation marks.' },
  });
  expect(trial).toMatchObject({
    greeting: "Hi, I'm Sky, bike advisor at Corner Bikes.",
    reply: 'The City bike is £250.',
    sources: [{ kind: 'answer' }, { kind: 'offer' }],
  });
  const [asked] = service.asked;
  expect(asked.system).toContain('Sky');
  expect(asked.system).toContain('Short and cheerful, with no exclamation marks.');
  expect(asked.prompt).not.toContain('mona@example.com');
  expect((await business.chat()).messages).toHaveLength(before);
  expect(await business.query('select 1 from ai_drafts')).toEqual([]);
  expect(await business.query("select operation,state from ai_usage where operation<>'test'")).toEqual([
    { operation: 'preview', state: 'done' },
  ]);
  expect((await profile(business)).scopes[0].versions[0].nameEn).toBe('Robin');
});

test('PH-W6 · only an owner writes the profile, and an old screen does not overwrite a newer draft', async () => {
  const business = await opened('Careful Bikes');
  const manager = await colleague(business, 'Whole manager', 'manager');
  const agent = await colleague(business, 'Shop agent', 'agent');
  const first = await profile(business, { action: 'save', channel: null, seen: null, words });
  expect(await profile(business, undefined, manager)).toMatchObject({ mayEdit: false });
  await expect(profile(business, undefined, agent)).rejects.toMatchObject({ status: 403 });
  for (const action of [
    { action: 'save', channel: null, seen: null, words },
    { action: 'publish', channel: null, seen: null, words },
    { action: 'restore', channel: null, version: 1 },
    { action: 'discard', channel: null },
    { action: 'try', words, language: 'en' },
  ])
    await expect(profile(business, action, manager), action.action).rejects.toMatchObject({ status: 403 });
  await profile(business, {
    action: 'save',
    channel: null,
    seen: seenIn(first),
    words: { ...words, tone: 'Plain' },
  });
  for (const action of ['save', 'publish'])
    await expect(
      profile(business, { action, channel: null, seen: seenIn(first), words }),
    ).rejects.toMatchObject({ code: 'agentMoved' });
  expect((await profile(business, { action: 'discard', channel: null })).scopes[0].draft).toBeNull();
});

test('PH-W6 · a new greeting in one business leaves the other as it was, and a number can speak for itself', async () => {
  const at = await live.shop('Two numbers');
  const place = { owner: at.owner, id: at.workspace };
  const other = await opened('Next door');
  await publish(other);
  const untouched = JSON.stringify((await profile(other)).scopes);
  await publish(place, { greetingEn: 'Welcome, {customer}. I am {name}.' });
  expect(JSON.stringify((await profile(other)).scopes)).toBe(untouched);

  const second = live.server.addInbox(at.account, {
    name: 'Second number',
    channel_type: 'Channel::Whatsapp',
    phone_number: `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`,
  });
  await catchUp({ workspace_id: at.workspace } as never);
  const { numbers } = await profile(place);
  expect(numbers).toHaveLength(2);
  const own = numbers.find(({ name }) => name === 'Second number')!.id;
  await publish(place, { nameEn: 'Sky' }, own);
  const service = await connect(place);
  service.reply = () => draftOf('We open at nine.');
  const answerIn = async (inbox: number, contact: { id: number; name: string; phone_number: string }) => {
    const chat = live.server.chat(at.account, inbox, contact);
    const message = live.server.addMessage(chat, { content: 'When do you open?' });
    await at.deliver(live.server.event('message_created', chat, message));
    const [{ id }] = await live.query<{ id: string }>(
      at.workspace,
      'select id from conversations where external_id=$1',
      [chat.id],
    );
    return (await draftReply(at.owner.id, at.workspace, { conversation: id })).text;
  };
  expect(await answerIn(at.inbox.id, { id: 71, name: 'Mona Adel', phone_number: '+201000000071' })).toBe(
    'Welcome, Mona. I am Robin.\n\nWe open at nine.',
  );
  expect(await answerIn(second.id, { id: 72, name: 'Omar Said', phone_number: '+201000000072' })).toBe(
    "Hi Omar, I'm Sky, bike advisor at Corner Bikes.\n\nWe open at nine.",
  );
  const alone = await profile(place, { action: 'remove', channel: own });
  expect(alone.scopes.find(({ channel }) => channel === own)?.versions.some(({ current }) => current)).toBe(
    false,
  );
  expect(await answerIn(second.id, { id: 73, name: 'Lina Samir', phone_number: '+201000000073' })).toBe(
    'Welcome, Lina. I am Robin.\n\nWe open at nine.',
  );
  await expect(publish(place, {}, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
  await expect(publish(other, {}, own)).rejects.toMatchObject({ status: 404 });
});

test('PH-AI1 · technical labels, a greeting without the name and a denial are refused', async () => {
  const full = words as Parameters<typeof faultIn>[0];
  expect(faultIn(full)).toBeNull();
  for (const [field, text, code] of [
    ['greetingEn', 'Hi [[name]], this is {name}.', 'agentLabels'],
    ['greetingEn', 'Hi {{customer}}, this is {name}.', 'agentLabels'],
    ['greetingEn', 'Hi [customer], this is {name}.', 'agentLabels'],
    ['greetingAr', 'أهلًا {customer_name}، أنا {name}.', 'agentLabels'],
    ['greetingEn', 'Hi {client}, this is {name}.', 'agentLabels'],
    ['nameEn', 'sales_agent_v2', 'agentLabels'],
    ['roleEn', 'GPT assistant', 'agentLabels'],
    ['brandEn', 'undefined', 'agentLabels'],
    ['greetingEn', 'Hello and welcome.', 'agentNameless'],
    ['greetingAr', 'أهلًا بك.', 'agentNameless'],
    ['identityEn', 'I am a real person, not a robot.', 'agentDenies'],
    ['identityEn', "I'm not a bot.", 'agentDenies'],
    ['identityAr', 'أنا لست روبوت.', 'agentDenies'],
    ['identityAr', 'أنا إنسان حقيقي مش روبوت.', 'agentDenies'],
  ])
    expect(faultIn({ ...full, [field]: text }), `${field}: ${text}`).toEqual({ field, code });
  // An honest description of itself is welcome.
  expect(faultIn({ ...full, roleEn: 'AI assistant', identityEn: 'I am an AI assistant.' })).toBeNull();
  const business = await opened('Label Bikes');
  await expect(publish(business, { greetingEn: 'Hi [[name]], {name} here.' })).rejects.toMatchObject({
    code: 'agentLabels',
  });

  // The built-in sentences pass the same rules, and close up around a customer without a name.
  for (const language of ['en', 'ar'] as const) {
    const voice = voiceIn(full, language);
    for (const customer of ['Mona Adel', '+20 100 555 0123', '{{first_name}}', 'null']) {
      const said = greet(voice, customer);
      expect(said).not.toMatch(/[[\]{}_]|null|\s[,،]|^[,،]/);
      expect(said).toContain(voice.name);
    }
    expect(usualWords[language].identity).not.toMatch(/person who|human/);
  }
  const warm = voiceIn(
    { ...full, greetingEn: 'Welcome, {customer}! {name} here.', greetingAr: 'أهلًا، {customer}. أنا {name}.' },
    'en',
  );
  expect(greet(warm, 'Mona Adel')).toBe('Welcome, Mona! Robin here.');
  expect(greet(warm, '')).toBe('Welcome! Robin here.');
  expect(introducesItself("Hello, I'm Robin from the shop.", ['Robin'])).toBe(true);
  expect(introducesItself('أهلًا، انا روبن.', ['روبن'])).toBe(true);
  expect(introducesItself('The Robin bike is in the shop.', ['Robin'])).toBe(false);
});

test('PH-AI1 · the greeting introduces the agent once, also after a takeover and a restart', async () => {
  const business = await opened('Once Bikes');
  const service = await connect(business);
  await publish(business);
  const manager = await colleague(business, 'Second person', 'manager');
  await hears(business, 'Do you repair bikes?');
  service.reply = () => draftOf('Yes, within two days.');
  const first = await draft(business);
  expect(first.text).toBe(`${greeting}\n\nYes, within two days.`);
  // The model never writes the greeting, and does not hear that a customer has a name to use twice.
  expect(service.asked[0].system).toContain('Do not greet');
  expect(service.asked[0].prompt).not.toContain('[[name]]');
  // Asking again before anything was sent is still the first message.
  expect((await draft(business)).text).toContain(greeting);

  const { id: sent } = await business.say(first.text, business.owner, { draft: first.id });
  const introduced = () =>
    business.query<{ id: string }>('select id from messages where introduces order by arrival');
  expect(await introduced()).toEqual([{ id: sent }]);
  await hears(business, 'And how much is it?');
  const second = await draft(business);
  expect(second.text).toBe('Yes, within two days.');
  expect(service.asked.at(-1)!.system).toContain('already');

  // Someone else has the chat now, and later it comes back.
  await act(manager, business.id, {
    action: 'take',
    conversation: business.conversation,
    from: business.owner.id,
    note: 'I know them',
  });
  await business.say('I will look after this.', manager);
  await hears(business, 'Thank you');
  expect((await draft(business, {}, manager)).text).toBe('Yes, within two days.');

  // A greeting that never arrived introduced nobody.
  await asOwner("update messages set state='failed',failure='refused' where id=$1", [sent]);
  await asOwner("delete from messages where conversation_id=$1 and text='I will look after this.'", [
    business.conversation,
  ]);
  expect((await draft(business, {}, manager)).text).toContain(greeting);
});

test('PH-AI1 · a person who already answered is not talked over with an introduction', async () => {
  const business = await opened('Personal Bikes');
  const service = await connect(business);
  await publish(business);
  await business.say('Hello, this is Salma from the shop.');
  await hears(business, 'Do you repair bikes?');
  service.reply = () => draftOf('Yes, within two days.');
  expect((await draft(business)).text).toBe('Yes, within two days.');
  // Without a published profile nothing about a draft changes.
  const plain = await opened('Plain Bikes');
  const other = await connect(plain);
  other.reply = () => draftOf('Hi [[name]], yes.');
  await hears(plain, 'Do you repair bikes?');
  expect((await draft(plain)).text).toBe('Hi Mona, yes.');
});

test('PH-AI1 · an edited draft counts as an introduction only while it still names the agent', async () => {
  const business = await opened('Edited Bikes');
  const service = await connect(business);
  await publish(business);
  await hears(business, 'Do you repair bikes?');
  service.reply = () => draftOf('Yes, within two days.');
  const first = await draft(business);
  await business.say('Yes, within two days.', business.owner, { draft: first.id });
  expect(await business.query('select 1 from messages where introduces')).toEqual([]);
});

test('PH-AI1 · a reply that introduces itself is written again, and a question about who writes gets an honest answer', async () => {
  const business = await opened('Honest Bikes');
  const service = await connect(business);
  await publish(business);
  await hears(business, 'Do you repair bikes?');
  let turn = 0;
  service.reply = () => draftOf(turn++ ? 'Yes, within two days.' : "Hello, I'm Robin. Yes, we do.");
  expect((await draft(business)).text).toBe(`${greeting}\n\nYes, within two days.`);
  expect(service.asked).toHaveLength(2);
  service.reply = () => draftOf("Hello, I'm Robin. Yes, we do.");
  expect(await draft(business)).toMatchObject({ text: '', help: 'draftRefused' });

  for (const text of [
    'Am I talking to a robot?',
    'are you a real person',
    'Is this automated?',
    'who am I speaking with?',
    'هل أنت روبوت؟',
    'انت بني ادم ولا بوت',
    'مين معايا؟',
  ])
    expect(asksWho(text), text).toBe(true);
  for (const text of ['Do you sell robots?', 'Can a person collect it?', 'هل يوجد شخص في المحل؟'])
    expect(asksWho(text), text).toBe(false);
  await business.say('Hello', business.owner);
  await hears(business, 'Are you a robot?');
  service.reply = () => draftOf('How can I help with the bike?');
  const { text } = await draft(business);
  expect(text).toBe(
    'I am an automated assistant for Corner Bikes. A colleague can take over whenever you like.\n\nHow can I help with the bike?',
  );
  // The model may place it, and then it stands there once.
  service.reply = () => draftOf('[[identity]] How can I help?');
  expect((await draft(business)).text.match(/automated assistant/g)).toHaveLength(1);
  await publish(business, { identityEn: 'I am {name}, the digital assistant of {brand}.' });
  service.reply = () => draftOf('How can I help?');
  expect((await draft(business)).text).toBe(
    'I am Robin, the digital assistant of Corner Bikes. A colleague can take over whenever you like.\n\nHow can I help?',
  );
});

test('PH-AI1 · the business names who answers a topic, and the suggestion passes the chat on', async () => {
  const business = await opened('Topic School');
  const service = await connect(business);
  await publish(business);
  const agent = await colleague(business, 'Sales person', 'agent');
  const { id: team } = await act(business.owner, business.id, {
    action: 'team',
    name: 'Lessons',
    languages: [],
    members: [],
  });
  const about = (name: string, extra: object) => ({
    action: 'topic',
    nameEn: name,
    nameAr: name,
    about: `Questions about ${name}`,
    route: 'agent',
    ...extra,
  });
  await expect(topics(business, about('Lessons', { route: 'team' }))).rejects.toThrow();
  await topics(business, about('Bikes', {}));
  await topics(
    business,
    about('Lessons', { route: 'team', team, helperEn: 'Lesson desk', helperAr: 'مكتب الدروس' }),
  );
  const { topics: listed } = await topics(
    business,
    about('Homework', {
      route: 'link',
      link: 'https://help.example.com/chat',
      helperEn: 'Pip',
      helperAr: 'بيب',
    }),
  );
  expect(listed.map(({ nameEn, route }) => [nameEn, route])).toEqual([
    ['Bikes', 'agent'],
    ['Lessons', 'team'],
    ['Homework', 'link'],
  ]);
  await expect(topics(business, about('Lessons', {}))).rejects.toMatchObject({ code: 'topicNameTaken' });
  await expect(topics(business, about('Bad', { route: 'team', team, helperEn: 'x' }))).rejects.toThrow();

  // Topics are the business's own words, so the model gets them as they are and answers with one of them.
  const answersAs = (name: string, reply: string) => {
    service.reply = ({ prompt }) => {
      const { topics: given } = JSON.parse(prompt.split('\n')[1]);
      return { ...draftOf(reply), topic: given.find((one: any) => one.name === name)?.id ?? 'none' };
    };
  };
  await hears(business, 'Can you check my homework?');
  answersAs('Homework', 'Pip helps with that here: [[T3.link]]');
  const linked = await draft(business);
  expect(linked).toMatchObject({ topic: { route: 'link', helperEn: 'Pip', team: null } });
  expect(linked.text).toContain('Pip helps with that here: https://help.example.com/chat');

  await act(business.owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: agent.id,
    team: null,
    note: 'Better placed to help',
  });
  await hears(business, 'When is my next lesson?');
  answersAs('Lessons', 'The lesson desk will answer you here.');
  const passed = await draft(business, {}, agent);
  expect(passed).toMatchObject({ topic: { nameEn: 'Lessons', route: 'team', helperEn: 'Lesson desk' } });
  const outsider = await colleague(business, 'Other person', 'agent');
  await expect(passOn(outsider.id, business.id, passed.id)).rejects.toMatchObject({ status: 404 });
  await passOn(agent.id, business.id, passed.id);
  expect(
    await business.query('select assignee,team_id from conversations where id=$1', [business.conversation]),
  ).toEqual([{ assignee: null, team_id: team }]);
  expect(
    await business.query('select cause,note_id from conversation_transfers order by at desc limit 1'),
  ).toEqual([{ cause: 'topic', note_id: null }]);
  // Only a topic that goes to a team can move a chat.
  await expect(passOn(business.owner.id, business.id, linked.id)).rejects.toMatchObject({ status: 409 });
  answersAs('nothing', 'Let me check.');
  expect((await draft(business)).topic).toBeNull();
});

test('PH-AI2 · the business chooses a language and a dialect, and Arabic in Latin letters is read as Arabic', async () => {
  const business = await opened('Dialect Bikes');
  const service = await connect(business);
  expect(await business.query('select arabic from ai_settings')).toEqual([{ arabic: 'standard' }]);
  service.reply = () => draftOf('تمام');
  await hears(business, 'بكام التصليح؟');
  await draft(business);
  expect(service.asked.at(-1)!.system).toContain('Modern Standard Arabic');
  for (const [dialect, says] of [
    ['egyptian', 'Egyptian Arabic'],
    ['gulf', 'Gulf Arabic'],
    ['levantine', 'Levantine Arabic'],
    ['maghrebi', 'Maghrebi Arabic'],
  ]) {
    await publish(business, { dialect });
    await draft(business);
    expect(service.asked.at(-1)!.system).toContain(says);
  }
  // A customer who only sent a sum has shown no language, so the profile decides.
  await business.query('update conversations set language=null');
  await hears(business, '2 + 2?');
  await business.query('update conversations set language=null');
  await publish(business, { language: 'ar' });
  expect((await draft(business)).language).toBe('ar');
  await publish(business, { language: null });
  expect((await draft(business)).language).toBe('en');

  for (const text of [
    '3ayez a3raf el se3r',
    'ezayak, bkam el 3agala?',
    'bkam?',
    'salam 3alekom, momken as2al 3an el tasle7',
    'shokran gedan',
  ])
    expect(languageOf(text), text).toBe('ar');
  for (const text of [
    'Can you send the mp3 at 3pm on the 2nd?',
    'The B2B price for 7am please',
    'Shokran! Can you send the price list to my office today?',
    'ok',
    'I need 3 bikes',
  ])
    expect(languageOf(text), text).toBe('en');
});

test('PH-Q1 · managers move between off and suggestions, and automatic is refused until a topic earned it', async () => {
  const business = await opened('Mode Bikes');
  const manager = await colleague(business, 'Mode manager', 'manager');
  const teamLead = await colleague(business, 'Team manager', 'manager', 'teams');
  expect(await topics(business)).toMatchObject({ mode: 'off', modes: ['off', 'drafts'] });
  await expect(topics(business, { action: 'mode', mode: 'drafts' })).rejects.toMatchObject({
    code: 'aiNotConnected',
  });
  const service = await connect(business, false);
  await publish(business);
  await expect(topics(business, { action: 'mode', mode: 'drafts' }, teamLead)).rejects.toMatchObject({
    status: 403,
  });
  expect(await topics(business, { action: 'mode', mode: 'drafts' }, manager)).toMatchObject({
    mode: 'drafts',
    modes: ['off', 'drafts'],
  });
  const named = await topics(business, {
    action: 'topic',
    nameEn: 'Repairs',
    nameAr: 'التصليح',
    about: 'How long a repair takes',
    route: 'agent',
  });
  const [{ id: topic }] = named.topics;
  await expect(topics(business, { action: 'mode', mode: 'automatic' })).rejects.toMatchObject({
    code: 'agentNotReady',
  });
  await expect(topics(business, { action: 'approve', id: topic }, manager)).rejects.toMatchObject({
    code: 'topicUntested',
  });
  await expect(
    business.query('update agent_topics set passed_at=now() where id=$1', [topic]),
  ).rejects.toThrow('permission denied');

  // Examples are real suggestions with everything taken out that points to a person.
  await hears(business, 'I am Mona Adel, +20 100 555 0123, mona@example.com. How long is a repair?');
  service.reply = () => ({ ...draftOf('Two days, [[name]].'), topic: 'T1' });
  await business.say('Hello', business.owner);
  await hears(business, 'I am Mona Adel, +20 100 555 0123, mona@example.com. How long is a repair?');
  const ids = [];
  for (let made = 0; made < 5; made++) ids.push((await draft(business)).id);
  const { examples } = await readExamples(manager.id, business.id, topic);
  expect(examples).toHaveLength(5);
  expect(examples[0]).toMatchObject({
    asked: 'I am [customer], [number], [email]. How long is a repair?',
    reply: 'Two days, [customer].',
    judged: null,
  });
  for (const secret of ['Mona', 'Adel', '+20', 'example.com', business.conversation, business.contact])
    expect(JSON.stringify(examples)).not.toContain(secret);
  await expect(readExamples(teamLead.id, business.id, topic)).rejects.toMatchObject({ status: 403 });
  await expect(
    topics(business, { action: 'judge', draft: ids[0], right: false, note: null }, manager),
  ).rejects.toThrow();
  await topics(business, { action: 'judge', draft: ids[0], right: false, note: 'It takes three' }, manager);

  await asOwner('update agent_topics set passed_at=now() where id=$1', [topic]);
  await expect(topics(business, { action: 'approve', id: topic }, manager)).rejects.toMatchObject({
    code: 'topicUnread',
  });
  for (const id of ids) await topics(business, { action: 'judge', draft: id, right: true }, manager);
  const approved = await topics(business, { action: 'approve', id: topic }, manager);
  expect(approved).toMatchObject({ modes: ['off', 'drafts', 'automatic'] });
  expect(approved.topics[0]).toMatchObject({ right: 5, wrong: 0, approvedBy: 'Mode manager' });
  expect(await topics(business, { action: 'mode', mode: 'automatic' }, manager)).toMatchObject({
    mode: 'automatic',
  });
  // The approval was for the topic as it read then. Without one there is nothing left to answer by itself.
  const changed = await topics(business, {
    action: 'topic',
    id: topic,
    nameEn: 'Repairs',
    nameAr: 'التصليح',
    about: 'Repairs, spare parts and guarantees',
    route: 'agent',
  });
  expect(changed).toMatchObject({ mode: 'drafts', modes: ['off', 'drafts'] });
  expect(changed.topics[0]).toMatchObject({ approvedAt: null, tested: false });
  // An owner who turns suggestions off on the AI page turns everything off that builds on them.
  await asOwner('update ai_settings set automatic=true where workspace_id=$1', [business.id]);
  await ai(business, {
    action: 'save',
    drafts: false,
    voice: false,
    checks: 'off',
    textCap: 1_000_000,
    speechMinutes: 60,
  });
  expect(await topics(business)).toMatchObject({ mode: 'off' });
});

test('PH-Q1 · going back takes effect for what is queued, and the inbox carries on', async () => {
  const at = await live.shop('Switch back');
  const place = { owner: at.owner, id: at.workspace };
  await connect(place);
  await publish(place);
  const manager = await live.colleague(at, 'Switch manager', 'manager');
  const automatic = () =>
    asOwner('update ai_settings set automatic=true,paused_at=null,paused_by=null where workspace_id=$1', [
      at.workspace,
    ]);
  await automatic();
  await at.deliver((await at.says('Do you repair bikes?')).event);
  const { conversation } = await live.only(at);
  const queue = (text: string, options: object = { byAi: true }) =>
    scoped('', at.workspace, (tx) => queueReply(tx, at.workspace, conversation.id, text, options));
  const leaves = async () => {
    for (let turn = 0; turn < 4; turn++) {
      await live.now(at.workspace);
      await live.work(1);
    }
  };
  const went = await queue('Yes, we repair bikes.', { byAi: true, introduces: true });
  await leaves();
  expect(await live.state(at, went)).toEqual({ state: 'sent', failure: null });
  expect(await live.query(at.workspace, 'select by_ai,introduces from messages where id=$1', [went])).toEqual(
    [{ by_ai: true, introduces: true }],
  );

  const stops: [string, () => Promise<unknown>][] = [
    ['suggestions', () => topics(place, { action: 'mode', mode: 'drafts' }, manager)],
    ['off', () => topics(place, { action: 'mode', mode: 'off' }, manager)],
    ['pause', () => ai(place, { action: 'pause', paused: true })],
  ];
  for (const [name, stop] of stops) {
    await asOwner('update ai_settings set drafts=true where workspace_id=$1', [at.workspace]);
    await automatic();
    await live.now(at.workspace);
    const held = await queue(`Held by ${name}`);
    const standing = await queue(`Standing at ${name}`, {});
    await stop();
    expect(await live.state(at, held), name).toEqual({ state: 'failed', failure: 'agentOff' });
    expect(await live.state(at, standing), name).toEqual({ state: 'queued', failure: null });
    await leaves();
    expect(live.sentTimes(`Held by ${name}`), name).toBe(0);
    expect(live.sentTimes(`Standing at ${name}`), name).toBe(1);
    await expect(
      act(at.owner, at.workspace, { action: 'delivery', message: held, step: 'resend' }),
    ).rejects.toMatchObject({ code: 'agentOff' });
  }
  // The switch is read again at the last moment, for one that was queued while it was being turned.
  const late = await queue('Too late');
  await leaves();
  expect(await live.state(at, late)).toEqual({ state: 'failed', failure: 'agentOff' });
  // The customer still waits for an answer, and a person gives it as always.
  expect(
    await live.query(at.workspace, 'select waiting_since is not null waits from conversations where id=$1', [
      conversation.id,
    ]),
  ).toEqual([{ waits: true }]);
  const { id } = await live.reply(at, 'I am here now');
  await leaves();
  expect(await live.state(at, id)).toEqual({ state: 'sent', failure: null });
  expect(await live.query(at.workspace, "select 1 from notifications where kind='failed'")).toEqual([]);
});

test('PH-W6 · an owner on an old screen does not publish over a colleague, and a repeat publishes once', async () => {
  const business = await opened('Two owners');
  await publish(business);
  const old = seenIn(await profile(business));
  await publish(business, { tone: 'From my colleague' });
  await expect(
    profile(business, { action: 'publish', channel: null, seen: old, words: { ...words, tone: 'Mine' } }),
  ).rejects.toMatchObject({ code: 'agentMoved' });
  // The answer got lost, so the same press arrives again.
  const again = {
    action: 'publish',
    channel: null,
    seen: old,
    words: { ...words, tone: 'From my colleague' },
  };
  const { versions } = (await profile(business, again)).scopes[0];
  expect(versions.map(({ version, tone }) => [version, tone])).toEqual([
    [2, 'From my colleague'],
    [1, ''],
  ]);
  expect(
    (await profile(business, { action: 'restore', channel: null, version: 2 })).scopes[0].versions,
  ).toHaveLength(2);
});

test('PH-AI1 · two suggestions written before the first reply greet the customer once', async () => {
  const business = await opened('Twice Bikes');
  const service = await connect(business);
  await publish(business, { nameEn: 'Al' });
  await hears(business, 'Do you repair bikes?');
  service.reply = () => draftOf('Yes, within two days.');
  const [first, second, third] = [await draft(business), await draft(business), await draft(business)];
  // Without the greeting it introduces nobody, whatever letters the other words share with the name.
  await business.say('We also repair bikes.', business.owner, { draft: first.id });
  expect(await business.query('select 1 from messages where introduces')).toEqual([]);
  await business.say(second.text, business.owner, { draft: second.id });
  await expect(business.say(third.text, business.owner, { draft: third.id })).rejects.toMatchObject({
    code: 'greetedSince',
  });
  await business.say('Yes, within two days.', business.owner, { draft: third.id });
  expect(await business.query('select 1 from messages where introduces')).toHaveLength(1);
});

test('PH-AI1 · only a question about who writes gets the answer to it, and no wording claims to be a person', () => {
  for (const text of [
    'Who is this bike for?',
    'Who are you delivering with?',
    'ممكن اطلب من حضرتك صورة العجلة؟',
    'محتاج من حضرتك السعر',
    'من يتحدث الإنجليزية عندكم؟',
  ])
    expect(asksWho(text), text).toBe(false);
  for (const text of ['Who is this?', 'Hi, who are you', 'من حضرتك؟', 'السلام عليكم، من حضرتك', 'مين حضرتك'])
    expect(asksWho(text), text).toBe(true);
  const full = words as Parameters<typeof faultIn>[0];
  for (const [field, text] of [
    ['identityEn', "I'm {name}, a real person."],
    ['identityEn', 'You are chatting with a human.'],
    ['identityAr', 'أنا روبن، إنسان حقيقي.'],
  ])
    expect(faultIn({ ...full, [field]: text }), text).toEqual({ field, code: 'agentDenies' });
  for (const [field, text] of [
    ['identityEn', "I'm not a real person. I am the automated assistant of {brand}."],
    ['identityEn', 'I am an automated assistant, and a real person can take over.'],
    ['identityAr', 'أنا لست إنسانًا، أنا مساعد آلي.'],
  ])
    expect(faultIn({ ...full, [field]: text }), text).toBeNull();
});

test('PH-AI2 · an English message with a size, a model or a borrowed greeting stays English', () => {
  for (const text of [
    '2pcs please',
    '5star hotel?',
    '3bed flat',
    'iphone5s price',
    'Salam, how much?',
    'Hi Abi, thanks',
    'Inshallah, thank you',
  ])
    expect(languageOf(text), text).toBe('en');
  for (const text of ['salam', 'salam 3aleikom', '3ayez el price', 'momken el price?', 'inshallah bokra'])
    expect(languageOf(text), text).toBe('ar');
});

test('PH-Q1 · examples also hide a name of two letters', async () => {
  const business = await opened('Short names');
  await business.query("update contacts set name='مي Li'");
  const service = await connect(business);
  await publish(business);
  const { topics: known } = await topics(business, {
    ...{ action: 'topic', nameEn: 'Repairs', nameAr: 'التصليح', about: 'Repairs', route: 'agent' },
  });
  await hears(business, 'أنا مي. Li is my family name, and I like bikes.');
  service.reply = () => ({ ...draftOf('Two days.'), topic: 'T1' });
  await draft(business, { language: 'en' });
  const { examples } = await readExamples(business.owner.id, business.id, known[0].id);
  expect(examples[0].asked).toBe('أنا [customer]. [customer] is my family name, and I like bikes.');
  expect(examples[0].reply).toMatch(/^Hi \[customer\], I'm Robin/);
});

test('PH-Q1 · a topic under another name has to earn its approval again', async () => {
  const business = await opened('Renamed topic');
  const topic = { action: 'topic', nameEn: 'Repairs', nameAr: 'التصليح', about: 'Repairs', route: 'agent' };
  const [{ id }] = (await topics(business, topic)).topics;
  await asOwner('update agent_topics set passed_at=now(),approved_at=now(),approved_by=$2 where id=$1', [
    id,
    business.owner.id,
  ]);
  expect((await topics(business, { ...topic, id })).topics[0].approvedAt).not.toBeNull();
  expect((await topics(business, { ...topic, id, nameEn: 'Refunds' })).topics[0]).toMatchObject({
    tested: false,
    approvedAt: null,
  });
});

test('PH-Q1 · an answer that waits because the line was busy is stopped too, and nobody sends it by hand', async () => {
  const at = await live.shop('Busy line');
  const place = { owner: at.owner, id: at.workspace };
  await connect(place);
  await publish(place);
  await asOwner('update ai_settings set automatic=true where workspace_id=$1', [at.workspace]);
  await at.deliver((await at.says('Do you repair bikes?')).event);
  const { conversation } = await live.only(at);
  const queue = (text: string) =>
    scoped('', at.workspace, (tx) => queueReply(tx, at.workspace, conversation.id, text, { byAi: true }));
  const busy = await queue('Written before the switch');
  live.server.failNextSend('reject');
  await live.now(at.workspace);
  await live.work(1);
  expect(await live.state(at, busy)).toEqual({ state: 'sending', failure: null });
  await topics(place, { action: 'mode', mode: 'drafts' });
  await live.query(at.workspace, "update messages set attempted_at=now()-interval '1 minute' where id=$1", [
    busy,
  ]);
  await live.now(at.workspace);
  await live.work(1);
  expect(await live.state(at, busy)).toEqual({ state: 'failed', failure: 'agentOff' });
  expect(live.sentTimes('Written before the switch')).toBe(0);

  await live.query(at.workspace, "update messages set failure='refused' where id=$1", [busy]);
  await expect(
    act(at.owner, at.workspace, { action: 'delivery', message: busy, step: 'resend' }),
  ).rejects.toMatchObject({ code: 'agentOff' });
});
