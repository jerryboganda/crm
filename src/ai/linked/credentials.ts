import { scoped } from '../../db.ts';
import { ClientError } from '../../http.ts';
import { open, seal } from '../../vault.ts';
import { LinkedFailure, refresh, type StoredCredential } from './opencode.ts';

/** The sealed context of one linked account credential, bound to its workspace and row. */
export const linkedSealFor = (workspace: string, account: string) => `linked:${workspace}:${account}`;

export async function openCredential(
  workspace: string,
  account: string,
  sealed: string,
): Promise<StoredCredential> {
  return JSON.parse(await open(linkedSealFor(workspace, account), sealed)) as StoredCredential;
}

export async function sealCredential(workspace: string, account: string, credential: StoredCredential) {
  return seal(linkedSealFor(workspace, account), JSON.stringify(credential));
}

/**
 * The credential to call with, refreshed first when its access token is about to end. Refresh tokens are single
 * use, so a refresh runs under a transaction lock and re-reads the account before rotating; a refused refresh
 * marks the account for reconnection rather than retrying.
 */
export async function credentialFor(
  workspace: string,
  account: { id: string; secret: string },
): Promise<StoredCredential> {
  const current = await openCredential(workspace, account.id, account.secret);
  if (current.kind === 'api_key') return current;
  if (current.expires - Date.now() > 60_000) return current;
  const outcome = await scoped<{ broken?: true; credential?: StoredCredential }>(
    '',
    workspace,
    async (tx) => {
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1,170170))', [
        `linked-refresh:${workspace}:${account.id}`,
      ]);
      const { rows } = await tx.query<{ secret: string | null; status: string }>(
        'select secret,status from linked_accounts where id=$1',
        [account.id],
      );
      const row = rows[0];
      if (!row?.secret || row.status !== 'active') return { broken: true };
      const latest = await openCredential(workspace, account.id, row.secret);
      if (latest.kind === 'api_key' || latest.expires - Date.now() > 60_000) return { credential: latest };
      try {
        const next = await refresh(latest as Extract<StoredCredential, { kind: 'oauth' }>);
        const sealed = await sealCredential(workspace, account.id, next);
        await tx.query(
          "update linked_accounts set secret=$2,expires_at=$3,status='active',failure=null,failed_at=null,updated_at=now() where id=$1",
          [account.id, sealed, new Date(next.expires)],
        );
        return { credential: next };
      } catch (error) {
        // The transaction commits the verdict outside, because throwing here would roll it back.
        if (error instanceof LinkedFailure && error.code === 'reconnect') return { broken: true };
        throw new ClientError(502, 'aiUnavailable');
      }
    },
    'linked.credential',
  );
  if (outcome.broken || !outcome.credential) {
    await scoped('', workspace, (tx) =>
      tx.query(
        "update linked_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active'",
        [account.id],
      ),
    );
    throw new ClientError(409, 'aiKey');
  }
  return outcome.credential;
}
