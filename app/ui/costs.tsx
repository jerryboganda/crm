'use client';

import Link from 'next/link';
import type { CSSProperties } from 'react';
import type { CostAction, Costs, PriceField, PriceSheet } from '../../src/charges/costs';
import { categories } from '../../src/charges/markets';
import type { Tally } from '../../src/charges/tally';
import { currencyDigits, minorUnits } from '../../src/money';
import { KindOptions, MonthChoice, SheetUpload, useChargeWords, useMarketOptions } from './charges';
import { useChoices } from './choices';
import { CurrencyOptions } from './currency-options';
import { useRecord } from './data';
import { Export } from './export';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { NumberTable } from './number-table';
import { fill, usePreferences, useText } from './preferences';
import { useDays } from './reports/frame';
import { Rolling } from './rolling';
import { Save as SaveButton } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Save = (action: object) => Promise<void>;
type Part = { costs: Costs; save: Save };

export function MessageCosts() {
  const t = useText();
  const { chosen, choose } = useChoices(['month']);
  const month = /^\d{4}-\d{2}$/.test(chosen.month) ? chosen.month : '';
  const { value, error, retry } = useRecord<Costs>(`/api/charges${month && `?month=${month}`}`);
  const { post, notify, refresh } = useWorkspace();
  const save: Save = async (action) => {
    await post('/api/charges', action);
    notify('saved');
    retry();
    // The prompt on Today follows the limit.
    void refresh();
  };
  return (
    <Page
      title={t.costsTitle}
      note={t.costsHelp}
      actions={
        value && (
          <MonthChoice
            value={value.month}
            months={value.months}
            onChange={(next) => choose({ month: next === value.thisMonth ? '' : next })}
          />
        )
      }
    >
      {error && (
        <LoadFault
          label={t.costsLoadError}
          onRetry={error === 'missing' && month ? () => choose({ month: '' }) : retry}
        />
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <Standing costs={value} />
          <Delivered costs={value} />
          {!value.mayEdit && <p className="muted">{t.leadOnly}</p>}
          <Limits costs={value} save={save} />
          <Prices costs={value} save={save} onSaved={retry} />
          <FreeReplies costs={value} save={save} />
          {value.ai && <AiUse ai={value.ai} linked={value.linkedAi} />}
        </>
      )}
    </Page>
  );
}

const sum = (rows: Tally[]) => rows.reduce((total, { count }) => total + count, 0);

function Standing({ costs }: { costs: Costs }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const { total } = useChargeWords();
  const { month, thisMonth, rows, amounts, unpriced, standing, rules } = costs;
  const cap = rules.cap !== null && rules.currency ? money(rules.cap, rules.currency) : null;
  const spent =
    amounts.map(({ currency, amount }) => total(amount, currency)).join(' + ') ||
    (unpriced ? t.costsNoPrice : total(0, rules.currency ?? costs.currency));
  const figures = [
    [t.costsDelivered, count(sum(rows))],
    [t.costsFree, count(sum(rows.filter(({ free }) => free)))],
    [t.costsFollowups, count(sum(rows.filter(({ followup }) => followup)))],
  ];
  return (
    <section className="panel chat-panel" aria-label={t.costsCost}>
      <dl className="cost-figures">
        <div>
          <dt className="small muted">{month === thisMonth ? t.costsSoFar : t.costsCost}</dt>
          <dd className="figure">
            <Rolling text={spent} />
          </dd>
        </div>
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="small muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {standing && cap && rules.currency && (
        <div className="stack tight cost-limit" data-level={standing.level}>
          <p className="small">
            <strong>{t.costsLimitUsed}</strong>{' '}
            {fill(t.costsOfCap, { spent: total(standing.spent, rules.currency), cap })}
          </p>
          {/* The mark on the line is where the warning starts. */}
          <div className="limit-line" style={{ '--warn': `${rules.warnShare}%` } as CSSProperties}>
            <progress
              value={Math.min(standing.spent, rules.cap! * 10 ** (6 - currencyDigits(rules.currency)))}
              max={rules.cap! * 10 ** (6 - currencyDigits(rules.currency))}
              aria-label={t.costsLimitUsed}
            />
            <i aria-hidden="true" />
          </div>
          {standing.leaving > 0 && (
            <p className="small muted">
              {fill(t.costsLeaving, { amount: total(standing.leaving, rules.currency) })}
            </p>
          )}
          {standing.level > 0 && (
            <p className="cost-word">
              <Icon name="alert" size={20} />
              <span>
                <strong>
                  {standing.level === 2 ? t.costsFull : fill(t.costsNear, { share: count(rules.warnShare) })}
                </strong>{' '}
                {standing.held > 0 && fill(t.costsHeld, { count: count(standing.held) })}
              </span>
            </p>
          )}
        </div>
      )}
      {unpriced > 0 && (
        <p className="cost-word">
          <Icon name="alert" size={20} />
          <span>
            <span>{fill(t.costsUnpriced, { count: count(unpriced) })}</span>{' '}
            <a href="#prices">{t.pricesGo}</a>
          </span>
        </p>
      )}
    </section>
  );
}

function Delivered({ costs: { rows, numbers, month } }: { costs: Costs }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { market, kind, each, total } = useChargeWords();
  const several = numbers.length > 1;
  const number = (id: string) => {
    const found = numbers.find((one) => one.id === id);
    return found?.name ?? found?.address ?? '';
  };
  const reason = ({ exempt }: Tally) =>
    exempt === 'advert' ? t.freeAdvert : exempt === 'phone' ? t.freePhone : t.freeAllowance;
  return (
    <section className="panel chat-panel">
      <div className="panel-head">
        <h2>{t.costsTable}</h2>
        <Export kind="costs" query={new URLSearchParams({ month })} />
      </div>
      {!rows.length ? (
        <p className="muted">{t.costsEmpty}</p>
      ) : (
        <NumberTable role="region" aria-label={t.costsTable}>
          <table className="numbers">
            <thead>
              <tr>
                {[t.costsCountry, t.costsCount, t.costsEach, t.costsCost].map((heading) => (
                  <th scope="col" key={heading}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  <th scope="row">
                    {market(row.country ?? 'unknown')}
                    <span className="hint">
                      {kind(row.category)} · {row.followup ? t.costsFollowup : t.costsInChat}
                      {several && (
                        <>
                          {' · '}
                          <bdi>{number(row.channel)}</bdi>
                        </>
                      )}
                    </span>
                  </th>
                  <td>{count(row.count)}</td>
                  {row.free ? (
                    <td colSpan={2}>
                      <span className="hint">{reason(row)}</span>
                    </td>
                  ) : row.currency === null || row.price === null ? (
                    <td colSpan={2}>{t.costsNoPrice}</td>
                  ) : (
                    <>
                      <td>{each(row.price, row.currency)}</td>
                      <td>{total(row.price * row.count, row.currency)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </NumberTable>
      )}
    </section>
  );
}

function Limits({ costs: { rules, prices, currency, mayEdit }, save }: Part) {
  const t = useText();
  const { active, flags, busy, submit, notify } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const own = rules.currency ?? prices[0]?.currency ?? currency;
  const digits = rules.currency ? currencyDigits(rules.currency) : 2;
  return (
    <section className="panel chat-panel">
      <h2>{t.costsSwitchTitle}</h2>
      <form
        className="stack"
        key={JSON.stringify([rules, own])}
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const code = String(fields.get('currency'));
            const text = String(fields.get('cap')).trim();
            const cap = text ? minorUnits(text, currencyDigits(code)) : null;
            if (cap === undefined) return notify('costsBadAmount');
            await save({
              action: 'limits',
              paidFollowups: fields.has('paid'),
              cap,
              currency: cap === null ? null : code,
              warnShare: Number(fields.get('warn')),
            } satisfies CostAction);
          })
        }
      >
        <fieldset disabled={!mayEdit} className="stack">
          <label className="is-switch paid-switch">
            <input type="checkbox" name="paid" defaultChecked={rules.paidFollowups} />
            <span>
              {t.costsSwitch}
              <span className="hint">{t.costsSwitchHelp}</span>
            </span>
          </label>
          <div className="fields">
            <label>
              {t.costsCap}
              <input
                name="cap"
                inputMode="decimal"
                dir="ltr"
                maxLength={16}
                autoComplete="off"
                defaultValue={rules.cap === null ? '' : (rules.cap / 10 ** digits).toFixed(digits)}
              />
              <span className="hint">{t.costsCapHelp}</span>
            </label>
            <label>
              {t.costsCurrency}
              <select name="currency" defaultValue={own}>
                <CurrencyOptions />
              </select>
            </label>
            <label>
              {t.costsWarn}
              <input name="warn" type="number" min={1} max={99} required defaultValue={rules.warnShare} />
              <span className="hint">{flags.links ? t.costsWarnHelpNoMail : t.costsWarnHelp}</span>
            </label>
          </div>
          {mayEdit && (
            <div className="row">
              <SaveButton className="quiet">{t.costsSave}</SaveButton>
              {rules.by && rules.at && (
                <span className="small muted">
                  {fill(t.costsSavedBy, { name: rules.by, date: date(rules.at) })}
                </span>
              )}
            </div>
          )}
        </fieldset>
      </form>
    </section>
  );
}

/** A whole list from a provider would push everything below it out of reach, so each day opens on request. */
const shortList = 12;

function Prices({ costs, save, onSaved }: Part & { onSaved: () => void }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, submit, run, ask, refresh } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { market, kind, each } = useChargeWords();
  const options = useMarketOptions();
  const day = useDays();
  const { prices, mayEdit, today, rules } = costs;
  const currency = prices[0]?.currency ?? rules.currency ?? costs.currency;
  const fields: (readonly [PriceField, string])[] = [
    ['market', t.pricesMarket],
    ...categories.map((category) => [category, kind(category)] as const),
    ['currency', t.repCurrency],
  ];
  const byDay = new Map<string, Costs['prices']>();
  for (const row of [...prices].sort((a, b) => market(a.market).localeCompare(market(b.market), locale)))
    byDay.set(row.startsOn, [...(byDay.get(row.startsOn) ?? []), row]);
  const remove = (startsOn: string, only: string | null) =>
    void ask({
      title: `${only ? market(only) : t.pricesTitle} · ${day(startsOn)}`,
      detail: t.pricesRemoveHelp,
      confirm: only ? t.remove : t.pricesRemoveAll,
    }).then((agreed) => {
      if (agreed)
        void run(() => save({ action: 'remove-prices', market: only, startsOn } satisfies CostAction));
    });
  return (
    <section className="panel chat-panel" id="prices">
      <h2>{t.pricesTitle}</h2>
      <p className="muted">{t.pricesHelp}</p>
      {!prices.length && <p>{t.pricesNone}</p>}
      {mayEdit && (
        <div className="actions">
          <Fold key={String(!prices.length)} icon="plus" label={t.pricesAdd} open={!prices.length}>
            <form
              key={`${prices.length} ${currency}`}
              className="stack"
              onSubmit={(event) =>
                submit(event, (form) =>
                  save({
                    action: 'price',
                    market: form.get('market'),
                    category: form.get('category'),
                    startsOn: form.get('startsOn'),
                    currency: form.get('currency'),
                    price: String(form.get('price')),
                  }),
                )
              }
            >
              <div className="fields">
                <label>
                  {t.pricesMarket}
                  <select name="market" defaultValue="*">
                    {options}
                  </select>
                  <span className="hint">{t.pricesMarketHelp}</span>
                </label>
                <label>
                  {t.costsKind}
                  <select name="category">
                    <KindOptions />
                  </select>
                </label>
                <label>
                  {t.pricesEach}
                  <input
                    name="price"
                    required
                    inputMode="decimal"
                    dir="ltr"
                    maxLength={20}
                    pattern="\s*[0-9٠-٩]{1,7}([.٫][0-9٠-٩]{1,6})?\s*"
                    placeholder="0.0123"
                    autoComplete="off"
                  />
                  <span className="hint">{t.pricesEachHelp}</span>
                </label>
                <label>
                  {t.repCurrency}
                  <select name="currency" defaultValue={currency}>
                    <CurrencyOptions />
                  </select>
                </label>
                <label>
                  {t.pricesFrom}
                  <input name="startsOn" type="date" required defaultValue={today} />
                </label>
              </div>
              <div>
                <SaveButton className="quiet">{t.pricesSave}</SaveButton>
              </div>
            </form>
          </Fold>
          <Fold icon="upload" label={t.pricesUpload}>
            <div className="stack">
              <p className="muted">{t.pricesUploadHelp}</p>
              <SheetUpload<PriceField, PriceSheet>
                path="/api/charges"
                fields={fields}
                optional={[...categories, 'currency']}
                words={{ duplicate: 'pricesTwice' }}
                format={t.pricesFormat}
                about={(form) => ({ startsOn: form.get('startsOn'), currency: form.get('currency') })}
                saveLabel={t.pricesSaveFile}
                onSaved={({ changed }) => {
                  onSaved();
                  void refresh();
                  return changed ? fill(t.pricesSaved, { count: count(changed) }) : t.pricesSame;
                }}
                shown={(sheet) => (
                  <>
                    <p role="status">
                      {fill(t.pricesRead, { count: count(sheet.prices), changed: count(sheet.changed) })}
                    </p>
                    <PriceTable rows={sheet.rows} label={t.spendRows} />
                  </>
                )}
              >
                <div className="fields">
                  <label>
                    {t.pricesFrom}
                    <input name="startsOn" type="date" required defaultValue={today} />
                  </label>
                  <label>
                    {t.pricesOtherwise}
                    <select name="currency" defaultValue={currency}>
                      <CurrencyOptions />
                    </select>
                  </label>
                </div>
              </SheetUpload>
            </div>
          </Fold>
        </div>
      )}
      {[...byDay].map(([startsOn, rows]) => (
        <Fold
          key={startsOn}
          look="text"
          icon="chevron"

          open={prices.length <= shortList}
          label={fill(t.pricesDay, { day: day(startsOn), count: count(rows.length) })}
        >
          <ul className="lines">
            {rows.map((row) => (
              <li className="line" key={`${row.market} ${row.currency}`}>
                <span className="stack tight">
                  <strong>{market(row.market)}</strong>
                  <span className="small">
                    {categories
                      .filter((category) => row.prices[category] !== undefined)
                      .map((category) => `${kind(category)} ${each(row.prices[category]!, row.currency)}`)
                      .join(' · ')}
                  </span>
                  <span className="small muted">{fill(t.pricesSetBy, { name: row.by })}</span>
                </span>
                {mayEdit && (
                  <button
                    className="quiet"
                    disabled={busy}
                    aria-label={`${t.remove}: ${market(row.market)}, ${day(startsOn)}`}
                    onClick={() => remove(startsOn, row.market)}
                  >
                    <Icon name="trash" size={20} />
                    {t.remove}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {mayEdit && rows.length > 1 && (
            <div>
              <button className="quiet" disabled={busy} onClick={() => remove(startsOn, null)}>
                <Icon name="trash" size={20} />
                {t.pricesRemoveAll}
              </button>
            </div>
          )}
        </Fold>
      ))}
    </section>
  );
}

function PriceTable({ rows, label }: { rows: PriceSheet['rows']; label: string }) {
  const t = useText();
  const { market, kind, each } = useChargeWords();
  return (
    <NumberTable role="group" aria-label={label}>
      <table className="numbers">
        <caption>{label}</caption>
        <thead>
          <tr>
            {[t.pricesMarket, ...categories.map(kind)].map((heading) => (
              <th scope="col" key={heading}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.market}>
              <th scope="row">{market(row.market)}</th>
              {categories.map((category) => (
                <td key={category}>
                  {row.prices[category] === undefined ? '' : each(row.prices[category], row.currency)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </NumberTable>
  );
}

function FreeReplies({ costs: { allowances, thisMonth, mayEdit }, save }: Part) {
  const t = useText();
  const { active, busy, submit, run, ask } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { month } = useChargeWords();
  return (
    <section className="panel chat-panel">
      <h2>{t.freeTitle}</h2>
      <p className="muted">{t.freeHelp}</p>
      {!allowances.length && <p>{t.freeNone}</p>}
      {mayEdit && (
        <Fold key={String(!allowances.length)} icon="plus" label={t.freeAdd} open={!allowances.length}>
          <form
            key={allowances.length}
            className="stack"
            onSubmit={(event) =>
              submit(event, (form) =>
                save({
                  action: 'allowance',
                  month: String(form.get('month')),
                  freeReplies: Number(form.get('count')),
                } satisfies CostAction),
              )
            }
          >
            <div className="fields">
              <label>
                {t.freeFrom}
                <input
                  name="month"
                  type="month"
                  required
                  pattern="\d{4}-\d{2}"
                  placeholder="2026-12"
                  defaultValue={thisMonth}
                />
              </label>
              <label>
                {t.freeCount}
                <input name="count" type="number" min={0} max={100_000_000} step={1} required />
              </label>
            </div>
            <div>
              <SaveButton className="quiet">{t.freeSave}</SaveButton>
            </div>
          </form>
        </Fold>
      )}
      {allowances.length > 0 && (
        <ul className="lines">
          {allowances.map((row) => {
            const words = fill(t.freeLine, { count: count(row.freeReplies) });
            const set = fill(t.freeSetBy, { month: month(row.month), name: row.by });
            return (
              <li className="line" key={row.month}>
                <span className="stack tight">
                  <strong>{words}</strong>
                  <span className="small muted">{set}</span>
                </span>
                {mayEdit && (
                  <button
                    className="quiet"
                    disabled={busy}
                    aria-label={`${t.remove}: ${t.freeTitle}, ${month(row.month)}`}
                    onClick={() =>
                      void ask({ title: words, detail: t.freeRemoveHelp, confirm: t.remove }).then(
                        (agreed) => {
                          if (agreed) void run(() => save({ action: 'remove-allowance', month: row.month }));
                        },
                      )
                    }
                  >
                    <Icon name="trash" size={20} />
                    {t.remove}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function AiUse({ ai, linked }: { ai: NonNullable<Costs['ai']>; linked: Costs['linkedAi'] }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const known = ai.filter(({ cost }) => cost !== null);
  const cost = known.reduce((total, row) => total + (row.cost ?? 0), 0);
  const calls = ai.reduce((total, row) => total + row.calls, 0);
  return (
    <section className="panel chat-panel">
      <h2>{t.costsAi}</h2>
      <p className="muted">{t.costsAiHelp}</p>
      {linked !== null && <p>{fill(t.costsLinked, { amount: money(Math.round(linked * 100), 'USD') })}</p>}
      {!ai.length ? (
        <p>{t.costsAiNone}</p>
      ) : (
        <dl className="cost-figures">
          <div>
            <dt className="small muted">{t.aiCost}</dt>
            <dd>
              {known.length < ai.length
                ? t.aiCostUnknown
                : cost > 0 && cost < 0.01
                  ? fill(t.aiCostTiny, { amount: money(1, 'USD') })
                  : money(Math.round(cost * 100), 'USD')}
            </dd>
          </div>
          <div>
            <dt className="small muted">{t.aiTimes}</dt>
            <dd>{count(calls)}</dd>
          </div>
        </dl>
      )}
      <Link className="line-link" href="/settings/ai">
        {t.aiTitle}
      </Link>
    </section>
  );
}
