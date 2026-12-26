'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CustomerPreview, ImportIssue } from '../../src/customer-import';
import type { en } from '../language';
import { NumberTable } from './number-table';
import { fill, useText } from './preferences';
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
  const [seen, setSeen] = useState<CustomerPreview>();
  const [changed, setChanged] = useState<number>();
  const read = (file: File | undefined) => {
    setCsv('');
    setSeen(undefined);
    setChanged(undefined);
    if (!file) return;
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
  return (
    <section className="section" aria-labelledby="customer-import">
      <h2 id="customer-import">{t.importTitle}</h2>
      <p>{t.importHelp}</p>
      <p>
        <Link href="/downloads">{t.importStart}</Link>
      </p>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          setChanged(undefined);
          void run(async () => setSeen(await post(path, { action: 'preview', csv })));
        }}
      >
        <label>
          {t.importChoose}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(event) => read(event.currentTarget.files?.[0])}
          />
        </label>
        <div>
          <button className="quiet" disabled={busy || !csv}>
            {t.importCheck}
          </button>
        </div>
      </form>
      {seen && seen.ignored.length > 0 && (
        <p className="small">{fill(t.importIgnored, { names: seen.ignored.join(' · ') })}</p>
      )}
      {seen?.status === 'invalid' && (
        <div role="alert" className="stack tight">
          <p>{t.importRefused}</p>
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
      {seen?.status === 'ready' && seen.labels.length > 0 && (
        <p>{fill(t.importLabels, { names: seen.labels.join(' · ') })}</p>
      )}
      {seen?.status === 'ready' && seen.rows.length === 0 && <p role="status">{t.importSame}</p>}
      {seen?.status === 'ready' && seen.rows.length > 0 && (
        <>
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
          <div>
            <button className="primary" disabled={busy} onClick={() => save(seen.revision)}>
              {t.importSave}
            </button>
          </div>
        </>
      )}
      {changed !== undefined && <p role="status">{fill(t.importDone, { count: count(changed) })}</p>}
    </section>
  );
}
