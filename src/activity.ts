import { z } from 'zod';
import { auditOnce, membership } from './access.ts';
import { scoped } from './db.ts';
import { ClientError } from './http.ts';
import { cursor, encodeCursor } from './inbox.ts';
import { type HandedOver, handedOver } from './trail.ts';

/** The first match names an entry. Each name has its own sentence in both languages, under `did_`. */
const names = [
  ['access.denied', 'denied', 'access'],
  ['access.notice_read', 'noticeRead', 'access'],
  ['channel.notice_read', 'removalRead', 'access'],
  ['activity.viewed', 'activity', 'access'],
  ['contact.viewed', 'contactOpened', 'access'],
  ['views.viewed', 'viewsOpened', 'access'],
  ['views.keep', 'viewsKept', 'settings'],
  ['attachment.download_authorized', 'fileOpened', 'access'],
  ['report.', 'reportOpened', 'access'],
  ['export.requested', 'exportMade', 'access'],
  ['export.downloaded', 'exportTaken', 'access'],
  ['export.discarded', 'exportDropped', 'access'],
  ['support.opened', 'supportOpened', 'access'],
  ['support.requested', 'supportAsked', 'access'],
  ['support.', 'supportChanged', 'access'],
  ['operator.password_link', 'supportPassword', 'access'],
  ['operator.business_created', 'created', 'settings'],
  ['operator.admin_invited', 'adminInvited', 'people'],
  ['operator.limits', 'limitsSet', 'settings'],
  ['operator.suspended', 'suspended', 'access'],
  ['operator.restored', 'unsuspended', 'access'],
  ['operator.', 'operator', 'access'],
  ['invitation.issued', 'invited', 'people'],
  ['invitation.accepted', 'joined', 'people'],
  ['invitation.cancelled', 'uninvited', 'people'],
  ['staff.revoked', 'staffRemoved', 'people'],
  ['staff.authenticator_reset', 'staffReset', 'people'],
  ['staff.password_link', 'staffPassword', 'people'],
  ['staff.away.set', 'staffAwaySet', 'people'],
  ['staff.back.set', 'staffBackSet', 'people'],
  ['staff.sharing', 'staffSharing', 'people'],
  ['staff.away', 'staffAway', 'people'],
  ['staff.back', 'staffBack', 'people'],
  ['staff.languages', 'staffLanguages', 'people'],
  ['staff.scope', 'staffScope', 'people'],
  ['staff.role', 'staffRole', 'people'],
  ['staff.permissions', 'staffRights', 'people'],
  ['staff.teams', 'staffTeams', 'people'],
  ['staff.ownership', 'staffOwner', 'people'],
  ['shift.started', 'shiftStarted', 'people'],
  ['shift.ended', 'shiftEnded', 'people'],
  ['shift.break', 'shiftBreak', 'people'],
  ['shift.returned', 'shiftReturned', 'people'],
  ['shift.flagged', 'shiftFlagged', 'people'],
  ['shift.correction_asked', 'shiftAsked', 'people'],
  ['shift.corrected', 'shiftCorrected', 'people'],
  ['shift.correction_refused', 'shiftRefused', 'people'],
  ['team.archived', 'teamArchived', 'people'],
  ['team.restored', 'teamRestored', 'people'],
  ['team.', 'staffScope', 'people'],
  ['lesson.suggested', 'lessonSuggested', 'people'],
  ['lesson.taken_back', 'lessonTakenBack', 'people'],
  ['contact.erased', 'contactErased', 'customers'],
  ['contact.merged', 'contactsMerged', 'customers'],
  ['contact.unmerged', 'contactsUnmerged', 'customers'],
  ['contact.kept_apart', 'contactsApart', 'customers'],
  ['contact.suggested_again', 'contactsAgain', 'customers'],
  ['contact.', 'contactChanged', 'customers'],
  ['account.', 'account', 'customers'],
  ['consent.', 'consent', 'customers'],
  ['reply', 'reply', 'customers'],
  ['note', 'note', 'customers'],
  ['attachment.', 'fileAdded', 'customers'],
  ['delivery.', 'delivery', 'customers'],
  ['conversation.routed', 'routed', 'customers'],
  ['conversation.assigned', 'assigned', 'customers'],
  ['conversation.taken', 'assigned', 'customers'],
  ['conversation.resolved', 'chatClosed', 'customers'],
  ['conversation.reopened', 'chatOpened', 'customers'],
  ['conversation.', 'chatChanged', 'customers'],
  ['comments.topic.', 'commentTopic', 'automatic'],
  ['comments.reply', 'commentAnswered', 'customers'],
  ['comments.private', 'commentAnswered', 'customers'],
  ['comments.delete', 'commentDeleted', 'customers'],
  ['comments.erased', 'commentErased', 'customers'],
  ['comments.', 'commentHandled', 'customers'],
  ['transcript.', 'transcript', 'customers'],
  ['case.opened', 'caseOpened', 'customers'],
  ['case.closed', 'caseClosed', 'customers'],
  ['case.', 'caseChanged', 'customers'],
  ['opportunity.excluded', 'dealExcluded', 'sales'],
  ['opportunity.included', 'dealIncluded', 'sales'],
  ['opportunity.owner', 'dealOwner', 'sales'],
  ['opportunity.source', 'dealSource', 'sales'],
  ['opportunity', 'deal', 'sales'],
  ['quote', 'offer', 'sales'],
  ['followup', 'task', 'sales'],
  ['task.', 'task', 'sales'],
  ['payment.claimed', 'paymentClaimed', 'sales'],
  ['payment.not_found', 'paymentMissed', 'sales'],
  ['payment', 'payment', 'sales'],
  ['order.owner_asked', 'ownerAsked', 'sales'],
  ['order.owner_changed', 'ownerChanged', 'sales'],
  ['order.owner_refused', 'ownerRefused', 'sales'],
  ['order.source_matched', 'sourceMatched', 'sales'],
  ['target.', 'target', 'sales'],
  ['commission.closed', 'commissionClosed', 'sales'],
  ['commission.', 'commission', 'sales'],
  ['refund', 'refund', 'sales'],
  ['fulfilment', 'order', 'sales'],
  ['dispatch', 'order', 'sales'],
  ['expiry', 'order', 'sales'],
  ['sales.', 'repair', 'sales'],
  ['stock.', 'stock', 'sales'],
  ['product', 'product', 'sales'],
  ['catalogue.', 'catalogue', 'sales'],
  ['campaign.', 'spend', 'sales'],
  ['spend.', 'spend', 'sales'],
  ['rate.', 'rate', 'sales'],
  ['spending.told', 'spendingTold', 'automatic'],
  ['spending.', 'spending', 'settings'],
  ['price.', 'spending', 'settings'],
  ['prices.', 'spending', 'settings'],
  ['allowance.', 'spending', 'settings'],
  ['invoice.', 'invoice', 'settings'],
  ['outreach.planned', 'outreachPlanned', 'automatic'],
  ['outreach.agreed', 'outreachAgreed', 'automatic'],
  ['outreach.cancelled', 'outreachCancelled', 'automatic'],
  ['outreach.send', 'outreachRan', 'automatic'],
  ['outreach.stop', 'outreachRan', 'automatic'],
  ['outreach.task', 'outreachRan', 'automatic'],
  ['outreach.rule_', 'reminderRule', 'automatic'],
  ['outreach.', 'outreachChanged', 'automatic'],
  ['broadcast.approved', 'broadcastApproved', 'automatic'],
  ['broadcast.stopped', 'broadcastStopped', 'automatic'],
  ['broadcast.returned', 'broadcastReturned', 'automatic'],
  ['broadcast.', 'broadcastChanged', 'automatic'],
  ['agent.saved', 'agentSaved', 'automatic'],
  ['agent.discarded', 'agentSaved', 'automatic'],
  ['agent.published', 'agentPublished', 'automatic'],
  ['agent.restored', 'agentRestored', 'automatic'],
  ['agent.removed', 'agentRemoved', 'automatic'],
  ['agent.mode', 'agentMode', 'automatic'],
  ['agent.topic.approved', 'topicApproved', 'automatic'],
  ['agent.topic.withdrawn', 'topicWithdrawn', 'automatic'],
  ['agent.topic.', 'topicChanged', 'automatic'],
  ['agent.test.', 'agentTested', 'automatic'],
  ['agent.answered', 'agentAnswered', 'customers'],
  ['agent.handed_over', 'agentHandedOver', 'customers'],
  ['agent.restarted', 'agentStartedAgain', 'customers'],
  ['agent.noted', 'agentNoted', 'customers'],
  ['agent.judged', 'exampleJudged', 'automatic'],
  ['ai.drafted', 'aiDraft', 'automatic'],
  ['ai.', 'aiChanged', 'automatic'],
  ['linked.', 'aiAccount', 'automatic'],
  ['answer.', 'answer', 'automatic'],
  ['link.', 'link', 'automatic'],
  ['image.', 'image', 'automatic'],
  ['review.', 'review', 'automatic'],
  ['quality.', 'quality', 'settings'],
  ['workspace.create', 'created', 'settings'],
  ['workspace.restored', 'restored', 'settings'],
  ['workspace.', 'business', 'settings'],
  ['business', 'business', 'settings'],
  ['setup.', 'setup', 'settings'],
  ['stage.', 'stages', 'settings'],
  ['starter.', 'starterContent', 'settings'],
  ['case_category.', 'caseCategories', 'settings'],
  ['saved_reply.', 'savedReply', 'settings'],
  ['saved_view.', 'savedView', 'settings'],
  ['attribute.', 'attribute', 'settings'],
  ['field.', 'field', 'settings'],
  ['channel.access-removed', 'channelEnded', 'settings'],
  ['channel.move-approved', 'channelMove', 'settings'],
  ['label.', 'label', 'settings'],
  ['subject.', 'subject', 'settings'],
  ['channel.', 'channel', 'settings'],
  ['ads.', 'adAccounts', 'settings'],
  ['conversions.', 'conversions', 'settings'],
  ['integration.', 'connection', 'settings'],
  ['developer.', 'developer', 'settings'],
  ['branding.', 'look', 'settings'],
  ['address.', 'look', 'settings'],
  ['health.told', 'alertTold', 'automatic'],
  ['billing.owners_told', 'planTold', 'automatic'],
  ['billing.', 'billing', 'settings'],
  ['data.', 'data', 'settings'],
  ['retention.', 'data', 'settings'],
] as const;
export const topics = ['access', 'people', 'customers', 'sales', 'automatic', 'settings'] as const;
export type Topic = (typeof topics)[number];
export type Did = (typeof names)[number][1];

export const describe = (action: string): Did | undefined =>
  names.find(([start]) =>
    start.endsWith('.') ? action.startsWith(start) : `${action}.`.startsWith(`${start}.`),
  )?.[1];

/** The names above, in order, as one SQL expression, so the filter and the wording cannot disagree. */
const topicOf = `case ${names
  .map(([start, , topic]) =>
    start.endsWith('.')
      ? `when a.action like '${start.replace('_', '\\_')}%' then '${topic}'`
      : `when a.action='${start}' or a.action like '${start.replace('_', '\\_')}.%' then '${topic}'`,
  )
  .join(' ')} else 'settings' end`;

export const activityFilters = z.object({
  topic: z.enum(topics).optional(),
  person: z.string().max(100).optional(),
  cursor: cursor.optional(),
});

export type Entry = {
  id: string;
  at: string;
  did: Did | null;
  action: string;
  /** Null for work that this service did by itself. */
  person: string | null;
  by: 'person' | 'support' | 'website' | 'program' | 'service';
  /** The member or team it was done to, when that is not the person who did it. */
  about: string | null;
  /** What support gave as its reason, which the business may read, or why somebody's hours were or were not corrected. */
  reason: string | null;
  link: { customer?: string; chat?: string } | null;
  /** Who had the chat and who has it now. Null for other entries and for those older than this record. */
  change: (HandedOver & { sale?: true }) | null;
  /** What somebody was and what they became. Null for other entries. */
  role: { from: StaffRole; to: StaffRole } | null;
  /** What a member may see and do from then on. The lists are joined with commas. Null for other entries. */
  now: { role?: StaffRole; scope?: 'workspace' | 'teams'; teams?: string; permissions?: string } | null;
};
type StaffRole = 'owner' | 'admin' | 'manager' | 'agent' | 'finance';
type Row = {
  id: string;
  at: string;
  actor: string;
  action: string;
  name: string | null;
  about: string | null;
  reason: string | null;
  customer: string | null;
  chat: string | null;
  change: Entry['change'];
  role: Entry['role'];
  now: Entry['now'];
};
/** The same for the owner of a paid order, where nobody is nobody and not the shared queue. */
const sellerIn = (side: string) => `(select s.name from memberships s
  where s.workspace_id=a.workspace_id and s.user_id=a.detail->'${side}'->>'owner')`;
const soldBy = `case when a.action in ('order.owner_asked','order.owner_changed') then json_build_object(
  'from',${sellerIn('before')},'to',${sellerIn('after')},'team',null,'sale',true) end`;
const pageSize = 50;

export const readActivity = (actor: string, workspace: string, filters: z.infer<typeof activityFilters>) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (role !== 'owner') throw new ClientError(403, 'denied');
      const { topic = null, person = null, cursor: [before, after] = [null, null] } = filters;
      if (!before) await auditOnce(tx, workspace, actor, 'activity.viewed', workspace);
      const { rows } = await tx.query<Row>(
        `select a.id,to_char(a.occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at,a.actor,a.action,m.name,
           coalesce((select s.name from memberships s where s.workspace_id=a.workspace_id and s.user_id=a.subject and a.subject<>a.actor),
             (select g.name from teams g where g.workspace_id=a.workspace_id and g.id::text=a.subject)) about,
           case when a.action in ('operator.password_link','operator.suspended') or a.action like 'shift.%' then a.detail->>'reason' end reason,
           (select c.id from contacts c where c.workspace_id=a.workspace_id and c.id::text=a.subject) customer,
           (select c.id from conversations c where c.workspace_id=a.workspace_id and c.id::text=a.subject) chat,
           coalesce(${handedOver},${soldBy}) change,
           case when a.action in ('staff.role','staff.ownership') and a.detail->'before'->>'role'<>a.detail->'after'->>'role'
             then json_build_object('from',a.detail->'before'->>'role','to',a.detail->'after'->>'role') end role,
           case when a.action in ('staff.role','staff.teams','staff.permissions') then a.detail->'after' end now
         from tenant_audit a left join memberships m on m.workspace_id=a.workspace_id and m.user_id=a.actor
         where a.workspace_id=$1 and ($2::text is null or ${topicOf}=$2::text) and ($3::text is null or a.actor=$3::text)
           and ($4::timestamptz is null or (a.occurred_at,a.id)<($4::timestamptz,$5::uuid))
         order by a.occurred_at desc,a.id desc limit ${pageSize + 1}`,
        [workspace, topic, person, before, after],
      );
      const { rows: people } = await tx.query<{ id: string; name: string }>(
        'select user_id id,name from memberships where workspace_id=$1 order by name,user_id',
        [workspace],
      );
      const entries: Entry[] = rows
        .slice(0, pageSize)
        .map(({ id, at, actor: who, action, name, about, reason, customer, chat, change, role, now }) => ({
          id,
          at,
          action,
          about,
          reason,
          did: describe(action) ?? null,
          person: name,
          by: name
            ? 'person'
            : who === 'merchant'
              ? 'website'
              : who.startsWith('key:')
                ? 'program'
                : who === 'system' || !who
                  ? 'service'
                  : 'support',
          link: customer ? { customer } : chat ? { chat } : null,
          change,
          role,
          now,
        }));
      const last = entries.at(-1);
      return {
        rows: entries,
        people,
        next: rows.length > pageSize && last ? encodeCursor(last.at, last.id) : null,
      };
    },
    'activity.read',
  );
export type Activity = Awaited<ReturnType<typeof readActivity>>;
