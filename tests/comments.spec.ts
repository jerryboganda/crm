import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { en } from '../app/language';
import { draftOf, type FakeAi, fakeAi } from './fake-ai';
import { fakeMeta, type MetaPage } from './fake-meta';
import { commentNews, digits, signedBy, type Words } from './meta-comments';
import { liveShops } from './live-shop';
import { asOwner, operator, takesTurns, type User } from './people';
import { aiAction, aiSettings } from '../src/ai/settings';
import { applyRetention } from '../src/care';
import { channelAction, channelSettings } from '../src/channel-settings';
import { draftComment } from '../src/ai/comment-drafts';
import { commentSettings, topicAction } from '../src/comment-answers';
import { actComments, commentAction, commentFilters, listComments, readComments } from '../src/comments';
import { commentSteps, commentSupport, permissionsFor } from '../src/comment-support';
import { receiveMeta } from '../src/meta-events';
import { actBusinesses, businessAction } from '../src/platform/businesses';
import { readWorkspace, actWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
type Shop = Awaited<ReturnType<typeof live.shop>>;
let meta: Awaited<ReturnType<typeof fakeMeta>>;
const { onFacebook, onInstagram } = commentNews(() => meta);
const settings: Record<string, string> = {
  CRM_META_APP_ID: '1234567890',
  CRM_META_CONFIG_ID: '9876543210',
  CRM_META_PAGES_CONFIG_ID: '5556667778',
  CRM_META_APP_SECRET: 'local-only-app-secret',
};
test.beforeAll(async () => {
  meta = await fakeMeta();
  Object.assign(process.env, settings, { CRM_META_GRAPH_URL: meta.url });
});
test.afterAll(async () => {
  for (const name of [...Object.keys(settings), 'CRM_META_GRAPH_URL']) delete process.env[name];
  await meta.close();
});

const everything = [...new Set(Object.values(permissionsFor).flatMap((one) => Object.values(one).flat()))];

/** A business whose owner signed in with Meta and chose a Page that has an Instagram account. */
async function commented(name: string, granted: string[] | null = everything) {
  const at = await live.shop(name);
  const page: MetaPage = {
    ...{ id: digits(), name: `${name} Page` },
    instagram: { id: digits(15), username: 'harbour.bicycles' },
  };
  const code = `code-${crypto.randomUUID()}`;
  meta.people.set(code, { id: digits(16), pages: [page] });
  live.server.pages.set(`person-${code}`, [{ id: page.id, name: page.name }]);
  meta.allow(granted);
  const act = (action: object) => channelSettings(at.owner.id, at.workspace, channelAction.parse(action));
  const { offered } = await act({ action: 'list-pages', code });
  await act({ action: 'sign-in-page', ticket: offered!.ticket, page: page.id });
  return { ...at, page, code, renew: act };
}
type Commented = Awaited<ReturnType<typeof commented>>;

const send = (body: string, secret = settings.CRM_META_APP_SECRET) =>
  receiveMeta(
    new Request('http://127.0.0.1/api/webhooks/meta', {
      method: 'POST',
      body,
      headers: signedBy(secret, body),
    }),
  );
const list = (at: Shop, filters: object = {}, by: User = at.owner) =>
  listComments(by.id, at.workspace, commentFilters.parse({ view: 'all', ...filters }));
const open = async (at: Shop, by: User = at.owner) =>
  readComments(by.id, at.workspace, (await list(at, {}, by)).rows[0].id);
const act = (at: Shop, action: object, by: User = at.owner) =>
  actComments(by.id, at.workspace, commentAction.parse(action));
const says = (at: Shop, action: string, comment: string, text?: string, by?: User) =>
  act(at, { action, comment, ...(text && { text }), request: crypto.randomUUID() }, by);
const topic = (at: Shop, action: object, by: User = at.owner) =>
  commentSettings(by.id, at.workspace, topicAction.parse(action));
const approve = async (at: Shop, id: string) => {
  const { version } = (await commentSettings(at.owner.id, at.workspace)).topics.find((one) => one.id === id)!;
  return topic(at, { action: 'approve', topic: id, version });
};
/** The model that says an automatic text answers the comment. Without one a person answers every comment. */
const confirms = new Set<string>();
let judge: FakeAi | undefined;
test.afterAll(async () => {
  await judge?.stop();
});
async function confirming(at: Shop) {
  if (confirms.has(at.workspace)) return;
  confirms.add(at.workspace);
  judge ??= Object.assign(await fakeAi(), { reply: () => ({ answers: true }) });
  const ai = (fields: object) => aiSettings(at.owner.id, at.workspace, aiAction.parse(fields));
  await ai({
    ...{ action: 'connect', purpose: 'text', provider: 'compatible', endpoint: judge.address },
    ...{ key: judge.key, model: 'steady-1', agreed: true },
  });
  await ai({
    ...{ action: 'save', drafts: true, voice: false, checks: 'off', arabic: 'egyptian' },
    ...{ textCap: 1_000_000, speechMinutes: 60 },
  });
}
async function approved(at: Shop, fields: object = {}) {
  await confirming(at);
  const { topics } = await topic(at, {
    ...{ action: 'save', name: 'Opening hours', words: ['open', 'hours', 'مواعيد'] },
    ...{ en: 'We are open every day from ten to eight.', ar: 'نفتح يوميًا من العاشرة إلى الثامنة.' },
    ...fields,
  });
  const { id } = topics.find(({ name }) => name === ((fields as { name?: string }).name ?? 'Opening hours'))!;
  await approve(at, id);
  return id;
}
/** What Meta holds under one comment from the business itself. */
const answers = (comment: string, self: string) =>
  [...meta.comments.values()].filter(({ under, from, gone }) => under === comment && from === self && !gone);
const settle = async (at: Shop, rounds = 3) => {
  for (let round = 0; round < rounds; round++) {
    await live.now(at.workspace);
    await live.work(2);
  }
};
const jobs = (at: Shop) =>
  live.query<{ kind: string; last_error: string }>(
    at.workspace,
    "select kind,last_error from jobs where kind like 'comment.%'",
  );

test('PH-B04 · comments on posts and adverts of both platforms show the text, the author, the post and the campaign', async () => {
  const at = await commented('Comment shop');
  const ad = digits(15);
  await live.query(
    at.workspace,
    "insert into campaigns (workspace_id,id,family,name) values ($1,'00000000-0000-4000-8000-000000000001','meta','Spring rides')",
    [at.workspace],
  );
  await live.query(
    at.workspace,
    `insert into campaign_keys (workspace_id,family,key,campaign_id,proof)
     values ($1,'meta',$2,'00000000-0000-4000-8000-000000000001','id')`,
    [at.workspace, ad],
  );
  const first = onFacebook(at, 'Do you repair old bicycles?');
  const second = onFacebook(at, 'Nice advert', { dark: true });
  const third = onInstagram(at, 'Which size is this one?');
  const fourth = onInstagram(at, 'Is delivery possible?', { ad });
  meta.posts.set(first.post, {
    message: 'Our workshop is open again',
    permalink_url: 'https://www.facebook.com/harbour/posts/1',
    is_published: true,
  });
  meta.posts.set(third.post, { caption: 'New frames', permalink: 'https://www.instagram.com/p/abc/' });
  for (const { body } of [first, second, third, fourth]) await send(body);
  await live.work();

  const seen = Object.fromEntries((await list(at)).rows.map((row) => [row.text, row]));
  expect(seen['Do you repair old bicycles?']).toMatchObject({
    ...{
      platform: 'facebook',
      placement: 'post',
      author: 'Mona Adel',
      excerpt: 'Our workshop is open again',
    },
    ...{ campaign: null, waiting: true, assignee: null },
  });
  expect(seen['Nice advert']).toMatchObject({ platform: 'facebook', placement: 'ad' });
  expect(seen['Which size is this one?']).toMatchObject({ platform: 'instagram', placement: 'post' });
  expect(seen['Is delivery possible?']).toMatchObject({
    ...{ platform: 'instagram', placement: 'ad', author: 'mona.rides', campaign: 'Spring rides' },
  });
  const texts = async (filters: object) => (await list(at, filters)).rows.map(({ text }) => text);
  expect(await texts({ platform: 'instagram', placement: 'ad' })).toEqual(['Is delivery possible?']);
  expect(await texts({ platform: 'facebook', placement: 'post' })).toEqual(['Do you repair old bicycles?']);

  const shown = await readComments(at.owner.id, at.workspace, seen['Which size is this one?'].id);
  expect(shown.thread).toMatchObject({
    url: 'https://www.instagram.com/p/abc/',
    account: '@harbour.bicycles',
  });
  const linked = await readComments(at.owner.id, at.workspace, seen['Do you repair old bicycles?'].id);
  expect(linked.comments[0].link).toBe(
    `https://www.facebook.com/harbour/posts/1?comment_id=${first.id.split('_')[1]}`,
  );
  // The Page reports comments, and its key for them is kept sealed.
  expect(meta.subscribed.at(-1)!.fields).toContain('feed');
  const [{ secret }] = await live.query<{ secret: string }>(
    at.workspace,
    'select secret from comment_access',
  );
  expect(secret).not.toContain(at.page.id);
  expect(JSON.stringify([shown, await commentSettings(at.owner.id, at.workspace)])).not.toContain(secret);
});

test('PH-B04 · a comment opens no reply window, starts no chat and an unsigned one is refused', async () => {
  const at = await commented('Window shop');
  const { body } = onFacebook(at, 'Hello, WhatsApp me');
  await expect(send(body, 'another-secret')).rejects.toMatchObject({ status: 401 });
  expect((await list(at)).rows).toEqual([]);
  const { chat, event } = await at.says('Hi there');
  await at.deliver(event);
  await asOwner("update messages set created_at=now()-interval '3 days' where workspace_id=$1", [
    at.workspace,
  ]);
  const before = await live.query(at.workspace, 'select id,last_message_at,waiting_since from conversations');
  await send(body);
  await send(onInstagram(at, 'Hello again').body);
  await live.work();
  expect((await list(at)).rows).toHaveLength(2);
  expect(
    await live.query(at.workspace, 'select id,last_message_at,waiting_since from conversations'),
  ).toEqual(before);
  expect(chat).toBeTruthy();
  await expect(live.reply(at, 'A free text')).rejects.toMatchObject({ code: 'windowClosed' });
});

test('PH-B04 · a delivery that comes twice gives one comment and one automatic answer', async () => {
  const at = await commented('Repeat shop');
  await approved(at);
  const one = onFacebook(at, 'What are your hours?');
  await Promise.all([send(one.body), send(one.body)]);
  await send(one.body);
  await live.work();
  await send(one.body);
  await settle(at);
  expect(answers(one.id, at.page.id).map(({ text }) => text)).toEqual([
    'We are open every day from ten to eight.',
  ]);
  const { comments, thread } = await open(at);
  expect(comments.map(({ own, by, topic: which }) => ({ own, by, which }))).toEqual([
    { own: false, by: null, which: null },
    { own: true, by: null, which: 'Opening hours' },
  ]);
  expect(thread.waiting).toBe(false);
  // Our own answer comes back as news, which adds nothing.
  const [mine] = answers(one.id, at.page.id);
  await send(
    onFacebook(at, mine.text, { post: one.post, id: mine.id, under: one.id, from: at.page.id }).body,
  );
  expect((await open(at)).comments).toHaveLength(2);
  expect(await jobs(at)).toEqual([]);
});

for (const how of ['the line breaks', 'the database is lost'] as const)
  test(`PH-B04 · one answer reaches the customer when ${how} between sending and saving`, async () => {
    const at = await commented('Crash shop');
    await approved(at);
    const one = onInstagram(at, 'Are you open today?');
    if (how === 'the line breaks') meta.hangUp();
    else {
      const name = `lost_${at.workspace.replaceAll('-', '')}`;
      await asOwner(`create function ${name}() returns trigger language plpgsql as $$ begin
        if new.workspace_id='${at.workspace}' and new.state='sent' then raise exception 'lost'; end if; return new; end $$`);
      await asOwner(
        `create trigger ${name} before update on comment_actions for each row execute function ${name}()`,
      );
      await send(one.body);
      await live.work();
      await asOwner(`drop trigger ${name} on comment_actions`);
      await asOwner(`drop function ${name}()`);
    }
    await send(one.body);
    await live.work();
    const self = at.page.instagram!.id;
    expect(answers(one.id, self)).toHaveLength(1);
    const state = async () =>
      (await live.query<{ state: string }>(at.workspace, 'select state from comment_actions'))[0].state;
    expect(await state()).toBe('sending');
    await settle(at);
    expect(answers(one.id, self)).toHaveLength(1);
    expect(await state()).toBe('sent');
    expect((await open(at)).comments).toHaveLength(2);
  });

test('PH-B04 · a try that never arrived is repeated once, and one that stays unclear waits for a person', async () => {
  const at = await commented('Unclear shop');
  const one = onFacebook(at, 'Can I bring my own helmet?');
  await send(one.body);
  const { comments } = await open(at);
  meta.refuse(2);
  await says(at, 'reply', comments[0].id, 'Of course you can.');
  await live.work();
  expect(answers(one.id, at.page.id)).toHaveLength(0);
  // Too soon to say that it is not there.
  await settle(at, 1);
  expect(answers(one.id, at.page.id)).toHaveLength(0);
  await live.query(at.workspace, "update comment_actions set attempted_at=now()-interval '1 minute'");
  await settle(at, 1);
  expect(answers(one.id, at.page.id)).toHaveLength(1);

  for (let round = 0; round < 5; round++) meta.refuse(2);
  await says(at, 'reply', comments[0].id, 'And a spare one.');
  for (let round = 0; round < 6; round++) {
    await live.query(
      at.workspace,
      "update comment_actions set attempted_at=now()-interval '1 minute' where state='sending'",
    );
    await settle(at, 1);
  }
  const entry = (await open(at)).comments[0].entries[0];
  expect(entry).toMatchObject({ kind: 'reply', state: 'unsure', failure: 'neverLeft' });
  await act(at, { action: 'again', entry: entry.id });
  await live.work();
  expect(answers(one.id, at.page.id).map(({ text }) => text)).toEqual([
    'Of course you can.',
    'And a spare one.',
  ]);
  await expect(act(at, { action: 'again', entry: entry.id })).rejects.toMatchObject({
    code: 'commentCleared',
  });
});

test('PH-B04 · staff answer in public and once in private, hide and delete, and a colleague has to take over first', async () => {
  const at = await commented('Staff shop');
  const [sara, omar] = [await live.colleague(at, 'Sara'), await live.colleague(at, 'Omar')];
  const one = onFacebook(at, 'My order is late');
  await send(one.body);
  const { comments, thread } = await open(at, sara);
  const [{ id }] = comments;
  const request = crypto.randomUUID();
  const words = { action: 'reply', comment: id, text: 'We are sorry. Let us check.', request };
  await act(at, words, sara);
  // A double click or a lost answer sends the same request again.
  await act(at, words, sara);
  await live.work();
  expect(answers(one.id, at.page.id)).toHaveLength(1);
  const after = await open(at, sara);
  expect(after.thread).toMatchObject({ assignee: sara.id, holder: 'Sara', by_hand: true, waiting: false });
  expect(after.comments[1]).toMatchObject({ own: true, by: 'Sara', text: words.text });

  await expect(says(at, 'reply', id, 'Hello', omar)).rejects.toMatchObject({ code: 'commentOwned' });
  await act(at, { action: 'take', thread: thread.id });
  await expect(says(at, 'reply', id, 'Hello', sara)).rejects.toMatchObject({ code: 'commentOwned' });
  await act(at, { action: 'take', thread: thread.id });

  await says(at, 'private', id, 'Please tell us your order number here.');
  await live.work();
  expect(meta.comments.get(one.id)!.privately).toEqual(['Please tell us your order number here.']);
  await expect(says(at, 'private', id, 'Once more')).rejects.toMatchObject({ code: 'alreadyPrivate' });

  await says(at, 'hide', id);
  await live.work();
  expect(meta.comments.get(one.id)!.hidden).toBe(true);
  expect((await open(at)).comments[0].hidden).toBe(true);
  await says(at, 'unhide', id);
  await live.work();
  expect(meta.comments.get(one.id)!.hidden).toBe(false);

  await says(at, 'delete', id);
  await live.work();
  expect(meta.comments.get(one.id)!.gone).toBe(true);
  expect((await readComments(at.owner.id, at.workspace, thread.id)).comments[0]).toMatchObject({
    ...{ gone: true, text: '', author: null },
  });
  const trail = await live.query<{ action: string }>(
    at.workspace,
    "select action from tenant_audit where action like 'comments.%' order by occurred_at,action",
  );
  expect(new Set(trail.map(({ action }) => action))).toEqual(
    new Set([
      ...['comments.taken', 'comments.reply', 'comments.private', 'comments.hide', 'comments.unhide'],
      'comments.delete',
    ]),
  );
});

test('PH-B04 · an agent cannot delete a comment, and one that is older than a week takes no private answer', async () => {
  const at = await commented('Rules shop');
  const sara = await live.colleague(at, 'Sara');
  await send(onFacebook(at, 'An old question', { ago: 8 * 86_400_000 }).body);
  const [{ id }] = (await open(at, sara)).comments;
  await expect(says(at, 'delete', id, undefined, sara)).rejects.toMatchObject({ code: 'denied' });
  await expect(act(at, { action: 'forget', comment: id }, sara)).rejects.toMatchObject({ code: 'denied' });
  await expect(says(at, 'private', id, 'Hello', sara)).rejects.toMatchObject({ code: 'tooLate' });
  expect((await open(at, sara)).mayDelete).toBe(false);
  const till = await live.colleague(at, 'Tarek', 'finance');
  await expect(list(at, {}, till)).rejects.toMatchObject({ code: 'denied' });
  await live.work();
  expect(meta.calls.filter(({ path }) => path.startsWith(`/${at.page.id}`))).toEqual([]);
});

test('PH-B04 · personal details never stand in a public answer, and move to a private one', async () => {
  const at = await commented('Private shop');
  await approved(at);
  const one = onFacebook(at, 'What are your hours? Call me on 0100 555 0147');
  await send(one.body);
  await live.work();
  expect(answers(one.id, at.page.id)).toEqual([]);
  expect(meta.comments.get(one.id)!.privately).toEqual(['We are open every day from ten to eight.']);
  const [{ id, personal }] = (await open(at)).comments;
  expect(personal).toBe(true);
  for (const text of ['We will call 01005550147.', 'Write to mona@example.test', 'سنتصل على ٠١٠٠٥٥٥٠١٤٧'])
    await expect(says(at, 'reply', id, text)).rejects.toMatchObject({ code: 'personalInPublic' });
  // The number of the business itself is no secret.
  await says(at, 'reply', id, `Our own number is ${at.inbox.phone_number}.`);
  await live.work();
  expect(answers(one.id, at.page.id)).toHaveLength(1);
});

test('PH-B04 · only a text that a manager approved for one topic goes out by itself, and any change needs approval again', async () => {
  const at = await commented('Topic shop');
  await confirming(at);
  const sara = await live.colleague(at, 'Sara');
  const texts = { name: 'Opening hours', words: ['hours'], en: 'We open at ten.' };
  await expect(topic(at, { action: 'save', ...texts }, sara)).rejects.toMatchObject({ code: 'denied' });
  const ask = async (words: string, about: Words = {}) => {
    const one = onFacebook(at, words, about);
    await send(one.body);
    await live.work();
    return answers(one.id, at.page.id).map(({ text }) => text);
  };
  const { topics } = await topic(at, { action: 'save', ...texts });
  expect(await ask('What are your hours?')).toEqual([]);
  await approve(at, topics[0].id);
  expect(await ask('What are your HOURS?')).toEqual(['We open at ten.']);
  expect(await ask('I love this bicycle')).toEqual([]);
  // It has no Arabic text, so a person answers.
  expect(await ask('hours؟ مواعيدكم ايه')).toEqual([]);
  // An old comment that Meta reports late, and a person who took over.
  expect(await ask('Your hours?', { ago: 30 * 3_600_000 })).toEqual([]);
  await topic(at, { action: 'save', ...texts, topic: topics[0].id, en: 'We open at nine.' });
  expect(await ask('And your hours?')).toEqual([]);
  await approve(at, topics[0].id);
  await approved(at, { name: 'Delivery', words: ['delivery'], en: 'We deliver.', ar: null });
  expect(await ask('What are the hours for delivery?')).toEqual([]);
  await topic(at, { action: 'pause', topic: topics[0].id });
  expect(await ask('Hours please')).toEqual([]);
  // Arabic writes "your" onto the word, and a longer word that only starts alike is another word.
  await approved(at, { name: 'Timetable', words: ['مواعيد'], en: null, ar: 'نفتح في العاشرة.' });
  expect(await ask('مواعيدكم ايه؟')).toEqual(['نفتح في العاشرة.']);
  expect(await ask('مواعيدين')).toEqual([]);
});

test('PH-B04 · an automatic answer never holds a typed price, and one with a price needs a current offer', async () => {
  const at = await commented('Price shop');
  await confirming(at);
  const { id: product } = (await actWorkspace(at.owner, at.workspace, {
    ...{ action: 'product', name: 'City bicycle', sku: 'CITY', amount: 12_000 },
  } as never)) as { id: string };
  const save = (fields: object) =>
    topic(at, { action: 'save', name: 'Price', words: ['price', 'how much'], ...fields });
  await expect(save({ en: 'It costs £120.' })).rejects.toMatchObject({ code: 'topicPrice' });
  await expect(save({ ar: 'السعر ١٢٠ جنيه' })).rejects.toMatchObject({ code: 'topicPrice' });
  await expect(save({ en: 'Call 01005550147' })).rejects.toMatchObject({ code: 'topicPersonal' });
  await expect(save({ en: 'It costs {price}.' })).rejects.toMatchObject({ code: 'topicProduct' });
  const { topics } = await save({ en: 'The city bicycle costs {price} today.', product });
  await approve(at, topics[0].id);
  const first = onInstagram(at, 'How much is it?');
  await send(first.body);
  await live.work();
  const self = at.page.instagram!.id;
  expect(answers(first.id, self).map(({ text }) => text)).toEqual(['The city bicycle costs £120 today.']);
  await live.query(at.workspace, "update products set price_until=now()-interval '1 minute' where id=$1", [
    product,
  ]);
  const second = onInstagram(at, 'What is the price?');
  await send(second.body);
  await live.work();
  expect(answers(second.id, self)).toEqual([]);
});

test('PH-B04 · nothing answers by itself after a person took over, here or on Meta’s own pages', async () => {
  const at = await commented('Hands shop');
  await approved(at);
  const one = onFacebook(at, 'Hello?');
  await send(one.body);
  await act(at, { action: 'take', thread: (await open(at)).thread.id });
  await send(onFacebook(at, 'What are your hours?', { post: one.post, under: one.id }).body);
  await live.work();
  // Somebody answered on Facebook, and the news about it has not come.
  const two = onFacebook(at, 'Tell me your hours');
  meta.write(`${digits(10)}_${digits(10)}`, two.id, at.page.id, 'Ten to eight!');
  await send(two.body);
  await live.work();
  expect(meta.calls.filter(({ path }) => path.includes(one.id) || path.includes(two.id))).toEqual([]);
  const three = onFacebook(at, 'And hours on Friday?');
  await send(three.body);
  await send(onFacebook(at, 'Closed, sorry', { post: three.post, under: three.id, from: at.page.id }).body);
  await live.work();
  expect(meta.calls.filter(({ path }) => path.includes(three.id))).toEqual([]);
  expect((await list(at, { view: 'waiting' })).rows).toHaveLength(2);
});

test('PH-B04 · edits, hiding and deletion at Meta arrive in any order, and a deleted text is gone here', async () => {
  const at = await commented('Order shop');
  const one = onFacebook(at, 'Frist words');
  const about = { post: one.post, id: one.id };
  await send(one.body);
  await send(onFacebook(at, 'First words', { ...about, verb: 'edited' }).body);
  expect((await list(at)).rows[0].text).toBe('First words');
  await send(one.body);
  expect((await list(at)).rows[0].text).toBe('First words');
  await send(onFacebook(at, '', { ...about, verb: 'hide' }).body);
  // Hiding answers nobody, so the comment goes on waiting.
  expect(await open(at)).toMatchObject({
    thread: { waiting: true },
    comments: [{ hidden: true, text: 'First words' }],
  });
  await send(onFacebook(at, '', { ...about, verb: 'remove' }).body);
  expect((await list(at)).rows).toEqual([]);
  expect(await live.query(at.workspace, 'select text,author_ref,author_name from comments')).toEqual([
    { text: '', author_ref: null, author_name: null },
  ]);
  // The deletion of another comment comes before the comment does.
  const two = onFacebook(at, 'Never to be seen');
  await send(onFacebook(at, '', { post: two.post, id: two.id, verb: 'remove' }).body);
  await send(two.body);
  expect((await list(at)).rows).toEqual([]);
  // A second-level answer belongs to the first comment.
  const three = onFacebook(at, 'One');
  const below = onFacebook(at, 'Two', { post: three.post, under: three.id });
  await send(three.body);
  await send(below.body);
  await send(onFacebook(at, 'Three', { post: three.post, under: below.id }).body);
  expect((await open(at)).comments.map(({ text }) => text)).toEqual(['One', 'Two', 'Three']);
});

test('PH-B04 · a missing permission is named, a refusal says what is wrong, and a comment can be answered by hand', async () => {
  const at = await commented('Refused shop', [
    'pages_read_engagement',
    'pages_manage_metadata',
    'instagram_basic',
  ]);
  const { lines } = await commentSettings(at.owner.id, at.workspace);
  expect(lines.map(({ platform, state, missing }) => ({ platform, state, missing }))).toEqual([
    {
      ...{ platform: 'facebook', state: 'missing' },
      missing: ['pages_read_user_content', 'pages_manage_engagement', 'pages_messaging'],
    },
    {
      ...{ platform: 'instagram', state: 'missing' },
      missing: ['instagram_manage_comments', 'instagram_manage_messages'],
    },
  ]);
  const one = onFacebook(at, 'Can you help?');
  await send(one.body);
  const shown = await open(at);
  expect(shown).toMatchObject({ access: 'on', missing: { reply: ['pages_manage_engagement'] } });
  await says(at, 'reply', shown.comments[0].id, 'Yes');
  await live.work();
  expect((await open(at)).comments[0].entries[0]).toMatchObject({ state: 'failed', failure: 'permission' });
  expect(meta.calls.filter(({ path }) => path.includes(one.id))).toEqual([]);
  // Somebody answers on Facebook and says so here.
  expect((await act(at, { action: 'done', thread: shown.thread.id })).thread.waiting).toBe(false);
  expect(shown.comments[0].link).toMatch(/^https:\/\/www\.facebook\.com\//);

  // Without a list from Meta nothing is known, so Meta's own refusal is what counts.
  meta.allow(null);
  await at.renew({ action: 'sign-in-page', ticket: await ticket(at), page: at.page.id });
  for (const [code, failure] of [
    [10, 'permission'],
    [368, 'refused:368'],
    [190, 'token'],
  ] as const) {
    meta.refuse(code);
    await says(at, 'reply', shown.comments[0].id, `Try ${code}`);
    await live.work();
    expect((await open(at)).comments[0].entries.at(-1)).toMatchObject({ state: 'failed', failure });
  }
  expect((await open(at)).access).toBe('token');
  await at.renew({ action: 'sign-in-page', ticket: await ticket(at), page: at.page.id });
  expect((await open(at)).access).toBe('on');
});
const ticket = async (at: Commented) =>
  (await at.renew({ action: 'list-pages', code: at.code })).offered!.ticket;

test('PH-B04 · the key goes when the Page is removed, and what was written stays readable', async () => {
  const at = await commented('Leaving shop');
  await send(onFacebook(at, 'Bye').body);
  await live.query(at.workspace, "update channels set archived_at=now(),asset=null where kind='messenger'");
  expect(await live.query(at.workspace, 'select 1 from comment_access')).toEqual([]);
  const shown = await open(at);
  expect(shown.access).toBe('gone');
  await says(at, 'reply', shown.comments[0].id, 'Anyone?');
  await live.work();
  expect((await open(at)).comments[0].entries[0]).toMatchObject({ failure: 'notConnected' });
});

test('PH-B04 · one person’s comments can be erased here, and the retention rule takes old ones', async () => {
  const at = await commented('Forget shop');
  const other = { from: '555000111222', name: 'Hany Samir' };
  await send(onFacebook(at, 'I am Mona').body);
  await send(onFacebook(at, 'Mona again').body);
  await send(onFacebook(at, 'I am Hany', other).body);
  const rows = (await list(at)).rows;
  const hers = await readComments(
    at.owner.id,
    at.workspace,
    rows.find(({ text }) => text === 'I am Mona')!.id,
  );
  await act(at, { action: 'forget', comment: hers.comments[0].id });
  expect((await list(at)).rows.map(({ text }) => text)).toEqual(['I am Hany']);
  await asOwner('insert into retention_rules (workspace_id,people_months,updated_by) values ($1,6,$2)', [
    at.workspace,
    at.owner.id,
  ]);
  await live.query(at.workspace, "update comment_threads set last_at=now()-interval '7 months'");
  await applyRetention({ workspace_id: at.workspace, subject: at.workspace } as never);
  expect((await list(at)).rows).toEqual([]);
  expect((await list(at, { view: 'waiting' })).rows).toEqual([]);
  expect(
    await live.query(at.workspace, "select 1 from comments where text<>'' or author_name is not null"),
  ).toEqual([]);
});

test('PH-B04 · a team sees its own comments, others see none, and a member who leaves gives theirs back', async () => {
  const at = await commented('Team shop');
  const other = await live.shop('Other shop');
  const sara = await live.colleague(at, 'Sara');
  await send(onFacebook(at, 'Hello').body);
  const { thread } = await open(at, sara);
  await act(at, { action: 'take', thread: thread.id }, sara);
  expect((await list(at, { view: 'mine' }, sara)).rows).toHaveLength(1);
  await expect(readComments(other.owner.id, other.workspace, thread.id)).rejects.toMatchObject({
    status: 404,
  });
  await expect(readComments(other.owner.id, at.workspace, thread.id)).rejects.toMatchObject({ status: 403 });
  expect(
    (await readWorkspace(sara.id, at.workspace)).active &&
      (await readWorkspace(sara.id, at.workspace)).comments,
  ).toEqual({ on: true, waiting: 1 });
  expect((await readWorkspace(other.owner.id, other.workspace)).comments).toEqual({ on: false, waiting: 0 });
  // A supervisor of one team neither lists, opens nor takes what a rep of another team has.
  const nora = await live.colleague(at, 'Nora', 'manager');
  const write = (action: object) => actWorkspace(at.owner, at.workspace, action as never);
  await write({ action: 'team', name: 'North', members: [nora.id] });
  await write({ action: 'team', name: 'South', members: [sara.id] });
  await write({ action: 'member', member: nora.id, scope: 'teams' });
  expect((await list(at, {}, nora)).rows).toEqual([]);
  await expect(readComments(nora.id, at.workspace, thread.id)).rejects.toMatchObject({ status: 404 });
  await expect(act(at, { action: 'take', thread: thread.id }, nora)).rejects.toMatchObject({
    code: 'commentOwned',
  });
  await actWorkspace(at.owner, at.workspace, { action: 'revoke', member: sara.id } as never);
  expect((await open(at)).thread).toMatchObject({ assignee: null, holder: null });
});

test('PH-B04 · a draft uses the approved answers, sends nothing, and leaves the person out of a public one', async () => {
  const at = await commented('Draft shop');
  const service = await fakeAi();
  try {
    const ai = (fields: object) => aiSettings(at.owner.id, at.workspace, aiAction.parse(fields));
    await ai({
      ...{ action: 'connect', purpose: 'text', provider: 'compatible', endpoint: service.address },
      ...{ key: service.key, model: 'steady-1', agreed: true },
    });
    await ai({
      ...{ action: 'save', drafts: true, voice: false, checks: 'off', arabic: 'egyptian' },
      ...{ textCap: 1_000_000, speechMinutes: 60 },
    });
    const one = onFacebook(at, 'Do you fix brakes? I am at mona@example.test');
    await send(one.body);
    const [{ id }] = (await open(at)).comments;
    service.reply = () => draftOf('Yes, we fix brakes. Send us a private message.');
    const open_ = await draftComment(at.owner.id, at.workspace, { comment: id, place: 'public' });
    expect(open_.text).toBe('Yes, we fix brakes. Send us a private message.');
    const [asked] = service.asked;
    expect(asked.system).toContain('anybody can read it');
    expect(asked.prompt).not.toContain('mona@example.test');
    expect(asked.prompt).not.toContain('[[name]]');
    service.reply = () => draftOf('Hello [[name]], we do.');
    const closed = await draftComment(at.owner.id, at.workspace, { comment: id, place: 'private' });
    expect(closed.text).toBe('Hello Mona, we do.');
    expect(meta.calls.filter(({ path }) => path.includes(one.id))).toEqual([]);
    await act(at, {
      ...{ action: 'reply', comment: id, text: `${open_.text} Thanks!` },
      ...{ request: crypto.randomUUID(), draft: open_.id },
    });
    expect(
      await live.query(at.workspace, 'select state,edited from ai_drafts where id=$1', [open_.id]),
    ).toEqual([{ state: 'used', edited: true }]);
  } finally {
    await service.stop();
  }
});

const later = async (at: Shop) => {
  await live.query(
    at.workspace,
    "update comment_actions set attempted_at=attempted_at-interval '1 minute' where attempted_at is not null",
  );
  await settle(at, 1);
};

test('PH-B04 · an automatic answer that stayed unclear goes out when a person says that it is not there', async () => {
  const at = await commented('Again shop');
  await approved(at);
  const one = onFacebook(at, 'What are your hours?');
  for (let round = 0; round < 5; round++) meta.refuse(2);
  await send(one.body);
  await live.work();
  for (let round = 0; round < 5; round++) await later(at);
  const [entry] = (await open(at)).comments[0].entries;
  expect(entry).toMatchObject({ state: 'unsure', topic: 'Opening hours' });
  await act(at, { action: 'again', entry: entry.id });
  await live.work();
  expect(answers(one.id, at.page.id)).toHaveLength(1);
  expect((await open(at)).comments[1]).toMatchObject({ own: true, by: 'Again shop owner' });
});

test('PH-B04 · an automatic answer that broke off is not tried again after a person took over', async () => {
  const at = await commented('Broken shop');
  await approved(at);
  const one = onFacebook(at, 'What are your hours?');
  meta.refuse(2);
  await send(one.body);
  await live.work();
  await act(at, { action: 'take', thread: (await open(at)).thread.id });
  for (let round = 0; round < 3; round++) await later(at);
  expect(answers(one.id, at.page.id)).toEqual([]);
  expect((await open(at)).comments[0].entries[0]).toMatchObject({ state: 'failed', failure: 'changed' });
});

test('PH-B04 · an answer that somebody saw on Meta stays on the screen, and the news about it adds no second one', async () => {
  const at = await commented('Seen shop');
  const one = onFacebook(at, 'Is it open?');
  await send(one.body);
  const [{ id }] = (await open(at)).comments;
  for (let round = 0; round < 5; round++) meta.refuse(2);
  await says(at, 'reply', id, 'Yes, it is.');
  await live.work();
  for (let round = 0; round < 5; round++) await later(at);
  const [entry] = (await open(at)).comments[0].entries;
  const seen = await act(at, { action: 'arrived', entry: entry.id });
  expect(seen.thread.waiting).toBe(false);
  expect(seen.comments[0].entries).toMatchObject([{ kind: 'reply', state: 'sent', text: 'Yes, it is.' }]);
  await send(onFacebook(at, 'Yes, it is.', { post: one.post, under: one.id, from: at.page.id }).body);
  const after = await open(at);
  expect(after.comments[0].entries).toEqual([]);
  expect(after.comments[1]).toMatchObject({ own: true, by: 'Seen shop owner', text: 'Yes, it is.' });
});

test('PH-B04 · news of an answer settles it even while the next try waits for its turn', async () => {
  const at = await commented('Busy shop');
  const one = onFacebook(at, 'Do you sell bells?');
  await send(one.body);
  meta.hangUp();
  await says(at, 'reply', (await open(at)).comments[0].id, 'We do.');
  await live.work();
  await live.query(at.workspace, "update comment_actions set state='queued'");
  const [mine] = answers(one.id, at.page.id);
  await send(
    onFacebook(at, mine.text, { post: one.post, id: mine.id, under: one.id, from: at.page.id }).body,
  );
  for (let round = 0; round < 3; round++) await later(at);
  expect(answers(one.id, at.page.id)).toHaveLength(1);
});

test('PH-B04 · a private answer that stayed unclear is not called unsent', async () => {
  const at = await commented('Quiet shop');
  await send(onFacebook(at, 'My order is late').body);
  for (let round = 0; round < 5; round++) meta.refuse(2);
  await says(at, 'private', (await open(at)).comments[0].id, 'Which order is it?');
  await live.work();
  for (let round = 0; round < 5; round++) await later(at);
  expect((await open(at)).comments[0].entries[0]).toMatchObject({ kind: 'private', state: 'unsure' });
});

test('PH-B04 · deleting a comment takes the answers under it along, here and when Meta reports it', async () => {
  const at = await commented('Under shop');
  for (const how of ['here', 'at Meta']) {
    const one = onFacebook(at, `First ${how}`);
    await send(one.body);
    await send(onFacebook(at, 'Me too', { post: one.post, under: one.id, from: '900100300' }).body);
    const shown = await open(at);
    if (how === 'here') {
      await says(at, 'delete', shown.comments[0].id);
      await live.work();
    } else await send(onFacebook(at, '', { post: one.post, id: one.id, verb: 'remove' }).body);
    const after = await readComments(at.owner.id, at.workspace, shown.thread.id);
    expect(after.comments.map(({ gone }) => gone)).toEqual([true, true]);
    expect(after.thread.waiting).toBe(false);
  }
});

test('PH-B04 · erasing a person also takes out what was answered to them', async () => {
  const at = await commented('Words shop');
  const one = onFacebook(at, 'I am Mona');
  await send(one.body);
  const [{ id }] = (await open(at)).comments;
  await says(at, 'reply', id, 'Hello Mona Adel');
  await live.work();
  await act(at, { action: 'forget', comment: id });
  expect(await live.query(at.workspace, "select 1 from comments where text like '%Mona%'")).toEqual([]);
  expect(await live.query(at.workspace, "select 1 from comment_actions where text like '%Mona%'")).toEqual(
    [],
  );
});

test('PH-B04 · a deletion does not leave once the person may no longer delete', async () => {
  const at = await commented('Demoted shop');
  const nora = await live.colleague(at, 'Nora', 'manager');
  const one = onFacebook(at, 'Rude words');
  await send(one.body);
  await says(at, 'delete', (await open(at)).comments[0].id, undefined, nora);
  await asOwner("update memberships set role='agent' where workspace_id=$1 and user_id=$2", [
    at.workspace,
    nora.id,
  ]);
  await live.work();
  expect(meta.comments.get(one.id)!.gone).toBe(false);
  expect((await open(at)).comments[0].entries[0]).toMatchObject({ state: 'failed', failure: 'cancelled' });
});

test('PH-B04 · the settings say so when Meta did not agree to report comments', async () => {
  meta.refuseComments(true);
  try {
    const at = await commented('Silent shop');
    const { lines } = await commentSettings(at.owner.id, at.workspace);
    expect(lines.map(({ platform, state }) => [platform, state])).toEqual([
      ['facebook', 'silent'],
      ['instagram', 'ready'],
    ]);
  } finally {
    meta.refuseComments(false);
  }
});

test('PH-B04 · a manager approves the text on the screen, not one that changed meanwhile', async () => {
  const at = await commented('Version shop');
  const save = { action: 'save', name: 'Hours', words: ['hours'] };
  const [seen] = (await topic(at, { ...save, en: 'We open at ten.' })).topics;
  await topic(at, { ...save, topic: seen.id, en: 'We never open.' });
  const agree = (version: string) => topic(at, { action: 'approve', topic: seen.id, version });
  await expect(agree(seen.version)).rejects.toMatchObject({ code: 'topicChanged' });
  const [fresh] = (await topic(at, { ...save, topic: seen.id, en: 'We open at nine.' })).topics;
  expect((await agree(fresh.version)).topics[0].approved_by).toBe('Version shop owner');
});

test('PH-B04 · a post that could not be read is read once the Page is signed in again', async () => {
  const at = await commented('Look shop');
  const one = onFacebook(at, 'Nice');
  meta.posts.set(one.post, { message: 'New bells', is_published: true });
  meta.refuseLooks(190);
  await send(one.body);
  await live.work();
  expect((await open(at)).access).toBe('token');
  meta.refuseLooks(0);
  await at.renew({ action: 'sign-in-page', ticket: await ticket(at), page: at.page.id });
  await send(onFacebook(at, 'Very nice', { post: one.post }).body);
  await live.work();
  expect((await list(at)).rows.map(({ excerpt }) => excerpt)).toEqual(['New bells', 'New bells']);
});

test('PH-B04 · a long thread shows its newest comments', async () => {
  const at = await commented('Long shop');
  await send(onFacebook(at, 'First').body);
  await live.query(
    at.workspace,
    `insert into comments (workspace_id,thread_id,channel_id,external_id,text,written_at,changed_at)
     select workspace_id,thread_id,channel_id,'more_'||n,'Number '||n,now()+make_interval(secs=>n),now()
     from comments,generate_series(1,501) n`,
  );
  const { comments } = await open(at);
  expect(comments).toHaveLength(500);
  expect(comments.at(-1)!.text).toBe('Number 501');
});

test('PH-B04 · whoever comes second hears who has the comment', async () => {
  const at = await commented('Second shop');
  const [sara, omar] = [await live.colleague(at, 'Sara'), await live.colleague(at, 'Omar')];
  await send(onFacebook(at, 'Hello').body);
  const { thread, comments } = await open(at, sara);
  await act(at, { action: 'take', thread: thread.id }, omar);
  await expect(readComments(sara.id, at.workspace, thread.id)).rejects.toMatchObject({
    ...{ status: 404, detail: { owner: 'Omar' } },
  });
  await expect(says(at, 'reply', comments[0].id, 'Hi', sara)).rejects.toMatchObject({
    ...{ status: 409, code: 'commentOwned', detail: { owner: 'Omar' } },
  });
});

test('PH-B04 · a character that the database cannot keep does not stop the deliveries', async () => {
  const at = await commented('Odd shop');
  await send(onFacebook(at, 'Odd\u0000 words', { name: 'O\u0000dd' }).body);
  expect((await list(at)).rows).toMatchObject([{ text: 'Odd words', author: 'Odd' }]);
});

test('PH-B04 · the documented table is the one the product uses', async () => {
  const words = {
    read: 'Read',
    reply: 'Reply in public',
    private: 'Reply in private',
    hide: 'Hide',
    delete: 'Delete',
  };
  const doc = await readFile(new URL('../docs/PROVIDERS.md', import.meta.url), 'utf8');
  const site = { facebook: 'Facebook', instagram: 'Instagram' };
  const rows = commentSupport.map(
    ({ platform, placement, note }) =>
      `| ${site[platform]} | ${placement === 'post' ? 'Post' : 'Advert'} | Yes | Yes | Once, within 7 days | Yes | Yes | ${en[note]} |`,
  );
  for (const platform of ['facebook', 'instagram'] as const)
    for (const step of commentSteps)
      rows.push(
        `| ${site[platform]} | ${words[step]} | ${permissionsFor[platform][step].map((one) => `\`${one}\``).join(', ')} |`,
      );
  expect(rows.filter((row) => !doc.includes(row))).toEqual([]);
});

test('PH-B04, PH-W1 · a suspended business answers no comment, and what waited is not sent late', async () => {
  const at = await commented('Stopped comments');
  const boss = await operator('Comment operator');
  const run = (action: string, reason?: string) =>
    actBusinesses(
      boss.id,
      businessAction.parse({ action, workspace: at.workspace, ...(reason && { reason }) }),
    );
  const asked = onFacebook(at, 'Do you mend tyres?');
  await send(asked.body);
  await live.work();
  const { id: comment } = asked;
  const { rows } = await list(at);
  const [{ id }] = await live.query<{ id: string }>(at.workspace, 'select id from comments where own=false');
  expect(rows).toHaveLength(1);
  await says(at, 'reply', id, 'Yes, while you wait.');
  await run('suspend', 'The invoice is still open');
  await settle(at);
  expect(answers(comment, at.page.id)).toHaveLength(0);
  await expect(
    live.query(
      at.workspace,
      `insert into comment_actions (workspace_id,id,comment_id,kind,text,actor)
       values ('${at.workspace}',gen_random_uuid(),'${id}','reply','Late','${at.owner.id}')`,
    ),
  ).rejects.toMatchObject({ code: 'CRM02' });

  await run('restore');
  await settle(at);
  expect(answers(comment, at.page.id)).toHaveLength(0);
  expect(await live.query(at.workspace, 'select state,failure from comment_actions')).toEqual([
    { state: 'failed', failure: 'suspended' },
  ]);
  await says(at, 'reply', id, 'Sorry for the wait. Yes.');
  await settle(at);
  expect(answers(comment, at.page.id)).toHaveLength(1);
});

test('C4 · a matched word sends nothing when the model says the comment asks something else', async () => {
  const at = await commented('Meaning shop');
  await approved(at);
  const one = onFacebook(at, 'Your opening hours are a joke, I waited outside for an hour');
  judge!.reply = () => ({ answers: false });
  try {
    await send(one.body);
    await settle(at);
    expect((await open(at)).comments.filter(({ own }) => own)).toEqual([]);
  } finally {
    judge!.reply = () => ({ answers: true });
  }
});
