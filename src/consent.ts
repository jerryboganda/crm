import { z } from 'zod';
import { audit, membership, requireConversation, worksInbox } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';

export const consentRecord = z.object({
  purpose: z.enum(['marketing', 'sales-followup']),
  status: z.enum(['opt-in', 'opt-out']),
  source: z.string().trim().min(1).max(200),
  verifiedAt: z.iso.datetime().optional(),
});
type RecordInput = z.infer<typeof consentRecord>;
type ConsentEvent = Pick<RecordInput, 'purpose' | 'status' | 'source'> & {
  id: string;
  verifiedAt: string;
  recordedAt: string;
  recordedBy: string;
};
export type ConsentView = {
  current: Record<RecordInput['purpose'], ConsentEvent | null>;
  history: ConsentEvent[];
};

const fields = `e.id,e.purpose,e.status,e.source,e.verified_at as "verifiedAt",e.recorded_at as "recordedAt",m.name as "recordedBy"`;
const records = `from conversation_consent_events e join memberships m
  on (e.workspace_id,e.recorded_by)=(m.workspace_id,m.user_id) where e.workspace_id=$1 and e.conversation_id=$2`;

async function readConsent(tx: Transaction, workspace: string, conversation: string): Promise<ConsentView> {
  const fieldsAndRecords = `${fields} ${records}`;
  const { rows: latest } = await tx.query<ConsentEvent>(
    `select distinct on (e.purpose) ${fieldsAndRecords}
      order by e.purpose,e.verified_at desc,(e.status='opt-out') desc,e.recorded_at desc,e.id desc`,
    [workspace, conversation],
  );
  const current: ConsentView['current'] = { marketing: null, 'sales-followup': null };
  for (const event of latest) current[event.purpose] = event;
  const { rows: history } = await tx.query<ConsentEvent>(
    `select ${fieldsAndRecords} order by e.recorded_at desc,e.id desc limit 30`,
    [workspace, conversation],
  );
  return { current, history };
}

export function conversationConsent(
  actor: string,
  workspace: string,
  conversation: string,
  update?: RecordInput,
) {
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      await requireConversation(tx, conversation);
      if (update) {
        const result = await tx.query<{ id: string }>(
          `with stamp as (select clock_timestamp() as at)
          insert into conversation_consent_events (workspace_id,conversation_id,id,purpose,status,source,verified_at,recorded_by,recorded_at)
          select $1,$2,$3,$4,$5,$6,coalesce($7::timestamptz,at),$8,at from stamp
          where coalesce($7::timestamptz,at)<=at returning id`,
          [
            workspace,
            conversation,
            crypto.randomUUID(),
            update.purpose,
            update.status,
            update.source,
            update.verifiedAt ?? null,
            actor,
          ],
        );
        if (!result.rows.length) throw new ClientError(400, 'invalid');
        await audit(tx, workspace, actor, `consent.${update.purpose}.${update.status}`, conversation);
      }
      return readConsent(tx, workspace, conversation);
    },
    update ? 'consent.record' : 'consent.view',
  );
}
