'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Notice } from '../../src/conversation-actions';
import { noticeKind } from '../../src/notice-kinds';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';

function useNoticeText() {
  const t = useText();
  return ({ kind, by }: Notice) => {
    const { words, named } = noticeKind(kind);
    return (by && named ? fill(t[named], { by }) : t[words]) as string;
  };
}

/** Where the work that a notice asks for is done. */
const placeOf = ({ kind, conversation, message }: Notice) =>
  kind === 'correction-answer'
    ? `/review?message=${message}`
    : (noticeKind(kind).page ?? conversationLink(conversation));

/** These have lists of their own beside this one, which stay until the work is done. */
const listedElsewhere = ['task', 'reply-due', 'reply-overdue', 'unassigned'];

export const useForYou = () =>
  useWorkspace().snapshot.notices.filter(({ kind }) => !listedElsewhere.includes(kind));

/** What was addressed to this person and not opened yet. */
export function ForYou() {
  const t = useText();
  const text = useNoticeText();
  const { active, busy, run, post, refresh } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const notices = useForYou();
  if (!notices.length) return null;
  return (
    <section className="panel stack tight" aria-label={t.alerts}>
      <div className="panel-head">
        <h2>{t.alerts}</h2>
        {notices.length > 1 && active.role !== 'finance' && (
          <button
            className="text"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/workspace', { action: 'read-notices' });
                await refresh();
              })
            }
          >
            {t.markAllRead}
          </button>
        )}
      </div>
      <ul className="lines">
        <AnimatePresence initial={false}>
          {notices.map((notice) => (
            <m.li key={notice.id} layout="position" exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
              <Link className="line" href={placeOf(notice)} prefetch={false}>
                <span>
                  <strong>
                    <bdi>{notice.name ?? t.someCustomer}</bdi>
                  </strong>
                  <br />
                  <span className="small muted">
                    {text(notice)} · <bdi>{date(notice.at)}</bdi>
                  </span>
                </span>
              </Link>
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}

const shownFor = 10_000;

/** Interrupts gently when something new arrives. It stays on Today after this disappears. */
export function NewNotice({ open }: { open?: string }) {
  const t = useText();
  const text = useNoticeText();
  const { snapshot } = useWorkspace();
  const known = useRef(new Set(snapshot.notices.map(({ id }) => id)));
  const [shown, setShown] = useState<Notice>();

  useEffect(() => {
    const fresh = snapshot.notices.filter(({ id }) => !known.current.has(id));
    for (const { id } of fresh) known.current.add(id);
    const next = fresh.find(({ conversation }) => conversation !== open);
    if (next) setShown(next);
  }, [snapshot.notices, open]);

  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(undefined), shownFor);
    return () => window.clearTimeout(timer);
  }, [shown]);

  const waiting = shown && shown.conversation !== open && snapshot.notices.some(({ id }) => id === shown.id);
  return (
    <div role="status" className="new-notice">
      <AnimatePresence>
        {waiting && (
          <m.div
            key={shown.id}
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
          >
            <Icon name="bell" />
            <Link href={placeOf(shown)} prefetch={false} onClick={() => setShown(undefined)}>
              <strong>
                <bdi>{shown.name ?? t.someCustomer}</bdi>
              </strong>
              <span className="small">{text(shown)}</span>
            </Link>
            <button className="text" aria-label={t.dismiss} onClick={() => setShown(undefined)}>
              {t.close}
            </button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Availability() {
  const t = useText();
  const { snapshot, busy, run, write } = useWorkspace();
  const me = snapshot.colleagues.find(({ user_id }) => user_id === snapshot.viewer);
  if (!me) return null;
  // Where shifts are used, nobody is available before one starts or during a break.
  if (me.shift === 'off' || me.shift === 'break')
    return (
      <p className="small duty">
        <Icon name="clock" size={16} />
        <span>{me.shift === 'off' ? t.shiftOffNow : t.shiftBreakNow}</span>
      </p>
    );
  // Nobody else could take what a person who works alone passes on.
  if (snapshot.colleagues.length < 2) return null;
  return (
    <div className="availability" role="group" aria-label={t.availability}>
      <p className={`small duty ${me.away ? 'is-away' : 'is-here'}`} role="status">
        {me.away ? t.awayNow : t.availableNow}
      </p>
      <button
        className="quiet"
        disabled={busy}
        onClick={() => void run(() => write({ action: 'away', away: !me.away }))}
      >
        {me.away && <Icon name="check" size={18} />}
        {me.away ? t.comeBack : t.goAway}
      </button>
    </div>
  );
}
