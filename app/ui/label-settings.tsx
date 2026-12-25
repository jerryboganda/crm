'use client';

import { type CSSProperties, useId, useState } from 'react';
import { labelColours, nextColour, pageOf } from '../../src/accent';
import type { LabelRow, Labels } from '../../src/labels';
import { useRecord } from './data';
import { Page } from './frame';
import { LabelChip, labelsPath } from './labels';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

function useSend() {
  const { post, refresh, notify, cache } = useWorkspace();
  return async (action: object) => {
    cache.set(labelsPath, await post(labelsPath, action));
    await refresh();
    notify('saved');
  };
}

export function LabelSettings() {
  const t = useText();
  const { value, error, retry } = useRecord<Labels>(labelsPath);
  const [adding, setAdding] = useState<boolean>();
  const labels = value?.rows.filter(({ archived }) => !archived) ?? [];
  const archived = value?.rows.filter((label) => label.archived) ?? [];
  return (
    <Page title={t.labels} note={t.labelsHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.labelsError}</p>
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
          {labels.length === 0 && !adding && (
            <p className="muted">{value.mayEdit ? t.labelsNone : t.labelsNoneStaff}</p>
          )}
          {labels.length > 0 && (
            <ul className="lines" aria-label={t.labels}>
              {labels.map((label) => (
                <Row key={label.id} label={label} mayEdit={value.mayEdit} />
              ))}
            </ul>
          )}
          {value.mayEdit &&
            (adding ? (
              <section className="section" aria-label={t.labelAdd}>
                <h2>{t.labelAdd}</h2>
                <LabelForm
                  colour={nextColour(labels.map(({ colour }) => colour))}
                  onDone={() => setAdding(false)}
                />
              </section>
            ) : (
              <div>
                <button className="primary" autoFocus={adding === false} onClick={() => setAdding(true)}>
                  {t.labelAdd}
                </button>
              </div>
            ))}
          {archived.length > 0 && <Archived labels={archived} mayEdit={value.mayEdit} />}
        </>
      )}
    </Page>
  );
}

function Row({ label, mayEdit }: { label: LabelRow; mayEdit: boolean }) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSend();
  const [editing, setEditing] = useState<boolean>();
  const { id, name, colour, used } = label;
  return (
    <li className="line line-wraps">
      <div className="stack tight">
        <LabelChip name={name} colour={colour} />
        {used !== null && <p className="small muted">{fill(t.labelUsed, { count: count(used) })}</p>}
      </div>
      {mayEdit && !editing && (
        <div className="row">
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
            onClick={() => void run(() => send({ action: 'archive', id }))}
          >
            {t.fieldArchive}
          </button>
        </div>
      )}
      {editing && <LabelForm label={label} colour={colour} onDone={() => setEditing(false)} />}
    </li>
  );
}

function Archived({ labels, mayEdit }: { labels: LabelRow[]; mayEdit: boolean }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const send = useSend();
  return (
    <details>
      <summary>{t.labelsArchived}</summary>
      <p className="hint">{t.labelsArchivedHelp}</p>
      <ul className="lines" aria-label={t.labelsArchived}>
        {labels.map(({ id, name, colour }) => (
          <li className="line" key={id}>
            <LabelChip name={name} colour={colour} />
            {mayEdit && (
              <button
                className="quiet"
                aria-label={fill(t.fieldRestoreNamed, { name })}
                disabled={busy}
                onClick={() => void run(() => send({ action: 'restore', id }))}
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

/** Adds a label, or changes the one it is given. */
function LabelForm({ label, colour, onDone }: { label?: LabelRow; colour: string; onDone: () => void }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const send = useSend();
  // What the form was opened on, so that a colleague's change in between is noticed.
  const [revision] = useState(label?.revision);
  const [name, setName] = useState(label?.name ?? '');
  const [chosen, setChosen] = useState(colour);
  const colours = useId();
  return (
    <form
      className="stack line-field"
      onSubmit={(event) =>
        submit(event, async () => {
          const given = { name, colour: chosen };
          await send(
            label ? { action: 'change', id: label.id, revision, ...given } : { action: 'create', ...given },
          );
          onDone();
        })
      }
    >
      <div className="label-form">
        <label>
          {t.name}
          <input
            required
            maxLength={60}
            dir="auto"
            autoFocus
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="colour">
          {t.labelColour}
          <input
            type="color"
            list={colours}
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
          />
        </label>
        <datalist id={colours}>
          {labelColours.map((one) => (
            <option key={one} value={one} />
          ))}
        </datalist>
      </div>
      <div className="fields">
        {(['light', 'dark'] as const).map((scheme) => (
          <figure
            className="look"
            key={scheme}
            style={{ colorScheme: scheme, ...pageOf[scheme] } as CSSProperties}
          >
            <figcaption className="small">{scheme === 'light' ? t.lightPreview : t.darkPreview}</figcaption>
            <div>
              <LabelChip name={name.trim() || t.name} colour={chosen} />
            </div>
          </figure>
        ))}
      </div>
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.labelSave}
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
