import { z } from 'zod';
import { audit, inScope, membership, opensFor } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { cursor, encodeCursor } from '../inbox.ts';
import { notify } from '../routing.ts';
import type { Evidence } from './evidence.ts';
import { categories, type Category } from './judge.ts';
import { seen } from '../views.ts';

const reason = z.string().trim().min(1).max(500);
const correction = z.string().trim().min(1).max(1000);
export const reviewAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('decide'),
      review: uuid,
      decision: z.enum(['accepted', 'amended', 'dismissed', 'reopened']),
      reason,
      correction: correction.optional(),
    })
    .refine(({ decision, correction }) => (decision === 'amended') === !!correction),
  /** A supervisor found an error the checks missed. */
  z.object({
    action: z.literal('report'),
    message: uuid,
    category: z.enum(categories),
    excerpt: z.string().trim().min(1).max(1000),
    correction,
    reason,
  }),
  /** A supervisor read a reply and found nothing wrong with it. */
  z.object({ action: z.literal('clear'), message: uuid }),
]);

const states = ['open', 'decided', 'unread'] as const;
export const reviewFilters = z
  .object({
    state: z.enum(states).default('open'),
    staff: z.string().min(1).max(100).optional(),
    category: z.enum(categories).optional(),
    message: uuid.optional(),
    cursor: cursor.optional(),
  })
  .strict();

async function requireLead(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
  return member;
}

type Decision = {
  decision: 'accepted' | 'amended' | 'dismissed' | 'reopened';
  reason: string;
  correction: string | null;
  by: string;
  at: string;
};
export type Finding = {
  id: string;
  category: Category;
  excerpt: string;
  evidence: Evidence[];
  problem: string | null;
  correction: string | null;
  confidence: 'high' | 'medium' | 'low';
  needs_listening: boolean;
  found_by: 'rule' | 'ai' | 'person';
  state: 'open' | 'accepted' | 'amended' | 'dismissed';
  silent: boolean;
  decisions: Decision[];
};
export type ReviewedReply = {
  message: string;
  conversation: string;
  customer: string;
  staff: string | null;
  text: string;
  /** What the customer had asked just before. */
  question: string | null;
  sent_at: string;
  medium: 'text' | 'voice';
  /** Why part of this reply could not be checked. */
  reason: string | null;
  silent: boolean;
  files: { id: string; name: string; text: string | null; confirmed: boolean }[];
  findings: Finding[];
  key: string;
};

export type Quality = {
  /** Replies staff sent in the period, and how many of them were looked at in full or in part. */
  sent: number;
  checked: number;
  partial: number;
  /** Replies a person has settled one way or the other. Only these say anything about quality. */
  judged: number;
  wrong: number;
  waiting: number;
};
/** Trial findings and findings nobody has decided count for nothing here, so they cannot count against anyone. */
export const qualityBetween = async (tx: Transaction, workspace: string, from: string, to: string) =>
  (
    await tx.query<Quality>(
      `with sent as (select m.id from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         where m.workspace_id=$1 and m.direction='outgoing' and not m.automated and not m.imported
           and (m.state is null or m.state in ('sent','delivered','read')) and m.created_at>=$2 and m.created_at<$3 and ${inScope('c')}),
       looked as (select k.*,exists (select 1 from reviews r where r.message_id=k.message_id and r.state='open') waiting,
           exists (select 1 from reviews r where r.message_id=k.message_id and r.state in ('accepted','amended')) wrong,
           exists (select 1 from reviews r where r.message_id=k.message_id and r.state='dismissed') dismissed
         from message_checks k join sent on sent.id=k.message_id where not k.silent)
       select (select count(*)::int from sent) sent,count(*) filter (where state='done')::int checked,
         count(*) filter (where state='partial')::int partial,
         count(*) filter (where not waiting and (wrong or dismissed or cleared_at is not null))::int judged,
         count(*) filter (where not waiting and wrong)::int wrong,count(*) filter (where waiting)::int waiting from looked`,
      [workspace, from, to],
    )
  ).rows[0];

const pageSize = 30;

export function readReviews(actor: string, workspace: string, filters: z.infer<typeof reviewFilters>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireLead(tx, workspace, actor);
      await seen(tx, workspace, actor, 'list', 'reviews');
      const { state, staff, category, message, cursor: after } = filters;
      const wanted = message
        ? '($2::text is null or true)'
        : {
            open: "exists (select 1 from reviews r where r.message_id=k.message_id and r.state='open' and ($2::text is null or r.category=$2))",
            decided:
              "exists (select 1 from reviews r where r.message_id=k.message_id and r.state<>'open' and ($2::text is null or r.category=$2))",
            unread:
              "k.cleared_at is null and k.state<>'waiting' and $2::text is null and not exists (select 1 from reviews r where r.message_id=k.message_id)",
          }[state];
      // The oldest open finding waits longest. Everything else reads best with the newest first.
      const [compare, order] = state === 'open' ? ['>', 'asc'] : ['<', 'desc'];
      const { rows } = await tx.query<ReviewedReply>(
        `with page as (select k.* from message_checks k join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
           where ${inScope('c')} and ($1::text is null or k.staff_id=$1) and ${wanted} and ($3::uuid is null or k.message_id=$3)
             and ($4::timestamptz is null or (k.sent_at,k.message_id)${compare}($4::timestamptz,$5::uuid))
           order by k.sent_at ${order},k.message_id ${order} limit ${pageSize + 1})
         select k.message_id message,k.conversation_id conversation,p.name customer,s.name staff,m.text,k.medium,k.reason,k.silent,
           to_char(k.sent_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') key,m.created_at sent_at,
           (select coalesce(nullif(q.text,''),(select t.text from attachments a join transcripts t on (t.workspace_id,t.attachment_id)=
               (a.workspace_id,a.id) where a.message_id=q.id and t.text is not null order by a.created_at limit 1))
             from messages q where q.conversation_id=m.conversation_id and q.direction='incoming'
               and (q.created_at,q.arrival)<(m.created_at,m.arrival) order by q.created_at desc,q.arrival desc limit 1) question,
           coalesce((select json_agg(json_build_object('id',a.id,'name',a.name,'text',t.text,'confirmed',t.confirmed_at is not null)
             order by a.created_at,a.id) from attachments a left join transcripts t on (t.workspace_id,t.attachment_id)=(a.workspace_id,a.id)
             where a.message_id=m.id and a.voice and a.ready_at is not null),'[]') files,
           coalesce((select json_agg(json_build_object('id',r.id,'category',r.category,'excerpt',r.excerpt,'evidence',r.evidence,
               'problem',r.problem,'correction',r.correction,'confidence',r.confidence,'needs_listening',r.needs_listening,
               'found_by',r.found_by,'state',r.state,'silent',r.silent,'decisions',coalesce((select json_agg(json_build_object(
                 'decision',d.decision,'reason',d.reason,'correction',d.correction,'at',d.decided_at,'by',(select name from memberships b
                   where (b.workspace_id,b.user_id)=(d.workspace_id,d.actor_id))) order by d.decided_at)
                 from review_decisions d where d.review_id=r.id),'[]')) order by r.state='open' desc,r.created_at,
               position(r.excerpt in m.text),r.category,r.id)
             from reviews r where r.message_id=m.id),'[]') findings
         from page k join messages m on (m.workspace_id,m.id)=(k.workspace_id,k.message_id)
           join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
           join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
           left join memberships s on (s.workspace_id,s.user_id)=(k.workspace_id,k.staff_id)
         order by k.sent_at ${order},k.message_id ${order}`,
        [staff ?? null, category ?? null, message ?? null, after?.[0] ?? null, after?.[1] ?? null],
      );
      const page = rows.slice(0, pageSize);
      const last = page.at(-1);
      const { rows: settings } = await tx.query<{ checks: 'off' | 'silent' | 'on'; paused: boolean }>(
        'select checks,paused_at is not null paused from ai_settings',
      );
      const now = new Date();
      return {
        rows: page,
        next: rows.length > pageSize && last ? encodeCursor(last.key, last.message) : null,
        checks: settings[0]?.checks ?? ('off' as const),
        paused: settings[0]?.paused ?? false,
        quality: await qualityBetween(
          tx,
          workspace,
          new Date(+now - 30 * 86_400_000).toISOString(),
          now.toISOString(),
        ),
        open: (
          await tx.query<{ count: number }>(
            `select count(*)::int count from reviews r join conversations c on (c.workspace_id,c.id)=(r.workspace_id,r.conversation_id)
             where r.state='open' and ${inScope('c')}`,
          )
        ).rows[0].count,
      };
    },
    'review.view',
  );
}
export type ReviewPage = Awaited<ReturnType<typeof readReviews>>;

type Found = {
  id: string;
  state: Finding['state'];
  message_id: string;
  conversation_id: string;
  needs_listening: boolean;
  silent: boolean;
  staff_id: string | null;
};

/** Whoever wrote the reply hears of it, or whoever has the chat now when the writer can no longer open it. */
const tell = async (
  tx: Transaction,
  workspace: string,
  actor: string,
  found: Omit<Found, 'id' | 'state' | 'needs_listening'>,
) => {
  if (found.silent || !found.staff_id) return;
  const { rows } = await tx.query<{ user_id: string }>(
    `select m.user_id from memberships m join conversations c on c.workspace_id=m.workspace_id and c.id=$2
     where m.user_id in ($1,c.assignee) and m.revoked_at is null and ${opensFor('m', 'c')}
     order by m.user_id=$1 desc limit 1`,
    [found.staff_id, found.conversation_id],
  );
  if (rows[0] && rows[0].user_id !== actor)
    await notify(tx, workspace, [rows[0].user_id], 'correction', found.conversation_id, found.message_id);
};

export function actReview(actor: string, workspace: string, action: z.infer<typeof reviewAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireLead(tx, workspace, actor);
      if (action.action === 'decide') return decide(tx, workspace, actor, action);
      const { rows } = await tx.query<{
        conversation_id: string;
        staff_id: string | null;
        silent: boolean;
        text: string;
      }>(
        `select k.conversation_id,k.staff_id,k.silent,concat_ws(E'\\n',m.text,(select string_agg(t.text,E'\\n') from attachments a
           join transcripts t on (t.workspace_id,t.attachment_id)=(a.workspace_id,a.id) where a.message_id=m.id and t.confirmed_at is not null)) text
         from message_checks k join messages m on (m.workspace_id,m.id)=(k.workspace_id,k.message_id)
           join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
         where k.message_id=$1 and ${inScope('c')} for update of k`,
        [action.message],
      );
      const reply = rows[0];
      if (!reply) throw new ClientError(404, 'missing', { subject: action.message });
      if (action.action === 'clear') {
        const cleared = await tx.query(
          `update message_checks k set cleared_by=$2,cleared_at=now() where message_id=$1 and cleared_at is null
             and not exists (select 1 from reviews r where r.message_id=k.message_id and r.state<>'dismissed') returning message_id`,
          [action.message, actor],
        );
        if (!cleared.rows.length) throw new ClientError(409, 'alreadySettled');
        await audit(tx, workspace, actor, 'review.cleared', action.message);
        return { id: action.message };
      }
      if (!reply.text.includes(action.excerpt)) throw new ClientError(400, 'notInReply');
      const id = crypto.randomUUID();
      await tx.query(
        `insert into reviews (workspace_id,id,message_id,conversation_id,category,excerpt,problem,correction,confidence,silent,
           found_by,state,decided_by,decided_at) values ($1,$2,$3,$4,$5,$6,$7,$8,'high',$9,'person','accepted',$10,now())`,
        [
          workspace,
          id,
          action.message,
          reply.conversation_id,
          action.category,
          action.excerpt,
          action.reason,
          action.correction,
          reply.silent,
          actor,
        ],
      );
      await tx.query(
        'update message_checks set cleared_by=null,cleared_at=null where message_id=$1 and cleared_at is not null',
        [action.message],
      );
      await record(tx, workspace, id, actor, 'accepted', action.reason, action.correction);
      await tell(tx, workspace, actor, { ...reply, message_id: action.message });
      await audit(tx, workspace, actor, 'review.reported', id, { after: { category: action.category } });
      return { id };
    },
    `review.${action.action}`,
  );
}

const record = (
  tx: Transaction,
  workspace: string,
  review: string,
  actor: string,
  decision: string,
  why: string,
  text: string | null = null,
) =>
  tx.query(
    'insert into review_decisions (workspace_id,review_id,decision,reason,correction,actor_id) values ($1,$2,$3,$4,$5,$6)',
    [workspace, review, decision, why, text, actor],
  );

async function decide(
  tx: Transaction,
  workspace: string,
  actor: string,
  {
    review,
    decision,
    reason: why,
    correction: text,
  }: Extract<z.infer<typeof reviewAction>, { action: 'decide' }>,
) {
  const { rows } = await tx.query<Found>(
    `select r.id,r.state,r.message_id,r.conversation_id,r.needs_listening,r.silent,k.staff_id from reviews r
       join conversations c on (c.workspace_id,c.id)=(r.workspace_id,r.conversation_id)
       join message_checks k on (k.workspace_id,k.message_id)=(r.workspace_id,r.message_id)
     where r.id=$1 and ${inScope('c')} for update of r`,
    [review],
  );
  const found = rows[0];
  if (!found) throw new ClientError(404, 'missing', { subject: review });
  if ((found.state === 'open') === (decision === 'reopened')) throw new ClientError(409, 'alreadySettled');
  const confirms = decision === 'accepted' || decision === 'amended';
  if (confirms && found.needs_listening) throw new ClientError(409, 'listenFirst');
  await tx.query(
    `update reviews set state=$2,correction=coalesce($3,correction),decided_by=$4,
       decided_at=case when $4::text is not null then now() end where id=$1`,
    [
      review,
      decision === 'reopened' ? 'open' : decision,
      text ?? null,
      decision === 'reopened' ? null : actor,
    ],
  );
  await record(tx, workspace, review, actor, decision, why, text);
  if (confirms) await tell(tx, workspace, actor, found);
  else
    await tx.query(
      "update notifications set read_at=now() where message_id=$1 and kind='correction' and read_at is null",
      [found.message_id],
    );
  await audit(tx, workspace, actor, `review.${decision}`, review, {
    before: { state: found.state },
    after: { state: decision },
    reason: why,
  });
  return { id: review };
}
