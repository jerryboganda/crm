'use client';

import { useState } from 'react';
import type {
  ContactField,
  CustomField,
  CustomFields,
  Definition,
  FieldFilter,
  FieldValue,
} from '../../src/custom-fields';
import { useRecord } from './data';
import { usePreferences, useText } from './preferences';
import { Several } from './several';

export const fieldsPath = '/api/custom-fields';
const days = { min: '1900-01-01', max: '2199-12-31' };
/** Western and Arabic digits, since a phone in Arabic types the second. */
const numeral = '\\s*-?[0-9\u0660-\u0669]{1,11}([.\u066b][0-9\u0660-\u0669]{1,4})?\\s*';

/** What a business called its fields and choices, and what one holds, in the language of the reader. */
export function useFieldWords() {
  const { locale } = usePreferences();
  // A day on a calendar, not a moment, so the reader's own zone must not move it.
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  return {
    name: (one: { en: string; ar: string }) => one[locale],
    show: ({ type, options }: Pick<Definition, 'type' | 'options'>, value: Exclude<FieldValue, null>) =>
      type === 'number'
        ? number.format(Number(value))
        : type === 'date'
          ? day.format(new Date(`${value}T00:00:00Z`))
          : (options.find((option) => option.value === value)?.[locale] ?? String(value)),
  };
}

/** One box for each field, for a form that is read with `fieldValues`. */
export function FieldInputs({ fields, disabled }: { fields: ContactField[]; disabled?: boolean }) {
  const t = useText();
  const { name } = useFieldWords();
  return fields.map((field) => {
    const { id, type, options, required, value } = field;
    const common = { name: `field:${id}`, required, disabled, defaultValue: value ?? '' };
    return (
      <label key={id}>
        <bdi>{name(field)}</bdi>
        {type === 'choice' ? (
          <select {...common}>
            <option value="">{t.notStated}</option>
            {options
              .filter((option) => !option.retired || option.value === value)
              .map((option) => (
                <option key={option.value} value={option.value}>
                  {name(option)}
                </option>
              ))}
          </select>
        ) : type === 'date' ? (
          <input {...common} type="date" {...days} />
        ) : type === 'number' ? (
          <input
            {...common}
            inputMode="decimal"
            autoComplete="off"
            pattern={numeral}
            title={t.fieldNumberHint}
          />
        ) : (
          <input {...common} maxLength={500} autoComplete="off" dir="auto" />
        )}
        {required && <span className="hint">{t.fieldMust}</span>}
      </label>
    );
  });
}

export const fieldValues = (form: FormData, fields: ContactField[]) =>
  Object.fromEntries(fields.map(({ id }) => [id, form.get(`field:${id}`)]));

const none = { values: [], from: null, to: null };

/**
 * Narrows people by what their fields hold. A list of customers takes one answer for each field. An audience
 * takes several, and still shows a field that was archived after it was chosen.
 */
export function FieldFilters({
  chosen,
  onChange,
  several = false,
}: {
  chosen: FieldFilter[];
  onChange: (chosen: FieldFilter[]) => void;
  several?: boolean;
}) {
  const t = useText();
  const { name } = useFieldWords();
  const { value, error, retry } = useRecord<CustomFields>(fieldsPath);
  if (!value)
    return error ? (
      <div role="alert" className="row">
        <p>{t.fieldsError}</p>
        <button type="button" className="quiet" onClick={retry}>
          {t.retry}
        </button>
      </div>
    ) : null;
  const shown = value.rows.filter(
    ({ id, archived }) => !archived || chosen.some(({ field }) => field === id),
  );
  const boxes = shown.map((field) => {
    const { id, type, options } = field;
    const now = chosen.find((one) => one.field === id) ?? { field: id, ...none };
    const change = (part: Partial<FieldFilter>) => {
      const next = { ...now, ...part };
      const empty = !next.values.length && next.from === null && next.to === null;
      const others = chosen.filter((one) => one.field !== id);
      onChange(empty ? others : [...others, next]);
    };
    if (type === 'number' || type === 'date')
      return <Between key={id} field={field} type={type} filter={now} folded={several} onChange={change} />;
    const words =
      type === 'choice'
        ? options.map((option) => ({ value: option.value, name: name(option) }))
        : (value.known[id] ?? []).map((word) => ({ value: word, name: word }));
    if (several)
      return (
        <Several
          key={id}
          label={name(field)}
          options={words}
          chosen={now.values}
          onChange={(values) => change({ values })}
        />
      );
    if (!words.length) return null;
    return (
      <label key={id}>
        <bdi>{name(field)}</bdi>
        <select
          value={now.values[0] ?? ''}
          onChange={(event) => change({ values: event.target.value ? [event.target.value] : [] })}
        >
          <option value="">{t.fieldAny}</option>
          {words.map((word) => (
            <option key={word.value} value={word.value}>
              {word.name}
            </option>
          ))}
        </select>
      </label>
    );
  });
  return several ? boxes : <div className="fields">{boxes}</div>;
}

function Between({
  field,
  type,
  filter,
  folded,
  onChange,
}: {
  field: CustomField;
  type: 'number' | 'date';
  filter: FieldFilter;
  folded: boolean;
  onChange: (ends: Partial<FieldFilter>) => void;
}) {
  const t = useText();
  const { name, show } = useFieldWords();
  // A year is typed one digit at a time, so the box keeps what the list cannot use yet.
  const [typed, setTyped] = useState({ from: filter.from ?? '', to: filter.to ?? '' });
  const [open] = useState(filter.from !== null || filter.to !== null);
  const usable = (text: string) =>
    (type === 'date' ? text >= days.min && text <= days.max : /^-?\d{1,11}(\.\d{1,4})?$/.test(text))
      ? text
      : null;
  const ends = [
    { end: 'from', label: t.fieldFrom },
    { end: 'to', label: t.fieldTo },
  ] as const;
  const boxes = (
    <fieldset className="between">
      <legend className={folded ? 'sr-only' : undefined}>
        <bdi>{name(field)}</bdi>
      </legend>
      {ends.map(({ end, label }) => (
        <label key={end}>
          {label}
          <input
            type={type}
            {...(type === 'date' ? days : { step: 'any' })}
            value={typed[end]}
            onChange={(event) => {
              setTyped({ ...typed, [end]: event.target.value });
              onChange({ [end]: usable(event.target.value) });
            }}
          />
        </label>
      ))}
    </fieldset>
  );
  if (!folded) return boxes;
  return (
    <details open={open}>
      <summary>
        {name(field)}
        {ends.map(
          ({ end, label }) =>
            filter[end] !== null && (
              <span className="small muted" key={end}>
                {label} <bdi>{show(field, filter[end])}</bdi>
              </span>
            ),
        )}
      </summary>
      {boxes}
    </details>
  );
}
