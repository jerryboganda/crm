'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Notice } from '../../src/conversation-actions';
import type { en } from '../language';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';

const labels: Record<Notice['kind'], [plain: keyof typeof en, named: keyof typeof en]> = {
  mention: ['noticeMentionPlain', 'noticeMention'],
  assigned: ['noticeAssigned', 'noticeAssignedBy'],
  unassigned: ['noticeUnassigned', 'noticeUnassigned'],
  failed: ['noticeFailed', 'noticeFailed'],
  paid: ['noticePaid', 'noticePaid'],
  access: ['noticeAccess', 'noticeAccess'],
  rating: ['noticeRating', 'noticeRating'],
  followup: ['noticeFollowup', 'noticeFollowup'],
  correction: ['noticeCorrection', 'noticeCorrection'],
  claim: ['noticeClaim', 'noticeClaim'],
  case: ['noticeCase', 'noticeCase'],
};

function useNoticeText() {
  const t = useText();
  return ({ kind, by }: Notice) => {
    const [plain, named] = labels[kind];
    return by ? fill(t[named], { by }) : t[plain];
  };
}

/** Where the work that a notice asks for is done. */
const placeOf = ({ kind, conversation }: Notice) =>
  kind === 'claim' ? '/sales/review' : kind === 'case' ? '/cases' : conversationLink(conversation);

/** What was addressed to this person and not opened yet. */
export function ForYou() {
  const t = useText();
  const text = useNoticeText();
  const { active, snapshot, busy, run, post, refresh } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { notices } = snapshot;
  if (!notices.length) return null;
  return (
    <section className="panel stack tight" aria-label={t.alerts}>
      <h2>{t.alerts}</h2>
      <ul className="lines">
        <AnimatePresence initial={false}>
          {notices.map((notice) => (
            <m.li key={notice.id} layout="position" exit={{ opacity: 0 }}>
              <Link className="line" href={placeOf(notice)} prefetch={false}>
                <span>
                  <strong dir="auto">{notice.name ?? t.someCustomer}</strong>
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
      {notices.length > 1 && active.role !== 'finance' && (
        <div>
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
        </div>
      )}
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
            <Link href={placeOf(shown)} prefetch={false} onClick={() => setShown(undefined)}>
              <strong dir="auto">{shown.name ?? t.someCustomer}</strong>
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
  if (!me || snapshot.colleagues.length < 2) return null;
  return (
    <div className="availability" role="group" aria-label={t.availability}>
      <p className="small" role="status">
        {me.away ? t.awayNow : t.availableNow}
      </p>
      <button
        className={me.away ? 'primary' : 'quiet'}
        disabled={busy}
        onClick={() => void run(() => write({ action: 'away', away: !me.away }))}
      >
        {me.away ? t.comeBack : t.goAway}
      </button>
    </div>
  );
}
