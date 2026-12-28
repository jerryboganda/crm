'use client';

import Link from 'next/link';
import type { Removal } from '../../src/meta-access';
import type { en } from '../language';
import { kinds } from './channels';
import { fill, useText } from './preferences';
import { PromptMark } from './prompt';
import { useFormats, useWorkspace } from './session';

const why: Record<Removal['how'], keyof typeof en> = {
  permission: 'removalPermission',
  deletion: 'removalDeletion',
  account: 'removalAccount',
};

/** A channel that ended at Meta. New messages are missing from now on, so each owner reads why and what to do. */
export function Removals({ settings = false }: { settings?: boolean }) {
  const t = useText();
  const { active, snapshot, busy, run, post, refresh } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  return snapshot.removals?.map(({ id, kind, name, address, how, at }) => (
    <section className="panel stack tight" key={id}>
      <PromptMark icon="plug" />
      <h2>{fill(t.removalTitle, { channel: name ?? t[kinds[kind]] })}</h2>
      <p className="small muted">
        <bdi>{date(at)}</bdi>
        {address && (
          <>
            {' · '}
            <bdi dir="ltr">{address}</bdi>
          </>
        )}
      </p>
      <p>
        {t[why[how]]} {t.removalKept}
      </p>
      <div className="row">
        {!settings && (
          <Link className="button primary" href="/settings/channels">
            {t.removalAgain}
          </Link>
        )}
        <button
          className="quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              try {
                await post('/api/workspace', { action: 'read-removal', channel: id });
              } finally {
                await refresh();
              }
            })
          }
        >
          {t.linkMadeRead}
        </button>
      </div>
    </section>
  ));
}
