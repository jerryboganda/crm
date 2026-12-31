import { waitingReviews } from './ai/reviews.ts';
import { commentCount } from './comments.ts';
import { z } from 'zod';
import {
  audit,
  auditOnce,
  givenIn,
  inScope,
  isColleague,
  isOwnTeam,
  memberFields,
  membership,
  type Membership,
  opensFor,
  readsInbox,
  requireConversation,
  supportedWorkspaces,
  worksInbox,
} from './access.ts';
import {
  actAttendance,
  attendanceActions,
  attendanceFor,
  isAttendanceAction,
  noteSignIn,
  type AttendancePolicy,
  type SignIn,
} from './attendance.ts';
import { assertInvitedSeat, beginTrial, planNotice } from './billing.ts';
import { chatwootPlatform, isProduction, signupOpen } from './config.ts';
import { checkoutRef } from './connector.ts';
import { reading, scoped, type Transaction } from './db.ts';
import { actConversation, conversationActions, noticesFor } from './conversation-actions.ts';
import { isHere, onDuty } from './next-person.ts';
import { type AwayReply, checkIn } from './routing.ts';
import { closeFiles } from './exports.ts';
import { actDeal, dealActions } from './deals.ts';
import { seedExample } from './fixtures.ts';
import { ClientError, timeZone, uuid } from './http.ts';
import { countQueues } from './inbox.ts';
import { enqueue } from './jobs.ts';
import { commerceKey } from './integrations.ts';
import { cancelInvitation, invitationsFor, invite, listInvitations, useInvitation } from './invitations.ts';
import { learningFor } from './learning.ts';
import { limit, limitAction } from './limits.ts';
import { receiveMerchant, signMerchant } from './merchant.ts';
import { resumeOutreach, stopOutreach } from './outreach-stop.ts';
import { allowOpen, confirmWithSite, prepareOffer, quoteAction, requireOpportunity } from './offers.ts';
import type { PauseTarget, Trouble } from './operators.ts';
import {
  attributesInUse,
  type Details,
  detailsAction,
  detailsFromForm,
  detailsInput,
  inUse,
  noDetails,
  saveDetails,
} from './product-attributes.ts';
import { usualPermissions } from './permissions.ts';
import { memberPasswordLink, resetMember } from './recovery.ts';
import { readRemoval, removalNotices } from './meta-access.ts';
import { publicPages } from './service-pages.ts';
import { linkNotices, readLinkNotice, supportState } from './support.ts';
import { type Suspended, suspensionsOf } from './suspension.ts';
import { askedBroadcasts } from './broadcasts.ts';
import { paidUnder } from './deal-facts.ts';
import { listCategories, waitingCases } from './cases.ts';
import { spendingNotice } from './charges/watch.ts';
import { actSetup, readSetup, setupActions, usualWait } from './setup.ts';
import { actStaff, isStaffAction, staffActions } from './staff.ts';
import { listStages, stageByHand, stageInUse } from './stages.ts';
import { actTask, forAgent, isTaskAction, taskActions, tasksWith } from './tasks.ts';
import { seen } from './views.ts';
import { isZone } from './zones.ts';

const name = z.string().trim().min(1).max(140);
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
    /** A chat whose reply is overdue goes to the next free person. */
    reassign: z.boolean().optional(),
  })
  .refine(({ warningMinutes, escalationMinutes }) => warningMinutes < escalationMinutes);
export type EscalationPolicy = z.infer<typeof escalationPolicySchema>;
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
  ...dealActions,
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
    needsDispatch: z.boolean().optional(),
    priceUntil: z.iso.datetime({ offset: true }).nullable().optional(),
    inclusions: name.array().max(20).optional(),
    ...detailsInput,
  }),
  detailsAction,
  z.object({ action: z.literal('fulfil-limit'), minutes: z.number().int().min(5).max(43_200) }),
  z.object({ action: z.literal('attribution-window'), days: z.number().int().min(1).max(90) }),
  z.object({
    action: z.literal('stage'),
    opportunity: uuid,
    /** One stage of the business by its id, or the first one of a kind. */
    stage: z.union([z.enum(['New', 'Interested', 'Lost']), uuid]),
    reason: name.optional(),
    /** What a lost deal was about, when no offer says so. */
    product: uuid.optional(),
  }),
  z.object({ action: z.literal('undo-stage'), opportunity: uuid }),
  quoteAction,
  ...taskActions,
  ...conversationActions,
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
  ...staffActions,
  ...attendanceActions,
  z.object({ action: z.literal('digest'), on: z.boolean() }),
  z.object({ action: z.literal('phone-notices'), names: z.boolean() }),
  z.object({
    action: z.literal('alerts'),
    /** Null leaves it to the owners. */
    contact: z.string().min(1).max(100).nullable(),
    /** Null means that late follow-ups raise no alert. */
    lateFollowups: z.number().int().min(1).max(1000).nullable(),
  }),
  z.object({ action: z.literal('reset-authenticator'), member: z.string().min(1).max(100) }),
  z.object({ action: z.literal('password-link'), member: z.string().min(1).max(100) }),
  z.object({ action: z.literal('read-link-notice'), notice: uuid }),
  z.object({ action: z.literal('read-removal'), channel: uuid }),
]);
type Action = z.infer<typeof actions>;
type Product = Details & {
  id: string;
  name: string;
  amount: number;
  currency: string;
  sku: string;
  stock: number | null;
  needs_dispatch: boolean;
  price_until: string | null;
  inclusions: string[];
  /** The business's own website sets this item's name, price and stock. */
  managed: boolean;
  /** Which details the website sets as well: ids of attributes, `valid_for`, `link_en` or `link_ar`. */
  locked: string[];
  /**
   * The version now for sale, when it began, and who stands behind it: whoever saved the item, chose the website it comes
   * from, or made the key that a program wrote it with.
   */
  version: number;
  version_at: string;
  version_source: 'staff' | 'site' | 'api';
  approved_by: string | null;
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
  /** What it was paid under, and whose sale it is. */
  reference: string | null;
  owner: string | null;
};
type Staff = Pick<Membership, 'role' | 'deputy' | 'permissions'> & {
  user_id: string;
  name: string;
  scope: 'workspace' | 'teams';
  languages: ('en' | 'ar')[];
};
/** Everyone a chat can be handed to. Any member of staff who answers customers may see who is here. */
type Colleague = {
  user_id: string;
  name: string;
  languages: ('en' | 'ar')[];
  /** Would be given a new chat now. */
  here: boolean;
  away: boolean;
  /** Null where shifts are not used. */
  shift: 'on' | 'break' | 'off' | null;
  /** The teams whose conversations can be given to this person. Null when it can be any. */
  teams: string[] | null;
};
type Team = { id: string; name: string; members: string[] };
type ReminderAlert = {
  id: string;
  note: string;
  due_at: string;
  /** Null for a follow-up about the chat or the customer. */
  opportunity_id: string | null;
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
       where ((c.assignee=$1 or (c.assignee is null and $2::boolean and ${inScope('c')})) and e.warned_at is not null) or ($2::boolean and e.escalated_at is not null and ${inScope('c')})
       order by alerted_at desc,e.conversation_id limit 100`,
      [actor, canManage],
    )
  ).rows;
}

/** What this person may do outside any one business. */
/** What everyone should know about the service itself: work held by support, a business that is closing, and trouble to fix. */
async function careFor(tx: Transaction, workspace: string, role: Membership['role'], actor: string) {
  const leads = role === 'owner' || role === 'manager';
  const { rows } = await tx.query<{
    closing: string | null;
    pauses: { target: PauseTarget; reason: string }[];
    troubles: Trouble[];
    /** Who hears of trouble in this business, for those who lead it. */
    alerts: {
      people: { id: string; name: string }[];
      contact: string | null;
      lateFollowups: number | null;
    } | null;
    digest: boolean;
  }>(
    `select (select erase_at from workspace_closures) closing,
       (select coalesce(json_agg(json_build_object('target',target,'reason',reason) order by target),'[]') from service_pauses) pauses,
       array(select code from health_alerts where $2 and cleared_at is null order by opened_at,code) troubles,
       case when $2 then json_build_object('contact',alert_contact,'lateFollowups',late_followups,'people',
         (select coalesce(json_agg(json_build_object('id',a.user_id,'name',a.name)),'[]') from alert_people($1) a)) end alerts,
       exists(select 1 from memberships where workspace_id=$1 and user_id=$3 and digest) digest
     from workspaces where id=$1`,
    [workspace, leads, actor],
  );
  return rows[0];
}

async function rightsOf(tx: Transaction, actor: string, email?: string) {
  const { rows } = await tx.query<{ operator: boolean; mayOwn: boolean }>(
    `select is_operator($1) operator,($2::text is not null and owner_approved($2)) or owner_claimed($1) "mayOwn"`,
    [actor, email ?? null],
  );
  return rows[0];
}

/** An order named here is always included, so a checkout link opens however old the order is. */
async function snapshotOf(
  actor: string,
  workspace: string,
  {
    order,
    verifiedEmail,
    only,
    enrolled = false,
    signIn,
  }: {
    order?: string;
    verifiedEmail?: string;
    only?: string;
    enrolled?: boolean;
    /** The sign-in this comes from, which attendance writes down once. */
    signIn?: SignIn;
  } = {},
) {
  return reading(actor, workspace, async (directory) => {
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
    const stops = await suspensionsOf(directory);
    const stopOf = (id: string) => stops.find(({ workspace_id }) => workspace_id === id);
    // Whoever also works elsewhere goes on there, unless they ask for the stopped business by name.
    const active = workspace
      ? workspaces.find(({ id }) => id === workspace)
      : (workspaces.find(({ id }) => !stopOf(id)) ?? workspaces[0]);
    // At a client's own address a stranger gets an empty account, not an error page.
    if (workspace && !active && !only) throw new ClientError(403, 'denied');
    const rights = {
      enrolled,
      signedIn: signIn && new Date(signIn.createdAt).toISOString(),
      ...(await rightsOf(directory, actor, verifiedEmail)),
    };
    const nothing = { workspaces, active: null, viewer: actor, invited, rights };
    if (!active) return { ...nothing, suspended: null };
    const stop = stopOf(active.id);
    if (stop) {
      const suspended: Suspended = {
        id: active.id,
        name: active.name,
        reason: stop.reason,
        since: stop.suspended_at.toISOString(),
        contact: null,
      };
      return { ...nothing, suspended };
    }
    await directory.query("select set_config('crm.workspace', $1, true)", [active.id]);
    const checked = await membership(directory, active.id, actor);
    const assignment = checked.role === 'agent' ? actor : null;
    const canReadInbox = readsInbox(checked.role);
    if (checked.role === 'support') await auditOnce(directory, active.id, actor, 'support.opened', active.id);
    const escalationAlerts = await escalationAlertsFor(directory, actor, checked.role);
    const policies =
      checked.role === 'owner'
        ? (
            await directory.query<{
              escalation_policy: EscalationPolicy;
              attendance_policy: AttendancePolicy;
            }>('select escalation_policy,attendance_policy from workspaces where id=$1', [active.id])
          ).rows[0]
        : null;
    const attendance = await attendanceFor(directory, checked, actor);
    const attributes = await attributesInUse(directory);
    const products = (
      await directory.query<Product>(
        `select p.id,p.name,p.sku,p.amount,p.currency,p.stock,p.needs_dispatch,p.price_until,p.inclusions,
           p.source_id is not null managed,p.attributes,p.valid_for,p.link_en,p.link_ar,
           case when p.source_id is null then '{}' else p.site_sets end locked,
           v.version,v.seen_at version_at,v.source version_source,m.name approved_by
         from products p join lateral (select version,seen_at,source,approved_by from product_versions
             where (workspace_id,product_id)=(p.workspace_id,p.id) order by version desc limit 1) v on true
           left join integrations i on (i.workspace_id,i.id)=(p.workspace_id,p.source_id)
           left join memberships m on (m.workspace_id,m.user_id)=
             (p.workspace_id,case when p.source_id is null then v.approved_by else i.confirmed_by end)
         where p.active order by p.amount,p.id`,
      )
    ).rows.map((item) => inUse(attributes, item));
    const orderJoin = `from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)`;
    const orders = (
      await directory.query<Order>(
        `select o.ref,q.id quote_id,q.opportunity_id,o.status,q.name,q.amount,q.currency,o.refunded,q.expires_at,o.settled_at,
        case when o.settled_at is not null then ${paidUnder('o')} end reference,
        (select m.name from memberships m where (m.workspace_id,m.user_id)=(o.workspace_id,o.owner_id)) "owner"
      ${orderJoin} where ${inScope('c')}
      order by coalesce(o.ref=$1,false) desc,q.created_at desc limit 100`,
        [order ?? null],
      )
    ).rows;
    const counts = canReadInbox ? await countQueues(directory, checked, actor) : null;
    const staff = ['owner', 'manager'].includes(checked.role)
      ? (
          await directory.query<Staff>(
            `select user_id,name,role,deputy,permissions,scope,languages from memberships m
      where workspace_id=$1 and revoked_at is null and ${isColleague('m')} order by name,user_id`,
            [active.id],
          )
        ).rows
      : [];
    const teams = ['owner', 'manager'].includes(checked.role)
      ? (
          await directory.query<Team>(
            `select t.id,t.name,coalesce(array_agg(m.user_id order by m.user_id) filter(where m.user_id is not null),'{}') members
      from teams t left join team_members m on (m.workspace_id,m.team_id)=(t.workspace_id,t.id)
      where t.archived_at is null and ${isOwnTeam('t')} group by t.id,t.name order by lower(t.name),t.id`,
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
    const reviews = ['owner', 'manager'].includes(checked.role)
      ? (await directory.query<{ count: number }>(`select ${waitingReviews('$1')} count`, [actor])).rows[0]
          .count
      : 0;
    const reminderAlerts = canReadInbox
      ? (
          await directory.query<ReminderAlert>(
            `select t.id,t.note,t.due_at,p.id opportunity_id,c.id conversation_id from ${tasksWith()}
      where t.status='scheduled' and t.notified_at is not null and t.due_at<=now()
      and ${forAgent('$1')} and ${inScope('c')} order by t.due_at,t.id limit 50`,
            [assignment],
          )
        ).rows
      : [];
    const owns = checked.role === 'owner';
    const works = worksInbox(checked.role);
    const colleagues = works
      ? (
          await directory.query<Colleague>(
            `select user_id,name,languages,away_since is not null away,
               away_since is null and ${onDuty('m')}
                 and (user_id=$2 or ${isHere('m')}) here,
               case when $3 then coalesce((select case when s.on_break_since is null then 'on' else 'break' end from shifts s
                 where (s.workspace_id,s.user_id)=(m.workspace_id,m.user_id) and s.ended_at is null and s.flagged_at is null),'off') end shift,
               ${givenIn('m')} teams
             from memberships m where workspace_id=$1 and revoked_at is null and role<>'finance' and ${isColleague('m')}
             order by name,user_id`,
            [active.id, actor, !!attendance],
          )
        ).rows
      : [];
    const routing = owns
      ? (
          await directory.query<{ autoAssign: boolean; awayReply: AwayReply | null }>(
            'select auto_assign "autoAssign",away_reply "awayReply" from workspaces where id=$1',
            [active.id],
          )
        ).rows[0]
      : null;
    const archivedTeams = owns
      ? (
          await directory.query<Pick<Team, 'id' | 'name'>>(
            'select id,name from teams where archived_at is not null order by lower(name),id',
          )
        ).rows
      : [];
    const notices = await noticesFor(directory, actor, checked);
    // Every page asks this again and again, and most answers name nobody.
    if (escalationAlerts.length || reminderAlerts.length || notices.some(({ name }) => name))
      await seen(directory, active.id, actor, 'list', 'alerts');
    return {
      stages: await listStages(directory),
      caseCategories: canReadInbox ? await listCategories(directory) : [],
      /** Open cases that wait for this person, and how many of them are late. */
      cases: works ? await waitingCases(directory, actor) : { count: 0, overdue: 0 },
      colleagues,
      routing,
      notices,
      invited,
      rights,
      viewer: actor,
      /** Lessons this person finished, and what the business uses that has lessons of its own. */
      learning: await learningFor(directory, actor, checked),
      suspended: null,
      workspaces,
      support: await supportState(directory, actor, checked.role),
      /** Broadcasts that wait for this owner's word. */
      broadcasts: owns ? await askedBroadcasts(directory) : 0,
      linkNotices: owns ? await linkNotices(directory, active.id, actor) : [],
      /** Channels that Meta says are no longer ours to use. */
      removals: owns ? await removalNotices(directory, active.id, actor) : [],
      invitations: owns ? await listInvitations(directory) : [],
      setup: owns ? await readSetup(directory, active.id) : null,
      active: checked,
      counts,
      /** Whether people can comment somewhere, and how many comments wait. */
      comments: canReadInbox ? await commentCount(directory) : null,
      /** What the reply checks found and nobody has settled. */
      reviews,
      care: await careFor(directory, active.id, checked.role, actor),
      plan: owns ? await planNotice(directory, active.id) : null,
      spending: owns || checked.role === 'manager' ? await spendingNotice(directory, active.id) : null,
      teams,
      archivedTeams,
      channels,
      reminderAlerts,
      products,
      attributes,
      orders,
      staff,
      escalationAlerts,
      escalationPolicy: policies?.escalation_policy ?? null,
      attendance,
      attendancePolicy: policies?.attendance_policy ?? null,
    };
  });
}

export type Snapshot = Awaited<ReturnType<typeof snapshotOf>>;

export async function readWorkspace(...asked: Parameters<typeof snapshotOf>): Promise<Snapshot> {
  const snapshot = await snapshotOf(...asked);
  if (snapshot.suspended) {
    const pages = await publicPages();
    return { ...snapshot, suspended: { ...snapshot.suspended, contact: pages?.details.email || null } };
  }
  if (snapshot.active && snapshot.active.role !== 'support') await checkIn(snapshot.active.id, asked[0]);
  const signIn = asked[2]?.signIn;
  if (snapshot.active && snapshot.attendance && signIn)
    await noteSignIn(asked[0], snapshot.active.id, signIn);
  return snapshot;
}

export async function actWorkspace(
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified?: boolean;
  },
  workspace: string,
  action: Action,
) {
  const actor = user.id;
  await limitAction(action.action, actor);
  if (action.action === 'create') {
    const id = action.request ?? crypto.randomUUID();
    return scoped(actor, id, async (tx) => {
      if (!signupOpen()) {
        // Closed registration lets invited staff in, and that alone must not let them open a business.
        const owns = await tx.query(
          "select 1 from memberships where user_id=$1 and role='owner' and not deputy and revoked_at is null",
          [actor],
        );
        const approved =
          !owns.rows.length &&
          (
            await tx.query<{ used: boolean }>(
              'select use_owner_claim($1) or ($2::text is not null and use_owner_approval($2)) used',
              [actor, user.emailVerified ? user.email : null],
            )
          ).rows[0].used;
        if (!owns.rows.length && !approved) throw new ClientError(403, 'signupClosed');
      }
      // A browser that never saw the answer sends the same request again and gets the same workspace.
      const created = await tx.query(
        `insert into workspaces (id,name,locale,currency,time_zone,completion_stage,pipeline,fulfil_minutes)
         values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (id) do nothing returning id`,
        [
          id,
          action.name,
          action.locale,
          action.currency,
          action.timeZone,
          action.template === 'education' ? 'Active' : 'Fulfilled',
          action.template === 'blank' ? null : action.template,
          usualWait(action.template === 'education'),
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
      await beginTrial(tx, id);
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
  if (action.action === 'password-link') {
    await limit('recovery', actor);
    return memberPasswordLink(actor, workspace, action.member);
  }
  if (action.action === 'join') {
    return scoped(
      actor,
      workspace,
      async (tx) => {
        const role = await useInvitation(tx, user, action);
        await assertInvitedSeat(tx, workspace, actor, role === 'owner');
        const { rows: joined } = await tx.query(
          `insert into memberships (workspace_id,user_id,role,name,permissions)
        select $1::uuid,$2::text,$3::text,$4::text,$5::text[] where not exists (
          select 1 from memberships where workspace_id=$1 and user_id=$2 and revoked_at is null
        )
        on conflict (workspace_id,user_id) do update set role=excluded.role,name=excluded.name,revoked_at=null,
          permissions=excluded.permissions,deputy=false,
          scope=case when excluded.role='manager' then memberships.scope else 'workspace' end
        where memberships.revoked_at is not null returning role`,
          [workspace, actor, role, user.name, usualPermissions(role)],
        );
        if (joined.length) {
          // Somebody who worked here before finds their teams again, except in finance, which has none.
          if (role === 'finance') await tx.query('delete from team_members where user_id=$1', [actor]);
          await closeFiles(tx, workspace, [actor]);
          // The operator prepared this business. Its trial starts now, with the first person who can use it.
          if (role === 'owner') await beginTrial(tx, workspace);
        }
        await audit(tx, workspace, actor, 'invitation.accepted', actor);
        return { id: workspace };
      },
      'join',
    );
  }
  if (action.action === 'digest')
    // Everyone on the staff may choose this for themselves, finance included. A visiting operator has no row to change.
    return scoped(
      actor,
      workspace,
      async (tx) => {
        const { rows } = await tx.query(
          'update memberships set digest=$3 where workspace_id=$1 and user_id=$2 and revoked_at is null returning user_id',
          [workspace, actor, action.on],
        );
        if (!rows.length) throw new ClientError(403, 'denied');
        return { id: actor };
      },
      'digest',
    );
  if (isStaffAction(action)) return actStaff(actor, workspace, action);
  if (isAttendanceAction(action)) return actAttendance(actor, workspace, action);
  if (action.action === 'quote') return prepareOffer(actor, workspace, action);
  // Outside the sending transaction, because the website is asked over the network.
  if (action.action === 'reply' && !action.private) await confirmWithSite(actor, workspace, action);
  if (action.action === 'sandbox-payment') {
    if (isProduction()) throw new ClientError(404, 'missing');
    const event = await scoped(
      actor,
      workspace,
      async (tx) => {
        const member = await membership(tx, workspace, actor);
        if (!['owner', 'manager'].includes(member.role)) throw new ClientError(403, 'denied');
        const offer = (
          await tx.query<{ amount: number; currency: string; sent_at: Date | null }>(
            `select q.amount,q.currency,o.sent_at from orders o join quotes q
        on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
        join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
        join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
        where o.ref=$1 and ${inScope('c')}`,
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
        case 'phone-notices': {
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          const { rows } = await tx.query<{ names: boolean }>(
            `update workspaces w set names_in_notices=$2 from workspaces o where w.id=$1 and o.id=w.id
             returning o.names_in_notices names`,
            [workspace, action.names],
          );
          if (rows[0].names !== action.names)
            await audit(tx, workspace, actor, 'workspace.phone-notices', workspace, {
              before: { names: rows[0].names },
              after: { names: action.names },
            });
          return { id: workspace };
        }
        case 'alerts': {
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          const { rows: able } = await tx.query(
            `select 1 from memberships where workspace_id=$1 and user_id=$2 and revoked_at is null
               and role in ('owner','manager')`,
            [workspace, action.contact],
          );
          if (action.contact && !able.length) throw new ClientError(422, 'alertsNobody');
          const after = { contact: action.contact, lateFollowups: action.lateFollowups };
          const { rows } = await tx.query<typeof after>(
            `update workspaces w set alert_contact=$2,late_followups=$3 from workspaces o where w.id=$1 and o.id=w.id
             returning o.alert_contact contact,o.late_followups "lateFollowups"`,
            [workspace, after.contact, after.lateFollowups],
          );
          if (rows[0].contact !== after.contact || rows[0].lateFollowups !== after.lateFollowups)
            await audit(tx, workspace, actor, 'workspace.alerts', workspace, { before: rows[0], after });
          return { id: workspace };
        }
        case 'invite': {
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          return invite(tx, workspace, actor, action.email, action.role);
        }
        case 'cancel-invitation':
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          return cancelInvitation(tx, workspace, actor, action.invitation);
        case 'read-link-notice':
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          await readLinkNotice(tx, workspace, actor, action.notice);
          return { id: action.notice };
        case 'read-removal':
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          await readRemoval(tx, workspace, actor, action.channel);
          return { id: action.channel };
        case 'pipeline':
        case 'test-channel':
        case 'skip-setup':
        case 'finish-setup':
          return actSetup(tx, member, actor, action);
        case 'opportunity':
        case 'deal-owner':
        case 'intent':
        case 'exclude':
        case 'include':
          return actDeal(tx, member, actor, action);
        case 'product':
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          {
            await tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [
              `product ${workspace} ${action.sku}`,
            ]);
            const { rows: held } = await tx.query<Details>(
              'select attributes,valid_for,link_en,link_ar from products where sku=$1 for update',
              [action.sku],
            );
            const details = await detailsFromForm(tx, held[0] ?? noDetails, action);
            // A live item from the business's website changes there. One left over from a removed connection is free.
            const saved = await tx.query<{ id: string }>(
              `insert into products (workspace_id,id,sku,name,amount,currency,needs_dispatch,price_until,inclusions,
                 attributes,valid_for,link_en,link_ar)
               values ($1,$2,$3,$4,$5,$6,coalesce($7::boolean,false),$8,coalesce($9::text[],'{}'),$11::jsonb,$12,$13,$14)
               on conflict (workspace_id,sku) do update set name=excluded.name,amount=excluded.amount,active=true,
                 currency=excluded.currency,updated_at=now(),source_id=null,
                 needs_dispatch=coalesce($7::boolean,products.needs_dispatch),
                 inclusions=coalesce($9::text[],products.inclusions),attributes=excluded.attributes,
                 valid_for=excluded.valid_for,link_en=excluded.link_en,link_ar=excluded.link_ar,
                 price_until=case when $10::boolean then excluded.price_until else products.price_until end
               where products.source_id is null or not products.active returning id`,
              [
                workspace,
                id,
                action.sku,
                action.name,
                action.amount,
                member.currency,
                action.needsDispatch ?? null,
                action.priceUntil ?? null,
                action.inclusions ?? null,
                action.priceUntil !== undefined,
                JSON.stringify(details.attributes),
                details.valid_for,
                details.link_en,
                details.link_ar,
              ],
            );
            const [item] = saved.rows;
            if (!item) throw new ClientError(409, 'managedOnSite');
            await audit(tx, workspace, actor, 'product', item.id);
            return { id: item.id };
          }
        case 'product-details':
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          await saveDetails(tx, workspace, actor, action);
          return { id: action.product };
        case 'fulfil-limit':
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          await tx.query('update workspaces set fulfil_minutes=$2 where id=$1', [workspace, action.minutes]);
          await audit(tx, workspace, actor, 'workspace.fulfil-limit', workspace, {
            after: { minutes: action.minutes },
          });
          return { id: workspace };
        case 'attribution-window': {
          if (member.role !== 'owner') throw new ClientError(403, 'denied');
          const { rows: before } = await tx.query<{ days: number }>(
            'select attribution_days days from workspaces where id=$1 for update',
            [workspace],
          );
          // Every report counts by it, so the log says what it was.
          if (before[0].days !== action.days) {
            await tx.query('update workspaces set attribution_days=$2 where id=$1', [workspace, action.days]);
            await audit(tx, workspace, actor, 'workspace.attribution-window', workspace, {
              before: { days: before[0].days },
              after: { days: action.days },
            });
          }
          return { id: workspace };
        }
        case 'stage': {
          const opportunity = await requireOpportunity(tx, action.opportunity);
          const to = await stageByHand(tx, action.stage, opportunity);
          const lost = to.kind === 'Lost';
          allowOpen(opportunity.stage, !lost);
          if (lost && !action.reason) throw new ClientError(400, 'invalid');
          // Pressed twice, it is one move, so Undo still goes back to where the deal was.
          if (to.id === opportunity.stage_id) return { id: action.opportunity };
          let closed = '';
          await tx.query('update opportunities set stage=$1,stage_id=$2,lost_reason=$3 where id=$4', [
            to.kind,
            to.id,
            lost ? action.reason : null,
            action.opportunity,
          ]);
          if (lost) {
            if (action.product) {
              const { rows } = await tx.query('select 1 from products where id=$1', [action.product]);
              if (!rows.length) throw new ClientError(404, 'missing');
            }
            await tx.query(
              `insert into opportunity_losses (workspace_id,id,opportunity_id,actor_id,reason,stage_id,product_id,owner_id)
            values ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [
                workspace,
                id,
                action.opportunity,
                actor,
                action.reason,
                opportunity.stage_id,
                action.product ?? null,
                opportunity.sales_owner ?? opportunity.assignee,
              ],
            );
            const { rows } = await tx.query<{ id: string }>(
              `update tasks set status='cancelled',reason='Opportunity closed',closed_at=now()
               where opportunity_id=$1 and status='scheduled' returning id`,
              [action.opportunity],
            );
            closed = rows.map((task) => task.id).join(' ');
            await stopOutreach(tx, { opportunity: action.opportunity }, 'closed', { by: actor });
          } else if (opportunity.stage === 'Lost') {
            await tx.query(
              `update opportunity_losses set reopened_at=now() where workspace_id=$1 and id=(
            select id from opportunity_losses where workspace_id=$1 and opportunity_id=$2
            order by lost_at desc,id desc limit 1) and reopened_at is null`,
              [workspace, action.opportunity],
            );
          }
          if (to.kind !== opportunity.stage)
            await stopOutreach(tx, { opportunity: action.opportunity }, 'movedOn', { automaticOnly: true });
          await audit(tx, workspace, actor, `opportunity.${to.kind}`, action.opportunity, {
            before: {
              stage: opportunity.stage,
              stageId: opportunity.stage_id,
              since: opportunity.since,
              ...(closed && { tasks: closed }),
            },
            after: { stage: to.kind, stageId: to.id },
            reason: action.reason,
          });
          return { id: action.opportunity };
        }
        case 'undo-stage': {
          const opportunity = await requireOpportunity(tx, action.opportunity);
          const { rows } = await tx.query<{
            id: string;
            detail: { before: { stage: string; stageId?: string; since?: string; tasks?: string } };
          }>(
            `select id,detail from (select id,actor,action,detail,occurred_at from tenant_audit
               where subject=$1 and action like 'opportunity.%' and detail->'after' ? 'stage'
               order by occurred_at desc,id limit 1) last
             where actor=$2 and occurred_at>now()-interval '10 minutes' and detail->'after'->>'stage'=$3
               and coalesce(detail->'after'->>'stageId',$4)=$4
               and action not in ('opportunity.undone','opportunity.moved')`,
            [action.opportunity, actor, opportunity.stage, opportunity.stage_id],
          );
          const [move] = rows;
          if (!move) throw new ClientError(409, 'cannotUndo');
          const { before } = move.detail;
          const back = await stageInUse(tx, before.stage, before.stageId);
          // A slip does not qualify a deal, so the mark that this very move set goes with it. The deal has stood where it
          // was all along.
          await tx.query(
            `update opportunities set stage=$2,stage_id=$3,lost_reason=case when $2='Lost' then (select reason
                 from opportunity_losses where opportunity_id=$1 order by lost_at desc,id desc limit 1) end,
               qualified_at=nullif(qualified_at,(select occurred_at from tenant_audit where workspace_id=$4 and id=$5)),
               stage_changed_at=coalesce($6::timestamptz,stage_changed_at)
             where id=$1`,
            [action.opportunity, back.kind, back.id, workspace, move.id, before.since ?? null],
          );
          if (opportunity.stage === 'Lost') {
            // A slip of the hand is not a lost sale, so it leaves the loss report too.
            await tx.query(
              `delete from opportunity_losses where id=(select id from opportunity_losses where opportunity_id=$1
                 order by lost_at desc,id desc limit 1)`,
              [action.opportunity],
            );
            await tx.query(
              "update tasks set status='scheduled',reason=null,closed_at=null where id=any($1::uuid[]) and status='cancelled'",
              [before.tasks?.split(' ') ?? []],
            );
            await resumeOutreach(tx, workspace, { opportunity: action.opportunity }, 'closed', actor);
          } else if (before.stage === 'Lost')
            await tx.query(
              `update opportunity_losses set reopened_at=null where id=(select id from opportunity_losses
                 where opportunity_id=$1 order by lost_at desc,id desc limit 1)`,
              [action.opportunity],
            );
          await audit(tx, workspace, actor, 'opportunity.undone', action.opportunity, {
            before: { stage: opportunity.stage },
            after: { stage: before.stage },
          });
          return { id: action.opportunity };
        }
        default:
          return isTaskAction(action)
            ? actTask(tx, member, actor, action)
            : actConversation(tx, member, actor, action);
      }
    },
    action.action,
  );
}
