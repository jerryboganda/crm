import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mayOpen, sections, settingsPath } from '../app/ui/settings-sections';
import {
  consoleLessons,
  type Learner,
  learnerOf,
  learners,
  type LessonId,
  lessons,
  type Lesson,
  lessonsAt,
  lessonsFor,
  type Member,
} from '../src/learning/catalogue';
import { features, taught, untaught } from '../src/learning/features';

const inbox = ['owner', 'admin', 'manager', 'lead', 'agent'] as const;
const leads = ['owner', 'admin', 'manager', 'lead'] as const;
const team = [...inbox, 'finance'] as const;
const operator = ['operator'] as const;
/** Pages of the learning area itself. */
const itself = 'itself';

/** Who opens each page outside the settings. A new page fails below until it stands here with its lesson. */
const pages: Record<string, readonly Learner[] | typeof itself> = {
  '/today': team,
  '/inbox': inbox,
  '/inbox/[id]': inbox,
  '/tasks': inbox,
  '/comments': inbox,
  '/comments/[id]': inbox,
  '/customers': inbox,
  '/customers/[id]': inbox,
  '/customers/[id]/compare/[other]': inbox,
  '/cases': inbox,
  '/sales': team,
  '/sales/owners': leads,
  '/sales/review': team,
  '/sales/targets': team,
  '/downloads': team,
  '/downloads/[id]': team,
  '/overview': leads,
  '/overview/campaigns': leads,
  '/overview/evidence': leads,
  '/overview/losses': leads,
  '/overview/records': leads,
  '/overview/results': leads,
  '/overview/results/[person]': leads,
  '/overview/results/list': leads,
  '/overview/results/saved': leads,
  '/overview/stalled': leads,
  '/overview/team': leads,
  '/review': leads,
  '/shift': inbox,
  '/shift/team': leads,
  '/shift/team/[person]': leads,
  '/setup': ['owner', 'admin'],
  '/setup/new': ['owner'],
  '/learn': itself,
  '/learn/[lesson]': itself,
  '/learn/team': itself,
  '/operator': operator,
  '/operator/ai': operator,
  '/operator/businesses': operator,
  '/operator/device': operator,
  '/operator/examples': operator,
  '/operator/look': operator,
  '/operator/pages': operator,
  '/operator/plans': operator,
  '/operator/approvals': operator,
  '/operator/assistants': operator,
  '/operator/delivery': operator,
  '/operator/policy': operator,
  // An assistant's own application sends the operator here. Opened on its own it has nothing to show, and the
  // lesson about connecting assistants teaches it.
  '/connect/assistant': itself,
  '/operator/learn': itself,
  '/operator/learn/[lesson]': itself,
};
/** A right that opens a page to somebody whose role alone does not. */
const all = ['verify_payments', 'export_data', 'change_targets'];
const asMember: Record<Exclude<Learner, 'operator'>, Member> = {
  owner: { role: 'owner', deputy: false, scope: 'all', permissions: all },
  admin: { role: 'owner', deputy: true, scope: 'all', permissions: all },
  manager: { role: 'manager', deputy: false, scope: 'all', permissions: all },
  lead: { role: 'manager', deputy: false, scope: 'teams', permissions: all },
  agent: { role: 'agent', deputy: false, scope: 'own', permissions: all },
  finance: { role: 'finance', deputy: false, scope: 'all', permissions: all },
  visitor: { role: 'support', deputy: false, scope: 'all', permissions: [] },
} as never;

const found = ['app/(work)', 'app/(operator)'].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('page.tsx'))
    .map((file) => `/${file.replace(/\/?page\.tsx$/, '')}`),
);
/** Every page that this learner can open, and the lessons they may take. */
function world(learner: Learner): { open: string[]; mine: Lesson[] } {
  const own = Object.entries(pages).filter(([, who]) => who !== itself && who.includes(learner));
  if (learner === 'operator') return { open: own.map(([page]) => page), mine: consoleOnly };
  const member = asMember[learner];
  expect(learnerOf(member)).toBe(learner);
  const settings = sections
    .filter((section) => mayOpen(section, member))
    .map(({ slug }) => settingsPath(slug));
  return { open: [...own.map(([page]) => page), ...settings], mine: lessonsFor(member) };
}
const consoleOnly = consoleLessons();

test('LEARN-16 · every page of the product stands in this list', () => {
  const settings = sections.map(({ slug }) => settingsPath(slug));
  expect(found.filter((page) => !pages[page] && !settings.includes(page))).toEqual([]);
  expect(Object.keys(pages).filter((page) => !found.includes(page))).toEqual([]);
});

for (const learner of learners.filter((one) => one !== 'visitor')) {
  test(`LEARN-17 · every page that a learner of the kind ${learner} can open has a lesson for them`, () => {
    const { open, mine } = world(learner);
    expect(open.length).toBeGreaterThan(3);
    const without = open.filter((page) => {
      const [first] = lessonsAt(page.replaceAll(/\[\w+\]/g, 'x'), mine);
      // The nearest lesson above a settings page is about something else, and that does not count.
      return !first || (/^\/(settings|operator)\/\w/.test(page) && first.page !== page);
    });
    expect(without).toEqual([]);
  });

  test(`LEARN-18 · no lesson leads a learner of the kind ${learner} to a page that stays shut`, () => {
    const { open, mine } = world(learner);
    expect(mine.filter(({ page }) => !open.includes(page)).map(({ id, page }) => `${id}: ${page}`)).toEqual(
      [],
    );
  });
}

/** Everything the server does when somebody presses a button, as `file/action`. */
function actionsInCode() {
  const found = new Set<string>();
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) =>
    /\.ts$/.test(name),
  );
  for (const file of files) {
    const code = readFileSync(join('src', file), 'utf8');
    const add = (name: string) => found.add(`${basename(file, '.ts')}/${name}`);
    for (const [, name] of code.matchAll(/\baction: z\.literal\(\s*'([\w-]+)'/g)) add(name);
    for (const [, list] of code.matchAll(/\baction: z\.enum\(\s*\[([^\]]+)\]/g))
      for (const [, name] of list.matchAll(/'([\w-]+)'/g)) add(name);
  }
  return found;
}

test('LEARN-25 · every feature on the list belongs to a lesson, and every lesson teaches some', () => {
  const ids = lessons.map(({ id }) => id as string);
  expect(Object.keys(features).filter((id) => !ids.includes(id))).toEqual([]);
  expect(ids.filter((id) => !features[id as LessonId]?.length)).toEqual([]);
  const all = Object.values(features).flat();
  expect(all.length).toBeGreaterThan(300);
  // The same thing twice in one lesson says nothing.
  for (const [id, list] of Object.entries(features)) expect(new Set(list).size, id).toBe(list.length);
});

test('LEARN-26 · whatever a person can make the server do is taught, or stands here with its reason', () => {
  const ids = lessons.map(({ id }) => id as string);
  const inCode = actionsInCode();
  expect(inCode.size).toBeGreaterThan(320);
  const known = { ...taught, ...untaught };
  expect([...inCode].filter((action) => !known[action])).toEqual([]);
  expect(Object.keys(known).filter((action) => !inCode.has(action))).toEqual([]);
  expect(Object.keys(taught).filter((action) => untaught[action])).toEqual([]);
  expect(Object.entries(taught).filter(([, id]) => !ids.includes(id))).toEqual([]);
  for (const reason of Object.values(untaught)) expect(reason.length).toBeGreaterThan(15);
});
