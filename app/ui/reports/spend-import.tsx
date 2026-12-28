'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { SpendField, SpendIssue, SpendPreview } from '../../../src/reports/spend';
import type { en } from '../../language';
import { zoneName } from '../clock';
import { Icon } from '../icons';
import { NumberTable } from '../number-table';
import { fill, usePreferences, useText } from '../preferences';
import { Save } from '../save';
import { useFormats, useWorkspace } from '../session';
import { useDays, useFamily } from './frame';

type Label = keyof typeof en;
const fields: [SpendField, Label][] = [
  ['source', 'spendSource'],
  ['campaign', 'spendCampaign'],
  ['date', 'spendDate'],
  ['amount', 'spendAmount'],
  ['currency', 'spendCurrency'],
  ['id', 'spendId'],
  ['adset', 'costSet'],
  ['adset_id', 'spendSetId'],
  ['ad', 'costAd'],
  ['ad_id', 'spendAdId'],
  ['conversations', 'spendConversations'],
  ['purchases', 'spendPurchases'],
  ['purchase_value', 'spendValue'],
];
const required = ['source', 'campaign', 'date', 'amount'];
const issueLabels: Record<SpendIssue['code'], Label> = {
  malformed: 'csvMalformed',
  headers: 'csvHeaders',
  mapping: 'csvMapping',
  empty: 'csvEmpty',
  limit: 'csvLimit',
  formula: 'csvFormula',
  value: 'csvValue',
  duplicate: 'csvDuplicate',
  levels: 'csvLevels',
};
const largest = 393_216;
type Mapping = Partial<Record<SpendField, string>>;

export function SpendImport({
  onImported,
  opening,
}: {
  onImported: () => void;
  /** How often another place on the page asked for this form. */
  opening: number;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run, post } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const day = useDays();
  const family = useFamily();
  const [csv, setCsv] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Mapping>({});
  const [preview, setPreview] = useState<SpendPreview>();
  const [covers, setCovers] = useState<SpendPreview['covers']>();
  const [status, setStatus] = useState('');
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!opening || !box.current) return;
    box.current.open = true;
    box.current.querySelector<HTMLInputElement>('input[type=file]')?.focus();
  }, [opening]);
  const step = preview?.status === 'ready' ? 2 : columns.length > 0 ? 1 : 0;
  const complete = fields.every(([field]) => !required.includes(field) || mapping[field]);

  const { conversations, purchases, purchase_value: worth } = preview?.mapping ?? {};
  const { adset, adset_id: setId, ad, ad_id: adId } = preview?.mapping ?? {};
  const split = !!(adset || setId || ad || adId);
  const claims = !!(conversations || purchases || worth);

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setCsv('');
    setColumns([]);
    setMapping({});
    setPreview(undefined);
    setStatus('');
    if (!file) return;
    if (!file.size || file.size > largest) return setStatus(t.spendBadFile);
    try {
      setCsv(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
    } catch {
      setStatus(t.spendBadFile);
    }
  }

  function send(action: 'preview' | 'commit') {
    setStatus('');
    void run(async () => {
      const result: SpendPreview | { status: 'committed'; changed: number } = await post('/api/spend', {
        action,
        csv,
        mapping: complete ? mapping : undefined,
        ...(action === 'commit' && { revision: preview?.revision, covers }),
      });
      if (result.status === 'committed') {
        setPreview(undefined);
        setStatus(result.changed ? fill(t.spendDone, { count: count(result.changed) }) : t.spendSame);
        onImported();
        return;
      }
      setColumns(result.columns);
      if (result.mapping) setMapping(result.mapping);
      setPreview(result);
      setCovers(result.covers);
    }).then((worked) => {
      // A refused import was checked against costs that have since changed.
      if (!worked && action === 'commit') setPreview(undefined);
    });
  }

  const problem = ({ record, field, code }: SpendIssue) =>
    [
      record && fill(t.csvRow, { row: count(record) }),
      field && t[fields.find(([name]) => name === field)![1]],
      t[issueLabels[code]],
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <details className="spend-import panel" ref={box}>
      <summary>
        <Icon name="plus" size={20} />
        {t.spendTitle}
      </summary>
      <div className="stack">
        <ol className="import-steps">
          {[t.repStepFile, t.repStepColumns, t.repStepSave].map((name, index) => (
            <li key={name} aria-current={step === index ? 'step' : undefined}>
              {step > index ? <Icon name="check" size={18} /> : <span>{count(index + 1)}</span>}
              {name}
            </li>
          ))}
        </ol>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            send('preview');
          }}
        >
          <p className="muted">{t.spendHelp}</p>
          <label>
            {t.spendFile}
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(event) => void read(event)}
            />
            <span className="hint">{t.spendFormat}</span>
          </label>
          {columns.length > 0 && (
            <fieldset disabled={busy} className="stack">
              <legend className="sr-only">{t.spendMatch}</legend>
              <div className="fields">
                {fields.map(([field, label]) => (
                  <label key={field}>
                    {t[label]}
                    <select
                      value={mapping[field] ?? ''}
                      onChange={(event) => {
                        setMapping({ ...mapping, [field]: event.target.value || undefined });
                        setPreview(undefined);
                      }}
                    >
                      <option value="">{required.includes(field) ? t.spendChoose : t.spendNoColumn}</option>
                      {columns.map((column) => (
                        <option key={column} value={column}>
                          {column}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div>
            <Save className="quiet" disabled={!csv || (columns.length > 0 && !complete)}>
              {t.spendCheck}
            </Save>
          </div>
        </form>
        {preview?.status === 'invalid' && (
          <div role="status" className="stack tight">
            <p>{t.spendIssues}</p>
            <ul className="method">
              {preview.issues.map((issue, index) => (
                <li key={index}>{problem(issue)}</li>
              ))}
            </ul>
          </div>
        )}
        {preview?.status === 'ready' && (
          <>
            <div role="status" className="stack tight">
              <p>
                {fill(t.spendCounts, {
                  add: count(preview.counts.add),
                  update: count(preview.counts.update),
                  same: count(preview.counts.unchanged),
                })}
              </p>
              <p>
                {fill(t.spendTotal, {
                  totals: preview.totals.map(({ currency, amount }) => money(amount, currency)).join(' + '),
                })}
              </p>
              {preview.connected > 0 && <p>{fill(t.spendConnected, { count: count(preview.connected) })}</p>}
              {preview.replaced > 0 && <p>{fill(t.spendReplaced, { count: count(preview.replaced) })}</p>}
            </div>
            <NumberTable role="group" aria-label={t.spendRows}>
              <table>
                <caption>{t.spendRows}</caption>
                <thead>
                  <tr>
                    {[
                      t.spendSource,
                      t.spendCampaign,
                      ...(split ? [t.costSet, t.costAd] : []),
                      t.spendDate,
                      t.spendAmount,
                      ...(claims ? [t.spendConversations, t.spendPurchases, t.spendValue] : []),
                    ].map((heading) => (
                      <th scope="col" key={heading}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr
                      key={[
                        row.source,
                        row.campaign,
                        row.adset_id ?? row.adset,
                        row.ad_id ?? row.ad,
                        row.date,
                        row.currency,
                      ].join(' ')}
                    >
                      <td>
                        <bdi>{family(row.source)}</bdi>
                      </td>
                      <td>
                        <bdi>{row.campaign}</bdi>
                      </td>
                      {split && (
                        <>
                          <td>
                            <bdi>{row.adset ?? row.adset_id}</bdi>
                          </td>
                          <td>
                            <bdi>{row.ad ?? row.ad_id}</bdi>
                          </td>
                        </>
                      )}
                      <td>{day(row.date)}</td>
                      <td>
                        <bdi>{money(row.amount, row.currency)}</bdi>
                      </td>
                      {claims && (
                        <>
                          <td>{row.conversations !== null && count(row.conversations)}</td>
                          <td>{row.purchases !== null && count(row.purchases)}</td>
                          <td>
                            {row.purchase_value !== null && (
                              <bdi>{money(row.purchase_value, row.currency)}</bdi>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </NumberTable>
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                send('commit');
              }}
            >
              {covers && (
                <fieldset disabled={busy} className="stack tight">
                  <legend>{t.spendCovers}</legend>
                  <div className="fields">
                    {(['from', 'through'] as const).map((end) => (
                      <label key={end}>
                        {t[end === 'from' ? 'spendFirstDay' : 'spendLastDay']}
                        <input
                          type="date"
                          required
                          min={end === 'from' ? '2000-01-01' : preview.covers?.through}
                          max={end === 'from' ? preview.covers?.from : undefined}
                          value={covers[end]}
                          onChange={(event) => setCovers({ ...covers, [end]: event.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                  <p className="hint">
                    {fill(t.spendCoversHelp, { zone: zoneName(active.time_zone, locale) })}
                  </p>
                </fieldset>
              )}
              <div>
                <Save>{t.spendCommit}</Save>
              </div>
            </form>
          </>
        )}
        {status && (
          <p role="status" className="noted">
            <Icon name={status === t.spendBadFile ? 'alert' : 'check'} size={20} />
            {status}
          </p>
        )}
      </div>
    </details>
  );
}
