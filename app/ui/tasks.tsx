'use client';

import { type ReactNode, useState } from 'react';
import type { ConversationRecord } from '../../src/records';
import type { Outcome } from '../../src/tasks';
import type { en } from '../language';
import { localOf } from './clock';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';

type Task = ConversationRecord['tasks'][number];
type About = { opportunity: string } | { conversation: string } | { contact: string };

const states: Record<string, keyof typeof en> = {
  scheduled: 'scheduled',
  cancelled: 'cancelled',
  done: 'completed',
};
const outcomes: Record<Outcome, keyof typeof en> = {
  reached: 'taskReached',
  no_reply: 'taskNoReply',
  handled: 'taskHandled',
  other: 'taskOther',
};

/** Marks a person who is away, off shift or on a break. They can still be chosen, because only the team knows for how long. */
export function usePersonName() {
  const t = useText();
  return ({ name, away, shift }: { name: string; away: boolean; shift?: 'on' | 'break' | 'off' | null }) =>
    fill(
      shift === 'off' ? t.personOffShift : shift === 'break' ? t.personBreak : away ? t.personAway : '{name}',
      { name },
    );
}

function Assignees({
  helpers,
  label,
  empty,
  without,
  always,
}: {
  helpers: string[];
  label: string;
  empty: string;
  /** Whoever the empty choice already stands for. */
  without: string | null;
  always?: boolean;
}) {
  const { snapshot } = useWorkspace();
  const nameOf = usePersonName();
  const people = snapshot.colleagues.filter(
    ({ user_id }) => helpers.includes(user_id) && user_id !== without,
  );
  if (!people.length || (!always && helpers.length < 2)) return null;
  return (
    <label>
      {label}
      <select name="assignedTo">
        <option value="">{empty}</option>
        {people.map((person) => (
          <option value={person.user_id} key={person.user_id}>
            {nameOf(person)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Asks when, and with `none` it may also stay unplanned. What is asked as well comes after it. */
export function WhenFields({
  label,
  none,
  children,
}: {
  label: string;
  none?: string;
  children?: ReactNode;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const [when, setWhen] = useState(none ? '' : 'tomorrow');
  return (
    <>
      <label>
        {label}
        <select name="when" value={when} onChange={(event) => setWhen(event.target.value)}>
          {none && <option value="">{none}</option>}
          <option value="later-today">{t.laterToday}</option>
          <option value="tomorrow">{t.tomorrow}</option>
          <option value="specific">{t.specificTime}</option>
        </select>
      </label>
      {when === 'specific' && (
        <label>
          {t.time}
          <input name="due" type="datetime-local" required />
        </label>
      )}
      {when && (
        <>
          <p className="small muted">
            <bdi>{active.time_zone}</bdi>
          </p>
          {children}
        </>
      )}
    </>
  );
}

export const whenIn = (fields: FormData) =>
  fields.get('when') === 'specific' ? fields.get('due') : fields.get('when');

/** Asks when, and what should happen then. `note` is there from the start, for whoever has nothing to add. */
export function FollowupFields({ label, none, note }: { label: string; none?: string; note?: string }) {
  const t = useText();
  return (
    <WhenFields label={label} none={none}>
      <label>
        {t.taskNote}
        <input name="note" required maxLength={4000} dir="auto" defaultValue={note} />
      </label>
    </WhenFields>
  );
}

/** What `FollowupFields` asked for, or nothing when it stays unplanned. */
export const followupIn = (fields: FormData) =>
  fields.get('when') ? { due: whenIn(fields), note: fields.get('note') } : undefined;

export function TaskForm({
  about,
  helpers,
  note,
  onAdded,
}: {
  about: About;
  helpers: string[];
  note?: string;
  onAdded: () => void;
}) {
  const t = useText();
  const { snapshot, busy, submit, write } = useWorkspace();
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await write({
            action: 'followup',
            ...about,
            ...followupIn(fields),
            assignedTo: fields.get('assignedTo') || undefined,
          });
          onAdded();
        })
      }
    >
      <FollowupFields label={t.chooseTime} note={note} />
      <Assignees helpers={helpers} label={t.reminderOwner} empty={t.me} without={snapshot.viewer} />
      <button disabled={busy} className="primary">
        {t.task}
      </button>
    </form>
  );
}

/** Follow-ups about a chat or its customer, which no opportunity shows. */
export function OtherTasks({
  tasks,
  about,
  helpers,
}: {
  tasks: Task[];
  /** Null where nothing can be added, such as for a customer who was erased. */
  about: About | null;
  helpers: string[];
}) {
  const t = useText();
  const readOnly = useReadOnly();
  const loose = tasks.filter((task) => !task.opportunity_id);
  if (!loose.length && (readOnly || !about)) return null;
  return (
    <section aria-label={t.otherTasks}>
      <h3>{t.otherTasks}</h3>
      {loose.map((task) => (
        <TaskLine key={task.id} task={task} helpers={task.helpers} />
      ))}
      {about && !readOnly && (
        <AddTask
          label={'contact' in about ? t.taskForCustomer : t.taskForChat}
          about={about}
          helpers={helpers}
        />
      )}
    </section>
  );
}

/** Closes once its own follow-up is saved. One that a colleague adds meanwhile leaves the words here alone. */
export function AddTask({ label, about, helpers }: { label: string; about: About; helpers: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{label}</summary>
      {open && <TaskForm about={about} helpers={helpers} onAdded={() => setOpen(false)} />}
    </details>
  );
}

export function TaskLine({ task, helpers }: { task: Task; helpers: string[] }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  const nameOf = usePersonName();
  const { count } = useFormats(active.time_zone);
  const open = task.status === 'scheduled';
  const owner = snapshot.colleagues.find(({ user_id }) => user_id === task.owner_id);
  // A mark beside the name takes its direction from the page. A bdi would take that of the name.
  const who = open && owner ? nameOf(owner) : <bdi>{task.owner ?? t.nobody}</bdi>;
  const time = task.closed_at && date(task.closed_at);
  return (
    <div className="task">
      <strong>
        <bdi className="reply-body">{task.note}</bdi>
      </strong>
      <p className="small muted">
        {date(task.due_at)} · {t[states[task.status]]} ·{' '}
        <span className={task.owner_id || !open ? undefined : 'unowned'}>{who}</span>
      </p>
      {task.outcome && (
        <p className="small">
          {t[outcomes[task.outcome]]}
          {task.outcome_note && (
            <>
              {': '}
              <bdi>{task.outcome_note}</bdi>
            </>
          )}
        </p>
      )}
      {task.reason && (
        <p className="small">
          <bdi>{task.reason}</bdi>
        </p>
      )}
      {time && (
        <p className="small muted">
          {task.closed_by
            ? fill(t.taskClosedBy, { name: task.closed_by, time })
            : task.status === 'cancelled' && fill(t.taskClosedByApp, { time })}
        </p>
      )}
      {open && !readOnly && <TaskSteps task={task} helpers={helpers} />}
      {task.changes.length > 0 && (
        <details>
          <summary>{fill(t.taskChanges, { count: count(task.changes.length) })}</summary>
          <ul className="lines small">
            {task.changes.map(({ id, at, by, due, owner: people, reason }) => (
              <li key={id} className="stack tight">
                {Date.parse(due[0]) !== Date.parse(due[1]) && (
                  <span>{fill(t.taskNewDate, { from: date(due[0]), to: date(due[1]) })}</span>
                )}
                {people[0] !== people[1] && (
                  <span>
                    {fill(t.taskNewOwner, { from: people[0] ?? t.nobody, to: people[1] ?? t.nobody })}
                  </span>
                )}
                {reason ? (
                  <span>
                    <bdi>{reason}</bdi>
                  </span>
                ) : (
                  !people[1] && <span>{t.taskLeft}</span>
                )}
                <span className="muted">
                  <bdi>{by ?? t.taskMovedByApp}</bdi> · {date(at)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Finishes a task with one tap on what came of it. */
export function TaskDone({ task }: { task: string }) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  const [words, setWords] = useState('');
  return (
    <details>
      <summary>{t.done}</summary>
      <div className="stack tight">
        <label>
          {t.taskWords}
          <input
            value={words}
            maxLength={400}
            dir="auto"
            onChange={(event) => setWords(event.target.value)}
          />
        </label>
        <p className="hint">{t.taskHow}</p>
        <div className="row" role="group" aria-label={t.taskHow}>
          {Object.entries(outcomes).map(([outcome, label]) => (
            <button
              key={outcome}
              className="quiet"
              disabled={busy}
              onClick={() =>
                void run(() => write({ action: 'complete', task, outcome, note: words.trim() || undefined }))
              }
            >
              {t[label]}
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}

/** Finish it, move it or drop it. Each asks for what the next person will want to know. */
function TaskSteps({ task, helpers }: { task: Task; helpers: string[] }) {
  const t = useText();
  const { active, busy, submit, write } = useWorkspace();
  return (
    <>
      <TaskDone task={task.id} />
      <details key={`${task.due_at}:${task.owner_id}`}>
        <summary>{t.reschedule}</summary>
        <form
          className="stack"
          onSubmit={(event) =>
            submit(event, (fields) =>
              write({
                action: 'followup',
                task: task.id,
                due: fields.get('due'),
                note: task.note,
                assignedTo: fields.get('assignedTo') || undefined,
                reason: fields.get('reason'),
              }),
            )
          }
        >
          <label>
            {t.newTime}
            <input
              name="due"
              type="datetime-local"
              required
              defaultValue={localOf(task.due_at, active.time_zone)}
            />
          </label>
          <Assignees
            helpers={helpers}
            label={t.reminderOwner}
            empty={task.owner_id ? t.keepAssignee : t.nobody}
            without={task.owner_id}
            always={!task.owner_id}
          />
          <label>
            {t.taskWhyMove}
            <input name="reason" required maxLength={400} dir="auto" />
          </label>
          <button className="quiet" disabled={busy}>
            {t.reschedule}
          </button>
        </form>
      </details>
      <details>
        <summary>{t.cancelTask}</summary>
        <form
          className="stack"
          onSubmit={(event) =>
            submit(event, (fields) =>
              write({ action: 'cancel-task', task: task.id, reason: fields.get('reason') }),
            )
          }
        >
          <label>
            {t.taskWhyCancel}
            <input name="reason" required maxLength={400} dir="auto" />
          </label>
          <button className="quiet" disabled={busy}>
            {t.cancelTask}
          </button>
        </form>
      </details>
    </>
  );
}
