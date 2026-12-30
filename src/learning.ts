import { z } from 'zod';
import { audit, isColleague, membership, type Membership, requireLead } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import {
  type Condition,
  consoleLessons,
  learnerOf,
  type Lesson,
  lessonsFor,
  marks,
} from './learning/catalogue.ts';
import { featureRow } from './ai/features.ts';

const lesson = z.string().max(40);
const own = [
  z.object({ action: z.literal('finish'), lesson }).strict(),
  z.object({ action: z.literal('recall'), lesson }).strict(),
  z.object({ action: z.literal('mark'), mark: z.enum(marks) }).strict(),
  z.object({ action: z.literal('unmark'), mark: z.enum(marks) }).strict(),
] as const;
export const learningAction = z.discriminatedUnion('action', [
  ...own,
  z.object({ action: z.literal('known'), lessons: z.array(lesson).max(400) }).strict(),
  z.object({ action: z.literal('suggest-lesson'), member: z.string().min(1).max(128), lesson }).strict(),
  z.object({ action: z.literal('take-back-lesson'), member: z.string().min(1).max(128), lesson }).strict(),
]);
export const consoleLearningAction = z.discriminatedUnion('action', [...own]);

type Kept = { lesson: string; version: number; finished_at: string; recalled: number };
const keptFields =
  'lesson,version,to_char(finished_at at time zone \'UTC\',\'YYYY-MM-DD"T"HH24:MI:SS"Z"\') finished_at,recalled';

/** What this person finished here. Nothing is kept about wrong answers or about how long it took. */
export async function learningFor(tx: Transaction, actor: string, member: Membership) {
  // A visiting operator leaves nothing behind.
  if (member.role === 'support') return { done: [], known: null, suggested: [], on: [] as Condition[] };
  const { rows: done } = await tx.query<Kept>(
    `select ${keptFields} from lesson_progress where user_id=$1 order by lesson`,
    [actor],
  );
  const { rows: looks } = await tx.query<{ lessons: string[] }>(
    'select lessons from lesson_looks where user_id=$1',
    [actor],
  );
  const { rows: suggested } = await tx.query<{ lesson: string; by: string }>(
    `select s.lesson,m.name "by" from lesson_suggestions s
       join memberships m on (m.workspace_id,m.user_id)=(s.workspace_id,s.suggested_by)
     where s.user_id=$1 order by s.suggested_at`,
    [actor],
  );
  return { done, known: looks[0]?.lessons ?? null, suggested, on: await switchedOn(tx) };
}

/** What the business uses. Its lessons join the path of everybody who works with it. */
async function switchedOn(tx: Transaction): Promise<Condition[]> {
  const { email } = (
    await tx.query<{ email: boolean }>(
      "select exists (select 1 from channels where kind='email' and archived_at is null) email",
    )
  ).rows[0];
  return [
    ...(email ? (['email'] as const) : []),
    ...((await featureRow(tx, 'draft_reply')).enabled ? (['suggestions'] as const) : []),
    ...((await featureRow(tx, 'agent_reply')).enabled ? (['agent'] as const) : []),
  ];
}

type Own = z.infer<typeof consoleLearningAction>;
/** Saves one step in either table. `key` is what names the person's rows there. */
async function keep(
  tx: Transaction,
  table: 'lesson_progress' | 'operator_lessons',
  key: { workspace_id?: string; user_id: string },
  mine: Lesson[],
  action: Own,
) {
  const names = Object.keys(key);
  const values = Object.values(key);
  const own = names.map((name, index) => `${name}=$${index + 1}`).join(' and ');
  if (action.action === 'unmark')
    return tx.query(`delete from ${table} where ${own} and lesson=$${values.length + 1}`, [
      ...values,
      action.mark,
    ]);
  const found = action.action === 'mark' ? { id: action.mark, version: 1 } : lessonIn(mine, action.lesson);
  if (action.action === 'recall')
    return tx.query(
      `update ${table} set recalled=least(recalled+1,9) where ${own} and lesson=$${values.length + 1}`,
      [...values, found.id],
    );
  await tx.query(
    `insert into ${table} (${names.join()},lesson,version)
       values (${values.map((_, index) => `$${index + 1}`).join()},$${values.length + 1},$${values.length + 2})
     on conflict (${names.join()},lesson) do update set version=excluded.version,finished_at=now(),recalled=0
       where ${table}.version<excluded.version`,
    [...values, found.id, found.version],
  );
}
function lessonIn(mine: Lesson[], id: string) {
  const found = mine.find((one) => one.id === id);
  if (!found) throw new ClientError(404, 'missing');
  return found;
}

export function learn(actor: string, workspace: string, action: z.infer<typeof learningAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (member.role === 'support') throw new ClientError(403, 'denied');
      const mine = lessonsFor(member);
      if (action.action === 'suggest-lesson' || action.action === 'take-back-lesson') {
        await requireLead(tx, workspace, actor);
        const other = await colleague(tx, workspace, action.member);
        if (action.action === 'suggest-lesson') {
          const { id } = lessonIn(lessonsFor(other), action.lesson);
          await tx.query(
            `insert into lesson_suggestions (workspace_id,user_id,lesson,suggested_by) values ($1,$2,$3,$4)
             on conflict do nothing`,
            [workspace, action.member, id, actor],
          );
        } else
          await tx.query('delete from lesson_suggestions where user_id=$1 and lesson=$2', [
            action.member,
            action.lesson,
          ]);
        await audit(
          tx,
          workspace,
          actor,
          action.action === 'suggest-lesson' ? 'lesson.suggested' : 'lesson.taken_back',
          action.member,
        );
        return {};
      }
      if (action.action === 'known')
        await tx.query(
          `insert into lesson_looks (workspace_id,user_id,lessons) values ($1,$2,$3)
           on conflict (workspace_id,user_id) do update set lessons=excluded.lessons`,
          [workspace, actor, mine.map(({ id }) => id as string).filter((id) => action.lessons.includes(id))],
        );
      else {
        await keep(tx, 'lesson_progress', { workspace_id: workspace, user_id: actor }, mine, action);
        if (action.action === 'finish')
          await tx.query('delete from lesson_suggestions where user_id=$1 and lesson=$2', [
            actor,
            action.lesson,
          ]);
      }
      return { learning: await learningFor(tx, actor, member) };
    },
    'learn',
  );
}

const memberFields =
  "m.user_id,m.name,m.role,m.deputy,m.permissions,case when m.role='manager' then m.scope else 'all' end scope";
/** The main owner answers to nobody here, so nobody else reads what they learned. */
const led = `m.revoked_at is null and (m.role<>'owner' or m.deputy or m.user_id=current_setting('crm.actor',true)) and ${isColleague('m')}`;
type Mate = Pick<Membership, 'role' | 'deputy' | 'permissions' | 'scope'> & { user_id: string; name: string };

/** Somebody this lead works with. Anybody else is as good as not there. */
async function colleague(tx: Transaction, workspace: string, person: string) {
  const { rows } = await tx.query<Mate>(
    `select ${memberFields} from memberships m
     where m.workspace_id=$1 and m.user_id=$2 and ${led}`,
    [workspace, person],
  );
  if (!rows.length) throw new ClientError(404, 'missing');
  return rows[0];
}

/** Who finished which lessons, for whoever leads them. Nothing else about their learning exists to be shown. */
export function teamLearning(actor: string, workspace: string) {
  uuid.parse(workspace);
  return scoped(actor, workspace, async (tx) => {
    await requireLead(tx, workspace, actor);
    const { rows } = await tx.query<Mate & { done: string[]; suggested: string[] }>(
      `select ${memberFields},
         array(select p.lesson from lesson_progress p where p.user_id=m.user_id order by p.lesson) done,
         array(select s.lesson from lesson_suggestions s where s.user_id=m.user_id order by s.suggested_at) suggested
       from memberships m where m.workspace_id=$1 and ${led}
       order by lower(m.name),m.user_id`,
      [workspace],
    );
    return {
      people: rows.map(({ user_id, name, done, suggested, ...member }) => {
        const open = lessonsFor(member).map(({ id }) => id as string);
        return {
          user_id,
          name,
          role: member.role,
          learner: learnerOf(member),
          lessons: open,
          done: done.filter((id) => open.includes(id)),
          suggested: suggested.filter((id) => open.includes(id)),
        };
      }),
    };
  });
}
export type TeamLearning = Awaited<ReturnType<typeof teamLearning>>;

/** The lessons of somebody who runs the service. The caller has made sure that they do. */
export function consoleLearning(operator: { id: string }, action?: Own) {
  return scoped(
    operator.id,
    '',
    async (tx) => {
      if (action) await keep(tx, 'operator_lessons', { user_id: operator.id }, consoleLessons(), action);
      const { rows } = await tx.query<Kept>(
        `select ${keptFields} from operator_lessons where user_id=$1 order by lesson`,
        [operator.id],
      );
      return { done: rows };
    },
    'learn',
  );
}
