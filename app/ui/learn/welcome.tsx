'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { can } from '../../../src/permissions';
import { lessonOf, welcomed, type Learner } from '../../../src/learning/catalogue';
import { useDevice } from '../device';
import { Icon } from '../icons';
import { fill, usePreferences, useText } from '../preferences';
import type { en } from '../../language';
import { useFormats, useWorkspace } from '../session';
import { useHost } from './host';
import { ThreadStroke } from '../thread-line';
import { ThemeChoice } from '../theme-choice';
import { loadLesson, type Loaded } from './load';
import { Practice } from './practice';
import { titleOf, useLearning, whyOf } from './progress';

/** Opens by itself once, on Today. Whoever comes through a link to one thing goes straight to that thing. */
export function Welcome() {
  const { marked } = useLearning();
  const { learner } = useHost();
  const [closed, setClosed] = useState(false);
  const linked = useSearchParams().size > 0;
  if (closed || linked || !welcomed.includes(learner) || marked('welcome')) return null;
  return <WelcomeDialog onClose={() => setClosed(true)} />;
}

type Said = keyof typeof en;
/** What each kind of user may do, and what they ask somebody else for. */
const roles: Record<Learner, { may: Said[]; mayNot: Said[]; ask: Said }> = {
  owner: {
    may: ['welcomeCan_setUp', 'welcomeCan_everyChat', 'welcomeCan_reports', 'welcomeCan_close'],
    mayNot: [],
    ask: 'welcomeAsk_owner',
  },
  admin: {
    may: ['welcomeCan_setUp', 'welcomeCan_everyChat', 'welcomeCan_reports'],
    mayNot: ['welcomeCannot_close', 'welcomeCannot_ownRights'],
    ask: 'welcomeAsk_top',
  },
  manager: {
    may: ['welcomeCan_everyChat', 'welcomeCan_team', 'welcomeCan_offers', 'welcomeCan_verify'],
    mayNot: ['welcomeCannot_rights', 'welcomeCannot_broadcast'],
    ask: 'welcomeAsk_top',
  },
  lead: {
    may: ['welcomeCan_teamChats', 'welcomeCan_ownTeams', 'welcomeCan_offers', 'welcomeCan_verify'],
    mayNot: ['welcomeCannot_otherTeams', 'welcomeCannot_rules'],
    ask: 'welcomeAsk_top',
  },
  agent: {
    may: ['welcomeCan_chats', 'welcomeCan_offers', 'welcomeCan_verify', 'welcomeCan_results'],
    mayNot: ['welcomeCannot_chats', 'welcomeCannot_settings'],
    ask: 'welcomeAsk',
  },
  finance: {
    may: ['welcomeCan_money', 'welcomeCan_verify', 'welcomeCan_targets', 'welcomeCan_files'],
    mayNot: ['welcomeCannot_names', 'welcomeCannot_answer'],
    ask: 'welcomeAsk',
  },
  visitor: { may: [], mayNot: [], ask: 'welcomeAsk' },
  operator: { may: [], mayNot: [], ask: 'welcomeAsk' },
};
/** The stops of the line that each one works on. Whoever is not named here follows all of it. */
const stopsOf: Partial<Record<Learner, readonly number[]>> = { agent: [0, 1], finance: [2] };

const parts = ['line', 'role', 'try', 'device', 'lessons'] as const;

export function WelcomeDialog({ onClose }: { onClose: () => void }) {
  const t = useText();
  const router = useRouter();
  const { active, run } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { all, marked, save, first } = useLearning();
  const { learner } = useHost();
  const books = learner === 'finance';
  const trial = !books
    ? 'reply'
    : all.some(({ id }) => id === 'confirm-payments')
      ? 'confirm-payments'
      : 'finance-today';
  const [at, setAt] = useState(0);
  const [tried, setTried] = useState(false);
  const [reply, setReply] = useState<Loaded>();
  const box = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const forward = useRef<HTMLButtonElement>(null);
  const name = useId();
  const part = parts[at];

  useEffect(() => {
    const element = box.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  // Loaded while the first two parts are read. Without it that part is left out.
  useEffect(() => void loadLesson(lessonOf(trial)!).then(setReply, () => {}), [trial]);
  useEffect(() => heading.current?.focus({ preventScroll: true }), [at]);
  useEffect(() => {
    if (tried) forward.current?.focus({ preventScroll: true });
  }, [tried]);

  function leave() {
    onClose();
    if (marked('welcome')) return;
    void run(async () => {
      await save({ action: 'mark', mark: 'welcome' });
      await save({ action: 'known', lessons: all.map(({ id }) => id) });
    });
  }
  const step = (by: 1 | -1) => setAt(parts[at + by] === 'try' && !reply ? at + by * 2 : at + by);

  const titles = {
    line: fill(t.welcomeTitle, { business: active.name }),
    role: t[`welcomeRole_${learner as 'agent'}`],
    try: books ? t.welcomeTryMoney : t.welcomeTry,
    device: t.welcomeDevice,
    lessons: t.welcomeLessons,
  };
  const bodies: Record<(typeof parts)[number], ReactNode> = {
    line: <Line />,
    role: <Role />,
    try: reply && <Practice {...reply} onDone={() => setTried(true)} />,
    device: <Comfort />,
    lessons: (
      <>
        <ol className="welcome-lessons">
          {first.map(({ id }, index) => (
            <li key={id}>
              <span className="learn-node" aria-hidden="true">
                {count(index + 1)}
              </span>
              <span className="learn-words">
                <strong>{t[titleOf(id)]}</strong>
                <span className="muted">{t[whyOf(id)]}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="muted">{t.welcomeLessonsNote}</p>
      </>
    ),
  };
  const begins = first[0];
  return (
    <dialog
      ref={box}
      className="welcome"
      aria-labelledby={name}
      onCancel={(event) => {
        event.preventDefault();
        leave();
      }}
    >
      <div className="welcome-head">
        <span className="threadline" aria-hidden="true">
          <ThreadStroke reached={(at + 1) / parts.length} />
        </span>
        <button className="text" onClick={leave}>
          {t.welcomeSkip}
        </button>
      </div>
      <div className="welcome-body" key={part}>
        <h2 id={name} ref={heading} tabIndex={-1}>
          {titles[part]}
        </h2>
        {bodies[part]}
      </div>
      <div className="welcome-foot">
        {at > 0 && (
          <button className="quiet" onClick={() => step(-1)}>
            <Icon name="back" size={20} />
            {t.learnBefore}
          </button>
        )}
        {part === 'lessons' ? (
          <>
            <button className="quiet" onClick={leave}>
              {t.welcomeLater}
            </button>
            {begins && (
              <button
                className="primary"
                onClick={() => {
                  leave();
                  router.push(`/learn/${begins.id}`);
                }}
              >
                {t.welcomeBegin}
                <Icon name="arrow" size={20} />
              </button>
            )}
          </>
        ) : (
          <button
            ref={forward}
            className={part === 'try' && !tried ? 'quiet' : 'primary'}
            onClick={() => step(1)}
          >
            {part === 'try' && !tried ? t.learnPassTry : t.learnNext}
            <Icon name="arrow" size={20} />
          </button>
        )}
      </div>
    </dialog>
  );
}

/** From message to money, with the part of this person lit. */
function Line() {
  const t = useText();
  const { active } = useWorkspace();
  const own = stopsOf[useHost().learner];
  const nodes = [
    { icon: 'chat', label: t.threadEnquiry },
    { icon: 'tag', label: t.threadOffer },
    { icon: 'card', label: t.threadPayment },
    { icon: 'box', label: active.completion_stage === 'Active' ? t.threadAccess : t.threadDelivery },
  ] as const;
  return (
    <>
      <p className="welcome-lead">{own ? t.welcomeLine : t.welcomeLineAll}</p>
      <div className="welcome-line threadline">
        <ThreadStroke reached={1} />
        <ol>
          {nodes.map(({ icon, label }, index) => (
            <li key={label} className={!own || own.includes(index) ? 'is-mine' : undefined}>
              <span className="welcome-node" aria-hidden="true">
                <Icon name={icon} size={26} />
              </span>
              {label}
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

function Role() {
  const t = useText();
  const { active } = useWorkspace();
  const { may, mayNot, ask } = roles[useHost().learner];
  const rights = { welcomeCan_verify: 'verify_payments', welcomeCan_files: 'export_data' } as const;
  const open = may.filter((key) => !(key in rights) || can(active, rights[key as keyof typeof rights]));
  return (
    <>
      <div className="welcome-role">
        <section>
          <h3>{t.welcomeCan}</h3>
          <ul>
            {open.map((key) => (
              <li key={key}>
                <Icon name="check" size={20} />
                {t[key] as string}
              </li>
            ))}
          </ul>
        </section>
        {mayNot.length > 0 && (
          <section>
            <h3>{t.welcomeCannot}</h3>
            <ul>
              {mayNot.map((key) => (
                <li key={key}>
                  <Icon name="lock" size={20} />
                  {t[key] as string}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <p className="muted">{t[ask] as string}</p>
    </>
  );
}

function Comfort() {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { run, busy } = useWorkspace();
  const { state, turnOn } = useDevice();
  // Only somebody whom a customer can wait for has notices to get.
  const called = useHost().learner !== 'finance';
  const said = {
    on: t.deviceOn,
    blocked: t.deviceBlocked,
    needsHome: t.deviceNeedsHome,
    unsupported: t.deviceUnsupported,
  } as Partial<Record<typeof state, string>>;
  return (
    <div className="welcome-comfort">
      <fieldset className="theme-choice">
        <legend>{t.welcomeLanguage}</legend>
        <div className="switch">
          {(['en', 'ar'] as const).map((value) => (
            <label key={value} data-on={locale === value || undefined}>
              <input
                type="radio"
                name="welcome-language"
                value={value}
                checked={locale === value}
                onChange={() => setLocale(value)}
              />
              <span lang={value}>{value === 'en' ? 'English' : 'العربية'}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <ThemeChoice />
      {called && state !== 'noServer' && (
        <section>
          <h3>{t.welcomeNotices}</h3>
          <p className="muted">{t.welcomeNoticesNote}</p>
          {state === 'off' ? (
            <button className="quiet" disabled={busy} onClick={() => void run(turnOn)}>
              <Icon name="device" size={20} />
              {t.turnOn}
            </button>
          ) : (
            said[state] && <p role="status">{said[state]}</p>
          )}
          {state === 'needsHome' && (
            <Link className="line-link" href="/settings/device">
              {t.thisDevice}
            </Link>
          )}
        </section>
      )}
    </div>
  );
}
