import type { Transaction } from '../db.ts';
import type { Language } from '../outreach-text.ts';
import type { AgentWords, Voice } from './greeting.ts';

/** The columns of a profile under the names that the screen and the server share. */
export const wordFields = {
  nameEn: 'name_en',
  nameAr: 'name_ar',
  roleEn: 'role_en',
  roleAr: 'role_ar',
  brandEn: 'brand_en',
  brandAr: 'brand_ar',
  greetingEn: 'greeting_en',
  greetingAr: 'greeting_ar',
  identityEn: 'identity_en',
  identityAr: 'identity_ar',
  language: 'language',
  dialect: 'dialect',
  tone: 'tone',
} as const satisfies Record<keyof AgentWords, string>;
export const wordColumns = Object.entries(wordFields)
  .map(([key, column]) => `p.${column} "${key}"`)
  .join(',');

/** The published profile that speaks on one number: its own, or else the one of the whole business. */
export const profileFor = async (tx: Transaction, channel: string | null) =>
  (
    await tx.query<AgentWords & { version: number }>(
      `select ${wordColumns},p.version from agent_profiles p where p.version is not null and p.retired_at is null
         and (p.channel_id is null or p.channel_id=$1) order by p.channel_id nulls last limit 1`,
      [channel],
    )
  ).rows[0];

/**
 * Whether this customer already met the agent, and whether a person has written to them. It reads what was sent, so
 * neither a hand-over nor a restart makes the agent introduce itself again.
 */
export const metIn = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<{ agent: boolean; person: boolean }>(
      `select coalesce(bool_or(introduces),false) agent,coalesce(bool_or(not automated),false) person from messages
       where conversation_id=$1 and direction='outgoing' and state is distinct from 'failed'`,
      [conversation],
    )
  ).rows[0];

export type Topic = {
  id: string;
  nameEn: string;
  nameAr: string;
  about: string;
  /** Who answers it: the agent, a team in this app, or someone the customer reaches through a link. */
  route: 'agent' | 'team' | 'link';
  team: string | null;
  link: string | null;
  /** What the business calls the assistant or team that answers it instead. */
  helperEn: string | null;
  helperAr: string | null;
  /** False for questions that are not about buying, such as homework. Their chats get no sales reminders. */
  sells: boolean;
};
export const topicFields = `t.id,t.name_en "nameEn",t.name_ar "nameAr",t.about,t.route,t.team_id team,t.link,
  t.helper_en "helperEn",t.helper_ar "helperAr",t.sells`;
/** A topic whose team is gone has nobody to go to, so it is left out until the business names someone else. */
export const topicsInUse = async (tx: Transaction) =>
  (
    await tx.query<Topic>(
      `select ${topicFields} from agent_topics t left join teams g on (g.workspace_id,g.id)=(t.workspace_id,t.team_id)
       where t.archived_at is null and g.archived_at is null order by t.created_at,t.id`,
    )
  ).rows;

/** What a published profile and the topics add to the instructions. The greeting itself never comes from the model. */
export function agentRules(voice: Voice | undefined, greets: boolean, topics: { answered_by?: string }[]) {
  const rules: string[] = [];
  if (voice)
    rules.push(
      greets
        ? 'The greeting that introduces you is put above your reply. Do not greet the customer and do not introduce yourself.'
        : 'The customer already knows who writes. Do not greet them again and do not introduce yourself.',
      'If the customer asks who is writing, or whether you are a person or a machine, answer with [[identity]] and nothing else about yourself. Never say or suggest that you are human.',
    );
  if (voice?.tone) rules.push(`Tone, in the words of the business: ${voice.tone}`);
  if (topics.length)
    rules.push('Set topic to the id of the topic that the last question is about, or to none.');
  if (topics.some((topic) => topic.answered_by))
    rules.push(
      'Do not answer a topic that has answered_by yourself. Say in one or two sentences that they help with it, and give the link of the topic when it has one.',
    );
  return rules.map((rule) => `\n- ${rule}`).join('');
}

export const helperOf = (topic: Topic, language: Language) =>
  language === 'ar' ? topic.helperAr : topic.helperEn;

/** The topics that a manager approved, each on a pass that still stands. */
export const approvedTopics = async (tx: Transaction) =>
  new Set(
    (
      await tx.query<{ id: string }>(
        'select id from agent_topics where approved_at is not null and passed_run is not null and archived_at is null',
      )
    ).rows.map(({ id }) => id),
  );
