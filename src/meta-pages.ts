import { z } from 'zod';
import { audit } from './access.ts';
import { accountOf, channelIdOf, recordNew, requireOwner, type Account } from './channel-account.ts';
import { channelAtMeta } from './channels.ts';
import { Chatwoot, ChatwootError, type Inbox } from './chatwoot.ts';
import { keepAccess, lastingKey } from './comment-access.ts';
import { allowsMeta, chatwootServer, metaGraph, pagesSignIn } from './config.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { metaSecret, recordGrant } from './meta-access.ts';
import { assertRoom } from './platform/usage.ts';
import { open, seal } from './vault.ts';

/** Long enough to choose a Page, and short enough that a lost one is worth nothing. */
const ticketMinutes = 10;
/**
 * What Meta reports about a Page. The message server asks for all but the last, and asking again replaces its list,
 * so the whole list is here. Adverts and links come in the last one. Comments are asked for beside it.
 */
const subscribed = [
  'messages',
  'message_deliveries',
  'message_echoes',
  'message_reads',
  'standby',
  'messaging_handovers',
  'messaging_postbacks',
  'messaging_referrals',
];

const id = z.string().regex(/^\d{5,30}$/);
const pageShape = z.object({
  id,
  name: z.string().min(1),
  access_token: z.string().min(1),
  instagram_business_account: z
    .object({ id, username: z.string().min(1).max(100).optional().catch(undefined) })
    .optional()
    .catch(undefined),
});
type Page = z.infer<typeof pageShape>;
const pageList = z.object({
  data: z.array(z.unknown()),
  paging: z
    .looseObject({ next: z.string().optional(), cursors: z.looseObject({ after: z.string() }).optional() })
    .optional(),
});

/** Asks Meta. A refusal means that the person has to sign in again, and anything else may pass by itself. */
async function graph<Out>(
  shape: z.ZodType<Out>,
  path: string,
  query: Record<string, string>,
  { token, post = false }: { token?: string; post?: boolean } = {},
): Promise<Out> {
  let answer: Response;
  const words = new URLSearchParams(query);
  try {
    answer = await fetch(`${metaGraph()}/${path}${post ? '' : `?${words}`}`, {
      method: post ? 'POST' : 'GET',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: post ? words : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ClientError(503, 'signInUnknown');
  }
  if (!answer.ok) {
    if (
      process.env.CRM_META_WORKSPACE_ID &&
      (path === 'debug_token' || path === 'oauth/access_token' || path === 'me/accounts')
    ) {
      const result = z
        .object({ error: z.object({ code: z.number(), error_subcode: z.number().optional() }) })
        .safeParse(await answer.json().catch(() => null));
      console.warn(
        'Meta Page login',
        path,
        answer.status,
        result.data?.error.code,
        result.data?.error.error_subcode,
      );
    }
    throw answer.status < 500 && answer.status !== 429
      ? new ClientError(409, 'signInRefused')
      : new ClientError(503, 'signInUnknown');
  }
  const said = shape.safeParse(await answer.json().catch(() => null));
  if (!said.success) throw new ClientError(503, 'signInUnknown');
  return said.data;
}

/** Trades the code from Meta's window, which works once, for the key of the person who signed in. */
async function keyFor(code: string) {
  const { app } = pagesSignIn()!;
  if (process.env.CRM_META_WORKSPACE_ID) {
    const { data } = await graph(
      z.object({ data: z.object({ app_id: z.string(), is_valid: z.boolean(), type: z.string() }) }),
      'debug_token',
      { input_token: code },
      { token: app + '|' + metaSecret() },
    );
    if (!data.is_valid || data.app_id !== app || data.type !== 'USER')
      throw new ClientError(409, 'signInRefused');
    return code;
  }
  const { access_token } = await graph(z.object({ access_token: z.string().min(1) }), 'oauth/access_token', {
    client_id: app,
    client_secret: metaSecret(),
    code,
  });
  return access_token;
}

async function pagesOf(token: string) {
  const pages: Page[] = [];
  let after = '';
  // Hundreds of Pages belong to an agency. More than this would only make the list useless.
  for (let round = 0; round < 5; round++) {
    const { data, paging } = await graph(
      pageList,
      'me/accounts',
      {
        fields: 'id,name,access_token,instagram_business_account{id,username}',
        limit: '100',
        ...(after && { after }),
      },
      { token },
    );
    // Without a key of its own a Page only shows that the person may look at it.
    pages.push(...data.flatMap((row) => pageShape.safeParse(row).data ?? []));
    if (!paging?.next || !paging.cursors) break;
    after = paging.cursors.after;
  }
  return pages;
}

export type OfferedPage = {
  id: string;
  name: string;
  instagram: string | null;
  /** `here` renews the channel that is already in this business. */
  state: 'free' | 'here' | 'elsewhere';
};
export type OfferedPages = { ticket: string; pages: OfferedPage[] };

const seals = (workspace: string, actor: string) => `pages:${workspace}:${actor}`;
const ready = async (tx: Transaction, workspace: string, actor: string) => {
  await requireOwner(tx, workspace, actor);
  if (!allowsMeta(workspace) || !pagesSignIn()) throw new ClientError(409, 'signInOff');
  return accountOf(tx, workspace);
};

/** The Pages of the person who signed in. Their key goes to the browser sealed, and opens only here and for them. */
export async function offerPages(actor: string, workspace: string, code: string): Promise<OfferedPages> {
  await scoped(actor, workspace, (tx) => ready(tx, workspace, actor), 'channel.list-pages');
  const token = await keyFor(code);
  const pages = await pagesOf(token);
  const offered = await scoped(actor, workspace, async (tx) => {
    const list: OfferedPage[] = [];
    for (const { id, name, instagram_business_account: linked } of pages) {
      const holder = await channelAtMeta(tx, 'messenger', id);
      list.push({
        id,
        name,
        instagram: linked?.username ?? null,
        state: !holder ? 'free' : holder.workspace_id === workspace ? 'here' : 'elsewhere',
      });
    }
    return list;
  });
  const until = Date.now() + ticketMinutes * 60_000;
  return { ticket: await seal(seals(workspace, actor), JSON.stringify({ token, until })), pages: offered };
}

async function openTicket(workspace: string, actor: string, ticket: string) {
  const kept = await open(seals(workspace, actor), ticket).then(
    (words) => z.object({ token: z.string(), until: z.number() }).parse(JSON.parse(words)),
    () => null,
  );
  if (!kept || kept.until < Date.now()) throw new ClientError(409, 'signInOld');
  return kept.token;
}

const follows = (page: Page, fields: string[]) =>
  graph(
    z.object({ success: z.literal(true) }),
    `${page.id}/subscribed_apps`,
    { subscribed_fields: fields.join() },
    { token: page.access_token, post: true },
  ).then(
    () => true,
    () => false,
  );

/**
 * Asks Meta to report messages, adverts, links and comments of this Page. Messages work without the others, and a
 * refusal of comments must not cost the adverts.
 */
async function subscribe(page: Page, leads: boolean) {
  if (leads && (await follows(page, [...subscribed, 'feed', 'leadgen'])))
    return { comments: true, referrals: true };
  if (leads && (await follows(page, [...subscribed, 'leadgen']))) return { comments: false, referrals: true };
  const comments = await follows(page, [...subscribed, 'feed']);
  return { comments, referrals: comments || (await follows(page, subscribed)) };
}

/** Puts on record what the sign-in told about the Page: its name, its Instagram account and whose key it is. */
async function keep(
  actor: string,
  workspace: string,
  { integration }: Account,
  inbox: Inbox,
  page: Page,
  person: string,
  key: string,
  renewed: boolean,
) {
  const access = await lastingKey(graph, key, page);
  const { referrals, comments } = await subscribe(
    page,
    process.env.CRM_META_WORKSPACE_ID === workspace && !!access.granted?.includes('leads_retrieval'),
  );
  const linked = page.instagram_business_account;
  const refused = await scoped(actor, workspace, async (tx) => {
    const over = await recordNew(tx, workspace, integration, inbox, !renewed && 'channel');
    if (over) return over;
    const channel = await channelIdOf(tx, integration, inbox.id);
    // The Page was removed here a moment ago, and the message server has not let go of it yet.
    if (!channel) throw new ClientError(409, 'channelLeaving');
    const holder = linked && (await channelAtMeta(tx, 'instagram', linked.id));
    const free = linked && (!holder || holder.channel_id === channel) ? linked : null;
    await tx.query(
      `update channels set linked_id=$2,linked_name=$3,referrals_at=case when $4 then now() end,
         linked_checks_from=case when linked_id is distinct from $2 then now() else linked_checks_from end where id=$1`,
      [channel, free?.id ?? null, free?.username ?? null, referrals],
    );
    await keepAccess(tx, workspace, channel, access, comments);
    await recordGrant(tx, workspace, integration, inbox, true);
    await tx.query('update meta_grants set person=$2 where channel_id=$1 and ended_at is null', [
      channel,
      person,
    ]);
    await audit(tx, workspace, actor, renewed ? 'channel.renewed' : 'channel.connected', channel);
    return null;
  });
  if (refused) throw new ClientError(409, refused);
}

async function whoSigned(token: string) {
  return (await graph(z.object({ id: z.string().regex(/^\d{3,40}$/) }), 'me', { fields: 'id' }, { token }))
    .id;
}

const listed = async (server: Chatwoot, { account, token }: Account, page: string) =>
  (await server.inboxes(account, token)).find(({ page_id }) => page_id === page);

const asClient = (error: unknown, refused: string) => {
  if (error instanceof ClientError) return error;
  if (error instanceof ChatwootError && error.status === 404) return new ClientError(409, 'channelGone');
  return error instanceof ChatwootError && error.refused
    ? new ClientError(409, refused)
    : new ClientError(503, 'signInUnknown');
};

async function renew(
  actor: string,
  workspace: string,
  account: Account,
  inbox: number,
  page: Page,
  key: string,
) {
  const server = new Chatwoot(chatwootServer());
  const person = await whoSigned(key);
  try {
    await server.renewPage(account.account, account.token, inbox, key);
    // The Page may have another name by now, and the inbox carries it.
    await server.updateInbox(account.account, account.token, inbox, { name: page.name.slice(0, 100) });
    const found = await listed(server, account, page.id);
    if (!found) throw new ClientError(409, 'channelGone');
    await keep(actor, workspace, account, found, page, person, key, true);
  } catch (error) {
    throw asClient(error, 'pageNotYours');
  }
}

/** Connects the chosen Page, or renews it when this business already has it. */
export async function connectPage(actor: string, workspace: string, ticket: string, pageId: string) {
  const { account, held } = await scoped(
    actor,
    workspace,
    async (tx) => {
      const account = await ready(tx, workspace, actor);
      const holder = await channelAtMeta(tx, 'messenger', pageId);
      if (holder && holder.workspace_id !== workspace) throw new ClientError(409, 'channelOwned');
      if (!holder) await assertRoom(tx, workspace, 'channel');
      const { rows } = await tx.query<{ external_id: string }>(
        'select external_id from channels where id=$1',
        [holder?.channel_id ?? null],
      );
      return { account, held: rows[0] && Number(rows[0].external_id) };
    },
    'channel.sign-in-page',
  );
  const key = await openTicket(workspace, actor, ticket);
  const page = (await pagesOf(key)).find(({ id }) => id === pageId);
  if (!page) throw new ClientError(409, 'pageNotYours');
  if (held) return renew(actor, workspace, account, held, page, key);
  const person = await whoSigned(key);
  const server = new Chatwoot(chatwootServer());
  try {
    // The message server's own key for the Page lasts. The one Meta gave us ends with this sign-in.
    const offered = await server.facebookPages(account.account, account.token, key);
    const lasting = offered.pages.find(({ id }) => id === pageId)?.access_token;
    if (!lasting) throw new ClientError(409, 'pageNotYours');
    try {
      // An earlier try may have reached the message server although nobody heard of it.
      const earlier = await listed(server, account, pageId);
      if (earlier) await server.renewPage(account.account, account.token, earlier.id, key);
      else
        await server.registerPage(account.account, account.token, {
          page_id: pageId,
          page_access_token: lasting,
          user_access_token: offered.key,
          inbox_name: page.name.slice(0, 100),
        });
    } catch (error) {
      // It may have joined although the answer was lost, and the list below tells.
      if (error instanceof ChatwootError && error.refused) throw error;
    }
    const inbox = await listed(server, account, pageId);
    if (!inbox) throw new ClientError(503, 'signInUnknown');
    await keep(actor, workspace, account, inbox, page, person, key, false);
  } catch (error) {
    throw asClient(error, 'signInRefused');
  }
}

/** Signs in again for a Page that is already here. Its chats stay where they are. */
export async function renewPage(actor: string, workspace: string, code: string, channel: string) {
  const found = await scoped(
    actor,
    workspace,
    async (tx) => {
      const account = await ready(tx, workspace, actor);
      const { rows } = await tx.query<{ external_id: string; asset: string | null }>(
        "select external_id,asset from channels where id=$1 and kind='messenger' and archived_at is null",
        [channel],
      );
      if (!rows[0]) throw new ClientError(404, 'missing');
      return { account, inbox: Number(rows[0].external_id), page: rows[0].asset?.split(':')[1] };
    },
    'channel.renew-page',
  );
  const key = await keyFor(code);
  const page = (await pagesOf(key)).find(({ id }) => id === found.page);
  if (!page) throw new ClientError(409, 'pageNotYours');
  await renew(actor, workspace, found.account, found.inbox, page, key);
}
