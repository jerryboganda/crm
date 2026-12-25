import type { Transaction } from './db.ts';
import { enqueue } from './jobs.ts';

const ofContact = 'conversation_id in (select id from conversations where contact_id=$1)';

/**
 * Withdraws what is still planned and keeps the reason. The check before each send would refuse it anyway, but staff
 * should not see a follow-up announced for tomorrow when the customer has already answered. A broadcast is not about this
 * chat, so an answer or a sale leaves it standing.
 */
export async function stopOutreach(
  tx: Transaction,
  about:
    | { conversation: string }
    | { conversations: string[] }
    | { opportunity: string }
    | { opportunities: string[] }
    | { contact: string }
    | { id: string },
  reason: string,
  {
    by = null,
    automaticOnly = false,
    broadcasts = false,
  }: { by?: string | null; automaticOnly?: boolean; broadcasts?: boolean | 'only' } = {},
) {
  const [field, value] = Object.entries(about)[0] as [string, string | string[]];
  const where = {
    conversation: 'conversation_id=$1',
    conversations: 'conversation_id=any($1::uuid[])',
    opportunity: 'opportunity_id=$1',
    opportunities: 'opportunity_id=any($1::uuid[])',
    contact: ofContact,
    id: 'id=$1',
  }[field]!;
  const { rows } = await tx.query<{ id: string }>(
    `update outreach set state='stopped',reason=$2,settled_at=now(),settled_by=$3
     where state='scheduled' and ${where} and (not $4::boolean or workflow not in ('manual','survey'))
       and ($5::text='all' or (workflow='broadcast')=($5::text='only')) returning id`,
    [value, reason, by, automaticOnly, 'id' in about || broadcasts === true ? 'all' : broadcasts || 'none'],
  );
  return rows.length;
}

/** Keeps every planned message of one chat back until somebody lets it go on. */
export async function holdOutreach(tx: Transaction, conversation: string, by: string | null) {
  await tx.query(
    'update conversations set outreach_held_at=coalesce(outreach_held_at,now()),outreach_held_by=$2 where id=$1',
    [conversation, by],
  );
  await tx.query("update outreach set reason='held' where conversation_id=$1 and state='scheduled'", [
    conversation,
  ]);
}

/**
 * Undoes a stop or a hold, so what was planned is looked at again now. The check before sending still decides. The days
 * that a case or the search for a payment took do not make a follow-up late.
 */
export async function resumeOutreach(
  tx: Transaction,
  workspace: string,
  about: { conversation: string } | { opportunity: string } | { contact: string } | { reason: string },
  reason: string,
  by: string | null = null,
) {
  const [field, value] = Object.entries(about)[0] as [string, string];
  const where = {
    conversation: 'conversation_id=$1',
    opportunity: 'opportunity_id=$1',
    contact: ofContact,
    reason: 'reason=$1',
  }[field]!;
  const { rows } = await tx.query<{ id: string; wait: number }>(
    `update outreach set state='scheduled',reason=null,settled_at=null,settled_by=null,due_at=greatest(first_due_at,now()),
       first_due_at=case when workflow<>'broadcast' and reason in ('caseOpen','paymentInReview')
         then greatest(first_due_at,now()) else first_due_at end
     where ${where} and reason=$2 and (state='scheduled'
       or (state='stopped' and settled_by=$3 and settled_at>now()-interval '10 minutes'))
     returning id,greatest(0,ceil(extract(epoch from due_at-now())))::int wait`,
    [value, reason, by],
  );
  for (const { id, wait } of rows) await enqueue(tx, workspace, 'outreach.send', id, wait);
}
