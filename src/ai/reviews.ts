import { z } from 'zod';
import { audit, inScope, isColleague, membership, opensFor, requireLead, worksInbox } from '../access.ts';
import { approvers } from '../attendance.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { cursor, encodeCursor } from '../inbox.ts';
import { type Guide, guideAt, type Shares, sharesOf } from '../quality.ts';
import { inCharge, notify } from '../routing.ts';
import type { MessageFile } from '../records.ts';
import { byPerson } from '../trail.ts';
import type { DraftSource } from './drafts.ts';
import type { Evidence } from './evidence.ts';
import { type Category, reviewCategories } from './judge.ts';
import { seen } from '../views.ts';

const reason = z.string().trim().min(1).max(500);
const correction = z.string().trim().min(1).max(1000);
/** The guide's rule that a confirmed error breaks. Null says that no rule covers it, and only left out is it missing. */
const rule = uuid.nullable().optional();
export const reviewAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('decide'),
      review: uuid,
      decision: z.enum(['accepted', 'amended', 'dismissed', 'reopened']),
      reason,
      correction: correction.optional(),
      rule,
    })
    .refine(({ decision, correction }) => (decision === 'amended') === !!correction),
  /** A supervisor found an error the checks missed. */
  z.object({
    action: z.literal('report'),
    message: uuid,
    category: z.enum(reviewCategories),
    excerpt: z.string().trim().min(1).max(1000),
    correction,
    reason,
    rule,
  }),
  /** A supervisor read a reply and found nothing wrong with it. */
  z.object({ action: z.literal('clear'), message: uuid, reason }),
  /** Whoever wrote the reply says what they think of a confirmed error, once for each time it is confirmed. */
  z.object({ action: z.literal('answer'), review: uuid, reason }),
  /** A supervisor read that answer and keeps the error. Reopening it is the other way. */
  z.object({ action: z.literal('uphold'), review: uuid, reason }),
]);

/** `drawn` is the sample that waits for a person, and `mine` what was confirmed about the reader's own replies. */
const states = ['open', 'drawn', 'answered', 'decided', 'unread', 'mine'] as const;
export const reviewFilters = z
  .object({
    state: z.enum(states).default('open'),
    staff: z.string().min(1).max(100).optional(),
    category: z.enum(reviewCategories).optional(),
    message: uuid.optional(),
    cursor: cursor.optional(),
  })
  .strict();

type Decision = {
  decision: 'accepted' | 'amended' | 'dismissed' | 'reopened' | 'answered' | 'upheld';
  reason: string;
  correction: string | null;
  /** The rule of the guide that was cited. */
  rule: string | null;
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
  /** Whoever wrote the reply answered, and no supervisor has said anything since. */
  answered: boolean;
};
export type ReviewedReply = {
  message: string;
  /** Null when the reader wrote the reply and can no longer open the chat. The customer is then left out as well. */
  conversation: string | null;
  customer: string | null;
  staff: string | null;
  /** The agent sent it by itself. */
  agent: boolean;
  /** A colleague wrote it ahead, and it left later. */
  planned: boolean;
  /** Set when a person used a suggestion of the AI service for it. */
  draft: {
    edited: boolean;
    sources: DraftSource[];
    /** How long reading the sources and the whole suggestion took. Null for older ones. */
    lookupMs: number | null;
    totalMs: number | null;
  } | null;
  text: string;
  /** What the customer had asked just before. */
  question: string | null;
  sent_at: string;
  medium: 'text' | 'voice';
  /** Why part of this reply could not be checked. */
  reason: string | null;
  silent: boolean;
  drawn: boolean;
  /** Written by the reader, while somebody else can settle it. */
  own: boolean;
  /** Drawn a moment ago, and nobody has looked up yet what was true. */
  pending: boolean;
  /** What was true when it left. */
  facts: Evidence[];
  /** The guide that counted when it left. */
  guide: Pick<Guide, 'version' | 'rules'> | null;
  cleared: { by: string; at: string; reason: string | null } | null;
  files: (Omit<MessageFile, 'transcript'> & { text: string | null; confirmed: boolean })[];
  findings: Finding[];
  key: string;
};

export type Quality = {
  /** Replies sent in the period, how many were drawn for a person, and how many were looked at in full or in part. */
  sent: number;
  drawn: number;
  checked: number;
  partial: number;
  /** Replies a person has settled one way or the other. Only these say anything about quality. */
  judged: number;
  wrong: number;
  waiting: number;
};
/**
 * Trial findings and findings nobody has decided count for nothing here, so they cannot count against anyone. `whose` is
 * the staff this reader leads, the agent, or one person, whose own figure holds every reply they sent. The caller checks
 * who may ask.
 */
export const qualityBetween = async (
  tx: Transaction,
  workspace: string,
  from: string,
  to: string,
  whose: 'people' | 'agent' | { person: string } = 'people',
  channel: string | null = null,
) =>
  (
    await tx.query<Quality>(
      `with sent as (select m.id from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
           left join memberships s on (s.workspace_id,s.user_id)=(m.workspace_id,m.actor)
         where m.workspace_id=$1 and m.direction='outgoing' and ${whose === 'agent' ? 'm.by_ai' : byPerson('m')} and not m.imported
           and (m.state is null or m.state in ('sent','delivered','read')) and m.created_at>=$2 and m.created_at<$3
           and case when $4::text is null then ${inScope('c')} and (m.actor is null or ${isColleague('s')}) else m.actor=$4 end
           and ($5::text is null or c.channel=$5)),
       looked as (select k.*,exists (select 1 from reviews r where r.message_id=k.message_id and r.state='open') waiting,
           exists (select 1 from reviews r where r.message_id=k.message_id and r.state in ('accepted','amended')) wrong,
           exists (select 1 from reviews r where r.message_id=k.message_id and r.state='dismissed') dismissed
         from message_checks k join sent on sent.id=k.message_id where not k.silent)
       select (select count(*)::int from sent) sent,count(*) filter (where drawn_at is not null)::int drawn,
         count(*) filter (where state='done')::int checked,count(*) filter (where state='partial')::int partial,
         count(*) filter (where not waiting and (wrong or dismissed or cleared_at is not null))::int judged,
         count(*) filter (where not waiting and wrong)::int wrong,count(*) filter (where waiting)::int waiting from looked`,
      [workspace, from, to, typeof whose === 'object' ? whose.person : null, channel],
    )
  ).rows[0];

/** The reader wrote this reply, and somebody else can settle it. */
const isOwn = (reader: string) =>
  `(k.staff_id is not distinct from ${reader} and exists (${approvers(reader)} and a.workspace_id=k.workspace_id))`;
/**
 * Replies this supervisor answers for: chats in reach, and of what people wrote only that of their own staff. Needs
 * `reachOf` before it.
 */
const inReach = `(${inScope('c')} and (k.staff_id is null or ${isColleague('s')}))`;
const reachOf = `join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
  left join memberships s on (s.workspace_id,s.user_id)=(k.workspace_id,k.staff_id)`;
/** A confirmed error whose writer had the last word. */
const isAnswered = (
  review: string,
) => `(${review}.state in ('accepted','amended') and 'answered'=(select d.decision
  from review_decisions d where d.review_id=${review}.id order by d.decided_at desc limit 1))`;
/** Drawn, and nobody has said anything about it. One with a finding waits among the findings. */
const isDrawn =
  'k.drawn_at is not null and k.cleared_at is null and not exists (select 1 from reviews r where r.message_id=k.message_id)';

/** The few replies that can wait for anyone, so a count does not read every reply that was ever checked. */
const mayWait = `k.message_id in (select message_id from reviews where state='open'
    union select r.message_id from review_decisions d join reviews r on (r.workspace_id,r.id)=(d.workspace_id,d.review_id) where d.decision='answered'
    union select message_id from message_checks where drawn_at is not null and cleared_at is null)`;

/** Everything that waits for this supervisor: findings, answers to them, and the replies that were drawn. */
export const waitingReviews = (reader: string) => `(select coalesce(sum(case when ${isDrawn} then 1 else (
    select count(*) from reviews r where r.message_id=k.message_id and (r.state='open' or ${isAnswered('r')})) end),0)::int
  from message_checks k ${reachOf} where ${mayWait} and ${isTheirs(reader)})`;

/** What this supervisor still has to look at. Nothing is left to judge once a customer was erased. */
const isTheirs = (reader: string) => `${inReach} and not ${isOwn(reader)} and c.erased_at is null`;

const pageSize = 30;

export function readReviews(actor: string, workspace: string, filters: z.infer<typeof reviewFilters>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { state, staff, category, message, cursor: after } = filters;
      const mine = state === 'mine';
      const { role } = await membership(tx, workspace, actor);
      if (mine ? !worksInbox(role) : role !== 'owner' && role !== 'manager')
        throw new ClientError(403, 'denied');
      await seen(tx, workspace, actor, 'list', 'reviews');
      const having = (what: string) =>
        `exists (select 1 from reviews r where r.message_id=k.message_id and ($2::text is null or r.category=$2) and ${what})`;
      const told = "r.state in ('accepted','amended') and not r.silent";
      const wanted = mine
        ? `k.staff_id=$6 and ${having(told)}`
        : message
          ? '($2::text is null or true)'
          : {
              open: having("r.state='open'"),
              answered: having(isAnswered('r')),
              drawn: `$2::text is null and ${isDrawn}`,
              decided: `(${having("r.state<>'open'")} or $2::text is null and k.cleared_at is not null)`,
              unread:
                "k.cleared_at is null and k.state not in ('waiting','drawn') and k.drawn_at is null and $2::text is null and not exists (select 1 from reviews r where r.message_id=k.message_id)",
            }[state];
      const reach = mine
        ? 'true'
        : message || state === 'decided' || state === 'unread'
          ? inReach
          : isTheirs('$6');
      // What waits longest comes first. Everything else reads best with the newest first.
      const [compare, order] = ['open', 'drawn', 'answered'].includes(state) ? ['>', 'asc'] : ['<', 'desc'];
      const { rows } = await tx.query<ReviewedReply>(
        `with page as (select k.*,${inScope('c')} reads,${isOwn('$6')} own from message_checks k ${reachOf}
           where ${reach} and ($1::text is null or k.staff_id=$1) and ${wanted} and ($3::uuid is null or k.message_id=$3)
             and ($4::timestamptz is null or (k.sent_at,k.message_id)${compare}($4::timestamptz,$5::uuid))
           order by k.sent_at ${order},k.message_id ${order} limit ${pageSize + 1})
         select k.message_id message,case when k.reads then k.conversation_id end conversation,case when k.reads then p.name end customer,
           s.name staff,m.by_ai agent,m.automated and not m.by_ai planned,m.text,k.medium,k.reason,k.silent,k.drawn_at is not null drawn,k.own,
           coalesce(k.checked_at<=k.drawn_at,false) pending,
           to_char(k.sent_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') key,m.created_at sent_at,
           (select json_build_object('edited',coalesce(d.edited,false),'sources',d.sources,
             'lookupMs',d.lookup_ms,'totalMs',d.total_ms) from ai_drafts d
             where d.message_id=m.id limit 1) draft,
           (select json_agg(jsonb_build_object('amounts','[]'::jsonb,'currency',null,'usual',null,'until',null,'over',null,'body','')||f)
             from jsonb_array_elements(k.compared) f) facts,
           (select json_build_object('version',g.version,'rules',g.rules) from quality_guides g where g.id=${guideAt('k.sent_at')}) guide,
           case when k.cleared_at is not null then json_build_object('at',k.cleared_at,'reason',k.cleared_reason,'by',
             (select name from memberships b where (b.workspace_id,b.user_id)=(k.workspace_id,k.cleared_by))) end cleared,
           case when k.reads then (select coalesce(nullif(q.text,''),(select t.text from attachments a join transcripts t on (t.workspace_id,t.attachment_id)=
               (a.workspace_id,a.id) where a.message_id=q.id and t.text is not null order by a.created_at limit 1),
               (select a.name from attachments a where a.message_id=q.id order by a.created_at,a.id limit 1))
             from messages q where q.conversation_id=m.conversation_id and q.direction='incoming'
               and (q.created_at,q.arrival)<(m.created_at,m.arrival) order by q.created_at desc,q.arrival desc limit 1) end question,
           coalesce((select json_agg(json_build_object('id',a.id,'message_id',a.message_id,'name',a.name,'media_type',a.media_type,
               'byte_count',a.byte_count,'voice',a.voice,'ready',a.ready_at is not null,'failure',a.failure,'text',t.text,'confirmed',t.confirmed_at is not null)
             order by a.created_at,a.id) from attachments a left join transcripts t on (t.workspace_id,t.attachment_id)=(a.workspace_id,a.id)
             where a.message_id=m.id and (not a.voice or a.ready_at is not null)),'[]') files,
           coalesce((select json_agg(json_build_object('id',r.id,'category',r.category,'excerpt',r.excerpt,'evidence',r.evidence,
               'problem',r.problem,'correction',r.correction,'confidence',r.confidence,'needs_listening',r.needs_listening,
               'found_by',r.found_by,'state',r.state,'silent',r.silent,'answered',${isAnswered('r')},'decisions',coalesce((select json_agg(json_build_object(
                 'decision',d.decision,'reason',d.reason,'correction',d.correction,'at',d.decided_at,'by',(select name from memberships b
                   where (b.workspace_id,b.user_id)=(d.workspace_id,d.actor_id)),'rule',(select x->>'title' from quality_guides g
                   cross join lateral jsonb_array_elements(g.rules) x where g.id=d.guide_id and x->>'id'=d.rule_id::text)) order by d.decided_at)
                 from review_decisions d where d.review_id=r.id),'[]')) order by r.state='open' desc,r.created_at,
               position(r.excerpt in m.text),r.category,r.id)
             from reviews r where r.message_id=m.id${mine ? ` and ${told}` : ''}),'[]') findings
         from page k join messages m on (m.workspace_id,m.id)=(k.workspace_id,k.message_id)
           join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
           join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
           left join memberships s on (s.workspace_id,s.user_id)=(k.workspace_id,k.staff_id)
         order by k.sent_at ${order},k.message_id ${order}`,
        [staff ?? null, category ?? null, message ?? null, after?.[0] ?? null, after?.[1] ?? null, actor],
      );
      const page = rows.slice(0, pageSize);
      const last = page.at(-1);
      const { rows: settings } = await tx.query<{ checks: 'off' | 'silent' | 'on'; paused: boolean }>(
        'select checks,paused_at is not null paused from ai_settings',
      );
      const now = new Date();
      const month = (whose: Parameters<typeof qualityBetween>[4]) =>
        qualityBetween(
          tx,
          workspace,
          new Date(+now - 30 * 86_400_000).toISOString(),
          now.toISOString(),
          whose,
        );
      const { waiting, ...figures } = await month(mine ? { person: actor } : 'people');
      return {
        rows: page.map((reply) => ({
          ...reply,
          facts: (reply.facts ?? []).map((fact, index) => ({ ...fact, id: `E${index + 1}` })),
        })),
        next: rows.length > pageSize && last ? encodeCursor(last.key, last.message) : null,
        checks: settings[0]?.checks ?? ('off' as const),
        paused: settings[0]?.paused ?? false,
        shares: await sharesOf(tx),
        // Whoever wrote a reply hears of an error once it is confirmed, and not that one is looked at.
        quality: { ...figures, waiting: mine ? undefined : waiting },
        agent: mine ? null : await month('agent'),
        waiting: mine ? null : (await tx.query<{ count: Waiting }>(countWaiting, [actor])).rows[0].count,
      };
    },
    'review.view',
  );
}
type Waiting = Record<'open' | 'drawn' | 'answered', number>;
/** How many replies each list holds that waits for this supervisor. */
const countWaiting = `select json_build_object('drawn',count(*) filter (where ${isDrawn}),
    'open',count(*) filter (where exists (select 1 from reviews r where r.message_id=k.message_id and r.state='open')),
    'answered',count(*) filter (where exists (select 1 from reviews r where r.message_id=k.message_id and ${isAnswered('r')}))) count
  from message_checks k ${reachOf} where ${mayWait} and ${isTheirs('$1')}`;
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

type Rule = z.infer<typeof rule>;
/** The guide that counted when a reply left, with the rule that a decision cites. A confirmed error always says which. */
async function cited(tx: Transaction, sent: string, category: Category, wanted: Rule): Promise<Cited> {
  const { rows } = await tx.query<{ id: string; known: boolean }>(
    `select g.id,exists (select 1 from jsonb_array_elements(g.rules) r where r->>'id'=$2) known
     from quality_guides g where g.id=${guideAt('$1::timestamptz')}`,
    [sent, wanted ?? null],
  );
  const guide = rows[0];
  if (wanted && !guide?.known) throw new ClientError(404, 'missing', { subject: wanted });
  if ((guide && wanted === undefined) || (category === 'guide' && !wanted))
    throw new ClientError(400, 'guideChoose');
  return { guide: guide?.id ?? null, rule: wanted ?? null };
}
type Cited = { guide: string | null; rule: string | null };

const refuseOwn = ({ own }: { own: boolean }) => {
  if (own) throw new ClientError(403, 'ownReply');
};

export function actReview(actor: string, workspace: string, action: z.infer<typeof reviewAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      if (action.action === 'answer') return answer(tx, workspace, actor, action);
      await requireLead(tx, workspace, actor);
      if (action.action === 'decide' || action.action === 'uphold')
        return decide(tx, workspace, actor, {
          ...action,
          decision: action.action === 'uphold' ? 'upheld' : action.decision,
        });
      const { rows } = await tx.query<{
        conversation_id: string;
        staff_id: string | null;
        silent: boolean;
        sent: string;
        own: boolean;
        text: string;
      }>(
        `select k.conversation_id,k.staff_id,k.silent,k.sent_at::text sent,${isOwn('$2')} own,
           concat_ws(E'\\n',m.text,(select string_agg(t.text,E'\\n') from attachments a
             join transcripts t on (t.workspace_id,t.attachment_id)=(a.workspace_id,a.id) where a.message_id=m.id and t.confirmed_at is not null)) text
         from message_checks k join messages m on (m.workspace_id,m.id)=(k.workspace_id,k.message_id) ${reachOf}
         where k.message_id=$1 and ${inReach} for update of k`,
        [action.message, actor],
      );
      const reply = rows[0];
      if (!reply) throw new ClientError(404, 'missing', { subject: action.message });
      refuseOwn(reply);
      if (action.action === 'clear') {
        const cleared = await tx.query(
          `update message_checks k set cleared_by=$2,cleared_at=now(),cleared_reason=$3 where message_id=$1 and cleared_at is null
             and not exists (select 1 from reviews r where r.message_id=k.message_id and r.state<>'dismissed') returning message_id`,
          [action.message, actor, action.reason],
        );
        if (!cleared.rows.length) throw new ClientError(409, 'alreadySettled');
        await audit(tx, workspace, actor, 'review.cleared', action.message);
        return { id: action.message };
      }
      if (!reply.text.includes(action.excerpt)) throw new ClientError(400, 'notInReply');
      const rests = await cited(tx, reply.sent, action.category, action.rule);
      // Pressed again after an answer got lost, it is still one error.
      const { rows: known } = await tx.query(
        "select 1 from reviews where message_id=$1 and category=$2 and excerpt=$3 and state in ('accepted','amended')",
        [action.message, action.category, action.excerpt],
      );
      if (known.length) throw new ClientError(409, 'alreadySettled');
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
      await unclear(tx, action.message);
      await record(tx, workspace, id, actor, 'accepted', action.reason, action.correction, rests);
      await tell(tx, workspace, actor, { ...reply, message_id: action.message });
      await audit(tx, workspace, actor, 'review.reported', id, { after: { category: action.category } });
      return { id };
    },
    `review.${action.action}`,
  );
}

/** A reply is not right any more once an error in it is confirmed or looked at again. */
const unclear = (tx: Transaction, message: string) =>
  tx.query(
    `update message_checks set cleared_by=null,cleared_at=null,cleared_reason=null
     where message_id=$1 and cleared_at is not null`,
    [message],
  );

/** One step at a time for each reply. What was decided is read after this, so a second press sees the first. */
const takeReply = (tx: Transaction, review: string) =>
  tx.query(
    `select 1 from message_checks k where k.message_id=(select r.message_id from reviews r where r.id=$1) for update`,
    [review],
  );

const record = (
  tx: Transaction,
  workspace: string,
  review: string,
  actor: string,
  decision: string,
  why: string,
  text: string | null = null,
  { guide, rule }: Cited = { guide: null, rule: null },
) =>
  tx.query(
    `insert into review_decisions (workspace_id,review_id,decision,reason,correction,actor_id,guide_id,rule_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [workspace, review, decision, why, text, actor, guide, rule],
  );

/** What was still to be read about one reply says nothing once the decision behind it changed. */
const takeBack = (tx: Transaction, message: string, kind: 'correction' | 'correction-answer') =>
  tx.query('update notifications set read_at=now() where message_id=$1 and kind=$2 and read_at is null', [
    message,
    kind,
  ]);

async function decide(
  tx: Transaction,
  workspace: string,
  actor: string,
  {
    review,
    decision,
    reason: why,
    correction: text,
    rule: wanted,
  }: {
    review: string;
    decision: Exclude<Decision['decision'], 'answered'>;
    reason: string;
    correction?: string;
    rule?: Rule;
  },
) {
  await takeReply(tx, review);
  const { rows } = await tx.query<
    Found & { category: Category; sent: string; own: boolean; answered: boolean }
  >(
    `select r.id,r.state,r.category,r.message_id,r.conversation_id,r.needs_listening,r.silent and k.silent silent,k.staff_id,
       k.sent_at::text sent,${isOwn('$2')} own,${isAnswered('r')} answered
     from reviews r join message_checks k on (k.workspace_id,k.message_id)=(r.workspace_id,r.message_id) ${reachOf}
     where r.id=$1 and ${inReach} for update of r`,
    [review, actor],
  );
  const found = rows[0];
  if (!found) throw new ClientError(404, 'missing', { subject: review });
  refuseOwn(found);
  if (decision === 'upheld' ? !found.answered : (found.state === 'open') === (decision === 'reopened'))
    throw new ClientError(409, 'alreadySettled');
  const confirms = decision === 'accepted' || decision === 'amended';
  if (confirms && found.needs_listening) throw new ClientError(409, 'listenFirst');
  const rests = confirms ? await cited(tx, found.sent, found.category, wanted) : undefined;
  if (decision !== 'upheld')
    await tx.query(
      `update reviews set state=$2,correction=coalesce($3,correction),decided_by=$4,silent=$5,
         decided_at=case when $4::text is not null then now() end where id=$1`,
      [
        review,
        decision === 'reopened' ? 'open' : decision,
        text ?? null,
        decision === 'reopened' ? null : actor,
        // Once a person confirms it, a finding about a drawn reply is no trial any more.
        found.silent,
      ],
    );
  await record(tx, workspace, review, actor, decision, why, text, rests);
  if (confirms || decision === 'reopened') await unclear(tx, found.message_id);
  if (confirms) await tell(tx, workspace, actor, found);
  else {
    if (decision !== 'upheld') await takeBack(tx, found.message_id, 'correction');
    await takeBack(tx, found.message_id, 'correction-answer');
  }
  await audit(tx, workspace, actor, `review.${decision}`, review, {
    before: { state: found.state },
    after: { state: decision },
  });
  return { id: review };
}

/** One answer to each confirmation, from whoever wrote the reply. It goes to the person who decided. */
async function answer(
  tx: Transaction,
  workspace: string,
  actor: string,
  { review, reason: words }: Extract<z.infer<typeof reviewAction>, { action: 'answer' }>,
) {
  const { role } = await membership(tx, workspace, actor);
  if (!worksInbox(role)) throw new ClientError(403, 'denied');
  await takeReply(tx, review);
  const { rows } = await tx.query<{
    message_id: string;
    conversation_id: string;
    decided_by: string;
    done: boolean;
  }>(
    `select r.message_id,r.conversation_id,r.decided_by,exists (select 1 from review_decisions d where d.review_id=r.id
       and d.decision='answered' and d.decided_at>=r.decided_at) done
     from reviews r join message_checks k on (k.workspace_id,k.message_id)=(r.workspace_id,r.message_id)
     where r.id=$1 and k.staff_id=$2 and r.state in ('accepted','amended') and not r.silent for update of r`,
    [review, actor],
  );
  const found = rows[0];
  if (!found) throw new ClientError(404, 'missing', { subject: review });
  if (found.done) throw new ClientError(409, 'answeredAlready');
  await record(tx, workspace, review, actor, 'answered', words);
  const people = await inCharge(tx, found.conversation_id, [found.decided_by]);
  await notify(
    tx,
    workspace,
    people.filter((person) => person !== actor),
    'correction-answer',
    found.conversation_id,
    found.message_id,
  );
  await audit(tx, workspace, actor, 'review.answered', review);
  return { id: review };
}
