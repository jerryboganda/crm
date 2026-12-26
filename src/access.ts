import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';
import type { Permission } from './permissions.ts';
import { isSuspended } from './suspension.ts';

export { can, type Permission } from './permissions.ts';

const workspaceFields =
  'w.id,w.name,w.locale,w.currency,w.time_zone,w.completion_stage,w.sender_name,w.accent,w.logo_id,w.fulfil_minutes,w.names_in_notices';
/** How far a member sees: their own chats, those of their teams, or the whole business. */
const scopeOf = (member: string) => `case when ${member}.role='agent' then 'own'
  when ${member}.role='manager' and ${member}.scope='teams' then 'teams' else 'all' end`;
export const memberFields = `${workspaceFields},m.role,m.deputy,m.permissions,${scopeOf('m')} scope`;
/** Businesses that let this operator in for a limited time. A person who also works there keeps their own role. */
export const supportedWorkspaces = `select ${workspaceFields},'support' role,false deputy,
    '{}'::text[] permissions,'all' scope from support_grants g join workspaces w on w.id=g.workspace_id
  where g.operator_id=$1 and g.approved_at is not null and g.ended_at is null and g.expires_at>now() and is_operator($1)
    and not exists (select 1 from memberships m where m.workspace_id=g.workspace_id and m.user_id=$1 and m.revoked_at is null)`;
/** Support looks at the inbox and changes nothing. Finance sees sales figures only. */
export const readsInbox = (role: Membership['role']) => role !== 'finance';
export const worksInbox = (role: Membership['role']) => role !== 'finance' && role !== 'support';

/** Supervises the whole business and not only a team, which everything that concerns all customers at once needs. */
export const leadsAll = ({ role, scope }: Pick<Membership, 'role' | 'scope'>) =>
  (role === 'owner' || role === 'manager') && scope === 'all';

export type Membership = {
  role: 'owner' | 'manager' | 'agent' | 'finance' | 'support';
  /** A second admin has the owner's role, and may not close the business or hand it over. */
  deputy: boolean;
  permissions: Permission[];
  /** What concerns the whole business, such as stock counts and ad spend, needs `all`. */
  scope: 'own' | 'teams' | 'all';
  completion_stage: 'Active' | 'Fulfilled';
  name: string;
  id: string;
  locale: 'en' | 'ar';
  currency: string;
  time_zone: string;
  sender_name: string | null;
  accent: string | null;
  logo_id: string | null;
  /** How long after a payment someone is told that nothing has been given yet. */
  fulfil_minutes: number;
  /** Whether a phone may show a customer's name and words. */
  names_in_notices: boolean;
};

/** The teams of one person. A team that is archived has nobody until it comes back. */
const teamsOf = (person: string) => `(select mine.team_id from team_members mine
    join teams on (teams.workspace_id,teams.id)=(mine.workspace_id,mine.team_id)
    where mine.user_id=${person} and teams.archived_at is null)`;
/** The team a chat lies in, as the reader should know it: a chat of an archived team lies in none. */
export const teamOf = (conversation: string) => `(select teams.id from teams
    where (teams.workspace_id,teams.id)=(${conversation}.workspace_id,${conversation}.team_id) and teams.archived_at is null)`;
const reader = { person: "current_setting('crm.actor',true)", scope: "current_setting('crm.scope',true)" };

const teamHas = (conversation: string, person: string) => `${conversation}.team_id in ${teamsOf(person)}`;
/** A chat outside every team belongs to the team of whoever holds it. */
const colleagueHas = (conversation: string, person: string) => `(${teamOf(conversation)} is null
    and ${conversation}.assignee in (select mate.user_id from team_members mate where mate.team_id in ${teamsOf(person)}))`;
/** The one rule for who may read a chat. A chat nobody owns is open to everyone who could take it. */
const readableBy = (conversation: string, { person, scope }: typeof reader) => `(${scope}='all'
  or ${conversation}.assignee=${person}
  or (${scope}='teams' and (${teamHas(conversation, person)} or ${colleagueHas(conversation, person)}))
  or (${conversation}.assignee is null and ${scope} in ('own','teams')
    and (${teamOf(conversation)} is null or ${teamHas(conversation, person)})))`;
/** Conversations the current member may read. `membership()` sets the scope, and without it only own work matches. */
export const inScope = (conversation: string) => readableBy(conversation, reader);
/** Whether the member in one row may read the chat in another. */
export const opensFor = (member: string, conversation: string) =>
  `(${member}.role<>'finance' and ${readableBy(conversation, { person: `${member}.user_id`, scope: `(${scopeOf(member)})` })})`;
/** The teams whose chats a member may be given, as ids. Null for somebody who opens every chat. */
export const givenIn = (member: string) =>
  `case when ${scopeOf(member)}='all' then null else array(${teamsOf(`${member}.user_id`)}) end`;
/** Whether a chat of this team, or of none, may be given to a member. Whoever holds a chat opens it, wherever it lies. */
export const mayHold = (member: string, team: string) =>
  `(${team} is null or ${scopeOf(member)}='all' or ${team} in ${teamsOf(`${member}.user_id`)})`;
/**
 * Payments that somebody who may verify them can reach. An agent with that right sees them all, as finance does, and
 * still opens only their own chats. A team's supervisor stays with the team.
 */
export const inMoneyScope = (conversation: string) => `(${reader.scope}='own' or ${inScope(conversation)})`;
/** The staff this person works with: everyone, or for a team's supervisor the people of their own teams. */
export const isColleague = (
  member: string,
) => `(${reader.scope}<>'teams' or ${member}.user_id=${reader.person}
  or ${member}.user_id in (select mate.user_id from team_members mate where mate.team_id in ${teamsOf(reader.person)}))`;
/** The same for teams. */
export const isOwnTeam = (team: string) =>
  `(${reader.scope}<>'teams' or ${team}.id in ${teamsOf(reader.person)})`;

/** `hold` keeps the membership as it is until the transaction ends, which anything that writes needs. */
export async function membership(tx: Transaction, workspace: string, actor: string, hold = true) {
  const kept = (table: string) => (hold ? `for share of ${table}` : '');
  const row = (
    await tx.query<Membership>(
      `select ${memberFields},set_config('crm.scope',${scopeOf('m')},true)
      from memberships m join workspaces w on w.id=m.workspace_id
    where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null ${kept('m')}`,
      [workspace, actor],
    )
  ).rows[0];
  if (row) {
    // Checked here because everything that a member reads or changes comes through this door.
    if (await isSuspended(tx, workspace)) throw new ClientError(403, 'suspended');
    return row;
  }
  const visit = (
    await tx.query<Membership>(`${supportedWorkspaces} and g.workspace_id=$2 ${kept('g')}`, [
      actor,
      workspace,
    ])
  ).rows[0];
  if (!visit) throw new ClientError(403, 'denied');
  await tx.query("select set_config('crm.scope','all',true)");
  return visit;
}

/** An owner or a manager. One team's manager may look, but a rule for the whole business reaches every team's customers. */
export async function requireLead(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
  return { member, mayEdit: leadsAll(member) };
}

export const nameOf = async (tx: Transaction, member: string) =>
  (await tx.query<{ name: string }>('select name from memberships where user_id=$1', [member])).rows[0]?.name;

/**
 * Why this person cannot open a chat. If it left the shared queue they work from, they hear who has it. One that was
 * somebody's from the start was never in that queue, so nothing is said about it. A subject means the attempt is
 * logged, except in the first minutes after the chat was taken, when a screen drawn earlier explains it.
 */
export async function outOfReach(
  tx: Transaction,
  id: string,
  table: 'conversations' | 'comment_threads' = 'conversations',
): Promise<{ owner?: string; subject?: string }> {
  const taken = table === 'conversations' ? 'c.assigned_at' : 'c.by_hand_at';
  const { rows } = await tx.query<{ assignee: string; recent: boolean }>(
    `select c.assignee,${taken}>now()-interval '15 minutes' recent from ${table} c
     where id=$1 and current_setting('crm.scope',true) in ('own','teams') and c.assignee is not null
       and ${taken} is not null and (${teamOf('c')} is null or ${teamHas('c', reader.person)})`,
    [id],
  );
  if (!rows[0]) return { subject: id };
  return { owner: await nameOf(tx, rows[0].assignee), ...(!rows[0].recent && { subject: id }) };
}

/**
 * Locks a chat for this person and says who has it now. Whoever comes second hears who was first. Requires
 * `membership()` earlier in the same transaction, which sets the readable scope. The lock leaves room for a notice
 * about the chat, which a payment writes while it holds the deal that a reply may ask for next.
 */
export async function requireConversation(tx: Transaction, id: string) {
  const { rows } = await tx.query<{ assignee: string | null; closed: boolean }>(
    `select c.assignee,c.resolved_at is not null closed from conversations c
     where id=$1 and ${inScope('c')} for no key update`,
    [id],
  );
  if (rows[0]) return rows[0];
  const why = await outOfReach(tx, id);
  throw why.owner ? new ClientError(409, 'alreadyTaken', why) : new ClientError(404, 'missing', why);
}

/** Requires a chat whose customer this person may write to. A colleague's chat has to be taken over first. */
export async function requireOwnChat(tx: Transaction, id: string, actor: string) {
  const chat = await requireConversation(tx, id);
  if (chat.assignee && chat.assignee !== actor)
    throw new ClientError(409, 'ownedByOther', { owner: await nameOf(tx, chat.assignee) });
  return chat;
}

/** Makes two copies of one request go one after the other, so the second finds what the first did. */
export const inTurn = (tx: Transaction, request: string) =>
  tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [request]);

/** Writes at most one row an hour for the same person and subject, so a page that refreshes does not bury the log. */
export async function auditOnce(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: string,
  subject: string,
) {
  const fresh = async () =>
    !(
      await tx.query(
        `select 1 from tenant_audit where workspace_id=$1 and actor=$2 and action=$3 and subject=$4
          and occurred_at>now()-interval '1 hour' limit 1`,
        [workspace, actor, action, subject],
      )
    ).rows.length;
  if (!(await fresh())) return;
  // A screen asks for several things at once, so the first request writes and the others find its row.
  await inTurn(tx, [workspace, actor, action, subject].join(' '));
  if (await fresh()) await audit(tx, workspace, actor, action, subject);
}

/** What changed and why. Figures and states only: customer details and secrets never go in the log. */
export type AuditDetail = {
  before?: Record<string, string | number | boolean | null>;
  after?: Record<string, string | number | boolean | null>;
  reason?: string;
  /** The private note that says why in a person's own words. */
  note?: string;
};

export async function audit(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: string,
  subject: string,
  detail: AuditDetail | null = null,
) {
  await tx.query(
    'insert into tenant_audit (workspace_id,id,actor,action,subject,detail) values ($1,$2,$3,$4,$5,$6)',
    [workspace, crypto.randomUUID(), actor, action, subject, detail],
  );
}

/** One act that changed many records, with a line for each. */
export const auditAll = (
  tx: Transaction,
  workspace: string,
  actor: string,
  action: string,
  lines: { subject: string; detail: AuditDetail }[],
) =>
  tx.query(
    `insert into tenant_audit (workspace_id,id,actor,action,subject,detail)
     select $1,gen_random_uuid(),$2,$3,l.subject,l.detail from jsonb_to_recordset($4::jsonb) l(subject text,detail jsonb)`,
    [workspace, actor, action, JSON.stringify(lines)],
  );
