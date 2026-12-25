'use client';

import { useState } from 'react';
import type { LeaveView } from '../../src/unsubscribe';
import { LanguageSwitch } from './legal';
import { fill, usePreferences, useText } from './preferences';
import { Wordmark } from './wordmark';

function Frame({ children }: { children: React.ReactNode }) {
  const { locale } = usePreferences();
  return (
    <div className="entry" lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <header>
        <Wordmark />
        <LanguageSwitch />
      </header>
      <main className="entry-single stack">{children}</main>
    </div>
  );
}

/** One press and it is done. Nobody has to sign in or give a reason. */
export function Unsubscribe({ view, token }: { view: LeaveView; token: string }) {
  const t = useText();
  const [left, setLeft] = useState(view.left);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'leaveFailed' | 'tooMany'>();
  const digest = view.what === 'digest';
  const say = (text: string) => fill(text, { name: view.business });

  async function stop() {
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
    <Frame>
      <div role="status" className="stack">
        <h1 dir="auto">{say(left ? t.leaveDone : digest ? t.leaveDigest : t.leaveMessages)}</h1>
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
      </div>
      {!left && (
        <div>
          <button className="primary" disabled={busy} onClick={() => void stop()}>
            {digest ? t.leaveDigestGo : t.leaveMessagesGo}
          </button>
        </div>
      )}
      {problem && (
        <div role="alert">
          <p>{t[problem]}</p>
        </div>
      )}
    </Frame>
  );
}

export function UnsubscribeMissing({ problem }: { problem: 'leaveMissing' | 'tooMany' }) {
  const t = useText();
  return (
    <Frame>
      <h1>{t[problem]}</h1>
      {problem === 'leaveMissing' && <p>{t.leaveMissingHelp}</p>}
    </Frame>
  );
}
