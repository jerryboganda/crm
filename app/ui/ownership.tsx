'use client';

import { useRouter } from 'next/navigation';
import type { ConversationRecord } from '../../src/records';
import { fill, useText } from './preferences';
import { useWorkspace } from './session';

/** Who has this chat, shown beside the customer's name. An unowned chat can be taken from here. */
export function Handler({
  record: { conversation },
  silent,
}: {
  record: ConversationRecord;
  silent: boolean;
}) {
  const t = useText();
  const { snapshot, busy, run, write } = useWorkspace();
  if (!conversation.assignee)
    return silent ? (
      <span className="small muted">{t.sharedQueue}</span>
    ) : (
      <button
        className="primary"
        disabled={busy}
        onClick={() => void run(() => write({ action: 'take', conversation: conversation.id }))}
      >
        {t.take}
      </button>
    );
  if (snapshot.colleagues.length < 2 && conversation.assignee === snapshot.viewer) return null;
  return (
    <span className="small muted">
      {conversation.assignee === snapshot.viewer
        ? t.handledByYou
        : fill(t.handledByName, { name: conversation.assignee_name ?? '' })}
    </span>
  );
}

/** The name of the colleague who has this chat. Null for this person's own chat and for one that nobody has. */
export function useHolder({ conversation: { assignee, assignee_name } }: ConversationRecord) {
  const { snapshot } = useWorkspace();
  return assignee && assignee !== snapshot.viewer ? (assignee_name ?? '') : null;
}

/** Only the person who has a chat writes to its customer, so a supervisor takes it over first. */
export function TakeOver({
  record: { conversation },
  holder,
}: {
  record: ConversationRecord;
  holder: string;
}) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  return (
    <div className="row">
      <p className="notice" role="status">
        {fill(t.ownedByOther, { name: holder })}
      </p>
      <button
        className="quiet"
        type="button"
        disabled={busy}
        onClick={() =>
          void run(() =>
            write({ action: 'take', conversation: conversation.id, from: conversation.assignee }),
          )
        }
      >
        {t.takeOver}
      </button>
    </div>
  );
}

export function HandOver({ record: { conversation }, back }: { record: ConversationRecord; back: string }) {
  const t = useText();
  const router = useRouter();
  const { snapshot, active, busy, submit, post, refresh, notify } = useWorkspace();
  const { colleagues, teams, viewer } = snapshot;
  const supervises = active.role === 'owner' || active.role === 'manager';
  // A team's supervisor may move a chat inside their teams, and not out of them.
  const staysInTeam = active.scope === 'teams' && !!conversation.team_id;
  const mine = conversation.assignee === viewer;
  if (colleagues.length < 2 || (!supervises && !mine)) return null;
  const others = colleagues.filter(({ user_id }) => supervises || user_id !== viewer);
  const elsewhere =
    supervises && !!conversation.assignee && !others.some(({ user_id }) => user_id === conversation.assignee);
  return (
    <section>
      <h3>{t.assignment}</h3>
      <form
        className="stack"
        key={`${conversation.assignee}:${conversation.team_id}`}
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const member = String(fields.get('member')) || null;
            const note = String(fields.get('note')).trim();
            await post('/api/workspace', {
              action: 'assign',
              conversation: conversation.id,
              owner: conversation.assignee,
              member,
              ...(supervises && teams.length > 0 && { team: fields.get('team') || null }),
              ...(note && { note }),
            });
            // Staff cannot open it once it belongs to a colleague, so the screen moves on before it reloads.
            if (!supervises && member !== viewer) router.push(back);
            await refresh();
            notify('handedOver');
          })
        }
      >
        <label>
          {t.handOverTo}
          <select
            name="member"
            required={!supervises}
            defaultValue={supervises ? (conversation.assignee ?? '') : ''}
          >
            <option value="">{supervises ? t.sharedQueue : t.chooseColleague}</option>
            {elsewhere && <option value={conversation.assignee!}>{conversation.assignee_name}</option>}
            {others.map(({ user_id, name, here, away, shift }) => (
              <option key={user_id} value={user_id}>
                {here
                  ? name
                  : fill(
                      shift === 'off'
                        ? t.personOffShift
                        : shift === 'break'
                          ? t.personBreak
                          : away
                            ? t.personAway
                            : t.personOffline,
                      { name },
                    )}
              </option>
            ))}
          </select>
        </label>
        {supervises && teams.length > 0 && (
          <label>
            {t.assignedTeam}
            <select name="team" defaultValue={conversation.team_id ?? ''}>
              {!staysInTeam && <option value="">{t.noTeam}</option>}
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {t.handOverNote}
          <textarea name="note" dir="auto" rows={2} maxLength={4000} />
          <span className="hint">{t.handOverHint}</span>
        </label>
        <button className="quiet" disabled={busy}>
          {t.handOver}
        </button>
      </form>
    </section>
  );
}
