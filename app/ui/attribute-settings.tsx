'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { FieldType } from '../../src/custom-fields';
import type { AttributeRow, ProductAttributes } from '../../src/product-attributes';
import { counterpart } from '../../src/recommend';
import type { en } from '../language';
import { useFieldWords } from './custom-fields';
import { useRecord } from './data';
import { type Choice, Definitions, type Named, useDefinitionSend } from './definitions';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

const path = '/api/product-attributes';
type Rule = AttributeRow['rule'];
const rules: Record<'number' | 'date', Record<Rule, keyof typeof en>> = {
  number: { same: 'ruleSame', at_least: 'ruleMore', at_most: 'ruleLess' },
  date: { same: 'ruleSameDay', at_least: 'ruleLater', at_most: 'ruleEarlier' },
};
const suits: Record<Rule, keyof typeof en> = {
  same: 'suitsSame',
  at_least: 'suitsMore',
  at_most: 'suitsLess',
};
/** A list can be compared with free text, since both name things in words. */
const comparable = (one: FieldType, other: FieldType) =>
  one === other || [one, other].every((type) => type === 'text' || type === 'choice');

export function AttributeSettings() {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { name } = useFieldWords();
  const { value, error, retry } = useRecord<ProductAttributes>(path);
  return (
    <Definitions
      value={value}
      fault={error && <LoadFault label={t.attributesError} onRetry={retry} />}
      note={t.attributesHelp}
      kind={{
        path,
        icon: 'filter',
        words: {
          title: 'attributes',
          none: 'attributesNone',
          add: 'attributeAdd',
          save: 'attributeSave',
          choice: 'attributeChoice',
          choicesHelp: 'attributeChoicesHelp',
          archived: 'attributesArchived',
          archivedHelp: 'attributesArchivedHelp',
        },
        facts: ({ field, matters, used }) => {
          const matched = value?.fields.find(({ id }) => id === field);
          return [
            ...(matched ? [fill(t.attributeMatched, { field: name(matched) })] : []),
            ...(matters ? [matched ? t.attributeDecides : t.attributeCompares] : []),
            fill(t.attributeUsed, { count: count(used) }),
          ];
        },
        settings: ({ row, type, choices, named }) => (
          <Matching
            key={type}
            row={row}
            type={type}
            choices={choices}
            called={named}
            fields={value?.fields ?? []}
          />
        ),
        read: (form) => {
          const field = form.get('field') || null;
          return {
            field,
            matters: form.has('matters'),
            rule: (field && form.get('rule')) || 'same',
          };
        },
      }}
    >
      {value?.mayEdit && <Lasting key={value.cover} cover={value.cover} fields={value.fields} />}
    </Definitions>
  );
}

/** What an attribute is compared with, and what follows from it. */
function Matching({
  row,
  type,
  choices,
  called,
  fields,
}: {
  row?: AttributeRow;
  type: FieldType;
  choices: Choice[];
  /** The name as it stands in the form. */
  called: Named;
  fields: ProductAttributes['fields'];
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { name } = useFieldWords();
  const [chosen, setChosen] = useState(row?.field ?? '');
  const [rule, setRule] = useState<Rule>(row?.rule ?? 'same');
  const [matters, setMatters] = useState(row?.matters ?? true);
  const open = fields.filter((field) => comparable(type, field.type));
  const field = open.find(({ id }) => id === chosen);
  const named = choices
    .filter(({ en, ar }) => en.trim() && ar.trim())
    .map(({ value, en, ar }) => ({ value: value ?? en.trim(), en: en.trim(), ar: ar.trim() }));
  const alone =
    type === 'choice' && field?.type === 'choice'
      ? named.filter((option) => !counterpart(option, named, field.options))
      : [];
  return (
    <>
      {open.length > 0 ? (
        <div className="fields">
          <label>
            {t.attributeMatch}
            <select name="field" value={chosen} onChange={(event) => setChosen(event.target.value)}>
              <option value="">{t.attributeNoMatch}</option>
              {open.map((one) => (
                <option key={one.id} value={one.id}>
                  {name(one)}
                </option>
              ))}
            </select>
            <span className="hint">{t.attributeMatchHelp}</span>
          </label>
          {field && (type === 'number' || type === 'date') && (
            <label>
              {t.attributeRule}
              <select name="rule" value={rule} onChange={(event) => setRule(event.target.value as Rule)}>
                {Object.entries(rules[type]).map(([rule, label]) => (
                  <option key={rule} value={rule}>
                    {t[label]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : (
        <p className="hint">
          {t.attributeNoFields} <Link href="/settings/fields">{t.customerFields}</Link>
        </p>
      )}
      {alone.length > 0 && (
        <p className="notice warning" role="status">
          {fill(t.attributeNoTwin, {
            field: name(field!),
            names: new Intl.ListFormat(locale).format(alone.map(name)),
          })}
        </p>
      )}
      <label className="toggle">
        <input
          type="checkbox"
          name="matters"
          checked={matters}
          onChange={(event) => setMatters(event.target.checked)}
        />
        {field ? t.attributeMatters : t.attributeDiffers}
      </label>
      {field && matters && (called[locale] || row) && (
        <p className="suits" aria-live="polite">
          <Icon name="target" size={20} />
          <span>
            {fill(t[suits[type === 'number' || type === 'date' ? rule : 'same']], {
              item: called[locale] || (row ? name(row) : ''),
              field: name(field),
            })}
          </span>
        </p>
      )}
    </>
  );
}

/** The day a purchase has to last until, for a business whose items run out. */
function Lasting({ cover, fields }: { cover: string | null; fields: ProductAttributes['fields'] }) {
  const t = useText();
  const { submit } = useWorkspace();
  const { name } = useFieldWords();
  const send = useDefinitionSend(path);
  const dates = fields.filter(({ type }) => type === 'date');
  return (
    <section className="panel stack" aria-labelledby="cover">
      <div>
        <h2 id="cover">{t.coverTitle}</h2>
        <p className="small muted">{t.coverHelp}</p>
      </div>
      {dates.length ? (
        <form
          className="stack"
          onSubmit={(event) =>
            submit(event, (form) => send({ action: 'cover', field: form.get('cover') || null }))
          }
        >
          <div className="fields">
            <label>
              {t.coverField}
              <select name="cover" defaultValue={cover ?? ''}>
                <option value="">{t.coverNone}</option>
                {dates.map((field) => (
                  <option key={field.id} value={field.id}>
                    {name(field)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <Save className="quiet">{t.coverSave}</Save>
          </div>
        </form>
      ) : (
        <p className="hint">
          {t.coverNoDates} <Link href="/settings/fields">{t.customerFields}</Link>
        </p>
      )}
    </section>
  );
}
