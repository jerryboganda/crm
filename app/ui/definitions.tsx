'use client';

import { type ReactNode, useState } from 'react';
import type { Definition, FieldType } from '../../src/custom-fields';
import type { en } from '../language';
import { useFieldWords } from './custom-fields';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

type Word = keyof typeof en;
type Row = Definition & { archived: boolean; revision: string };
export type Choice = { id: string; value?: string; en: string; ar: string };
/** What sets one list of definitions apart: customer fields, or the attributes of items. */
type Kind<Found extends Row> = {
  path: string;
  words: Record<
    'title' | 'none' | 'add' | 'save' | 'choice' | 'choicesHelp' | 'archived' | 'archivedHelp',
    Word
  >;
  facts: (row: Found) => string[];
  /** The part of the form that only this kind has, and how that part is read. */
  settings: (about: { row?: Found; type: FieldType; choices: Choice[] }) => ReactNode;
  read: (form: FormData) => object;
};

const kindsOf = (choice: Word): Record<FieldType, Word> => ({
  text: 'fieldText',
  number: 'fieldNumber',
  date: 'fieldDate',
  choice,
});

export function useDefinitionSend(path: string) {
  const { post, refresh, notify, cache } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

/** The list somebody names, orders and archives, with the form that adds to it. */
export function Definitions<Found extends Row>({
  rows,
  mayEdit,
  kind,
}: {
  rows: Found[];
  mayEdit: boolean;
  kind: Kind<Found>;
}) {
  const t = useText();
  const [adding, setAdding] = useState<boolean>();
  const fields = rows.filter(({ archived }) => !archived);
  const archived = rows.filter((field) => field.archived);
  const { words } = kind;
  return (
    <>
      {!mayEdit && <p className="muted">{t.leadOnly}</p>}
      {fields.length === 0 && !adding && <p className="muted">{t[words.none]}</p>}
      {fields.length > 0 && (
        <ol className="lines" aria-label={t[words.title]}>
          {fields.map((field, place) => (
            <Field
              key={field.id}
              kind={kind}
              field={field}
              first={place === 0}
              last={place === fields.length - 1}
              mayEdit={mayEdit}
            />
          ))}
        </ol>
      )}
      {mayEdit &&
        (adding ? (
          <section className="section" aria-label={t[words.add]}>
            <h2>{t[words.add]}</h2>
            <FieldForm kind={kind} onDone={() => setAdding(false)} />
          </section>
        ) : (
          <div>
            <button className="primary" autoFocus={adding === false} onClick={() => setAdding(true)}>
              {t[words.add]}
            </button>
          </div>
        ))}
      {archived.length > 0 && <Archived kind={kind} fields={archived} mayEdit={mayEdit} />}
    </>
  );
}

function Field<Found extends Row>({
  kind,
  field,
  first,
  last,
  mayEdit,
}: {
  kind: Kind<Found>;
  field: Found;
  first: boolean;
  last: boolean;
  mayEdit: boolean;
}) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const words = useFieldWords();
  const send = useDefinitionSend(kind.path);
  const [editing, setEditing] = useState<boolean>();
  const name = words.name(field);
  const facts = [t[kindsOf(kind.words.choice)[field.type]], ...kind.facts(field)];
  // These two stay on while a move is saved, so somebody at a keyboard can press again.
  const move = (by: -1 | 1) => {
    if (!busy) void run(() => send({ action: 'move', id: field.id, by }));
  };
  return (
    <li className="line line-wraps">
      <div>
        <strong>
          <bdi>{name}</bdi>
        </strong>
        <p className="small muted">{facts.join(' · ')}</p>
      </div>
      {mayEdit && !editing && (
        <div className="row">
          <button
            className="quiet"
            aria-label={fill(t.fieldUpNamed, { name })}
            disabled={first}
            onClick={() => move(-1)}
          >
            {t.fieldUp}
          </button>
          <button
            className="quiet"
            aria-label={fill(t.fieldDownNamed, { name })}
            disabled={last}
            onClick={() => move(1)}
          >
            {t.fieldDown}
          </button>
          <button
            className="quiet"
            aria-label={fill(t.fieldEditNamed, { name })}
            autoFocus={editing === false}
            onClick={() => setEditing(true)}
          >
            {t.fieldEdit}
          </button>
          <button
            className="quiet"
            aria-label={fill(t.fieldArchiveNamed, { name })}
            disabled={busy}
            onClick={() => void run(() => send({ action: 'archive', id: field.id }))}
          >
            {t.fieldArchive}
          </button>
        </div>
      )}
      {editing && <FieldForm kind={kind} field={field} onDone={() => setEditing(false)} />}
    </li>
  );
}

function Archived<Found extends Row>({
  kind,
  fields,
  mayEdit,
}: {
  kind: Kind<Found>;
  fields: Found[];
  mayEdit: boolean;
}) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const words = useFieldWords();
  const send = useDefinitionSend(kind.path);
  return (
    <details>
      <summary>{t[kind.words.archived]}</summary>
      <p className="hint">{t[kind.words.archivedHelp]}</p>
      <ul className="lines" aria-label={t[kind.words.archived]}>
        {fields.map((field) => (
          <li className="line" key={field.id}>
            <bdi>{words.name(field)}</bdi>
            {mayEdit && (
              <button
                className="quiet"
                aria-label={fill(t.fieldRestoreNamed, { name: words.name(field) })}
                disabled={busy}
                onClick={() => void run(() => send({ action: 'restore', id: field.id }))}
              >
                {t.fieldRestore}
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

const blank = (): Choice => ({ id: crypto.randomUUID(), en: '', ar: '' });

/** Adds a definition, or changes the one it is given. */
function FieldForm<Found extends Row>({
  kind,
  field,
  onDone,
}: {
  kind: Kind<Found>;
  field?: Found;
  onDone: () => void;
}) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useDefinitionSend(kind.path);
  // What the form was opened on, so that a colleague's change in between is noticed.
  const [revision] = useState(field?.revision);
  const [type, setType] = useState<FieldType>(field?.type ?? 'text');
  const [choices, setChoices] = useState<Choice[]>(() =>
    field
      ? field.options
          .filter(({ retired }) => !retired)
          .map(({ value, en, ar }) => ({ id: value, value, en, ar }))
      : [blank(), blank()],
  );
  const write = (id: string, part: Partial<Choice>) =>
    setChoices(choices.map((choice) => (choice.id === id ? { ...choice, ...part } : choice)));
  return (
    <form
      className="stack line-field"
      onSubmit={(event) =>
        submit(event, async (form) => {
          const options =
            type === 'choice'
              ? choices.map(({ value, en, ar }) => ({ value, en: en.trim(), ar: ar.trim() }))
              : [];
          for (const name of ['en', 'ar'] as const)
            if (new Set(options.map((option) => option[name].toLowerCase())).size < options.length)
              throw new Error('choiceRepeated');
          await send({
            ...(field ? { action: 'change', id: field.id, revision } : { action: 'create', type }),
            en: form.get('en'),
            ar: form.get('ar'),
            ...kind.read(form),
            options: field ? options : options.map(({ en, ar }) => ({ en, ar })),
          });
          onDone();
        })
      }
    >
      <div className="fields">
        <label>
          {t.fieldNameEn}
          <input name="en" lang="en" dir="ltr" required maxLength={60} autoFocus defaultValue={field?.en} />
        </label>
        <label>
          {t.fieldNameAr}
          <input name="ar" lang="ar" dir="rtl" required maxLength={60} defaultValue={field?.ar} />
        </label>
        {!field && (
          <label>
            {t.fieldKind}
            <select value={type} onChange={(event) => setType(event.target.value as FieldType)}>
              {Object.entries(kindsOf(kind.words.choice)).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {t[label]}
                </option>
              ))}
            </select>
            <span className="hint">{t.fieldKindHelp}</span>
          </label>
        )}
      </div>
      {type === 'choice' && (
        <fieldset className="stack tight choices">
          <legend>{t.fieldChoices}</legend>
          {field && <p className="hint">{t[kind.words.choicesHelp]}</p>}
          {choices.map((choice, place) => {
            const number = count(place + 1);
            return (
              <div className="option-pair" key={choice.id}>
                {(['en', 'ar'] as const).map((language) => (
                  <input
                    key={language}
                    aria-label={fill(language === 'en' ? t.choiceEn : t.choiceAr, { count: number })}
                    placeholder={fill(language === 'en' ? t.choiceEn : t.choiceAr, { count: number })}
                    lang={language}
                    dir={language === 'en' ? 'ltr' : 'rtl'}
                    required
                    maxLength={60}
                    value={choice[language]}
                    onChange={(event) => write(choice.id, { [language]: event.target.value })}
                  />
                ))}
                {choices.length > 1 && (
                  <button
                    type="button"
                    className="quiet"
                    aria-label={fill(t.choiceRemove, { count: number })}
                    onClick={() => setChoices(choices.filter(({ id }) => id !== choice.id))}
                  >
                    {t.remove}
                  </button>
                )}
              </div>
            );
          })}
          {choices.length < 50 && (
            <div>
              <button type="button" className="quiet" onClick={() => setChoices([...choices, blank()])}>
                {t.choiceAdd}
              </button>
            </div>
          )}
        </fieldset>
      )}
      {kind.settings({ row: field, type, choices })}
      {field && (
        <p className="hint">
          {t.fieldKey} <code dir="ltr">{field.key}</code>
        </p>
      )}
      <div className="row">
        <button className="primary" disabled={busy}>
          {t[kind.words.save]}
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
