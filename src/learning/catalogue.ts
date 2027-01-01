import type { Membership } from '../access.ts';
import { can, type Permission } from '../permissions.ts';

/**
 * Each kind of user has a path of its own. An owner's second admin and a manager of single teams are two of them.
 * A visitor is an operator who was let in to help. A console learner runs the service.
 */
export const learners = [
  'owner',
  'admin',
  'manager',
  'lead',
  'agent',
  'finance',
  'visitor',
  'operator',
] as const;
export type Learner = (typeof learners)[number];
export type Member = Pick<Membership, 'role' | 'deputy' | 'scope' | 'permissions'>;

export function learnerOf({ role, deputy, scope }: Member): Learner {
  if (role === 'support') return 'visitor';
  if (role === 'owner') return deputy ? 'admin' : 'owner';
  if (role === 'manager') return scope === 'teams' ? 'lead' : 'manager';
  return role;
}

const owners: Learner[] = ['owner', 'admin'];
const bosses: Learner[] = [...owners, 'manager'];
const leads: Learner[] = [...bosses, 'lead'];
const inbox: Learner[] = [...leads, 'agent'];
const everyone: Learner[] = [...inbox, 'finance'];
const operator: Learner[] = ['operator'];

/** Each chapter is one file of scenes. */
export const chapters = [
  'start',
  'answer',
  'sell',
  'customers',
  'lead',
  'finance',
  'setup',
  'team',
  'channels',
  'ai',
  'systems',
  'visit',
  'console',
] as const;
export type Chapter = (typeof chapters)[number];

/** What has to be switched on in the business before a lesson is of use there. */
export const conditions = ['shifts', 'comments', 'email', 'suggestions', 'agent', 'businesses'] as const;
export type Condition = (typeof conditions)[number];

type More = {
  may?: Permission;
  when?: Condition;
  /** Goes up when the lesson teaches something new, so whoever finished the old one is told. */
  version?: number;
};
type Entry = More & {
  id: string;
  chapter: Chapter;
  /** The page it is about. The button in the head of that page opens it. */
  page: string;
  for: readonly Learner[];
  version: number;
};
const lesson = <const Id extends string>(
  id: Id,
  chapter: Chapter,
  page: string,
  who: readonly Learner[],
  more: More = {},
) => ({ id, chapter, page, for: who, version: 1, ...more });

const chat = '/inbox';
const customer = '/customers';
const set = (slug: string) => `/settings/${slug}`;

/** Every lesson, in the order of the work. Its name and its reason are `learn_` and `learnWhy_` in the words. */
export const lessons = [
  lesson('screen', 'start', '/today', everyone),
  lesson('money-line', 'start', '/today', inbox),
  lesson('find', 'start', '/today', everyone),
  lesson('comfort', 'start', '/settings', everyone),
  lesson('safe-account', 'start', '/settings', everyone),
  lesson('notices', 'start', set('device'), inbox),
  lesson('phone', 'start', set('device'), everyone),
  lesson('businesses', 'start', '/today', everyone, { when: 'businesses' }),

  lesson('today', 'answer', '/today', inbox),
  lesson('busy', 'answer', '/today', inbox),
  lesson('shift', 'answer', '/shift', inbox, { when: 'shifts' }),
  lesson('shift-fix', 'answer', '/shift', inbox, { when: 'shifts' }),
  lesson('inbox-order', 'answer', chat, inbox),
  lesson('filters', 'answer', chat, inbox),
  lesson('take-chat', 'answer', chat, inbox),
  lesson('read-chat', 'answer', chat, inbox),
  lesson('reply', 'answer', chat, inbox),
  lesson('not-sent', 'answer', chat, inbox),
  lesson('saved-replies', 'answer', chat, inbox),
  lesson('approved-files', 'answer', chat, inbox),
  lesson('suggestion', 'answer', chat, inbox, { when: 'suggestions' }),
  lesson('files', 'answer', chat, inbox),
  lesson('private-note', 'answer', chat, inbox),
  lesson('hand-over', 'answer', chat, inbox),
  lesson('email', 'answer', chat, inbox, { when: 'email' }),
  lesson('close-chat', 'answer', chat, inbox),
  lesson('comments', 'answer', '/comments', inbox, { when: 'comments' }),
  lesson('beside-agent', 'answer', chat, inbox, { when: 'agent' }),
  lesson('shortcuts', 'answer', chat, inbox),
  lesson('my-reviews', 'answer', '/today', ['agent']),

  lesson('opportunity', 'sell', chat, inbox),
  lesson('deal-stages', 'sell', chat, inbox),
  lesson('offer', 'sell', chat, inbox),
  lesson('offer-link', 'sell', chat, inbox),
  lesson('customer-sees', 'sell', chat, inbox),
  lesson('record-payment', 'sell', chat, inbox),
  lesson('says-paid', 'sell', chat, inbox),
  lesson('delivery', 'sell', chat, inbox),
  lesson('refund', 'sell', chat, inbox, { may: 'verify_payments' }),
  lesson('follow-up', 'sell', chat, inbox),
  lesson('tasks', 'sell', '/tasks', inbox),
  lesson('later', 'sell', chat, inbox),
  lesson('board', 'sell', '/sales', inbox),
  lesson('ask-sale', 'sell', '/sales', ['agent', 'lead', 'manager']),
  lesson('my-results', 'sell', '/sales/targets', inbox),

  lesson('find-customer', 'customers', customer, inbox),
  lesson('record', 'customers', customer, inbox),
  lesson('details', 'customers', customer, inbox),
  lesson('labels', 'customers', customer, inbox),
  lesson('consent', 'customers', customer, inbox),
  lesson('source', 'customers', customer, inbox),
  lesson('cases', 'customers', '/cases', inbox),
  lesson('same-person', 'customers', customer, inbox),
  lesson('private-files', 'customers', customer, inbox),
  lesson('remove-customer', 'customers', customer, owners),

  lesson('overview', 'lead', '/overview', leads),
  lesson('behind-number', 'lead', '/overview/records', leads),
  lesson('compare-team', 'lead', '/overview/team', leads),
  lesson('results', 'lead', '/overview/results', leads),
  lesson('stalled', 'lead', '/overview/stalled', leads),
  lesson('lost', 'lead', '/overview/losses', leads),
  lesson('campaigns', 'lead', '/overview/campaigns', leads),
  lesson('trace-sale', 'lead', '/overview/evidence', leads),
  lesson('advert-costs', 'lead', '/overview', bosses),
  lesson('confirm-payments', 'lead', '/sales/review', everyone, { may: 'verify_payments' }),
  lesson('decide-sale', 'lead', '/sales/owners', leads),
  lesson('review-replies', 'lead', '/review', leads),
  lesson('team-shifts', 'lead', '/shift/team', leads, { when: 'shifts' }),
  lesson('move-work', 'lead', '/tasks', leads),
  lesson('downloads', 'lead', '/downloads', everyone, { may: 'export_data' }),
  lesson('set-targets', 'lead', set('targets'), everyone, { may: 'change_targets' }),

  lesson('finance-today', 'finance', '/today', ['finance']),
  lesson('finance-sales', 'finance', '/sales', ['finance']),
  lesson('finance-targets', 'finance', '/sales/targets', ['finance']),

  lesson('open-workspace', 'setup', '/setup', owners),
  lesson('set-up-state', 'setup', set('overview'), leads),
  lesson('business-details', 'setup', set('workspace'), owners),
  lesson('look', 'setup', set('look'), owners),
  lesson('address', 'setup', set('address'), owners),
  lesson('catalogue', 'setup', set('catalogue'), everyone),
  lesson('import-items', 'setup', set('catalogue'), owners),
  lesson('stock', 'setup', set('catalogue'), bosses),
  lesson('attributes', 'setup', set('attributes'), leads),
  lesson('customer-fields', 'setup', set('fields'), leads),
  lesson('set-labels', 'setup', set('labels'), leads),
  lesson('set-stages', 'setup', set('stages'), leads),
  lesson('case-categories', 'setup', set('cases'), leads),
  lesson('rates', 'setup', set('rates'), leads),
  lesson('alerts', 'setup', set('alerts'), owners),
  lesson('starter', 'setup', set('starter'), owners),

  lesson('invite', 'team', set('team'), owners),
  lesson('rights', 'team', set('team'), owners),
  lesson('staff-access', 'team', set('team'), owners),
  lesson('admins', 'team', set('team'), owners),
  lesson('teams', 'team', set('teams'), owners),
  lesson('sharing', 'team', set('sharing'), leads),
  lesson('sharing-limits', 'team', set('sharing'), leads),
  lesson('hours', 'team', set('hours'), owners),
  lesson('shifts-on', 'team', set('shifts'), owners),
  lesson('commission', 'team', set('targets'), owners),
  lesson('quality-guide', 'team', set('quality'), inbox),

  lesson('channels', 'channels', set('channels'), owners),
  lesson('whatsapp', 'channels', set('channels'), owners),
  lesson('messenger', 'channels', set('channels'), owners),
  lesson('email-channel', 'channels', set('channels'), owners),
  lesson('web-telegram', 'channels', set('channels'), owners),
  lesson('live-check', 'channels', set('channels'), owners),
  lesson('old-chats', 'channels', set('channels'), owners),
  lesson('channel-voice', 'channels', set('channels'), owners),
  lesson('lost-channel', 'channels', set('channels'), owners),
  lesson('set-replies', 'channels', set('replies'), owners),
  lesson('answers', 'channels', set('answers'), inbox),
  lesson('links', 'channels', set('links'), inbox),
  lesson('library', 'channels', set('library'), inbox),
  lesson('comment-answers', 'channels', set('comments'), leads),
  lesson('auto-followups', 'channels', set('followups'), leads),
  lesson('reminders', 'channels', set('reminders'), leads),
  lesson('broadcasts', 'channels', set('broadcasts'), leads),
  lesson('outreach-history', 'channels', set('history'), leads),
  lesson('message-costs', 'channels', set('costs'), leads),
  lesson('invoices', 'channels', set('invoices'), leads),
  lesson('stop-all', 'channels', set('followups'), leads),

  lesson('ai-connect', 'ai', set('ai'), owners),
  lesson('ai-limits', 'ai', set('ai'), leads),
  lesson('agent-profile', 'ai', set('agent'), leads),
  lesson('agent-topics', 'ai', set('agent'), leads),
  lesson('agent-test', 'ai', set('agent-tests'), leads),
  lesson('agent-switch', 'ai', set('agent'), leads),
  lesson('accuracy', 'ai', set('accuracy'), leads),

  lesson('website', 'systems', set('connections'), owners),
  lesson('ad-accounts', 'systems', set('ad-accounts'), owners),
  lesson('sales-to-meta', 'systems', set('conversions'), owners),
  lesson('developers', 'systems', set('developers'), owners),
  lesson('plan', 'systems', set('plan'), owners),
  lesson('support-access', 'systems', set('support'), owners),
  lesson('activity', 'systems', set('activity'), owners),
  lesson('who-looked', 'systems', set('views'), owners),
  lesson('your-data', 'systems', set('data'), owners),
  lesson('close-business', 'systems', set('data'), ['owner']),

  lesson('visit', 'visit', '/today', ['visitor']),

  lesson('ops-health', 'console', '/operator', operator),
  lesson('ops-pause', 'console', '/operator', operator),
  lesson('ops-alerts', 'console', '/operator', operator),
  lesson('ops-owners', 'console', '/operator', operator),
  lesson('ops-open', 'console', '/operator/businesses', operator),
  lesson('ops-limits', 'console', '/operator/businesses', operator),
  lesson('ops-access', 'console', '/operator', operator),
  lesson('ops-income', 'console', '/operator/plans', operator),
  lesson('ops-plans', 'console', '/operator/plans', operator),
  lesson('ops-costs', 'console', '/operator/plans', operator),
  lesson('ops-pages', 'console', '/operator/pages', operator),
  lesson('ops-look', 'console', '/operator/look', operator),
  lesson('ops-examples', 'console', '/operator/examples', operator),
  lesson('ops-policy', 'console', '/operator/policy', operator),
  lesson('ops-ai', 'console', '/operator/ai', operator),
  lesson('ops-assistants', 'console', '/operator/assistants', operator),
  lesson('ops-approvals', 'console', '/operator/approvals', operator),
  lesson('ops-payments', 'console', '/operator/approvals', operator),
  lesson('ops-delivery', 'console', '/operator/delivery', operator),
  lesson('ops-device', 'console', '/operator/device', operator),
] satisfies readonly Entry[];

export type LessonId = (typeof lessons)[number]['id'];
export type Lesson = Entry & { id: LessonId };

/**
 * What each kind of user learns first, and in the first week. Whatever else is open to them belongs to the first month.
 * A lesson that needs a right or a feature is left out until that is there.
 */
export const paths: Record<Learner, { day: LessonId[]; week: LessonId[] }> = {
  owner: {
    day: ['open-workspace', 'catalogue', 'invite', 'channels', 'reply'],
    week: [
      'screen',
      'today',
      'offer-link',
      'business-details',
      'set-up-state',
      'whatsapp',
      'live-check',
      'rights',
      'sharing',
      'hours',
      'set-replies',
      'confirm-payments',
      'overview',
      'stop-all',
      'safe-account',
    ],
  },
  admin: {
    day: ['screen', 'rights', 'channels', 'stop-all', 'activity'],
    week: [
      'today',
      'reply',
      'offer-link',
      'invite',
      'teams',
      'sharing',
      'catalogue',
      'set-replies',
      'live-check',
      'lost-channel',
      'confirm-payments',
      'overview',
      'safe-account',
    ],
  },
  manager: {
    day: ['today', 'hand-over', 'confirm-payments', 'move-work', 'overview'],
    week: [
      'reply',
      'private-note',
      'offer-link',
      'filters',
      'compare-team',
      'stalled',
      'behind-number',
      'decide-sale',
      'review-replies',
      'team-shifts',
      'sharing',
      'stop-all',
      'safe-account',
    ],
  },
  lead: {
    day: ['today', 'compare-team', 'hand-over', 'team-shifts', 'results'],
    week: [
      'reply',
      'private-note',
      'offer-link',
      'filters',
      'move-work',
      'confirm-payments',
      'overview',
      'stalled',
      'review-replies',
      'decide-sale',
      'safe-account',
    ],
  },
  agent: {
    day: ['today', 'take-chat', 'reply', 'private-note', 'offer-link'],
    week: [
      'shift',
      'busy',
      'read-chat',
      'saved-replies',
      'approved-files',
      'suggestion',
      'not-sent',
      'close-chat',
      'record-payment',
      'says-paid',
      'follow-up',
      'tasks',
      'find-customer',
      'consent',
      'notices',
      'safe-account',
    ],
  },
  finance: {
    day: ['finance-today', 'finance-sales', 'confirm-payments', 'downloads'],
    week: ['finance-targets', 'catalogue', 'find', 'safe-account'],
  },
  visitor: { day: ['visit'], week: [] },
  operator: {
    day: ['ops-health', 'ops-open', 'ops-device'],
    week: ['ops-owners', 'ops-limits', 'ops-access', 'ops-pause', 'ops-alerts', 'ops-income'],
  },
};

/** The lessons that end with a question. One of these can come back days later as a quick question. */
export const questioned: readonly LessonId[] = [
  'safe-account',
  'shift',
  'not-sent',
  'suggestion',
  'private-note',
  'comments',
  'offer-link',
  'record-payment',
  'says-paid',
  'refund',
  'consent',
  'same-person',
  'remove-customer',
  'advert-costs',
  'confirm-payments',
  'decide-sale',
  'review-replies',
  'finance-targets',
  'business-details',
  'catalogue',
  'import-items',
  'stock',
  'staff-access',
  'admins',
  'commission',
  'whatsapp',
  'lost-channel',
  'comment-answers',
  'broadcasts',
  'stop-all',
  'agent-profile',
  'agent-switch',
  'sales-to-meta',
  'developers',
  'close-business',
  'ops-owners',
  'ops-limits',
  'ops-access',
  'ops-income',
  'ops-approvals',
  'ops-payments',
];

/** Kept beside the lessons: the welcome was seen, the row on Today was put away, and quick recall was switched off. */
export const marks = ['welcome', 'rest', 'no-recall'] as const;
export type Mark = (typeof marks)[number];
/** Whose welcome opens by itself. An owner starts with the setup guide, and finds the welcome under Learn. */
export const welcomed: readonly Learner[] = ['admin', 'manager', 'lead', 'agent', 'finance'];

const all: readonly Lesson[] = lessons;
export const lessonOf = (id: string) => all.find((one) => one.id === id);

const open = (learner: Learner, member?: Member) =>
  all.filter((one) => one.for.includes(learner) && (!one.may || (member && can(member, one.may))));

/** What this member can learn, whether or not the business uses it yet. */
export const lessonsFor = (member: Member): Lesson[] => open(learnerOf(member), member);
export const consoleLessons = () => open('operator');

export type Pace = 'day' | 'week' | 'month';
/** The lessons of one learner in the order of their path. */
export function pathOf(learner: Learner, mine: readonly Lesson[]): Record<Pace, Lesson[]> {
  const { day, week } = paths[learner];
  const pick = (ids: LessonId[]) => ids.flatMap((id) => mine.filter((one) => one.id === id));
  return {
    day: pick(day),
    week: pick(week),
    month: mine.filter(({ id }) => !day.includes(id) && !week.includes(id)),
  };
}

/** The lessons of a page: those of the nearest address above it. */
export function lessonsAt(path: string, lessons: Lesson[]) {
  const above = lessons.filter(({ page }) => path === page || path.startsWith(`${page}/`));
  const nearest = Math.max(...above.map(({ page }) => page.length));
  return above.filter(({ page }) => page.length === nearest);
}
