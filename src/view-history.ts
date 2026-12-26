import { z } from 'zod';
import { audit, auditOnce, membership } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { cursor, encodeCursor } from './inbox.ts';
import { endViews, keepViews, viewKinds, type ViewKind, type ViewList } from './views.ts';

const day = z.iso.date();
export const viewFilters = z
  .object({
    person: z.string().min(1).max(200).optional(),
    kind: z.enum(viewKinds).optional(),
    /** Everything of one customer: the profile, the chats and the files in them. */
    customer: uuid.optional(),
    from: day.optional(),
    through: day.optional(),
    cursor: cursor.optional(),
  })
  .strict();
export const viewAction = z
  .object({ action: z.literal('keep'), months: z.number().int().min(keepViews.least).max(keepViews.most) })
  .strict();

type Row = {
  id: string;
  at: string;
  viewer: string;
  person: string | null;
  program: string | null;
  kind: ViewKind;
  subject: string;
  about: string | null;
  file: string | null;
  customer: string | null;
  chat: string | null;
  export: string | null;
};
export type View = Omit<Row, 'viewer' | 'subject'> & {
  by: 'person' | 'program' | 'support';
  list: ViewList | null;
};
const pageSize = 50;
/** The filter for whatever a program of the client read, whichever key it used. */
export const programs = 'programs';

async function requireOwner(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner') throw new ClientError(403, 'denied');
  return member;
}

export function readViews(actor: string, workspace: string, filters: z.infer<typeof viewFilters>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { time_zone: zone } = await requireOwner(tx, workspace, actor);
      const { cursor: [before, after] = [null, null] } = filters;
      if (!before) await auditOnce(tx, workspace, actor, 'views.viewed', workspace);
      const { rows } = await tx.query<Row>(
        `select v.id,to_char(v.viewed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at,v.viewer,m.name person,
           k.name program,v.kind,v.subject,case when p.erased_at is null then p.name end about,case when p.erased_at is null then a.name end file,
           case when p.erased_at is null then p.id end customer,case when p.erased_at is null then c.id end chat,e.kind export
         from record_views v
           left join memberships m on m.workspace_id=v.workspace_id and m.user_id=v.viewer
           left join api_keys k on k.workspace_id=v.workspace_id and v.viewer='key:'||k.id
           left join attachments a on v.kind='file' and a.workspace_id=v.workspace_id and a.id::text=v.subject
           left join conversations c on c.workspace_id=v.workspace_id
             and (c.id=a.conversation_id or (v.kind='conversation' and c.id::text=v.subject))
           left join contacts p on p.workspace_id=v.workspace_id
             and (p.id=c.contact_id or (v.kind='customer' and p.id::text=v.subject))
           left join exports e on v.kind='export' and e.workspace_id=v.workspace_id and e.id::text=v.subject
         where v.workspace_id=$1 and ($2::text is null or v.viewer=$2 or ($2='${programs}' and v.viewer like 'key:%'))
           and ($3::text is null or v.kind=$3)
           and ($4::uuid is null or p.id=$4)
           and ($5::date is null or v.viewed_at>=($5::date::timestamp at time zone $7))
           and ($6::date is null or v.viewed_at<(($6::date+1)::timestamp at time zone $7))
           and ($8::timestamptz is null or (v.viewed_at,v.id)<($8::timestamptz,$9::uuid))
         order by v.viewed_at desc,v.id desc limit ${pageSize + 1}`,
        [
          ...[workspace, filters.person ?? null, filters.kind ?? null, filters.customer ?? null],
          ...[filters.from ?? null, filters.through ?? null, zone, before, after],
        ],
      );
      const { rows: people } = await tx.query<{ id: string; name: string }>(
        'select user_id id,name from memberships where workspace_id=$1 order by name,user_id',
        [workspace],
      );
      const { rows: about } = await tx.query<{ name: string }>('select name from contacts where id=$1', [
        filters.customer ?? null,
      ]);
      const last = rows[pageSize - 1];
      return {
        rows: rows.slice(0, pageSize).map(({ viewer, subject, ...row }): View => ({
          ...row,
          by: row.person ? 'person' : viewer.startsWith('key:') ? 'program' : 'support',
          list: row.kind === 'list' ? (subject as ViewList) : null,
        })),
        next: rows.length > pageSize ? encodeCursor(last.at, last.id) : null,
        people,
        customer: about[0]?.name ?? null,
        months: await monthsIn(tx),
      };
    },
    'views.view',
  );
}
export type Views = Awaited<ReturnType<typeof readViews>>;

const monthsIn = async (tx: Transaction) =>
  (await tx.query<{ views_months: number }>('select views_months from retention_rules')).rows[0]
    ?.views_months ?? keepViews.usual;

export function actViews(actor: string, workspace: string, { months }: z.infer<typeof viewAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const before = await monthsIn(tx);
      await tx.query(
        `insert into retention_rules (workspace_id,views_months,updated_by) values ($1,$2,$3)
         on conflict (workspace_id) do update set views_months=excluded.views_months,updated_by=excluded.updated_by,updated_at=now()`,
        [workspace, months, actor],
      );
      await endViews(tx);
      await audit(tx, workspace, actor, 'views.keep', workspace, {
        before: { months: before },
        after: { months },
      });
      return { months };
    },
    'views.keep',
  );
}
