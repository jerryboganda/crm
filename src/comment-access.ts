import { z } from 'zod';
import type { CommentPlatform } from './comment-support.ts';
import { pagesSignIn } from './config.ts';
import { scoped, type Transaction } from './db.ts';
import { metaSecret } from './meta-access.ts';
import { MetaComments } from './meta-comments.ts';
import { open, seal } from './vault.ts';

const sealFor = (workspace: string, channel: string) => `comments:${workspace}:${channel}`;
type Graph = <Out>(
  shape: z.ZodType<Out>,
  path: string,
  query: Record<string, string>,
  options?: { token?: string },
) => Promise<Out>;

/**
 * Gets a Page's key that outlives this sign-in, and what the person allowed. Messages do not need it, so whatever goes
 * wrong here never stops the connection. The key from the sign-in serves until it ends.
 */
export async function lastingKey(graph: Graph, person: string, page: { id: string; access_token: string }) {
  const app = pagesSignIn();
  const quiet = <Out>(work: Promise<Out>) => work.catch(() => null);
  const lasting =
    app &&
    (await quiet(
      graph(z.object({ access_token: z.string().min(1) }), 'oauth/access_token', {
        grant_type: 'fb_exchange_token',
        client_id: app.app,
        client_secret: metaSecret(),
        fb_exchange_token: person,
      }),
    ));
  const own =
    lasting &&
    (await quiet(
      graph(
        z.object({ access_token: z.string().min(1) }),
        page.id,
        { fields: 'access_token' },
        {
          token: lasting.access_token,
        },
      ),
    ));
  const allowed = await quiet(
    graph(
      z.object({ data: z.array(z.looseObject({ permission: z.string(), status: z.string() })) }),
      'me/permissions',
      {},
      { token: person },
    ),
  );
  return {
    key: own?.access_token ?? page.access_token,
    granted:
      allowed?.data.filter(({ status }) => status === 'granted').map(({ permission }) => permission) ?? null,
  };
}

export async function keepAccess(
  tx: Transaction,
  workspace: string,
  channel: string,
  { key, granted }: Awaited<ReturnType<typeof lastingKey>>,
  followed: boolean,
) {
  await tx.query(
    `insert into comment_access (workspace_id,channel_id,secret,granted,followed) values ($1,$2,$3,$4,$5)
     on conflict (workspace_id,channel_id) do update set secret=excluded.secret,granted=excluded.granted,
       followed=excluded.followed,failure=null,opened_at=now()`,
    [workspace, channel, await seal(sealFor(workspace, channel), key), granted, followed],
  );
}

export type Reach = { granted: string[] | null; client: MetaComments };

/** The way to Meta for one channel, or null when nobody allowed it yet. */
export async function reach(
  tx: Transaction,
  workspace: string,
  channel: string,
  platform: CommentPlatform,
): Promise<Reach | null> {
  const { rows } = await tx.query<{
    secret: string;
    granted: string[] | null;
    page: string | null;
    linked: string | null;
  }>(
    `select a.secret,a.granted,split_part(c.asset,':',2) page,c.linked_id linked
     from comment_access a join channels c on (c.workspace_id,c.id)=(a.workspace_id,a.channel_id)
     where a.channel_id=$1 and c.archived_at is null and c.kind='messenger'`,
    [channel],
  );
  const self = platform === 'facebook' ? rows[0]?.page : rows[0]?.linked;
  if (!rows[0]?.page || !self) return null;
  const key = await open(sealFor(workspace, channel), rows[0].secret);
  return { granted: rows[0].granted, client: new MetaComments(platform, rows[0].page, self, key) };
}

/** Meta no longer takes the key. An owner has to sign in again, and the settings say so. */
export const keyRefused = (workspace: string, channel: string) =>
  scoped('', workspace, (tx) =>
    tx.query("update comment_access set failure='token' where channel_id=$1", [channel]),
  );
