'use client';

import type { Snapshot } from '../src/workspace';
import { ar, en } from './language';

type Active = Snapshot & { active: NonNullable<Snapshot['active']> };

export default function Teams({
  snapshot,
  locale,
  busy,
  onAct,
}: {
  snapshot: Active;
  locale: 'en' | 'ar';
  busy: boolean;
  onAct: (action: object) => Promise<void>;
}) {
  const t = locale === 'ar' ? ar : en;
  const { teams, staff } = snapshot;
  const people = staff.filter(({ role }) => role !== 'finance');
  const managers = staff.filter(({ role }) => role === 'manager');

  return (
    <details className="card">
      <summary>{t.teams}</summary>
      <p className="muted">{t.teamsHelp}</p>
      {[...teams, undefined].map((team) => (
        <details key={team ? `${team.id}:${team.name}:${team.members.join()}` : `new:${teams.length}`}>
          <summary>{team?.name ?? t.addTeam}</summary>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              void onAct({
                action: 'team',
                team: team?.id,
                name: fields.get('teamName'),
                members: fields.getAll('teamMember'),
              });
            }}
          >
            <label>
              {t.teamName}
              <input name="teamName" required maxLength={140} defaultValue={team?.name} />
            </label>
            <fieldset className="stack">
              <legend>{t.teamMembers}</legend>
              {people.map((person) => (
                <label className="toggle" key={person.user_id}>
                  <input
                    type="checkbox"
                    name="teamMember"
                    value={person.user_id}
                    defaultChecked={team?.members.includes(person.user_id)}
                  />
                  {person.name}
                </label>
              ))}
            </fieldset>
            <button className="quiet" disabled={busy}>
              {t.saveTeam}
            </button>
          </form>
        </details>
      ))}
      {managers.map((person) => (
        <label key={person.user_id}>
          {t.managerAccess} · {person.name}
          <select
            value={person.scope}
            disabled={busy}
            onChange={(event) =>
              void onAct({ action: 'member-scope', member: person.user_id, scope: event.target.value })
            }
          >
            <option value="workspace">{t.wholeWorkspace}</option>
            <option value="teams">{t.ownTeams}</option>
          </select>
        </label>
      ))}
    </details>
  );
}
