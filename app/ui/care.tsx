'use client';

import Link from 'next/link';
import type { Trouble } from '../../src/operators';
import { fill, useText } from './preferences';
import { useDays } from './reports/frame';
import { useWorkspace } from './session';

/** Above every page: what has stopped for the whole business, and why. */
export function CareBanner() {
  const t = useText();
  const day = useDays();
  const { active, snapshot } = useWorkspace();
  const { closing, pauses } = snapshot.care ?? {};
  if (!closing && !pauses?.length) return null;
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: active.time_zone });
  return (
    <div className="support-banner is-inline" role="status">
      {closing && <p>{fill(t.bannerClosing, { date: day(local.format(new Date(closing))) })}</p>}
      {closing && active.role === 'owner' && (
        <Link className="button quiet" href="/settings/data">
          {t.bannerReview}
        </Link>
      )}
      {pauses?.map(({ target, reason }) => (
        <p key={target}>{fill(t.heldWhy, { what: t[`held_${target}`], reason })}</p>
      ))}
    </div>
  );
}

/** Where each problem is put right, and whether only the owner can open that page. */
const places: Record<Trouble, { href: string; owner?: boolean } | null> = {
  channel: { href: '/settings/channels', owner: true },
  website: { href: '/settings/connections', owner: true },
  updates: { href: '/settings/developers', owner: true },
  sending: { href: '/inbox' },
  ai: { href: '/settings/ai' },
  work: null,
};

/** Tells whoever runs the business what is broken, and says nothing when all is well. */
export function TroublePrompts() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  return snapshot.care?.troubles.map((code) => {
    const place = places[code];
    const open = place && (!place.owner || active.role === 'owner');
    const words = (
      <>
        <strong>{t[`trouble_${code}`]}</strong>
        <span>{place?.owner && !open ? t.troubleOwner : t[`trouble_${code}_help`]}</span>
      </>
    );
    return open ? (
      <Link className="setup-prompt" href={place.href} key={code}>
        {words}
      </Link>
    ) : (
      <p className="setup-prompt" key={code}>
        {words}
      </p>
    );
  });
}

export function MorningEmail() {
  const t = useText();
  const { active, flags, snapshot, busy, run, write } = useWorkspace();
  if (active.role === 'support' || flags.links) return null;
  return (
    <section className="section">
      <h2>{t.digestTitle}</h2>
      <p className="muted">{t.digestHelp}</p>
      <label className="toggle">
        <input
          type="checkbox"
          checked={!!snapshot.care?.digest}
          disabled={busy}
          onChange={(event) => {
            const on = event.target.checked;
            void run(() => write({ action: 'digest', on }));
          }}
        />
        {t.digestOn}
      </label>
    </section>
  );
}
