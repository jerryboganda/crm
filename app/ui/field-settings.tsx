'use client';

import { useState } from 'react';
import type { CustomFields, FieldRow, FieldType } from '../../src/custom-fields';
import type { en } from '../language';
import { fieldsPath, useFieldWords } from './custom-fields';
import { CustomerImport } from './customer-import';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const kinds: Record<FieldType, keyof typeof en> = {
  text: 'fieldText',
  number: 'fieldNumber',
  date: 'fieldDate',
  choice: 'fieldChoice',
};

function useSend() {
  const { post, refresh, notify, cache } = useWorkspace();
  return async (action: object) => {
    cache.set(fieldsPath, await post(fieldsPath, action));
    await refresh();
    notify('saved');
  };
}

export function FieldSettings() {
  const t = useText();
  const { active } = useWorkspace();
  const { value, error, retry } = useRecord<CustomFields>(fieldsPath);
  const [adding, setAdding] = useState<boolean>();
  const fields = value?.rows.filter(({ archived }) => !archived) ?? [];
  const archived = value?.rows.filter((field) => field.archived) ?? [];
  return (
    <Page title={t.customerFields} note={t.customerFieldsHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.fieldsError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {!value.mayEdit && <p className="muted">{t.leadOnly}</p>}
          {fields.length === 0 && !adding && <p className="muted">{t.fieldsNone}</p>}
          {fields.length > 0 && (
            <ol className="lines" aria-label={t.customerFields}>
              {fields.map((field, place) => (
                <Field
                  key={field.id}
                  field={field}
                  first={place === 0}
                  last={place === fields.length - 1}
                  mayEdit={value.mayEdit}
                />
              ))}
            </ol>
          )}
          {value.mayEdit &&
            (adding ? (
              <section className="section" aria-label={t.fieldAdd}>
                <h2>{t.fieldAdd}</h2>
                <FieldForm onDone={() => setAdding(false)} />
              </section>
            ) : (
              <div>
                <button className="primary" autoFocus={adding === false} onClick={() => setAdding(true)}>
                  {t.fieldAdd}
                </button>
              </div>
            ))}
          {archived.length > 0 && <Archived fields={archived} mayEdit={value.mayEdit} />}
          {active.role === 'owner' && <CustomerImport />}
        </>
      )}
    </Page>
  );
}

function Field({
  field,
  first,
  last,
  mayEdit,
}: {
  field: FieldRow;
  first: boolean;
  last: boolean;
  mayEdit: boolean;
}) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const words = useFieldWords();
  const send = useSend();
  const [editing, setEditing] = useState<boolean>();
  const name = words.name(field);
  const facts = [
    t[kinds[field.type]],
    field.required && t.fieldMust,
    field.used !== null && fill(t.fieldUsed, { count: count(field.used) }),
  ].filter(Boolean);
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
      {editing && <FieldForm field={field} onDone={() => setEditing(false)} />}
    </li>
  );
}

function Archived({ fields, mayEdit }: { fields: FieldRow[]; mayEdit: boolean }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const words = useFieldWords();
  const send = useSend();
  return (
    <details>
      <summary>{t.fieldsArchived}</summary>
      <p className="hint">{t.fieldsArchivedHelp}</p>
      <ul className="lines" aria-label={t.fieldsArchived}>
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

type Choice = { id: string; value?: string; en: string; ar: string };
const blank = (): Choice => ({ id: crypto.randomUUID(), en: '', ar: '' });

/** Adds a field, or changes the one it is given. */
function FieldForm({ field, onDone }: { field?: FieldRow; onDone: () => void }) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSend();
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
            required: form.has('required'),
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
              {Object.entries(kinds).map(([kind, label]) => (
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
          {field && <p className="hint">{t.fieldChoicesHelp}</p>}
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
      <label className="toggle">
        <input type="checkbox" name="required" defaultChecked={field?.required} />
        {t.fieldMustHelp}
      </label>
      {field && (
        <p className="hint">
          {t.fieldKey} <code dir="ltr">{field.key}</code>
        </p>
      )}
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.fieldSave}
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
