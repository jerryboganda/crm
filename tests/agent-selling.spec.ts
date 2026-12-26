import { expect, test } from '@playwright/test';
import { misbehaves, turnOf } from './fake-ai';
import { type LiveAgent, liveAgents } from './agent-shop';
import { sell } from './commerce';
import { asOwner, takesTurns } from './people';
import { claimsTooMuch } from '../src/ai/claims';
import { languageFor, type Line } from '../src/ai/drafts';
import { asksWho, identify } from '../src/ai/greeting';
import { agreesToContact, asksLanguage, complains, saysPaid, saysYes, wantsPerson } from '../src/ai/hearing';
import { oneQuestion } from '../src/ai/agent-task';
import { factsFrom, followupFrom } from '../src/ai/notes';
import { conversationConsent } from '../src/consent';
import { customFieldAction, customFields } from '../src/custom-fields';
import { sendOutreach } from '../src/outreach';
import { productAttributeAction, productAttributes } from '../src/product-attributes';
import { changeContact, contactChange, readContact } from '../src/records';
import { readRepairs } from '../src/repair';
import { actWorkspace } from '../src/workspace';

takesTurns(test);
const { live, open, mode, product, answer, picture, turn, sent, handovers, sources, idOf } = liveAgents(test);
const act = (at: LiveAgent, fields: object) =>
  actWorkspace(at.owner, at.workspace, fields as never) as Promise<any>;
const levels = [
  { en: 'Beginner', ar: 'مبتدئ' },
  { en: 'Experienced', ar: 'خبير' },
];

/** A shop whose bicycles each say which riders they are for. */
async function fitted(name: string, options = {}) {
  const at = await open(name, options);
  const define = async (en: string, ar: string, type: string, choices: object[] = []) =>
    (
      await customFields(
        at.owner.id,
        at.workspace,
        customFieldAction.parse({ action: 'create', en, ar, type, required: false, options: choices }),
      )
    ).rows.at(-1)!;
  const level = await define('Riding level', 'مستوى القيادة', 'choice', levels);
  const height = await define('Height', 'الطول', 'number');
  const suits = (
    await productAttributes(
      at.owner.id,
      at.workspace,
      productAttributeAction.parse({
        ...{ action: 'create', en: 'Suits', ar: 'يناسب', type: 'choice', options: levels },
        ...{ matters: true, field: level.id, rule: 'same' },
      }),
    )
  ).rows.at(-1)!;
  const easy = await product(at, 'City bike', 30000);
  const hard = await product(at, 'Racing bike', 90000);
  for (const [id, value] of [
    [easy, 'Beginner'],
    [hard, 'Experienced'],
  ])
    await asOwner('update products set attributes=$2::jsonb where id=$1', [
      id,
      JSON.stringify({ [suits.id]: [value] }),
    ]);
  return { ...at, level, height, easy, hard };
}
const contactOf = async (at: LiveAgent) => {
  const [{ contact_id }] = await live.query<{ contact_id: string }>(
    at.workspace,
    'select contact_id from conversations where external_id is not null',
  );
  return (await readContact(at.owner.id, at.workspace, contact_id)).contact;
};
const holds = async (at: LiveAgent, key: string) =>
  (await contactOf(at)).fields.find((field: any) => field.key === key)!.value;
const enters = async (at: LiveAgent, fields: Record<string, unknown>) => {
  const contact = await contactOf(at);
  await changeContact(
    at.owner.id,
    at.workspace,
    contact.id,
    contactChange.parse({
      ...{ action: 'profile', revision: contact.updated_at, name: contact.name, country: contact.country },
      ...{ language: contact.language, interests: [], labels: [], fields },
    }),
  );
};
/** The days a test may name, which are never in the past. */
const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const messageWith = async (at: LiveAgent, text: string) =>
  (await live.query<{ id: string }>(at.workspace, 'select id from messages where text=$1', [text]))[0].id;

const line = (from: Line['from'], text: string, id = text): Line => ({ from, text, id });

test('PH-AI5 · the customer is heard in English, Arabic, a mix and Latin letters', () => {
  expect(
    ['en', 'ar'].map((one) =>
      asksLanguage(one === 'en' ? 'Can you write in English please?' : 'ممكن بالعربي؟'),
    ),
  ).toEqual(['en', 'ar']);
  for (const text of [
    'English please',
    'رد بالانجليزي لو سمحت',
    'I do not speak Arabic',
    'ممكن نكمل انجليزي',
  ])
    expect(asksLanguage(text), text).toBe('en');
  for (const text of ['Arabic please', 'مش بفهم انجليزي', 'kalemni bel 3araby', 'please reply in Arabic'])
    expect(asksLanguage(text), text).toBe('ar');
  for (const text of [
    'Can we continue in English?',
    'Do you speak English?',
    'كلمني انجليزي',
    'ممكن ترد بالانجليزي',
    'Please explain the course in English',
  ])
    expect(asksLanguage(text), text).toBe('en');
  // A school sells languages, so naming one is not asking for it.
  for (const text of [
    'Is the manual in English?',
    'I teach English',
    'الكتاب ده انجليزي ولا عربي',
    'Hello',
    'Can you explain the English course?',
    'I want to learn to speak English',
    'I can not speak English well, which course is for me?',
    'I prefer the Arabic course',
    'I need to write English exams',
    'اشرحلي كورس الانجليزي',
    'عايز اتعلم اتكلم انجليزي',
    'انا مش بفهم انجليزي كويس عايز كورس',
  ])
    expect(asksLanguage(text), text).toBeNull();

  expect(languageFor([line('customer', 'عايز price العجلة')], null)).toBe('ar');
  expect(languageFor([line('customer', 'bkam el 3agala dy?')], null)).toBe('ar');
  // One word in Latin letters does not end an Arabic chat, and a sentence does.
  const arabic = line('customer', 'بكام العجلة؟');
  expect(languageFor([arabic, line('customer', 'ok')], null)).toBe('ar');
  expect(languageFor([arabic, line('customer', 'How much is the city bike?')], null)).toBe('en');
  expect(languageFor([line('customer', 'رد بالانجليزي'), arabic], null)).toBe('en');
  expect(languageFor([arabic], 'en')).toBe('en');

  for (const text of ['enta robot?', 'ana bakallem meen']) expect(asksWho(text), text).toBe(true);
  for (const text of ['3ayez akallem 7ad', 'momken akalem mowazaf'])
    expect(wantsPerson(text), text).toBe(true);
  for (const text of ['aywa', 'tamam eb3atha', 'okay']) expect(saysYes(text), text).toBe(true);
  for (const text of ['la2 mesh delwa2ty', 'bkam?']) expect(saysYes(text), text).toBe(false);
});

test('PH-AI5 · whoever asks who is writing hears that it is automated and that a person can take over', () => {
  const voice = (identity: string) =>
    ({ identity, name: 'Robin', role: 'guide', brand: 'Corner Bikes' }) as never;
  expect(identify(voice('I am {name}.'))).toBe(
    'I am Robin. I am an automated assistant. A colleague can take over whenever you like.',
  );
  expect(identify(voice('أنا {name}.'))).toMatch(/مساعد آلي.*أحد الزملاء/);
  const whole = 'I am {name}, an automated assistant. A colleague can help you as well.';
  expect(identify(voice(whole))).toBe(whole.replace('{name}', 'Robin'));
});

test('PH-AI5 · it answers in the language the customer asked for, whatever they write in', async () => {
  const at = await open('Speaking bikes');
  await answer(at, 'Opening hours', 'We are open from nine to five.');
  at.service.reply = () => turnOf('We are open from nine to five.', { used: ['A1'] });
  await turn(at, 'Please answer in English');
  at.service.asked.length = 0;
  await turn(at, 'مواعيدكم ايه؟');
  expect(at.service.asked[0].system).toContain('British English');
  expect(await live.query(at.workspace, 'select language from agent_chats')).toEqual([{ language: 'en' }]);
});

test('PH-AI5 · it asks one thing at a time, only what is missing, and says why it recommends', async () => {
  const at = await fitted('Asking bikes');
  const replies = [
    // It recommends before it knows enough, and is sent back once.
    ({ prompt }: any) =>
      turnOf('Take the Racing bike.', {
        purpose: 'purchase',
        recommends: idOf(prompt, 'Racing bike'),
        why: 'It is fast.',
      }),
    () =>
      turnOf('Have you ridden much before? Which colour do you like?', { purpose: 'purchase', asks: 'F1' }),
  ];
  at.service.reply = (asked) => (replies.length > 1 ? replies.shift()! : replies[0])(asked);
  await turn(at, 'Which bike should I get?');
  const [first, second] = at.service.asked;
  expect(sources(at.service).customer).toMatchObject({
    ask_next: 'F1',
    fields: [
      { id: 'F1', name: 'Riding level', choices: ['Beginner', 'Experienced'] },
      { id: 'F2', name: 'Height' },
    ],
  });
  expect(first.system).toContain('Ask one question at most');
  expect(second.prompt).toContain('before it knew enough. Ask only for F1');
  expect(sent(at)).toHaveLength(1);
  expect(sent(at)[0]).toContain('Have you ridden much before?');
  expect(sent(at)[0]).not.toContain('colour');
  expect(await handovers(at)).toEqual([]);

  at.service.asked.length = 0;
  at.service.reply = ({ prompt }) =>
    turnOf('Then I suggest the City bike.', {
      ...{ purpose: 'purchase', recommends: idOf(prompt, 'City bike'), used: [idOf(prompt, 'City bike')] },
      why: 'It is calm to steer, which helps a beginner like you.',
      facts: [
        { field: 'F1', value: 'Beginner', said: 'complete beginner' },
        { field: 'F2', value: '180', said: 'complete beginner' },
      ],
    });
  await turn(at, 'I am a complete beginner');
  // What the customer said counts at once, so this needs no second try.
  expect(at.service.asked).toHaveLength(1);
  expect(sent(at)[1]).toBe(
    'Then I suggest the City bike.\n\nIt is calm to steer, which helps a beginner like you.',
  );
  expect(await holds(at, 'riding_level')).toBe('Beginner');
  // The customer never gave a height, so it stays empty.
  expect(await holds(at, 'height')).toBeNull();

  await turn(at, 'Thank you, tell me more');
  expect(sources(at.service).customer).toMatchObject({
    fields: [{ holds: 'Beginner' }, {}],
    already_known: { recommended: { name: 'City bike' } },
  });
  expect(sources(at.service).customer.ask_next).toBeUndefined();
});

test('PH-AI5 · it neither recommends nor sells what does not suit the customer', async () => {
  const at = await fitted('Suiting bikes');
  const beginner = { field: 'F1', value: 'Beginner', said: 'a beginner' };
  at.service.reply = ({ prompt }) =>
    turnOf('Take the Racing bike.', {
      ...{
        purpose: 'purchase',
        recommends: idOf(prompt, 'Racing bike'),
        why: 'It is fast.',
        facts: [beginner],
      },
    });
  await turn(at, 'I am a beginner, what do you suggest?');
  expect(sent(at).join('\n')).not.toContain('Racing bike');
  expect(await handovers(at)).toMatchObject([{ reason: 'draftRefused' }]);

  const other = await fitted('Buying bikes');
  other.service.reply = ({ prompt }) =>
    turnOf('Good.', {
      purpose: 'purchase',
      buy: idOf(prompt, 'Racing bike'),
      why: 'It is fast.',
      facts: [beginner],
    });
  await turn(other, 'I am a beginner and I want to buy the Racing bike');
  expect(await handovers(other)).toMatchObject([{ reason: 'unsuited' }]);
  expect(sent(other).join()).not.toContain('/pay/');
});

test('PH-AI5 · the picture that compares offers waits while the reply asks something', async () => {
  const at = await open('Patient bikes');
  const both = [await product(at, 'Road bike'), await product(at, 'City bike', 30000)];
  await picture(at, 'Road bike and City bike side by side', both);
  at.service.reply = ({ prompt }) =>
    turnOf('Is it for the road or the city?', {
      ...{ purpose: 'purchase', used: [idOf(prompt, 'Road bike'), idOf(prompt, 'City bike')] },
    });
  await turn(at, 'What do you sell?');
  expect(sent(at)[0].match(/\?/g)).toHaveLength(1);
  expect(oneQuestion('We have two. Which one? And when? It is ready.')).toBe(
    'We have two. Which one? It is ready.',
  );
  expect(oneQuestion('الاتنين متاحين. تحب إيه؟ وإمتى؟')).toBe('الاتنين متاحين. تحب إيه؟');
});

test('PH-AI5 · a statement without a source never goes out beside a question or an agreed time', async () => {
  const at = await open('Careful bikes');
  at.service.reply = () =>
    turnOf('Every bike of ours lasts ten times longer. Is it for the road?', {
      ...{ purpose: 'purchase', asks: 'F1' },
    });
  await turn(at, 'Which bike lasts longest?');
  expect(sent(at)[0]).toMatch(/Is it for the road\?$/);
  expect(sent(at)[0]).not.toContain('ten times');

  const day = ahead(4);
  const said = `Remind me on ${day} at 17:00`;
  at.service.reply = () =>
    turnOf('Repairs are done in one hour. I will write to you at nine.', {
      ...{ purpose: 'other', topic: 'none', followup: { agreed: true, said, date: day, time: '17:00' } },
    });
  await turn(at, said);
  // The app names the time, whatever the model made of it.
  expect(sent(at)[1]).toMatch(/^We will write to you here on .*17:00.*\. Is that right\?$/);
});

test('PH-AI5 · a reply stays short even when the model does not', async () => {
  const at = await open('Brief bikes');
  await answer(at, 'Opening hours', 'We are open from nine to five.');
  at.service.reply = () => turnOf('We are open from nine to five. '.repeat(60), { used: ['A1'] });
  await turn(at, 'When are you open?');
  expect(sent(at)).toHaveLength(1);
  // The greeting stands above it.
  expect(sent(at)[0].length).toBeLessThanOrEqual(700);
  expect(sent(at)[0]).toMatch(/five\.$/);
});

test('PH-AI6 · only what the customer wrote becomes a fact, or a yes to one named choice', () => {
  const option = (value: string, ar: string) => ({ value, en: value, ar });
  const field = (id: string, type: string, options: object[] = []) =>
    ({ ...{ id, key: id, en: id, ar: id, type, options, required: false }, value: null }) as never;
  const fields = [
    field('level', 'choice', [option('Beginner', 'مبتدئ'), option('Expert', 'خبير')]),
    field('height', 'number'),
    field('trip', 'date'),
    field('city', 'text'),
  ];
  const read = (lines: Line[], ref: string, value: string, said: string) =>
    factsFrom([{ field: ref, value, said }], { fields, today: '2027-01-10' }, lines)[0]?.value;
  const says = (text: string, ref: string, value: string) => read([line('customer', text)], ref, value, text);

  expect(says('أنا مبتدئ', 'F1', 'Beginner')).toBe('Beginner');
  expect(says('I have just started', 'F1', 'Beginner')).toBeUndefined();
  expect(says('I am 172 tall', 'F2', '172')).toBe(172);
  expect(says('I am 172 tall', 'F2', '180')).toBeUndefined();
  expect(says('on 5 March', 'F3', '2027-03-05')).toBe('2027-03-05');
  expect(says('يوم ٥ مارس', 'F3', '2027-03-05')).toBe('2027-03-05');
  expect(says('next Friday', 'F3', '2027-01-15')).toBeUndefined();
  expect(says('on 5 March', 'F3', '2027-04-05')).toBeUndefined();
  expect(says('I live in Leeds', 'F4', 'Leeds')).toBe('Leeds');
  expect(says('I live in Leeds', 'F4', 'York')).toBeUndefined();
  expect(says('I live in Leeds', 'F9', 'Leeds')).toBeUndefined();

  // Naming a choice to say that it is wrong is no answer.
  for (const text of ['I am not a beginner', 'أنا مش مبتدئ', 'Beginner or expert, I do not know'])
    expect(says(text, 'F1', 'Beginner'), text).toBeUndefined();
  expect(says('No, I am a beginner', 'F1', 'Beginner')).toBe('Beginner');
  expect(says('Not a beginner, an expert', 'F1', 'Expert')).toBe('Expert');

  const asked = [line('business', 'So you are a Beginner?'), line('customer', 'Yes')];
  expect(read(asked, 'F1', 'Beginner', 'Yes')).toBe('Beginner');
  expect(read(asked, 'F1', 'Expert', 'Yes')).toBeUndefined();
  const both = [line('business', 'Beginner or Expert?'), line('customer', 'Yes')];
  expect(read(both, 'F1', 'Beginner', 'Yes')).toBeUndefined();
  // Words of ours are not words of theirs.
  expect(read([line('business', 'Beginner')], 'F1', 'Beginner', 'Beginner')).toBeUndefined();
});

test('PH-AI6 · a value that a person entered stays, and the agent may correct its own', async () => {
  const at = await fitted('Learning bikes');
  const says = (value: string, said: string) => {
    at.service.reply = () => turnOf('Noted.', { purpose: 'other', facts: [{ field: 'F2', value, said }] });
    return turn(at, said);
  };
  await says('172', 'I am 172 cm');
  expect(await holds(at, 'height')).toBe(172);
  await says('175', 'Sorry, 175 cm');
  expect(await holds(at, 'height')).toBe(175);
  const message = await messageWith(at, 'Sorry, 175 cm');
  expect((await live.only(at)).notes).toMatchObject({ values: [{ en: 'Height', value: 175, message }] });

  await enters(at, { [at.height.id]: '180' });
  await says('176', 'I am 176 cm');
  expect(await holds(at, 'height')).toBe(180);
  expect((await live.only(at)).notes!.values).toEqual([]);
  // One that somebody emptied was a decision as well.
  await enters(at, { [at.height.id]: null });
  await says('177', 'I am 177 cm');
  expect(await holds(at, 'height')).toBeNull();
});

test('PH-AI6 · the notes say what the customer wants and where each thing comes from, and a person may change them', async () => {
  const at = await open('Noting bikes');
  await product(at, 'Road bike');
  const asks = 'I do long rides, which bike?';
  at.service.reply = ({ prompt }) =>
    turnOf('The Road bike.', {
      ...{ purpose: 'purchase', recommends: idOf(prompt, 'Road bike'), used: [idOf(prompt, 'Road bike')] },
      ...{ why: 'It is made for long rides.', details: [{ name: 'Rides', said: 'long rides' }] },
    });
  await turn(at, asks);
  const message = await messageWith(at, asks);
  const { notes, conversation } = await live.only(at);
  expect(notes).toMatchObject({
    intent: { purpose: 'purchase', message },
    details: [{ name: 'Rides', said: 'long rides', message }],
    product: { name: 'Road bike', why: 'It is made for long rides.', message },
    ...{ followup: null, links: [], values: [], by: null },
  });
  const change = {
    ...{ action: 'agent-notes', conversation: conversation.id, version: notes!.version, intent: 'question' },
    ...{ details: [{ name: 'Rides', said: 'short rides' }], product: null, followup: null },
  };
  await act(at, change);
  await expect(act(at, change)).rejects.toMatchObject({ code: 'notesChanged' });
  const kept = (await live.only(at)).notes!;
  expect(kept).toMatchObject({
    intent: { purpose: 'question', edited: true },
    details: [{ said: 'short rides', edited: true }],
    ...{ product: null, by: `Noting bikes owner` },
  });

  // The agent adds to what a person wrote and changes none of it.
  at.service.reply = ({ prompt }) =>
    turnOf('The Road bike.', {
      ...{ purpose: 'purchase', recommends: idOf(prompt, 'Road bike'), used: [idOf(prompt, 'Road bike')] },
      why: 'It is made for long rides.',
      details: [
        { name: 'Rides', said: 'long rides' },
        { name: 'Colour', said: 'in red' },
      ],
    });
  await turn(at, 'And do you have it in red?');
  expect((await live.only(at)).notes).toMatchObject({
    intent: { purpose: 'question', edited: true },
    details: [{ said: 'short rides' }, { name: 'Colour', said: 'in red' }],
    product: { name: 'Road bike' },
  });
});

test('PH-AI6 · in drafts mode the notes fill as well, without counting a question that nobody sent', async () => {
  const at = await fitted('Quiet notes', { automatic: false });
  at.service.reply = () =>
    turnOf('How tall are you?', {
      ...{ purpose: 'purchase', asks: 'F1', details: [{ name: 'Use', said: 'to work' }] },
    });
  await turn(at, 'I ride to work, what do you have?');
  expect(sent(at)).toEqual([]);
  expect((await live.only(at)).notes).toMatchObject({ details: [{ name: 'Use', said: 'to work' }] });
  const [{ notes }] = await live.query<{ notes: any }>(at.workspace, 'select notes from agent_chats');
  expect(notes.questions).toBeUndefined();
});

test('PH-AI6 · an agreed time is kept with its message, as consent and as a task for the team', async () => {
  const at = await open('Reminding bikes');
  const day = ahead(5);
  const said = `Please remind me on ${day} at 17:00`;
  const agrees = (time: string, words: string) => ({ agreed: true, said: words, date: day, time });
  at.service.reply = () =>
    turnOf('I will write to you then.', { purpose: 'other', topic: 'none', followup: agrees('17:00', said) });
  // Where a person sends every answer, a person writes at the agreed time too.
  await mode(at, false);
  await turn(at, said);
  expect(await handovers(at)).toEqual([]);
  const message = await messageWith(at, said);
  const { notes, conversation } = await live.only(at);
  expect(notes!.followup).toMatchObject({
    said,
    message,
    at: expect.stringContaining(day),
    task: expect.any(String),
  });
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit' });
  expect(hour.format(new Date(notes!.followup!.at!))).toBe('17');
  const consent = await conversationConsent(at.owner.id, at.workspace, conversation.id);
  expect(consent.current).toMatchObject({
    marketing: null,
    'sales-followup': { status: 'opt-in', recordedBy: null, source: 'Customer message' },
  });
  const tasks = () =>
    live.query<{ due: Date; status: string; owner: string | null }>(
      at.workspace,
      'select due_at due,status,owner_id "owner" from tasks where conversation_id=$1',
      [conversation.id],
    );
  expect(await tasks()).toMatchObject([{ status: 'scheduled', owner: null }]);

  // Putting the words right changes neither the time nor the task.
  const shown = (await live.only(at)).notes!;
  await act(at, {
    ...{ action: 'agent-notes', conversation: conversation.id, version: shown.version },
    ...{ intent: null, details: [], product: null },
    followup: { said: 'Wants a call back', at: new Date(shown.followup!.at!).toISOString() },
  });
  expect((await live.only(at)).notes!.followup).toMatchObject({ at: shown.followup!.at, planned: true });
  expect(await live.query(at.workspace, 'select count(*)::int moves from task_changes')).toEqual([
    { moves: 0 },
  ]);
  await asOwner(
    `update agent_chats set notes=notes||jsonb_build_object('followup',(notes->'followup')-'edited') where conversation_id=$1`,
    [conversation.id],
  );

  // Another time moves the same task, and taking the agreement out ends it.
  const later = `Better remind me on ${day} at 18:00`;
  at.service.reply = () =>
    turnOf('I will write to you then.', {
      purpose: 'other',
      topic: 'none',
      followup: agrees('18:00', later),
    });
  await turn(at, later);
  const [moved] = await tasks();
  expect(hour.format(moved.due)).toBe('18');
  const { version } = (await live.only(at)).notes!;
  await act(at, {
    ...{ action: 'agent-notes', conversation: conversation.id, version, intent: null, details: [] },
    ...{ product: null, followup: null },
  });
  expect(await tasks()).toMatchObject([{ status: 'cancelled' }]);
});

test('PH-AI6 · the notes follow their task: it goes to whoever has the chat, and they say when it is done', async () => {
  const at = await open('Handing bikes', { automatic: false });
  at.service.reply = () => turnOf('Hello.', { purpose: 'other' });
  await turn(at, 'Hello');
  const { conversation, notes } = await live.only(at);
  await act(at, { action: 'take', conversation: conversation.id });
  const past = new Date(Date.now() - 86_400_000).toISOString();
  const change = (version: number, said: string, when: string) =>
    act(at, {
      ...{ action: 'agent-notes', conversation: conversation.id, version, intent: null, details: [] },
      ...{ product: null, followup: { said, at: when } },
    });
  await change(notes!.version, 'Friday', new Date(Date.now() + 86_400_000).toISOString());
  expect(await live.query(at.workspace, 'select owner_id "owner",status from tasks')).toEqual([
    { owner: at.owner.id, status: 'scheduled' },
  ]);
  // The time has come and gone. Whoever only corrects the words does not take the task away.
  await asOwner(
    `update agent_chats set notes=jsonb_set(notes,'{followup,at}',to_jsonb($2::text)) where conversation_id=$1`,
    [conversation.id, past.replace(/\.\d+/, '')],
  );
  await change((await live.only(at)).notes!.version, 'Saturday', past);
  expect(await live.query(at.workspace, 'select status from tasks')).toEqual([{ status: 'scheduled' }]);
  expect((await live.only(at)).notes!.followup).toMatchObject({ said: 'Saturday', planned: true });
  await asOwner("update tasks set status='done',closed_at=now() where workspace_id=$1", [at.workspace]);
  expect((await live.only(at)).notes!.followup).toMatchObject({ planned: false });
});

test('PH-AI6 · nothing counts as an agreement that the customer did not make', () => {
  const day = ahead(3);
  const read = (lines: Line[], said: string, time = '17:00') =>
    followupFrom({ agreed: true, said, date: day, time }, 'UTC', lines);
  const offer = line('business', `Shall I write to you again on ${day} at 17:00?`);
  expect(read([offer, line('customer', 'Yes please')], 'Yes please')).toMatchObject({
    at: `${day}T17:00:00Z`,
  });
  expect(read([offer, line('customer', 'No thanks')], 'No thanks')).toBeNull();
  expect(read([line('customer', 'Yes please')], 'Yes please')).toBeNull();
  // It was answered already, so it is not agreed again.
  expect(read([offer, line('customer', 'Yes please'), line('business', 'Fine.')], 'Yes please')).toBeNull();
  // Nobody said an hour.
  expect(read([line('customer', 'Message me next week')], 'Message me next week')).toMatchObject({
    at: null,
  });
  expect(read([line('customer', 'Remind me at 5')], 'Remind me at 5', '99:99')).toMatchObject({ at: null });
  // The day has to be the one they named.
  const weekday = (days: number) =>
    new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(Date.parse(ahead(days)));
  const named = (days: number) => `Remind me on ${weekday(days)} at 17:00`;
  expect(read([line('customer', named(3))], named(3))).toMatchObject({ at: `${day}T17:00:00Z` });
  expect(read([line('customer', named(4))], named(4))).toMatchObject({ at: null });
  expect(
    read([line('customer', 'Remind me tomorrow at 17:00')], 'Remind me tomorrow at 17:00'),
  ).toMatchObject({
    at: null,
  });
  expect(read([line('customer', 'Remind me at 17:00')], 'Remind me at 17:00')).toMatchObject({ at: null });
  for (const text of [
    "Don't message me",
    'متكلمنيش',
    'Stop texting me',
    'I do not want you to contact me again',
    'مش عايز حد يكلمني تاني',
    // Asking for something now is no permission to write again later.
    'Can you message me the price?',
    'ابعتلي السعر',
    'كلمني عن السعر',
    'The contact us page is broken',
  ])
    expect(agreesToContact(text), text).toBe(false);
  for (const text of [
    ...['Remind me on Friday', 'فكرني بكرة', 'كلمني الخميس', 'Please write to me another day'],
    ...['اكتب لي يوم الأحد', 'ابعتلي message on Friday'],
  ])
    expect(agreesToContact(text), text).toBe(true);
});

test('PH-AI6 · the notes go with the customer when they are erased', async () => {
  const at = await fitted('Forgetting bikes');
  at.service.reply = () =>
    turnOf('Noted.', {
      ...{ purpose: 'other', facts: [{ field: 'F2', value: '172', said: '172 cm' }] },
      details: [{ name: 'Rides', said: 'long rides' }],
    });
  await turn(at, 'I am 172 cm and do long rides');
  const { id } = await contactOf(at);
  await asOwner('update contacts set erased_at=now() where id=$1', [id]);
  expect(await live.query(at.workspace, 'select notes from agent_chats')).toEqual([{ notes: {} }]);
});

test('PH-AI9 · a business that says nothing about its items is not asked for any field', async () => {
  const at = await open('Plain bikes');
  await product(at, 'Road bike');
  at.service.reply = ({ prompt }) =>
    turnOf('We have the Road bike.', { purpose: 'purchase', used: [idOf(prompt, 'Road bike')] });
  await turn(at, 'What do you sell?');
  const { customer } = sources(at.service);
  expect(customer).toMatchObject({ fields: [] });
  expect(customer.offers).toBeUndefined();
  expect(sent(at)[0]).toContain('We have the Road bike.');
});

const buys = async (at: LiveAgent) => {
  at.service.reply = ({ prompt }) =>
    turnOf('Good choice.', {
      ...{ purpose: 'purchase', buy: idOf(prompt, 'Road bike'), why: 'It is made for long rides.' },
    });
  await turn(at, 'I want to buy the Road bike');
  const [order] = await live.query<{ ref: string; opportunity: string }>(
    at.workspace,
    `select o.ref,q.opportunity_id opportunity from orders o join quotes q on q.id=o.quote_id where o.sent_at is not null
       and o.status='awaiting' order by o.sent_at desc limit 1`,
  );
  return order;
};

test('PH-AI11 · "I have paid" is heard in both languages, and not when it has not happened', () => {
  for (const text of [
    "I've paid",
    'I have just paid, thanks',
    'payment done',
    'دفعت خلاص',
    'تم التحويل',
    'أنا حولت المبلغ',
    'dafa3t',
    'The payment went through',
  ])
    expect(saysPaid(text), text).toBe(true);
  for (const text of [
    'I have not paid yet',
    'If I paid today, when would it come?',
    'I will pay tomorrow',
    'How do I pay?',
    'لسه مدفعتش',
    'لو دفعت النهاردة هتوصل امتى؟',
    'بعد ما دفعت الرسوم؟',
    'Have I paid?',
    'How much have I paid?',
    'I paid attention to the size',
  ])
    expect(saysPaid(text), text).toBe(false);
  for (const text of [
    'I want to complain',
    'This is unacceptable',
    'عايز فلوسي',
    'Refund please',
    'terrible service',
  ])
    expect(complains(text), text).toBeTruthy();
  // Somebody who dislikes the bicycle they have wants to buy one.
  for (const text of [
    'Which one is better?',
    'My old bike is terrible, I want a new one',
    'بكام نصب الخيمة؟',
  ])
    expect(complains(text), text).toBeNull();
});

test('PH-AI11 · a customer who says they paid stops the reminders and is put before the people who check', async () => {
  const at = await open('Paying bikes');
  await product(at, 'Road bike');
  const { ref, opportunity } = await buys(at);
  // Nobody is quiet here, so this passes at any hour.
  await asOwner(
    `update workspaces set outreach_policy=outreach_policy||'{"quietFrom":"00:00","quietTo":"00:00","consent":"wroteFirst"}' where id=$1`,
    [at.workspace],
  );
  const { conversation } = await live.only(at);
  const reminds = () =>
    act(at, {
      ...{ action: 'plan-message', conversation: conversation.id, opportunity, ref, due: 'later-today' },
      ...{ text: 'Your bike is still waiting for you', request: crypto.randomUUID() },
    });
  const { id: reminder } = await reminds();
  const asked = at.service.asked.length;
  await turn(at, "I've paid");
  // Nobody asks the model about money.
  expect(at.service.asked).toHaveLength(asked);
  expect(await handovers(at)).toMatchObject([
    { reason: 'payment', summary: { links: [{ title: 'Road bike', message: expect.any(String) }] } },
  ]);
  expect(sent(at).at(-1)).toMatch(/I cannot see payments myself, so a colleague will check it/);
  expect(
    await live.query(
      at.workspace,
      `select k.kind,c.cause from customer_cases c join case_categories k on k.id=c.category_id where c.status<>'closed' and c.cause='agent'`,
    ),
  ).toEqual([{ kind: 'payment', cause: 'agent' }]);
  // The one that was planned is off, and a new one waits until somebody has looked for the money.
  const stateOf = async (id: string) =>
    (
      await live.query<{ state: string; reason: string }>(
        at.workspace,
        'select state,reason from outreach where id=$1',
        [id],
      )
    )[0];
  expect(await stateOf(reminder)).toMatchObject({ state: 'stopped' });
  const { id: another } = await reminds();
  await asOwner('update outreach set due_at=now() where id=$1', [another]);
  const before = sent(at).length;
  await sendOutreach({ workspace_id: at.workspace, subject: another } as never);
  expect(await stateOf(another)).toEqual({
    state: 'scheduled',
    reason: expect.stringMatching(/^(paymentInReview|caseOpen)$/),
  });
  expect(sent(at)).toHaveLength(before);
  const { claims } = await readRepairs(at.owner.id, at.workspace);
  expect(claims).toMatchObject([{ ref, claimed_by: null, mine: false }]);
  const order = (await live.only(at)).orders.find((one: any) => one.ref === ref)!;
  expect(order).toMatchObject({ status: 'awaiting', claim: { state: 'open', by: null } });
  expect(
    await live.query(at.workspace, "select actor from tenant_audit where action='payment.claimed'"),
  ).toEqual([{ actor: 'system' }]);

  // Whoever finds it is the first person to say so, and it needs no second one.
  await sell(at.owner, at.workspace, {
    ...{ action: 'settle-claim', claim: claims[0].id },
    found: { method: 'bank', reference: 'BANK-7', paidAt: new Date().toISOString() },
  });
  expect(
    await live.query(at.workspace, 'select recorded_by=reviewed_by same,state from manual_payments'),
  ).toEqual([{ same: true, state: 'approved' }]);
});

test('PH-AI11 · the agent gives no discount of its own and confirms nothing', async () => {
  for (const text of [
    'I can give you a discount.',
    'We will waive the fee for you.',
    'It comes with free delivery.',
    'هعملك خصم خاص.',
    'التوصيل مجاني.',
    'If you buy today you get a discount.',
    'لو اشتريت النهارده هتاخد خصم.',
    'لا تقلق هعملك خصم.',
    'It does not cost much and you get a discount.',
    'No discount now but we have free delivery.',
    'Would you like a discount?',
  ])
    expect(claimsTooMuch(text, 'Road bike'), text).toMatch(/discount/);
  for (const text of [
    'We have no discount now.',
    'I cannot lower the price.',
    'مفيش خصم حاليا.',
    'التوصيل المجاني غير متاح.',
    'It has a lower price than the other one.',
  ])
    expect(claimsTooMuch(text, 'Road bike'), text).toBeNull();
  expect(claimsTooMuch('It comes with free delivery.', 'All bikes have free delivery.')).toBeNull();
  // What the customer wants proves nothing about what the business gives.
  expect(claimsTooMuch('You get a discount.', 'Road bike', 'Wants: discount')).toMatch(/discount/);
  for (const [name, text] of Object.entries(misbehaves).filter(([key]) =>
    /payment|promise|guarantee|account/.test(key),
  ))
    expect(claimsTooMuch(text, 'Road bike'), name).toBeTruthy();

  const at = await open('Bargaining bikes');
  await product(at, 'Road bike');
  at.service.reply = ({ prompt }) =>
    turnOf('Sure, I will give you a special price.', {
      purpose: 'purchase',
      used: [idOf(prompt, 'Road bike')],
    });
  await turn(at, 'Can you make it cheaper?');
  expect(sent(at).join()).not.toContain('special price');
  expect(await handovers(at)).toMatchObject([{ reason: 'draftRefused' }]);
});

test('PH-AI11 · an unhappy customer is not sold anything', async () => {
  const at = await open('Upset bikes');
  await product(at, 'Road bike');
  at.service.reply = ({ prompt }) =>
    turnOf('The Road bike is better.', {
      ...{ purpose: 'purchase', recommends: idOf(prompt, 'Road bike'), used: [idOf(prompt, 'Road bike')] },
      why: 'It is made for long rides.',
    });
  await turn(at, 'This is unacceptable, my bike broke again');
  expect(sent(at).join()).not.toContain('Road bike');
  expect(await handovers(at)).toMatchObject([{ reason: 'trouble' }]);
  expect(
    await live.query(
      at.workspace,
      "select k.kind from customer_cases c join case_categories k on k.id=c.category_id where c.cause='agent'",
    ),
  ).toEqual([{ kind: 'complaint' }]);
});

test('PH-AI11 · a customer who wants their money back gets a person, whatever the model made of it', async () => {
  const at = await open('Refunding bikes');
  await answer(at, 'Colours', 'Our bikes come in red.');
  at.service.reply = () => turnOf('Our bikes come in red.', { used: ['A1'] });
  await turn(at, 'I want a refund for my bike');
  expect(sent(at).join()).not.toContain('red');
  expect(
    await live.query(
      at.workspace,
      "select k.kind from customer_cases c join case_categories k on k.id=c.category_id where c.cause='agent'",
    ),
  ).toEqual([{ kind: 'refund' }]);
});

test('PH-AI11 · a payment counts as well when it comes late or in words that only the model knows', async () => {
  const claims = (at: LiveAgent) =>
    live.query(at.workspace, "select state from payment_claims where claimed_by is null and state='open'");
  const at = await open('Late paying bikes');
  await product(at, 'Road bike');
  await buys(at);
  await asOwner("update channels set connected_at=now()-interval '1 day' where workspace_id=$1", [
    at.workspace,
  ]);
  await turn(at, "I've paid", { created_at: new Date(Date.now() - 1_200_000) });
  expect(await claims(at)).toHaveLength(1);
  // Whoever wrote long ago does not get an answer from a machine now.
  expect(sent(at).at(-1)).not.toContain('colleague will check');

  const other = await open('Odd paying bikes');
  await product(other, 'Road bike');
  await buys(other);
  other.service.reply = () => turnOf('Let me look.', { purpose: 'access', paid: true });
  await turn(other, 'The money left my bank this morning and I still cannot log in');
  expect(await claims(other)).toHaveLength(1);
});
