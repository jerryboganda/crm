import { z } from 'zod';
import { audit, leadsAll, membership, worksInbox } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { takeTurn, words } from './knowledge.ts';

const share = z.int().min(0).max(100);
export const qualityAction = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('publish'),
    /** The version on the screen, or 0 when there was none. A newer one is never written over unseen. */
    seen: z.int().min(0),
    rules: z
      .object({ id: uuid.optional(), title: words(120), body: words(1000) })
      .array()
      .min(1)
      .max(30),
  }),
  z.object({ action: z.literal('shares'), staffShare: share, agentShare: share, checkShare: share }),
]);
type QualityAction = z.infer<typeof qualityAction>;

export type GuideRule = { id: string; title: string; body: string };
export type Guide = { id: string; version: number; rules: GuideRule[]; by: string; at: string };
export type Shares = {
  /** Percent of what people send, and of what the agent sends by itself, that is drawn for a person to review. */
  staffShare: number;
  agentShare: number;
  /** Percent of the checked replies that the AI service reads as well. */
  checkShare: number;
};
export type QualitySettings = {
  /** Every version, newest first. The first one counts for what is sent from now on. */
  versions: Guide[];
  shares: Shares;
  checks: 'off' | 'silent' | 'on';
  paused: boolean;
  mayEdit: boolean;
};

export const sharesOf = async (tx: Transaction): Promise<Shares> =>
  (
    await tx.query<Shares>(
      'select staff_share "staffShare",agent_share "agentShare",check_share "checkShare" from quality_settings',
    )
  ).rows[0] ?? { staffShare: 0, agentShare: 0, checkShare: 100 };

/** The id of the guide that counted at one moment, as SQL. */
export const guideAt = (moment: string) =>
  `(select g.id from quality_guides g where g.published_at<=${moment} order by g.version desc limit 1)`;

/** Everyone who writes to customers reads the guide they are judged by. Changing it takes someone who leads them all. */
export function quality(actor: string, workspace: string, action?: QualityAction): Promise<QualitySettings> {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      const mayEdit = leadsAll(member);
      if (!worksInbox(member.role) || (action && !mayEdit)) throw new ClientError(403, 'denied');
      if (action?.action === 'publish') await publish(tx, workspace, actor, action);
      if (action?.action === 'shares') await setShares(tx, workspace, actor, action);
      const { rows: versions } = await tx.query<Guide>(
        `select g.id,g.version,g.rules,m.name "by",g.published_at "at" from quality_guides g
           join memberships m on (m.workspace_id,m.user_id)=(g.workspace_id,g.published_by)
         order by g.version desc limit 50`,
      );
      const { rows: ai } = await tx.query<Pick<QualitySettings, 'checks' | 'paused'>>(
        'select checks,paused_at is not null paused from ai_settings',
      );
      return {
        versions,
        shares: await sharesOf(tx),
        checks: ai[0]?.checks ?? 'off',
        paused: ai[0]?.paused ?? false,
        mayEdit,
      };
    },
    action ? `quality.${action.action}` : 'quality.view',
  );
}

async function publish(
  tx: Transaction,
  workspace: string,
  actor: string,
  { seen, rules }: Extract<QualityAction, { action: 'publish' }>,
) {
  await takeTurn(tx, workspace);
  const { rows } = await tx.query<{ version: number; rules: GuideRule[] }>(
    'select version,rules from quality_guides order by version desc limit 1',
  );
  const version = rows[0]?.version ?? 0;
  if (version !== seen) throw new ClientError(409, 'guideMoved');
  // An id that no version ever gave out could tie an old decision to a rule that never existed.
  const { rows: known } = await tx.query<{ id: string }>(
    `select distinct r->>'id' id from quality_guides g cross join lateral jsonb_array_elements(g.rules) r`,
  );
  const ids = new Set(known.map(({ id }) => id));
  const next = rules.map(({ id, title, body }) => ({
    id: id && ids.delete(id) ? id : crypto.randomUUID(),
    title,
    body,
  }));
  if (
    JSON.stringify(next) ===
    JSON.stringify(rows[0]?.rules.map(({ id, title, body }) => ({ id, title, body })))
  )
    return;
  const id = crypto.randomUUID();
  await tx.query(
    'insert into quality_guides (workspace_id,id,version,rules,published_by) values ($1,$2,$3,$4,$5)',
    [workspace, id, version + 1, JSON.stringify(next), actor],
  );
  await audit(tx, workspace, actor, 'quality.published', id, {
    after: { version: version + 1, rules: next.length },
  });
}

async function setShares(
  tx: Transaction,
  workspace: string,
  actor: string,
  { staffShare, agentShare, checkShare }: Shares,
) {
  await takeTurn(tx, workspace);
  const before = await sharesOf(tx);
  const after = { staffShare, agentShare, checkShare };
  await tx.query(
    `insert into quality_settings (workspace_id,staff_share,agent_share,check_share,updated_by) values ($1,$2,$3,$4,$5)
     on conflict (workspace_id) do update set staff_share=excluded.staff_share,agent_share=excluded.agent_share,
       check_share=excluded.check_share,updated_by=excluded.updated_by,updated_at=now()`,
    [workspace, staffShare, agentShare, checkShare, actor],
  );
  await audit(tx, workspace, actor, 'quality.shares', workspace, { before, after });
}
