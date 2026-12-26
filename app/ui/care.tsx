'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Trouble } from '../../src/operators';
import { Page } from './frame';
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
  late: { href: '/inbox?queue=overdue' },
  notices: null,
  work: null,
};

/** Says who has a problem in this business. An owner who works alone needs no line that says so. */
export function TroubleContact() {
  const t = useText();
  const { snapshot } = useWorkspace();
  const people = snapshot.care?.alerts?.people ?? [];
  const mine = people.some(({ id }) => id === snapshot.viewer);
  if (!people.length || (mine && snapshot.staff.length === 1)) return null;
  return (
    <span className="small muted">
      {mine ? t.troubleYours : fill(t.troubleWith, { name: people.map(({ name }) => name).join(' · ') })}
    </span>
  );
}

/** What to do about a lost channel. Only an owner can connect it, so a manager reads whom to ask. */
export function ChannelSteps({ asks }: { asks?: boolean }) {
  const t = useText();
  return (
    <ol className="steps">
      <li>{asks ? t.channelStepAsk : t.channelStepSame}</li>
      <li>{t.channelStepWait}</li>
      <li>{t.channelStepCheck}</li>
    </ol>
  );
}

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
        {/* Without a place to repair it, it is with whoever runs the service, as the words above say. */}
        {place && <TroubleContact />}
        {code === 'channel' && !open && <ChannelSteps asks />}
      </>
    );
    return open ? (
      <Link className="setup-prompt" href={place.href} key={code}>
        {words}
      </Link>
    ) : (
      <div className="setup-prompt" key={code}>
        {words}
      </div>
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

const watched = Object.keys(places) as Trouble[];

export function AlertSettings() {
  const t = useText();
  const { flags, snapshot, busy, submit, write } = useWorkspace();
  const { alerts, troubles = [] } = snapshot.care ?? {};
  const [late, setLate] = useState(!!alerts?.lateFollowups);
  if (!alerts) return null;
  const able = snapshot.staff.filter(({ role }) => role === 'owner' || role === 'manager');
  // Somebody who left is still stored there, and the owners already took over.
  const contact = able.some(({ user_id }) => user_id === alerts.contact) ? alerts.contact! : '';
  return (
    <Page title={t.alertsTitle} note={t.alertsHelp}>
      {flags.links && <p className="notice">{t.alertsNoMail}</p>}
      <form
        className="stack"
        key={JSON.stringify([contact, alerts.lateFollowups])}
        onSubmit={(event) =>
          submit(event, (fields) =>
            write({
              action: 'alerts',
              contact: fields.get('contact') || null,
              lateFollowups: late ? Number(fields.get('late')) : null,
            }),
          )
        }
      >
        <label>
          {t.alertsContact}
          <select name="contact" defaultValue={contact}>
            <option value="">{t.alertsOwners}</option>
            {able.map(({ user_id, name }) => (
              <option key={user_id} value={user_id}>
                {name}
              </option>
            ))}
          </select>
          <span className="hint">{t.alertsContactHelp}</span>
        </label>
        <p className="hint">{t.alertsPhone}</p>
        <label className="toggle">
          <input type="checkbox" checked={late} onChange={(event) => setLate(event.target.checked)} />
          {t.alertsLate}
        </label>
        {late && (
          <label>
            {t.alertsLateCount}
            <input
              className="short"
              name="late"
              type="number"
              min={1}
              max={1000}
              required
              defaultValue={alerts.lateFollowups ?? 20}
            />
          </label>
        )}
        <div>
          <button className="primary" disabled={busy}>
            {t.alertsSave}
          </button>
        </div>
      </form>
      <section className="section">
        <h2>{t.alertsWatched}</h2>
        <ul className="lines">
          {watched.map((code) => (
            <li className="line line-wraps" key={code}>
              <span>{t[`trouble_${code}`]}</span>
              {troubles.includes(code) && <strong>{t.alertsOpen}</strong>}
            </li>
          ))}
        </ul>
      </section>
    </Page>
  );
}
