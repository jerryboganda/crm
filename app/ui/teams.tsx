'use client';

import { useState } from 'react';
import type { Snapshot } from '../../src/workspace';
import { Empty } from './empty';
import { initials, Page } from './frame';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

type Team = NonNullable<Snapshot['teams']>[number];
/** As many faces as fit beside a name on a phone. The number beside them counts everyone. */
const faces = 5;

export default function Teams() {
  const t = useText();
  const { active, snapshot, busy, run, write } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { teams, archivedTeams, staff } = snapshot;
  const managers = staff.filter(({ role }) => role === 'manager');
  const [adding, setAdding] = useState<boolean>();
  const add = !adding && (
    <button className="primary" autoFocus={adding === false} onClick={() => setAdding(true)}>
      <Icon name="plus" size={20} />
      {t.addTeam}
    </button>
  );

  return (
    <Page title={t.teams} note={t.teamsHelp} actions={teams.length > 0 && add}>
      {adding && (
        <section className="panel stack" aria-label={t.addTeam}>
          <h2>{t.addTeam}</h2>
          <TeamForm onDone={() => setAdding(false)} />
        </section>
      )}
      {teams.length === 0 ? (
        !adding && <Empty icon="users" title={t.teamsNone} action={add} />
      ) : (
        <div className="panel team-list">
          {teams.map((team) => {
            const members = staff.filter(({ user_id }) => team.members.includes(user_id));
            return (
              <details key={`${team.id}:${team.name}:${team.members.join()}`}>
                <summary>
                  <bdi className="team-name">{team.name}</bdi>
                  <span className="faces" aria-hidden="true">
                    {members.slice(0, faces).map(({ user_id, name }) => (
                      <span className="avatar" key={user_id}>
                        {initials(name)}
                      </span>
                    ))}
                  </span>
                  <span className="small muted team-size">
                    {team.members.length === 0
                      ? t.teamNobody
                      : team.members.length === 1
                        ? t.teamPerson
                        : fill(t.teamPeople, { count: count(team.members.length) })}
                  </span>
                </summary>
                <TeamForm team={team} />
              </details>
            );
          })}
        </div>
      )}
      {teams.length > 0 && managers.length > 0 && (
        <section className="panel stack" aria-labelledby="managers-see">
          <h2 id="managers-see">{t.managersSee}</h2>
          <div className="manager-lines">
            {managers.map((person) => (
              <label key={person.user_id}>
                <span className="person">
                  <span className="avatar" aria-hidden="true">
                    {initials(person.name)}
                  </span>
                  <bdi>{person.name}</bdi>
                </span>
                <select
                  aria-label={person.name}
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
          </div>
        </section>
      )}
      {archivedTeams.length > 0 && (
        <section className="section" aria-labelledby="archived-teams">
          <h2 id="archived-teams">{t.archivedTeams}</h2>
          <ul className="lines">
            {archivedTeams.map((team) => (
              <li className="line" key={team.id}>
                <bdi className="muted">{team.name}</bdi>
                <button
                  className="quiet"
                  disabled={busy}
                  aria-label={`${t.restoreTeam}: ${team.name}`}
                  onClick={() => void run(() => write({ action: 'restore-team', team: team.id }))}
                >
                  <Icon name="undo" size={20} />
                  {t.restoreTeam}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

/** Adds a team, or changes the one it is given. A refused one leaves the words in the form. */
function TeamForm({ team, onDone }: { team?: Team; onDone?: () => void }) {
  const t = useText();
  const { snapshot, busy, run, submit, write, ask } = useWorkspace();
  const people = snapshot.staff.filter(({ role }) => role !== 'finance');
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await write({
            action: 'team',
            team: team?.id,
            name: fields.get('teamName'),
            members: fields.getAll('teamMember'),
          });
          onDone?.();
        })
      }
    >
      <label>
        {t.teamName}
        <input
          name="teamName"
          required
          maxLength={140}
          dir="auto"
          autoFocus={!team}
          defaultValue={team?.name}
        />
      </label>
      <fieldset className="stack tight">
        <legend>{t.teamMembers}</legend>
        <div className="ticks">
          {people.map((person) => (
            <label className="toggle" key={person.user_id}>
              <input
                type="checkbox"
                name="teamMember"
                value={person.user_id}
                defaultChecked={team?.members.includes(person.user_id)}
              />
              <bdi>{person.name}</bdi>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="row">
        <Save>{t.saveTeam}</Save>
        {onDone && (
          <button type="button" className="quiet" onClick={onDone}>
            {t.cancel}
          </button>
        )}
        {team && (
          <button
            type="button"
            className="text"
            disabled={busy}
            aria-label={`${t.archiveTeam}: ${team.name}`}
            onClick={() =>
              void ask({
                title: team.name,
                detail: t.archiveTeamConfirm,
                confirm: t.archiveTeam,
              }).then((agreed) => {
                if (agreed) void run(() => write({ action: 'archive-team', team: team.id }));
              })
            }
          >
            <Icon name="archive" size={20} />
            {t.archiveTeam}
          </button>
        )}
      </div>
    </form>
  );
}
