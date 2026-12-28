'use client';

import * as m from 'motion/react-m';
import { useEffect, useState } from 'react';
import type { OpenInvitation } from '../../src/invitations';
import { LinkToShare } from './copy-field';
import { initials } from './frame';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useSession, useWorkspace } from './session';
import { State } from './toolbar';

/** What a person with this role can see and do, for whoever chooses it and for whoever receives it. */
export const roleHelp = {
  agent: 'roleAgentHelp',
  manager: 'roleManagerHelp',
  finance: 'roleFinanceHelp',
} as const;
type Invited = keyof typeof roleHelp;

export function InviteForm({ onInvited }: { onInvited?: () => void }) {
  const t = useText();
  const { flags, submit, write } = useWorkspace();
  const [role, setRole] = useState<Invited>('agent');
  const [link, setLink] = useState({ url: '', email: '' });
  return (
    <form
      className="section"
      onSubmit={(event) => {
        const form = event.currentTarget;
        submit(event, async (fields) => {
          const sent = await write({ action: 'invite', ...Object.fromEntries(fields) });
          setLink({ url: sent.url, email: String(fields.get('email')) });
          form.reset();
          setRole('agent');
          onInvited?.();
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
          <select
            name="role"
            value={role}
            aria-describedby="invite-role"
            onChange={(event) => setRole(event.target.value as Invited)}
          >
            <option value="agent">{t.agent}</option>
            <option value="manager">{t.manager}</option>
            <option value="finance">{t.finance}</option>
          </select>
        </label>
      </div>
      <p className="small muted" id="invite-role">
        {t[roleHelp[role]]}
      </p>
      <div>
        <Save>{t.invite}</Save>
      </div>
      {link.url && <LinkToShare value={link.url} name={link.email} hint={t.invitationHelp} />}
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
    if (failed) return { tone: 'bad', icon: 'alert', text: t.inviteFailed } as const;
    if (sent_at)
      return { tone: 'good', icon: 'check', text: fill(t.inviteSent, { time: date(sent_at) }) } as const;
    const text = flags.emailRecovery ? t.inviteSending : flags.links ? t.inviteByHand : t.inviteDemo;
    return { tone: 'wait', icon: flags.emailRecovery ? 'clock' : 'link', text } as const;
  };
  return (
    <section className="section">
      <h2>{t.pendingInvitations}</h2>
      <ul className="lines">
        {snapshot.invitations.map((item) => {
          const { tone, icon, text } = state(item);
          return (
            <m.li layout="position" className="line line-wraps invitation" key={item.id}>
              <div>
                <p>
                  <strong>
                    <bdi>{item.email}</bdi>
                  </strong>{' '}
                  <span className="muted small">{t[item.role]}</span>
                </p>
                <State tone={tone} icon={icon}>
                  {text}
                </State>
                <p className="small muted">{fill(t.inviteUntil, { time: date(item.expires_at) })}</p>
              </div>
              <div className="row">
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
                  <Icon name={flags.emailRecovery ? 'send' : 'link'} size={20} />
                  {again}
                </button>
                <button
                  className="quiet"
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
                  <Icon name="trash" size={20} />
                  {t.inviteCancel}
                </button>
              </div>
              {links[item.id] && <LinkToShare value={links[item.id]} name={item.email} />}
            </m.li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Invitations sent to this person's confirmed address, so losing the email does not lock anyone out. `first` says that
 * nothing else is on the screen yet, so the role is explained too.
 */
export function InvitedTo({ first = false }: { first?: boolean }) {
  const t = useText();
  const { snapshot, busy, run, post, refresh } = useSession();
  if (!snapshot?.invited.length) return null;
  return (
    <section className="panel stack tight invited" aria-label={t.yourInvitations}>
      <h2>{t.yourInvitations}</h2>
      <ul className="lines">
        {snapshot.invited.map(({ id, workspace_id, business, role }) => (
          <li className="line line-wraps" key={id}>
            <div className="person">
              <span className="avatar" aria-hidden="true">
                {initials(business)}
              </span>
              <div>
                <p>{fill(t.invitedAs, { business, role: t[role] })}</p>
                {first && role in roleHelp && <p className="small muted">{t[roleHelp[role as Invited]]}</p>}
              </div>
            </div>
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
