'use client';

import { useEffect, useRef, useState } from 'react';
import type { LeaveView } from '../../src/unsubscribe';
import { EntryFrame, EntryState, Work } from './entry';
import { Icon } from './icons';
import { fill, useText } from './preferences';

/** One press and it is done. Nobody has to sign in or give a reason. */
export function Unsubscribe({ view, token }: { view: LeaveView; token: string }) {
  const t = useText();
  const [left, setLeft] = useState(view.left);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'leaveFailed' | 'tooMany'>();
  const title = useRef<HTMLHeadingElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    // The button that had the focus is gone, and the news is in the heading.
    if (left && pressed.current) title.current?.focus();
  }, [left]);
  const digest = view.what === 'digest';
  const say = (text: string) => fill(text, { name: view.business });

  async function stop() {
    pressed.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      const response = await fetch(`/api/unsubscribe/${token}`, { method: 'POST' });
      if (response.ok) setLeft(true);
      else setProblem(response.status === 429 ? 'tooMany' : 'leaveFailed');
    } catch {
      setProblem('leaveFailed');
    }
    setBusy(false);
  }

  return (
    // The reader knows the business that writes to them. The name of this service would mean nothing here.
    <EntryFrame name={view.business}>
      <section className="panel stack">
        <EntryState
          icon="bell"
          tone={left ? 'good' : 'brand'}
          title={say(left ? t.leaveDone : digest ? t.leaveDigest : t.leaveMessages)}
          live
          ref={title}
          tabIndex={-1}
          dir="auto"
        >
          <p>
            {say(
              left
                ? digest
                  ? t.leaveDigestDone
                  : t.leaveMessagesDone
                : digest
                  ? t.leaveDigestHelp
                  : t.leaveMessagesHelp,
            )}
          </p>
        </EntryState>
        {problem && (
          <div role="alert" className="entry-note is-danger">
            <Icon name="alert" size={20} />
            <p>{t[problem]}</p>
          </div>
        )}
        {!left && (
          <Work type="button" className="primary wide" working={busy} onClick={() => void stop()}>
            {digest ? t.leaveDigestGo : t.leaveMessagesGo}
          </Work>
        )}
      </section>
    </EntryFrame>
  );
}

export function UnsubscribeMissing({ problem }: { problem: 'leaveMissing' | 'tooMany' }) {
  const t = useText();
  return (
    <EntryFrame>
      <section className="panel">
        <EntryState icon={problem === 'leaveMissing' ? 'link' : 'clock'} tone="wait" title={t[problem]}>
          {problem === 'leaveMissing' && <p>{t.leaveMissingHelp}</p>}
        </EntryState>
      </section>
    </EntryFrame>
  );
}
