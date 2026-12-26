import type { CaseStatus } from './cases.ts';
import type { Transaction } from './db.ts';
import type { Order } from './orders.ts';
import { resumeOutreach } from './outreach-stop.ts';

/** Whether something is wrong for this customer that nobody has settled, in any of their chats. */
export const inCase = (contact: string) => `exists (select 1 from customer_cases k join conversations kc
  on (kc.workspace_id,kc.id)=(k.workspace_id,k.conversation_id) where k.status<>'closed' and kc.contact_id=${contact})`;
const customerOf = '(select contact_id from conversations where id=$1)';

/** Two cases or payments of one customer may change at one moment. Whoever comes second has to see what the first did. */
export const inOrder = (tx: Transaction, conversation: string) =>
  tx.query(
    'select pg_advisory_xact_lock(hashtextextended(contact_id::text,72073)) from conversations where id=$1',
    [conversation],
  );

/**
 * Holds the chat that a case is about, before anything else is locked. False when its customer was erased. The erasure
 * holds the same chat, so whoever comes second sees what the first did and no case is left open behind it.
 */
export async function holdChat(tx: Transaction, conversation: string) {
  const { rows } = await tx.query(
    'select 1 from conversations where id=$1 and erased_at is null for no key update',
    [conversation],
  );
  return rows.length > 0;
}

/** Nobody is asked to buy while something is wrong. What is planned waits, and says why at once. */
export async function holdSales(tx: Transaction, conversation: string) {
  await inOrder(tx, conversation);
  await tx.query(
    `update outreach set reason='caseOpen' where state='scheduled' and reason is distinct from 'caseOpen'
       and conversation_id in (select id from conversations where contact_id=${customerOf})`,
    [conversation],
  );
}

/** The last case of a customer to close lets go of what waited for it. */
export async function releaseSales(tx: Transaction, workspace: string, conversation: string) {
  await inOrder(tx, conversation);
  const { rows } = await tx.query<{ contact_id: string }>(
    `select c.contact_id from conversations c where c.id=$1 and not ${inCase('c.contact_id')}`,
    [conversation],
  );
  if (rows[0]) await resumeOutreach(tx, workspace, { contact: rows[0].contact_id }, 'caseOpen');
}

type Change<T> = [before: T, after: T];
export type CaseChanges = {
  status?: Change<CaseStatus>;
  /** Null is nobody. */
  owner?: Change<string | null>;
  due?: Change<string>;
  category?: Change<string>;
};
/** One line of a case's history. Nobody means the app. */
export const addEntry = (
  tx: Transaction,
  workspace: string,
  id: string,
  actor: string | null,
  { note = null, changes = {} }: { note?: string | null; changes?: CaseChanges },
) =>
  tx.query(
    'insert into case_entries (workspace_id,case_id,actor,note,changes) values ($1,$2,$3,$4,$5::jsonb)',
    [workspace, id, actor, note, JSON.stringify(changes)],
  );

/** Opens a case for a sale that was paid and not given in time. False when one is open already. Needs `holdChat`. */
export async function openLateCase(tx: Transaction, workspace: string, order: Order, owner: string | null) {
  const { rows } = await tx.query<{ id: string }>(
    `insert into customer_cases (workspace_id,category_id,conversation_id,ref,owner_id,due_at,cause)
     select $1,id,$2,$3,$4,coalesce($5::timestamptz,now()),'late' from case_categories where kind='activation'
     on conflict do nothing returning id`,
    [workspace, order.conversation_id, order.ref, owner, order.access_due_at],
  );
  if (!rows[0]) return false;
  await addEntry(tx, workspace, rows[0].id, null, {});
  await holdSales(tx, order.conversation_id);
  return true;
}

/** Ends that case when the customer has what they paid for, or their money back. */
export async function closeLateCase(tx: Transaction, workspace: string, ref: string) {
  const { rows } = await tx.query<{ id: string; conversation_id: string; status: CaseStatus }>(
    `select id,conversation_id,status from customer_cases where ref=$1 and cause='late' and status<>'closed' for update`,
    [ref],
  );
  if (!rows[0]) return;
  const { id, conversation_id, status } = rows[0];
  await tx.query("update customer_cases set status='closed',closed_at=now(),updated_at=now() where id=$1", [
    id,
  ]);
  await addEntry(tx, workspace, id, null, { changes: { status: [status, 'closed'] } });
  await releaseSales(tx, workspace, conversation_id);
}
