import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { audit, membership, worksInbox } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';

const words = {
  language: z.enum(['en', 'ar']),
  title: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => !/[\u0000-\u001f\u007f]/u.test(value)),
  body: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .refine((value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)),
};
export const savedReplyAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), ...words }).strict(),
  z.object({ action: z.literal('update'), id: uuid, ...words }).strict(),
  z.object({ action: z.literal('archive'), id: uuid }).strict(),
]);

export type SavedReply = { id: string; title: string; language: 'en' | 'ar'; body: string };
type Words = Omit<SavedReply, 'id'>;

export async function add(tx: Transaction, workspace: string, { title, language, body }: Words) {
  const { rows } = await tx.query<SavedReply>(
    `insert into saved_replies (workspace_id,id,title,language,body) values ($1,$2,$3,$4,$5)
     on conflict do nothing returning id,title,language,body`,
    [workspace, randomUUID(), title, language, body],
  );
  if (!rows.length) throw new ClientError(409, 'replyExists');
  return rows[0];
}

/** An edit leaves the approved words as they were and puts a new version in their place, with an id of its own. */
async function replace(tx: Transaction, workspace: string, actor: string, id: string, words: Words) {
  const { rows } = await tx.query<SavedReply & { active: boolean }>(
    'select id,title,language,body,archived_at is null active from saved_replies where workspace_id=$1 and id=$2 for update',
    [workspace, id],
  );
  if (!rows.length) throw new ClientError(404, 'missing');
  const { active, ...current } = rows[0];
  if (!active) throw new ClientError(409, 'replyChanged');
  if ((['title', 'language', 'body'] as const).every((part) => current[part] === words[part])) return current;
  await tx.query('update saved_replies set archived_at=now() where workspace_id=$1 and id=$2', [
    workspace,
    id,
  ]);
  const next = await add(tx, workspace, words);
  await audit(tx, workspace, actor, 'saved_reply.updated', next.id, {
    before: { version: id },
    after: { version: next.id },
  });
  return next;
}

export function savedReplies(actor: string, workspace: string, action?: z.infer<typeof savedReplyAction>) {
  const tenant = uuid.parse(workspace).toLowerCase();
  return scoped(
    actor,
    tenant,
    async (tx) => {
      const { role } = await membership(tx, tenant, actor);
      if (!worksInbox(role) || (action && role !== 'owner')) throw new ClientError(403, 'denied');
      if (!action) {
        return (
          await tx.query<SavedReply>(
            'select id,title,language,body from saved_replies where workspace_id=$1 and archived_at is null order by language, title, id',
            [tenant],
          )
        ).rows;
      }
      if (action.action !== 'archive')
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 761208))', [tenant]);
      if (action.action === 'update') return replace(tx, tenant, actor, action.id, action);
      if (action.action === 'create') {
        const {
          rows: [{ count }],
        } = await tx.query<{ count: number }>(
          'select count(*)::int as count from saved_replies where workspace_id=$1 and archived_at is null',
          [tenant],
        );
        if (count >= 100) throw new ClientError(409, 'replyLimit');
        const reply = await add(tx, tenant, action);
        await audit(tx, tenant, actor, 'saved_reply.created', reply.id);
        return reply;
      }

      const archived = await tx.query(
        'update saved_replies set archived_at=now() where workspace_id=$1 and id=$2 and archived_at is null returning id',
        [tenant, action.id],
      );
      if (archived.rows.length) {
        await audit(tx, tenant, actor, 'saved_reply.archived', action.id);
      } else {
        const existing = await tx.query('select id from saved_replies where workspace_id=$1 and id=$2', [
          tenant,
          action.id,
        ]);
        if (!existing.rows.length) throw new ClientError(404, 'missing');
      }
      return { status: 'archived' as const };
    },
    action ? `reply-library.${action.action}` : 'reply-library.view',
  );
}
