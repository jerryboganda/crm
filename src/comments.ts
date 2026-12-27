import { z } from 'zod';
import { audit, inScope, inTurn, membership, nameOf, outOfReach, readsInbox, worksInbox } from './access.ts';
import { featureRow, featureUsability } from './ai/features.ts';
import { ownAddresses, personalIn, recount } from './comment-events.ts';
import { settle, type ActionKind } from './comment-sending.ts';
import {
  byHand,
  commentSteps,
  missingFor,
  type CommentPlatform,
  type CommentStep,
  type Placement,
  privateDays,
} from './comment-support.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { cursor, encodeCursor } from './inbox.ts';
import { enqueue } from './jobs.ts';
import { noteErasure } from './recover.ts';
import { seen } from './views.ts';

const pageSize = 30;
export const commentFilters = z.object({
  view: z.enum(['waiting', 'mine', 'all']).default('waiting'),
  platform: z.enum(['facebook', 'instagram']).optional(),
  placement: z.enum(['post', 'ad']).optional(),
  cursor: cursor.optional(),
});
const message = z.string().trim().min(1).max(2000);
export const commentAction = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['take', 'done', 'reopen']), thread: uuid }),
  z.object({
    action: z.enum(['reply', 'private']),
    comment: uuid,
    text: message,
    request: uuid,
    draft: uuid.optional(),
  }),
  z.object({ action: z.enum(['hide', 'unhide', 'delete']), comment: uuid, request: uuid }),
  /** What a person saw on Meta's own page, for an answer that may or may not have been written. */
  z.object({ action: z.enum(['arrived', 'again']), entry: uuid }),
  z.object({ action: z.literal('forget'), comment: uuid }),
]);

export type CommentRow = {
  id: string;
  platform: CommentPlatform;
  placement: Placement;
  author: string | null;
  /** Null when nothing is left of what somebody wrote. */
  text: string | null;
  excerpt: string | null;
  campaign: string | null;
  assignee: string | null;
  at: string;
  waiting: boolean;
};

const joined = `from comment_threads t join comment_posts p on (p.workspace_id,p.id)=(t.workspace_id,t.post_id)`;
/** The campaign behind an advert. An id settles it. Facebook names only the advert's post, which some reports list too. */
const campaign = `(select g.name from campaign_keys k join campaigns g on (g.workspace_id,g.id)=(k.workspace_id,k.campaign_id)
  where k.workspace_id=p.workspace_id and k.family='meta' and k.proof<>'name'
    and k.key in (p.ad_id,p.external_id,split_part(p.external_id,'_',2)) order by k.key=p.ad_id desc nulls last limit 1)`;
const stamp = (column: string) => `to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
/** A thread that holds only our own words, or nothing any more, asks nobody for anything. */
const written =
  'exists (select 1 from comments c where c.thread_id=t.id and not c.own and c.gone_at is null)';

export function listComments(actor: string, workspace: string, filters: z.infer<typeof commentFilters>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!readsInbox(member.role)) throw new ClientError(403, 'denied');
      await seen(tx, workspace, actor, 'list', 'comments');
      const { view, platform, placement, cursor: after } = filters;
      const waits = view === 'waiting';
      const at = waits ? 't.waiting_since' : 't.last_at';
      const { rows } = await tx.query<CommentRow>(
        `select t.id,p.platform,p.placement,said.author,said.text,p.excerpt,${campaign} campaign,t.assignee,
           ${stamp(at)} at,t.waiting_since is not null waiting
         ${joined} left join lateral (select c.author_name author,left(c.text,200) text from comments c
           where c.thread_id=t.id and not c.own and c.gone_at is null order by c.written_at desc,c.id desc limit 1) said on true
         where ${inScope('t')} and ($1::text is null or p.platform=$1) and ($2::text is null or p.placement=$2)
           and case $3 when 'waiting' then t.waiting_since is not null when 'mine' then t.assignee=$4 else ${written} end
           and ($5::timestamptz is null or (${at},t.id)${waits ? '>' : '<'}($5,$6::uuid))
         order by ${at} ${waits ? 'asc,t.id asc' : 'desc,t.id desc'} limit ${pageSize + 1}`,
        [platform ?? null, placement ?? null, view, actor, after?.[0] ?? null, after?.[1] ?? null],
      );
      const page = rows.slice(0, pageSize);
      const last = page.at(-1);
      return {
        rows: page,
        next: rows.length > pageSize && last ? encodeCursor(last.at, last.id) : null,
      };
    },
    'comments.list',
  );
}
export type CommentList = Awaited<ReturnType<typeof listComments>>;

/** Whether this business has a place where people comment, and how many comments wait for this reader. */
export async function commentCount(tx: Transaction) {
  const { rows } = await tx.query<{ on: boolean; waiting: number }>(
    `select exists (select 1 from channels where archived_at is null and kind in ('messenger','instagram'))
         or exists (select 1 from comment_threads) "on",
       (select count(*)::int from comment_threads t where t.waiting_since is not null and ${inScope('t')}) waiting`,
  );
  return rows[0];
}

type Thread = {
  id: string;
  platform: CommentPlatform;
  placement: Placement;
  post: string;
  post_ref: string;
  excerpt: string | null;
  url: string | null;
  ad_id: string | null;
  campaign: string | null;
  channel: string;
  live: boolean;
  open: boolean;
  granted: string[] | null;
  failure: string | null;
  account: string | null;
  assignee: string | null;
  holder: string | null;
  by_hand: boolean;
  waiting: boolean;
};
const threadOf = async (tx: Transaction, id: string) =>
  (
    await tx.query<Thread>(
      `select t.id,p.platform,p.placement,p.id post,p.external_id post_ref,p.excerpt,p.url,p.ad_id,${campaign} campaign,
         h.id channel,h.archived_at is null live,
         a.channel_id is not null and h.kind='messenger' and (p.platform='facebook' or h.linked_id is not null) open,
         a.granted,a.failure,case p.platform when 'facebook' then coalesce(h.name,h.address)
           else coalesce('@'||h.linked_name,h.name,h.address) end account,
         t.assignee,m.name holder,t.by_hand_at is not null or t.assignee is not null by_hand,t.waiting_since is not null waiting
       ${joined} join channels h on (h.workspace_id,h.id)=(p.workspace_id,p.channel_id)
         left join comment_access a on (a.workspace_id,a.channel_id)=(h.workspace_id,h.id)
         left join memberships m on (m.workspace_id,m.user_id)=(t.workspace_id,t.assignee)
       where t.id=$1 and ${inScope('t')}`,
      [id],
    )
  ).rows[0];

export type CommentEntry = {
  id: string;
  kind: ActionKind;
  text: string;
  state: 'queued' | 'sending' | 'sent' | 'failed' | 'unsure';
  failure: string | null;
  /** Null for a text that a manager approved. */
  by: string | null;
  topic: string | null;
  at: string;
};
type Said = {
  id: string;
  external_id: string;
  author: string | null;
  text: string;
  own: boolean;
  by: string | null;
  topic: string | null;
  hidden: boolean;
  gone: boolean;
  at: string;
  private_until: string;
};

export function readComments(actor: string, workspace: string, id: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!readsInbox(member.role)) throw new ClientError(403, 'denied');
      const found = await threadOf(tx, id);
      if (!found) throw new ClientError(404, 'missing', await outOfReach(tx, id, 'comment_threads'));
      await seen(tx, workspace, actor, 'list', 'comments');
      const { granted, failure, open, live, post, post_ref, channel: _, url, ...thread } = found;
      const { rows: comments } = await tx.query<Said>(
        `select c.id,c.external_id,c.author_name author,c.text,c.own,m.name "by",r.name topic,c.hidden,c.gone_at is not null gone,
           c.written_at at,c.written_at+make_interval(days=>${privateDays}) private_until
         from comments c left join comment_actions a on (a.workspace_id,a.external_id)=(c.workspace_id,c.external_id) and a.kind='reply'
           left join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.actor)
           left join comment_topics r on (r.workspace_id,r.id)=(a.workspace_id,a.topic_id)
         where c.thread_id=$1 order by c.written_at desc,c.received_at desc,c.id desc limit 500`,
        [id],
      );
      const { rows: entries } = await tx.query<CommentEntry & { comment: string }>(
        `select a.id,a.comment_id comment,a.kind,a.text,a.state,a.failure,m.name "by",r.name topic,coalesce(a.settled_at,a.created_at) at
         from comment_actions a join comments c on (c.workspace_id,c.id)=(a.workspace_id,a.comment_id)
           left join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.actor)
           left join comment_topics r on (r.workspace_id,r.id)=(a.workspace_id,a.topic_id)
         where c.thread_id=$1 and not (a.kind='reply' and a.state='sent' and a.external_id is not null) order by a.created_at,a.id`,
        [id],
      );
      const drafts = await featureUsability(tx, await featureRow(tx, 'draft_comment'));
      const steps = Object.fromEntries(
        commentSteps.map((step) => [step, open ? missingFor(found.platform, step, granted) : []]),
      ) as Record<CommentStep, string[]>;
      const addresses = await ownAddresses(tx);
      return {
        thread: { ...thread, url: url ?? byHand(found.platform, { url, external_id: post_ref }) },
        /** `off` when nobody has let this service answer comments here yet. */
        access: !live
          ? ('gone' as const)
          : !open
            ? ('off' as const)
            : failure
              ? ('token' as const)
              : ('on' as const),
        missing: steps,
        mayDelete: member.role === 'owner' || member.role === 'manager',
        drafts: drafts.usable,
        comments: comments.reverse().map(({ external_id, ...comment }) => ({
          ...comment,
          link: byHand(found.platform, { url, external_id: post_ref }, external_id),
          /** It holds an email address or a phone number that everybody can read. */
          personal: !comment.own && personalIn(comment.text, addresses),
          entries: entries
            .filter((entry) => entry.comment === comment.id)
            .map(({ comment: _of, ...entry }) => entry),
        })),
      };
    },
    'comments.read',
  );
}
export type CommentRecord = Awaited<ReturnType<typeof readComments>>;

/** Locks a thread for this person. A colleague's has to be taken over first, as with a chat. */
async function hold(tx: Transaction, workspace: string, actor: string, id: string, take: boolean) {
  const { rows } = await tx.query<{ id: string; assignee: string | null }>(
    `select t.id,t.assignee from comment_threads t where t.id=$1 and ${inScope('t')} for no key update`,
    [id],
  );
  if (!rows[0]) {
    const why = await outOfReach(tx, id, 'comment_threads');
    throw why.owner ? new ClientError(409, 'commentOwned', why) : new ClientError(404, 'missing', why);
  }
  const { assignee } = rows[0];
  if (assignee === actor) return;
  if (assignee && !take) throw new ClientError(409, 'commentOwned', { owner: await nameOf(tx, assignee) });
  await tx.query('update comment_threads set assignee=$2,by_hand_at=coalesce(by_hand_at,now()) where id=$1', [
    id,
    actor,
  ]);
  // An answer that has not left yet would now speak over the person who took it.
  await tx.query(
    `update comment_actions set state='failed',failure='takenOver',settled_at=now() where actor is null and state='queued'
       and attempted_at is null and comment_id in (select id from comments where thread_id=$1)`,
    [id],
  );
  await audit(tx, workspace, actor, 'comments.taken', id, {
    before: { assignee },
    after: { assignee: actor },
  });
}

const threadHolding = async (tx: Transaction, table: 'comments' | 'comment_actions', id: string) => {
  const { rows } = await tx.query<{ thread: string }>(
    table === 'comments'
      ? 'select thread_id thread from comments where id=$1'
      : `select c.thread_id thread from comment_actions a join comments c on (c.workspace_id,c.id)=(a.workspace_id,a.comment_id) where a.id=$1`,
    [id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: id });
  return rows[0].thread;
};

type Command = z.infer<typeof commentAction>;
export async function actComments(actor: string, workspace: string, action: Command) {
  uuid.parse(workspace);
  const thread = await scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      const id =
        'thread' in action
          ? action.thread
          : 'comment' in action
            ? await threadHolding(tx, 'comments', action.comment)
            : await threadHolding(tx, 'comment_actions', action.entry);
      await hold(tx, workspace, actor, id, action.action === 'take');
      const leads = member.role === 'owner' || member.role === 'manager';
      switch (action.action) {
        case 'take':
          break;
        case 'done':
        case 'reopen':
          await tx.query('update comment_threads set done_at=case when $2 then now() end where id=$1', [
            id,
            action.action === 'done',
          ]);
          await recount(tx, id);
          await audit(tx, workspace, actor, `comments.${action.action}`, id);
          break;
        case 'arrived':
        case 'again':
          await clear(tx, workspace, actor, id, action.entry, action.action === 'arrived');
          await audit(tx, workspace, actor, `comments.${action.action}`, action.entry);
          break;
        case 'forget':
          if (!leads) throw new ClientError(403, 'denied');
          await forget(tx, workspace, action.comment);
          await audit(tx, workspace, actor, 'comments.erased', action.comment);
          break;
        default:
          if (action.action === 'delete' && !leads) throw new ClientError(403, 'denied');
          await queue(tx, workspace, actor, action);
      }
      return id;
    },
    `comments.${action.action}`,
  );
  if (action.action === 'forget') await noteErasure(workspace, action.comment);
  return readComments(actor, workspace, thread);
}

async function queue(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: Extract<Command, { request: string }>,
) {
  const { action: kind, comment, request } = action;
  await inTurn(tx, request);
  if ((await tx.query('select 1 from comment_actions where id=$1', [request])).rows.length) return;
  const { rows } = await tx.query<{ own: boolean; gone: boolean; late: boolean; used: boolean }>(
    `select own,gone_at is not null gone,written_at<now()-make_interval(days=>${privateDays}) late,
       exists (select 1 from comment_actions a where a.comment_id=c.id and a.kind='private' and a.state<>'failed') used
     from comments c where id=$1 for update`,
    [comment],
  );
  const [about] = rows;
  if (about.gone) throw new ClientError(409, 'commentGone');
  const text = 'text' in action ? action.text : '';
  if (kind === 'private') {
    if (about.own) throw new ClientError(400, 'invalid');
    if (about.used) throw new ClientError(409, 'alreadyPrivate');
    if (about.late) throw new ClientError(409, 'tooLate');
  }
  if ((kind === 'hide' || kind === 'unhide') && about.own) throw new ClientError(400, 'invalid');
  if (kind === 'reply' && personalIn(text, await ownAddresses(tx)))
    throw new ClientError(409, 'personalInPublic');
  const made = await tx.query(
    `insert into comment_actions (workspace_id,id,comment_id,kind,text,actor) values ($1,$2,$3,$4,$5,$6)
     on conflict do nothing returning id`,
    [workspace, request, comment, kind, text, actor],
  );
  if (!made.rows.length) throw new ClientError(409, 'commentBusy');
  if ('draft' in action && action.draft)
    await tx.query(
      `update ai_drafts set state='used',comment_action_id=$3,edited=text<>$4,settled_at=now()
       where id=$1 and comment_id=$2 and state='ready'`,
      [action.draft, comment, request, text],
    );
  await enqueue(tx, workspace, 'comment.act', request);
  await audit(tx, workspace, actor, `comments.${kind}`, comment);
}

/** Somebody looked on Meta's page: the answer stands there, or it does not and goes once more, in this person's name. */
async function clear(
  tx: Transaction,
  workspace: string,
  actor: string,
  thread: string,
  entry: string,
  arrived: boolean,
) {
  const { rows } = await tx.query<{ kind: ActionKind; text: string; comment: string; channel: string }>(
    `select a.kind,a.text,a.comment_id comment,c.channel_id channel from comment_actions a
       join comments c on (c.workspace_id,c.id)=(a.workspace_id,a.comment_id) where a.id=$1 and a.state='unsure' for update of a`,
    [entry],
  );
  if (!rows[0]) throw new ClientError(409, 'commentCleared');
  if (!arrived) {
    await tx.query(
      `update comment_actions set state='queued',failure=null,settled_at=null,attempted_at=null,actor=$2,topic_id=null where id=$1`,
      [entry, actor],
    );
    return enqueue(tx, workspace, 'comment.act', entry);
  }
  // Our own words are news when Meta reports them. Until then this answer counts as given.
  if (rows[0].kind === 'reply')
    await tx.query('update comment_threads set done_at=now() where id=$1', [thread]);
  await settle(tx, workspace, { id: entry, thread, ...rows[0] });
}

/** Takes out everything one person wrote here. What stands on Meta's pages is theirs or the Page's to delete. */
async function forget(tx: Transaction, workspace: string, comment: string) {
  const { rows } = await tx.query<{ id: string }>(
    `select o.id from comments c join comments o on o.id=c.id or (o.channel_id=c.channel_id and o.author_ref=c.author_ref and not o.own)
     where c.id=$1`,
    [comment],
  );
  await tx.query('select forget_comments($1,$2::uuid[])', [workspace, rows.map(({ id }) => id)]);
  const { rows: threads } = await tx.query<{ thread_id: string }>(
    'select distinct thread_id from comments where id=any($1::uuid[])',
    [rows.map(({ id }) => id)],
  );
  for (const { thread_id } of threads) await recount(tx, thread_id);
}

/** Comments nobody wrote under for this long lose their words and names, with the same rule as customers. */
export async function clearOldComments(tx: Transaction, workspace: string, months: number, atOnce: number) {
  const { rows } = await tx.query<{ id: string }>(
    `select c.id from comments c join comment_threads t on (t.workspace_id,t.id)=(c.workspace_id,c.thread_id)
     where c.gone_at is null and t.last_at<now()-make_interval(months=>$1) order by c.written_at,c.id limit $2`,
    [months, atOnce],
  );
  if (rows.length) {
    await tx.query('select forget_comments($1,$2::uuid[])', [workspace, rows.map(({ id }) => id)]);
    await tx.query(
      'update comment_threads set waiting_since=null where waiting_since is not null and last_at<now()-make_interval(months=>$1)',
      [months],
    );
  }
  return rows.length;
}
