import { audit, inScope, membership, worksInbox } from '../access.ts';
import type { CommentPlatform } from '../comment-support.ts';
import { scoped } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { languageOf } from '../inbound.ts';
import { limit } from '../limits.ts';
import { publicOffers } from '../offers.ts';
import { featureRow, featureUsability } from './features.ts';
import { compose, ifReachable, type Draft, type Facts } from './drafts.ts';
import { settingsOf } from './gateway.ts';
import { lookUp } from './lookup.ts';

type About = { comment: string; place: 'public' | 'private'; language?: 'en' | 'ar' };

/** Suggests an answer to a comment, from the same approved answers and prices as in a chat. A person sends it. */
export async function draftComment(actor: string, workspace: string, about: About): Promise<Draft> {
  uuid.parse(workspace);
  const began = performance.now();
  const facts = await scoped(
    actor,
    workspace,
    async (tx): Promise<Facts> => {
      const member = await membership(tx, workspace, actor);
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{
        thread: string;
        text: string;
        author: string | null;
        excerpt: string | null;
        platform: CommentPlatform;
        staff: string[];
      }>(
        `select t.id thread,c.text,c.author_name author,p.excerpt,p.platform,
           (select coalesce(array_agg(m.name),'{}') from memberships m) staff
         from comments c join comment_threads t on (t.workspace_id,t.id)=(c.workspace_id,c.thread_id)
           join comment_posts p on (p.workspace_id,p.id)=(t.workspace_id,t.post_id)
         where c.id=$1 and not c.own and c.gone_at is null and ${inScope('t')}`,
        [about.comment],
      );
      const [asked] = rows;
      if (!asked) throw new ClientError(404, 'missing', { subject: about.comment });
      const settings = await settingsOf(tx);
      const state = await featureUsability(tx, await featureRow(tx, 'draft_comment'));
      if (!state.usable) throw new ClientError(409, state.reason ?? 'aiOff');
      if (!asked.text.trim()) throw new ClientError(409, 'nothingToAnswer');
      const { rows: said } = await tx.query<{ own: boolean; text: string }>(
        `select own,text from (select own,text,written_at,id from comments where thread_id=$1 and gone_at is null and text<>''
           and written_at<=(select written_at from comments where id=$2) and id<>$2 order by written_at desc,id desc limit 12) recent
         order by written_at,id`,
        [asked.thread, about.comment],
      );
      const language = about.language ?? languageOf(asked.text) ?? member.locale;
      return {
        business: member.sender_name || member.name,
        zone: member.time_zone,
        customer: asked.author ?? '',
        staff: asked.staff,
        lines: [
          ...(asked.excerpt ? [{ from: 'business' as const, text: `(the post) ${asked.excerpt}` }] : []),
          ...said.map(({ own, text }) => ({
            from: own ? ('business' as const) : ('customer' as const),
            text: text.slice(0, 2000),
          })),
          { from: 'customer', text: asked.text.slice(0, 2000) },
        ],
        ...(await lookUp(tx, language)),
        // An answer to a comment carries words only.
        images: [],
        quotes: [],
        arabic: settings?.arabic ?? 'egyptian',
        language,
        open: about.place === 'public',
      };
    },
    'ai.draft',
  );
  await limit('draft', actor);
  const offers = await ifReachable(publicOffers(actor, workspace));
  const lookupMs = Math.round(performance.now() - began);
  const {
    service,
    topic: _,
    ...made
  } = await compose(
    workspace,
    { operation: 'draft', feature: 'draft_comment', subject: about.comment },
    facts,
    offers,
  );
  const draft = {
    id: crypto.randomUUID(),
    ...made,
    text: made.text.slice(0, 2000),
    language: facts.language,
    topic: null,
    lookupMs,
    totalMs: Math.max(lookupMs, Math.round(performance.now() - began)),
  };
  await scoped(actor, workspace, async (tx) => {
    await membership(tx, workspace, actor);
    await tx.query(
      `insert into ai_drafts (workspace_id,id,comment_id,asked_by,service_id,language,text,sources,help,question,lookup_ms,total_ms)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        workspace,
        draft.id,
        about.comment,
        actor,
        service,
        draft.language,
        draft.text,
        JSON.stringify(draft.sources),
        draft.help,
        draft.question,
        draft.lookupMs,
        draft.totalMs,
      ],
    );
    await audit(tx, workspace, actor, 'ai.drafted', draft.id);
  });
  return draft;
}
