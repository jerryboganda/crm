'use client';

import { useState } from 'react';
import { costBases, costCategories, ruleNames } from '../../../src/platform/management/lists';
import { minorOf } from '../by-hand';
import { ConsoleFrame } from '../console-frame';
import { CurrencyOptions } from '../currency-options';
import { Skeleton } from '../empty';
import { Fold } from '../fold';
import { LoadFault } from '../load-fault';
import { NumberTable } from '../number-table';
import { PanelHead } from '../panel-head';
import { fill, useText } from '../preferences';
import { Save } from '../save';
import { useSession } from '../session';
import { State } from '../toolbar';
import {
  onSend,
  proofFrom,
  ProofFields,
  text,
  useDays,
  useManaged,
  useWords,
  whole,
  type Act,
} from './shared';

type Settings = {
  approvalMinutes: number;
  proposalDays: number;
  tokenMinutes: number;
  trialDays: number;
  creditDaysMax: number;
  marginFloorBps: number;
  dailyOperations: number;
  ceilings: Record<string, number>;
  supportHours: string;
  supportContact: string;
  incidentLead: string;
  escalation: string;
  rules: Record<string, { en: string; ar: string }> | null;
  rulesVersion: number;
  rulesConfirmedAt: string | null;
  updatedAt: string;
};
type Cost = {
  currency: string;
  category: string;
  basis: string;
  amount: number;
  paidBy: 'platform' | 'client';
  estimate: boolean;
};
type ClientCost = {
  businessId: string;
  name: string;
  currency: string;
  revenueMinor: number;
  costs: { category: string; amountMinor: number; paidBy: 'platform' | 'client' }[];
  margin: { amountMinor: number; percentBps: number | null; atRisk: boolean };
  missing: string[];
  estimate: boolean;
};
type View = {
  needsCode: boolean;
  settings: Settings;
  costs: Cost[];
  clients: { rows: ClientCost[]; unpriced: string[] };
};

export function Policy() {
  const t = useText();
  const { seen, failed, load, act } = useManaged<View>('policy');
  return (
    <ConsoleFrame title={t.plPolicy} note={t.plPolicyHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!seen && !failed && <Skeleton rows={6} label={t.loading} />}
      {seen && (
        <>
          <nav className="page-parts" aria-label={t.plPolicy}>
            <a href="#rules">{t.plRules}</a>
            <a href="#limits">{t.plLimitsAndSupport}</a>
            <a href="#costs">{t.plCosts}</a>
            <a href="#client-costs">{t.plClientCosts}</a>
          </nav>
          <Rules view={seen} act={act} />
          <Limits key={seen.settings.updatedAt} view={seen} act={act} />
          <Costs view={seen} act={act} />
          <ClientCosts view={seen} />
        </>
      )}
    </ConsoleFrame>
  );
}

function Rules({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const { date } = useDays();
  const { rules, rulesVersion, rulesConfirmedAt } = view.settings;
  const version = String(rulesVersion);
  return (
    <section className="panel stack" id="rules" aria-labelledby="rules-title">
      <PanelHead icon="draft" title={<span id="rules-title">{t.plRules}</span>}>
        <State tone={rulesConfirmedAt ? 'good' : 'off'}>
          {!rulesVersion
            ? t.plRulesNone
            : rulesConfirmedAt
              ? fill(t.plRulesConfirmed, { version, date: date(rulesConfirmedAt) })
              : fill(t.plRulesUnconfirmed, { version })}
        </State>
      </PanelHead>
      <p className="small muted">{t.plRulesHelp}</p>
      {rulesVersion > 0 && !rulesConfirmedAt && (
        <Fold label={fill(t.plConfirmRules, { version })} look="primary">
          <form
            className="stack"
            onSubmit={onSend((fields) =>
              act({ action: 'rules-confirm', version: rulesVersion, proof: proofFrom(fields) }),
            )}
          >
            <ProofFields needsCode={view.needsCode} />
            <div>
              <Save>{fill(t.plConfirmRules, { version })}</Save>
            </div>
          </form>
        </Fold>
      )}
      <form
        key={rulesVersion}
        className="stack"
        onSubmit={onSend((fields) =>
          act({
            action: 'rules-save',
            rules: Object.fromEntries(
              ruleNames.map((name) => [
                name,
                { en: text(fields, `${name}.en`), ar: text(fields, `${name}.ar`) },
              ]),
            ),
          }),
        )}
      >
        {ruleNames.map((name) => (
          <fieldset className="stack tight rule-part" key={name}>
            <legend>{word(`plRule_${name}`)}</legend>
            <div className="fields">
              {(['en', 'ar'] as const).map((language) => (
                <label key={language}>
                  {language === 'en' ? t.plEnglish : t.plArabic}
                  <textarea
                    name={`${name}.${language}`}
                    rows={4}
                    lang={language}
                    dir={language === 'ar' ? 'rtl' : 'ltr'}
                    minLength={10}
                    maxLength={1500}
                    defaultValue={rules?.[name]?.[language] ?? ''}
                    required
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div>
          <Save>{t.plSaveRules}</Save>
        </div>
      </form>
    </section>
  );
}

function Limits({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const settings = view.settings;
  const [currencies, setCurrencies] = useState(() => Object.keys(settings.ceilings));
  const digits = (currency: string) =>
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const counts = [
    ['approvalMinutes', t.plApprovalMinutes, 5, 1440],
    ['proposalDays', t.plProposalDays, 1, 90],
    ['tokenMinutes', t.plTokenMinutes, 5, 60],
    ['trialDays', t.plTrialDefault, 1, 60],
    ['creditDaysMax', t.plCreditMax, 0, 90],
    ['dailyOperations', t.plDailyOps, 1, 1000],
  ] as const;
  const words = [
    ['supportContact', t.plSupportContact, 200],
    ['supportHours', t.plSupportHours, 200],
    ['incidentLead', t.plIncidentLead, 200],
    ['escalation', t.plEscalation, 1000],
  ] as const;
  return (
    <section className="panel stack" id="limits" aria-labelledby="limits-title">
      <PanelHead icon="dials" title={<span id="limits-title">{t.plLimitsAndSupport}</span>} />
      <form
        className="stack"
        onSubmit={onSend((fields) =>
          act({
            action: 'settings',
            settings: {
              ...Object.fromEntries(counts.map(([name]) => [name, whole(fields, name)])),
              ...Object.fromEntries(words.map(([name]) => [name, text(fields, name)])),
              marginFloorBps: Math.round(Number(text(fields, 'marginFloor') || 0) * 100),
              ceilings: Object.fromEntries(
                currencies
                  .filter((currency) => text(fields, `ceiling.${currency}`))
                  .map((currency) => [currency, minorOf(text(fields, `ceiling.${currency}`), currency)]),
              ),
            },
            proof: proofFrom(fields),
          }),
        )}
      >
        <div className="fields">
          {counts.map(([name, label, least, most]) => (
            <label key={name}>
              {label}
              <input
                type="number"
                name={name}
                min={least}
                max={most}
                defaultValue={settings[name]}
                required
              />
            </label>
          ))}
          <label>
            {t.plMarginFloor}
            <input
              type="number"
              name="marginFloor"
              min={0}
              max={100}
              step="0.01"
              defaultValue={settings.marginFloorBps / 100}
              required
            />
          </label>
        </div>
        <fieldset className="stack tight">
          <legend>{t.plCeilings}</legend>
          <div className="fields">
            {currencies.map((currency) => (
              <label key={currency}>
                {currency}
                <input
                  name={`ceiling.${currency}`}
                  inputMode="decimal"
                  dir="ltr"
                  defaultValue={
                    currency in settings.ceilings
                      ? (settings.ceilings[currency] / 10 ** digits(currency)).toFixed(digits(currency))
                      : ''
                  }
                />
              </label>
            ))}
            <label>
              {t.plAddCeiling}
              <select
                value=""
                onChange={(event) => {
                  const added = event.target.value;
                  if (added && !currencies.includes(added)) setCurrencies([...currencies, added]);
                }}
              >
                <option value="">{t.plNone}</option>
                <CurrencyOptions />
              </select>
            </label>
          </div>
        </fieldset>
        <div className="fields">
          {words.map(([name, label, most]) => (
            <label key={name}>
              {label}
              <input name={name} maxLength={most} defaultValue={settings[name]} />
            </label>
          ))}
        </div>
        <ProofFields needsCode={view.needsCode} />
        <div>
          <Save>{t.plSaveSettings}</Save>
        </div>
      </form>
    </section>
  );
}

function Costs({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const { busy } = useSession();
  const { money, count } = useDays();
  return (
    <section className="panel stack" id="costs" aria-labelledby="costs-title">
      <PanelHead icon="coins" title={<span id="costs-title">{t.plCosts}</span>} />
      <p className="small muted">{t.plCostsHelp}</p>
      {!view.costs.length && <p className="muted">{t.plNoCosts}</p>}
      <ul className="lines">
        {view.costs.map((cost) => (
          <li className="line line-wraps" key={`${cost.currency}.${cost.category}`}>
            <div className="stack tight line-field">
              <strong>
                {word(`plCat_${cost.category}`)} · {cost.currency}
              </strong>
              <span className="small muted">
                {cost.basis === 'percent'
                  ? `${count(cost.amount / 100)}%`
                  : money(cost.amount, cost.currency)}{' '}
                {word(`plBasis_${cost.basis}`)} · {t.plPaidBy}: {word(`plPaidBy_${cost.paidBy}`)}
                {cost.estimate && ` · ${t.plEstimate}`}
              </span>
            </div>
            <button
              type="button"
              className="text"
              disabled={busy}
              onClick={() =>
                void act({ action: 'cost-remove', currency: cost.currency, category: cost.category })
              }
            >
              {t.plRemove}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="stack"
        onSubmit={onSend((fields) => {
          const currency = text(fields, 'currency');
          const basis = text(fields, 'basis');
          const typed = text(fields, 'amount');
          return act({
            action: 'cost-save',
            cost: {
              currency,
              category: text(fields, 'category'),
              basis,
              amount: basis === 'percent' ? Math.round(Number(typed) * 100) : minorOf(typed, currency),
              paidBy: text(fields, 'paidBy'),
              estimate: fields.get('estimate') === 'on',
            },
          });
        })}
      >
        <div className="fields in-pairs">
          <label>
            {t.plCategory}
            <select name="category">
              {costCategories.map((one) => (
                <option key={one} value={one}>
                  {word(`plCat_${one}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.plCurrency}
            <select name="currency" defaultValue="USD">
              <CurrencyOptions />
            </select>
          </label>
          <label>
            {t.plAmount}
            <input type="number" name="amount" min={0} step="0.01" required />
          </label>
          <label>
            {t.plBasis}
            <select name="basis">
              {costBases.map((one) => (
                <option key={one} value={one}>
                  {word(`plBasis_${one}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.plPaidBy}
            <select name="paidBy">
              <option value="platform">{t.plPaidBy_platform}</option>
              <option value="client">{t.plPaidBy_client}</option>
            </select>
          </label>
        </div>
        <label className="toggle">
          <input type="checkbox" name="estimate" defaultChecked />
          {t.plEstimate}
        </label>
        <div>
          <Save>{t.plSaveCost}</Save>
        </div>
      </form>
    </section>
  );
}

/** What each business brings in and costs a month. A gap or a guess is said beside the margin it affects. */
function ClientCosts({ view: { clients } }: { view: View }) {
  const t = useText();
  const word = useWords();
  const { money, count } = useDays();
  const named = (category: string) => word(`plCat_${category}`, category);
  return (
    <section className="panel stack" id="client-costs" aria-labelledby="client-costs-title">
      <PanelHead icon="coins" title={<span id="client-costs-title">{t.plClientCosts}</span>} />
      <p className="small muted">{t.plClientCostsHelp}</p>
      {!clients.rows.length && <p className="muted">{t.plNoClientCosts}</p>}
      {clients.rows.length > 0 && (
        <NumberTable role="region" aria-label={t.plClientCosts}>
          <table className="numbers">
            <thead>
              <tr>
                <th scope="col">{t.plBusiness}</th>
                <th scope="col">{t.plRevenueMonth}</th>
                {costCategories.map((category) => (
                  <th scope="col" key={category}>
                    {named(category)}
                  </th>
                ))}
                <th scope="col">{t.plMarginColumn}</th>
                <th scope="col">{t.plNotes}</th>
              </tr>
            </thead>
            <tbody>
              {clients.rows.map((row) => (
                <tr key={row.businessId}>
                  <th scope="row">
                    <bdi>{row.name}</bdi>
                  </th>
                  <td>{money(row.revenueMinor, row.currency)}</td>
                  {costCategories.map((category) => {
                    const line = row.costs.find((one) => one.category === category);
                    return (
                      <td key={category}>
                        {line && money(line.amountMinor, row.currency)}
                        {line?.paidBy === 'client' && <span className="hint">{t.plClientPays}</span>}
                      </td>
                    );
                  })}
                  <td>
                    {money(row.margin.amountMinor, row.currency)}
                    {row.margin.percentBps !== null && (
                      <span className="hint">{`${count(row.margin.percentBps / 100)}%`}</span>
                    )}
                  </td>
                  <td>
                    {row.margin.atRisk && <State tone="bad">{t.plAtRisk}</State>}
                    {row.estimate && <span className="hint">{t.plEstimate}</span>}
                    {row.missing.length > 0 && (
                      <span className="hint">
                        {fill(t.plMissingList, { list: row.missing.map(named).join(', ') })}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </NumberTable>
      )}
      {clients.unpriced.length > 0 && (
        <p className="small muted">{fill(t.plNoPrice, { list: clients.unpriced.join(', ') })}</p>
      )}
    </section>
  );
}
