import type { Transaction } from './db.ts';

/** Whether the operator has stopped this business for now. It keeps what arrives and sends nothing. */
export const isSuspended = async (tx: Transaction, workspace: string) =>
  (
    await tx.query('select 1 from workspace_suspensions where workspace_id=$1 and restored_at is null', [
      workspace,
    ])
  ).rows.length > 0;

export type Suspended = {
  id: string;
  name: string;
  /** Written by the operator for the staff of the business. */
  reason: string;
  since: string;
  /** Where to write to the service, once its pages name an address. */
  contact: string | null;
};

/** The businesses of this person that are stopped. Asking needs no open business. */
export const suspensionsOf = async (tx: Transaction) =>
  (
    await tx.query<{ workspace_id: string; reason: string; suspended_at: Date }>(
      'select * from my_suspensions()',
    )
  ).rows;
