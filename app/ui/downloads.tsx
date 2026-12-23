'use client';

import { useState } from 'react';
import type { ExportKind, ExportRow, Exports } from '../../src/exports';
import type { en } from '../language';
import { localOf } from './clock';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useDays } from './reports/frame';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const labels: Record<ExportRow['kind'], [name: keyof typeof en, help: keyof typeof en]> = {
  sales: ['fileSales', 'fileSalesHelp'],
  customers: ['fileCustomers', 'fileCustomersHelp'],
  staff: ['fileStaff', 'fileStaffHelp'],
  business: ['repWhole', 'repWhole'],
};

export function Downloads() {
  const t = useText();
  const { active } = useWorkspace();
  const { value, error, retry } = useRecord<Exports>('/api/exports');
  return (
    <Page title={t.filesTitle} note={t.filesHelp}>
      {error && (
        <div role="alert" className="row">
          <p>{error === 'missing' && active.role !== 'owner' ? t.denied : t.filesError}</p>
          {error === 'failed' && (
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          )}
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <Prepare exports={value} onChange={retry} />
          <section className="section" aria-label={t.filesTitle}>
            {value.rows.length ? (
              <ul className="lines">
                {value.rows.map((row) => (
                  <File key={row.id} row={row} onChange={retry} />
                ))}
              </ul>
            ) : (
              <p className="muted">{t.filesNone}</p>
            )}
          </section>
        </>
      )}
    </Page>
  );
}

function Prepare({ exports: { kinds, fullContacts }, onChange }: { exports: Exports; onChange: () => void }) {
  const t = useText();
  const { active, busy, submit, post } = useWorkspace();
  const [kind, setKind] = useState<ExportKind>(kinds[0]);
  const today = localOf(Date.now(), active.time_zone).slice(0, 10);
  const month = new Date(Date.parse(today) - 29 * 86_400_000).toISOString().slice(0, 10);
  const everyone = kind === 'customers';
  return (
    <form
      className="section"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          const [from, through] = [String(fields.get('from')), String(fields.get('through'))];
          if (
            !!from !== !!through ||
            from > through ||
            Date.parse(through) - Date.parse(from) >= 366 * 86_400_000
          )
            throw new Error('repPeriodError');
          await post('/api/exports', {
            action: 'request',
            kind,
            filters: { grain: 'week', ...(from && { from, through }) },
            fullContacts: !!fields.get('full'),
          });
          onChange();
        })
      }
    >
      <h2>{t.filesMake}</h2>
      {kinds.length > 1 && (
        <fieldset className="choices">
          <legend className="sr-only">{t.filesMake}</legend>
          {kinds.map((name) => (
            <label key={name} className="choice">
              <input
                type="radio"
                name="kind"
                value={name}
                checked={kind === name}
                onChange={() => setKind(name)}
              />
              <span>
                <strong>{t[labels[name][0]]}</strong>
                <span className="hint">{t[labels[name][1]]}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="fields" key={kind}>
        <label>
          {t.repFrom}
          <input name="from" type="date" required={!everyone} defaultValue={everyone ? '' : month} />
        </label>
        <label>
          {t.repThrough}
          <input name="through" type="date" required={!everyone} defaultValue={everyone ? '' : today} />
        </label>
      </div>
      {everyone && fullContacts && (
        <label className="toggle">
          <input type="checkbox" name="full" />
          <span className="stack tight">
            {t.fileFull}
            <span className="hint">{t.fileFullHelp}</span>
          </span>
        </label>
      )}
      <div>
        <button className="primary" disabled={busy}>
          {t.filePrepare}
        </button>
      </div>
    </form>
  );
}

function File({ row, onChange }: { row: ExportRow; onChange: () => void }) {
  const t = useText();
  const { active, busy, run, post } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const day = useDays();
  const { from, through } = row.filters;
  const name = [
    t[labels[row.kind][0]],
    row.kind === 'business' &&
      (row.part === 1 ? t.fileRecords : fill(t.filePart, { part: String(row.part - 1) })),
    from && through && fill(t.repSpan, { from: day(from), through: day(through) }),
  ]
    .filter(Boolean)
    .join(' · ');
  const state =
    row.state === 'ready' && row.expires_at
      ? fill(t.fileReady, { time: date(row.expires_at) })
      : row.state === 'waiting'
        ? t.fileWaiting
        : row.state === 'failed'
          ? t.fileFailed
          : t.fileGone;
  const download = () =>
    run(async () => {
      const response = await fetch(`/api/exports/${row.id}`, {
        method: 'POST',
        headers: { 'x-workspace': active.id },
      });
      if (!response.ok) throw new Error((await response.json()).error);
      const address = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = address;
      link.download =
        response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? `${row.kind}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(address), 1000);
    });
  return (
    <li className="line line-wraps">
      <span className="stack tight">
        <strong className={row.state === 'gone' ? 'muted' : undefined}>{name}</strong>
        <span className="small muted">
          <span className={row.state === 'failed' ? 'is-late' : undefined}>{state}</span>
          {row.rows !== null && ` · ${fill(t.fileRows, { count: count(row.rows) })}`}
          {!row.mine && ` · ${fill(t.fileBy, { name: row.by })}`}
        </span>
      </span>
      {row.state === 'ready' && (
        <div className="row">
          <button
            className="quiet"
            disabled={busy}
            aria-label={`${t.fileDownload}: ${name}`}
            onClick={() => void download()}
          >
            {t.fileDownload}
          </button>
          <button
            className="text"
            disabled={busy}
            aria-label={`${t.fileDiscard}: ${name}`}
            onClick={() =>
              void run(async () => {
                await post('/api/exports', { action: 'discard', export: row.id });
                onChange();
              })
            }
          >
            {t.fileDiscard}
          </button>
        </div>
      )}
    </li>
  );
}
