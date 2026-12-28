'use client';

import { useMemo, useState, type ChangeEvent, type ReactNode } from 'react';
import type { TableIssue } from '../../src/csv';
import {
  categories,
  countries,
  groupMarkets,
  marketName,
  type CountedCategory,
} from '../../src/charges/markets';
import type { en } from '../language';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
import { Prompt } from './prompt';
import { joinMoney, useFormats, useWorkspace } from './session';

const millionths = 1_000_000;

/** Countries, kinds, months and amounts in words, the same on both screens about message costs. */
export function useChargeWords() {
  const t = useText();
  const { locale } = usePreferences();
  return useMemo(() => {
    const amount = (micros: number, currency: string, digits?: number) =>
      joinMoney(
        new Intl.NumberFormat(locale, {
          style: 'currency',
          currency,
          maximumFractionDigits: digits,
        }).formatToParts(micros / millionths),
        locale,
      );
    const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return {
      market: (code: string) => marketName(code, locale),
      kind: (category: CountedCategory) => t[`kind_${category}`],
      month: (value: string) => month.format(new Date(`${value}-01T00:00:00Z`)),
      /** One message can cost less than the smallest coin, so its price keeps all its digits. */
      each: (micros: number, currency: string) => amount(micros, currency, 6),
      total: (micros: number, currency: string) =>
        amount(micros, currency, micros > 0 && micros < 10_000 ? 6 : undefined),
    };
  }, [t, locale]);
}

/** On Today, while the costs of WhatsApp are close to their limit or have reached it. */
export function CostPrompt() {
  const t = useText();
  const { spending } = useWorkspace().snapshot;
  if (!spending?.level) return null;
  return (
    <Prompt
      href="/settings/costs"
      icon="coins"
      title={spending.level === 2 ? t.spendingFull : t.spendingNear}
    >
      <span>{spending.level === 2 ? t.spendingFullHelp : t.spendingNearHelp}</span>
    </Prompt>
  );
}

/** On Today, while the bill of last month still has to be compared. */
export function InvoicePrompt() {
  const t = useText();
  const { spending } = useWorkspace().snapshot;
  if (!spending?.invoice) return null;
  return (
    <Prompt href={`/settings/invoices?month=${spending.invoice}`} icon="card" title={t.spendingInvoice}>
      <span>{t.spendingInvoiceHelp}</span>
    </Prompt>
  );
}

export function MonthChoice({
  value,
  months,
  onChange,
}: {
  value: string;
  months: string[];
  onChange: (month: string) => void;
}) {
  const t = useText();
  const { month } = useChargeWords();
  return (
    <label className="with-filter">
      <Icon name="calendar" size={20} />
      <span className="sr-only">{t.costsMonth}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {months.map((one) => (
          <option key={one} value={one}>
            {month(one)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Every country and group a price can be about, in the order of the reader's own alphabet. */
export function useMarketOptions() {
  const t = useText();
  const { locale } = usePreferences();
  return useMemo(() => {
    const named = countries()
      .map((code) => ({ code, name: marketName(code, locale) }))
      .sort((a, b) => a.name.localeCompare(b.name, locale));
    return (
      <>
        <optgroup label={t.pricesGroups}>
          {groupMarkets.map((code) => (
            <option key={code} value={code}>
              {marketName(code, locale)}
            </option>
          ))}
        </optgroup>
        <optgroup label={t.pricesCountries}>
          {named.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </optgroup>
      </>
    );
  }, [t, locale]);
}

export function KindOptions() {
  const { kind } = useChargeWords();
  return categories.map((category) => (
    <option key={category} value={category}>
      {kind(category)}
    </option>
  ));
}

type Label = keyof typeof en;
const tableWords: Record<TableIssue<string>['code'], Label> = {
  malformed: 'csvMalformed',
  headers: 'csvHeaders',
  mapping: 'csvMapping',
  empty: 'csvEmpty',
  limit: 'csvLimit',
};
type Sheet<Field extends string> = {
  status: 'invalid' | 'ready' | 'saved';
  columns: string[];
  mapping?: Partial<Record<Field, string>>;
  issues: { record?: number; field?: Field; code: string }[];
};
const largest = 262_144;

/** Reads a sheet, lets a person match its columns, shows what was read, and saves it only when they say so. */
export function SheetUpload<Field extends string, Result extends Sheet<Field>>({
  path,
  fields,
  optional,
  words,
  format,
  about,
  children,
  shown,
  saveLabel,
  onSaved,
}: {
  path: string;
  fields: (readonly [Field, string])[];
  optional: readonly Field[];
  /** The problems only this kind of sheet has. */
  words: Record<string, Label>;
  format: string;
  /** What else the server needs to know, from the fields beside the file. */
  about: (fields: FormData) => object;
  children?: ReactNode;
  shown: (result: Result) => ReactNode;
  saveLabel: string;
  /** Returns the sentence that says what happened. */
  onSaved: (result: Result) => string;
}) {
  const t = useText();
  const { active, busy, run, post } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [csv, setCsv] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Partial<Record<Field, string>>>({});
  const [checked, setChecked] = useState<{ result: Result; body: object }>();
  const [status, setStatus] = useState('');
  const complete = fields.every(([field]) => optional.includes(field) || mapping[field]);

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setCsv('');
    setColumns([]);
    setMapping({});
    setStatus('');
    if (!file) return;
    if (!file.size || file.size > largest) return setStatus(t.sheetBadFile);
    try {
      setCsv(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
    } catch {
      setStatus(t.sheetBadFile);
    }
  }
  const send = (body: object, save: boolean) => {
    setStatus('');
    void run(async () => {
      const result: Result = await post(path, { ...body, save });
      if (result.status === 'saved') {
        setChecked(undefined);
        setStatus(onSaved(result));
        return;
      }
      setColumns(result.columns);
      if (result.mapping) setMapping(result.mapping);
      setChecked({ result, body });
    });
  };
  const problem = ({ record, field, code }: Result['issues'][number]) =>
    [
      record && fill(t.csvRow, { row: count(record) }),
      field && fields.find(([name]) => name === field)?.[1],
      t[words[code] ?? tableWords[code as keyof typeof tableWords] ?? 'csvValue'],
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <div className="stack">
      <form
        className="stack"
        // What was checked no longer holds once anything here changes.
        onChange={() => setChecked(undefined)}
        onSubmit={(event) => {
          event.preventDefault();
          const body = { action: 'upload', csv, ...about(new FormData(event.currentTarget)) };
          send(columns.length && complete ? { ...body, mapping } : body, false);
        }}
      >
        <label>
          {t.spendFile}
          <input
            type="file"
            accept=".csv,text/csv"
            required
            disabled={busy}
            onChange={(event) => void read(event)}
          />
          <span className="hint">{format}</span>
        </label>
        {children}
        {columns.length > 0 && (
          <fieldset disabled={busy} className="stack">
            <legend>{t.spendMatch}</legend>
            <div className="fields">
              {fields.map(([field, label]) => (
                <label key={field}>
                  {label}
                  <select
                    value={mapping[field] ?? ''}
                    onChange={(event) => setMapping({ ...mapping, [field]: event.target.value || undefined })}
                  >
                    <option value="">{optional.includes(field) ? t.spendNoColumn : t.spendChoose}</option>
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
          <button className="quiet" disabled={busy || !csv || (columns.length > 0 && !complete)}>
            <Icon name="eye" size={20} />
            {t.spendCheck}
          </button>
        </div>
      </form>
      {checked?.result.status === 'invalid' && (
        <div role="status" className="stack tight">
          <p>{t.spendIssues}</p>
          <ul className="method">
            {checked.result.issues.map((issue, index) => (
              <li key={index}>{problem(issue)}</li>
            ))}
          </ul>
        </div>
      )}
      {checked?.result.status === 'ready' && (
        <>
          {shown(checked.result)}
          <div>
            <button className="primary" disabled={busy} onClick={() => send(checked.body, true)}>
              {saveLabel}
            </button>
          </div>
        </>
      )}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
