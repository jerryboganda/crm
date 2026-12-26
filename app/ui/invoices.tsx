'use client';

import { useState } from 'react';
import type {
  Hints,
  Invoice,
  InvoiceAction,
  InvoiceField,
  InvoiceLine,
  Invoices,
  InvoiceSheet,
} from '../../src/charges/invoices';
import { amountFrom, quantityFrom, type Category } from '../../src/charges/markets';
import { KindOptions, MonthChoice, SheetUpload, useChargeWords, useMarketOptions } from './charges';
import { useChoices } from './choices';
import { CurrencyOptions } from './currency-options';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Save = (action: object) => Promise<void>;

export function ProviderInvoices() {
  const t = useText();
  const { chosen, choose } = useChoices(['month']);
  const month = /^\d{4}-\d{2}$/.test(chosen.month) ? chosen.month : '';
  const { value, error, retry } = useRecord<Invoices>(`/api/charges/invoices${month && `?month=${month}`}`);
  const { active, post, notify, refresh } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const words = useChargeWords();
  const reload = () => {
    retry();
    // A settled month takes its reminder off Today.
    void refresh();
  };
  const save: Save = async (action) => {
    await post('/api/charges/invoices', action);
    notify('saved');
    reload();
  };
  /** Numbers with messages of this month that stand on no invoice yet. */
  const left = (value?.numbers ?? [])
    .filter(
      ({ id }) =>
        value!.counted.some(({ channel }) => channel === id) &&
        !value!.invoices.some(({ channel }) => !channel || channel === id),
    )
    .map(({ id }) => `\u2068${nameOf(value!.numbers, id)}\u2069`);
  return (
    <Page title={t.invoicesTitle} note={t.invoicesHelp}>
      {error && (
        <div role="alert" className="row">
          <p>{t.invoicesLoadError}</p>
          <button
            className="quiet"
            onClick={error === 'missing' && month ? () => choose({ month: '' }) : retry}
          >
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <section className="section" aria-label={t.costsMonth}>
            <div className="fields">
              <MonthChoice
                value={value.month}
                months={value.months}
                onChange={(next) => choose({ month: next })}
              />
            </div>
            {!value.invoices.length && (
              <p>
                {fill(t.invoiceNone, {
                  month: words.month(value.month),
                  count: count(value.counted.reduce((sum, row) => sum + row.count, 0)),
                })}
              </p>
            )}
            {value.invoices.length > 0 && left.length > 0 && (
              <p>{fill(t.invoiceLeft, { numbers: left.join(' · ') })}</p>
            )}
            {!value.mayEdit && <p className="muted">{t.leadOnly}</p>}
          </section>
          {value.invoices.map((invoice) => (
            <Compared key={invoice.id} invoice={invoice} view={value} save={save} reload={reload} />
          ))}
          {value.mayEdit && (
            <section className="section">
              <details key={`${value.month} ${value.invoices.length}`} open={!value.invoices.length}>
                <summary>{value.invoices.length ? t.invoiceMore : t.invoiceEnter}</summary>
                <Entry view={value} save={save} reload={reload} />
              </details>
            </section>
          )}
        </>
      )}
    </Page>
  );
}

const nameOf = (numbers: Invoices['numbers'], id: string) => {
  const found = numbers.find((number) => number.id === id);
  return found?.name ?? found?.address ?? '';
};

function Compared({
  invoice,
  view,
  save,
  reload,
}: {
  invoice: Invoice;
  view: Invoices;
  save: Save;
  reload: () => void;
}) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const { market, kind, total } = useChargeWords();
  const { currency, lines, closedAt } = invoice;
  const differing = lines.filter(({ differs }) => differs);
  const agreeing = lines.filter(({ differs }) => !differs);
  const open = differing.filter(({ note }) => !note).length;
  const covers = invoice.channel ? nameOf(view.numbers, invoice.channel) : t.invoiceAll;
  const change = view.mayEdit && !closedAt;
  const both = (key: 'amount' | 'expected') =>
    total(
      lines.reduce((sum, line) => sum + line[key], 0),
      currency,
    );
  return (
    <section className="section">
      <div className="stack tight">
        <h2>
          <bdi>{invoice.reference ?? covers}</bdi>
        </h2>
        <p className="small muted">
          {[
            invoice.reference && covers,
            currency,
            closedAt && invoice.closedBy
              ? fill(t.invoiceClosedBy, { name: invoice.closedBy, date: date(closedAt) })
              : fill(t.invoiceAddedBy, { name: invoice.addedBy, date: date(invoice.addedAt) }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <dl className="figures">
        <div>
          <dt className="small muted">{t.invoiceOnIt}</dt>
          <dd className="figure">{both('amount')}</dd>
        </div>
        <div>
          <dt className="small muted">{t.invoiceHere}</dt>
          <dd className="figure">{both('expected')}</dd>
        </div>
      </dl>
      {!differing.length ? (
        <p>{t.invoiceAllAgree}</p>
      ) : (
        <>
          <h3>{fill(t.invoiceDiffer, { count: count(differing.length) })}</h3>
          <ul className="lines">
            {differing.map((line) => (
              <li key={`${line.market} ${line.category}`} className="line line-wraps">
                <Difference
                  line={line}
                  currency={currency}
                  onSave={
                    change
                      ? (note) =>
                          save({
                            action: 'explain',
                            id: invoice.id,
                            market: line.market,
                            category: line.category,
                            note,
                          } satisfies InvoiceAction)
                      : undefined
                  }
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {agreeing.length > 0 && (
        <details>
          <summary>{fill(t.invoiceAgree, { count: count(agreeing.length) })}</summary>
          <ul className="lines">
            {agreeing.map((line) => (
              <li className="line line-wraps" key={`${line.market} ${line.category}`}>
                <span>
                  {market(line.market)} · {kind(line.category)}
                </span>
                <span className="small">
                  {fill(t.invoiceMessages, { count: count(line.quantity) })} · {total(line.amount, currency)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {change && (
        <details key={`${invoice.id} ${lines.length} ${both('amount')}`}>
          <summary>{t.invoiceEdit}</summary>
          <Entry view={view} invoice={invoice} save={save} reload={reload} />
        </details>
      )}
      {view.mayEdit && (
        <div className="row">
          {change ? (
            <>
              <button
                className="primary"
                disabled={busy || open > 0}
                onClick={() =>
                  void run(() => save({ action: 'close', id: invoice.id } satisfies InvoiceAction))
                }
              >
                {t.invoiceClose}
              </button>
              <button
                className="quiet"
                disabled={busy}
                onClick={() =>
                  void ask({
                    title: invoice.reference ?? covers,
                    detail: t.invoiceRemoveHelp,
                    confirm: t.invoiceRemove,
                  }).then((agreed) => {
                    if (agreed)
                      void run(() => save({ action: 'remove', id: invoice.id } satisfies InvoiceAction));
                  })
                }
              >
                {t.invoiceRemove}
              </button>
              {open > 0 && (
                <span className="small muted">{fill(t.invoiceCloseHelp, { count: count(open) })}</span>
              )}
            </>
          ) : (
            <button
              className="quiet"
              disabled={busy}
              onClick={() =>
                void run(() => save({ action: 'reopen', id: invoice.id } satisfies InvoiceAction))
              }
            >
              {t.invoiceReopen}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Difference({
  line,
  currency,
  onSave,
}: {
  line: InvoiceLine;
  currency: string;
  onSave?: (note: string | null) => Promise<void>;
}) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { market, kind, each, total } = useChargeWords();
  const { quantity, counted, amount, expected, hints, note, notedBy } = line;
  const name = `${market(line.market)} · ${kind(line.category)}`;
  const gap = quantity - counted;
  // Messages that are free or unreported here can only explain why the invoice has more, never why it has fewer.
  const fitting: (keyof Hints)[] =
    gap > 0
      ? ['free', 'undelivered', 'unknownKind', 'edge', 'unpriced']
      : gap
        ? ['edge', 'unpriced']
        : ['unpriced'];
  const reasons = fitting
    .filter((hint) => hints[hint] > 0)
    .map((hint) => fill(t[`hint_${hint}`], { count: count(hints[hint]), currency }));
  if (gap > 0) reasons.push(t.hint_outside);
  else if (gap < 0) reasons.push(line.category === 'unknown' ? t.hint_named : t.hint_given);
  else if (!hints.unpriced) reasons.push(t.hint_tiers);
  return (
    <div className="stack tight line-field">
      <strong>{name}</strong>
      <p className="small">
        <span className="muted">{t.invoiceOnIt}</span> {fill(t.invoiceMessages, { count: count(quantity) })} ·{' '}
        {total(amount, currency)}
        <br />
        <span className="muted">{t.invoiceHere}</span> {fill(t.invoiceMessages, { count: count(counted) })} ·{' '}
        {hints.unpriced && !expected ? t.costsNoPrice : total(expected, currency)}
      </p>
      {gap ? (
        <p>{fill(gap > 0 ? t.invoiceMoreThere : t.invoiceFewerThere, { count: count(Math.abs(gap)) })}</p>
      ) : hints.unpriced ? (
        <p>{t.costsNoPrice}</p>
      ) : (
        quantity > 0 && (
          <p>
            {fill(t.invoicePrice, {
              theirs: each(amount / quantity, currency),
              ours: each(expected / counted, currency),
            })}
          </p>
        )
      )}
      {onSave && (
        <>
          <p className="small muted">{t.invoiceMayBe}</p>
          <ul className="method small">
            {reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </>
      )}
      {onSave ? (
        <form
          key={note ?? ''}
          className="stack tight"
          onSubmit={(event) => submit(event, (fields) => onSave(String(fields.get('note')).trim() || null))}
        >
          <label>
            {t.invoiceReason}
            <textarea
              name="note"
              rows={2}
              maxLength={500}
              defaultValue={note ?? ''}
              dir="auto"
              aria-label={`${t.invoiceReason}: ${name}`}
            />
          </label>
          <div className="row">
            <button className="quiet" disabled={busy} aria-label={`${t.invoiceReasonSave}: ${name}`}>
              {t.invoiceReasonSave}
            </button>
            {notedBy && <span className="small muted">{fill(t.invoiceReasonBy, { name: notedBy })}</span>}
          </div>
        </form>
      ) : (
        note && (
          <p>
            <bdi>{note}</bdi>
            {notedBy && (
              <>
                <br />
                <span className="small muted">{fill(t.invoiceReasonBy, { name: notedBy })}</span>
              </>
            )}
          </p>
        )
      )}
    </div>
  );
}

type Draft = { key: string; market: string; category: string; quantity: string; amount: string };
const blank = (): Draft => ({
  key: crypto.randomUUID(),
  market: '*',
  category: 'marketing',
  quantity: '',
  amount: '',
});
const plainAmount = (micros: number) => String(Number((micros / 1_000_000).toFixed(6)));

/** An invoice typed in or read from a file. A new one starts from the kinds of message that were counted here. */
function Entry({
  view,
  invoice,
  save,
  reload,
}: {
  view: Invoices;
  invoice?: Invoice;
  save: Save;
  reload: () => void;
}) {
  const t = useText();
  const { active, busy, submit, notify } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { market, kind, total } = useChargeWords();
  const options = useMarketOptions();
  const { numbers, counted, month } = view;
  const startFor = (channel: string): Draft[] => {
    const known = new Map<string, Draft>();
    for (const row of counted)
      if ((!channel || row.channel === channel) && row.market !== 'unknown' && row.category !== 'unknown')
        known.set(`${row.market} ${row.category}`, {
          ...blank(),
          market: row.market,
          category: row.category,
        });
    return known.size ? [...known.values()].slice(0, 30) : [blank()];
  };
  const [channel, setChannel] = useState(invoice?.channel ?? '');
  const [currency, setCurrency] = useState(invoice?.currency ?? view.currency);
  const [reference, setReference] = useState(invoice?.reference ?? '');
  const [lines, setLines] = useState<Draft[]>(() =>
    invoice
      ? invoice.lines
          .filter(({ quantity, amount }) => quantity || amount)
          .map((line) => ({
            key: crypto.randomUUID(),
            market: line.market,
            category: line.category,
            quantity: String(line.quantity),
            amount: plainAmount(line.amount),
          }))
      : startFor(''),
  );
  const edit = (key: string, change: Partial<Draft>) =>
    setLines((all) => all.map((line) => (line.key === key ? { ...line, ...change } : line)));
  const about = {
    id: invoice?.id ?? null,
    month,
    channel: channel || null,
    currency,
    reference: reference.trim() || null,
  };
  const fields: (readonly [InvoiceField, string])[] = [
    ['market', t.pricesMarket],
    ['category', t.costsKind],
    ['quantity', t.invoiceQuantity],
    ['amount', t.invoiceAmount],
    ['currency', t.repCurrency],
  ];
  return (
    <div className="stack">
      <div className="fields">
        <label>
          {t.invoiceFor}
          <select
            value={channel}
            onChange={(event) => {
              setChannel(event.target.value);
              // Figures that were typed already stay.
              if (!invoice && lines.every(({ quantity, amount }) => !quantity && !amount))
                setLines(startFor(event.target.value));
            }}
          >
            <option value="">{t.invoiceAll}</option>
            {numbers.map((number) => (
              <option key={number.id} value={number.id}>
                {nameOf(numbers, number.id)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.repCurrency}
          <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
            <CurrencyOptions />
          </select>
        </label>
        <label>
          {t.invoiceReference}
          <input
            value={reference}
            maxLength={120}
            dir="auto"
            autoComplete="off"
            onChange={(event) => setReference(event.target.value)}
          />
        </label>
      </div>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async () => {
            const typed = lines.filter(({ quantity, amount }) => quantity.trim() || amount.trim());
            const read = typed.map((line) => ({
              market: line.market,
              category: line.category as Category,
              quantity: quantityFrom(line.quantity) ?? -1,
              amount: line.amount.trim(),
            }));
            if (
              !read.length ||
              read.some(({ quantity, amount }) => quantity < 0 || amountFrom(amount) === undefined)
            )
              return notify('invoiceBadLine');
            await save({ action: 'save', ...about, lines: read });
          })
        }
      >
        {!invoice && <p className="muted">{t.invoiceStart}</p>}
        <ol className="lines">
          {lines.map((line, index) => {
            const number = count(index + 1);
            return (
              <li key={line.key} className="line line-wraps">
                <fieldset>
                  <legend>{fill(t.invoiceLine, { number })}</legend>
                  <div className="fields">
                    <label>
                      {t.pricesMarket}
                      <select
                        value={line.market}
                        onChange={(event) => edit(line.key, { market: event.target.value })}
                      >
                        {options}
                      </select>
                    </label>
                    <label>
                      {t.costsKind}
                      <select
                        value={line.category}
                        onChange={(event) => edit(line.key, { category: event.target.value })}
                      >
                        <KindOptions />
                      </select>
                    </label>
                    <label>
                      {t.invoiceQuantity}
                      <input
                        value={line.quantity}
                        inputMode="numeric"
                        dir="ltr"
                        maxLength={15}
                        autoComplete="off"
                        onChange={(event) => edit(line.key, { quantity: event.target.value })}
                      />
                    </label>
                    <label>
                      {t.invoiceAmount}
                      <input
                        value={line.amount}
                        inputMode="decimal"
                        dir="ltr"
                        maxLength={24}
                        autoComplete="off"
                        onChange={(event) => edit(line.key, { amount: event.target.value })}
                      />
                    </label>
                    {lines.length > 1 && (
                      <div>
                        <button
                          type="button"
                          className="quiet"
                          aria-label={fill(t.invoiceRemoveLine, { number })}
                          onClick={() => setLines((all) => all.filter(({ key }) => key !== line.key))}
                        >
                          {t.remove}
                        </button>
                      </div>
                    )}
                  </div>
                </fieldset>
              </li>
            );
          })}
        </ol>
        <div className="row">
          <button className="primary" disabled={busy}>
            {t.invoiceSave}
          </button>
          <button
            type="button"
            className="quiet"
            disabled={lines.length >= 400}
            onClick={() => setLines((all) => [...all, blank()])}
          >
            {t.invoiceAddLine}
          </button>
        </div>
      </form>
      <details>
        <summary>{t.invoiceUpload}</summary>
        <SheetUpload<InvoiceField, InvoiceSheet>
          key={`${channel} ${currency} ${reference}`}
          path="/api/charges/invoices"
          fields={fields}
          optional={['currency']}
          words={{ otherCurrency: 'invoiceOtherCurrency' }}
          format={t.invoiceFormat}
          about={() => about}
          saveLabel={t.invoiceSaveFile}
          onSaved={() => {
            reload();
            return t.saved;
          }}
          shown={(sheet) => (
            <>
              <p role="status">
                {fill(t.invoiceRead, {
                  lines: count(sheet.total),
                  count: count(sheet.quantity),
                  amount: total(sheet.amount, currency),
                })}
              </p>
              <ul className="lines">
                {sheet.lines.map((line) => (
                  <li className="line line-wraps" key={`${line.market} ${line.category}`}>
                    <span>
                      {market(line.market)} · {kind(line.category)}
                    </span>
                    <span className="small">
                      {fill(t.invoiceMessages, { count: count(line.quantity) })} ·{' '}
                      {total(line.amount, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        />
      </details>
    </div>
  );
}
