import { z } from 'zod';
import { audit, membership } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { addressesOf } from './identity.ts';
import { enqueue, type Job } from './jobs.ts';
import { sendMail } from './mail.ts';
import { homeOf } from './places.ts';

/** An unanswered request lapses after a week. */
const waiting = `approved_at is null and declined_at is null and ended_at is null and requested_at>now()-interval '7 days'`;
const live = 'approved_at is not null and ended_at is null and expires_at>now()';

export const supportRequest = z.object({
  workspace: uuid,
  reason: z.string().trim().min(10).max(500),
  hours: z.number().int().min(1).max(24),
});

export function requestSupport(
  operator: { id: string; name: string },
  { workspace, reason, hours }: z.infer<typeof supportRequest>,
) {
  return scoped(
    operator.id,
    workspace,
    async (tx) => {
      const { rows } = await tx.query('select 1 from workspaces where id=$1', [workspace]);
      if (!rows.length) throw new ClientError(404, 'missing');
      await tx.query(
        `update support_grants set ended_at=coalesce(expires_at,now()) where operator_id=$1
         and declined_at is null and ended_at is null and not (${waiting}) and not coalesce(${live},false)`,
        [operator.id],
      );
      const made = await tx.query<{ id: string }>(
        `insert into support_grants (workspace_id,operator_id,operator_name,reason,hours) values ($1,$2,$3,$4,$5)
         on conflict (workspace_id,operator_id) where declined_at is null and ended_at is null do nothing returning id`,
        [workspace, operator.id, operator.name, reason, hours],
      );
      if (!made.rows[0]) throw new ClientError(409, 'supportOpen');
      await enqueue(tx, workspace, 'support.notify', made.rows[0].id);
      await audit(tx, workspace, operator.id, 'support.requested', made.rows[0].id);
      return made.rows[0];
    },
    'support.request',
  );
}

export async function notifyOwners({ workspace_id: workspace, subject: id }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ business: string; owners: string[] }>(
      `select w.name business,array(select user_id from memberships where workspace_id=w.id and role='owner'
         and revoked_at is null) owners
       from support_grants g join workspaces w on w.id=g.workspace_id where g.id=$1 and ${waiting}`,
      [id],
    );
    return rows[0] && { ...rows[0], url: `${await homeOf(tx)}/settings/support` };
  });
  if (!found) return;
  for (const email of await addressesOf(found.owners))
    await sendMail('support-request', email, found.url, found.business, '');
}

export type SupportGrant = {
  id: string;
  operator_name: string;
  reason: string;
  hours: number;
  requested_at: string;
  approved_at: string | null;
  expires_at: string | null;
  ended_at: string | null;
  state: 'waiting' | 'live' | 'declined' | 'ended' | 'lapsed';
  opened: { at: string; contact: string | null }[];
};

const state = `case when ${waiting} then 'waiting' when ${live} then 'live' when declined_at is not null then 'declined'
  when approved_at is not null then 'ended' else 'lapsed' end`;

async function grantsIn(tx: Transaction) {
  return (
    await tx.query<SupportGrant>(
      `select g.id,g.operator_name,g.reason,g.hours,g.requested_at,g.approved_at,g.expires_at,
        case when g.approved_at is not null then least(g.ended_at,g.expires_at) end ended_at,${state} state,
        coalesce((select json_agg(json_build_object('at',e.occurred_at,'contact',e.name) order by e.occurred_at desc) from (
          select a.occurred_at,p.name from tenant_audit a left join contacts p on p.workspace_id=a.workspace_id and p.id::text=a.subject
          where a.workspace_id=g.workspace_id and a.actor=g.operator_id and a.action in ('contact.viewed','support.opened')
            and a.occurred_at>=g.approved_at and a.occurred_at<=coalesce(g.ended_at,g.expires_at)
          order by a.occurred_at desc limit 100) e),'[]'::json) opened
       from support_grants g order by g.requested_at desc,g.id limit 30`,
    )
  ).rows;
}

export const supportDecision = z.object({ action: z.enum(['approve', 'decline', 'end']), grant: uuid });

export function supportAccess(actor: string, workspace: string, change?: z.infer<typeof supportDecision>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (role !== 'owner' && !(role === 'support' && change?.action === 'end'))
        throw new ClientError(403, 'denied');
      if (change) {
        const [set, when] = {
          approve: [
            'approved_at=now(),expires_at=now()+make_interval(hours=>hours),decided_by=$2',
            `${waiting} and is_operator(operator_id)`,
          ],
          decline: ['declined_at=now(),decided_by=$2', waiting],
          end: ['ended_at=now()', `${live} and ($3::boolean or operator_id=$2)`],
        }[change.action];
        const { rows } = await tx.query(
          `update support_grants set ${set} where id=$1 and ${when} and $3::boolean is not null returning id`,
          [change.grant, actor, role === 'owner'],
        );
        if (!rows.length) throw new ClientError(409, 'supportClosed');
        await audit(tx, workspace, actor, `support.${change.action}`, change.grant);
        if (role === 'support') return { grants: [] };
      }
      return { grants: await grantsIn(tx) };
    },
    `support.${change?.action ?? 'view'}`,
  );
}

/** What the workspace screens need to know: the visitor's own time limit, or requests waiting for the owner. */
export async function supportState(tx: Transaction, actor: string, role: string) {
  if (role !== 'support' && role !== 'owner') return null;
  const { rows } = await tx.query<{ id: string; expires_at: string | null; waiting: boolean }>(
    `select id,expires_at,${waiting} waiting from support_grants
     where case when $2='support' then operator_id=$1 and ${live} else ${waiting} end order by requested_at,id`,
    [actor, role],
  );
  return role === 'support'
    ? { grant: rows[0]?.id, until: rows[0]?.expires_at, requests: 0 }
    : { requests: rows.length };
}

/** Links that support made for accounts that open this business, until this owner says they have read about them. */
export const linkNotices = async (tx: Transaction, workspace: string, owner: string) =>
  (
    await tx.query<{ id: string; at: string; person: string; yours: boolean; reason: string | null }>(
      `select a.id,a.occurred_at at,m.name person,a.subject=$1 yours,a.detail->>'reason' reason from tenant_audit a
         join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.subject)
       where a.workspace_id=$2 and a.action='operator.password_link' and a.actor<>$1 and not exists (select 1 from tenant_audit r
         where r.workspace_id=a.workspace_id and r.action='access.notice_read' and r.subject=a.id::text and r.actor=$1)
       order by a.occurred_at desc,a.id limit 20`,
      [owner, workspace],
    )
  ).rows;

/** Each owner answers for themselves. The notice stays for the others, and the log keeps both entries. */
export async function readLinkNotice(tx: Transaction, workspace: string, owner: string, notice: string) {
  const waiting = await linkNotices(tx, workspace, owner);
  if (!waiting.some(({ id }) => id === notice)) throw new ClientError(404, 'missing');
  await audit(tx, workspace, owner, 'access.notice_read', notice);
}

export const operatorGrants = (tx: Transaction, operator: string) =>
  tx
    .query<{ id: string; workspace_id: string; hours: number; expires_at: string | null; state: string }>(
      `select id,workspace_id,hours,expires_at,${state} state from support_grants
       where operator_id=$1 and (${waiting} or ${live}) order by requested_at desc,id`,
      [operator],
    )
    .then(({ rows }) => rows);
