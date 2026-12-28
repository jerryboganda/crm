'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { ExportKind, ExportRow, Exports } from '../../src/exports';
import type { Format } from '../../src/reports/files';
import type { Measure } from '../../src/reports/records';
import { measureLabels } from '../../src/reports/words';
import type { en } from '../language';
import { useChargeWords } from './charges';
import { dayPlus, localOf } from './clock';
import { useRecord } from './data';
import { Empty } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { fill, usePreferences, useText } from './preferences';
import { useDays, useFilterLists } from './reports/frame';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { Segmented, State, Tick } from './toolbar';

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
const kindsOf: Record<ExportKind, { help: Label; icon: IconName }> = {
  sales: { help: 'fileSalesHelp', icon: 'tag' },
  customers: { help: 'fileCustomersHelp', icon: 'user' },
  staff: { help: 'fileStaffHelp', icon: 'users' },
};
export const formats: { format: Format; label: Label; help: Label; icon: IconName }[] = [
  { format: 'xlsx', label: 'fileExcel', help: 'fileExcelHelp', icon: 'file' },
  { format: 'page', label: 'filePage', help: 'filePageHelp', icon: 'print' },
  { format: 'csv', label: 'fileCsv', help: 'fileCsvHelp', icon: 'code' },
];
const failures: Record<NonNullable<ExportRow['failure']>, Label> = {
  tooLarge: 'fileTooMany',
  tooLong: 'fileTooLong',
};

export function Downloads() {
  const t = useText();
  const { active } = useWorkspace();
  const { value, error, retry } = useRecord<Exports>('/api/exports');
  const leads = active.role === 'owner' || active.role === 'manager';
  return (
    <Page
      title={t.filesTitle}
      note={t.filesHelp}
      back={leads ? { href: '/overview', label: t.recBack } : { href: '/sales', label: t.backToSales }}
    >
      {error === 'missing' && active.role !== 'owner' ? (
        <Empty icon="lock" title={t.denied} />
      ) : (
        error && <LoadFault label={t.filesError} onRetry={retry} />
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <div className={`files ${value.rows.some(({ state }) => state === 'ready') ? 'has-ready' : ''}`}>
          <Prepare exports={value} onChange={retry} />
          <section className="panel stack" aria-label={t.filesTitle}>
            <h2>{t.filesYours}</h2>
            {value.rows.length ? (
              <ul className="lines">
                {value.rows.map((row) => (
                  <File key={row.id} row={row} onChange={retry} />
                ))}
              </ul>
            ) : (
              <Empty icon="download" title={t.filesNone} />
            )}
          </section>
        </div>
      )}
    </Page>
  );
}

const lengths = [
  ['7', 'rep7'],
  ['30', 'rep30'],
  ['90', 'rep90'],
] as const;

function Prepare({ exports: { kinds, fullContacts }, onChange }: { exports: Exports; onChange: () => void }) {
  const t = useText();
  const { active, submit, post } = useWorkspace();
  const [kind, setKind] = useState<ExportKind>(kinds[0]);
  const today = localOf(Date.now(), active.time_zone).slice(0, 10);
  const everyone = kind === 'customers';
  const usual = (name: ExportKind) =>
    name === 'customers' ? { from: '', through: '' } : { from: dayPlus(today, -29), through: today };
  const [dates, setDates] = useState(() => usual(kinds[0]));
  const [format, setFormat] = useState<Format>('xlsx');
  const { locale } = usePreferences();
  const leads = active.role === 'owner' || active.role === 'manager';
  return (
    <form
      className="panel stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          const { from, through } = dates;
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
            format,
            locale,
          });
          onChange();
        })
      }
    >
      <h2>{t.filesNew}</h2>
      {kinds.length > 1 && (
        <fieldset className="file-kinds">
          <legend className="sr-only">{t.filesMake}</legend>
          {kinds.map((name) => (
            <label key={name} className="choice">
              <input
                type="radio"
                name="kind"
                value={name}
                checked={kind === name}
                onChange={() => {
                  setKind(name);
                  setDates(usual(name));
                }}
              />
              <span>
                <strong>{t[labels[name]]}</strong>
                <span className="hint">{t[kindsOf[name].help]}</span>
              </span>
              <Icon name={kindsOf[name].icon} size={20} />
            </label>
          ))}
        </fieldset>
      )}
      <Segmented
        label={t.repPeriod}
        value={
          dates.through === today
            ? lengths.find(([days]) => dayPlus(today, 1 - Number(days)) === dates.from)?.[0]
            : undefined
        }
        options={lengths.map(([days, label]) => ({ value: days, label: t[label] }))}
        onChange={(days) => setDates({ from: dayPlus(today, 1 - Number(days)), through: today })}
      />
      <div className="fields">
        {(
          [
            ['from', t.repFrom],
            ['through', t.repThrough],
          ] as const
        ).map(([name, label]) => (
          <label key={name}>
            {label}
            <input
              name={name}
              type="date"
              required={!everyone}
              value={dates[name]}
              onChange={(event) => setDates({ ...dates, [name]: event.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="stack tight">
        <span className="label" aria-hidden="true">
          {t.fileFormat}
        </span>
        <Segmented
          label={t.fileFormat}
          value={format}
          options={formats.map((one) => ({ value: one.format, label: t[one.label] }))}
          onChange={setFormat}
        />
        <p className="hint">{t[formats.find((one) => one.format === format)!.help]}</p>
      </div>
      {leads && <NarrowFile key={`${kind} filters`} names={everyone ? ['channel', 'team'] : narrowing} />}
      {everyone && fullContacts && (
        <label className="toggle is-switch">
          <input type="checkbox" name="full" />
          <span className="stack tight">
            {t.fileFull}
            <span className="hint">{t.fileFullHelp}</span>
          </span>
        </label>
      )}
      <div>
        <Save>{t.filePrepare}</Save>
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
    <Fold label={t.repMore} icon="filter">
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
    </Fold>
  );
}

const tones = { ready: 'good', waiting: 'wait', failed: 'bad', gone: 'off' } as const;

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

export function File({
  row,
  onChange,
  lead,
}: {
  row: ExportRow;
  onChange: () => void;
  /** The one file somebody just asked for, whose button is the next thing to press. */
  lead?: boolean;
}) {
  const t = useText();
  const { active, busy, run, post } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const day = useDays();
  const { month } = useChargeWords();
  // A file that becomes ready in front of the reader says so once.
  const waited = useRef(false);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (row.state === 'waiting') waited.current = true;
    else if (row.state === 'ready' && waited.current) setArrived(true);
  }, [row.state]);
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
    <li className="line file-row">
      {arrived ? <Tick size={24} /> : <Icon name={written?.icon ?? 'file'} />}
      <span className="stack tight">
        <strong className={row.state === 'gone' ? 'muted' : undefined}>{name}</strong>
        <State tone={tones[row.state]}>{state}</State>
        {(row.rows !== null || !row.mine) && (
          <span className="small muted">
            {[
              row.rows !== null && fill(t.fileRows, { count: count(row.rows) }),
              !row.mine && fill(t.fileBy, { name: row.by }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </span>
      {row.state === 'ready' && (
        <div className="row">
          {row.format === 'page' ? (
            <Link
              className={`button ${lead ? 'primary' : 'quiet'}`}
              href={`/downloads/${row.id}`}
              aria-label={`${t.fileOpen}: ${name}`}
            >
              <Icon name="open" size={18} />
              {t.fileOpen}
            </Link>
          ) : (
            <button
              type="button"
              className={lead ? 'primary' : 'quiet'}
              disabled={busy}
              aria-label={`${t.fileDownload}: ${name}`}
              onClick={() => void run(() => save(active.id, row))}
            >
              <Icon name="download" size={18} />
              {t.fileDownload}
            </button>
          )}
          <button
            type="button"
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
