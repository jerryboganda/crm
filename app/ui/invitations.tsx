'use client';

import * as m from 'motion/react-m';
import { useEffect, useState } from 'react';
import type { OpenInvitation } from '../../src/invitations';
import { fill, useText } from './preferences';
import { useFormats, useSession, useWorkspace } from './session';

export function InviteForm() {
  const t = useText();
  const { flags, busy, submit, write } = useWorkspace();
  const [link, setLink] = useState('');
  return (
    <form
      className="section"
      onSubmit={(event) => {
        const form = event.currentTarget;
        submit(event, async (fields) => {
          const sent = await write({ action: 'invite', ...Object.fromEntries(fields) });
          setLink(sent.url);
          form.reset();
        });
      }}
    >
      <h2>{t.invitePerson}</h2>
      <div className="fields">
        <label>
          {t.email}
          <input
            type="email"
            autoComplete="off"
            name="email"
            required
            placeholder={flags.demo ? t.exampleEmail : undefined}
          />
        </label>
        <label>
          {t.role}
          <select name="role">
            <option value="agent">{t.agent}</option>
            <option value="manager">{t.manager}</option>
            <option value="finance">{t.finance}</option>
          </select>
        </label>
        <button className="primary" disabled={busy}>
          {t.invite}
        </button>
      </div>
      {link && (
        <label>
          {t.invitation}
          <input value={link} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
          <span className="hint">{t.invitationHelp}</span>
        </label>
      )}
    </form>
  );
}

export function PendingInvitations() {
  const t = useText();
  const { active, snapshot, flags, busy, run, write, ask, refresh } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const [links, setLinks] = useState<Record<string, string>>({});
  const sending =
    flags.emailRecovery && snapshot.invitations.some(({ sent_at, failed }) => !sent_at && !failed);
  useEffect(() => {
    if (!sending) return;
    const timer = window.setInterval(() => void refresh().catch(() => {}), 4_000);
    return () => window.clearInterval(timer);
  }, [sending, refresh]);
  if (!snapshot.invitations.length) return null;
  const again = flags.emailRecovery ? t.inviteAgain : t.inviteLink;
  const state = ({ failed, sent_at }: OpenInvitation) => {
    if (failed) return t.inviteFailed;
    if (sent_at) return fill(t.inviteSent, { time: date(sent_at) });
    return flags.emailRecovery ? t.inviteSending : t.inviteDemo;
  };
  return (
    <section className="section">
      <h2>{t.pendingInvitations}</h2>
      <ul className="lines">
        {snapshot.invitations.map((item) => (
          <m.li layout="position" className="line line-wraps" key={item.id}>
            <span>
              <bdi>{item.email}</bdi> <span className="muted small">{t[item.role]}</span>
              <br />
              <span className={item.failed ? 'small notice warning' : 'small muted'}>{state(item)}</span>
              <br />
              <span className="small muted">{fill(t.inviteUntil, { time: date(item.expires_at) })}</span>
            </span>
            <span className="row">
              <button
                className="quiet"
                disabled={busy}
                aria-label={`${again}: ${item.email}`}
                onClick={() =>
                  void run(async () => {
                    const { url } = await write({ action: 'invite', email: item.email, role: item.role });
                    setLinks((shown) => ({ ...shown, [item.id]: url }));
                  })
                }
              >
                {again}
              </button>
              <button
                className="danger"
                disabled={busy}
                aria-label={`${t.inviteCancel}: ${item.email}`}
                onClick={() =>
                  void ask({
                    title: item.email,
                    detail: t.inviteCancelConfirm,
                    confirm: t.inviteCancel,
                  }).then((agreed) => {
                    if (agreed) void run(() => write({ action: 'cancel-invitation', invitation: item.id }));
                  })
                }
              >
                {t.inviteCancel}
              </button>
            </span>
            {links[item.id] && (
              <input
                className="line-field"
                aria-label={`${t.invitation}: ${item.email}`}
                value={links[item.id]}
                readOnly
                dir="ltr"
                onFocus={(event) => event.target.select()}
              />
            )}
          </m.li>
        ))}
      </ul>
    </section>
  );
}

/** Invitations sent to this person's confirmed address, so losing the email does not lock anyone out. */
export function InvitedTo() {
  const t = useText();
  const { snapshot, busy, run, post, refresh } = useSession();
  if (!snapshot?.invited.length) return null;
  return (
    <section className="panel stack tight" aria-label={t.yourInvitations}>
      <h2>{t.yourInvitations}</h2>
      <ul className="lines">
        {snapshot.invited.map(({ id, workspace_id, business, role }) => (
          <li className="line line-wraps" key={id}>
            <span>{fill(t.invitedAs, { business, role: t[role] })}</span>
            <button
              className="primary"
              disabled={busy}
              aria-label={fill(t.joinBusiness, { business })}
              onClick={() =>
                void run(async () => {
                  await post('/api/workspace', { action: 'join', invitation: id }, workspace_id);
                  await refresh(workspace_id);
                })
              }
            >
              {t.accept}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
