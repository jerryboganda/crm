import { can, type Permission } from '../../src/permissions';
import type { en } from '../language';
import type { IconName } from './icons';

/** Every page has a line that says what it is for. A page without one does not compile. */
export type Slug = {
  [Key in keyof typeof en]: Key extends `about_${infer Page}` ? Page : never;
}[keyof typeof en];
/** `for` names who may open a section, and `may` the right that somebody needs. Left out, everyone may. */
export type Section = {
  slug: Exclude<Slug, 'you'> | '';
  icon: IconName;
  label: keyof typeof en;
  for?: string[];
  may?: Permission;
};
export const groups: { label: keyof typeof en; sections: Section[] }[] = [
  {
    label: 'settings',
    sections: [{ slug: 'overview', icon: 'tasks', label: 'settingsOverview', for: ['owner', 'manager'] }],
  },
  {
    label: 'groupYou',
    sections: [
      { slug: '', icon: 'user', label: 'preferences' },
      { slug: 'device', icon: 'device', label: 'thisDevice' },
    ],
  },
  {
    label: 'groupBusiness',
    sections: [
      { slug: 'workspace', icon: 'building', label: 'businessDetails', for: ['owner'] },
      { slug: 'alerts', icon: 'bell', label: 'alertsTitle', for: ['owner'] },
      { slug: 'starter', icon: 'copy', label: 'plStarter', for: ['owner'] },
      { slug: 'look', icon: 'palette', label: 'look', for: ['owner'] },
      { slug: 'address', icon: 'globe', label: 'webAddress', for: ['owner'] },
      { slug: 'catalogue', icon: 'box', label: 'catalogue' },
      { slug: 'attributes', icon: 'filter', label: 'attributes', for: ['owner', 'manager'] },
      { slug: 'stages', icon: 'steps', label: 'stagesTitle', for: ['owner', 'manager'] },
      { slug: 'cases', icon: 'flag', label: 'categoriesTitle', for: ['owner', 'manager'] },
      { slug: 'fields', icon: 'note', label: 'customerFields', for: ['owner', 'manager'] },
      { slug: 'labels', icon: 'tag', label: 'labels', for: ['owner', 'manager'] },
      { slug: 'rates', icon: 'exchange', label: 'ratesTitle', for: ['owner', 'manager'] },
    ],
  },
  {
    label: 'groupTeam',
    sections: [
      { slug: 'team', icon: 'key', label: 'team', for: ['owner'] },
      { slug: 'teams', icon: 'users', label: 'teams', for: ['owner'] },
      { slug: 'sharing', icon: 'route', label: 'routingSettings', for: ['owner', 'manager'] },
      { slug: 'targets', icon: 'target', label: 'setTargetsTitle', may: 'change_targets' },
      { slug: 'quality', icon: 'star', label: 'guideTitle', for: ['owner', 'manager', 'agent'] },
      { slug: 'hours', icon: 'clock', label: 'escalationSettings', for: ['owner'] },
      { slug: 'shifts', icon: 'shift', label: 'shiftSettings', for: ['owner'] },
    ],
  },
  {
    label: 'conversations',
    sections: [
      { slug: 'channels', icon: 'chat', label: 'channelsTitle', for: ['owner'] },
      { slug: 'replies', icon: 'reply', label: 'manageReplies', for: ['owner'] },
      { slug: 'answers', icon: 'help', label: 'answersTitle', for: ['owner', 'manager', 'agent'] },
      { slug: 'links', icon: 'link', label: 'linksTitle', for: ['owner', 'manager', 'agent'] },
      { slug: 'library', icon: 'image', label: 'libraryTitle', for: ['owner', 'manager', 'agent'] },
      { slug: 'comments', icon: 'comments', label: 'commentSettingsTitle', for: ['owner', 'manager'] },
      { slug: 'followups', icon: 'refresh', label: 'autoFollowups', for: ['owner', 'manager'] },
      { slug: 'reminders', icon: 'calendar', label: 'reminders', for: ['owner', 'manager'] },
      { slug: 'broadcasts', icon: 'megaphone', label: 'broadcasts', for: ['owner', 'manager'] },
      { slug: 'history', icon: 'history', label: 'outreachHistory', for: ['owner', 'manager'] },
      { slug: 'costs', icon: 'coins', label: 'costsTitle', for: ['owner', 'manager'] },
      { slug: 'invoices', icon: 'file', label: 'invoicesTitle', for: ['owner', 'manager'] },
    ],
  },
  {
    label: 'groupWhatsapp',
    sections: [
      { slug: 'agent', icon: 'draft', label: 'agentTitle', for: ['owner', 'manager'] },
      { slug: 'agent-tests', icon: 'check', label: 'agentTestTitle', for: ['owner', 'manager'] },
    ],
  },
  {
    label: 'groupSystems',
    sections: [
      { slug: 'connections', icon: 'plug', label: 'connections', for: ['owner'] },
      { slug: 'ad-accounts', icon: 'chart', label: 'adTitle', for: ['owner'] },
      { slug: 'conversions', icon: 'send', label: 'salesToMeta', for: ['owner'] },
      { slug: 'ai', icon: 'dials', label: 'aiTitle', for: ['owner', 'manager'] },
      { slug: 'accuracy', icon: 'gauge', label: 'accuracyTitle', for: ['owner', 'manager'] },
      { slug: 'developers', icon: 'code', label: 'devTitle', for: ['owner'] },
    ],
  },
  {
    label: 'groupAccount',
    sections: [
      { slug: 'plan', icon: 'card', label: 'plan', for: ['owner'] },
      { slug: 'support', icon: 'shield', label: 'supportAccess', for: ['owner'] },
      { slug: 'activity', icon: 'edit', label: 'activityTitle', for: ['owner'] },
      { slug: 'views', icon: 'eye', label: 'viewsTitle', for: ['owner'] },
      { slug: 'data', icon: 'download', label: 'dataTitle', for: ['owner'] },
    ],
  },
];

export const settingsPath = (slug: string) => `/settings${slug && `/${slug}`}`;

export const sections = groups.flatMap(({ sections }) => sections);
export const mayOpen = (section: Section, member: Parameters<typeof can>[0]) =>
  (section.for?.includes(member.role) ?? true) && (!section.may || can(member, section.may));
