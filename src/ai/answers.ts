import { z } from 'zod';
import { audit, leadsAll, membership, worksInbox } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { plainWords } from './text.ts';

const printable = (value: string) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
export const answerAction = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'),
    /** Left out for a new answer. Saving an existing one adds a version and keeps the old. */
    answer: uuid.optional(),
    kind: z.enum(['faq', 'package', 'policy']),
    title: z.string().trim().min(1).max(200).refine(printable),
    body: z.string().trim().min(1).max(4000).refine(printable),
    validUntil: z.iso.datetime({ offset: true }).nullable().default(null),
  }),
  z.object({ action: z.literal('retire'), answer: uuid }),
]);

export type ApprovedAnswer = {
  id: string;
  answer_id: string;
  version: number;
  kind: 'faq' | 'package' | 'policy';
  title: string;
  body: string;
  valid_until: string | null;
  approved_at: string;
  approved_by: string;
  retired_at: string | null;
};
const limitOf = 300;

export function approvedAnswers(actor: string, workspace: string, action?: z.infer<typeof answerAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      // Every team answers from this one list, so changing it takes someone who supervises them all.
      const mayEdit = leadsAll(member);
      if (!worksInbox(member.role) || (action && !mayEdit)) throw new ClientError(403, 'denied');
      if (action) await act(tx, workspace, actor, action);
      const { rows } = await tx.query<ApprovedAnswer>(
        `select a.id,a.answer_id,a.version,a.kind,a.title,a.body,a.valid_until,a.approved_at,m.name approved_by,a.retired_at
         from approved_answers a join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.approved_by)
         where a.retired_at is null order by a.kind,lower(a.title),a.id`,
      );
      return { answers: rows, mayEdit };
    },
    action ? `answers.${action.action}` : 'answers.view',
  );
}
export type AnswerList = Awaited<ReturnType<typeof approvedAnswers>>;

async function act(tx: Transaction, workspace: string, actor: string, action: z.infer<typeof answerAction>) {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,230028))', [workspace]);
  let version = 1;
  const answer = action.answer ?? crypto.randomUUID();
  if (action.answer) {
    const { rows } = await tx.query<{ version: number }>(
      'update approved_answers set retired_at=clock_timestamp() where answer_id=$1 and retired_at is null returning version',
      [answer],
    );
    if (!rows[0]) throw new ClientError(404, 'missing', { subject: answer });
    version = rows[0].version + 1;
  }
  if (action.action === 'retire') return audit(tx, workspace, actor, 'answer.retired', answer);
  const { rows } = await tx.query<{ count: number }>(
    'select count(*)::int count from approved_answers where retired_at is null',
  );
  if (rows[0].count >= limitOf) throw new ClientError(409, 'answerLimit');
  const id = crypto.randomUUID();
  await tx.query(
    `insert into approved_answers (workspace_id,id,answer_id,version,kind,title,body,valid_until,approved_by,approved_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp())`,
    [workspace, id, answer, version, action.kind, action.title, action.body, action.validUntil, actor],
  );
  await audit(tx, workspace, actor, 'answer.approved', id, { after: { version } });
}

export type KnownAnswer = Pick<
  ApprovedAnswer,
  'id' | 'version' | 'title' | 'body' | 'valid_until' | 'approved_at'
>;
/** The answers in force at one moment, which for an old reply is the moment it was sent. */
export const answersAt = async (tx: Transaction, at: string) =>
  (
    await tx.query<KnownAnswer>(
      `select id,version,title,body,valid_until,approved_at from approved_answers
       where approved_at<=$1 and (retired_at is null or retired_at>$1) and (valid_until is null or valid_until>$1)
       order by approved_at desc,id`,
      [at],
    )
  ).rows;

const wordsOf = (text: string) => new Set(plainWords(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []);

/** Puts what shares most words with the conversation first, then keeps as much as fits. */
export function closest<T>(items: T[], about: string, textOf: (item: T) => string, room: number) {
  const wanted = wordsOf(about);
  const ranked = items
    .map((item, index) => {
      const own = [...wordsOf(textOf(item))];
      return {
        item,
        index,
        score: own.filter((word) => wanted.has(word)).length / Math.sqrt(own.length + 1),
      };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const kept: T[] = [];
  let left = room;
  for (const { item } of ranked) {
    const size = textOf(item).length;
    if (size > left) continue;
    left -= size;
    kept.push(item);
  }
  return kept;
}
