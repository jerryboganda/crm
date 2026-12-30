'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import type { ConversationRecord } from '../../src/records';
import type { Draft } from './composer';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { useWorkspace } from './session';

/** Who has this chat, shown beside the customer's name. */
export function Handler({ record: { conversation } }: { record: ConversationRecord }) {
  const t = useText();
  const { snapshot } = useWorkspace();
  if (!conversation.assignee) return <span className="small unowned">{t.sharedQueue}</span>;
  return (
    <span className="small muted">
      {conversation.assignee === snapshot.viewer
        ? t.handledByYou
        : fill(t.handledByName, { name: conversation.assignee_name ?? '' })}
    </span>
  );
}

/** Takes a chat that nobody has. */
export function TakeChat({ record: { conversation } }: { record: ConversationRecord }) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  if (conversation.assignee) return null;
  return (
    <button
      className="primary"
      data-key="take"
      data-learn="take"
      disabled={busy}
      onClick={() => void run(() => write({ action: 'take', conversation: conversation.id }))}
    >
      <Icon name="user" size={20} />
      {t.take}
    </button>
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
  onNoted,
}: {
  record: ConversationRecord;
  holder: string;
  /** The reason became a private note, right after the message `before`. */
  onNoted: Draft['passNote'];
}) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  const why = useRef<HTMLInputElement>(null);
  const take = () => {
    if (!busy && why.current?.reportValidity())
      void run(async () => {
        const { note, after } = await write({
          action: 'take',
          conversation: conversation.id,
          from: conversation.assignee,
          note: why.current?.value,
        });
        if (note) onNoted(note, after);
      });
  };
  return (
    <div className="take-over">
      <div className="hold">
        <Icon name="user" size={20} />
        <p role="status">{fill(t.ownedByOther, { name: holder })}</p>
      </div>
      <label>
        {t.takeOverReason}
        {/* This stands inside the form of the reply. Without a form of its own, Enter would send that one. */}
        <input
          form=""
          ref={why}
          dir="auto"
          required
          pattern=".*\S.*"
          title={t.reasonNeeded}
          maxLength={4000}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) take();
          }}
        />
        <span className="hint">{t.teamOnlyNote}</span>
      </label>
      <div>
        <button className="quiet" type="button" disabled={busy} onClick={take}>
          {t.takeOver}
        </button>
      </div>
    </div>
  );
}

type HandOverPart = {
  record: ConversationRecord;
  back: string;
  /** The words became a private note, right after the message `before`. */
  onNoted: Draft['passNote'];
};
export function HandOver(part: HandOverPart) {
  const { assignee, team_id } = part.record.conversation;
  return <HandOverForm key={`${assignee}:${team_id}`} {...part} />;
}

function HandOverForm({ record: { conversation }, back, onNoted }: HandOverPart) {
  const t = useText();
  const router = useRouter();
  const { snapshot, active, busy, submit, post, refresh, notify } = useWorkspace();
  const { colleagues, teams, viewer } = snapshot;
  const supervises = active.role === 'owner' || active.role === 'manager';
  // A team's supervisor may move a chat inside their teams, and not out of them.
  const staysInTeam = active.scope === 'teams' && !!conversation.team_id;
  const mine = conversation.assignee === viewer;
  const [team, setTeam] = useState(conversation.team_id ?? '');
  const [member, setMember] = useState(supervises ? (conversation.assignee ?? '') : '');
  // Everybody who moves it says why. Only taking a chat that nobody has explains itself.
  const given = member !== (conversation.assignee ?? '');
  const needsReason =
    (supervises && team !== (conversation.team_id ?? '')) ||
    (given && (!!conversation.assignee || member !== viewer));
  if (colleagues.length < 2 || (!supervises && !mine)) return null;
  const holdersOf = (chosen: string) =>
    colleagues.filter(
      ({ user_id, teams: own }) =>
        (supervises || user_id !== viewer) && (!chosen || !own || own.includes(chosen)),
    );
  const others = holdersOf(team);
  if (!supervises && !others.length) return null;
  const elsewhere =
    supervises && !!conversation.assignee && !others.some(({ user_id }) => user_id === conversation.assignee);
  return (
    <section>
      <h3>{t.assignment}</h3>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const note = String(fields.get('note')).trim();
            const left = await post('/api/workspace', {
              action: 'assign',
              conversation: conversation.id,
              owner: conversation.assignee,
              member: member || null,
              ...(supervises && teams.length > 0 && { team: team || null }),
              ...(note && { note }),
            });
            if (left.note) onNoted(left.note, left.after);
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
            aria-describedby={team ? 'holders-only' : undefined}
            required={!supervises}
            value={member}
            onChange={(event) => setMember(event.target.value)}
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
        {team && (
          <p className="hint" id="holders-only">
            {t.holdersOnly}
          </p>
        )}
        {supervises && teams.length > 0 && (
          <label>
            {t.assignedTeam}
            <select
              name="team"
              value={team}
              onChange={({ target: { value } }) => {
                setTeam(value);
                // Whoever has the conversation may keep it in any team.
                if (
                  member !== conversation.assignee &&
                  !holdersOf(value).some((one) => one.user_id === member)
                )
                  setMember('');
              }}
            >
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
          <textarea name="note" dir="auto" rows={2} maxLength={4000} required={needsReason} />
          <span className="hint">{needsReason ? t.handOverHint : t.handOverOptional}</span>
        </label>
        <div>
          <button className="quiet" disabled={busy}>
            <Icon name="leave" size={20} />
            {t.handOver}
          </button>
        </div>
      </form>
    </section>
  );
}
