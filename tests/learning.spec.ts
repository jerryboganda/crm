import { expect, test } from '@playwright/test';
import { shop } from './commerce';
import { asOwner, operator, person, takesTurns } from './people';
import { consoleLearning, learn, learningAction, teamLearning } from '../src/learning';
import {
  conditions,
  consoleLessons,
  learnerOf,
  type Learner,
  type LessonId,
  lessonOf,
  lessons,
  lessonsFor,
  marks,
  pathOf,
  paths,
  welcomed,
} from '../src/learning/catalogue';
import { readWorkspace } from '../src/workspace';

takesTurns(test);

const act = (user: { id: string }, workspace: string, data: object) =>
  learn(user.id, workspace, learningAction.parse(data));
const known = async (user: { id: string }, workspace: string) =>
  (await readWorkspace(user.id, workspace)).learning!;
const done = async (user: { id: string }, workspace: string) =>
  (await known(user, workspace)).done.map(({ lesson, version }) => ({ lesson, version }));
const member = (role: string, extra: object = {}) =>
  ({
    role,
    deputy: false,
    scope: role === 'agent' ? 'own' : 'all',
    permissions: [],
    ...extra,
  }) as Parameters<typeof learnerOf>[0];
const ids = (list: { id: LessonId }[]) => list.map(({ id }) => id);

test('LEARN-1 · each role is its own kind of learner', () => {
  expect(learnerOf(member('owner'))).toBe('owner');
  expect(learnerOf(member('owner', { deputy: true }))).toBe('admin');
  expect(learnerOf(member('manager'))).toBe('manager');
  expect(learnerOf(member('manager', { scope: 'teams' }))).toBe('lead');
  expect(learnerOf(member('agent'))).toBe('agent');
  expect(learnerOf(member('finance'))).toBe('finance');
  expect(learnerOf(member('support'))).toBe('visitor');
});

test('LEARN-2 · every learner has a path of their own, made only of lessons that are open to them', () => {
  expect(new Set(ids([...lessons])).size).toBe(lessons.length);
  for (const { id } of lessons) expect(marks).not.toContain(id);
  expect(paths.agent.day).toEqual(['today', 'take-chat', 'reply', 'private-note', 'offer-link']);
  for (const [learner, { day, week }] of Object.entries(paths) as [Learner, (typeof paths)[Learner]][]) {
    expect(day.length, learner).toBeGreaterThan(0);
    expect(day.length, learner).toBeLessThanOrEqual(5);
    expect(new Set([...day, ...week]).size, learner).toBe(day.length + week.length);
    for (const id of [...day, ...week]) expect(lessonOf(id)?.for, `${id} for ${learner}`).toContain(learner);
  }
  // A clerk learns nothing about chats, a visitor one lesson, and nobody in a business the console.
  const clerk = lessonsFor(member('finance'));
  expect(clerk.some(({ chapter }) => chapter === 'answer' || chapter === 'customers')).toBe(false);
  expect(ids(lessonsFor(member('support')))).toEqual(['visit']);
  expect(ids(lessonsFor(member('owner')))).not.toContain('ops-health');
  expect(consoleLessons().every(({ chapter }) => chapter === 'console')).toBe(true);
  // Only the owner can close the business.
  expect(ids(lessonsFor(member('owner')))).toContain('close-business');
  expect(ids(lessonsFor(member('owner', { deputy: true })))).not.toContain('close-business');
});

test('LEARN-3 · a right brings its lesson, and every lesson has its place in the path', () => {
  const plain = member('agent');
  const trusted = member('agent', { permissions: ['verify_payments'] });
  expect(ids(lessonsFor(plain))).not.toContain('confirm-payments');
  expect(ids(lessonsFor(trusted))).toEqual(expect.arrayContaining(['confirm-payments', 'refund']));
  for (const one of [plain, trusted, member('owner'), member('manager'), member('finance')]) {
    const mine = lessonsFor(one);
    const { day, week, month } = pathOf(learnerOf(one), mine);
    expect(ids([...day, ...week, ...month]).sort()).toEqual(ids(mine).sort());
  }
  for (const { when } of lessons as readonly { when?: string }[])
    if (when) expect(conditions).toContain(when);
});

test('LEARN-4 · a finished lesson stays finished, for this person in this business only', async () => {
  const [owner, agent, other] = await Promise.all(['Learn owner', 'Learn agent', 'Learn other'].map(person));
  const business = await shop(owner, 'Lesson shop');
  const elsewhere = await shop(other, 'Other lesson shop');
  await business.join(agent, 'agent');
  expect(await done(agent, business.id)).toEqual([]);

  await act(agent, business.id, { action: 'finish', lesson: 'reply' });
  await act(agent, business.id, { action: 'finish', lesson: 'reply' });
  expect(await done(agent, business.id)).toEqual([{ lesson: 'reply', version: 1 }]);
  expect(await done(owner, business.id)).toEqual([]);

  await expect(act(agent, elsewhere.id, { action: 'finish', lesson: 'reply' })).rejects.toMatchObject({
    status: 403,
  });
  await expect(teamLearning(agent.id, elsewhere.id)).rejects.toMatchObject({ status: 403 });
  expect(await done(other, elsewhere.id)).toEqual([]);
});

test('LEARN-5 · only a lesson that exists and that this role may open can be finished', async () => {
  const [owner, clerk] = await Promise.all(['Strict owner', 'Strict clerk'].map(person));
  const business = await shop(owner, 'Strict lessons');
  await business.join(clerk, 'finance');
  for (const [who, lesson] of [
    [owner, 'nothing'],
    [owner, 'welcome'],
    [owner, 'ops-health'],
    [clerk, 'reply'],
  ] as const)
    await expect(act(who, business.id, { action: 'finish', lesson })).rejects.toMatchObject({ status: 404 });
});

test('LEARN-6 · a lesson that changed can be finished again, and an older answer never sets it back', async () => {
  const owner = await person('Version owner');
  const business = await shop(owner, 'Version shop');
  await act(owner, business.id, { action: 'finish', lesson: 'today' });
  await asOwner("update lesson_progress set version=9 where workspace_id=$1 and lesson='today'", [
    business.id,
  ]);
  await act(owner, business.id, { action: 'finish', lesson: 'today' });
  expect(await done(owner, business.id)).toEqual([{ lesson: 'today', version: 9 }]);
});

test('LEARN-13 · marks can be set and taken off, a question counts once, and what was seen is remembered', async () => {
  const [owner, agent] = await Promise.all(['Marks owner', 'Marks agent'].map(person));
  const business = await shop(owner, 'Marks shop');
  await business.join(agent, 'agent');
  expect(welcomed).toContain('agent');
  expect((await known(agent, business.id)).known).toBeNull();
  for (const mark of ['welcome', 'rest', 'no-recall'])
    await act(agent, business.id, { action: 'mark', mark });
  await act(agent, business.id, { action: 'unmark', mark: 'no-recall' });
  expect((await done(agent, business.id)).map(({ lesson }) => lesson)).toEqual(['rest', 'welcome']);

  await act(agent, business.id, { action: 'finish', lesson: 'reply' });
  await act(agent, business.id, { action: 'recall', lesson: 'reply' });
  const held = (await known(agent, business.id)).done.find(({ lesson }) => lesson === 'reply')!;
  expect(held).toMatchObject({ recalled: 1 });
  expect(Date.now() - Date.parse(held.finished_at)).toBeLessThan(600_000);

  // Lessons that this role cannot open are not taken as seen.
  await act(agent, business.id, { action: 'known', lessons: ['reply', 'invite', 'nothing'] });
  expect((await known(agent, business.id)).known).toEqual(['reply']);
});

test('LEARN-14 · a lead sees finished lessons of their own people, and can suggest one', async () => {
  const [owner, lead, mine, theirs] = await Promise.all(
    ['Suggest owner', 'Suggest lead', 'Suggest mine', 'Suggest theirs'].map(person),
  );
  const business = await shop(owner, 'Suggest shop');
  await Promise.all([business.join(mine, 'agent'), business.join(theirs, 'agent')]);
  await business.join(lead, 'manager');
  const team = crypto.randomUUID();
  await asOwner('insert into teams (workspace_id,id,name) values ($1,$2,$3)', [business.id, team, 'North']);
  for (const { id } of [lead, mine])
    await asOwner('insert into team_members (workspace_id,team_id,user_id) values ($1,$2,$3)', [
      business.id,
      team,
      id,
    ]);
  await asOwner("update memberships set scope='teams' where workspace_id=$1 and user_id=$2", [
    business.id,
    lead.id,
  ]);
  await act(mine, business.id, { action: 'finish', lesson: 'reply' });
  await act(owner, business.id, { action: 'finish', lesson: 'invite' });

  const seen = async (user: { id: string }) => (await teamLearning(user.id, business.id)).people;
  // Neither the other team nor the owner.
  expect((await seen(lead)).map(({ user_id }) => user_id).sort()).toEqual([lead.id, mine.id].sort());
  expect(await seen(owner)).toHaveLength(4);
  const row = (await seen(lead)).find(({ user_id }) => user_id === mine.id)!;
  expect(row).toMatchObject({ done: ['reply'], suggested: [], learner: 'agent' });
  // Nothing about time, answers or questions exists in what a lead gets.
  expect(Object.keys(row).sort()).toEqual(
    ['done', 'learner', 'lessons', 'name', 'role', 'suggested', 'user_id'].sort(),
  );

  const suggest = (member: string, lesson: string, by = lead) =>
    act(by, business.id, { action: 'suggest-lesson', member, lesson });
  await suggest(mine.id, 'offer-link');
  expect((await known(mine, business.id)).suggested).toEqual([{ lesson: 'offer-link', by: 'Suggest lead' }]);
  await expect(suggest(mine.id, 'invite')).rejects.toMatchObject({ status: 404 });
  await expect(suggest(theirs.id, 'offer-link')).rejects.toMatchObject({ status: 404 });
  await expect(suggest(owner.id, 'offer-link')).rejects.toMatchObject({ status: 404 });
  await expect(suggest(theirs.id, 'offer-link', mine)).rejects.toMatchObject({ status: 403 });
  await expect(teamLearning(mine.id, business.id)).rejects.toMatchObject({ status: 403 });

  // It goes away once the lesson is finished, or when the lead takes it back.
  await act(mine, business.id, { action: 'finish', lesson: 'offer-link' });
  expect((await known(mine, business.id)).suggested).toEqual([]);
  await suggest(mine.id, 'today');
  await act(lead, business.id, { action: 'take-back-lesson', member: mine.id, lesson: 'today' });
  expect((await known(mine, business.id)).suggested).toEqual([]);
});

test('LEARN-15 · an operator keeps their own lessons, apart from every business', async () => {
  const [first, second] = await Promise.all(['Console first', 'Console second'].map(operator));
  const kept = async (user: { id: string }) => (await consoleLearning(user)).done.map(({ lesson }) => lesson);
  await consoleLearning(first, { action: 'finish', lesson: 'ops-health' });
  expect(await kept(first)).toEqual(['ops-health']);
  expect(await kept(second)).toEqual([]);
  await expect(consoleLearning(first, { action: 'finish', lesson: 'reply' })).rejects.toMatchObject({
    status: 404,
  });
  // Somebody who does not run the service cannot keep anything there.
  const stranger = await person('Console stranger');
  await expect(consoleLearning(stranger, { action: 'finish', lesson: 'ops-health' })).rejects.toThrow();
});
