'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Contact } from '../../src/records';
import { timeIn, zoneName } from './clock';
import { CopyButton } from './copy-field';
import { FieldInputs, fieldValues, useFieldWords } from './custom-fields';
import { Fold } from './fold';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useWorkspace } from './session';
import { useReadOnly } from './support';
import { State } from './toolbar';

const languages =
  'am ar bn de el en es fa fr he hi id it ja ko ml ms nl pa pl pt ro ru so sw ta tl tr uk ur zh';
/** Codes that name a group, an outlying test area or nothing at all. */
const notCountries = new Set(['EU', 'EZ', 'QO', 'UN', 'XA', 'XB', 'ZZ']);

export function useNames() {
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
  const { interests } = contact;
  const bare = !facts.length && !interests.length;
  // The form repeats every fact. After a conflict they come back, to show what the colleague saved.
  const told = !revision;
  if (contact.erased)
    return (
      <section aria-label={t.profile}>
        <h3>{t.profile}</h3>
        <p className="muted drawn-line">
          <Icon name="lock" size={20} />
          <span>{t.forgotten}</span>
        </p>
      </section>
    );
  return (
    <section aria-label={t.profile}>
      <div className="panel-head">
        <h3>{t.profile}</h3>
        {!readOnly && revision === undefined && (
          <button className="text" onClick={() => setRevision(contact.updated_at)}>
            <Icon name="edit" size={18} />
            {t.editProfile}
          </button>
        )}
      </div>
      {told && bare && <p className="muted">{readOnly ? t.nothingRecorded : t.noProfile}</p>}
      {told && facts.length > 0 && (
        <dl className="facts is-pairs">
          {facts.map(({ id, name, value }) => (
            <div key={id}>
              <dt>
                <bdi>{name}</bdi>
              </dt>
              <dd>
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {told && interests.length > 0 && (
        <div>
          <p className="small muted">{t.interests}</p>
          <ul className="tags" aria-label={t.interests}>
            {interests.map((value) => (
              <li key={value} dir="auto">
                {value}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!zone && contact.likely_zone && revision === undefined && (
        <LikelyZone contact={contact.id} zone={contact.likely_zone} />
      )}
      {!readOnly && revision !== undefined && (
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
        <input name="name" required maxLength={200} defaultValue={contact.name} dir="auto" autoFocus />
      </label>
      <div className="fields profile-fields">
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
      </div>
      <label>
        {t.interests}
        <input name="interests" defaultValue={contact.interests.join(', ')} dir="auto" />
        <span className="hint">{t.separateCommas}</span>
      </label>
      <div className="row">
        <Save>{t.saveProfile}</Save>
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
    <div className="stack tight">
      <h4 className="small muted">{t.contactPoints}</h4>
      {contact.identities.length > 0 && (
        <ul className="lines contact-points">
          {contact.identities.map(({ id, kind, value, verified }) => (
            <li key={id} className="line">
              <Icon name={kind === 'email' ? 'mail' : 'phone'} size={20} />
              <span>
                <bdi dir="ltr">
                  {/* An address that is too long for its line breaks before the @. */}
                  {kind === 'email' ? value.split(/(?=@)/).map((part) => [<wbr key={part} />, part]) : value}
                </bdi>
                <State tone={verified ? 'good' : 'off'} icon={verified ? 'shield' : undefined}>
                  {verified ? t.verified : t.unverified}
                </State>
              </span>
              <span className="row">
                <CopyButton value={value} name={value} look="icon" />
                {!verified && !readOnly && (
                  <button
                    className="icon-button"
                    disabled={busy}
                    aria-label={fill(t.removeIdentity, { value })}
                    title={fill(t.removeIdentity, { value })}
                    onClick={() => send({ action: 'remove-identity', id })}
                  >
                    <Icon name="trash" size={20} />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="actions">
          {(['phone', 'email'] as const).map((kind) => (
            <Fold
              key={kind}
              name={`add-${contact.id}`}
              icon="plus"
              label={kind === 'phone' ? t.addPhone : t.addEmail}
            >
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  send({ action: `add-${kind}`, value: new FormData(form).get('value') }, () => {
                    form.reset();
                    const box = form.closest('details')!;
                    // The focus would be lost with the box it stands in.
                    if (box.contains(document.activeElement)) box.querySelector('summary')?.focus();
                    box.open = false;
                  });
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
                <div>
                  <Save className="quiet">{kind === 'phone' ? t.addPhone : t.addEmail}</Save>
                </div>
              </form>
            </Fold>
          ))}
        </div>
      )}
    </div>
  );
}
