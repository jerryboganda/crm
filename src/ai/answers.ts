import { z } from 'zod';
import { audit, leadsAll, membership, worksInbox } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import {
  approval,
  type Approved,
  approvedFields,
  endVersion,
  inForce,
  listed,
  productField,
  requireOrder,
  requireProducts,
  requireSpace,
  retire,
  takeTurn,
  words,
  writtenIn,
} from '../knowledge.ts';
import { disputedAnswers } from './lookup.ts';
import { plainWords } from './text.ts';
import type { Offer } from '../offers.ts';

export const answerAction = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'),
    /** Left out for a new answer. Saving an existing one adds a version and keeps the old. */
    answer: uuid.optional(),
    kind: z.enum(['faq', 'package', 'policy']),
    title: words(200),
    body: words(4000),
    /** Other words customers use for it, so a question in one language finds an answer written in the other. */
    keywords: words(60).array().max(20).default([]),
    /** What it is about, when it is about one product. Its prices are then compared with this answer. */
    product: productField,
    ...approval,
  }),
  z.object({ action: z.literal('retire'), answer: uuid }),
]);

export type ApprovedAnswer = Approved & {
  answer_id: string;
  kind: 'faq' | 'package' | 'policy';
  title: string;
  body: string;
  keywords: string[];
  product_id: string | null;
  product: string | null;
  /** It gives another price or figure than the price list, or than another answer in force. */
  conflict?: boolean;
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
        `select ${approvedFields('a', 'm')},a.answer_id,a.kind,a.title,a.body,a.keywords,a.product_id,p.name product
         from approved_answers a join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.approved_by)
           left join products p on (p.workspace_id,p.id)=(a.workspace_id,a.product_id)
         where ${listed('a')} order by a.kind,lower(a.title),a.answer_id,a.version`,
      );
      const { rows: prices } = await tx.query<Offer>(
        'select id product,amount,currency,null::bigint regular_amount from products where active',
      );
      const disputed = disputedAnswers(await answersAt(tx, new Date().toISOString()), prices);
      return { answers: rows.map((row) => ({ ...row, conflict: disputed.has(row.id) })), mayEdit };
    },
    action ? `answers.${action.action}` : 'answers.view',
  );
}
export type AnswerList = Awaited<ReturnType<typeof approvedAnswers>>;

export async function act(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: z.infer<typeof answerAction>,
) {
  await takeTurn(tx, workspace);
  if (action.action === 'retire') {
    await retire(tx, 'approved_answers', action.answer);
    return audit(tx, workspace, actor, 'answer.retired', action.answer);
  }
  requireOrder(action);
  if (action.product) await requireProducts(tx, [action.product]);
  const { answer = crypto.randomUUID() } = action;
  const version = action.answer
    ? await endVersion(tx, 'approved_answers', action.answer, action.validFrom)
    : 1;
  await requireSpace(tx, 'approved_answers', limitOf, 'answerLimit');
  const id = crypto.randomUUID();
  await tx.query(
    `insert into approved_answers (workspace_id,id,answer_id,version,kind,title,body,keywords,product_id,language,source,
       valid_from,valid_until,approved_by,approved_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,coalesce($12,clock_timestamp()),$13,$14,clock_timestamp())`,
    [
      workspace,
      id,
      answer,
      version,
      action.kind,
      action.title,
      action.body,
      [...new Set(action.keywords)],
      action.product,
      action.language ?? writtenIn(`${action.title} ${action.body}`),
      action.source,
      action.validFrom,
      action.validUntil,
      actor,
    ],
  );
  await audit(tx, workspace, actor, 'answer.approved', id, { after: { version } });
}

export type KnownAnswer = Pick<
  ApprovedAnswer,
  'id' | 'version' | 'title' | 'body' | 'valid_until' | 'approved_at'
> &
  Partial<Pick<ApprovedAnswer, 'keywords' | 'product_id' | 'language' | 'source'>>;
/** The answers in force at one moment, which for an old reply is the moment it was sent. */
export const answersAt = async (tx: Transaction, at: string) =>
  (
    await tx.query<KnownAnswer>(
      `select a.id,a.version,a.title,a.body,a.valid_until,a.approved_at,a.keywords,a.product_id,a.language,a.source
       from approved_answers a where ${inForce('a', '$1::timestamptz')} order by a.approved_at desc,a.id`,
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
