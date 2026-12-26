'use client';

import { useState } from 'react';
import { partsOf, periodText, unlimited } from '../../src/period';
import type { Snapshot } from '../../src/workspace';
import type { en } from '../language';
import { FieldInputs, useFieldWords } from './custom-fields';
import { fill, usePreferences, useText } from './preferences';
import { useWorkspace } from './session';
import { Several } from './several';

export type Product = NonNullable<Snapshot['products']>[number];
type Attribute = NonNullable<Snapshot['attributes']>[number];
type Details = Pick<Product, 'attributes' | 'valid_for' | 'link_en' | 'link_ar'>;

const units: Record<string, keyof typeof en> = { D: 'days', W: 'weeks', M: 'months', Y: 'years' };
const links = [
  { name: 'link_en', label: 'linkEn' },
  { name: 'link_ar', label: 'linkAr' },
] as const;
const lockedIn = (item: Product | undefined) => (item?.managed ? item.locked : []);

/** The boxes for what an item is like, for a form that is read with `detailsFrom`. */
export function DetailInputs({ item }: { item?: Product }) {
  const t = useText();
  const { snapshot } = useWorkspace();
  const period = item?.valid_for ? partsOf(item.valid_for) : null;
  const [unit, setUnit] = useState(period?.unit ?? item?.valid_for ?? '');
  const locked = lockedIn(item);
  const some = snapshot.attributes.filter(({ type }) => type !== 'choice');
  const lists = snapshot.attributes.filter(({ type }) => type === 'choice');
  return (
    <fieldset className="stack item-details">
      <legend>{t.itemDetails}</legend>
      {locked.length > 0 && <p className="hint">{t.itemOnSite}</p>}
      {lists.map((attribute) => (
        <Choices
          key={attribute.id}
          attribute={attribute}
          held={[item?.attributes[attribute.id] ?? []].flat().map(String)}
          disabled={locked.includes(attribute.id)}
        />
      ))}
      <div className="fields">
        {some.map((attribute) => (
          <FieldInputs
            key={attribute.id}
            disabled={locked.includes(attribute.id)}
            fields={[
              {
                ...attribute,
                required: false,
                value: (item?.attributes[attribute.id] ?? null) as string | number | null,
              },
            ]}
          />
        ))}
        <label>
          {t.validFor}
          <select
            name="validUnit"
            value={unit}
            disabled={locked.includes('valid_for')}
            onChange={(event) => setUnit(event.target.value)}
          >
            <option value="">{t.notStated}</option>
            {Object.entries(units).map(([value, label]) => (
              <option key={value} value={value}>
                {t[label]}
              </option>
            ))}
            <option value={unlimited}>{t.noEndDate}</option>
          </select>
        </label>
        {unit in units && (
          <label>
            {fill(t.validCount, { unit: t[units[unit]] })}
            <input
              type="number"
              name="validCount"
              min={1}
              max={9999}
              step={1}
              required
              disabled={locked.includes('valid_for')}
              defaultValue={period?.count}
            />
          </label>
        )}
        {links.map(({ name, label }) => (
          <label key={name}>
            {t[label]}
            <input
              type="url"
              name={name}
              dir="ltr"
              maxLength={500}
              pattern="https://\S+"
              title={t.linkHelp}
              placeholder="https://"
              disabled={locked.includes(name)}
              defaultValue={item?.[name] ?? ''}
            />
          </label>
        ))}
      </div>
      <p className="hint">{t.linkHelp}</p>
    </fieldset>
  );
}

function Choices({ attribute, held, disabled }: { attribute: Attribute; held: string[]; disabled: boolean }) {
  const { name } = useFieldWords();
  const [chosen, setChosen] = useState(held);
  return (
    <>
      <Several
        label={name(attribute)}
        options={attribute.options
          .filter(({ value, retired }) => !retired || held.includes(value))
          .map((option) => ({ value: option.value, name: name(option) }))}
        chosen={chosen}
        disabled={disabled}
        onChange={setChosen}
      />
      {chosen.map((value) => (
        <input key={value} type="hidden" name={`field:${attribute.id}`} value={value} disabled={disabled} />
      ))}
    </>
  );
}

/**
 * Reads the boxes. What the website sets is left out, and so is a blank on a form that adds an item, because the code
 * may belong to one that is saved already.
 */
export function detailsFrom(form: FormData, attributes: Attribute[], item?: Product) {
  const locked = lockedIn(item);
  const text = (name: string) => String(form.get(name) ?? '').trim();
  const unit = text('validUnit');
  const given = {
    validFor: unit && (unit === unlimited ? unit : `P${Number(form.get('validCount'))}${unit}`),
    en: text('link_en'),
    ar: text('link_ar'),
  };
  const open = (name: string, value: string) => (value || item) && !locked.includes(name);
  return {
    attributes: Object.fromEntries(
      attributes.flatMap(({ id, type }) => {
        const values = form.getAll(`field:${id}`).map(String);
        if (!open(id, values.join(''))) return [];
        return [[id, type === 'choice' ? values : (values[0] ?? null)]];
      }),
    ),
    validFor: open('valid_for', given.validFor) ? given.validFor || null : undefined,
    links: {
      en: open('link_en', given.en) ? given.en || null : undefined,
      ar: open('link_ar', given.ar) ? given.ar || null : undefined,
    },
  };
}

/** Fills in what the website leaves open about an item of its own. */
export function DetailsForm({ item }: { item: Product }) {
  const t = useText();
  const { busy, snapshot, submit, write } = useWorkspace();
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, (form) =>
          write({
            action: 'product-details',
            product: item.id,
            ...detailsFrom(form, snapshot.attributes, item),
          }),
        )
      }
    >
      <DetailInputs item={item} />
      <div>
        <button className="primary" disabled={busy}>
          {t.saveProfile}
        </button>
      </div>
    </form>
  );
}

/** What an item is like in the reader's own words: the name of each fact and what it says. */
export function useItemFacts(attributes: Attribute[]) {
  const t = useText();
  const { locale } = usePreferences();
  const { name, show } = useFieldWords();
  const said = (attribute: Attribute, value: Details['attributes'][string]) =>
    new Intl.ListFormat(locale, { type: 'unit' }).format([value].flat().map((one) => show(attribute, one)));
  const lasts = (period: string) => (period === unlimited ? t.noEndDate : periodText(period, locale));
  return {
    said,
    facts: (item: Details) => [
      ...attributes.flatMap((attribute) => {
        const value = item.attributes[attribute.id];
        return value === undefined
          ? []
          : [{ id: attribute.id, name: name(attribute), text: said(attribute, value) }];
      }),
      ...(item.valid_for ? [{ id: 'valid_for', name: t.lasts, text: lasts(item.valid_for) }] : []),
    ],
    links: (item: Details) =>
      links.flatMap(({ name: link, label }) => {
        const url = item[link];
        return url ? [{ url, name: t[label] }] : [];
      }),
  };
}

export function ItemFacts({ item, attributes }: { item: Details; attributes: Attribute[] }) {
  return useItemFacts(attributes)
    .facts(item)
    .map(({ id, name, text }) => (
      <span key={id}>
        <bdi>{name}</bdi>: <bdi>{text}</bdi>
      </span>
    ));
}
