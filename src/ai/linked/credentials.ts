import { scoped } from '../../db.ts';
import { ClientError } from '../../http.ts';
import { open, seal } from '../../vault.ts';
import { LinkedFailure, refresh, type StoredCredential } from './opencode.ts';

/** The sealed context of one linked account credential, bound to its workspace and row. */
export const linkedSealFor = (workspace: string, account: string) => `linked:${workspace}:${account}`;

/** A workspace's own linked account: an OpenCode key or sign-in, another provider's key, or a CLI profile. */
export type AccountCredential = StoredCredential | { kind: 'cli'; profile: string };

export async function openCredential(
  workspace: string,
  account: string,
  sealed: string,
): Promise<AccountCredential> {
  return JSON.parse(await open(linkedSealFor(workspace, account), sealed)) as AccountCredential;
}

export async function sealCredential(workspace: string, account: string, credential: AccountCredential) {
  return seal(linkedSealFor(workspace, account), JSON.stringify(credential));
}

/** The credential, and the sealed text it came from. A refusal of it says nothing about another one that took its place. */
export type Usable = { credential: AccountCredential; secret: string };

/**
 * The credential to call with, refreshed first when its access token is about to end. Refresh tokens are single
 * use, so a refresh runs under a transaction lock and re-reads the account before rotating; a refused refresh
 * marks the account for reconnection rather than retrying. Only OpenCode's browser sign-in has a refresh token.
 */
export async function credentialFor(
  workspace: string,
  account: { id: string; secret: string; provider?: string },
): Promise<Usable> {
  const current = await openCredential(workspace, account.id, account.secret);
  if (current.kind !== 'oauth' || current.expires - Date.now() > 60_000)
    return { credential: current, secret: account.secret };
  const outcome = await scoped<{ broken: string } | Usable>(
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
      if (!row?.secret || row.status !== 'active') return { broken: account.secret };
      const latest = await openCredential(workspace, account.id, row.secret);
      if (latest.kind !== 'oauth' || latest.expires - Date.now() > 60_000)
        return { credential: latest, secret: row.secret };
      try {
        const next = await refresh(latest);
        if (next.kind !== 'oauth') throw new LinkedFailure(500, 'token');
        const sealed = await sealCredential(workspace, account.id, next);
        // An owner who disconnected or connected another account meanwhile has the last word.
        const { rows: kept } = await tx.query(
          `update linked_accounts set secret=$2,expires_at=$3,failure=null,failed_at=null,updated_at=now()
           where id=$1 and status='active' and secret=$4 returning 1`,
          [account.id, sealed, new Date(next.expires), row.secret],
        );
        if (!kept.length) throw new ClientError(502, 'aiUnavailable');
        return { credential: next, secret: sealed };
      } catch (error) {
        // The transaction commits the verdict outside, because throwing here would roll it back.
        if (error instanceof LinkedFailure && error.code === 'reconnect') return { broken: row.secret };
        throw new ClientError(502, 'aiUnavailable');
      }
    },
    'linked.credential',
  );
  if ('broken' in outcome) {
    await scoped('', workspace, (tx) =>
      tx.query(
        "update linked_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active' and secret=$2",
        [account.id, outcome.broken],
      ),
    );
    throw new ClientError(409, 'aiKey');
  }
  return outcome;
}
