'use client';

import * as m from 'motion/react-m';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Definition, FieldType } from '../../src/custom-fields';
import type { en } from '../language';
import { useFieldWords } from './custom-fields';
import { Empty, Skeleton } from './empty';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

type Word = keyof typeof en;
export type Named = { en: string; ar: string };
type Row = Definition & { archived: boolean; revision: string };
export type Choice = { id: string; value?: string; en: string; ar: string };
/** What sets one list of definitions apart: customer fields, or the attributes of items. */
type Kind<Found extends Row> = {
  path: string;
  icon: IconName;
  words: Record<
    'title' | 'none' | 'add' | 'save' | 'choice' | 'choicesHelp' | 'archived' | 'archivedHelp',
    Word
  >;
  facts: (row: Found) => string[];
  /** The part of the form that only this kind has, and how that part is read. */
  settings: (about: { row?: Found; type: FieldType; choices: Choice[]; named: Named }) => ReactNode;
  read: (form: FormData) => object;
};

const kindsOf = (choice: Word): Record<FieldType, Word> => ({
  text: 'fieldText',
  number: 'fieldNumber',
  date: 'fieldDate',
  choice,
});

const signs: Record<FieldType, IconName> = {
  text: 'note',
  number: 'dials',
  date: 'calendar',
  choice: 'tasks',
};

export function useDefinitionSend(path: string) {
  const { post, refresh, notify, cache } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

/** The page of a list that somebody names, orders and archives, with the form that adds to it. */
export function Definitions<Found extends Row>({
  value,
  fault,
  note,
  kind,
  children,
}: {
  value?: { rows: Found[]; mayEdit: boolean };
  fault?: ReactNode;
  note: string;
  kind: Kind<Found>;
  children?: ReactNode;
}) {
  const t = useText();
  const { rows, mayEdit } = value ?? { rows: [], mayEdit: false };
  const [adding, setAdding] = useState<boolean>();
  const fields = rows.filter(({ archived }) => !archived);
  const archived = rows.filter((field) => field.archived);
  const { words } = kind;
  const add = (
    <button className="primary" autoFocus={adding === false} onClick={() => setAdding(true)}>
      <Icon name="plus" size={20} />
      {t[words.add]}
    </button>
  );
  return (
    <Page title={t[words.title]} note={note} actions={fields.length > 0 && mayEdit && !adding && add}>
      {fault}
      {!value && !fault && <Skeleton label={t.loading} />}
      {value && (
        <>
          {!mayEdit && <p className="muted">{t.leadOnly}</p>}
          {adding && (
            <section className="panel stack" aria-label={t[words.add]}>
              <h2>{t[words.add]}</h2>
              <FieldForm kind={kind} onDone={() => setAdding(false)} />
            </section>
          )}
          {fields.length === 0 && !adding && (
            <Empty icon={kind.icon} title={t[words.none]} action={mayEdit && add} />
          )}
          {fields.length > 0 && (
            <div className="panel">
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
            </div>
          )}
          {archived.length > 0 && <Archived kind={kind} fields={archived} mayEdit={mayEdit} />}
          {children}
        </>
      )}
    </Page>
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
  // A press during another save waits for it, and does not get lost.
  const wanted = useRef<-1 | 1>(undefined);
  const move = (by: -1 | 1) => {
    if (busy) wanted.current = by;
    else void run(() => send({ action: 'move', id: field.id, by }));
  };
  useEffect(() => {
    const by = wanted.current;
    if (busy || !by) return;
    wanted.current = undefined;
    if (!(by < 0 ? first : last)) move(by);
  });
  return (
    <m.li layout="position" className="line line-wraps ordered-line">
      <div className="member-who">
        <span className="item-sign" aria-hidden="true">
          <Icon name={signs[field.type]} />
        </span>
        <div>
          <strong>
            <bdi>{name}</bdi>
          </strong>
          <p className="small muted">{facts.join(' · ')}</p>
        </div>
      </div>
      {mayEdit && !editing && (
        <div className="row row-tools">
          <button
            className="icon-button"
            title={t.fieldUp}
            aria-label={fill(t.fieldUpNamed, { name })}
            disabled={first}
            onClick={() => move(-1)}
          >
            <Icon name="up" size={20} />
          </button>
          <button
            className="icon-button"
            title={t.fieldDown}
            aria-label={fill(t.fieldDownNamed, { name })}
            disabled={last}
            onClick={() => move(1)}
          >
            <Icon name="down" size={20} />
          </button>
          <button
            className="icon-button"
            title={t.fieldArchive}
            aria-label={fill(t.fieldArchiveNamed, { name })}
            disabled={busy}
            onClick={() => void run(() => send({ action: 'archive', id: field.id }))}
          >
            <Icon name="archive" size={20} />
          </button>
          <button
            className="quiet"
            aria-label={fill(t.fieldEditNamed, { name })}
            autoFocus={editing === false}
            onClick={() => setEditing(true)}
          >
            <Icon name="edit" size={20} />
            {t.fieldEdit}
          </button>
        </div>
      )}
      {editing && <FieldForm kind={kind} field={field} onDone={() => setEditing(false)} />}
    </m.li>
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
    <details className="archived">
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
                <Icon name="undo" size={20} />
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
  const { active, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useDefinitionSend(kind.path);
  // What the form was opened on, so that a colleague's change in between is noticed.
  const [revision] = useState(field?.revision);
  const [named, setNamed] = useState<Named>({ en: field?.en ?? '', ar: field?.ar ?? '' });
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
          <input
            name="en"
            lang="en"
            dir="ltr"
            required
            maxLength={60}
            autoFocus
            value={named.en}
            onChange={(event) => setNamed({ ...named, en: event.target.value })}
          />
        </label>
        <label>
          {t.fieldNameAr}
          <input
            name="ar"
            lang="ar"
            dir="rtl"
            required
            maxLength={60}
            value={named.ar}
            onChange={(event) => setNamed({ ...named, ar: event.target.value })}
          />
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
        <fieldset className="stack tight">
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
                    className="icon-button"
                    title={t.remove}
                    aria-label={fill(t.choiceRemove, { count: number })}
                    onClick={() => setChoices(choices.filter(({ id }) => id !== choice.id))}
                  >
                    <Icon name="close" size={20} />
                  </button>
                )}
              </div>
            );
          })}
          {choices.length < 50 && (
            <div>
              <button type="button" className="quiet" onClick={() => setChoices([...choices, blank()])}>
                <Icon name="plus" size={20} />
                {t.choiceAdd}
              </button>
            </div>
          )}
        </fieldset>
      )}
      {kind.settings({ row: field, type, choices, named })}
      {field && (
        <p className="hint">
          {t.fieldKey} <code dir="ltr">{field.key}</code>
        </p>
      )}
      <div className="row">
        <Save>{t[kind.words.save]}</Save>
        <button type="button" className="quiet" onClick={onDone}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
