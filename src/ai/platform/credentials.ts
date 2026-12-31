import { scoped } from '../../db.ts';
import { ClientError } from '../../http.ts';
import { open, seal } from '../../vault.ts';
import type { AccountCredential } from '../linked/credentials.ts';
import { LinkedFailure, refresh } from '../linked/opencode.ts';

/** The sealed context of one platform account credential, bound to its row. */
export const platformSealFor = (account: string) => `platform-ai:${account}`;

export const openPlatformCredential = async (account: string, sealed: string): Promise<AccountCredential> =>
  JSON.parse(await open(platformSealFor(account), sealed)) as AccountCredential;

export const sealPlatformCredential = (account: string, credential: AccountCredential) =>
  seal(platformSealFor(account), JSON.stringify(credential));

export type PlatformUsable = { credential: AccountCredential; secret: string };

/**
 * The platform account's credential, refreshed first when its OpenCode sign-in is about to end. Refresh tokens are
 * single use, so a refresh runs under a transaction lock and re-reads the account before rotating.
 */
export async function platformCredentialFor(account: {
  id: string;
  secret: string;
}): Promise<PlatformUsable> {
  const current = await openPlatformCredential(account.id, account.secret);
  if (current.kind !== 'oauth' || current.expires - Date.now() > 60_000)
    return { credential: current, secret: account.secret };
  const outcome = await scoped<{ broken: string } | PlatformUsable>('', '', async (tx) => {
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1,170171))', [
      `platform-refresh:${account.id}`,
    ]);
    const { rows } = await tx.query<{ secret: string | null; status: string }>(
      'select secret,status from platform_ai_accounts where id=$1',
      [account.id],
    );
    const row = rows[0];
    if (!row?.secret || row.status !== 'active') return { broken: account.secret };
    const latest = await openPlatformCredential(account.id, row.secret);
    if (latest.kind !== 'oauth' || latest.expires - Date.now() > 60_000)
      return { credential: latest, secret: row.secret };
    try {
      const next = await refresh(latest);
      if (next.kind !== 'oauth') throw new LinkedFailure(500, 'token');
      const sealed = await sealPlatformCredential(account.id, next);
      const { rows: kept } = await tx.query(
        `update platform_ai_accounts set secret=$2,expires_at=$3,failure=null,failed_at=null,updated_at=now()
         where id=$1 and status='active' and secret=$4 returning 1`,
        [account.id, sealed, new Date(next.expires), row.secret],
      );
      if (!kept.length) throw new ClientError(502, 'aiUnavailable');
      return { credential: next, secret: sealed };
    } catch (error) {
      if (error instanceof LinkedFailure && error.code === 'reconnect') return { broken: row.secret };
      throw new ClientError(502, 'aiUnavailable');
    }
  });
  if ('broken' in outcome) {
    await scoped('', '', (tx) =>
      tx.query(
        "update platform_ai_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active' and secret=$2",
        [account.id, outcome.broken],
      ),
    );
    throw new ClientError(409, 'aiKey');
  }
  return outcome;
}
