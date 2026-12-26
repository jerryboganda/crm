'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { ExportKind, ExportRow, Exports } from '../../src/exports';
import type { Format } from '../../src/reports/files';
import type { Measure } from '../../src/reports/records';
import { measureLabels } from '../../src/reports/words';
import type { en } from '../language';
import { useChargeWords } from './charges';
import { localOf } from './clock';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { useDays, useFilterLists } from './reports/frame';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
const labels: Record<ExportRow['kind'], Label> = {
  sales: 'fileSales',
  customers: 'fileCustomers',
  staff: 'fileStaff',
  business: 'repWhole',
  overview: 'overview',
  campaigns: 'repCampaigns',
  stalled: 'repStalledTitle',
  losses: 'repLosses',
  records: 'overview',
  deals: 'offers',
  targets: 'targetsTitle',
  attendance: 'shiftTeamTitle',
  costs: 'costsTitle',
  results: 'resTitle',
  summary: 'resPerson',
  saved: 'resSaved',
};
const helps: Record<ExportKind, Label> = {
  sales: 'fileSalesHelp',
  customers: 'fileCustomersHelp',
  staff: 'fileStaffHelp',
};
export const formats: { format: Format; label: Label; help: Label }[] = [
  { format: 'xlsx', label: 'fileExcel', help: 'fileExcelHelp' },
  { format: 'page', label: 'filePage', help: 'filePageHelp' },
  { format: 'csv', label: 'fileCsv', help: 'fileCsvHelp' },
];
const failures: Record<NonNullable<ExportRow['failure']>, Label> = {
  tooLarge: 'fileTooMany',
  tooLong: 'fileTooLong',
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
  const { locale } = usePreferences();
  const leads = active.role === 'owner' || active.role === 'manager';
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
            filters: {
              grain: 'week',
              ...(from && { from, through }),
              ...Object.fromEntries(
                narrowing.flatMap((name) => (fields.get(name) ? [[name, String(fields.get(name))]] : [])),
              ),
            },
            fullContacts: !!fields.get('full'),
            format: fields.get('format'),
            locale,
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
                <strong>{t[labels[name]]}</strong>
                <span className="hint">{t[helps[name]]}</span>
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
        <label>
          {t.fileFormat}
          <select name="format" defaultValue="csv">
            {formats.map(({ format, label }) => (
              <option key={format} value={format}>
                {t[label]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {leads && <NarrowFile key={`${kind} filters`} names={everyone ? ['channel', 'team'] : narrowing} />}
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

const narrowing = ['channel', 'team', 'staff', 'product', 'source', 'campaign'] as const;
/** The same filters as on the reports, each only where the file can follow it. */
function NarrowFile({ names }: { names: readonly (typeof narrowing)[number][] }) {
  const t = useText();
  const lists = useFilterLists().filter(({ name, options }) => names.includes(name) && options.length);
  return (
    <details>
      <summary>{t.repMore}</summary>
      <div className="fields">
        {lists.map(({ name, label, all, options }) => (
          <label key={name}>
            {t[label]}
            <select name={name} defaultValue="">
              <option value="">{t[all]}</option>
              {options.map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </details>
  );
}

/** Saves the file on this device. */
async function save(workspace: string, row: ExportRow) {
  const response = await fetch(`/api/exports/${row.id}`, {
    method: 'POST',
    headers: { 'x-workspace': workspace },
  });
  if (!response.ok) throw new Error((await response.json()).error);
  const address = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = address;
  link.download =
    response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? `${row.kind}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(address), 1000);
}

export function File({ row, onChange }: { row: ExportRow; onChange: () => void }) {
  const t = useText();
  const { active, busy, run, post } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const day = useDays();
  const { month } = useChargeWords();
  const { from, through, measure } = row.filters;
  const written = formats.find(({ format }) => format === row.format);
  const name = [
    row.kind === 'records' && measure ? t[measureLabels[measure as Measure]] : t[labels[row.kind]],
    row.kind === 'business' &&
      (row.part === 1 ? t.fileRecords : fill(t.filePart, { part: String(row.part - 1) })),
    from && through && fill(t.repSpan, { from: day(from), through: day(through) }),
    row.kind !== 'targets' && row.filters.day && day(row.filters.day),
    row.filters.month && month(row.filters.month),
    row.kind !== 'business' && row.format !== 'csv' && written && t[written.label],
  ]
    .filter(Boolean)
    .join(' · ');
  const state =
    row.state === 'ready' && row.expires_at
      ? fill(t.fileReady, { time: date(row.expires_at) })
      : row.state === 'waiting'
        ? t.fileWaiting
        : row.state === 'failed'
          ? t[row.failure ? failures[row.failure] : 'fileFailed']
          : t.fileGone;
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
          {row.format === 'page' ? (
            <Link className="line-link" href={`/downloads/${row.id}`} aria-label={`${t.fileOpen}: ${name}`}>
              {t.fileOpen}
            </Link>
          ) : (
            <button
              className="quiet"
              disabled={busy}
              aria-label={`${t.fileDownload}: ${name}`}
              onClick={() => void run(() => save(active.id, row))}
            >
              {t.fileDownload}
            </button>
          )}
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
