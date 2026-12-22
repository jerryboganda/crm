import { z } from 'zod';
import { audit, membership, worksInbox } from './access.ts';
import { scoped } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { viewFilters, type ViewFilters } from './inbox.ts';

export const savedViewAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      name: z.string().trim().min(1).max(80),
      filters: viewFilters,
      shared: z.boolean(),
    })
    .strict(),
  z.object({ action: z.literal('remove'), id: uuid }).strict(),
]);

export type SavedView = { id: string; name: string; filters: ViewFilters; shared: boolean; mine: boolean };

export function savedViews(actor: string, workspace: string, action?: z.infer<typeof savedViewAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (!worksInbox(role)) throw new ClientError(403, 'denied');
      const manages = role === 'owner' || role === 'manager';
      if (action?.action === 'save') {
        if (action.shared && !manages) throw new ClientError(403, 'denied');
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 761209))', [
          `${workspace}:${actor}`,
        ]);
        const { rows } = await tx.query<{ total: number }>(
          'select count(*)::int total from saved_views where owner_id=$1',
          [actor],
        );
        if (rows[0].total >= 50) throw new ClientError(409, 'viewLimit');
        const id = crypto.randomUUID();
        await tx.query(
          'insert into saved_views (workspace_id,id,owner_id,name,filters,shared) values ($1,$2,$3,$4,$5,$6)',
          [workspace, id, actor, action.name, action.filters, action.shared],
        );
        await audit(tx, workspace, actor, 'saved_view.created', id);
      } else if (action) {
        const removed = await tx.query(
          'delete from saved_views where id=$1 and (owner_id=$2 or (shared and $3::boolean)) returning id',
          [action.id, actor, role === 'owner'],
        );
        if (!removed.rows.length) throw new ClientError(404, 'missing');
        await audit(tx, workspace, actor, 'saved_view.removed', action.id);
      }
      return (
        await tx.query<SavedView>(
          `select id,name,filters,shared,owner_id=$1 mine from saved_views
         where owner_id=$1 or shared order by lower(name),id`,
          [actor],
        )
      ).rows;
    },
    action ? `saved-view.${action.action}` : 'saved-view.list',
  );
}
