'use client';

import Link from 'next/link';
import { useState } from 'react';
import { actions, finalReasons, type Action } from '../../../src/platform/management/lists';
import { today } from '../by-hand';
import { ConsoleFrame } from '../console-frame';
import { LinkToShare } from '../copy-field';
import { CurrencyOptions } from '../currency-options';
import { Empty, Skeleton } from '../empty';
import { Fold } from '../fold';
import { LoadFault } from '../load-fault';
import { PanelHead } from '../panel-head';
import { fill, useText } from '../preferences';
import { Save } from '../save';
import { useSession } from '../session';
import { State } from '../toolbar';
import {
  Facts,
  Id,
  money,
  onSend,
  proofFrom,
  ProofFields,
  text,
  useDays,
  useManaged,
  useWords,
  whole,
  zone,
  type Act,
} from './shared';

type Limits = { seats: number | null; channels: number | null; whatsappNumbers: number | null };
type Preview = {
  action: Action;
  businessId: string;
  businessName: string;
  recipient: { ownerRef: string; email: string | null } | null;
  amountMinor: number | null;
  currency: string | null;
  listPriceMinor: number | null;
  discountMinor: number | null;
  taxMinor: number | null;
  totalMinor: number | null;
  plan: string | null;
  months: number | null;
  startsOn: string | null;
  endsBefore: string | null;
  limits: Limits | null;
  effects: string[];
  sideEffects: string[];
  excess: { measure: 'messages' | 'ai'; included: number; used: number; perThousandMinor: number | null }[];
  warnings: string[];
  proration: {
    unusedCreditMinor: number;
    newPriceMinor: number;
    dueNowMinor: number;
    previousEnd: string;
  } | null;
  before: (Limits & { plan: string | null }) | null;
};
type Approval = {
  approvalRef: string;
  executorId: string | null;
  expiresAt: string;
  note: string | null;
};
type Proposal = {
  id: string;
  version: number;
  action: Action;
  businessRef: string;
  status: string;
  preview: Preview;
  draft: {
    reason?: string;
    paymentMethod?: string;
    creditDays?: number;
    company?: { name: string; locale: string; currency: string; timeZone: string; region: string };
  };
  terms: { paymentMethod: string | null; creditDays: number | null } | null;
  createdBy: string;
  expiresAt: string;
  approval: Approval | null;
};
type Order = {
  ref: string;
  businessId: string;
  action: Action;
  state: string;
  plan: string | null;
  currency: string;
  dueMinor: number;
  settledMinor: number;
  uncheckedMinor: number;
  refundedMinor: number;
  seats: number;
  paymentMethod: string | null;
  balanceDueOn: string | null;
  accepted: boolean;
  expiresAt: string;
};
type Payment = {
  id: string;
  order: string;
  business: string;
  source: 'stripe' | 'offline';
  reference: string;
  invoice: string | null;
  evidence: string | null;
  currency: string;
  amount: number;
  refunded: number;
  receivedOn: string;
  method: string | null;
  recordedBy: string | null;
  checkedAt: string | null;
  rejectedAt: string | null;
  rejectedReason: string | null;
  disputedAt: string | null;
};
type Operation = {
  operationId: string;
  status: string;
  action: Action;
  businessRef: string;
  orderRef: string | null;
  correlationId: string;
  reason: string | null;
  steps: { name: string; status: string; attempts: number }[];
  createdAt: string;
};
type Plan = {
  id: string;
  name: string;
  revision: number;
  currency: string;
  seatPriceMinor: number;
  period: 'month' | 'year';
};
type Contact = {
  ref: string;
  business: string | null;
  email: string;
  name: string;
  verification: string;
};
type View = {
  me: string;
  needsCode: boolean;
  cardPayments: boolean;
  writeEnabled: boolean;
  stopped: boolean;
  rulesConfirmed: boolean;
  creditDaysMax: number;
  trialDays: number;
  businesses: { id: string; name: string }[];
  upcoming: { id: string; name: string }[];
  plans: Plan[];
  executors: { id: string; name: string; actions: Action[] }[];
  programs: { id: string; name: string }[];
  proposals: Proposal[];
  orders: Order[];
  payments: Payment[];
  operations: Operation[];
  providerEvents: {
    id: string;
    type: string;
    reason: string;
    order: string | null;
    amount: number | null;
    currency: string | null;
    happenedAt: string;
  }[];
  contacts: Contact[];
};

export function Approvals() {
  const t = useText();
  const { seen, failed, load, act } = useManaged<View>('approvals');
  return (
    <ConsoleFrame title={t.plApprovals} note={t.plApprovalsHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!seen && !failed && <Skeleton rows={6} label={t.loading} />}
      {seen && (
        <>
          {!seen.rulesConfirmed && (
            <p className="notice warning">
              <Link href="/operator/policy">{t.plNeedRules}</Link>
            </p>
          )}
          {seen.stopped ? (
            <p className="notice warning">
              <Link href="/operator/assistants">{t.plStoppedNotice}</Link>
            </p>
          ) : (
            !seen.writeEnabled && (
              <p className="notice warning">
                <Link href="/operator/assistants">{t.plNeedWrites}</Link>
              </p>
            )
          )}
          <nav className="page-parts" aria-label={t.plApprovals}>
            <a href="#waiting">{t.plWaiting}</a>
            <a href="#orders">{t.plOrders}</a>
            <a href="#payments">{t.plPayments}</a>
            <a href="#operations">{t.plOperations}</a>
            <a href="#contacts">{t.plContacts}</a>
            <a href="#prepare">{t.plPrepare}</a>
          </nav>
          <Waiting view={seen} load={load} act={act} />
          <Orders view={seen} act={act} />
          <Payments view={seen} act={act} />
          <Operations view={seen} act={act} />
          <Aside view={seen} act={act} />
          <Contacts view={seen} act={act} />
          <Prepare view={seen} act={act} />
        </>
      )}
    </ConsoleFrame>
  );
}

const useNames = (view: View) => {
  const names = new Map([...view.upcoming, ...view.businesses].map((one) => [one.id, one.name]));
  return (id: string) => names.get(id);
};

/** The terms exactly as the service worked them out. Approving binds to these and to nothing else. */
function Terms({ proposal, contacts }: { proposal: Proposal; contacts: View['contacts'] }) {
  const t = useText();
  const word = useWords();
  const { money: cash, day, date } = useDays();
  const preview = proposal.preview;
  const { reason, company } = proposal.draft;
  const method = proposal.terms?.paymentMethod;
  const contact = contacts.find((one) => one.ref === preview.recipient?.ownerRef);
  const price = (value: number | null) =>
    value === null || !preview.currency ? null : cash(value, preview.currency);
  const limits = (value: Limits) =>
    fill(t.plLimitsText, {
      seats: String(value.seats ?? t.plNoLimit),
      channels: String(value.channels ?? t.plNoLimit),
      numbers: String(value.whatsappNumbers ?? t.plNoLimit),
    });
  const warnings: Record<string, string> = {
    'lessAllowance.messages': t.plWarn_lessMessages,
    'lessAllowance.ai': t.plWarn_lessAi,
  };
  return (
    <>
      {preview.warnings.length > 0 && (
        <ul className="stack tight" aria-label={t.plWarnings}>
          {preview.warnings.map((warning) => (
            <li className="notice warning" key={warning}>
              {warnings[warning] ?? word(`plWarn_${warning}`, warning)}
            </li>
          ))}
        </ul>
      )}
      {method === 'credit' && <p className="notice warning">{t.plCreditWarning}</p>}
      <Facts
        rows={[
          [t.plCompanyId, <Id key="id">{proposal.businessRef}</Id>],
          !!company && [t.plCompanyName, <bdi key="name">{company.name}</bdi>],
          !!company && [t.plLanguage, company.locale === 'ar' ? 'العربية' : 'English'],
          !!company && [t.plCurrency, company.currency],
          !!company && [t.plTimeZone, <Id key="zone">{company.timeZone}</Id>],
          !!company && [t.plRegion, company.region],
          !!reason && [t.plReason, <bdi key="reason">{reason}</bdi>],
          !!method && [t.plPayment, word(`plMethod_${method}`)],
          !!proposal.terms?.creditDays && [t.plCreditDays, String(proposal.terms.creditDays)],
          !!contact?.email && [
            t.plOwnerContact,
            <Id key="full">{`${contact.name ?? ''} ${contact.email}`}</Id>,
          ],
          preview.recipient && [t.plRecipient, <Id key="to">{preview.recipient.email}</Id>],
          preview.plan !== null && [t.plPlan, <bdi key="plan">{preview.plan}</bdi>],
          preview.listPriceMinor !== preview.amountMinor && [t.plListPrice, price(preview.listPriceMinor)],
          preview.discountMinor ? [t.plDiscount, price(preview.discountMinor)] : null,
          preview.amountMinor !== preview.totalMinor && [t.plAmount, price(preview.amountMinor)],
          !!preview.taxMinor && [t.plTax, price(preview.taxMinor)],
          preview.totalMinor !== null && [
            t.plTotal,
            <strong key="total">{price(preview.totalMinor)}</strong>,
          ],
          preview.startsOn !== null &&
            preview.endsBefore !== null && [
              t.plTerm,
              `${day(preview.startsOn)} – ${day(preview.endsBefore)}`,
            ],
          preview.months !== null && [t.plMonths, String(preview.months)],
          preview.limits && [t.plLimits, limits(preview.limits)],
          preview.before && [t.plBefore, limits(preview.before)],
          [t.plEffects, preview.effects.map((effect) => word(`plEffect_${effect}`)).join(' · ')],
          preview.sideEffects.length > 0 && [
            t.plSideEffects,
            preview.sideEffects.map((effect) => word(`plSide_${effect}`)).join(' · '),
          ],
          [t.plDraftedBy, proposal.createdBy === 'operator' ? t.plByOperator : t.plByAssistant],
        ]}
      />
      {preview.proration && (
        <p className="small muted">
          {fill(t.plProration, {
            credit: price(preview.proration.unusedCreditMinor) ?? '',
            price: price(preview.proration.newPriceMinor) ?? '',
            due: price(preview.proration.dueNowMinor) ?? '',
            date: day(preview.proration.previousEnd),
          })}
        </p>
      )}
      {preview.excess.map((one) => (
        <p className="small muted" key={one.measure}>
          {fill(one.perThousandMinor === null ? t.plExcessStops : t.plExcessCharged, {
            measure: one.measure === 'ai' ? t.plExcessAi : t.plExcessMessages,
            included: String(one.included),
            used: String(one.used),
            price: price(one.perThousandMinor) ?? '',
          })}
        </p>
      ))}
      <p className="small muted">
        {fill(t.plVersion, { version: String(proposal.version) })} ·{' '}
        {fill(t.plExpires, { date: date(proposal.expiresAt) })}
      </p>
    </>
  );
}

function Waiting({ view, load, act }: { view: View; load: () => Promise<void>; act: Act }) {
  const t = useText();
  const word = useWords();
  const { run, post, notify, busy } = useSession();
  const { date } = useDays();
  const executors = new Map(view.programs.map((one) => [one.id, one.name]));
  const waiting = view.proposals.filter((one) => one.status === 'awaitingApproval');
  const approved = view.proposals.filter((one) => one.status === 'approved');
  const decide = (proposal: Proposal, body: object) =>
    run(async () => {
      await post(`/api/platform/v1/proposals/${proposal.id}/decision`, {
        version: proposal.version,
        ...body,
      });
      notify('saved');
      await load();
    });
  return (
    <>
      <section className="panel stack" id="waiting" aria-labelledby="waiting-title">
        <PanelHead icon="check" title={<span id="waiting-title">{t.plWaiting}</span>} tone="signal" />
        {!waiting.length && <Empty icon="check" title={t.plWaitingEmpty} />}
        <ul className="lines">
          {waiting.map((proposal) => {
            const fit = view.executors.filter((one) => one.actions.includes(proposal.action));
            return (
              <li className="line line-wraps" key={`${proposal.id}.${proposal.version}`}>
                <div className="stack line-field">
                  <h3>
                    {word(`plAction_${proposal.action}`)}: <bdi>{proposal.preview.businessName}</bdi>
                  </h3>
                  <Terms proposal={proposal} contacts={view.contacts} />
                  <div className="actions">
                    <Fold label={t.plApprove} look="primary">
                      {fit.length ? (
                        <form
                          className="stack"
                          onSubmit={onSend((fields) =>
                            decide(proposal, {
                              decision: 'approve',
                              executorId: text(fields, 'executor'),
                              note: '',
                              proof: proofFrom(fields),
                            }),
                          )}
                        >
                          <p className="muted">{t.plApproveHelp}</p>
                          <label>
                            {t.plExecutor}
                            <select name="executor" required>
                              {fit.map((one) => (
                                <option key={one.id} value={one.id}>
                                  {one.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <ProofFields needsCode={view.needsCode} />
                          <div>
                            <Save>{t.plApprove}</Save>
                          </div>
                        </form>
                      ) : (
                        <p>
                          <Link href="/operator/assistants">{t.plNoExecutorYet}</Link>
                        </p>
                      )}
                    </Fold>
                    <Fold label={t.plDecline} look="quiet">
                      <form
                        className="stack"
                        onSubmit={onSend((fields) =>
                          decide(proposal, {
                            decision: 'decline',
                            executorId: null,
                            note: text(fields, 'note'),
                            proof: proofFrom(fields),
                          }),
                        )}
                      >
                        <label>
                          {t.plNote} ({t.plOptional})
                          <input name="note" maxLength={500} />
                        </label>
                        <ProofFields needsCode={view.needsCode} />
                        <div>
                          <Save>{t.plDecline}</Save>
                        </div>
                      </form>
                    </Fold>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      {approved.length > 0 && (
        <section className="panel stack" aria-labelledby="approved-title">
          <PanelHead icon="clock" title={<span id="approved-title">{t.plApproved}</span>} />
          <ul className="lines">
            {approved.map((proposal) => (
              <li className="line line-wraps" key={proposal.id}>
                <div className="stack tight line-field">
                  <strong>
                    {word(`plAction_${proposal.action}`)}: <bdi>{proposal.preview.businessName}</bdi>
                  </strong>
                  <span className="small muted">
                    {t.plApprovalRef} <Id>{proposal.approval!.approvalRef}</Id> · {t.plExecutor}:{' '}
                    <bdi>{executors.get(proposal.approval!.executorId ?? '')}</bdi> ·{' '}
                    {fill(t.plExpires, { date: date(proposal.approval!.expiresAt) })}
                  </span>
                </div>
                <button
                  type="button"
                  className="quiet"
                  disabled={busy}
                  onClick={() =>
                    void act({ action: 'approval-revoke', approvalRef: proposal.approval!.approvalRef })
                  }
                >
                  {t.plWithdraw}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

const groups = [
  'awaitingAcceptance',
  'awaitingPayment',
  'credit',
  'settled',
  'trial',
  'fulfilled',
  'closed',
] as const;
type Group = (typeof groups)[number];

/** Money still to come in. What was given back after an order was carried out is not owed again. */
const owed = (order: Order) =>
  order.dueMinor - order.settledMinor - (order.state === 'fulfilled' ? order.refundedMinor : 0);

/** Which list an order belongs in: money still owed is never filed as done. */
function groupOf(order: Order): Group {
  if (order.state === 'cancelled' || order.state === 'expired') return 'closed';
  if (order.paymentMethod === null) return 'trial';
  if (order.state === 'fulfilled')
    return owed(order) > 0 ? (order.paymentMethod === 'credit' ? 'credit' : 'awaitingPayment') : 'fulfilled';
  if (order.state === 'disputed') return 'awaitingPayment';
  return order.state as Group;
}

function Orders({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const [chosen, setChosen] = useState<Group>();
  const grouped = groups.map(
    (group) => [group, view.orders.filter((one) => groupOf(one) === group)] as const,
  );
  const shown = chosen ?? grouped.find(([, list]) => list.length)?.[0] ?? 'awaitingAcceptance';
  const list = grouped.find(([group]) => group === shown)![1];
  return (
    <section className="panel stack" id="orders" aria-labelledby="orders-title">
      <PanelHead icon="box" title={<span id="orders-title">{t.plOrders}</span>} />
      <div className="switch is-fitted" role="group" aria-label={t.plOrders}>
        {grouped.map(([group, entries]) => (
          <button type="button" key={group} aria-pressed={group === shown} onClick={() => setChosen(group)}>
            {word(`plGroup_${group}`)} <span className="count">{entries.length}</span>
          </button>
        ))}
      </div>
      {!list.length && <p className="muted">{t.plOrdersEmpty}</p>}
      <ul className="lines">
        {list.map((order) => (
          <OrderLine key={order.ref} order={order} view={view} act={act} />
        ))}
      </ul>
    </section>
  );
}

function OrderLine({ order, view, act }: { order: Order; view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const { ask, busy } = useSession();
  const { money: cash, day } = useDays();
  const name = useNames(view);
  const [link, setLink] = useState<{ url: string; name: string; hint?: string }>();
  const open = order.state !== 'cancelled' && order.state !== 'expired';
  const owes = open && owed(order) > 0;
  const notStarted = open && order.state !== 'fulfilled';
  const cancel = async () => {
    const yes = await ask({
      title: t.plCancelOrder,
      detail: fill(t.plCancelOrderAsk, { ref: order.ref }),
      confirm: t.plCancelOrder,
    });
    if (yes) await act({ action: 'order-cancel', order: order.ref });
  };
  return (
    <li className="line line-wraps">
      <div className="stack tight line-field">
        <strong>
          <bdi>{name(order.businessId) ?? order.businessId}</bdi> · {word(`plAction_${order.action}`)}
          {order.plan && (
            <>
              {' '}
              · <bdi>{order.plan}</bdi>
            </>
          )}
        </strong>
        <State tone={order.state === 'fulfilled' ? 'good' : order.state === 'disputed' ? 'bad' : 'off'}>
          {word(`plOrderState_${order.state}`)}
        </State>
        <span className="small muted">
          <Id>{order.ref}</Id> · {order.accepted ? t.plTermsAccepted : t.plNotAccepted}
        </span>
        {order.paymentMethod !== null && (
          <span className="small">
            {t.plDue} {cash(order.dueMinor, order.currency)} · {t.plSettled}{' '}
            {cash(order.settledMinor, order.currency)}
            {order.uncheckedMinor > 0 && ` · ${t.plUnchecked} ${cash(order.uncheckedMinor, order.currency)}`}
            {order.refundedMinor > 0 && ` · ${t.plRefunded} ${cash(order.refundedMinor, order.currency)}`}
          </span>
        )}
        {order.balanceDueOn && owes && (
          <span className="small">{fill(t.plBalanceDue, { date: day(order.balanceDueOn) })}</span>
        )}
      </div>
      {open && (notStarted || owes) && (
        <div className="actions">
          {!order.accepted && (
            <>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() =>
                  void act(
                    { action: 'acceptance-link', of: { kind: 'order', order: order.ref } },
                    ({ url }) => setLink({ url, name: t.plTermsLink, hint: t.plTermsLinkHelp }),
                  )
                }
              >
                {t.plTermsLink}
              </button>
              <Fold label={t.plRecordYes} look="text">
                <form
                  className="stack"
                  onSubmit={onSend((fields) =>
                    act({
                      action: 'acceptance-record',
                      record: {
                        of: { kind: 'order', order: order.ref },
                        name: text(fields, 'name'),
                        reference: text(fields, 'reference'),
                      },
                    }),
                  )}
                >
                  <label>
                    {t.plAcceptedName}
                    <input name="name" maxLength={120} required />
                  </label>
                  <label>
                    {t.plYesReference}
                    <input name="reference" minLength={3} maxLength={500} required />
                  </label>
                  <div>
                    <Save>{t.plSaveYes}</Save>
                  </div>
                </form>
              </Fold>
            </>
          )}
          {owes && (
            <Fold label={t.plRecordPayment} look="quiet">
              <form
                className="stack"
                onSubmit={onSend((fields) =>
                  act({
                    action: 'payment-record',
                    receipt: {
                      order: order.ref,
                      amountMinor: money(fields, 'amount', order.currency),
                      currency: order.currency,
                      receivedOn: text(fields, 'receivedOn'),
                      method: text(fields, 'method'),
                      reference: text(fields, 'reference'),
                      invoice: text(fields, 'invoice'),
                      evidence: text(fields, 'evidence'),
                    },
                  }),
                )}
              >
                <div className="fields">
                  <label>
                    {t.plPaymentAmount} ({order.currency})
                    <input name="amount" inputMode="decimal" dir="ltr" required />
                  </label>
                  <label>
                    {t.plReceivedOn}
                    <input type="date" name="receivedOn" defaultValue={today()} required />
                  </label>
                  <label>
                    {t.plMethod}
                    <select name="method" defaultValue="bank">
                      {['bank', 'cash', 'online', 'card', 'other'].map((method) => (
                        <option key={method} value={method}>
                          {word(`plMethod_${method}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t.plReference}
                    <input name="reference" minLength={3} maxLength={120} dir="ltr" required />
                  </label>
                  <label>
                    {t.plInvoice} ({t.plOptional})
                    <input name="invoice" maxLength={120} dir="ltr" />
                  </label>
                </div>
                <label>
                  {t.plEvidence}
                  <input name="evidence" minLength={3} maxLength={500} required />
                </label>
                <p className="small muted">{t.plEvidenceHelp}</p>
                <div>
                  <Save>{t.plSavePayment}</Save>
                </div>
              </form>
            </Fold>
          )}
          {owes && order.accepted && view.cardPayments && order.paymentMethod === 'card' && (
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() =>
                void act({ action: 'payment-link', order: order.ref }, ({ url }) =>
                  setLink({ url, name: t.plCardPage, hint: t.plCardPageHelp }),
                )
              }
            >
              {t.plCardPage}
            </button>
          )}
          {notStarted && (
            <button type="button" className="text" disabled={busy} onClick={() => void cancel()}>
              {t.plCancelOrder}
            </button>
          )}
        </div>
      )}
      {link && <LinkToShare value={link.url} name={link.name} hint={link.hint} />}
    </li>
  );
}

function Payments({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const { money: cash, day, date } = useDays();
  const name = useNames(view);
  const unchecked = (one: Payment) => !one.checkedAt && !one.rejectedAt && one.source === 'offline';
  const list = [...view.payments].sort((a, b) => Number(unchecked(b)) - Number(unchecked(a)));
  return (
    <section className="panel stack" id="payments" aria-labelledby="payments-title">
      <PanelHead icon="coins" title={<span id="payments-title">{t.plPayments}</span>} />
      {!list.length && <p className="muted">{t.plPaymentsEmpty}</p>}
      <ul className="lines">
        {list.map((payment) => (
          <li className="line line-wraps" key={payment.id}>
            <div className="stack tight line-field">
              <strong>
                {cash(payment.amount, payment.currency)} ·{' '}
                <bdi>{name(payment.business) ?? payment.business}</bdi>
              </strong>
              <State
                tone={payment.rejectedAt || payment.disputedAt ? 'bad' : payment.checkedAt ? 'good' : 'off'}
              >
                {payment.rejectedAt
                  ? fill(t.plRejected, { reason: payment.rejectedReason ?? '' })
                  : payment.disputedAt
                    ? t.plDisputedTag
                    : unchecked(payment)
                      ? t.plAwaitingCheck
                      : payment.checkedAt
                        ? fill(t.plCheckedOn, { date: date(payment.checkedAt) })
                        : t.plChecked}
              </State>
              <span className="small muted">
                {word(`plSource_${payment.source}`)} · {day(payment.receivedOn)} ·{' '}
                <Id>{payment.reference}</Id> · <Id>{payment.order}</Id>
                {payment.invoice && (
                  <>
                    {' '}
                    · <Id>{payment.invoice}</Id>
                  </>
                )}
              </span>
              {payment.evidence && <bdi className="small">{payment.evidence}</bdi>}
              {payment.refunded > 0 && (
                <span className="small">
                  {t.plRefunded} {cash(payment.refunded, payment.currency)}
                </span>
              )}
            </div>
            {unchecked(payment) &&
              (payment.recordedBy === view.me ? (
                <p className="small muted">{t.plCheckOwn}</p>
              ) : (
                <div className="actions">
                  <Fold label={t.plConfirmReceived} look="quiet">
                    <form
                      className="stack"
                      onSubmit={onSend((fields) =>
                        act({
                          action: 'payment-check',
                          id: payment.id,
                          accept: true,
                          proof: proofFrom(fields),
                        }),
                      )}
                    >
                      <ProofFields needsCode={view.needsCode} />
                      <div>
                        <Save>{t.plConfirmReceived}</Save>
                      </div>
                    </form>
                  </Fold>
                  <Fold label={t.plReject} look="text">
                    <form
                      className="stack"
                      onSubmit={onSend((fields) =>
                        act({
                          action: 'payment-check',
                          id: payment.id,
                          accept: false,
                          reason: text(fields, 'reason'),
                          proof: proofFrom(fields),
                        }),
                      )}
                    >
                      <label>
                        {t.plReason}
                        <input name="reason" minLength={3} maxLength={300} required />
                      </label>
                      <ProofFields needsCode={view.needsCode} />
                      <div>
                        <Save className="danger">{t.plReject}</Save>
                      </div>
                    </form>
                  </Fold>
                </div>
              ))}
            {payment.checkedAt && !payment.rejectedAt && (
              <div className="actions">
                <Fold label={t.plRefund} look="text">
                  <form
                    className="stack"
                    onSubmit={onSend((fields) =>
                      act({
                        action: 'payment-refund',
                        id: payment.id,
                        amountMinor: money(fields, 'amount', payment.currency),
                        proof: proofFrom(fields),
                      }),
                    )}
                  >
                    <p className="muted">{t.plRefundHelp}</p>
                    <label>
                      {t.plRefundAmount} ({payment.currency})
                      <input name="amount" inputMode="decimal" dir="ltr" required />
                    </label>
                    <ProofFields needsCode={view.needsCode} />
                    <div>
                      <Save>{t.plRefund}</Save>
                    </div>
                  </form>
                </Fold>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Work that waits for something else goes on by itself, so trying again would change nothing. */
const waitsAlone = [
  'awaitingAcceptance',
  'awaitingPayment',
  'waitingForStartDate',
  'waitingForDelivery',
  'handOverNeeded',
];

function Operations({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const { ask, busy } = useSession();
  const { date } = useDays();
  const name = useNames(view);
  const close = async (operation: Operation) => {
    const yes = await ask({ title: t.plCloseOp, detail: t.plCloseOpAsk, confirm: t.plCloseOp });
    if (yes) await act({ action: 'operation-steer', id: operation.operationId, how: 'close' });
  };
  return (
    <section className="panel stack" id="operations" aria-labelledby="operations-title">
      <PanelHead icon="route" title={<span id="operations-title">{t.plOperations}</span>} />
      {!view.operations.length && <p className="muted">{t.plOperationsEmpty}</p>}
      <ul className="lines">
        {view.operations.map((operation) => {
          const stuck = operation.status === 'blocked' || operation.status === 'failed';
          const final = (finalReasons as readonly string[]).includes(operation.reason ?? '');
          return (
            <li className="line line-wraps" key={operation.operationId}>
              <div className="stack tight line-field">
                <strong>
                  {word(`plAction_${operation.action}`)}:{' '}
                  <bdi>{name(operation.businessRef) ?? operation.businessRef}</bdi>
                </strong>
                <State
                  tone={
                    operation.status === 'succeeded' ? 'good' : operation.status === 'failed' ? 'bad' : 'off'
                  }
                >
                  {word(`plOp_${operation.status}`)}
                </State>
                {operation.reason && (
                  <span className="small">
                    {word(operation.reason === 'changed' ? 'plReason_changed' : operation.reason)}
                  </span>
                )}
                <ol className="tags" aria-label={t.plOperations}>
                  {operation.steps.map((step) => (
                    <li key={step.name}>
                      {word(`plStep_${step.name}`)}: {word(`plStepState_${step.status}`)}
                    </li>
                  ))}
                </ol>
                <span className="small muted">
                  <Id>{operation.operationId}</Id> · {t.plCorrelation} <Id>{operation.correlationId}</Id> ·{' '}
                  {date(operation.createdAt)}
                </span>
              </div>
              {stuck && operation.reason !== 'closedByOperator' && (
                <div className="actions">
                  {!final && !waitsAlone.includes(operation.reason ?? '') && (
                    <button
                      type="button"
                      className="quiet"
                      disabled={busy}
                      onClick={() =>
                        void act({ action: 'operation-steer', id: operation.operationId, how: 'resume' })
                      }
                    >
                      {t.plResume}
                    </button>
                  )}
                  {operation.reason === 'handOverNeeded' && (
                    <>
                      <Link
                        className="button quiet"
                        href={`/operator/delivery?business=${operation.businessRef}`}
                      >
                        {t.plDelivery}
                      </Link>
                      <button
                        type="button"
                        className="quiet"
                        disabled={busy}
                        onClick={() =>
                          void act({ action: 'operation-steer', id: operation.operationId, how: 'handover' })
                        }
                      >
                        {t.plHandover}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="text"
                    disabled={busy}
                    onClick={() => void close(operation)}
                  >
                    {t.plCloseOp}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Aside({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const { money: cash, date } = useDays();
  if (!view.providerEvents.length) return null;
  return (
    <section className="panel stack" aria-labelledby="aside-title">
      <PanelHead icon="alert" title={<span id="aside-title">{t.plProviderAside}</span>} tone="danger" />
      <p className="small muted">{t.plProviderAsideHelp}</p>
      <ul className="lines">
        {view.providerEvents.map((event) => (
          <li className="line line-wraps" key={event.id}>
            <div className="stack tight line-field">
              <strong>
                <Id>{event.type}</Id>
                {event.amount !== null &&
                  event.currency &&
                  ` · ${cash(event.amount, event.currency.toUpperCase())}`}
              </strong>
              <span className="small muted">
                {word(event.reason)} · <Id>{event.id}</Id>
                {event.order && (
                  <>
                    {' '}
                    · <Id>{event.order}</Id>
                  </>
                )}{' '}
                · {date(event.happenedAt)}
              </span>
            </div>
            <div className="actions">
              <Fold label={t.plReviewed} look="quiet">
                <form
                  className="stack"
                  onSubmit={onSend((fields) =>
                    act({ action: 'event-review', id: event.id, note: text(fields, 'note') }),
                  )}
                >
                  <label>
                    {t.plNote}
                    <input name="note" minLength={3} maxLength={300} required />
                  </label>
                  <div>
                    <Save>{t.plReviewed}</Save>
                  </div>
                </form>
              </Fold>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Contacts({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const { ask, busy } = useSession();
  const name = useNames(view);
  const remove = async (ref: string) => {
    const yes = await ask({
      title: t.plRemoveContact,
      detail: t.plRemoveContactAsk,
      confirm: t.plRemoveContact,
    });
    if (yes) await act({ action: 'contact-remove', ref });
  };
  return (
    <section className="panel stack" id="contacts" aria-labelledby="contacts-title">
      <PanelHead icon="users" title={<span id="contacts-title">{t.plContacts}</span>} />
      <p className="small muted">{t.plContactsHelp}</p>
      {!view.contacts.length && <p className="muted">{t.plContactsEmpty}</p>}
      <ul className="lines">
        {view.contacts.map((contact) => (
          <li className="line line-wraps" key={contact.ref}>
            <div className="stack tight line-field">
              <strong>
                <bdi>{contact.name}</bdi> · <Id>{contact.email}</Id>
              </strong>
              <span className="small muted">
                <bdi>{contact.business ? (name(contact.business) ?? contact.business) : t.plNewBusiness}</bdi>{' '}
                · <bdi>{contact.verification}</bdi>
              </span>
            </div>
            <button type="button" className="text" disabled={busy} onClick={() => void remove(contact.ref)}>
              {t.plRemoveContact}
            </button>
          </li>
        ))}
      </ul>
      <Fold label={t.plAddContact} icon="plus" look="quiet">
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const fields = new FormData(form);
            void act({
              action: 'contact-save',
              email: text(fields, 'email'),
              name: text(fields, 'name'),
              business: text(fields, 'business') || null,
              verification: text(fields, 'verification'),
            }).then((done) => done && form.reset());
          }}
        >
          <div className="fields">
            <label>
              {t.plName}
              <input name="name" maxLength={120} required />
            </label>
            <label>
              {t.plEmail}
              <input type="email" name="email" maxLength={254} dir="ltr" required />
            </label>
            <label>
              {t.plContactBusiness}
              <select name="business" defaultValue="">
                <option value="">{t.plNewBusiness}</option>
                {view.businesses.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            {t.plVerification}
            <input name="verification" minLength={3} maxLength={300} required />
          </label>
          <div>
            <Save>{t.plSaveContact}</Save>
          </div>
        </form>
      </Fold>
    </section>
  );
}

const paying: Action[] = ['activate', 'renew', 'changePlan'];

/** The same change a program could propose, filled in by a person. The service works out the terms either way. */
function Prepare({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const { notify } = useSession();
  const [action, setAction] = useState<Action>('onboard');
  const [business, setBusiness] = useState('');
  const [planId, setPlanId] = useState('');
  const [trial, setTrial] = useState(false);
  const [method, setMethod] = useState('bank');

  const fresh = action === 'onboard' || action === 'create';
  const onTrial = action === 'trial' || (action === 'onboard' && trial);
  const paid = paying.includes(action) || (action === 'onboard' && !trial);
  const planned = paid && action !== 'renew';
  const period = view.plans.find((plan) => plan.id === planId)?.period ?? 'month';
  const plan = view.plans.find((one) => one.id === planId);
  const contacts = view.contacts.filter((one) =>
    fresh ? !one.business : !one.business || one.business === business,
  );
  const needsContact = action === 'onboard' || action === 'invite';

  const draftFrom = (fields: FormData) => {
    const draft: Record<string, unknown> = { action };
    const number = (name: string) => (text(fields, name) ? whole(fields, name) : undefined);
    if (fresh)
      draft.company = {
        name: text(fields, 'companyName'),
        locale: text(fields, 'locale'),
        currency: text(fields, 'companyCurrency'),
        timeZone: text(fields, 'timeZone'),
        region: text(fields, 'region'),
      };
    else draft.businessId = business;
    if (needsContact || action === 'create') draft.ownerRef = text(fields, 'ownerRef') || undefined;
    if (onTrial) draft.trialDays = whole(fields, 'trialDays');
    if (onTrial || (planned && paid)) draft.seats = whole(fields, 'seats');
    if (action === 'renew') draft.seats = number('seats');
    if (action === 'onboard' || action === 'activate') {
      draft.channels = number('channels') ?? null;
      draft.whatsappNumbers = number('whatsappNumbers') ?? null;
    }
    if (planned) {
      draft.plan = plan?.id;
      draft.period = period;
    }
    if (paid) {
      const currency = plan?.currency ?? text(fields, 'currency');
      draft.months = number('months');
      if (text(fields, 'amount')) {
        draft.amountMinor = money(fields, 'amount', currency);
      }
      draft.currency = currency;
      draft.taxMinor = money(fields, 'tax', currency);
      draft.paymentMethod = method;
      if (method === 'credit') draft.creditDays = whole(fields, 'creditDays');
    }
    if (action === 'activate' || (action === 'onboard' && !trial)) {
      draft.startsOn = text(fields, 'startsOn') || undefined;
      draft.endsBefore = text(fields, 'endsBefore') || undefined;
    }
    if (action === 'setLimits') {
      draft.seats = number('seats') ?? null;
      draft.channels = number('channels') ?? null;
      draft.whatsappNumbers = number('whatsappNumbers') ?? null;
    }
    if (action === 'suspend') draft.reason = text(fields, 'reason');
    return draft;
  };

  const counted = (name: string, label: string, required: boolean, least = 1) => (
    <label>
      {label}
      {!required && ` (${t.plOptional})`}
      <input type="number" name={name} min={least} max={1000} required={required} inputMode="numeric" />
    </label>
  );

  return (
    <section className="panel stack" id="prepare" aria-labelledby="prepare-title">
      <PanelHead icon="edit" title={<span id="prepare-title">{t.plPrepare}</span>} />
      <p className="small muted">{t.plPrepareHelp}</p>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          void act({ action: 'propose', draft: draftFrom(new FormData(event.currentTarget)) }, () =>
            notify('plProposed'),
          );
        }}
      >
        <div className="fields">
          <label>
            {t.plActionLabel}
            <select value={action} onChange={(event) => setAction(event.target.value as Action)}>
              {actions.map((one) => (
                <option key={one} value={one}>
                  {word(`plAction_${one}`)}
                </option>
              ))}
            </select>
          </label>
          {!fresh && (
            <label>
              {t.plBusiness}
              <select value={business} onChange={(event) => setBusiness(event.target.value)} required>
                <option value="">{t.plChoose}</option>
                {view.businesses.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(needsContact || action === 'create') && (
            <label>
              {t.plOwnerContact}
              {action === 'create' && ` (${t.plOptional})`}
              <select name="ownerRef" required={needsContact}>
                {action === 'create' && <option value="">{t.plNone}</option>}
                {contacts.map((one) => (
                  <option key={one.ref} value={one.ref}>
                    {one.name} · {one.email}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {needsContact && !contacts.length && (
          <p className="notice warning">
            <a href="#contacts">{t.plNoContacts}</a>
          </p>
        )}
        {fresh && (
          <div className="fields">
            <label>
              {t.plCompanyName}
              <input name="companyName" minLength={2} maxLength={120} required />
            </label>
            <label>
              {t.plLanguage}
              <select name="locale" defaultValue="en">
                <option value="en">{t.plEnglish}</option>
                <option value="ar">{t.plArabic}</option>
              </select>
            </label>
            <label>
              {t.plCurrency}
              <select name="companyCurrency" defaultValue="USD">
                <CurrencyOptions />
              </select>
            </label>
            <label>
              {t.plTimeZone}
              <input name="timeZone" defaultValue={zone} dir="ltr" required />
            </label>
            <label>
              {t.plRegion}
              <input name="region" minLength={2} maxLength={60} required />
            </label>
          </div>
        )}
        {action === 'onboard' && (
          <label className="toggle">
            <input type="checkbox" checked={trial} onChange={(event) => setTrial(event.target.checked)} />
            {t.plAction_trial}
          </label>
        )}
        {planned && !view.plans.length && (
          <p className="notice warning">
            <Link href="/operator/plans">{t.plNoPlans}</Link>
          </p>
        )}
        <div className="fields">
          {onTrial && (
            <label>
              {t.plTrialDays}
              <input
                type="number"
                name="trialDays"
                min={1}
                max={view.trialDays}
                defaultValue={view.trialDays}
                required
              />
            </label>
          )}
          {planned && (
            <label>
              {t.plPlan}
              <select value={planId} onChange={(event) => setPlanId(event.target.value)} required>
                <option value="">{t.plNone}</option>
                {view.plans.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name} · {one.currency} · {word(`plPeriod_${one.period}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === 'renew' && (
            <label>
              {t.plCurrency}
              <select name="currency" defaultValue="USD">
                <CurrencyOptions />
              </select>
            </label>
          )}
          {(onTrial || (planned && paid)) && counted('seats', t.plSeats, true)}
          {action === 'renew' && counted('seats', t.plSeats, false)}
          {action === 'setLimits' && counted('seats', t.plSeats, false)}
          {(action === 'onboard' || action === 'activate' || action === 'setLimits') && (
            <>
              {counted('channels', t.plChannels, false)}
              {counted('whatsappNumbers', t.plNumbers, false, 0)}
            </>
          )}
        </div>
        {paid && (
          <div className="fields">
            <label>
              {t.plMonths}
              {action !== 'onboard' && ` (${t.plOptional})`}
              <input type="number" name="months" min={1} max={36} />
            </label>
            <label>
              {t.plPriceAmount}
              <input name="amount" inputMode="decimal" dir="ltr" required={action !== 'onboard'} />
            </label>
            <label>
              {t.plTaxAmount}
              <input name="tax" inputMode="decimal" dir="ltr" defaultValue="0" />
            </label>
            <label>
              {t.plMethod}
              <select value={method} onChange={(event) => setMethod(event.target.value)}>
                {['bank', 'card', 'cash', 'online', 'other', 'credit'].map((one) => (
                  <option key={one} value={one}>
                    {word(`plMethod_${one}`)}
                  </option>
                ))}
              </select>
            </label>
            {method === 'credit' && (
              <label>
                {t.plCreditDays}
                <input type="number" name="creditDays" min={1} max={view.creditDaysMax} required />
              </label>
            )}
            {(action === 'activate' || action === 'onboard') && (
              <>
                <label>
                  {t.plStartsOn}
                  <input
                    type="date"
                    name="startsOn"
                    defaultValue={today()}
                    required={action === 'activate'}
                  />
                </label>
                <label>
                  {t.plEndsBefore} ({t.plOptional})
                  <input type="date" name="endsBefore" />
                </label>
              </>
            )}
          </div>
        )}
        {paid && action === 'onboard' && <p className="small muted">{t.plPriceHint}</p>}
        {action === 'suspend' && (
          <label>
            {t.plReason}
            <input name="reason" minLength={3} maxLength={300} required />
          </label>
        )}
        <div>
          <Save>{t.plMakeProposal}</Save>
        </div>
      </form>
    </section>
  );
}
