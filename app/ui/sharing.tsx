'use client';

import { useState } from 'react';
import type { PointerKind, Sharing as Rules, WouldGet } from '../../src/sharing';
import type { en } from '../language';
import { kinds } from './channels';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { initials, Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { Spoken } from './spoken';
import { ThreadLoader } from './thread-line';
import { ShareBar, State } from './toolbar';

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
    <div className="stack tight">
      <h3>{t.myLanguages}</h3>
      <LanguagesOf person={me.user_id} name={t.myLanguages} languages={me.languages} />
      <p className="small muted">{t.staffLanguagesHelp}</p>
    </div>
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
    <section className="stack tight share-result" aria-label={t.shareResult}>
      <h3>{t.shareResult}</h3>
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
  const { snapshot, submit, write } = useWorkspace();
  const awayReply = snapshot.routing?.awayReply;
  const { rules } = value;
  const [on, setOn] = useState(rules.on);
  const [by, setBy] = useState(rules.by);
  const [passes, setPasses] = useState(rules.awayMinutes !== null);
  const [minutes, setMinutes] = useState(String(rules.awayMinutes ?? 15));
  const [answers, setAnswers] = useState(!!awayReply?.on);
  return (
    <form
      className="panel stack split-frame"
      aria-labelledby="share-rules"
      onSubmit={(event) =>
        submit(event, (fields) =>
          write({
            action: 'routing',
            autoAssign: on,
            share: {
              by,
              limit: Number(fields.get('limit') ?? rules.limit),
              awayMinutes: passes ? Number(minutes) : null,
            },
            awayReply: {
              on: answers,
              en: String(fields.get('en')).trim(),
              ar: String(fields.get('ar')).trim(),
            },
          }),
        )
      }
    >
      <h2 id="share-rules">{t.shareRules}</h2>
      <div className="split">
        <div className="stack rows-apart">
          <div>
            <label className="toggle is-switch">
              <input type="checkbox" checked={on} onChange={(event) => setOn(event.target.checked)} />
              {t.autoAssign}
            </label>
            <p className="muted small">{t.autoAssignHelp}</p>
          </div>
          {/* Hidden and not left out, so the limit that was typed is still there when it is turned on again. */}
          <div className="stack unfolds" hidden={!on}>
            <fieldset className="stack tight choices">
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
                disabled={!on}
                defaultValue={rules.limit}
              />
              <span className="hint">{t.shareLimitHelp}</span>
            </label>
          </div>
          <div className="stack">
            <div>
              <label className="toggle is-switch">
                <input
                  type="checkbox"
                  checked={passes}
                  onChange={(event) => setPasses(event.target.checked)}
                />
                {t.sharePassOn}
              </label>
              <p className="muted small">{t.sharePassOnHelp}</p>
            </div>
            {passes && (
              <label className="unfolds">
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
          </div>
          <fieldset className="stack">
            <legend className="sr-only">{t.awayReplyTitle}</legend>
            <div>
              <label className="toggle is-switch">
                <input
                  type="checkbox"
                  checked={answers}
                  onChange={(event) => setAnswers(event.target.checked)}
                />
                {t.awayReplyOn}
              </label>
              <p className="muted small">{t.awayReplyHelp}</p>
            </div>
            {/* Hidden and not left out, so the words are still there when somebody turns it on again. */}
            <div className="stack unfolds" hidden={!answers}>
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
            </div>
          </fieldset>
        </div>
        <Explained
          on={on}
          by={by}
          limit={rules.limit}
          awayMinutes={passes ? Number(minutes) : null}
          teams={snapshot.teams.length > 0}
          subjects={value.subjects.length > 0}
        />
      </div>
      <div>
        <Save>{t.saveRouting}</Save>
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
  const taker = value.rules.on && first && !first.skipped ? first : undefined;
  const answer = !value.rules.on
    ? t.shareNextOff
    : taker
      ? fill(t.shareNextIs, { name: taker.name })
      : t.shareNextNobody;
  return (
    <section className="panel stack" aria-label={t.shareNext}>
      <div>
        <h2>{t.shareNext}</h2>
        <p className="small muted">{t.shareNextHelp}</p>
      </div>
      {error && <LoadFault label={t.shareNextError} onRetry={retry} />}
      {!next && !error && <ThreadLoader label={t.loading} />}
      {next && (
        <div role="status" className="next-taker">
          {/* Another answer fades in under its own key, so that a change is seen. */}
          <div key={answer} className="fades-in">
            {taker ? (
              <span className="avatar" aria-hidden="true">
                {initials(taker.name)}
              </span>
            ) : (
              <span className={`sign ${value.rules.on ? 'is-signal' : ''}`} aria-hidden="true">
                <Icon name={value.rules.on ? 'alert' : 'inbox'} />
              </span>
            )}
            <div>
              <p>
                <strong className="next-title">{answer}</strong>
              </p>
              {next.subject && (
                <p className="small muted">{fill(t.shareNextSubject, { name: next.subject.name })}</p>
              )}
            </div>
          </div>
        </div>
      )}
      {/* While nothing is given out, no question changes the answer. */}
      {!value.rules.on && value.mayEdit && (
        <div>
          <a className="button quiet" href="#share-rules">
            {t.autoAssign}
          </a>
        </div>
      )}
      {value.rules.on && (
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
      )}
      {next && value.rules.on && (
        <Fold look="text" label={t.shareNextOrder}>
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
        </Fold>
      )}
    </section>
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
    <li className="line line-wraps sharer">
      <div className="member-who">
        <span className="avatar" aria-hidden="true">
          {initials(name)}
        </span>
        <div className="member-facts">
          <strong>
            <bdi>{name}</bdi>
          </strong>
          <State
            tone={skipped === null ? 'good' : ['busy', 'break', 'full'].includes(skipped) ? 'wait' : 'off'}
          >
            {skipped ? t[reasons[skipped]] : t.shareFree}
          </State>
          {value.subjects.length > 0 && (
            <span className="small muted">
              {handles.map((one) => one.name).join(', ') || t.shareAnySubject}
            </span>
          )}
        </div>
      </div>
      <div className="sharer-load">
        <span className="small">{fill(t.shareOf, { open: count(open), limit: count(most) })}</span>
        <ShareBar share={most ? open / most : 0} />
      </div>
      <button
        className="quiet"
        disabled={busy}
        aria-label={fill(away ? t.shareSetBackNamed : t.shareSetBusyNamed, { name })}
        onClick={() => void run(() => write({ action: 'away', member: id, away: !away }))}
      >
        {away ? t.shareSetBack : t.shareSetBusy}
      </button>
      <LanguagesOf person={id} name={name} languages={known?.languages ?? person.languages} />
      {value.mayEdit && (
        // A saved change closes the form, and a refused one leaves the words in it.
        <Fold
          key={JSON.stringify([limit, person.subjects])}
          icon="edit"
          label={<Spoken shown={t.shareChange} full={fill(t.shareChangeNamed, { name })} />}
        >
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
              <Save>{t.shareSave}</Save>
            </div>
          </form>
        </Fold>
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
    <section className="panel stack" aria-label={t.subjects}>
      <div className="panel-head">
        <div>
          <h2>{t.subjects}</h2>
          <p className="small muted">{t.subjectsHelp}</p>
        </div>
        {mayEdit && (
          <Fold key={subjects.length} icon="plus" label={t.subjectAdd}>
            <SubjectForm value={value} />
          </Fold>
        )}
      </div>
      {subjects.length === 0 && <Empty icon="route" title={t.subjectsNone} />}
      {subjects.length > 0 && (
        <ul className="lines">
          {subjects.map((subject) => (
            <li className="line line-wraps" key={subject.id}>
              <div className="stack tight grows-first">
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
                <>
                  <button
                    className="icon-button leaves"
                    disabled={busy}
                    title={t.remove}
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
                    <Icon name="trash" size={20} />
                  </button>
                  <Fold
                    key={JSON.stringify(subject)}
                    icon="edit"
                    label={
                      <Spoken shown={t.fieldEdit} full={fill(t.fieldEditNamed, { name: subject.name })} />
                    }
                  >
                    <SubjectForm subject={subject} value={value} />
                  </Fold>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Adds a subject, or changes the one it is given. */
function SubjectForm({ subject, value }: { subject?: Rules['subjects'][number]; value: Rules }) {
  const t = useText();
  const { submit } = useWorkspace();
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
                className="icon-button"
                title={t.remove}
                aria-label={fill(t.subjectRemoveNamed, { name: called(pointed) })}
                onClick={() => setPointers(pointers.filter((one) => one.target !== pointed.target))}
              >
                <Icon name="close" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Save>{t.subjectSave}</Save>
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
      {error && <LoadFault label={t.shareNextError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          {!value.mayEdit && <p className="muted">{t.leadOnly}</p>}
          {value.mayEdit && <Next value={value} />}
          <section className="panel stack" aria-label={t.sharePeople}>
            <div>
              <h2>{t.sharePeople}</h2>
              <p className="small muted">{t.sharePeopleHelp}</p>
            </div>
            <ul className="lines">
              {value.people.map((person) => (
                <Person key={person.id} person={person} value={value} />
              ))}
            </ul>
          </section>
          {active.role === 'owner' ? (
            <RulesForm key={JSON.stringify(value.rules)} value={value} />
          ) : (
            <div className="panel">
              <Explained
                {...value.rules}
                teams={snapshot.teams.length > 0}
                subjects={value.subjects.length > 0}
              />
            </div>
          )}
          <Subjects value={value} />
        </>
      )}
    </Page>
  );
}
