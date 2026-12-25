import { automaticFor } from './comment-answers.ts';
import { keyRefused, reach } from './comment-access.ts';
import { recount, removed } from './comment-events.ts';
import { missingFor, privateDays, type CommentPlatform } from './comment-support.ts';
import { scoped, type Transaction } from './db.ts';
import type { Job } from './jobs.ts';
import { MetaCommentError, type MetaComments } from './meta-comments.ts';

/** An answer that Meta took can still be on its way into the list, so a missing one is not written again sooner. */
const settleSeconds = 30;
/** After this many tries with no clear answer a person decides. */
const tries = 5;

export type ActionKind = 'reply' | 'private' | 'hide' | 'unhide' | 'delete';
type Work = {
  id: string;
  kind: ActionKind;
  text: string;
  actor: string | null;
  topic_id: string | null;
  attempted_at: Date | null;
  comment: string;
  external_id: string;
  thread: string;
  root: string;
  channel: string;
  platform: CommentPlatform;
  gone: boolean;
  late: boolean;
  allowed: boolean;
};

async function fail(workspace: string, id: string, failure: string, state: 'failed' | 'unsure' = 'failed') {
  await scoped('', workspace, (tx) =>
    tx.query(
      `update comment_actions set state=$2,failure=$3,settled_at=now() where id=$1 and state in ('queued','sending','unsure')`,
      [id, state, failure],
    ),
  );
}

/** Puts on record what Meta did, with our own answer as a comment of its own. */
export async function settle(
  tx: Transaction,
  workspace: string,
  {
    id,
    kind,
    text,
    comment,
    thread,
    channel,
  }: Pick<Work, 'id' | 'kind' | 'text' | 'comment' | 'thread' | 'channel'>,
  made?: string,
) {
  await tx.query(
    `update comment_actions set state='sent',failure=null,external_id=coalesce(external_id,$2),settled_at=now()
       where id=$1 and state<>'sent'`,
    [id, made ?? null],
  );
  if (kind === 'reply' && made)
    await tx.query(
      `insert into comments (workspace_id,thread_id,channel_id,external_id,text,own,written_at,changed_at)
         values ($1,$2,$3,$4,$5,true,now(),now()) on conflict (workspace_id,channel_id,external_id) do nothing`,
      [workspace, thread, channel, made, text],
    );
  if (kind === 'hide' || kind === 'unhide')
    await tx.query('update comments set hidden=$2,changed_at=now() where id=$1 and gone_at is null', [
      comment,
      kind === 'hide',
    ]);
  if (kind === 'delete') await removed(tx, workspace, comment);
  await recount(tx, thread);
}

/** Meta has no request keys, so an answer that may have been written already is looked for by its words. */
async function findWritten(workspace: string, client: MetaComments, work: Work) {
  const under = [...new Set([work.root, work.external_id])];
  const listed = (
    await Promise.all(
      under.map((comment) =>
        client.replies(comment).catch((error) => {
          if (error instanceof MetaCommentError && error.kind === 'gone') return [];
          throw error;
        }),
      ),
    )
  ).flat();
  const own = listed.filter((one) => one.own);
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{ external_id: string }>(
      `select external_id from comments where channel_id=$1 and external_id=any($2::text[])`,
      [work.channel, own.map(({ id }) => id)],
    ),
  );
  const known = new Set(rows.map(({ external_id }) => external_id));
  return { own, fresh: own.filter(({ id }) => !known.has(id)) };
}

const load = async (tx: Transaction, id: string) =>
  (
    await tx.query<Work>(
      `select a.id,a.kind,a.text,a.actor,a.topic_id,a.attempted_at,c.id comment,c.external_id,t.id thread,t.root,c.channel_id channel,
         p.platform,c.gone_at is not null gone,c.written_at<now()-make_interval(days=>${privateDays}) late,
         a.actor is null or exists (select 1 from memberships m where m.workspace_id=a.workspace_id and m.user_id=a.actor
           and m.revoked_at is null and m.role<>'finance'
             and (a.kind<>'delete' or m.role in ('owner','manager'))) allowed
       from comment_actions a join comments c on (c.workspace_id,c.id)=(a.workspace_id,a.comment_id)
         join comment_threads t on (t.workspace_id,t.id)=(c.workspace_id,c.thread_id)
         join comment_posts p on (p.workspace_id,p.id)=(t.workspace_id,t.post_id)
       where a.id=$1 and a.state in ('queued','sending') for no key update of a`,
      [id],
    )
  ).rows[0];

/**
 * Does one thing at Meta about a comment. The row exists before Meta is asked, and every try after the first looks for
 * the earlier one, so a crash between the two never makes a second answer.
 */
export async function actOnComment({ workspace_id: workspace, subject: id, attempts }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const work = await load(tx, id);
    return work && { work, to: await reach(tx, workspace, work.channel, work.platform) };
  });
  if (!found) return;
  const { work, to } = found;
  const { kind, external_id: comment, attempted_at: tried } = work;
  if (!work.allowed) return fail(workspace, id, 'cancelled');
  if (work.gone) return fail(workspace, id, 'commentGone');
  if (!to) return fail(workspace, id, 'notConnected');
  if (missingFor(work.platform, kind === 'unhide' ? 'hide' : kind, to.granted).length)
    return fail(workspace, id, 'permission');
  if (kind === 'private' && work.late && !tried) return fail(workspace, id, 'tooLate');
  const { client } = to;
  const done = (made?: string) => scoped('', workspace, (tx) => settle(tx, workspace, work, made));
  let asked = !!tried;
  try {
    if (tried && kind === 'reply') {
      const { fresh } = await findWritten(workspace, client, work);
      const mine = fresh.find(
        (one) => one.text.trim() === work.text.trim() && one.at.getTime() >= tried.getTime() - 120_000,
      );
      if (mine) return void (await done(mine.id));
      if (Date.now() - tried.getTime() < settleSeconds * 1000)
        throw new Error('An earlier try has not settled');
    }
    if (!work.actor) {
      const answer = await automaticFor(workspace, work.comment, id);
      if (!answer || answer.text !== work.text || answer.kind !== kind || answer.topic !== work.topic_id)
        return fail(workspace, id, 'changed', tried && kind === 'private' ? 'unsure' : 'failed');
      // Somebody may have answered on Meta's own pages while no news of it came.
      if (!tried && (await findWritten(workspace, client, work)).own.length)
        return fail(workspace, id, 'answered');
    }
    const { rows } = await scoped('', workspace, (tx) =>
      tx.query(
        `update comment_actions set state='sending',attempted_at=now() where id=$1 and state in ('queued','sending') returning id`,
        [id],
      ),
    );
    if (!rows.length) return;
    asked = true;
    let made: string | undefined;
    if (kind === 'reply')
      made = await client.reply(work.platform === 'instagram' ? work.root : comment, work.text);
    else if (kind === 'private') made = await client.privately(comment, work.text);
    else if (kind === 'delete') await client.remove(comment);
    else await client.hide(comment, kind === 'hide');
    await done(made);
  } catch (error) {
    if (error instanceof MetaCommentError && error.kind !== 'unknown') {
      const { kind: why, code } = error;
      // One private reply is all that Meta takes, so a second refusal means that the first try arrived.
      if (why === 'repeated' && tried) return void (await done());
      if (why === 'gone' && tried && kind === 'delete') return void (await done());
      if (why === 'busy' && attempts < tries) {
        await scoped('', workspace, (tx) =>
          tx.query(
            "update comment_actions set state='queued',attempted_at=$2 where id=$1 and state='sending'",
            [id, tried],
          ),
        );
        throw error;
      }
      if (why === 'token') await keyRefused(workspace, work.channel);
      return fail(
        workspace,
        id,
        why === 'token' || why === 'permission'
          ? why
          : why === 'gone'
            ? 'commentGone'
            : why === 'repeated'
              ? 'alreadyPrivate'
              : `refused:${code}`,
      );
    }
    if (attempts >= tries)
      return fail(
        workspace,
        id,
        'neverLeft',
        asked && (kind === 'reply' || kind === 'private') ? 'unsure' : 'failed',
      );
    throw error;
  }
}
