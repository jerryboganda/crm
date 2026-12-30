import type { Chapter, LessonId } from '../../../src/learning/catalogue';
import type { en } from '../../language';
import type { IconName } from '../icons';

/**
 * Words of one lesson. They stay beside its scenes, so the daily screens never load them.
 * A button is named by its key, as in `{take}`, so it always has its present name.
 */
export type Words = { en: string; ar: string };
export const w = (english: string, arabic: string): Words => ({ en: english, ar: arabic });
/** A name out of the app's own words, or words of the lesson. */
export type Label = keyof typeof en | Words;

/** What a small screen shows at one moment. Each screen knows its own keys. */
export type Shown = Record<string, unknown>;
type Change = Shown | ((shown: Shown) => Shown);

export type Scene = {
  say: Words;
  /** The part the camera moves to. */
  look?: string;
  /** The screen as the scene opens. */
  show?: Change;
  /** The control that the pointer presses, and what the press brings. */
  press?: string;
  then?: Change;
};
export type Task = {
  ask: Words;
  press: string;
  /** Something has to be written before the press counts. This says so while the box is empty. */
  writes?: Words;
  /** The box on a page that takes the words, by its `fill`. */
  into?: string;
  hint: Words;
  then: Change;
};
export type Check = {
  ask: Words;
  answers: { text: Words; right?: boolean; because: Words }[];
};
/**
 * One control of the real page: its `data-learn` name, or its own words as `{key}`, which finds it by the name on it.
 * `wait` says what to do while it is not there.
 */
export type Stop = { at: string; say: Words; wait: Words };

/** A value as the reader's language writes it. `from` takes what was typed or changed during the lesson. */
export type Value =
  | Label
  | number
  | { money: number }
  | { percent: number }
  | { minutes: number }
  | { date: string }
  | { time: string }
  | { from: string };
type Tone = 'good' | 'wait' | 'bad' | 'plain';
/** `when` and `unless` name a key of what is shown: the part is there while it is set, or while it is not. */
type Seen = { at?: string; when?: string; unless?: string };
export type Row = Seen & {
  title: Value;
  /** Draws a face with the first letters of the name. */
  person?: true;
  icon?: IconName;
  note?: Value;
  end?: Value;
  state?: [Tone, Value];
};
export type Block = Seen &
  (
    | { text: Value; quiet?: true }
    | { heading: Value }
    /** A panel with a title. */
    | { card: Value | null; parts: Block[]; end?: [Tone, Value] }
    | { sides: Block[][] }
    /** `fill` is the key that holds what is typed here, in a scene and in practice. */
    | { field: Label; value?: Value; fill?: string; tall?: true }
    | { button: Label; icon?: IconName; main?: true; danger?: true }
    /** Buttons beside each other. */
    | { line: Block[] }
    | { toggle: Label; on: string; note?: Label }
    /** One of several. `chosen` is the key that holds the `at` of the chosen one. */
    | { choice: Label | null; options: { at: string; label: Value }[]; chosen: string }
    | { rows: Row[] }
    | { figures: (Seen & { label: Label; value: Value; note?: Value })[] }
    /** `size` is a share of the longest bar, from 0 to 1. */
    | { bars: (Seen & { label: Value; value: Value; size: number })[] }
    | { state: [Tone, Value]; icon?: IconName }
    /** The thread of a sale, up to a stage. */
    | { thread: 'New' | 'Interested' | 'Offer sent' | 'Awaiting payment' | 'Paid' | 'Fulfilled' | 'Lost' }
    | { message: Value; from: 'customer' | 'team' | 'agent' | 'note'; meta?: Value }
    | { board: { title: Value; cards: Row[] }[] }
    /** A question that stops the work until it is answered. */
    | { ask: Value; parts: Block[] }
    | { drop: Value; icon?: IconName }
  );

export type Frame = 'app' | 'console' | 'phone' | 'customer';
export type PageShown = {
  title: Value;
  /** The icon that is lit in the menu beside it. */
  nav?: IconName;
  frame?: Frame;
  blocks: Block[];
};

export type LessonContent = {
  /** Without a name the lesson plays on its own `pages`, and `shown.page` says which one is open. */
  screen?: 'today' | 'chat';
  pages?: Record<string, PageShown>;
  start: Shown;
  scenes: Scene[];
  practice: { start: Shown; tasks: Task[] };
  check?: Check;
  real: { href: string; stops: Stop[] };
};
export type Lessons = Partial<Record<LessonId, LessonContent>>;

export const withChange = (shown: Shown, change?: Change): Shown => ({
  ...shown,
  ...(typeof change === 'function' ? change(shown) : change),
});

export const seen = ({ when, unless }: Seen, shown: Shown) =>
  (!when || !!shown[when]) && (!unless || !shown[unless]);
export const pageShown = (pages: NonNullable<LessonContent['pages']>, shown: Shown) =>
  pages[shown.page as string] ?? Object.values(pages)[0];

/** The names of the parts that can be looked at or pressed at this moment. */
export function partsOf(pages: NonNullable<LessonContent['pages']>, shown: Shown): Set<string> {
  const names = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object' || !seen(value as Seen, shown)) return;
    const { at } = value as Seen;
    if (typeof at === 'string') names.add(at);
    Object.values(value).forEach(visit);
  };
  visit(pageShown(pages, shown).blocks);
  return names;
}

const files = {
  start: () => import('./lessons/start.ts'),
  answer: () => import('./lessons/answer.ts'),
  sell: () => import('./lessons/sell.ts'),
  customers: () => import('./lessons/customers.ts'),
  lead: () => import('./lessons/lead.ts'),
  finance: () => import('./lessons/finance.ts'),
  setup: () => import('./lessons/setup.ts'),
  team: () => import('./lessons/team.ts'),
  channels: () => import('./lessons/channels.ts'),
  ai: () => import('./lessons/ai.ts'),
  systems: () => import('./lessons/systems.ts'),
  visit: () => import('./lessons/visit.ts'),
  console: () => import('./lessons/console.ts'),
} satisfies Record<Chapter, () => Promise<{ content: Lessons }>>;

/** A lesson is loaded when somebody opens it. */
export async function contentOf(chapter: Chapter, id: LessonId): Promise<LessonContent> {
  const { content }: { content: Lessons } = await files[chapter]();
  const found = content[id];
  if (!found) throw new Error(`The lesson ${id} has no scenes`);
  return found;
}
