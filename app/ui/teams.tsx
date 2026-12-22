'use client';

import { useText } from './preferences';
import { useWorkspace } from './session';

export default function Teams() {
  const t = useText();
  const { snapshot, busy, run, submit, write } = useWorkspace();
  const { teams, staff } = snapshot;
  const people = staff.filter(({ role }) => role !== 'finance');
  const managers = staff.filter(({ role }) => role === 'manager');

  return (
    <>
      <div>
        {[...teams, undefined].map((team) => (
          <details key={team ? `${team.id}:${team.name}:${team.members.join()}` : `new:${teams.length}`}>
            <summary>{team?.name ?? t.addTeam}</summary>
            <form
              className="stack"
              onSubmit={(event) =>
                submit(event, (fields) =>
                  write({
                    action: 'team',
                    team: team?.id,
                    name: fields.get('teamName'),
                    members: fields.getAll('teamMember'),
                  }),
                )
              }
            >
              <label>
                {t.teamName}
                <input name="teamName" required maxLength={140} defaultValue={team?.name} />
              </label>
              <fieldset className="stack tight">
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
              <div>
                <button className="primary" disabled={busy}>
                  {t.saveTeam}
                </button>
              </div>
            </form>
          </details>
        ))}
      </div>
      {managers.length > 0 && (
        <section className="section">
          <h2>{t.managerAccess}</h2>
          {managers.map((person) => (
            <label key={person.user_id}>
              {person.name}
              <select
                value={person.scope}
                disabled={busy}
                onChange={(event) => {
                  const scope = event.target.value;
                  void run(() => write({ action: 'member-scope', member: person.user_id, scope }));
                }}
              >
                <option value="workspace">{t.wholeWorkspace}</option>
                <option value="teams">{t.ownTeams}</option>
              </select>
            </label>
          ))}
        </section>
      )}
    </>
  );
}
