'use client';

import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import type { Queue } from '../../src/inbox';
import { Empty } from './empty';
import { Icon } from './icons';
import { LearnThis } from './learn/learn-this';
import { Availability } from './notices';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink, InboxQueue, isQueue, quickQueues, useInboxRows } from './queue';
import { RollingIn } from './rolling';
import { inboxPlace, useFormats, useWorkspace } from './session';
import { useMedia } from './sheet';
import {
  type KeyLine,
  KeyNames,
  pressKey,
  pressRow,
  ShortcutHelp,
  useKeysOn,
  useShortcuts,
} from './shortcuts';
import { useReadOnly } from './support';
import { useEachMinute } from './time-left';
import { Segmented } from './toolbar';

const listKeys: KeyLine[] = [
  { keys: 'J', words: 'keyNext' },
  { keys: 'K', words: 'keyPrevious' },
];
const writeKeys: KeyLine[] = [
  { keys: 'R', words: 'keyReply' },
  { keys: 'N', words: 'keyNote' },
  { keys: '/', words: 'keySaved' },
  { keys: 'Ctrl Enter', words: 'keySend' },
  { keys: 'F', words: 'keyFollow' },
  { keys: 'T', words: 'keyTake' },
];
const helpKeys: KeyLine[] = [
  { keys: '/', words: 'keySearch' },
  { keys: '?', words: 'keyHelp' },
];

export function useQueue(): Queue {
  const asked = useSearchParams().get('queue');
  return isQueue(asked) ? asked : 'all';
}

export function InboxFrame({ children }: { children: ReactNode }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot } = useWorkspace();
  const { id } = useParams<{ id?: string }>();
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const queue = useQueue();
  const readOnly = useReadOnly();
  const counts = snapshot.counts;
  const number = new Intl.NumberFormat(locale);

  const show = (next: Queue) => router.replace(next === 'all' ? path : `${path}?queue=${next}`);

  useEffect(() => {
    sessionStorage.setItem(inboxPlace, params.size ? `${path}?${params}` : path);
  }, [path, params]);

  /** The box says what it writes, so each key first turns it to its own side. */
  const write = (note: boolean) => {
    const side = document.querySelector<HTMLInputElement>('[data-key="note"]');
    if (note && !side) return false;
    if (side && side.checked !== note) side.click();
    window.setTimeout(() => pressKey('reply'));
  };
  useShortcuts({
    j: () => pressRow('.thread-row', 1),
    k: () => pressRow('.thread-row', -1),
    r: () => write(false),
    n: () => write(true),
    f: () => pressKey('follow'),
    t: () => pressKey('take'),
    '/': () => pressKey('search'),
    '?': () => pressKey('help'),
  });

  if (active.role === 'finance') return <SalesOnly page="inbox" />;
  return (
    <div className={`inbox ${id ? 'has-open' : ''}`}>
      <section className="inbox-list" aria-label={t.inbox}>
        <div className="inbox-now">
          <h1>{t.inbox}</h1>
          <ShortcutHelp
            className="wide-only"
            lines={[...listKeys, ...(readOnly ? [] : writeKeys), ...helpKeys]}
          />
          <Availability />
          {counts &&
            (counts.unanswered > 0 ? (
              <Link href={`${path}?queue=unanswered`} replace>
                <span>
                  <RollingIn sentence={t.needReply} count={counts.unanswered} />
                </span>
              </Link>
            ) : (
              <p className="caught-up">
                <Icon name="check" size={20} />
                {t.caughtUp}
              </p>
            ))}
          <LearnThis />
        </div>
        {!!snapshot.comments?.waiting && (
          <Link href="/comments" className="line-link phone-only">
            {fill(t.commentsWaiting, { count: number.format(snapshot.comments.waiting) })}
          </Link>
        )}
        <div data-learn="inbox-quick">
          <Segmented
            label={t.quickLists}
            value={quickQueues.find((name) => name === queue)}
            options={[
              { value: 'all', label: t.quickAll },
              // How many that is stands in the line above.
              { value: 'unanswered', label: t.quickReply },
              { value: 'mine', label: t.quickMine, count: counts?.mine },
            ]}
            onChange={show}
          />
        </div>
        <InboxQueue queue={queue} open={id} deal={params.get('deal')} onQueue={show} />
      </section>
      <div className="inbox-main">{children}</div>
    </div>
  );
}

export function InboxEmpty() {
  const t = useText();
  const readOnly = useReadOnly();
  const keysOn = useKeysOn();
  // A phone shows the list alone, so nothing is asked for what stands beside it.
  const beside = useMedia('(min-width: 720px)');
  return (
    <section className="inbox-empty">
      <div>
        <h2>{t.choose}</h2>
        <p className="muted">{t.conversationHelp}</p>
      </div>
      {beside && <LongestWait />}
      {keysOn && (
        <ul className="key-line wide-only">
          {[...listKeys, ...(readOnly ? [] : writeKeys.slice(0, 1)), helpKeys[1]].map(({ keys, words }) => (
            <li key={words}>
              <KeyNames keys={keys} /> {t[words]}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Who to answer first, or that nobody waits. */
function LongestWait() {
  const t = useText();
  const { active } = useWorkspace();
  const { date, since } = useFormats(active.time_zone);
  useEachMinute();
  const { rows } = useInboxRows('unanswered');
  if (!rows) return null;
  const [first] = rows;
  if (!first)
    return (
      <Empty
        icon="check"
        title={t.caughtUp}
        text={t.caughtUpNext}
        action={
          <Link className="button quiet" href="/tasks">
            {t.toTasks}
          </Link>
        }
      />
    );
  return (
    <div className="first-up">
      <p className="small muted">{t.longestWait}</p>
      <p className="first-name">
        <strong>
          <bdi>{first.name}</bdi>
        </strong>
        {first.waitingSince && (
          <time dateTime={first.waitingSince} title={date(first.waitingSince)}>
            <Icon name="clock" size={16} />
            {fill(t.waitingFor, { time: since(first.waitingSince) })}
          </time>
        )}
      </p>
      {first.detail && (
        <p className="first-words" dir="auto">
          {first.detail}
        </p>
      )}
      <Link className="button primary" href={conversationLink(first.conversation)} prefetch={false}>
        {t.answerFirst}
        <Icon name="arrow" size={20} />
      </Link>
    </div>
  );
}

/** Finance reads confirmed sales only, whatever address they open. */
export function SalesOnly({ page }: { page: 'inbox' | 'tasks' | 'customers' | 'cases' | 'comments' }) {
  const t = useText();
  return (
    <section className="stack sales-only">
      <h1>{t[page]}</h1>
      <Empty
        icon="lock"
        title={t.financeToday}
        action={
          <Link className="button quiet" href="/today">
            {t.goToday}
          </Link>
        }
      />
    </section>
  );
}
