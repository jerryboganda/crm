import { z } from 'zod';
import { audit, requireLead } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { type Topic, topicFields } from './agent.ts';
import { namesIn } from './drafts.ts';
import { agentMode, featureRow, featureUsability } from './features.ts';
import { faultIn } from './greeting.ts';
import { holdBack, type Mode } from './mode.ts';
import { redact } from './text.ts';
import {
  changedSince,
  holdTopics,
  modelOf,
  stopWithoutTopics,
  type Versions,
  versionsNow,
} from './versions.ts';

const word = (most: number) => z.string().trim().min(1).max(most);
const named = {
  action: z.literal('topic'),
  /** Left out for a new topic. */
  id: uuid.optional(),
  nameEn: word(60),
  nameAr: word(60),
  about: word(300),
  sells: z.boolean().default(true),
};
/** The assistant or team that answers instead, under the name that customers know it by. */
const helper = { helperEn: word(60), helperAr: word(60) };
const topic = z.discriminatedUnion('route', [
  z.object({ ...named, route: z.literal('agent') }).strict(),
  z.object({ ...named, ...helper, route: z.literal('team'), team: uuid }).strict(),
  z
    .object({
      ...named,
      ...helper,
      route: z.literal('link'),
      link: z.httpUrl().max(500).startsWith('https://'),
    })
    .strict(),
]);
export const topicAction = z.discriminatedUnion('action', [
  topic,
  z.object({ action: z.literal('archive'), id: uuid }).strict(),
  z.object({ action: z.literal('approve'), id: uuid }).strict(),
  z.object({ action: z.literal('withdraw'), id: uuid }).strict(),
  z.discriminatedUnion('right', [
    z.object({ action: z.literal('judge'), draft: uuid, right: z.literal(true) }).strict(),
    z.object({ action: z.literal('judge'), draft: uuid, right: z.literal(false), note: word(300) }).strict(),
  ]),
  z.object({ action: z.literal('mode'), mode: z.enum(['off', 'drafts', 'automatic']) }).strict(),
]);
type TopicAction = z.infer<typeof topicAction>;

/** How many examples a manager has to find right before the agent may answer a topic alone. */
export const enoughExamples = 5;
const mostTopics = 30;

export type AgentTopic = Topic & {
  /** The team has been closed since, so nobody would get these chats. */
  teamGone: boolean;
  /** The test set found the answers to this topic good enough. */
  tested: boolean;
  approvedAt: string | null;
  approvedBy: string | null;
  right: number;
  wrong: number;
  examples: number;
};
export type AgentTopics = {
  mayEdit: boolean;
  mode: Mode;
  /** Only what can really be chosen now. Automatic joins the list once a topic has earned it. */
  modes: Mode[];
  connected: boolean;
  paused: boolean;
  topics: AgentTopic[];
  teams: { id: string; name: string }[];
};
export type TopicExample = {
  id: string;
  at: string;
  language: 'en' | 'ar';
  asked: string;
  reply: string;
  judged: 'right' | 'wrong' | null;
  note: string | null;
};
export type TopicExamples = {
  /** How many of them have to be right before the topic can be approved. */
  enough: number;
  examples: TopicExample[];
};

/** Staff may get suggestions from another model, and those are no examples of what the agent would write. */
const byAgentModel = `(d.made_with is null or d.made_with=${modelOf("'agent_reply'")})`;

const readTopics = async (tx: Transaction) =>
  (
    await tx.query<AgentTopic>(
      `select ${topicFields},g.archived_at is not null "teamGone",t.passed_at is not null tested,
         t.approved_at "approvedAt",m.name "approvedBy",e.*
       from agent_topics t left join teams g on (g.workspace_id,g.id)=(t.workspace_id,t.team_id)
         left join memberships m on (m.workspace_id,m.user_id)=(t.workspace_id,t.approved_by)
         cross join lateral (select count(*) filter (where d.judged='right')::int "right",
             count(*) filter (where d.judged='wrong')::int wrong,count(*)::int examples from ai_drafts d
           where (d.workspace_id,d.topic_id)=(t.workspace_id,t.id) and d.created_at>=t.changed_at and d.text<>'' and ${byAgentModel}) e
       where t.archived_at is null order by t.created_at,t.id`,
    )
  ).rows;

/** The topics whose pass was made with what the business has now. The others wait for a new test. */
async function currentPasses(tx: Transaction, onlyApproved = false) {
  const { rows } = await tx.query<{ id: string; versions: Versions }>(
    `select t.id,r.versions from agent_topics t join agent_test_runs r on (r.workspace_id,r.id)=(t.workspace_id,t.passed_run)
     where r.passed and t.archived_at is null and (t.approved_at is not null or not $1::boolean)`,
    [onlyApproved],
  );
  if (!rows.length) return new Set<string>();
  const now = await versionsNow(tx);
  return new Set(rows.flatMap(({ id, versions }) => (changedSince(versions, now).length ? [] : id)));
}
/** Why the agent may not be switched to automatic yet, or null. It needs a profile, and a topic that passed and was approved. */
async function notReady(tx: Transaction) {
  const { rows } = await tx.query<{ approved: boolean; profile: boolean }>(
    `select exists (select 1 from agent_topics where approved_at is not null and archived_at is null) approved,
       exists (select 1 from agent_profiles where channel_id is null and version is not null and retired_at is null) profile`,
  );
  if (!rows[0].approved || !rows[0].profile) return 'agentNotReady';
  return (await currentPasses(tx, true)).size ? null : 'agentTestDue';
}
/** Whether the pool behind the agent reply feature can reach a model now, whatever the on/off switch says. */
const isConnected = async (tx: Transaction) => {
  const row = await featureRow(tx, 'agent_reply');
  if (row.source === 'provision')
    return (
      (await tx.query("select 1 from ai_services where purpose='text' and removed_at is null")).rows.length >
      0
    );
  return (
    (
      await tx.query(
        `select 1 from linked_accounts a join linked_account_models m
         on (m.workspace_id,m.account_id)=(a.workspace_id,a.id)
       where a.provider=$1 and a.status='active' and a.paused_at is null and a.secret is not null and m.model_id=$2`,
        [row.source, row.model_id],
      )
    ).rows.length > 0
  );
};

const poolPaused = async (tx: Transaction) => {
  const row = await featureRow(tx, 'agent_reply');
  if (row.source === 'provision')
    return !!(await tx.query<{ paused_at: Date | null }>('select paused_at from ai_settings')).rows[0]
      ?.paused_at;
  return (await featureUsability(tx, { ...row, enabled: true })).reason === 'aiPaused';
};

async function read(tx: Transaction): Promise<Omit<AgentTopics, 'mayEdit'>> {
  const { rows: teams } = await tx.query<{ id: string; name: string }>(
    'select id,name from teams where archived_at is null order by lower(name),id',
  );
  return {
    mode: await agentMode(tx),
    modes: ['off', 'drafts', ...((await notReady(tx)) ? [] : (['automatic'] as const))],
    connected: await isConnected(tx),
    paused: await poolPaused(tx),
    topics: await readTopics(tx),
    teams,
  };
}

async function switchTo(tx: Transaction, workspace: string, actor: string, mode: Mode) {
  const before = await agentMode(tx);
  if (mode !== 'off') {
    if (!(await isConnected(tx))) throw new ClientError(409, 'aiNotConnected');
    if (await poolPaused(tx)) throw new ClientError(409, 'aiPaused');
    // Prices, policies and links that were offered from outside are read by the client before anything answers alone.
    if (mode === 'automatic' && before !== 'automatic') {
      const { rows } = await tx.query(
        'select 1 from template_offers where reviewed_at is null and dismissed_at is null limit 1',
      );
      if (rows.length) throw new ClientError(409, 'templateReview');
    }
    const missing = mode === 'automatic' && before !== 'automatic' && (await notReady(tx));
    if (missing) throw new ClientError(409, missing);
  }
  const { enabled } = await featureRow(tx, 'agent_reply');
  // While its service is out of order the agent looks off already. Off has to hold once that works again.
  if (mode === before && enabled === (mode !== 'off')) return;
  // The mirror columns follow the agent reply row; the feature row itself is written below.
  await tx.query("select set_config('crm.skip_feature_sync','1',true)");
  await tx.query('update ai_settings set drafts=$1,automatic=$2,updated_at=now()', [
    mode !== 'off',
    mode === 'automatic',
  ]);
  await tx.query("select set_config('crm.skip_feature_sync','0',true)");
  // Off means that staff get no suggestions either, as the page says. What was chosen row by row stays between the other two.
  const switches = enabled !== (mode !== 'off');
  await tx.query(
    `insert into ai_feature_settings (workspace_id,feature,enabled,source,model_id)
       select $1,feature,$2,'provision',null from unnest($3::text[]) feature
     on conflict (workspace_id,feature) do update set enabled=excluded.enabled,updated_at=now()`,
    [workspace, mode !== 'off', switches ? ['agent_reply', 'draft_reply', 'draft_comment'] : ['agent_reply']],
  );
  if (mode !== 'automatic') await holdBack(tx);
  await audit(tx, workspace, actor, 'agent.mode', workspace, { before: { mode: before }, after: { mode } });
}

async function saveTopic(
  tx: Transaction,
  workspace: string,
  actor: string,
  given: z.infer<typeof topic>,
  known: AgentTopic[],
) {
  const old = known.find(({ id }) => id === given.id);
  if (given.id && !old) throw new ClientError(404, 'missing', { subject: given.id });
  if (!old && known.length >= mostTopics) throw new ClientError(409, 'topicLimit');
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (
    known.some(
      (one) => one.id !== old?.id && (same(one.nameEn, given.nameEn) || same(one.nameAr, given.nameAr)),
    )
  )
    throw new ClientError(409, 'topicNameTaken');
  const helped = given.route === 'agent' ? null : given;
  // Customers read the name of whoever answers instead, so it follows the rules for the agent's own name.
  if (
    helped &&
    faultIn({ ...noWords, nameEn: helped.helperEn, nameAr: helped.helperAr })?.code === 'agentLabels'
  )
    throw new ClientError(409, 'agentLabels');
  const team = given.route === 'team' ? given.team : null;
  if (team) {
    const { rows } = await tx.query('select 1 from teams where id=$1 and archived_at is null for share', [
      team,
    ]);
    if (!rows.length) throw new ClientError(404, 'missing', { subject: team });
  }
  const id = old?.id ?? crypto.randomUUID();
  const values = [
    given.nameEn,
    given.nameAr,
    given.about,
    given.route,
    team,
    given.route === 'link' ? given.link : null,
    helped?.helperEn ?? null,
    helped?.helperAr ?? null,
    given.sells,
  ];
  await tx.query(
    old
      ? `update agent_topics set name_en=$2,name_ar=$3,about=$4,route=$5,team_id=$6,link=$7,helper_en=$8,helper_ar=$9,sells=$10
         where id=$1`
      : `insert into agent_topics (workspace_id,id,name_en,name_ar,about,route,team_id,link,helper_en,helper_ar,sells)
         values ($11,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id, ...values, ...(old ? [] : [workspace])],
  );
  if (old?.approvedAt) await stopWithoutTopics(tx);
  await audit(tx, workspace, actor, old ? 'agent.topic.changed' : 'agent.topic.added', id, {
    ...(old && { before: { name: old.nameEn, about: old.about, route: old.route } }),
    after: { name: given.nameEn, about: given.about, route: given.route },
  });
}
const noWords = {
  ...{ nameEn: '', nameAr: '', roleEn: '', roleAr: '', brandEn: '', brandAr: '' },
  ...{ greetingEn: '', greetingAr: '', identityEn: '', identityAr: '', tone: '' },
  language: null,
  dialect: 'standard' as const,
};

async function judge(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: Extract<TopicAction, { action: 'judge' }>,
) {
  const verdict = action.right ? 'right' : 'wrong';
  const { rows } = await tx.query(
    `update ai_drafts set judged=$2,judged_note=$3,judged_by=$4,judged_at=now()
     where id=$1 and topic_id is not null and text<>'' returning id`,
    [action.draft, verdict, action.right ? null : action.note, actor],
  );
  if (!rows.length) throw new ClientError(404, 'missing', { subject: action.draft });
  await audit(tx, workspace, actor, 'agent.judged', action.draft, { after: { verdict } });
}

async function change(tx: Transaction, workspace: string, actor: string, action: TopicAction) {
  // An approval and a change to what was approved must not pass each other.
  await holdTopics(tx, workspace);
  if (action.action === 'mode') return switchTo(tx, workspace, actor, action.mode);
  if (action.action === 'judge') return judge(tx, workspace, actor, action);
  const known = await readTopics(tx);
  if (action.action === 'topic') return saveTopic(tx, workspace, actor, action, known);
  const one = known.find(({ id }) => id === action.id);
  if (!one) throw new ClientError(404, 'missing', { subject: action.id });
  if (action.action === 'approve') {
    if (one.approvedAt) return;
    if (!one.tested) throw new ClientError(409, 'topicUntested');
    if (!(await currentPasses(tx)).has(one.id)) throw new ClientError(409, 'agentTestDue');
    if (one.right < enoughExamples) throw new ClientError(409, 'topicUnread');
    await tx.query('update agent_topics set approved_by=$2,approved_at=now() where id=$1', [one.id, actor]);
    return audit(tx, workspace, actor, 'agent.topic.approved', one.id, {
      after: { right: one.right, wrong: one.wrong },
    });
  }
  const archived = action.action === 'archive';
  if (!archived && !one.approvedAt) return;
  await tx.query(
    `update agent_topics set approved_by=null,approved_at=null,archived_at=case when $2::boolean then now() end where id=$1`,
    [one.id, archived],
  );
  if (one.approvedAt) await stopWithoutTopics(tx);
  await audit(tx, workspace, actor, archived ? 'agent.topic.archived' : 'agent.topic.withdrawn', one.id);
}

/** Reads how much the agent does alone and what about, after making one change when there is one to make. */
export function agentTopics(actor: string, workspace: string, action?: TopicAction) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<AgentTopics> => {
      const { mayEdit } = await requireLead(tx, workspace, actor);
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await change(tx, workspace, actor, action);
      }
      return { mayEdit, ...(await read(tx)) };
    },
    action ? `agent.${action.action}` : 'agent.view',
  );
}

const shown = 40;
/**
 * Real suggestions about one topic, newest first, without what points to a person. They come from every team's chats,
 * so only someone who leads them all reads them.
 */
export function readExamples(actor: string, workspace: string, topicId: string) {
  uuid.parse(workspace);
  uuid.parse(topicId);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<TopicExamples> => {
      if (!(await requireLead(tx, workspace, actor)).mayEdit) throw new ClientError(403, 'denied');
      const known = await tx.query('select 1 from agent_topics where id=$1 and archived_at is null', [
        topicId,
      ]);
      if (!known.rows.length) throw new ClientError(404, 'missing', { subject: topicId });
      const { rows } = await tx.query<TopicExample & { conversation: string }>(
        `select d.id,d.created_at at,d.language,d.text reply,d.judged,d.judged_note note,d.conversation_id conversation,
           coalesce((select concat_ws(E'\\n',nullif(m.text,''),(select string_agg(s.text,E'\\n' order by a.created_at,a.id)
               from attachments a join transcripts s on (s.workspace_id,s.attachment_id)=(a.workspace_id,a.id)
               where a.message_id=m.id and s.text is not null))
             from messages m where m.conversation_id=d.conversation_id and m.direction='incoming'
               and m.created_at<=d.created_at order by m.created_at desc,m.arrival desc limit 1),'') asked
         from ai_drafts d join agent_topics t on (t.workspace_id,t.id)=(d.workspace_id,d.topic_id)
         where t.id=$1 and d.created_at>=t.changed_at and d.text<>'' and ${byAgentModel} order by d.created_at desc,d.id limit ${shown}`,
        [topicId],
      );
      const examples: TopicExample[] = [];
      for (const { conversation, asked, reply, ...example } of rows) {
        const names = await namesIn(tx, conversation);
        examples.push({ ...example, asked: redact(asked, names), reply: redact(reply, names) });
      }
      return { enough: enoughExamples, examples };
    },
    'agent.examples',
  );
}
