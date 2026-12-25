import { z } from 'zod';
import { namesPerson } from './ai/text.ts';
import { keyRefused, reach } from './comment-access.ts';
import { answerHours, type CommentPlatform, type Placement } from './comment-support.ts';
import { channelAtMeta } from './channels.ts';
import { scoped, type Transaction } from './db.ts';
import { enqueue, type Job } from './jobs.ts';
import { MetaCommentError, metaLink } from './meta-comments.ts';

const id = z.coerce.string().min(1).max(100);
/** The database refuses this character, and one refused delivery would hold up everybody's. */
const words = z.string().transform((text) => text.replaceAll('\0', ''));
const inFeed = z.looseObject({
  item: z.literal('comment'),
  verb: z.enum(['add', 'edit', 'edited', 'remove', 'delete', 'hide', 'unhide']),
  comment_id: id,
  post_id: id,
  parent_id: id.optional(),
  from: z.looseObject({ id, name: words.optional() }).optional(),
  message: words.optional(),
  created_time: z.number().positive().optional(),
  post: z
    .looseObject({ is_published: z.boolean().optional(), permalink_url: z.string().optional() })
    .optional()
    .catch(undefined),
});
const onInstagram = z.looseObject({
  id,
  text: words.optional(),
  from: z.looseObject({ id, username: words.optional() }).optional(),
  parent_id: id.optional(),
  media: z.looseObject({
    id,
    ad_id: z.coerce
      .string()
      .regex(/^\d{1,40}$/)
      .optional()
      .catch(undefined),
    media_product_type: z.string().optional(),
  }),
});

type News = {
  platform: CommentPlatform;
  verb: 'add' | 'edit' | 'remove' | 'hide' | 'unhide';
  comment: string;
  parent: string | null;
  author: { id: string; name: string | null } | null;
  own: boolean;
  text: string;
  written: Date;
  at: Date;
  post: { id: string; placement: Placement; ad: string | null; url: string | null };
};
type Entry = { id: string; time?: number; changes?: { field: string; value?: unknown }[] };

/** Meta counts in seconds in some places and in thousandths in others. A clock that runs ahead must not hide an answer. */
const moment = (told: number | undefined) =>
  new Date(told ? Math.min(Date.now(), told < 1e11 ? told * 1000 : told) : Date.now());

function newsIn(object: string, entry: Entry): News[] {
  return (entry.changes ?? []).flatMap(({ field, value }): News[] => {
    const at = moment(entry.time);
    if (object === 'page' && field === 'feed') {
      const said = inFeed.safeParse(value);
      if (!said.success) return [];
      const { verb, comment_id, post_id, parent_id, from, message, created_time, post } = said.data;
      return [
        {
          platform: 'facebook',
          verb: verb === 'edited' ? 'edit' : verb === 'delete' ? 'remove' : verb,
          comment: comment_id,
          parent: parent_id && parent_id !== post_id ? parent_id : null,
          author: from ? { id: from.id, name: from.name ?? null } : null,
          own: from?.id === entry.id,
          text: message ?? '',
          written: moment(created_time),
          at,
          post: {
            id: post_id,
            // An advert that was never put on the Page. A post that is advertised as well stays a post.
            placement: post?.is_published === false ? 'ad' : 'post',
            ad: null,
            url: metaLink(post?.permalink_url),
          },
        },
      ];
    }
    if (object === 'instagram' && field === 'comments') {
      const said = onInstagram.safeParse(value);
      if (!said.success) return [];
      const { id: comment, text, from, parent_id, media } = said.data;
      const advert = !!media.ad_id || media.media_product_type === 'AD';
      return [
        {
          platform: 'instagram',
          verb: 'add',
          comment,
          parent: parent_id ?? null,
          author: from ? { id: from.id, name: from.username ?? null } : null,
          own: from?.id === entry.id || from?.self_ig_scoped_id === entry.id,
          text: text ?? '',
          written: at,
          at,
          post: { id: media.id, placement: advert ? 'ad' : 'post', ad: media.ad_id ?? null, url: null },
        },
      ];
    }
    return [];
  });
}

/** Keeps the comments in one delivery. A repeat changes nothing, and a fault makes Meta send the delivery again. */
export async function takeComments(object: string, entries: Entry[]) {
  for (const entry of entries)
    for (const news of newsIn(object, entry)) {
      const home = await scoped('', '', (tx) =>
        channelAtMeta(tx, news.platform === 'facebook' ? 'messenger' : 'instagram', entry.id),
      );
      if (home)
        await scoped('', home.workspace_id, (tx) => record(tx, home.workspace_id, home.channel_id, news));
    }
}

/** Counts again since when a comment has had no answer. Anything the business did about it counts as one. */
export const recount = (tx: Transaction, thread: string) =>
  tx.query(
    `update comment_threads t set waiting_since=(
       select min(c.received_at) from comments c where c.thread_id=t.id and not c.own and c.gone_at is null
         and c.received_at>greatest(t.done_at,
           (select max(o.received_at) from comments o where o.thread_id=t.id and o.own),
           (select max(a.settled_at) from comment_actions a join comments p on (p.workspace_id,p.id)=(a.workspace_id,a.comment_id)
             where p.thread_id=t.id and a.kind='private' and a.state='sent'),'-infinity'))
     where t.id=$1`,
    [thread],
  );

/** Meta takes the answers under a first comment along with it. */
export const removed = (tx: Transaction, workspace: string, comment: string) =>
  tx.query(
    `select forget_comments($1,array(select o.id from comments c join comment_threads t on (t.workspace_id,t.id)=(c.workspace_id,c.thread_id)
       join comments o on o.id=c.id or (o.thread_id=t.id and c.external_id=t.root) where c.id=$2))`,
    [workspace, comment],
  );

async function threadFor(tx: Transaction, workspace: string, channel: string, news: News) {
  const { rows: posts } = await tx.query<{ id: string; looked_at: Date | null }>(
    `insert into comment_posts as p (workspace_id,channel_id,platform,external_id,placement,ad_id,url)
     values ($1,$2,$3,$4,$5,$6,$7) on conflict (workspace_id,channel_id,platform,external_id) do update
       set placement=case when excluded.placement='ad' then 'ad' else p.placement end,
         ad_id=coalesce(p.ad_id,excluded.ad_id),url=coalesce(p.url,excluded.url)
     returning id,looked_at`,
    [workspace, channel, news.platform, news.post.id, news.post.placement, news.post.ad, news.post.url],
  );
  if (!posts[0].looked_at) await enqueue(tx, workspace, 'comment.look', posts[0].id);
  // An answer to an answer names only the one above it, so the first comment is found through that.
  const { rows: above } = await tx.query<{ root: string }>(
    `select t.root from comments c join comment_threads t on (t.workspace_id,t.id)=(c.workspace_id,c.thread_id)
     where c.channel_id=$1 and c.external_id=$2`,
    [channel, news.parent],
  );
  const { rows } = await tx.query<{ id: string }>(
    `insert into comment_threads as t (workspace_id,post_id,root,team_id,last_at)
     values ($1,$2,$3,(select team_id from channels where id=$4),$5)
     on conflict (workspace_id,post_id,root) do update set last_at=greatest(t.last_at,excluded.last_at) returning id`,
    [workspace, posts[0].id, above[0]?.root ?? news.parent ?? news.comment, channel, news.written],
  );
  return rows[0].id;
}

async function record(tx: Transaction, workspace: string, channel: string, news: News) {
  const { rows: known } = await tx.query<{ id: string; thread_id: string }>(
    'select id,thread_id from comments where channel_id=$1 and external_id=$2 for update',
    [channel, news.comment],
  );
  if (known[0]) {
    if (news.verb === 'remove') await removed(tx, workspace, known[0].id);
    else if (news.verb !== 'add')
      await tx.query(
        `update comments set text=case when $2='edit' then $3 else text end,
           hidden=case $2 when 'hide' then true when 'unhide' then false else hidden end,changed_at=$4
         where id=$1 and gone_at is null and changed_at<=$4`,
        [known[0].id, news.verb, news.text.slice(0, 10_000), news.at],
      );
    else return;
    return void (await recount(tx, known[0].thread_id));
  }
  const thread = await threadFor(tx, workspace, channel, news);
  const gone = news.verb === 'remove';
  const { rows } = await tx.query<{ id: string }>(
    `insert into comments (workspace_id,thread_id,channel_id,external_id,author_ref,author_name,text,own,hidden,gone_at,written_at,changed_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,case when $10 then now() end,$11,$12)
     on conflict (workspace_id,channel_id,external_id) do nothing returning id`,
    [
      workspace,
      thread,
      channel,
      news.comment,
      gone ? null : (news.author?.id ?? null),
      gone ? null : (news.author?.name?.slice(0, 200) ?? null),
      gone ? '' : news.text.slice(0, 10_000),
      news.own,
      news.verb === 'hide',
      gone,
      news.written,
      news.at,
    ],
  );
  // The same delivery came a second time while the first was being kept.
  if (!rows[0]) return;
  if (news.own && !gone) await ownReply(tx, thread, news);
  await recount(tx, thread);
  const fresh = Date.now() - news.written.getTime() < answerHours * 3_600_000;
  if (!news.own && (news.verb === 'add' || news.verb === 'edit') && fresh && news.text.trim())
    await enqueue(tx, workspace, 'comment.answer', rows[0].id);
}

/** Our own answer comes back as news. It settles the try that made it, or else somebody answered on Meta's pages. */
async function ownReply(tx: Transaction, thread: string, news: News) {
  const { rows } = await tx.query(
    `update comment_actions set state='sent',failure=null,external_id=$2,settled_at=now() where id=(
       select a.id from comment_actions a join comments c on (c.workspace_id,c.id)=(a.workspace_id,a.comment_id)
       where c.thread_id=$1 and a.kind='reply' and a.state<>'failed' and a.attempted_at is not null
         and a.external_id is null and btrim(a.text)=btrim($3) order by a.attempted_at limit 1) returning id`,
    [thread, news.comment, news.text],
  );
  if (!rows.length)
    await tx.query('update comment_threads set by_hand_at=coalesce(by_hand_at,now()) where id=$1', [thread]);
}

/** Reads the words and the address of a post once. Without them the comment still works. */
export async function lookAtPost({ workspace_id: workspace, subject: post }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ channel_id: string; platform: CommentPlatform; external_id: string }>(
      'select channel_id,platform,external_id from comment_posts where id=$1 and looked_at is null',
      [post],
    );
    return rows[0] && { ...rows[0], to: await reach(tx, workspace, rows[0].channel_id, rows[0].platform) };
  });
  if (!found?.to) return;
  const look = await found.to.client.post(found.external_id).catch(async (error) => {
    if (!(error instanceof MetaCommentError)) throw error;
    if (error.kind === 'busy' || error.kind === 'unknown') throw error;
    if (error.kind === 'token') await keyRefused(workspace, found.channel_id);
    // Once an owner has signed in again, the next comment makes it look once more.
    return error.kind === 'token' || error.kind === 'permission' ? 'later' : null;
  });
  if (look === 'later') return;
  await scoped('', workspace, (tx) =>
    tx.query(
      `update comment_posts set looked_at=now(),excerpt=coalesce($2,excerpt),url=coalesce($3,url),
         placement=case when $4 then 'ad' else placement end where id=$1`,
      [post, look?.excerpt ?? null, look?.url ?? null, look?.dark ?? false],
    ),
  );
  if (look)
    // The screen shows the post beside its comments.
    await scoped('', workspace, (tx) =>
      tx.query("select pg_notify('crm_live',json_build_object('w',$1::text,'k','sale')::text)", [workspace]),
    );
}

/** What the business itself publishes about how to reach it may stand in a public answer. */
export const ownAddresses = async (tx: Transaction) =>
  (
    await tx.query<{ address: string }>(
      "select address from channels where archived_at is null and kind in ('whatsapp','sms','email') and address is not null",
    )
  ).rows.map(({ address }) => address);
export const personalIn = (text: string, own: string[]) =>
  namesPerson(own.reduce((left, address) => left.replaceAll(address, ' '), text));
