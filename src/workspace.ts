import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  audit,
  auditOnce,
  inScope,
  memberFields,
  membership,
  type Membership,
  readsInbox,
  requireConversation,
  supportedWorkspaces,
  worksInbox,
} from './access.ts';
import { assertInvitedSeat } from './billing.ts';
import { followupInstant } from './calendar.mjs';
import { chatwootPlatform, isProduction, signupOpen, verifiesAccounts } from './config.ts';
import { scoped, type Transaction } from './db.ts';
import { homeOf } from './places.ts';
import { seedExample } from './fixtures.ts';
import { ClientError, uuid } from './http.ts';
import { countQueues } from './inbox.ts';
import { enqueue } from './jobs.ts';
import { commerceKey, syncChatwootTeams } from './integrations.ts';
import { cancelInvitation, invitationsFor, invite, listInvitations, useInvitation } from './invitations.ts';
import { limit, limitAction } from './limits.ts';
import { checkoutRef, receiveMerchant, signMerchant } from './merchant.ts';
import { resetMember } from './recovery.ts';
import { supportState } from './support.ts';
import { actSetup, readSetup, setupActions } from './setup.ts';

const name = z.string().trim().min(1).max(140);
const text = z.string().trim().min(1).max(4000);
const currency = z.enum(Intl.supportedValuesOf('currency'));
const workingTime = z.iso.time({ precision: -1 });
const escalationPolicySchema = z
  .object({
    hours: z
      .object({
        day: z.number().int().min(1).max(7),
        opens: workingTime,
        closes: workingTime,
      })
      .refine(({ opens, closes }) => opens < closes || closes === '00:00')
      .array()
      .min(1)
      .max(7)
      .refine((hours) => new Set(hours.map(({ day }) => day)).size === hours.length),
    holidays: z.iso.date().array().max(366),
    warningMinutes: z.number().int().min(1).max(1440),
    escalationMinutes: z.number().int().min(2).max(1440),
  })
  .refine(({ warningMinutes, escalationMinutes }) => warningMinutes < escalationMinutes);
export type EscalationPolicy = z.infer<typeof escalationPolicySchema>;
const timeZone = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  });
export const actions = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    name,
    locale: z.enum(['en', 'ar']),
    currency,
    timeZone: timeZone.default('UTC'),
    template: z.enum(['blank', 'education', 'retail']),
    request: uuid.optional(),
  }),
  ...setupActions,
  z.object({ action: z.literal('opportunity'), conversation: uuid, name }),
  z.object({
    action: z.literal('business'),
    name,
    senderName: z.string().trim().min(1).max(60).nullable(),
    locale: z.enum(['en', 'ar']),
    currency,
    timeZone,
  }),
  z.object({
    action: z.literal('escalation-policy'),
    policy: escalationPolicySchema,
  }),
  z.object({
    action: z.literal('product'),
    sku: name,
    name,
    amount: z.number().int().positive().max(1_000_000_000),
  }),
  z.object({
    action: z.literal('stage'),
    opportunity: uuid,
    stage: z.enum(['New', 'Interested', 'Lost']),
    reason: name.optional(),
  }),
  z.object({ action: z.literal('quote'), opportunity: uuid, product: uuid }),
  z.object({
    action: z.literal('followup'),
    opportunity: uuid,
    due: z.union([
      z.iso.datetime(),
      z.iso.datetime({ local: true, precision: -1 }),
      z.enum(['later-today', 'tomorrow']),
    ]),
    note: text,
    task: uuid.optional(),
    assignedTo: z.string().min(1).max(100).optional(),
  }),
  z.object({ action: z.literal('complete'), task: uuid }),
  z.object({
    action: z.literal('reply'),
    conversation: uuid,
    text,
    lastMessage: uuid.nullable(),
    request: uuid,
    private: z.boolean().optional(),
    offers: uuid.array().max(10).optional(),
  }),
  z.object({ action: z.literal('sandbox-payment'), ref: checkoutRef }),
  z.object({
    action: z.literal('invite'),
    email: z
      .email()
      .max(254)
      .toLowerCase()
      .refine((value) => isProduction() || value.endsWith('.test')),
    role: z.enum(['agent', 'manager', 'finance']),
  }),
  z.object({ action: z.literal('cancel-invitation'), invitation: uuid }),
  z
    .object({
      action: z.literal('join'),
      token: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
      invitation: uuid.optional(),
    })
    .refine(({ token, invitation }) => !token !== !invitation),
  z.object({ action: z.literal('revoke'), member: z.string().min(1).max(100) }),
  z.object({ action: z.literal('reset-authenticator'), member: z.string().min(1).max(100) }),
  z.object({
    action: z.literal('assign'),
    conversation: uuid,
    member: z.string().min(1).max(100),
    team: uuid.nullable().optional(),
  }),
  z.object({
    action: z.literal('team'),
    team: uuid.optional(),
    name,
    members: z.string().min(1).max(100).array().max(200),
  }),
  z.object({
    action: z.literal('member-scope'),
    member: z.string().min(1).max(100),
    scope: z.enum(['workspace', 'teams']),
  }),
]);
type Action = z.infer<typeof actions>;
type Message = {
  id: string;
  conversation_id: string;
  text: string;
  direction: 'incoming' | 'outgoing' | 'note';
  created_at: string;
};
type Product = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  sku: string;
};
type Order = {
  ref: string;
  quote_id: string;
  opportunity_id: string;
  status: string;
  name: string;
  amount: number;
  currency: string;
  refunded: number;
  expires_at: string;
  settled_at: string | null;
};
type Staff = {
  user_id: string;
  name: string;
  role: Membership['role'];
  scope: 'workspace' | 'teams';
};
type Team = { id: string; name: string; members: string[] };
type ReminderAlert = {
  id: string;
  note: string;
  due_at: string;
  opportunity_id: string;
  conversation_id: string;
};
type EscalationAlert = {
  conversation_id: string;
  name: string;
  kind: 'warning' | 'escalation';
  alerted_at: string;
};

async function escalationAlertsFor(tx: Transaction, actor: string, role: Membership['role']) {
  if (!worksInbox(role)) return [];
  const canManage = role === 'owner' || role === 'manager';
  return (
    await tx.query<EscalationAlert>(
      `select e.conversation_id,p.name,
        case when $2::boolean and e.escalated_at is not null then 'escalation' else 'warning' end kind,
        case when $2::boolean then coalesce(e.escalated_at,e.warned_at) else e.warned_at end alerted_at
       from inbox_escalations e join conversations c on (c.workspace_id,c.id)=(e.workspace_id,e.conversation_id)
       join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
       where (c.assignee=$1 and e.warned_at is not null) or ($2::boolean and e.escalated_at is not null and ${inScope('c')})
       order by alerted_at desc,e.conversation_id limit 100`,
      [actor, canManage],
    )
  ).rows;
}

/** What this person may do outside any one business. */
async function rightsOf(tx: Transaction, actor: string, email?: string) {
  const { rows } = await tx.query<{ operator: boolean; mayOwn: boolean }>(
    `select is_operator($1) operator,$2::text is not null and owner_approved($2) "mayOwn"`,
    [actor, email ?? null],
  );
  return rows[0];
}

/** An order named here is always included, so a checkout link opens however old the order is. */
export async function readWorkspace(
  actor: string,
  workspace: string,
  {
    order,
    verifiedEmail,
    only,
    enrolled = false,
  }: { order?: string; verifiedEmail?: string; only?: string; enrolled?: boolean } = {},
) {
  return scoped(actor, workspace, async (directory) => {
    const invited = (verifiedEmail ? await invitationsFor(directory, verifiedEmail) : []).filter(
      ({ workspace_id }) => !only || workspace_id === only,
    );
    const workspaces = (
      await directory.query<Membership>(
        `select ${memberFields} from memberships m
      join workspaces w on w.id=m.workspace_id where m.user_id=$1 and m.revoked_at is null order by w.created_at,w.id`,
        [actor],
      )
    ).rows
      .concat((await directory.query<Membership>(supportedWorkspaces, [actor])).rows)
      .filter(({ id }) => !only || id === only);
    const active = workspace ? workspaces.find(({ id }) => id === workspace) : workspaces[0];
    // At a client's own address a stranger gets an empty account, not an error page.
    if (workspace && !active && !only) throw new ClientError(403, 'denied');
    const rights = { enrolled, ...(await rightsOf(directory, actor, verifiedEmail)) };
    if (!active) return { workspaces, active: null, viewer: actor, invited, rights };
    await directory.query("select set_config('crm.workspace', $1, true)", [active.id]);
    const checked = await membership(directory, active.id, actor);
    const assignment = checked.role === 'agent' ? actor : null;
    const canReadInbox = readsInbox(checked.role);
    if (checked.role === 'support') await auditOnce(directory, active.id, actor, 'support.opened', active.id);
    const escalationAlerts = await escalationAlertsFor(directory, actor, checked.role);
    const escalationPolicy =
      checked.role === 'owner'
        ? (
            await directory.query<{ escalation_policy: EscalationPolicy }>(
              'select escalation_policy from workspaces where id=$1',
              [active.id],
            )
          ).rows[0].escalation_policy
        : null;
    const products = (
      await directory.query<Product>(
        'select id,name,sku,amount,currency from products where active order by amount,id',
      )
    ).rows;
    const orderJoin = `from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)`;
    const orders = (
      await directory.query<Order>(
        `select o.ref,q.id quote_id,q.opportunity_id,o.status,q.name,q.amount,q.currency,o.refunded,q.expires_at,o.settled_at
      ${orderJoin} where ${inScope('c')}
      order by coalesce(o.ref=$1,false) desc,q.created_at desc limit 100`,
        [order ?? null],
      )
    ).rows;
    const receipts = (
      await directory.query<{
        currency: string;
        sales: number;
        amount: number;
      }>(
        `select q.currency,count(*)::int sales,sum(q.amount-o.refunded)::float8 amount
      ${orderJoin} where ${inScope('c')} and o.settled_at is not null group by q.currency order by q.currency`,
      )
    ).rows;
    const summary = {
      sales: receipts.reduce((total, row) => total + row.sales, 0),
      net: receipts.map(({ currency, amount }) => ({ currency, amount })),
    };
    const counts = canReadInbox ? await countQueues(directory, checked, actor) : null;
    const staff = ['owner', 'manager'].includes(checked.role)
      ? (
          await directory.query<Staff>(
            `select user_id,name,role,scope from memberships
      where workspace_id=$1 and revoked_at is null order by name,user_id`,
            [active.id],
          )
        ).rows
      : [];
    const losses = ['owner', 'manager'].includes(checked.role)
      ? (
          await directory.query<{
            reason: string;
            total: number;
            recovered: number;
          }>(
            `select reason,count(*)::int total,
        count(recovered_order_ref)::int recovered from opportunity_losses l
        join opportunities p on (p.workspace_id,p.id)=(l.workspace_id,l.opportunity_id)
        join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
        where l.workspace_id=$1 and ${inScope('c')} group by reason order by total desc,reason`,
            [active.id],
          )
        ).rows
      : [];
    const teams = ['owner', 'manager'].includes(checked.role)
      ? (
          await directory.query<Team>(
            `select t.id,t.name,coalesce(array_agg(m.user_id order by m.user_id) filter(where m.user_id is not null),'{}') members
      from teams t left join team_members m on (m.workspace_id,m.team_id)=(t.workspace_id,t.id)
      where t.archived_at is null group by t.id,t.name order by lower(t.name),t.id`,
          )
        ).rows
      : [];
    const channels = canReadInbox
      ? (
          await directory.query<{ channel: string }>(
            `select distinct channel from conversations c where ${inScope('c')} order by channel`,
          )
        ).rows.map(({ channel }) => channel)
      : [];
    const reminderAlerts = canReadInbox
      ? (
          await directory.query<ReminderAlert>(
            `select t.id,t.note,t.due_at,p.id opportunity_id,c.id conversation_id
      from tasks t join opportunities p on (p.workspace_id,p.id)=(t.workspace_id,t.opportunity_id)
      join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
      where t.status='scheduled' and t.notified_at is not null and t.due_at<=now()
      and ($1::text is null or t.owner_id=$1) and ${inScope('c')} order by t.due_at,t.id limit 50`,
            [assignment],
          )
        ).rows
      : [];
    const owns = checked.role === 'owner';
    return {
      invited,
      rights,
      viewer: actor,
      workspaces,
      support: await supportState(directory, actor, checked.role),
      invitations: owns ? await listInvitations(directory) : [],
      setup: owns ? await readSetup(directory, active.id) : null,
      active: checked,
      counts,
      teams,
      channels,
      reminderAlerts,
      products,
      orders,
      summary,
      staff,
      losses,
      escalationAlerts,
      escalationPolicy,
    };
  });
}

export type Snapshot = Awaited<ReturnType<typeof readWorkspace>>;

async function requireOpportunity(tx: Transaction, id: string) {
  const row = (
    await tx.query<{ stage: string; assignee: string }>(
      `select p.stage,c.assignee from opportunities p join conversations c
    on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    where p.id=$1 and ${inScope('c')} for update of p`,
      [id],
    )
  ).rows[0];
  if (!row) throw new ClientError(404, 'missing', { subject: id });
  return row;
}

export async function actWorkspace(
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified?: boolean;
    mfaVerified: boolean;
    mfaEnrolled: boolean;
  },
  workspace: string,
  action: Action,
) {
  const actor = user.id;
  const needsMfa = verifiesAccounts() && !user.mfaVerified;
  await limitAction(action.action, actor);
  if (action.action === 'create') {
    if (needsMfa) throw new ClientError(403, user.mfaEnrolled ? 'mfaSignIn' : 'mfaRequired');
    const id = action.request ?? crypto.randomUUID();
    return scoped(actor, id, async (tx) => {
      if (!signupOpen()) {
        // Closed registration lets invited staff in, and that alone must not let them open a business.
        const owns = await tx.query(
          "select 1 from memberships where user_id=$1 and role='owner' and revoked_at is null",
          [actor],
        );
        const approved =
          !owns.rows.length &&
          user.emailVerified &&
          (await tx.query<{ used: boolean }>('select use_owner_approval($1) used', [user.email])).rows[0]
            .used;
        if (!owns.rows.length && !approved) throw new ClientError(403, 'signupClosed');
      }
      // A browser that never saw the answer sends the same request again and gets the same workspace.
      const created = await tx.query(
        `insert into workspaces (id,name,locale,currency,time_zone,completion_stage,pipeline)
         values ($1,$2,$3,$4,$5,$6,$7) on conflict (id) do nothing returning id`,
        [
          id,
          action.name,
          action.locale,
          action.currency,
          action.timeZone,
          action.template === 'education' ? 'Active' : 'Fulfilled',
          action.template === 'blank' ? null : action.template,
        ],
      );
      if (!created.rows.length) {
        const member = await membership(tx, id, actor);
        if (member.role !== 'owner') throw new ClientError(403, 'denied');
        return { id };
      }
      await tx.query("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'owner',$3)", [
        id,
        actor,
        user.name,
      ]);
      await seedExample(tx, id, actor, action.currency, action.template);
      if (chatwootPlatform()) await enqueue(tx, id, 'chatwoot.provision', id);
      await audit(tx, id, actor, 'workspace.create', id);
      return { id };
    });
  }
  uuid.parse(workspace);
  if (action.action === 'reset-authenticator') {
    await limit('recovery', actor);
    return resetMember(actor, workspace, action.member);
  }
  if (action.action === 'join') {
    return scoped(
      actor,
      workspace,
      async (tx) => {
        const role = await useInvitation(tx, user, action);
        if (role === 'manager' && needsMfa)
          throw new ClientError(403, user.mfaEnrolled ? 'mfaSignIn' : 'mfaRequired');
        await assertInvitedSeat(tx, workspace, actor);
        await tx.query(
          `insert into memberships (workspace_id,user_id,role,name)
        select $1::uuid,$2::text,$3::text,$4::text where not exists (
          select 1 from memberships where workspace_id=$1 and user_id=$2 and revoked_at is null
        )
        on conflict (workspace_id,user_id) do update set role=excluded.role,name=excluded.name,revoked_at=null
        where memberships.revoked_at is not null`,
          [workspace, actor, role, user.name],
        );
        await audit(tx, workspace, actor, 'invitation.accepted', actor);
        return { id: workspace };
      },
      'join',
    );
  }
  if (action.action === 'sandbox-payment') {
    if (isProduction()) throw new ClientError(404, 'missing');
    const event = await scoped(
      actor,
      workspace,
      async (tx) => {
        const member = await membership(tx, workspace, actor);
        if (!['owner', 'manager'].includes(member.role)) throw new ClientError(403, 'denied');
        const offer = (
          await tx.query<Product & { sent_at: Date | null }>(
            `select q.amount,q.currency,o.sent_at from orders o join quotes q
        on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id) where o.ref=$1`,
            [action.ref],
          )
        ).rows[0];
        if (!offer) throw new ClientError(404, 'missing');
        if (!offer.sent_at) throw new ClientError(409, 'invalidQuote');
        return {
          ref: action.ref,
          id: `paid-${action.ref}`,
          orderId: `demo-${action.ref}`,
          event: 'payment',
          occurredAt: new Date().toISOString(),
          amount: offer.amount,
          currency: offer.currency,
        };
      },
      action.action,
    );
    const raw = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const key = await scoped(actor, workspace, (tx) => commerceKey(tx, workspace));
    return receiveMerchant(workspace, timestamp, signMerchant(key, timestamp, raw), raw);
  }
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      const id = crypto.randomUUID();
      switch (action.action) {
        case 'business':
        case 'escalation-policy': {
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          if (action.action === 'business') {
            await tx.query(
              'update workspaces set name=$2,sender_name=$3,locale=$4,currency=$5,time_zone=$6 where id=$1',
              [workspace, action.name, action.senderName, action.locale, action.currency, action.timeZone],
            );
          } else {
            await tx.query('update workspaces set escalation_policy=$1 where id=$2', [
              action.policy,
              workspace,
            ]);
          }
          await tx.query('update inbox_escalations set due_at=now() where due_at is not null');
          await audit(tx, workspace, actor, `workspace.${action.action}`, workspace);
          return { id: workspace };
        }
        case 'invite': {
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          return invite(tx, workspace, actor, action.email, action.role);
        }
        case 'cancel-invitation':
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          return cancelInvitation(tx, workspace, actor, action.invitation);
        case 'pipeline':
        case 'test-channel':
        case 'skip-setup':
        case 'finish-setup':
          return actSetup(tx, member, actor, action);
        case 'revoke': {
          if (member.role !== 'owner' || action.member === actor) throw new ClientError(403, 'denied');
          const revoked = await tx.query(
            `update memberships set revoked_at=now() where workspace_id=$1 and user_id=$2
          and role<>'owner' and revoked_at is null returning user_id`,
            [workspace, action.member],
          );
          if (!revoked.rows.length) throw new ClientError(404, 'missing');
          await tx.query('update conversations set assignee=$1 where assignee=$2', [actor, action.member]);
          await tx.query("update tasks set owner_id=$1 where owner_id=$2 and status='scheduled'", [
            actor,
            action.member,
          ]);
          await audit(tx, workspace, actor, 'staff.revoked', action.member);
          return { id: action.member };
        }
        case 'assign': {
          if (!['owner', 'manager'].includes(member.role)) throw new ClientError(403, 'denied');
          const valid = await tx.query(
            `select user_id from memberships where workspace_id=$1 and user_id=$2 and role<>'finance' and revoked_at is null for share`,
            [workspace, action.member],
          );
          if (!valid.rows.length) throw new ClientError(404, 'missing');
          await requireConversation(tx, action.conversation);
          if (action.team) {
            const team = await tx.query(
              'select id from teams where id=$1 and archived_at is null for share',
              [action.team],
            );
            if (!team.rows.length) throw new ClientError(404, 'missing');
          }
          await tx.query(
            'update conversations set assignee=$1,team_id=case when $4::boolean then $3::uuid else team_id end where id=$2',
            [action.member, action.conversation, action.team ?? null, action.team !== undefined],
          );
          await audit(tx, workspace, actor, 'conversation.assigned', action.conversation);
          return { id: action.conversation };
        }
        case 'team': {
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          const team = action.team ?? id;
          const members = [...new Set(action.members)];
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
            `select user_id from memberships where workspace_id=$1 and user_id=any($2::text[]) and revoked_at is null for share`,
            [workspace, members],
          );
          if (valid.rows.length !== members.length) throw new ClientError(404, 'missing');
          await tx.query('delete from team_members where team_id=$1', [team]);
          await tx.query(
            'insert into team_members (workspace_id,team_id,user_id) select $1,$2,unnest($3::text[])',
            [workspace, team, members],
          );
          await syncChatwootTeams(tx, workspace);
          await audit(tx, workspace, actor, 'team.saved', team);
          return { id: team };
        }
        case 'member-scope': {
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          const changed = await tx.query(
            `update memberships set scope=$3 where workspace_id=$1 and user_id=$2 and role='manager'
          and revoked_at is null returning user_id`,
            [workspace, action.member, action.scope],
          );
          if (!changed.rows.length) throw new ClientError(404, 'missing');
          await audit(tx, workspace, actor, `staff.scope.${action.scope}`, action.member);
          return { id: action.member };
        }
        case 'opportunity':
          await requireConversation(tx, action.conversation);
          await tx.query(
            'insert into opportunities (workspace_id,id,conversation_id,name) values ($1,$2,$3,$4)',
            [workspace, id, action.conversation, action.name],
          );
          break;
        case 'product':
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          await tx.query(
            `insert into products (workspace_id,id,sku,name,amount,currency) values ($1,$2,$3,$4,$5,$6)
          on conflict (workspace_id,sku) do update set name=excluded.name,amount=excluded.amount,
            currency=excluded.currency,updated_at=now()`,
            [workspace, id, action.sku, action.name, action.amount, member.currency],
          );
          break;
        case 'stage': {
          const opportunity = await requireOpportunity(tx, action.opportunity);
          allowOpen(opportunity.stage, action.stage !== 'Lost');
          if (action.stage === 'Lost' && !action.reason) throw new ClientError(400, 'invalid');
          await tx.query('update opportunities set stage=$1,lost_reason=$2 where id=$3', [
            action.stage,
            action.stage === 'Lost' ? action.reason : null,
            action.opportunity,
          ]);
          if (action.stage === 'Lost') {
            await tx.query(
              `insert into opportunity_losses (workspace_id,id,opportunity_id,actor_id,reason)
            values ($1,$2,$3,$4,$5)`,
              [workspace, id, action.opportunity, actor, action.reason],
            );
            await tx.query(
              "update tasks set status='cancelled',reason='Opportunity closed' where opportunity_id=$1 and status='scheduled'",
              [action.opportunity],
            );
          } else if (opportunity.stage === 'Lost') {
            await tx.query(
              `update opportunity_losses set reopened_at=now() where workspace_id=$1 and id=(
            select id from opportunity_losses where workspace_id=$1 and opportunity_id=$2
            order by lost_at desc,id desc limit 1) and reopened_at is null`,
              [workspace, action.opportunity],
            );
          }
          await audit(tx, workspace, actor, `opportunity.${action.stage}`, action.opportunity);
          return { id: action.opportunity };
        }
        case 'quote': {
          const opportunity = await requireOpportunity(tx, action.opportunity);
          allowOpen(opportunity.stage);
          const offer = (
            await tx.query<Product>('select id,name,amount,currency from products where id=$1 and active', [
              action.product,
            ])
          ).rows[0];
          if (!offer) throw new ClientError(404, 'missing');
          await tx.query(
            `insert into quotes (workspace_id,id,opportunity_id,product_id,name,amount,currency)
          values ($1,$2,$3,$4,$5,$6,$7)`,
            [workspace, id, action.opportunity, offer.id, offer.name, offer.amount, offer.currency],
          );
          const ref = randomBytes(16).toString('hex');
          await tx.query('insert into orders (workspace_id,ref,quote_id) values ($1,$2,$3)', [
            workspace,
            ref,
            id,
          ]);
          await audit(tx, workspace, actor, 'quote.checked', id);
          return {
            id,
            ref,
            offer,
            url: `${await homeOf(tx)}/?checkout=${ref}`,
          };
        }
        case 'followup': {
          const opportunity = await requireOpportunity(tx, action.opportunity);
          allowOpen(opportunity.stage);
          if (action.assignedTo && action.assignedTo !== actor) {
            if (member.role === 'agent') throw new ClientError(403, 'denied');
            const candidate = await tx.query(
              `select user_id from memberships where workspace_id=$1 and user_id=$2
            and revoked_at is null and (role in ('manager','owner') or (role='agent' and user_id=$3)) for share`,
              [workspace, action.assignedTo, opportunity.assignee],
            );
            if (!candidate.rows.length) throw new ClientError(404, 'missing');
          }
          let due: string;
          try {
            due = followupInstant(action.due, member.time_zone);
          } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            throw new ClientError(400, 'invalidTime');
          }
          if (Date.parse(due) <= Date.now()) throw new ClientError(400, 'past');
          if (action.task) {
            const updated = await tx.query(
              `update tasks set due_at=$1,note=$2,owner_id=coalesce($3,owner_id) where id=$4 and opportunity_id=$5
            and status='scheduled' and ($6::text is null or owner_id=$6) returning id`,
              [
                due,
                action.note,
                action.assignedTo ?? null,
                action.task,
                action.opportunity,
                member.role === 'agent' ? actor : null,
              ],
            );
            if (!updated.rows.length) throw new ClientError(404, 'missing');
            await audit(tx, workspace, actor, 'task.rescheduled', action.task);
            return { id: action.task };
          }
          await tx.query(
            `insert into tasks (workspace_id,id,opportunity_id,owner_id,due_at,note) values ($1,$2,$3,$4,$5,$6)`,
            [workspace, id, action.opportunity, action.assignedTo ?? actor, due, action.note],
          );
          break;
        }
        case 'complete': {
          const task = (
            await tx.query<{ opportunity_id: string }>(
              'select opportunity_id from tasks where id=$1 and ($2::text is null or owner_id=$2)',
              [action.task, member.role === 'agent' ? actor : null],
            )
          ).rows[0];
          if (!task) throw new ClientError(404, 'missing');
          await requireOpportunity(tx, task.opportunity_id);
          const updated = await tx.query(
            "update tasks set status='done' where id=$1 and status='scheduled' and ($2::text is null or owner_id=$2) returning id",
            [action.task, member.role === 'agent' ? actor : null],
          );
          if (!updated.rows.length) throw new ClientError(409, 'closed');
          await audit(tx, workspace, actor, 'task.completed', action.task);
          return { id: action.task };
        }
        case 'reply': {
          await requireConversation(tx, action.conversation);
          const direction = action.private ? 'note' : 'outgoing';
          const existing = (
            await tx.query<Message & { actor: string }>(
              `select id,conversation_id,actor,text,direction from messages where request_id=$1`,
              [action.request],
            )
          ).rows[0];
          if (existing) {
            if (
              existing.conversation_id !== action.conversation ||
              existing.actor !== actor ||
              existing.text !== action.text ||
              existing.direction !== direction
            )
              throw new ClientError(409, 'changed');
            return { id: existing.id };
          }
          const last = (
            await tx.query<{ id: string }>(
              `select id from messages where conversation_id=$1 order by created_at desc,id desc limit 1`,
              [action.conversation],
            )
          ).rows[0];
          if ((last?.id ?? null) !== action.lastMessage) throw new ClientError(409, 'changed');
          if (!action.private) {
            for (const quote of new Set(action.offers)) {
              const match = (
                await tx.query<{ opportunity_id: string; name: string }>(
                  `select p.id opportunity_id,q.name from quotes q join opportunities p
                on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
                where q.id=$1 and p.conversation_id=$2 and q.expires_at>now()
                and p.stage not in ('Lost','Paid','Active','Fulfilled') for update of p`,
                  [quote, action.conversation],
                )
              ).rows[0];
              if (!match) throw new ClientError(409, 'invalidQuote');
              if (!action.text.includes(match.name)) throw new ClientError(409, 'offerMissing');
              await tx.query(
                `update opportunities set sales_owner=coalesce(sales_owner,$1),
              stage=case when stage='Awaiting payment' then stage else 'Offer sent' end where id=$2`,
                [actor, match.opportunity_id],
              );
            }
            const refs = new Set(
              [...action.text.matchAll(/\?checkout=([0-9a-f]{32})\b/g)].map((match) => match[1]),
            );
            for (const ref of refs) {
              const match = (
                await tx.query<{ opportunity_id: string }>(
                  `select p.id opportunity_id from orders o join quotes q
              on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id) join opportunities p on (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
              where o.ref=$1 and p.conversation_id=$2 and o.status='awaiting' and q.expires_at>now()
              and p.stage not in ('Lost','Paid','Active','Fulfilled') for update of p`,
                  [ref, action.conversation],
                )
              ).rows[0];
              if (!match) throw new ClientError(409, 'invalidQuote');
              await tx.query('update orders set sent_at=coalesce(sent_at,now()) where ref=$1', [ref]);
              await tx.query(
                "update opportunities set stage='Awaiting payment',sales_owner=coalesce(sales_owner,$1) where id=$2",
                [actor, match.opportunity_id],
              );
            }
          }
          await tx.query(
            `insert into messages (workspace_id,id,conversation_id,direction,actor,text,request_id)
          values ($1,$2,$3,$4,$5,$6,$7)`,
            [workspace, id, action.conversation, direction, actor, action.text, action.request],
          );
          break;
        }
      }
      await audit(tx, workspace, actor, action.action, id);
      return { id };
    },
    action.action,
  );
}

function allowOpen(stage: string, reopen = false) {
  if (['Paid', 'Active', 'Fulfilled'].includes(stage) || (stage === 'Lost' && !reopen))
    throw new ClientError(409, 'closed');
}

export async function exportSales(actor: string, workspace: string) {
  uuid.parse(workspace);
  await limit('export', actor);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (member.role !== 'owner') throw new ClientError(403, 'denied');
      // shortcut: cap this synchronous fixture export at 10,000 rows, switch to queued export with private storage before supporting larger workspaces.
      const { rows } = await tx.query<
        Pick<Order, 'name' | 'currency' | 'amount' | 'refunded'> & {
          settled_at: Date;
        }
      >(`select q.name,q.currency,q.amount,o.refunded,o.settled_at
      from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      where o.settled_at is not null order by o.settled_at,o.ref limit 10001`);
      if (rows.length > 10_000) throw new ClientError(413, 'tooLarge');
      const lines = rows.map(({ name, currency, amount, refunded, settled_at }) => {
        const item = /^[\s\uFEFF]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(name) ? `'${name}` : name;
        return [
          `"${item.replaceAll('"', '""')}"`,
          currency,
          settled_at.toISOString(),
          amount,
          refunded,
          amount - refunded,
        ].join(',');
      });
      await audit(tx, workspace, actor, 'sales.exported', workspace);
      return ['item,currency,settled_at,amount_minor,refund_minor,net_minor', ...lines].join('\r\n') + '\r\n';
    },
    'sales.export',
  );
}
