'use client';

import { useId, useState } from 'react';
import { type Permission, usualPermissions } from '../../src/permissions';
import type { Snapshot } from '../../src/workspace';
import type { en } from '../language';
import { LinkToShare } from './copy-field';
import { Page } from './frame';
import { InviteForm, PendingInvitations } from './invitations';
import { fill, usePreferences, useText } from './preferences';
import { useWorkspace } from './session';

type Person = NonNullable<Snapshot['staff']>[number];
const roles = ['admin', 'manager', 'agent', 'finance'] as const;
type Role = (typeof roles)[number];
const roleHelp: Record<Role, keyof typeof en> = {
  admin: 'roleAdminHelp',
  manager: 'roleManagerHelp',
  agent: 'roleAgentHelp',
  finance: 'roleFinanceHelp',
};
export const rights: { permission: Permission; label: keyof typeof en; help: keyof typeof en }[] = [
  { permission: 'verify_payments', label: 'mayVerify', help: 'mayVerifyHelp' },
  { permission: 'change_targets', label: 'mayTarget', help: 'mayTargetHelp' },
  { permission: 'export_data', label: 'mayExport', help: 'mayExportHelp' },
];
const roleOf = ({ role, deputy }: Person) => (deputy ? 'admin' : role);

export function TeamAccess() {
  const t = useText();
  const { snapshot } = useWorkspace();
  const me = snapshot.staff.find(({ user_id }) => user_id === snapshot.viewer);
  return (
    <Page title={t.team}>
      <ul className="lines">
        {snapshot.staff.map((person) => (
          <Member key={person.user_id} person={person} />
        ))}
      </ul>
      <PendingInvitations />
      <InviteForm />
      {me && roleOf(me) === 'owner' && snapshot.staff.length > 1 && <HandBusiness />}
    </Page>
  );
}

function Member({ person }: { person: Person }) {
  const t = useText();
  const { locale } = usePreferences();
  const { flags, snapshot, busy, run, write, ask } = useWorkspace();
  const [link, setLink] = useState('');
  const [open, setOpen] = useState(false);
  const role = roleOf(person);
  const teams = snapshot.teams.filter(({ members }) => members.includes(person.user_id));
  const sees = person.role === 'manager' && person.scope === 'teams' && t.ownTeams;
  const inTeams = new Intl.ListFormat(locale, { type: 'conjunction' }).format(teams.map(({ name }) => name));
  return (
    <li className="line line-wraps">
      <span className="stack tight">
        <span>
          <strong>{person.name}</strong> <span className="muted small">{t[role]}</span>
        </span>
        {(sees || inTeams) && (
          <span className="muted small">
            <bdi>{[sees, inTeams].filter(Boolean).join(': ')}</bdi>
          </span>
        )}
      </span>
      {role !== 'owner' && person.user_id !== snapshot.viewer && (
        <>
          <div className="row">
            {flags.links && (
              <button
                className="quiet"
                disabled={busy}
                aria-label={`${t.passwordLink}: ${person.name}`}
                onClick={() =>
                  void ask({
                    title: person.name,
                    detail: t.passwordLinkConfirm,
                    confirm: t.passwordLink,
                  }).then((agreed) => {
                    if (agreed)
                      void run(async () =>
                        setLink((await write({ action: 'password-link', member: person.user_id })).url),
                      );
                  })
                }
              >
                {t.passwordLink}
              </button>
            )}
            {(flags.emailRecovery || flags.links) && (
              <button
                className="quiet"
                disabled={busy}
                aria-label={`${t.authenticatorReset}: ${person.name}`}
                onClick={() =>
                  void ask({
                    title: person.name,
                    detail: flags.links ? t.authenticatorResetByHand : t.authenticatorResetConfirm,
                    confirm: t.authenticatorReset,
                  }).then((agreed) => {
                    if (agreed)
                      void run(() => write({ action: 'reset-authenticator', member: person.user_id }));
                  })
                }
              >
                {t.authenticatorReset}
              </button>
            )}
            <button
              className="danger"
              disabled={busy}
              aria-label={`${t.revoke}: ${person.name}`}
              onClick={() =>
                void ask({ title: person.name, detail: t.revokeConfirm, confirm: t.revoke }).then(
                  (agreed) => {
                    if (agreed) void run(() => write({ action: 'revoke', member: person.user_id }));
                  },
                )
              }
            >
              {t.revoke}
            </button>
          </div>
          <details className="line-field" onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary aria-label={fill(t.changeItem, { name: person.name })}>{t.change}</summary>
            {open && (
              <MemberForm
                // Somebody else may change this person meanwhile, and the form then starts from what is true.
                key={[role, person.scope, person.permissions, teams.map(({ id }) => id)].join(' ')}
                person={person}
                teams={teams.map(({ id }) => id)}
              />
            )}
          </details>
        </>
      )}
      {link && <LinkToShare value={link} name={person.name} hint={t.passwordLinkHint} />}
    </li>
  );
}

function MemberForm({ person, teams }: { person: Person; teams: string[] }) {
  const t = useText();
  const id = useId();
  const { snapshot, busy, submit, write } = useWorkspace();
  const was = roleOf(person) as Role;
  const [role, setRole] = useState(was);
  const [scope, setScope] = useState(person.scope);
  const [inTeams, setInTeams] = useState(teams);
  const [may, setMay] = useState(person.permissions);
  const flip = <T,>(list: T[], one: T) =>
    list.includes(one) ? list.filter((other) => other !== one) : [...list, one];
  const limited = role === 'manager' && scope === 'teams';
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, () =>
          write({
            action: 'member',
            member: person.user_id,
            role,
            ...(role === 'manager' && { scope }),
            ...(role !== 'finance' && { teams: inTeams }),
            ...(role !== 'admin' && { permissions: may }),
          }),
        )
      }
    >
      <label>
        {t.role}
        <select
          value={role}
          aria-describedby={`${id}-role`}
          onChange={(event) => {
            const next = event.target.value as Role;
            setRole(next);
            setMay(next === was ? person.permissions : usualPermissions(next));
          }}
        >
          {roles.map((name) => (
            <option key={name} value={name}>
              {t[name]}
            </option>
          ))}
        </select>
        <span className="hint" id={`${id}-role`}>
          {t[roleHelp[role]]} {role === 'finance' && was !== role && t.roleFinanceMoves}
        </span>
      </label>
      {role === 'manager' && (
        <label>
          {t.managerAccess}
          <select
            value={scope}
            aria-describedby={limited ? `${id}-scope` : undefined}
            onChange={(event) => setScope(event.target.value as Person['scope'])}
          >
            <option value="workspace">{t.wholeWorkspace}</option>
            {(snapshot.teams.length > 0 || limited) && <option value="teams">{t.ownTeams}</option>}
          </select>
          {limited && (
            <span className="hint" id={`${id}-scope`}>
              {t.ownTeamsHelp}
            </span>
          )}
        </label>
      )}
      {role !== 'finance' && snapshot.teams.length > 0 && (
        <fieldset className="stack tight">
          <legend>{t.teams}</legend>
          {snapshot.teams.map((team) => (
            <label className="toggle" key={team.id}>
              <input
                type="checkbox"
                checked={inTeams.includes(team.id)}
                onChange={() => setInTeams((list) => flip(list, team.id))}
              />
              <bdi>{team.name}</bdi>
            </label>
          ))}
        </fieldset>
      )}
      {limited && !inTeams.length && (
        <p className="notice" role="status">
          {t.noTeamsPicked}
        </p>
      )}
      {role !== 'admin' && (
        <fieldset className="stack tight">
          <legend>{t.staffMayAlso}</legend>
          {rights.map(({ permission, label, help }) => (
            <label className="toggle" key={permission}>
              <input
                type="checkbox"
                checked={may.includes(permission)}
                onChange={() => setMay((list) => flip(list, permission))}
              />
              <span className="stack tight">
                {t[label]}
                <span className="hint">{t[help]}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div>
        <button className="primary" disabled={busy}>
          {t.saveFlow}
        </button>
      </div>
    </form>
  );
}

/** Last on the page and closed, because one press here cannot be taken back by the person who made it. */
function HandBusiness() {
  const t = useText();
  const { active, snapshot, busy, submit, write } = useWorkspace();
  const others = snapshot.staff.filter(({ user_id }) => user_id !== snapshot.viewer);
  return (
    <details>
      <summary>{t.handBusiness}</summary>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, (fields) =>
            write({
              action: 'transfer-ownership',
              member: fields.get('member'),
              name: fields.get('business'),
            }),
          )
        }
      >
        <p>{t.handBusinessHelp}</p>
        <div className="fields">
          <label>
            {t.newOwner}
            <select name="member" required defaultValue="">
              <option value="" disabled>
                {t.chooseColleague}
              </option>
              {others.map(({ user_id, name }) => (
                <option key={user_id} value={user_id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {fill(t.dataNameAgain, { name: active.name })}
            <input name="business" required maxLength={200} dir="auto" autoComplete="off" />
          </label>
        </div>
        <div>
          <button className="danger" disabled={busy}>
            {t.handBusiness}
          </button>
        </div>
      </form>
    </details>
  );
}
