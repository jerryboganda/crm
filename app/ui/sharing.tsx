'use client';

import { useState } from 'react';
import type { PointerKind, Sharing as Rules, WouldGet } from '../../src/sharing';
import type { en } from '../language';
import { kinds } from './channels';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const path = '/api/sharing';

type Language = 'en' | 'ar';

/** Which languages one person answers in. Saved as soon as a box changes. */
function LanguagesOf({ person, name, languages }: { person: string; name: string; languages: Language[] }) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  const options = [
    { code: 'en', label: t.english },
    { code: 'ar', label: t.arabic },
  ] as const;
  return (
    <div className="row language-choice" role="group" aria-label={name}>
      {options.map(({ code, label }) => (
        <label className="toggle" key={code}>
          <input
            type="checkbox"
            checked={languages.includes(code)}
            disabled={busy}
            onChange={(event) => {
              const next = event.target.checked
                ? [...languages, code]
                : languages.filter((language) => language !== code);
              void run(() => write({ action: 'languages', member: person, languages: next }));
            }}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

export function MyLanguages() {
  const t = useText();
  const { snapshot } = useWorkspace();
  const me = snapshot.colleagues.find(({ user_id }) => user_id === snapshot.viewer);
  if (!me || snapshot.colleagues.length < 2) return null;
  return (
    <section className="section" aria-label={t.myLanguages}>
      <h2>{t.myLanguages}</h2>
      <p className="muted">{t.staffLanguagesHelp}</p>
      <LanguagesOf person={me.user_id} name={t.myLanguages} languages={me.languages} />
    </section>
  );
}

type Live = Rules['rules'] & { teams: boolean; subjects: boolean };

/** What the rules on the screen come to, in the order in which they decide. */
function Explained({ on, by, awayMinutes, teams, subjects }: Live) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const minutes = { minutes: count(awayMinutes ?? 0) };
  const says = [
    ...(on
      ? [
          t.shareSayHere,
          ...(teams ? [t.shareSayTeam] : []),
          ...(subjects ? [t.shareSaySubject] : []),
          t.shareSayLanguage,
          by === 'turn' ? t.shareSayTurn : t.shareSayCapacity,
          t.shareSayNobody,
        ]
      : [t.shareSayOff]),
    awayMinutes === null ? t.shareSayStays : fill(on ? t.shareSayPassOn : t.shareSayQueue, minutes),
  ];
  return (
    <section className="stack tight" aria-label={t.shareResult}>
      <h2>{t.shareResult}</h2>
      <ol className="steps" aria-live="polite">
        {says.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
    </section>
  );
}

function RulesForm({ value }: { value: Rules }) {
  const t = useText();
  const { snapshot, busy, submit, write } = useWorkspace();
  const awayReply = snapshot.routing?.awayReply;
  const { rules } = value;
  const [on, setOn] = useState(rules.on);
  const [by, setBy] = useState(rules.by);
  const [passes, setPasses] = useState(rules.awayMinutes !== null);
  const [minutes, setMinutes] = useState(String(rules.awayMinutes ?? 15));
  const [answers, setAnswers] = useState(!!awayReply?.on);
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, (fields) =>
          write({
            action: 'routing',
            autoAssign: on,
            share: { by, limit: Number(fields.get('limit')), awayMinutes: passes ? Number(minutes) : null },
            awayReply: {
              on: answers,
              en: String(fields.get('en')).trim(),
              ar: String(fields.get('ar')).trim(),
            },
          }),
        )
      }
    >
      <div>
        <label className="toggle">
          <input type="checkbox" checked={on} onChange={(event) => setOn(event.target.checked)} />
          {t.autoAssign}
        </label>
        <p className="muted small">{t.autoAssignHelp}</p>
      </div>
      <fieldset className="stack tight choices" disabled={!on}>
        <legend>{t.shareBy}</legend>
        {(
          [
            ['turn', t.shareTurn, t.shareTurnHelp],
            ['capacity', t.shareCapacity, t.shareCapacityHelp],
          ] as const
        ).map(([value, label, help]) => (
          <label className="choice" key={value}>
            <input
              type="radio"
              name="by"
              value={value}
              checked={by === value}
              onChange={() => setBy(value)}
            />
            <span>
              {label}
              <span className="hint">{help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label>
        {t.shareLimit}
        <input
          className="short"
          type="number"
          name="limit"
          min={1}
          max={500}
          required
          defaultValue={rules.limit}
        />
        <span className="hint">{t.shareLimitHelp}</span>
      </label>
      <div>
        <label className="toggle">
          <input type="checkbox" checked={passes} onChange={(event) => setPasses(event.target.checked)} />
          {t.sharePassOn}
        </label>
        <p className="muted small">{t.sharePassOnHelp}</p>
      </div>
      {passes && (
        <label>
          {t.shareMinutes}
          <input
            className="short"
            type="number"
            min={1}
            max={1440}
            required
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
      )}
      <Explained
        on={on}
        by={by}
        limit={rules.limit}
        awayMinutes={passes ? Number(minutes) : null}
        teams={snapshot.teams.length > 0}
        subjects={value.subjects.length > 0}
      />
      <fieldset className="stack">
        <legend>{t.awayReplyTitle}</legend>
        <div>
          <label className="toggle">
            <input type="checkbox" checked={answers} onChange={(event) => setAnswers(event.target.checked)} />
            {t.awayReplyOn}
          </label>
          <p className="muted small">{t.awayReplyHelp}</p>
        </div>
        {(
          [
            ['en', 'ltr', t.awayReplyEnglish],
            ['ar', 'rtl', t.awayReplyArabic],
          ] as const
        ).map(([language, direction, label]) => (
          <label key={language}>
            {label}
            <textarea
              name={language}
              dir={direction}
              lang={language}
              rows={3}
              maxLength={1000}
              required={answers}
              defaultValue={awayReply?.[language]}
            />
          </label>
        ))}
      </fieldset>
      <div>
        <button className="primary" disabled={busy}>
          {t.saveRouting}
        </button>
      </div>
    </form>
  );
}

const reasons: Record<Exclude<WouldGet['people'][number]['skipped'], null>, keyof typeof en> = {
  role: 'shareSkipRole',
  team: 'shareSkipTeam',
  busy: 'shareSkipBusy',
  off: 'shareSkipOff',
  break: 'shareSkipBreak',
  gone: 'shareSkipGone',
  full: 'shareSkipFull',
};
const kindNames: Record<PointerKind | 'team', keyof typeof en> = {
  channel: 'shareChannel',
  label: 'shareLabel',
  product: 'shareItem',
  team: 'shareTeam',
};

type Choice = Pick<Rules['choices'][number], 'name' | 'medium'>;
const useCalled = () => {
  const t = useText();
  return ({ name, medium }: Choice) => name ?? (medium ? t[kinds[medium]] : '');
};

/** Asks the server, which answers from the same list that decides about real chats. */
function Next({ value }: { value: Rules }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [asked, setAsked] = useState<Record<string, string>>({});
  const query = new URLSearchParams(Object.entries(asked).filter(([, picked]) => picked));
  const called = useCalled();
  const { value: next, error, retry } = useRecord<WouldGet>(`${path}/next?${query}`);
  const pick = (name: string, label: string, options: { id: string; name: string }[]) =>
    options.length > 0 && (
      <label key={name}>
        {label}
        <select
          value={asked[name] ?? ''}
          onChange={(event) => setAsked({ ...asked, [name]: event.target.value })}
        >
          <option value="">{t.shareAny}</option>
          {options.map(({ id, name: shown }) => (
            <option key={id} value={id}>
              {shown}
            </option>
          ))}
        </select>
      </label>
    );
  const first = next?.people[0];
  return (
    <section className="section" aria-label={t.shareNext}>
      <h2>{t.shareNext}</h2>
      <p className="muted">{t.shareNextHelp}</p>
      <div className="fields">
        {(['team', 'channel', 'label', 'product'] as const).map((kind) =>
          pick(
            kind,
            t[kindNames[kind]],
            value.choices
              .filter((choice) => choice.kind === kind)
              .map((choice) => ({ id: choice.id, name: called(choice) })),
          ),
        )}
        {pick('language', t.shareLanguage, [
          { id: 'en', name: t.english },
          { id: 'ar', name: t.arabic },
        ])}
      </div>
      {error && <Failed text={t.shareNextError} retry={retry} />}
      {!next && !error && <ThreadLoader label={t.loading} />}
      {next && (
        <>
          <div role="status" className="stack tight">
            <p>
              <strong>
                {!value.rules.on
                  ? t.shareNextOff
                  : first && !first.skipped
                    ? fill(t.shareNextIs, { name: first.name })
                    : t.shareNextNobody}
              </strong>
            </p>
            {next.subject && (
              <p className="small muted">{fill(t.shareNextSubject, { name: next.subject.name })}</p>
            )}
          </div>
          <details>
            <summary>{t.shareNextOrder}</summary>
            <ol className="lines">
              {next.people.map(({ id, name, skipped, open, limit }) => (
                <li className="line" key={id}>
                  <span className="stack tight">
                    <span dir="auto">{name}</span>
                    <span className="small muted">
                      {skipped ? t[reasons[skipped]] : t.shareFree}
                      {' · '}
                      {fill(t.shareOf, { open: count(open), limit: count(limit) })}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
    </section>
  );
}

function Failed({ text, retry }: { text: string; retry: () => void }) {
  const t = useText();
  return (
    <div role="alert" className="stack tight">
      <p>{text}</p>
      <div>
        <button className="quiet" onClick={retry}>
          {t.retry}
        </button>
      </div>
    </div>
  );
}

function useSend() {
  const { post, refresh, notify, cache } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

function Person({ person, value }: { person: Rules['people'][number]; value: Rules }) {
  const t = useText();
  const { active, snapshot, busy, run, write, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSend();
  const { id, name, limit, away, open, skipped } = person;
  const known = snapshot.colleagues.find(({ user_id }) => user_id === id);
  const handles = value.subjects.filter((subject) => person.subjects.includes(subject.id));
  const most = limit ?? value.rules.limit;
  return (
    <li>
      <div className="line line-wraps">
        <div className="stack tight">
          <strong>
            <bdi>{name}</bdi>
          </strong>
          <span className="small muted">
            {[
              fill(t.shareOf, { open: count(open), limit: count(most) }),
              ...(skipped && skipped !== 'role' ? [t[reasons[skipped]]] : []),
              ...(value.subjects.length
                ? [handles.map((one) => one.name).join(', ') || t.shareAnySubject]
                : []),
            ].join(' · ')}
          </span>
        </div>
        <div className="row">
          <LanguagesOf person={id} name={name} languages={known?.languages ?? person.languages} />
          <button
            className="quiet"
            disabled={busy}
            aria-label={fill(away ? t.shareSetBackNamed : t.shareSetBusyNamed, { name })}
            onClick={() => void run(() => write({ action: 'away', member: id, away: !away }))}
          >
            {away ? t.shareSetBack : t.shareSetBusy}
          </button>
        </div>
      </div>
      {value.mayEdit && (
        // A saved change closes the form, and a refused one leaves the words in it.
        <details key={JSON.stringify([limit, person.subjects])}>
          <summary aria-label={fill(t.shareChangeNamed, { name })}>{t.shareChange}</summary>
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, (fields) =>
                send({
                  action: 'person',
                  member: id,
                  limit: fields.get('limit') ? Number(fields.get('limit')) : null,
                  subjects: fields.getAll('subject'),
                }),
              )
            }
          >
            <label>
              {t.shareOwnLimit}
              <input
                className="short"
                type="number"
                name="limit"
                min={1}
                max={500}
                defaultValue={limit ?? ''}
              />
              <span className="hint">{fill(t.shareOwnLimitHelp, { limit: count(value.rules.limit) })}</span>
            </label>
            {value.subjects.length > 0 && (
              <fieldset className="stack tight">
                <legend>{t.shareSubjectsOf}</legend>
                <p className="hint">{t.shareSubjectsOfHelp}</p>
                <div className="row">
                  {value.subjects.map((subject) => (
                    <label className="toggle" key={subject.id}>
                      <input
                        type="checkbox"
                        name="subject"
                        value={subject.id}
                        defaultChecked={person.subjects.includes(subject.id)}
                      />
                      <bdi>{subject.name}</bdi>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div>
              <button className="primary" disabled={busy}>
                {t.shareSave}
              </button>
            </div>
          </form>
        </details>
      )}
    </li>
  );
}

function Subjects({ value }: { value: Rules }) {
  const t = useText();
  const { busy, ask, run } = useWorkspace();
  const called = useCalled();
  const send = useSend();
  const { subjects, mayEdit } = value;
  return (
    <section className="section" aria-label={t.subjects}>
      <h2>{t.subjects}</h2>
      <p className="muted">{t.subjectsHelp}</p>
      {subjects.length === 0 && <p>{t.subjectsNone}</p>}
      {subjects.length > 0 && (
        <ul className="lines">
          {subjects.map((subject) => (
            <li key={subject.id}>
              <div className="line line-wraps">
                <div className="stack tight">
                  <strong>
                    <bdi>{subject.name}</bdi>
                  </strong>
                  <span className="small muted breaks">
                    {subject.pointers
                      .map((one) => `${t[kindNames[one.kind]]}: \u2068${called(one)}\u2069`)
                      .join(' · ') || t.subjectPointersNone}
                  </span>
                </div>
                {mayEdit && (
                  <button
                    className="danger"
                    disabled={busy}
                    aria-label={fill(t.subjectRemoveNamed, { name: subject.name })}
                    onClick={async () => {
                      const sure = await ask({
                        title: fill(t.subjectRemoveNamed, { name: subject.name }),
                        detail: t.subjectRemoveSure,
                        confirm: t.remove,
                      });
                      if (sure) void run(() => send({ action: 'remove', id: subject.id }));
                    }}
                  >
                    {t.remove}
                  </button>
                )}
              </div>
              {mayEdit && (
                <details key={JSON.stringify(subject)}>
                  <summary aria-label={fill(t.fieldEditNamed, { name: subject.name })}>{t.fieldEdit}</summary>
                  <SubjectForm subject={subject} value={value} />
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {mayEdit && (
        <details key={subjects.length}>
          <summary>{t.subjectAdd}</summary>
          <SubjectForm value={value} />
        </details>
      )}
    </section>
  );
}

/** Adds a subject, or changes the one it is given. */
function SubjectForm({ subject, value }: { subject?: Rules['subjects'][number]; value: Rules }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const called = useCalled();
  const send = useSend();
  const [pointers, setPointers] = useState(subject?.pointers ?? []);
  const taken = [
    ...pointers,
    ...value.subjects.filter(({ id }) => id !== subject?.id).flatMap((one) => one.pointers),
  ];
  const free = value.choices.filter(
    ({ kind, id }) => !taken.some((one) => one.kind === kind && one.target === id),
  );
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, (fields) =>
          send({
            action: 'subject',
            ...(subject && { id: subject.id }),
            name: fields.get('name'),
            pointers: pointers.map(({ kind, target }) => ({ kind, target })),
          }),
        )
      }
    >
      <label>
        {t.name}
        <input
          name="name"
          required
          maxLength={60}
          dir="auto"
          autoComplete="off"
          defaultValue={subject?.name}
        />
      </label>
      <label>
        {t.subjectPointerAdd}
        <select
          value=""
          onChange={(event) => {
            const [kind, target] = event.target.value.split(' ');
            const { name, medium } = free.find((one) => one.kind === kind && one.id === target)!;
            setPointers([...pointers, { kind: kind as PointerKind, target, name, medium }]);
          }}
        >
          <option value="" disabled>
            {t.subjectPointerPick}
          </option>
          {(['channel', 'label', 'product'] as const).map((kind) => {
            const options = free.filter((one) => one.kind === kind);
            return (
              options.length > 0 && (
                <optgroup key={kind} label={t[kindNames[kind]]}>
                  {options.map((one) => (
                    <option key={one.id} value={`${kind} ${one.id}`}>
                      {called(one)}
                    </option>
                  ))}
                </optgroup>
              )
            );
          })}
        </select>
      </label>
      {pointers.length > 0 && (
        <ul className="lines" aria-label={t.subjectPointers}>
          {pointers.map((pointed) => (
            <li className="line" key={pointed.target}>
              <span>
                {t[kindNames[pointed.kind]]}: <bdi>{called(pointed)}</bdi>
              </span>
              <button
                type="button"
                className="quiet"
                aria-label={fill(t.subjectRemoveNamed, { name: called(pointed) })}
                onClick={() => setPointers(pointers.filter((one) => one.target !== pointed.target))}
              >
                {t.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <button className="primary" disabled={busy}>
          {t.subjectSave}
        </button>
      </div>
    </form>
  );
}

export function Sharing() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { value, error, retry } = useRecord<Rules>(path);
  return (
    <Page title={t.routingSettings} note={t.routingHelp}>
      {error && <Failed text={t.shareNextError} retry={retry} />}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {!value.mayEdit && <p className="muted">{t.leadOnly}</p>}
          {active.role === 'owner' ? (
            <RulesForm key={JSON.stringify(value.rules)} value={value} />
          ) : (
            <Explained
              {...value.rules}
              teams={snapshot.teams.length > 0}
              subjects={value.subjects.length > 0}
            />
          )}
          {value.mayEdit && <Next value={value} />}
          <section className="section" aria-label={t.sharePeople}>
            <h2>{t.sharePeople}</h2>
            <p className="muted">{t.sharePeopleHelp}</p>
            <ul className="lines">
              {value.people.map((person) => (
                <Person key={person.id} person={person} value={value} />
              ))}
            </ul>
          </section>
          <Subjects value={value} />
        </>
      )}
    </Page>
  );
}
