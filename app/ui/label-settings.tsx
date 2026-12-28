'use client';

import { type CSSProperties, useState } from 'react';
import { labelColours, nextColour, pageOf } from '../../src/accent';
import type { LabelRow, Labels } from '../../src/labels';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { LabelChip, labelsPath } from './labels';
import { LoadFault } from './load-fault';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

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
  const add = (
    <button className="primary" autoFocus={adding === false} onClick={() => setAdding(true)}>
      <Icon name="plus" size={20} />
      {t.labelAdd}
    </button>
  );
  return (
    <Page
      title={t.labels}
      note={t.labelsHelp}
      actions={value?.mayEdit && labels.length > 0 && !adding && add}
    >
      {error && <LoadFault label={t.labelsError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          {!value.mayEdit && <p className="muted">{t.leadOnly}</p>}
          {adding && (
            <section className="panel stack" aria-label={t.labelAdd}>
              <h2>{t.labelAdd}</h2>
              <LabelForm
                colour={nextColour(labels.map(({ colour }) => colour))}
                onDone={() => setAdding(false)}
              />
            </section>
          )}
          {labels.length === 0 && !adding && (
            <Empty
              icon="tag"
              title={value.mayEdit ? t.labelsNone : t.labelsNoneStaff}
              action={value.mayEdit && add}
            />
          )}
          {labels.length > 0 && (
            <div className="panel">
              <ul className="lines" aria-label={t.labels}>
                {labels.map((label) => (
                  <Row key={label.id} label={label} mayEdit={value.mayEdit} />
                ))}
              </ul>
            </div>
          )}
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
      <div className="label-line">
        <LabelChip name={name} colour={colour} />
        {used !== null && <p className="small muted">{fill(t.labelUsed, { count: count(used) })}</p>}
      </div>
      {mayEdit && !editing && (
        <div className="row row-tools">
          <button
            className="icon-button"
            title={t.fieldArchive}
            aria-label={fill(t.fieldArchiveNamed, { name })}
            disabled={busy}
            onClick={() => void run(() => send({ action: 'archive', id }))}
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
      {editing && <LabelForm label={label} colour={colour} onDone={() => setEditing(false)} />}
    </li>
  );
}

function Archived({ labels, mayEdit }: { labels: LabelRow[]; mayEdit: boolean }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const send = useSend();
  return (
    <details className="archived">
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

/** Adds a label, or changes the one it is given. */
function LabelForm({ label, colour, onDone }: { label?: LabelRow; colour: string; onDone: () => void }) {
  const t = useText();
  const { active, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSend();
  // What the form was opened on, so that a colleague's change in between is noticed.
  const [revision] = useState(label?.revision);
  const [name, setName] = useState(label?.name ?? '');
  const [chosen, setChosen] = useState(colour);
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
          <input type="color" value={chosen} onChange={(event) => setChosen(event.target.value)} />
        </label>
        <div className="swatches" role="group" aria-label={t.labelSuggested}>
          {labelColours.map((one, at) => (
            <button
              key={one}
              type="button"
              aria-label={fill(t.labelSuggestedOne, { count: count(at + 1) })}
              aria-pressed={one === chosen}
              onClick={() => setChosen(one)}
            >
              <span style={{ background: one }} />
            </button>
          ))}
        </div>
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
        <Save>{t.labelSave}</Save>
        <button type="button" className="quiet" onClick={onDone}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
