import { z } from 'zod';
import { audit, inTurn, membership } from './access.ts';
import { endShifts } from './attendance.ts';
import { scoped, type Transaction } from './db.ts';
import { closeFiles } from './exports.ts';
import { ClientError, uuid } from './http.ts';
import { syncChatwootTeams } from './integrations.ts';
import { handOver, type Held, planFields } from './outreach-hand.ts';
import { type Permission, permissions, usualPermissions } from './permissions.ts';
import { releaseDeals } from './deal-facts.ts';
import { changeHands, freeUp, holdSharing } from './routing.ts';
import { passOnTasks, releaseTasks } from './tasks.ts';
import { releaseCases } from './cases.ts';

const person = z.string().min(1).max(100);
const scope = z.enum(['workspace', 'teams']);
/** What the owner decides about the people and teams of a business. */
export const staffActions = [
  z
    .object({
      action: z.literal('member'),
      member: person,
      /** An admin has the owner's rights, except closing the business and handing it over. */
      role: z.enum(['admin', 'manager', 'agent', 'finance']).optional(),
      scope: scope.optional(),
      teams: uuid.array().max(200).optional(),
      permissions: z.enum(permissions).array().max(permissions.length).optional(),
    })
    .strict(),
  z.object({ action: z.literal('member-scope'), member: person, scope }),
  z.object({ action: z.literal('revoke'), member: person }),
  /** The name of the business is typed again, so it never changes hands by a slip. */
  z.object({ action: z.literal('transfer-ownership'), member: person, name: z.string().max(200) }).strict(),
  z.object({
    action: z.literal('team'),
    team: uuid.optional(),
    name: z.string().trim().min(1).max(140),
    members: person.array().max(200),
  }),
  z.object({ action: z.literal('archive-team'), team: uuid }).strict(),
  z.object({ action: z.literal('restore-team'), team: uuid }).strict(),
] as const;
type StaffAction = z.infer<(typeof staffActions)[number]>;
type Change = Omit<Extract<StaffAction, { action: 'member' }>, 'action'>;
const handled = new Set<string>(staffActions.map(({ shape }) => shape.action.value));
export const isStaffAction = (action: { action: string }): action is StaffAction =>
  handled.has(action.action);

const text = (items: readonly string[]) => items.join(', ');

/** An open screen draws itself again when the teams of its reader change, as it does for their role. */
const announce = (tx: Transaction, workspace: string, people: string[]) =>
  tx.query(
    `select pg_notify('crm_live',json_build_object('w',$1::text,'k','access','u',u)::text) from unnest($2::text[]) u`,
    [workspace, [...new Set(people)]],
  );

/**
 * Customers who still wait go back to everyone, and so do the tasks. The other chats stay with whoever decided this. A
 * deal without an offer follows its chat again, and one with an offer keeps the person who earned it.
 */
async function handOff(tx: Transaction, workspace: string, actor: string, member: string) {
  // A new chat that is just being given to this person is in the list below, or finds them gone.
  await holdSharing(tx, workspace);
  const { rows: theirs } = await tx.query<{ id: string; waits: boolean }>(
    'select id,channel_id is not null and waiting_since is not null waits from conversations where assignee=$1 order by id for no key update',
    [member],
  );
  for (const waits of [true, false])
    await changeHands(tx, workspace, {
      chats: theirs.filter((chat) => chat.waits === waits).map(({ id }) => id),
      to: waits ? null : actor,
      by: actor,
      action: 'conversation.assigned',
      cause: 'staff_left',
    });
  // Deals before tasks, in the order that losing or paying for a deal locks them.
  await releaseDeals(tx, workspace, actor, member);
  await releaseTasks(tx, workspace, actor, member);
  await releaseCases(tx, workspace, actor, member);
  await tx.query('update comment_threads set assignee=null where assignee=$1', [member]);
  // Nothing goes to a customer in the name of somebody who may no longer write to one.
  const { rows: planned } = await tx.query<Held>(
    `select ${planFields} from outreach where workflow='manual' and state='scheduled' and created_by=$1 for update`,
    [member],
  );
  for (const plan of planned)
    await handOver(tx, workspace, { ...plan, created_by: null }, 'staffLeft', new Date());
  // What was agreed with a customer still has to happen, so somebody else finds it among the follow-ups.
  await tx.query(
    `with promised as (select id,conversation_id,purpose,due_at,gen_random_uuid() task from outreach
         where workflow='agreed' and state='scheduled' and created_by=$2 for update),
       left_behind as (insert into tasks (workspace_id,id,conversation_id,due_at,note)
         select $3,task,conversation_id,due_at,purpose from promised)
     update outreach o set state='task',reason='staffLeft',task_id=p.task,settled_at=now(),settled_by=$1 from promised p where p.id=o.id`,
    [actor, member, workspace],
  );
}

/**
 * What somebody did as an admin and has not happened yet. An offer that was not started needs another approval, and an
 * open invitation now stands under the person who decided this.
 */
async function endAdmin(tx: Transaction, workspace: string, actor: string, member: string) {
  const { rows } = await tx.query<{ id: string }>(
    `update broadcasts set asked_by=coalesce(asked_by,approved_by),approved_by=null,approved_at=null
     where approved_by=$1 and started_at is null and stopped_at is null returning id`,
    [member],
  );
  for (const { id } of rows) await audit(tx, workspace, actor, 'broadcast.returned', id);
  await tx.query(
    'update invitations set issuer=$1 where issuer=$2 and used_at is null and revoked_at is null',
    [actor, member],
  );
}

const teamsOf = async (tx: Transaction, member: string) =>
  (
    await tx.query<{ id: string; name: string }>(
      `select t.id,t.name from teams t join team_members m on (m.workspace_id,m.team_id)=(t.workspace_id,t.id)
       where m.user_id=$1 and t.archived_at is null order by lower(t.name),t.id`,
      [member],
    )
  ).rows;

/**
 * Someone the owner may decide about. The owner is not one of them, whoever asks. The lock lets others go on pointing
 * at this person, as a notice does, or a message that arrives now and this change would wait for each other.
 */
async function requireMember(tx: Transaction, workspace: string, actor: string, member: string) {
  if (member === actor) throw new ClientError(403, 'denied');
  const { rows } = await tx.query<{
    role: 'owner' | 'manager' | 'agent' | 'finance';
    scope: z.infer<typeof scope>;
    permissions: Permission[];
  }>(
    `select role,scope,permissions from memberships where workspace_id=$1 and user_id=$2
       and (role<>'owner' or deputy) and revoked_at is null for no key update`,
    [workspace, member],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  const { role, ...rest } = rows[0];
  return { ...rest, role: role === 'owner' ? ('admin' as const) : role };
}

async function changeMember(tx: Transaction, workspace: string, actor: string, { member, ...asked }: Change) {
  const was = await requireMember(tx, workspace, actor, member);
  const role = asked.role ?? was.role;
  if (role !== 'manager' && asked.scope === 'teams') throw new ClientError(400, 'invalid');
  if (role === 'finance' && asked.teams?.length) throw new ClientError(400, 'invalid');
  const reach = role === 'manager' ? (asked.scope ?? was.scope) : 'workspace';
  const moved = role !== was.role || reach !== was.scope;
  // An admin may do everything, whatever is stored for them.
  const rights =
    role === 'admin'
      ? was.permissions
      : asked.permissions
        ? permissions.filter((one) => asked.permissions!.includes(one))
        : role === was.role
          ? was.permissions
          : usualPermissions(role);
  const granted = text(rights) !== text(was.permissions);
  if (moved || granted)
    await tx.query(
      'update memberships set role=$3,deputy=$4,scope=$5,permissions=$6 where workspace_id=$1 and user_id=$2',
      [workspace, member, role === 'admin' ? 'owner' : role, role === 'admin', reach, rights],
    );
  if (moved)
    await audit(tx, workspace, actor, 'staff.role', member, {
      before: { role: was.role, scope: was.scope },
      after: { role, scope: reach },
    });
  if (granted)
    await audit(tx, workspace, actor, 'staff.permissions', member, {
      before: { permissions: text(was.permissions) },
      after: { permissions: text(rights) },
    });
  // Finance does not talk to customers, so it is in no team and holds no chats.
  const finance = role === 'finance' && was.role !== 'finance';
  const wanted = finance ? [] : asked.teams && [...new Set(asked.teams)];
  if (wanted) {
    const { rows: found } = await tx.query(
      'select 1 from teams where id=any($1::uuid[]) and archived_at is null for share',
      [wanted],
    );
    if (found.length !== wanted.length) throw new ClientError(404, 'missing');
    const before = await teamsOf(tx, member);
    await tx.query(
      `delete from team_members m using teams t where (t.workspace_id,t.id)=(m.workspace_id,m.team_id)
         and m.user_id=$1 and ($3 or t.archived_at is null) and m.team_id<>all($2::uuid[])`,
      [member, wanted, finance],
    );
    await tx.query(
      `insert into team_members (workspace_id,team_id,user_id) select $1,unnest($3::uuid[]),$2 on conflict do nothing`,
      [workspace, member, wanted],
    );
    const after = await teamsOf(tx, member);
    if (text(before.map(({ id }) => id)) !== text(after.map(({ id }) => id))) {
      await audit(tx, workspace, actor, 'staff.teams', member, {
        before: { teams: text(before.map(({ name }) => name)) },
        after: { teams: text(after.map(({ name }) => name)) },
      });
      await syncChatwootTeams(tx, workspace);
      await announce(tx, workspace, [member]);
    }
    if (before.some(({ id }) => !wanted.includes(id))) await closeFiles(tx, workspace, [member]);
  }
  if (moved) await closeFiles(tx, workspace, [member]);
  if (finance) {
    await endShifts(tx, workspace, actor, member);
    await handOff(tx, workspace, actor, member);
  }
  if (was.role === 'admin' && role !== 'admin') await endAdmin(tx, workspace, actor, member);
  if (moved || wanted) {
    await passOnTasks(tx, workspace, actor);
    await freeUp(tx, workspace);
  }
  return { id: member };
}

/** The old owner stays on as an admin, and the new one decides what becomes of them. */
async function transferOwnership(tx: Transaction, workspace: string, actor: string, member: string) {
  const { rows } = await tx.query<{ role: string; deputy: boolean }>(
    `select role,deputy from memberships where workspace_id=$1 and user_id=$2 and user_id<>$3
       and (role<>'owner' or deputy) and revoked_at is null for update`,
    [workspace, member, actor],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  await tx.query(
    `update memberships set deputy=user_id=$2,scope='workspace',role='owner' where workspace_id=$1 and user_id in ($2,$3)`,
    [workspace, actor, member],
  );
  await audit(tx, workspace, actor, 'staff.ownership', member, {
    before: { role: rows[0].deputy ? 'admin' : rows[0].role },
    after: { role: 'owner' },
  });
  return { id: member };
}

async function requireFreeName(tx: Transaction, name: string, team: string) {
  const { rows } = await tx.query(
    'select 1 from teams where lower(name)=lower($1) and archived_at is null and id<>$2',
    [name, team],
  );
  if (rows.length) throw new ClientError(409, 'teamNameUsed');
}
const membersOf = async (tx: Transaction, team: string) =>
  (await tx.query<{ user_id: string }>('select user_id from team_members where team_id=$1', [team])).rows.map(
    ({ user_id }) => user_id,
  );

async function saveTeam(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: Extract<StaffAction, { action: 'team' }>,
) {
  const team = action.team ?? crypto.randomUUID();
  const members = [...new Set(action.members)];
  await requireFreeName(tx, action.name, team);
  const saved = action.team
    ? await tx.query('update teams set name=$2 where id=$1 and archived_at is null returning id', [
        team,
        action.name,
      ])
    : await tx.query('insert into teams (workspace_id,id,name) values ($1,$2,$3) returning id', [
        workspace,
        team,
        action.name,
      ]);
  if (!saved.rows.length) throw new ClientError(404, 'missing');
  const valid = await tx.query(
    `select user_id from memberships where workspace_id=$1 and user_id=any($2::text[])
       and role<>'finance' and revoked_at is null for share`,
    [workspace, members],
  );
  if (valid.rows.length !== members.length) throw new ClientError(404, 'missing');
  const before = await membersOf(tx, team);
  await tx.query('delete from team_members where team_id=$1', [team]);
  await tx.query('insert into team_members (workspace_id,team_id,user_id) select $1,$2,unnest($3::text[])', [
    workspace,
    team,
    members,
  ]);
  await syncChatwootTeams(tx, workspace);
  await audit(tx, workspace, actor, 'team.saved', team);
  await announce(tx, workspace, [...before, ...members]);
  await closeFiles(
    tx,
    workspace,
    before.filter((person) => !members.includes(person)),
  );
  await passOnTasks(tx, workspace, actor);
  await freeUp(tx, workspace);
  return { id: team };
}

/** Nothing is taken apart: the chats and the people keep the team, and it counts for nothing until it is back. */
async function shelveTeam(tx: Transaction, workspace: string, actor: string, team: string, archive: boolean) {
  const { rows } = await tx.query<{ name: string }>(
    'select name from teams where id=$1 and (archived_at is null)=$2 for update',
    [team, archive],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  if (!archive) await requireFreeName(tx, rows[0].name, team);
  await tx.query('update teams set archived_at=case when $2::boolean then now() end where id=$1', [
    team,
    archive,
  ]);
  await passOnTasks(tx, workspace, actor);
  await freeUp(tx, workspace);
  await syncChatwootTeams(tx, workspace);
  await audit(tx, workspace, actor, archive ? 'team.archived' : 'team.restored', team);
  const members = await membersOf(tx, team);
  await announce(tx, workspace, members);
  if (archive) await closeFiles(tx, workspace, members);
  return { id: team };
}

export function actStaff(actor: string, workspace: string, action: StaffAction): Promise<{ id: string }> {
  return scoped(
    actor,
    workspace,
    async (tx) => {
      // Before anything is read, so two admins who act at once cannot each work from what the other is changing.
      await inTurn(tx, `staff ${workspace}`);
      const { role, deputy, name } = await membership(tx, workspace, actor);
      if (role !== 'owner') throw new ClientError(403, 'denied');
      switch (action.action) {
        case 'member':
          return changeMember(tx, workspace, actor, action);
        case 'member-scope': {
          const was = await requireMember(tx, workspace, actor, action.member);
          if (was.role !== 'manager') throw new ClientError(404, 'missing');
          return changeMember(tx, workspace, actor, action);
        }
        case 'revoke': {
          const { role } = await requireMember(tx, workspace, actor, action.member);
          await tx.query('update memberships set revoked_at=now() where workspace_id=$1 and user_id=$2', [
            workspace,
            action.member,
          ]);
          await endShifts(tx, workspace, actor, action.member);
          await handOff(tx, workspace, actor, action.member);
          if (role === 'admin') await endAdmin(tx, workspace, actor, action.member);
          await freeUp(tx, workspace);
          await audit(tx, workspace, actor, 'staff.revoked', action.member);
          return { id: action.member };
        }
        case 'transfer-ownership':
          if (deputy) throw new ClientError(403, 'ownerOnly');
          if (action.name.trim() !== name.trim()) throw new ClientError(422, 'nameDiffers');
          return transferOwnership(tx, workspace, actor, action.member);
        case 'team':
          return saveTeam(tx, workspace, actor, action);
        case 'archive-team':
        case 'restore-team':
          return shelveTeam(tx, workspace, actor, action.team, action.action === 'archive-team');
      }
    },
    action.action,
  );
}
