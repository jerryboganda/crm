import { z } from 'zod';
import { audit, requireLead } from '../access.ts';
import { SiteUnavailable } from '../connector.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { limit } from '../limits.ts';
import { publicOffers } from '../offers.ts';
import { topicsInUse, wordColumns, wordFields } from './agent.ts';
import { compose, type Draft, type DraftSource, type Facts } from './drafts.ts';
import { featureRow, featureUsability } from './features.ts';
import { settingsOf } from './gateway.ts';
import { type AgentWords, dialects, faultIn, finished, greet, identify, voiceIn } from './greeting.ts';
import { lookUp } from './lookup.ts';
import { endPasses } from './versions.ts';

const line = (most: number) =>
  z
    .string()
    .trim()
    .max(most)
    .refine((text) => !/[\u0000-\u0009\u000b-\u001f\u007f]/u.test(text));
const words = z
  .object({
    nameEn: line(60),
    nameAr: line(60),
    roleEn: line(80),
    roleAr: line(80),
    brandEn: line(80),
    brandAr: line(80),
    greetingEn: line(400),
    greetingAr: line(400),
    identityEn: line(300),
    identityAr: line(300),
    language: z.enum(['en', 'ar']).nullable(),
    dialect: z.enum(dialects),
    tone: line(500),
  })
  .strict() satisfies z.ZodType<AgentWords>;
/** Null speaks for the whole business, and a number can speak for itself. */
const channel = uuid.nullable();
/** The last change that the screen showed, so nobody overwrites the words of a colleague unseen. */
const seen = z.iso.datetime().nullable();
export const profileAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), channel, seen, words }).strict(),
  z.object({ action: z.literal('publish'), channel, seen, words }).strict(),
  z.object({ action: z.literal('restore'), channel, version: z.number().int().positive() }).strict(),
  z.object({ action: z.literal('discard'), channel }).strict(),
  z.object({ action: z.literal('remove'), channel: uuid }).strict(),
  z
    .object({
      action: z.literal('try'),
      words,
      language: z.enum(['en', 'ar']),
      question: z.string().trim().min(1).max(500).optional(),
    })
    .strict(),
]);
type ProfileAction = z.infer<typeof profileAction>;
type Change = Exclude<ProfileAction, { action: 'try' }>;

export type ProfileVersion = AgentWords & {
  version: number;
  current: boolean;
  publishedAt: string;
  publishedBy: string;
  restoredFrom: number | null;
};
export type ProfileScope = {
  channel: string | null;
  /** When anything about it last changed. */
  changedAt: string | null;
  draft: (AgentWords & { savedAt: string; savedBy: string }) | null;
  /** Newest first. A number that went back to the profile of the business has none that is current. */
  versions: ProfileVersion[];
};
export type AgentProfile = {
  mayEdit: boolean;
  /** Whether a service for replies is connected, which a question needs and a greeting does not. */
  connected: boolean;
  numbers: { id: string; name: string }[];
  scopes: ProfileScope[];
  /** What a business that has written nothing yet starts from. It holds no name for the agent. */
  start: Pick<AgentWords, 'brandEn' | 'brandAr' | 'dialect'>;
};
/** What a customer would read. Nothing of it is sent or kept. */
export type Trial = {
  greeting: string;
  identity: string;
  reply: string | null;
  help: string | null;
  sources: DraftSource[];
  /** The picture that would go with it. */
  image: Draft['image'];
};

type Row = AgentWords & {
  channel: string | null;
  version: number | null;
  saved_at: Date;
  saved_by: string;
  published_at: Date | null;
  published_by: string | null;
  restored_from: number | null;
  retired_at: Date | null;
};
const rowsOf = async (tx: Transaction) =>
  (
    await tx.query<Row>(
      `select ${wordColumns},p.channel_id channel,p.version,p.saved_at,s.name saved_by,p.published_at,b.name published_by,
         p.restored_from,p.retired_at
       from agent_profiles p join memberships s on (s.workspace_id,s.user_id)=(p.workspace_id,p.saved_by)
         left join memberships b on (b.workspace_id,b.user_id)=(p.workspace_id,p.published_by)
       order by p.version desc nulls first`,
    )
  ).rows;

const wordsOf = (row: AgentWords) =>
  Object.fromEntries(Object.keys(wordFields).map((key) => [key, row[key as keyof AgentWords]])) as AgentWords;
const sameWords = (one: AgentWords | null | undefined, other: AgentWords) =>
  !!one && JSON.stringify(wordsOf(one)) === JSON.stringify(wordsOf(other));

function scopeOf(rows: Row[], id: string | null): ProfileScope {
  const own = rows.filter((row) => row.channel === id);
  const draft = own.find(({ version }) => version === null);
  return {
    channel: id,
    changedAt: own.length ? (own[0].retired_at ?? own[0].saved_at).toISOString() : null,
    draft: draft
      ? { ...wordsOf(draft), savedAt: draft.saved_at.toISOString(), savedBy: draft.saved_by }
      : null,
    versions: own
      .filter(({ version }) => version !== null)
      .map((row) => ({
        ...wordsOf(row),
        version: row.version!,
        current: !row.retired_at,
        publishedAt: row.published_at!.toISOString(),
        publishedBy: row.published_by!,
        restoredFrom: row.restored_from,
      })),
  };
}

const connected = async (tx: Transaction) =>
  (await featureUsability(tx, await featureRow(tx, 'profile_trial'))).usable;

async function read(
  tx: Transaction,
  { sender_name, name }: { sender_name: string | null; name: string },
): Promise<Omit<AgentProfile, 'mayEdit'>> {
  const rows = await rowsOf(tx);
  const { rows: numbers } = await tx.query<{ id: string; name: string }>(
    "select id,name from channels where kind='whatsapp' and archived_at is null order by lower(name),id",
  );
  const brand = (sender_name || name).slice(0, 80);
  return {
    connected: await connected(tx),
    numbers,
    scopes: [
      scopeOf(rows, null),
      ...numbers
        .filter(({ id }) => rows.some((row) => row.channel === id))
        .map(({ id }) => scopeOf(rows, id)),
    ],
    start: { brandEn: brand, brandAr: brand, dialect: (await settingsOf(tx))?.arabic ?? 'standard' },
  };
}

const columns = Object.values(wordFields).join(',');
const slots = Object.keys(wordFields).map((_, index) => `$${index + 5}`);
const insert = (
  tx: Transaction,
  workspace: string,
  actor: string,
  channel: string | null,
  values: AgentWords,
  as: { version: number; restored?: number } | null,
) =>
  tx.query(
    `insert into agent_profiles (workspace_id,id,channel_id,saved_by,${columns},version,restored_from,published_by,published_at)
     values ($1,$2,$3,$4,${slots},$18,$19,case when $18::integer is not null then $4 end,
       case when $18::integer is not null then clock_timestamp() end)`,
    [
      workspace,
      crypto.randomUUID(),
      channel,
      actor,
      ...Object.keys(wordFields).map((key) => values[key as keyof AgentWords]),
      as?.version ?? null,
      as?.restored ?? null,
    ],
  );

const retire = (tx: Transaction, channel: string | null) =>
  tx.query(
    `update agent_profiles set retired_at=clock_timestamp() where channel_id is not distinct from $1::uuid
       and version is not null and retired_at is null returning id`,
    [channel],
  );
const dropDraft = (tx: Transaction, channel: string | null) =>
  tx.query(
    'delete from agent_profiles where channel_id is not distinct from $1::uuid and version is null returning id',
    [channel],
  );

function check(values: AgentWords) {
  if (!finished(values)) throw new ClientError(409, 'agentUnfinished');
  const fault = faultIn(values);
  if (fault) throw new ClientError(409, fault.code);
}

async function change(tx: Transaction, workspace: string, actor: string, action: Change) {
  // One change at a time, so two owners who publish together get two versions.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,130130))', [workspace]);
  const { channel } = action;
  if (channel) {
    const { rows } = await tx.query("select 1 from channels where id=$1 and kind='whatsapp'", [channel]);
    if (!rows.length) throw new ClientError(404, 'missing', { subject: channel });
  }
  const subject = channel ?? workspace;
  const { draft, versions, changedAt } = scopeOf(await rowsOf(tx), channel);
  const current = versions.find((one) => one.current);
  // The same press can arrive twice, and then what it asked for is already there.
  if (action.action === 'save' && sameWords(draft, action.words)) return;
  if (action.action === 'publish' && !draft && sameWords(current, action.words)) return;
  if (action.action === 'restore' && current?.version === action.version) return;
  if ('seen' in action && changedAt !== action.seen) throw new ClientError(409, 'agentMoved');
  if (action.action === 'discard') {
    if (!draft) return;
    await dropDraft(tx, channel);
    return audit(tx, workspace, actor, 'agent.discarded', subject);
  }
  if (action.action === 'remove') {
    await dropDraft(tx, channel);
    if (!(await retire(tx, channel)).rows.length) return;
    await endPasses(tx, workspace);
    await audit(tx, workspace, actor, 'agent.removed', subject);
    return;
  }
  if (action.action === 'save') {
    await dropDraft(tx, channel);
    await insert(tx, workspace, actor, channel, action.words, null);
    return audit(tx, workspace, actor, 'agent.saved', subject);
  }
  const old =
    action.action === 'restore' ? versions.find(({ version }) => version === action.version) : undefined;
  if (action.action === 'restore' && !old) throw new ClientError(404, 'missing');
  const values = action.action === 'publish' ? action.words : wordsOf(old!);
  check(values);
  const version = (versions[0]?.version ?? 0) + 1;
  await dropDraft(tx, channel);
  await retire(tx, channel);
  await insert(tx, workspace, actor, channel, values, { version, restored: old?.version });
  await endPasses(tx, workspace);
  await audit(tx, workspace, actor, old ? 'agent.restored' : 'agent.published', subject, {
    before: { version: current?.version ?? null },
    after: { version, ...(old && { restored: old.version }) },
  });
}

/** Answers as the agent would with these words, from the same sources and under the same rules as a real reply. */
async function tryOut(
  actor: string,
  workspace: string,
  { words: values, language, question }: Extract<ProfileAction, { action: 'try' }>,
): Promise<Trial> {
  const facts = await scoped(
    actor,
    workspace,
    async (tx): Promise<Facts> => {
      const member = await requireLead(tx, workspace, actor);
      if (member.member.role !== 'owner') throw new ClientError(403, 'denied');
      check(values);
      if (question && !(await connected(tx))) throw new ClientError(409, 'aiNotConnected');
      return {
        business: values.brandEn,
        zone: member.member.time_zone,
        customer: '',
        staff: [],
        lines: [{ from: 'customer', text: question ?? '' }],
        ...(question ? await lookUp(tx, language) : { answers: [] }),
        quotes: [],
        arabic: values.dialect,
        language,
        voice: voiceIn(values, language),
        greets: true,
        topics: question ? await topicsInUse(tx) : [],
      };
    },
    'agent.try',
  );
  const said = { greeting: greet(facts.voice!, ''), identity: identify(facts.voice!) };
  if (!question) return { ...said, reply: null, help: null, sources: [], image: null };
  await limit('draft', actor);
  const offers = await publicOffers(actor, workspace).catch((error) => {
    if (error instanceof SiteUnavailable) return null;
    throw error;
  });
  const { text, help, sources, image } = await compose(
    workspace,
    { operation: 'preview', feature: 'profile_trial' },
    facts,
    offers,
  );
  return { ...said, reply: text || null, help, sources, image };
}

/** Reads what the agent is called and how it speaks, after making one change when there is one to make. */
export async function agentProfile(
  actor: string,
  workspace: string,
  action?: ProfileAction,
): Promise<AgentProfile | Trial> {
  uuid.parse(workspace);
  if (action?.action === 'try') return tryOut(actor, workspace, action);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<AgentProfile> => {
      const { member } = await requireLead(tx, workspace, actor);
      const mayEdit = member.role === 'owner';
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await change(tx, workspace, actor, action);
      }
      return { mayEdit, ...(await read(tx, member)) };
    },
    action ? `agent.${action.action}` : 'agent.view',
  );
}
