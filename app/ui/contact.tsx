'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import type { Contact } from '../../src/records';
import { timeIn, zoneName } from './clock';
import { FieldInputs, fieldValues, useFieldWords } from './custom-fields';
import { fill, usePreferences, useText } from './preferences';
import { useWorkspace } from './session';
import { useReadOnly } from './support';

const languages =
  'am ar bn de el en es fa fr he hi id it ja ko ml ms nl pa pl pt ro ru so sw ta tl tr uk ur zh';
/** Codes that name a group, an outlying test area or nothing at all. */
const notCountries = new Set(['EU', 'EZ', 'QO', 'UN', 'XA', 'XB', 'ZZ']);

function useNames() {
  const { locale } = usePreferences();
  return useMemo(() => {
    const regions = new Intl.DisplayNames(locale, { type: 'region', fallback: 'none' });
    const tongues = new Intl.DisplayNames(locale, { type: 'language' });
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    const order = new Intl.Collator(locale).compare;
    return {
      country: (code: string) => regions.of(code) ?? code,
      language: (code: string) => tongues.of(code) ?? code,
      countries: letters
        .flatMap((first) => letters.map((second) => first + second))
        .filter((code) => !notCountries.has(code) && regions.of(code))
        .map((code) => ({ code, name: regions.of(code)! }))
        .sort((a, b) => order(a.name, b.name)),
      languages: languages
        .split(' ')
        .map((code) => ({ code, name: tongues.of(code)! }))
        .sort((a, b) => order(a.name, b.name)),
    };
  }, [locale]);
}

const split = (value: FormDataEntryValue | null) =>
  String(value ?? '')
    .split(/[,،]/)
    .map((part) => part.trim())
    .filter(Boolean);

/** The clock in a customer's zone, which moves on while the page is open. */
function useTimeIn(zone: string | null) {
  const { locale } = usePreferences();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!zone) return;
    const timer = window.setInterval(() => tick((count) => count + 1), 10_000);
    return () => window.clearInterval(timer);
  }, [zone]);
  return zone && timeIn(zone, locale);
}

export function CustomerTime({ zone }: { zone: string | null }) {
  const t = useText();
  const time = useTimeIn(zone);
  return time && <span className="muted small">{fill(t.customerTime, { time })}</span>;
}

function LikelyZone({ contact, zone }: { contact: string; zone: string }) {
  const t = useText();
  const { locale } = usePreferences();
  const readOnly = useReadOnly();
  const { busy, run, post, refresh, notify } = useWorkspace();
  const time = useTimeIn(zone);
  if (!time || readOnly) return null;
  return (
    <div className="stack tight">
      <p className="small">{fill(t.zoneLikely, { zone: zoneName(zone, locale), time })}</p>
      <div>
        <button
          className="quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await post(`/api/contacts/${contact}`, { action: 'time-zone', value: zone });
              await refresh();
              notify('saved');
            })
          }
        >
          {t.zoneUse}
        </button>
      </div>
    </div>
  );
}

export function ContactCard({ contact }: { contact: Contact }) {
  const t = useText();
  const { locale } = usePreferences();
  const names = useNames();
  const readOnly = useReadOnly();
  const [revision, setRevision] = useState<string>();
  const words = useFieldWords();
  const zone = contact.time_zone;
  const time = useTimeIn(zone);
  const facts = [
    { id: 'country', name: t.country, value: contact.country && names.country(contact.country) },
    {
      id: 'language',
      name: t.preferredLanguage,
      value: contact.language && names.language(contact.language),
    },
    {
      id: 'zone',
      name: t.customerZone,
      value: zone && [zoneName(zone, locale), time].filter(Boolean).join(' · '),
    },
    ...contact.fields.map((field) => ({
      id: field.id,
      name: words.name(field),
      value: field.value === null ? null : words.show(field, field.value),
    })),
  ].filter(({ value }) => value !== null);
  const lists = [
    [t.interests, contact.interests],
    [t.labels, contact.labels],
  ] as const;
  const bare = !facts.length && lists.every(([, values]) => !values.length);
  if (contact.erased)
    return (
      <section aria-label={t.profile}>
        <h3>{t.profile}</h3>
        <p className="muted">{t.forgotten}</p>
      </section>
    );
  return (
    <section aria-label={t.profile}>
      <h3>{t.profile}</h3>
      {bare && <p className="muted">{readOnly ? t.nothingRecorded : t.noProfile}</p>}
      {facts.length > 0 && (
        <dl className="facts">
          {facts.map(({ id, name, value }) => (
            <Fragment key={id}>
              <dt>
                <bdi>{name}</bdi>
              </dt>
              <dd>
                <bdi>{value}</bdi>
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {lists.map(
        ([label, values]) =>
          values.length > 0 && (
            <div key={label}>
              <p className="small muted">{label}</p>
              <ul className="tags" aria-label={label}>
                {values.map((value) => (
                  <li key={value} dir="auto">
                    {value}
                  </li>
                ))}
              </ul>
            </div>
          ),
      )}
      {!zone && contact.likely_zone && revision === undefined && (
        <LikelyZone contact={contact.id} zone={contact.likely_zone} />
      )}
      {readOnly ? null : revision === undefined ? (
        <button className="quiet" onClick={() => setRevision(contact.updated_at)}>
          {t.editProfile}
        </button>
      ) : (
        <ProfileForm
          contact={contact}
          names={names}
          revision={revision}
          onConflict={() => setRevision('')}
          onClose={() => setRevision(undefined)}
        />
      )}
      <Identities key={locale} contact={contact} />
    </section>
  );
}

function ProfileForm({
  contact,
  names,
  revision,
  onConflict,
  onClose,
}: {
  contact: Contact;
  names: ReturnType<typeof useNames>;
  revision: string;
  onConflict: () => void;
  onClose: () => void;
}) {
  const t = useText();
  const { busy, run, post, refresh, notify } = useWorkspace();
  const known = names.languages.some(({ code }) => code === contact.language);
  const { time_zone: zone, likely_zone: likely } = contact;
  const zones = new Set([zone, ...Intl.supportedValuesOf('timeZone')].filter((one) => one && one !== likely));
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void run(async () => {
          await post(`/api/contacts/${contact.id}`, {
            action: 'profile',
            // After a conflict the latest values are on screen above, so this save builds on those.
            revision: revision || contact.updated_at,
            name: fields.get('name'),
            country: fields.get('country'),
            language: fields.get('language'),
            timeZone: fields.get('timeZone'),
            interests: split(fields.get('interests')),
            labels: split(fields.get('labels')),
            fields: fieldValues(fields, contact.fields),
          }).catch((error) => {
            if (error.message === 'contactChanged') onConflict();
            throw error;
          });
          await refresh();
          notify('saved');
          onClose();
        });
      }}
    >
      <label>
        {t.name}
        <input name="name" required maxLength={200} defaultValue={contact.name} dir="auto" />
      </label>
      <FieldInputs fields={contact.fields} />
      <label>
        {t.country}
        <select name="country" defaultValue={contact.country ?? ''}>
          <option value="">{t.notStated}</option>
          {names.countries.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.preferredLanguage}
        <select name="language" defaultValue={contact.language ?? ''}>
          <option value="">{t.notStated}</option>
          {contact.language && !known && (
            <option value={contact.language}>{names.language(contact.language)}</option>
          )}
          {names.languages.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.customerZone}
        <select name="timeZone" defaultValue={zone ?? ''}>
          <option value="">{t.zoneUnknown}</option>
          {likely && <option value={likely}>{fill(t.zoneSuggested, { zone: likely })}</option>}
          {[...zones].map((one) => (
            <option key={one}>{one}</option>
          ))}
        </select>
      </label>
      <p className="small muted">{t.separateCommas}</p>
      <label>
        {t.interests}
        <input name="interests" defaultValue={contact.interests.join(', ')} dir="auto" />
      </label>
      <label>
        {t.labels}
        <input name="labels" defaultValue={contact.labels.join(', ')} dir="auto" />
      </label>
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.saveProfile}
        </button>
        <button className="quiet" type="button" onClick={onClose}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}

function Identities({ contact }: { contact: Contact }) {
  const t = useText();
  const { busy, run, post, refresh, notify } = useWorkspace();
  const readOnly = useReadOnly();
  const send = (action: object, done?: () => void) =>
    void run(async () => {
      await post(`/api/contacts/${contact.id}`, action);
      await refresh();
      notify('saved');
      done?.();
    });
  return (
    <div>
      <p className="small muted">{t.contactPoints}</p>
      <ul className="lines">
        {contact.identities.map(({ id, value, verified }) => (
          <li key={id} className="line">
            <span>
              <bdi dir="ltr">{value}</bdi>{' '}
              <span className="small muted">{verified ? t.verified : t.unverified}</span>
            </span>
            {!verified && !readOnly && (
              <button
                className="text"
                disabled={busy}
                aria-label={fill(t.removeIdentity, { value })}
                onClick={() => send({ action: 'remove-identity', id })}
              >
                {t.remove}
              </button>
            )}
          </li>
        ))}
      </ul>
      {(['phone', 'email'] as const).map((kind) => (
        <details key={kind} hidden={readOnly}>
          <summary>{kind === 'phone' ? t.addPhone : t.addEmail}</summary>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              send({ action: `add-${kind}`, value: new FormData(form).get('value') }, () => form.reset());
            }}
          >
            <label>
              {kind === 'phone' ? t.phone : t.email}
              <input
                name="value"
                type={kind === 'phone' ? 'tel' : 'email'}
                dir="ltr"
                autoComplete="off"
                required
                maxLength={kind === 'phone' ? 30 : 254}
              />
            </label>
            <button className="quiet" disabled={busy}>
              {kind === 'phone' ? t.addPhone : t.addEmail}
            </button>
          </form>
        </details>
      ))}
    </div>
  );
}
