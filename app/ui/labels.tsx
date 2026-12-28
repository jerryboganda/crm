'use client';

import Link from 'next/link';
import { type CSSProperties, useRef, useState } from 'react';
import { accentTokens } from '../../src/accent';
import type { Label, LabelRow, Labels } from '../../src/labels';
import type { Contact } from '../../src/records';
import { useRecord } from './data';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { SearchBox } from './toolbar';

export const labelsPath = '/api/labels';
/** Up to this many are all in view. Of more, the first few are, with those the customer has. */
const inView = 12;
const firstFew = 8;

/** A long list shows the same few colours again and again, and finding a readable shade takes a moment. */
const looks = new Map<string, CSSProperties>();
function lookOf(colour: string) {
  let look = looks.get(colour);
  if (!look) looks.set(colour, (look = accentTokens(colour).tokens as CSSProperties));
  return look;
}

export function LabelChip({ name, colour }: { name: string; colour: string }) {
  return (
    <span className="label-chip" style={lookOf(colour)}>
      <bdi>{name}</bdi>
    </span>
  );
}

export function LabelChips({ labels }: { labels: Label[] }) {
  const t = useText();
  if (!labels.length) return null;
  return (
    <span className="label-row">
      <span className="sr-only">{t.labels}: </span>
      {labels.map((label) => (
        <LabelChip key={label.id} {...label} />
      ))}
    </span>
  );
}

/** Narrows a list to one label. One that was archived since stays while it is chosen. */
export function LabelFilter({
  chosen,
  onChange,
  bare,
}: {
  chosen: string | undefined;
  onChange: (label: string) => void;
  /** On a line of other tools, where its first choice says what it is about. */
  bare?: boolean;
}) {
  const t = useText();
  const rows = useRecord<Labels>(labelsPath).value?.rows.filter(
    ({ id, archived }) => !archived || id === chosen,
  );
  if (!rows?.length) return null;
  return (
    <label>
      <span className={bare ? 'sr-only' : undefined}>{t.labels}</span>
      <select value={chosen ?? ''} onChange={(event) => onChange(event.target.value)}>
        <option value="">{t.labelAny}</option>
        {rows.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The labels of a customer. Whoever works here puts one on or takes it off with one tap. */
export function ContactLabels({
  contact,
  began,
  heading: Heading = 'h3',
}: {
  contact: Contact;
  /** When this copy of the customer was asked for. */
  began?: number;
  heading?: 'h2' | 'h3';
}) {
  const t = useText();
  const readOnly = useReadOnly();
  if (contact.erased || (readOnly && !contact.labels.length)) return null;
  return (
    <section className="stack tight" aria-label={t.labels}>
      <Heading>{t.labels}</Heading>
      {readOnly ? (
        <LabelChips labels={contact.labels} />
      ) : (
        <Picker key={contact.id} contact={contact} began={began} />
      )}
    </section>
  );
}

function Picker({ contact, began }: { contact: Contact; began?: number }) {
  const t = useText();
  const { value, error, retry } = useRecord<Labels>(labelsPath);
  const { isOn, tap } = useTaps(contact, began);
  const rows = value?.rows.filter(({ archived }) => !archived);
  if (rows && !rows.length)
    return value!.mayEdit ? (
      <>
        <p className="muted">{t.labelsNone}</p>
        <p>
          <Link href="/settings/labels">{t.labelsMake}</Link>
        </p>
      </>
    ) : (
      <p className="muted">{t.labelsNoneStaff}</p>
    );
  return (
    <>
      {error && !rows && (
        <div role="alert" className="stack tight">
          <p>{t.labelsError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!rows && !error && !contact.labels.length && (
        <p className="muted" role="status">
          {t.loading}
        </p>
      )}
      {rows ? (
        <Choices rows={rows} isOn={isOn} tap={tap} />
      ) : (
        <LabelButtons labels={contact.labels} isOn={isOn} tap={tap} />
      )}
    </>
  );
}

type Taps = { isOn: (id: string) => boolean; tap: (id: string) => void };

/** Shows a tap at once and saves taps one after another, so quick ones all count, in their order. */
function useTaps(contact: Contact, began = 0): Taps {
  const { run, post, refresh, fail } = useWorkspace();
  const [asked, setAsked] = useState<Record<string, boolean>>({});
  /** What the last save answered. It stands until a copy that was asked for later is here. */
  const [saved, setSaved] = useState<{ labels: Label[]; at: number }>();
  const line = useRef(Promise.resolve());
  const waiting = useRef(0);
  /** Why one of the quick taps was refused. The next one that is saved would otherwise take the words away. */
  const refused = useRef<unknown>(undefined);
  const held = saved && saved.at > began ? saved.labels : contact.labels;
  const isOn = (id: string) => asked[id] ?? held.some((label) => label.id === id);
  const save = async (id: string, on: boolean) => {
    await run(async () => {
      const now: Contact = await post(`/api/contacts/${contact.id}`, {
        action: on ? 'add-label' : 'remove-label',
        label: id,
      }).catch((error) => {
        refused.current = error;
        throw error;
      });
      setSaved({ labels: now.labels, at: Date.now() });
    });
    waiting.current--;
    if (waiting.current) return;
    setAsked({});
    await refresh().catch(() => undefined);
    const problem = refused.current;
    refused.current = undefined;
    if (problem) await fail(problem);
  };
  return {
    isOn,
    tap(id) {
      const on = !isOn(id);
      setAsked((earlier) => ({ ...earlier, [id]: on }));
      waiting.current++;
      line.current = line.current.then(() => save(id, on));
    },
  };
}

function LabelButtons({ labels, isOn, tap }: Taps & { labels: Label[] }) {
  return (
    <div className="label-row">
      {labels.map((label) => (
        <LabelButton key={label.id} label={label} on={isOn(label.id)} onTap={() => tap(label.id)} />
      ))}
    </div>
  );
}

function LabelButton({ label, on, onTap }: { label: Label; on: boolean; onTap: () => void }) {
  return (
    <button className="label-pick" aria-pressed={on} style={lookOf(label.colour)} onClick={onTap}>
      <bdi>{label.name}</bdi>
    </button>
  );
}

function Choices({ rows, isOn, tap }: Taps & { rows: LabelRow[] }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [open, setOpen] = useState(false);
  const [sought, setSought] = useState('');
  // Fixed while this is on screen, so that no label moves away from under a finger.
  const [first, setFirst] = useState(() => {
    const usual = rows.filter(({ id, common }) => common || isOn(id));
    const others = rows.filter((label) => !usual.includes(label));
    return new Set([...usual, ...others.slice(0, Math.max(0, firstFew - usual.length))].map(({ id }) => id));
  });
  if (rows.length <= inView) return <LabelButtons labels={rows} isOn={isOn} tap={tap} />;
  const inFront = ({ id }: Label) => first.has(id) || (!open && isOn(id));
  const rest = rows.filter((label) => !inFront(label));
  const text = sought.trim().toLowerCase();
  const found = rest.filter(({ name }) => name.toLowerCase().includes(text));
  return (
    <>
      <LabelButtons
        labels={rows.filter(inFront)}
        isOn={isOn}
        tap={(id) => {
          setFirst(new Set([...first, id]));
          tap(id);
        }}
      />
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          {t.labelsMore} ({count(rest.length)})
        </summary>
        <div className="stack tight">
          <SearchBox label={t.labelFind} placeholder={t.labelFind} value={sought} onChange={setSought} />
          {found.length ? (
            <LabelButtons labels={found} isOn={isOn} tap={tap} />
          ) : (
            <p className="muted">{t.labelNoMatch}</p>
          )}
        </div>
      </details>
    </>
  );
}
