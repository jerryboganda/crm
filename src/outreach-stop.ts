import type { Transaction } from './db.ts';
import { enqueue } from './jobs.ts';

const ofContact = 'conversation_id in (select id from conversations where contact_id=$1)';
/**
 * A reminder of a rule goes by its date, so neither an answer nor a closed chat ends it. `reminder-rules.ts` says when it
 * no longer fits. A refusal ends everything.
 */
const endsRules = ['optedOut'];
/** The customer asked for this one at that time, so a chat that is closed meanwhile does not take it away. */
const sparesAgreed = ['resolved', 'reopened'];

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
     where state='scheduled' and ${where} and (not $4::boolean or workflow not in ('manual','survey','agreed'))
       and ($5::text='all' or (workflow='broadcast')=($5::text='only')) and not (workflow=any($6::text[])) returning id`,
    [
      value,
      reason,
      by,
      automaticOnly,
      'id' in about || broadcasts === true ? 'all' : broadcasts || 'none',
      'id' in about
        ? []
        : [
            ...(endsRules.includes(reason) ? [] : ['rule']),
            ...(sparesAgreed.includes(reason) ? ['agreed'] : []),
          ],
    ],
  );
  return rows.length;
}

/** The time agreed with a customer ends with whatever they say next, in any of their chats. */
export const stopAgreed = (
  tx: Transaction,
  conversation: string,
  reason: 'replied' | 'refused' | 'replaced',
  by: string | null = null,
) =>
  tx.query(
    `update outreach set state='stopped',reason=$2,settled_at=now(),settled_by=$3 where workflow='agreed' and state='scheduled'
       and conversation_id in (select id from conversations where contact_id=(select contact_id from conversations where id=$1))`,
    [conversation, reason, by],
  );

/**
 * An answer of the agent leaves the agreed time standing, although the customer wrote something in between. Anything else
 * that ended it, such as a no or a payment, stays.
 */
export async function keepAgreed(tx: Transaction, workspace: string, conversation: string, id: string) {
  const { rows } = await tx.query<{ contact: string; wait: number }>(
    `update outreach o set state='scheduled',reason=null,settled_at=null,settled_by=null,
       anchor=coalesce((select max(m.arrival) from messages m where m.conversation_id in (
         select a.id from conversations a where a.contact_id=c.contact_id)),0)
     from conversations c where o.id=$1 and c.id=o.conversation_id and c.id=$2 and o.workflow='agreed' and o.state='stopped'
       and o.reason='replied' and o.due_at>now() and not ${agreedLater('o')}
     returning c.contact_id contact,greatest(1,ceil(extract(epoch from o.due_at-now())))::int wait`,
    [id, conversation],
  );
  if (!rows[0]) return;
  await stopOutreach(tx, { contact: rows[0].contact }, 'agreed', { automaticOnly: true });
  await enqueue(tx, workspace, 'outreach.send', id, rows[0].wait);
}

/** Whoever pays needs no more asking: about this deal, about no deal in particular, or at the time they agreed to. */
export async function stopPaid(
  tx: Transaction,
  { opportunity, conversation }: Record<'opportunity' | 'conversation', string>,
) {
  await stopOutreach(tx, { opportunity }, 'paid');
  await tx.query(
    `update outreach set state='stopped',reason='paid',settled_at=now() where state='scheduled'
       and (workflow='agreed' or (opportunity_id is null and workflow not in ('survey','broadcast','rule')))
       and conversation_id in (select id from conversations where contact_id=(select contact_id from conversations where id=$1))`,
    [conversation],
  );
}

/** An agreed time gives way to one agreed later with the same customer. `o` is the older one. */
export const agreedLater = (
  o: string,
) => `exists (select 1 from outreach n join conversations nc on nc.id=n.conversation_id
  where n.workflow='agreed' and n.state='scheduled' and n.id<>${o}.id and nc.contact_id=(select contact_id from conversations where id=${o}.conversation_id))`;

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
       first_due_at=case when workflow not in ('broadcast','rule') and reason in ('caseOpen','paymentInReview')
         then greatest(first_due_at,now()) else first_due_at end
     where ${where} and reason=$2 and not (workflow='agreed' and state='stopped' and ${agreedLater('outreach')}) and (state='scheduled'
       or (state='stopped' and settled_by=$3 and settled_at>now()-interval '10 minutes'))
     returning id,greatest(0,ceil(extract(epoch from due_at-now())))::int wait`,
    [value, reason, by],
  );
  for (const { id, wait } of rows) await enqueue(tx, workspace, 'outreach.send', id, wait);
}
