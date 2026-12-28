'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { CustomerPreview, ImportIssue } from '../../src/customer-import';
import type { en } from '../language';
import { Icon } from './icons';
import { NumberTable } from './number-table';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

const path = '/api/contacts/import';
const problems: Record<ImportIssue['code'], keyof typeof en> = {
  malformed: 'importMalformed',
  headers: 'importHeaders',
  mapping: 'importHeaders',
  empty: 'importEmpty',
  limit: 'importLimit',
  noKey: 'importNoKey',
  nothing: 'importNothing',
  unknown: 'importUnknown',
  several: 'importSeveral',
  duplicate: 'importDuplicate',
  formula: 'importFormula',
  value: 'importValue',
  label: 'importLabel',
};

/** Shows what a sheet would change before anything is saved. */
export function CustomerImport() {
  const t = useText();
  const { active, busy, run, post, refresh, notify } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [csv, setCsv] = useState('');
  const [file, setFile] = useState('');
  const [over, setOver] = useState(false);
  const [seen, setSeen] = useState<CustomerPreview>();
  const [changed, setChanged] = useState<number>();
  const read = (file: File) => {
    setCsv('');
    setFile(file.name);
    setSeen(undefined);
    setChanged(undefined);
    void run(async () => {
      if (!file.size || file.size > 200_000) throw new Error('importFile');
      const text = new TextDecoder('utf-8', { fatal: true });
      setCsv(
        await file
          .arrayBuffer()
          .then((bytes) => text.decode(bytes))
          .catch(() => {
            throw new Error('importFile');
          }),
      );
    });
  };
  const save = (revision: string) =>
    void run(async () => {
      const done = await post(path, { action: 'commit', csv, revision }).catch((error) => {
        setSeen(undefined);
        throw error;
      });
      setSeen(done.status === 'invalid' ? done : undefined);
      if (done.status === 'invalid') return;
      setChanged(done.changed);
      await refresh();
      notify('saved');
    });
  const step = seen?.status === 'ready' && seen.rows.length ? 3 : csv ? 2 : 1;
  return (
    <section className="section" aria-labelledby="customer-import">
      <h2 id="customer-import">{t.importTitle}</h2>
      <p>{t.importHelp}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setChanged(undefined);
          void run(async () => setSeen(await post(path, { action: 'preview', csv })));
        }}
      >
        <ol className="customer-steps">
          <Step number={1} at={step}>
            <p>
              <Link className="drawn-line" href="/downloads">
                <Icon name="download" size={20} />
                {t.importStart}
              </Link>
            </p>
            <label
              className={`drop ${over ? 'is-over' : ''}`}
              onDragEnter={() => setOver(true)}
              onDragLeave={() => setOver(false)}
              onDrop={() => setOver(false)}
            >
              <Icon name={csv ? 'file' : 'upload'} />
              <strong>{t.importChoose}</strong>
              <span className="small muted">{csv ? <bdi>{file}</bdi> : t.importDrop}</span>
              {/* It lies over the whole place, so the browser itself takes a file that is dropped there. */}
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(event) => {
                  const chosen = event.currentTarget.files?.[0];
                  if (chosen) read(chosen);
                  // The same file, corrected and chosen again, is read again.
                  event.currentTarget.value = '';
                }}
              />
            </label>
          </Step>
          <Step number={2} at={step}>
            <div>
              <button className="quiet" disabled={busy || !csv}>
                <Icon name="eye" size={20} />
                {t.importCheck}
              </button>
            </div>
            {seen?.status === 'invalid' && (
              <div role="alert" className="stack tight import-faults">
                <p className="drawn-line">
                  <Icon name="alert" size={20} />
                  <strong>{t.importRefused}</strong>
                </p>
                <ul className="small">
                  {seen.issues.map((issue, place) => (
                    <li key={place}>
                      {[
                        issue.record && fill(t.importRow, { row: count(issue.record) }),
                        issue.column,
                        t[problems[issue.code]],
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {seen && seen.ignored.length > 0 && (
              <p className="small">{fill(t.importIgnored, { names: seen.ignored.join(' · ') })}</p>
            )}
            {seen?.status === 'ready' && seen.labels.length > 0 && (
              <p>{fill(t.importLabels, { names: seen.labels.join(' · ') })}</p>
            )}
            {seen?.status === 'ready' && seen.rows.length === 0 && <p role="status">{t.importSame}</p>}
            {seen?.status === 'ready' && seen.rows.length > 0 && (
              <NumberTable role="group" aria-label={t.importChanges}>
                <table>
                  <caption>{t.importChanges}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t.name}</th>
                      <th scope="col">{t.importNew}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {seen.rows.map((row) => (
                      <tr key={row.record}>
                        <th scope="row">
                          <bdi>{row.name}</bdi>
                        </th>
                        <td>
                          {row.changes.map(({ column, to }) => (
                            <p key={column}>
                              <bdi className="muted">{column}</bdi>
                              {': '}
                              <bdi>{to}</bdi>
                            </p>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </NumberTable>
            )}
          </Step>
          <Step number={3} at={step}>
            <div>
              <Save
                type="button"
                disabled={step < 3}
                onClick={() => seen?.status === 'ready' && save(seen.revision)}
              >
                {t.importSave}
              </Save>
            </div>
            {changed !== undefined && (
              <p role="status" className="drawn-line">
                <Icon name="check" size={20} />
                {fill(t.importDone, { count: count(changed) })}
              </p>
            )}
          </Step>
        </ol>
      </form>
    </section>
  );
}

/** Its number stands out while it is the one to do, and turns into a tick behind it. */
function Step({ number, at, children }: { number: number; at: number; children: ReactNode }) {
  const { count } = useFormats('UTC');
  return (
    <li className={number === at ? 'is-now' : undefined} aria-current={number === at ? 'step' : undefined}>
      <span className="import-number" aria-hidden="true">
        {number < at ? <Icon name="check" size={18} /> : count(number)}
      </span>
      <div className="stack">{children}</div>
    </li>
  );
}
