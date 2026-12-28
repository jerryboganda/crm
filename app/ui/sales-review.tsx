'use client';

import { AnimatePresence, useIsPresent } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { PaymentClaim, RepairItem, Repairs, WaitingPayment } from '../../src/repair';
import type { SalesOverview } from '../../src/sales';
import type { en } from '../language';
import { orderNumber, OrderName, ProofLink } from './claims';
import { CopyButton } from './copy-field';
import { load, useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PaymentFields, paymentIn, paymentMethods, usePayment, useSell } from './order-card';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useCountUp } from './rolling';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadStroke } from './thread-line';
import { Tick } from './toolbar';

const kinds: Record<RepairItem['kind'], keyof typeof en> = {
  payment: 'issuePayment',
  refund: 'issueRefund',
  duplicate: 'issueDuplicate',
  stock: 'issueStock',
  account: 'issueAccount',
  missing: 'issueMissing',
  connection: 'issueConnection',
};
const reasons: Record<string, keyof typeof en> = {
  inFuture: 'whyInFuture',
  unknownOrder: 'whyUnknownOrder',
  paidManually: 'whyPaidManually',
  currencyDiffers: 'whyCurrency',
  amountDiffers: 'whyAmount',
  tooEarly: 'whyTooEarly',
  beforePayment: 'whyBeforePayment',
  orderReused: 'whyOrderReused',
  maybeManual: 'whyMaybeManual',
  paidTwice: 'whyPaidTwice',
  neverSent: 'whyNeverSent',
  afterExpiry: 'whyAfterExpiry',
  refundDiffers: 'whyRefundDiffers',
  refundTooLarge: 'whyRefundTooLarge',
  oversold: 'whyOversold',
  noPayment: 'whyNoPayment',
  unreadableEvents: 'whyUnreadable',
  unreadable: 'whyUnreadable',
  offerDetails: 'whyOfferDetails',
  unreachable: 'whySilent',
  status: 'whySilent',
  refused: 'whyRefused',
  linkExpired: 'whyLinkExpired',
  accountDiffers: 'whyAccountDiffers',
  accountTaken: 'accountTaken',
  conversionsRefused: 'whyConversions',
  adsRefused: 'whyAds',
};

export function SalesReview() {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { value, error, retry } = useRecord<Repairs>('/api/sales?view=repairs');
  const { date, count } = useFormats(active.time_zone);
  const sell = useSell();
  const back = { href: '/sales', label: t.backToSales };
  if (error === 'missing')
    return (
      <Page title={t.toReview} back={back}>
        <div className="panel">
          <Empty icon="lock" title={t.denied} />
        </div>
      </Page>
    );
  const groups = value
    ? [
        { id: 'claims', title: t.claimsTitle, count: value.claims.length },
        { id: 'recorded', title: t.recordedByHand, count: value.payments.length },
        { id: 'reports', title: t.siteReports, count: value.issues.length },
      ].filter((group) => group.count > 0)
    : [];
  return (
    <Page
      title={t.toReview}
      note={t.toReviewHelp}
      back={back}
      actions={
        value?.site && (
          <div className="compared">
            <button
              className="quiet"
              disabled={busy}
              onClick={() => void sell({ action: 'reconcile' }, 'comparing')}
            >
              <Icon name="refresh" size={20} />
              {t.compareSite}
            </button>
            <p className={`small ${value.site.sync_failure ? 'is-late' : 'muted'}`}>
              {value.site.synced_at
                ? fill(t.lastCompared, { time: date(value.site.synced_at) })
                : t.neverCompared}
              {value.site.sync_failure && ` ${t.compareFailed}`}
            </p>
          </div>
        )
      }
    >
      {error && <LoadFault label={t.loadError} onRetry={retry} />}
      {!value && !error && (
        <div className="panel">
          <Skeleton rows={4} label={t.loading} />
        </div>
      )}
      {value && (
        <>
          {groups.length > 1 && (
            <nav className="jumps" aria-label={t.reviewJump}>
              {groups.map((group) => (
                <a key={group.id} href={`#${group.id}`}>
                  {group.title} <span className="count">{count(group.count)}</span>
                </a>
              ))}
            </nav>
          )}
          {!groups.length && (
            <div className="panel">
              <Empty icon="check" title={t.nothingToReview} />
            </div>
          )}
          <Group id="claims" title={t.claimsTitle} count={value.claims.length}>
            {value.claims.map((claim) => (
              <Entry key={claim.id} {...claim}>
                <Claim claim={claim} />
              </Entry>
            ))}
          </Group>
          <Group id="recorded" title={t.recordedByHand} count={value.payments.length}>
            {value.payments.map((payment) => (
              <Entry key={payment.id} {...payment}>
                <Recorded payment={payment} />
              </Entry>
            ))}
          </Group>
          <Group id="reports" title={t.siteReports} count={value.issues.length}>
            {value.issues.map((issue) => (
              <Entry key={issue.id}>
                <Report issue={issue} />
              </Entry>
            ))}
          </Group>
        </>
      )}
    </Page>
  );
}

/** Stays until its last entry has left, so the final decision is seen to land. */
function Group({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count: number;
  children: ReactNode;
}) {
  const [left, setLeft] = useState(true);
  useEffect(() => {
    if (count) setLeft(false);
  }, [count, left]);
  if (!count && left) return null;
  return (
    <section className="section" id={id} aria-label={title}>
      <h2>{title}</h2>
      <ul className="reviews">
        <AnimatePresence initial={false} onExitComplete={() => setLeft(true)}>
          {children}
        </AnimatePresence>
      </ul>
    </section>
  );
}

/** Tells the entry that its payment is being confirmed. If the entry then leaves, the money has arrived. */
const Confirming = createContext<(work: Promise<boolean>) => void>(() => undefined);

export function Entry({
  amount,
  currency,
  children,
}: {
  amount?: number;
  currency?: string;
  children: ReactNode;
}) {
  const { locale } = usePreferences();
  const box = useRef<HTMLLIElement>(null);
  const [confirming, setConfirming] = useState(false);
  // The money is shown arriving in the room the entry had, so the next one does not jump up to it first.
  const [room, setRoom] = useState(0);
  const here = useIsPresent();
  // The list is read again after the work is done, so the entry leaves a moment later. An entry that is still here
  // after that was kept by the person who was asked about a second payment.
  const follow = (work: Promise<boolean>) => {
    setConfirming(true);
    setRoom(box.current?.offsetHeight ?? 0);
    void work.then((done) => window.setTimeout(() => setConfirming(false), done ? 4000 : 0));
  };
  const paid = confirming && !here && amount !== undefined && currency !== undefined;
  // Whoever decides with the keyboard goes on with the next entry.
  useEffect(() => {
    if (here) return;
    const at = document.activeElement;
    if (at !== document.body && !box.current?.contains(at)) return;
    const next = box.current?.nextElementSibling ?? box.current?.previousElementSibling;
    if (next instanceof HTMLElement) next.focus({ preventScroll: true });
  }, [here]);
  return (
    <m.li
      ref={box}
      className="panel review"
      tabIndex={-1}
      style={paid ? { minHeight: room } : undefined}
      layout
      exit={{ opacity: 0, x: locale === 'ar' ? -12 : 12, transition: { delay: confirming ? 0.9 : 0 } }}
    >
      {paid ? (
        <Paid amount={amount} currency={currency} />
      ) : (
        <Confirming value={follow}>{children}</Confirming>
      )}
    </m.li>
  );
}

function Paid({ amount, currency }: { amount: number; currency: string }) {
  const t = useText();
  const { active } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  // Starts one step after the entry is drawn, because the figure counts from the moment it turns on.
  const [on, setOn] = useState(false);
  useEffect(() => setOn(true), []);
  const shown = useCountUp(amount, on);
  return (
    <div className="review-paid" aria-hidden="true">
      <p>
        <Tick size={28} />
        <bdi className="review-sum">{money(on ? shown : 0, currency)}</bdi>
      </p>
      <div className="threadline">
        <ThreadStroke reached={on ? 1 : 0} />
      </div>
      <p className="small muted">{t.received}</p>
    </div>
  );
}

export function DealLink({
  conversation,
  opportunity,
  name,
  open,
}: Record<'conversation' | 'name', string> & { opportunity?: string; open: boolean }) {
  return open ? (
    <Link href={conversationLink(conversation, 'all', opportunity)} prefetch={false} dir="auto">
      {name}
    </Link>
  ) : (
    <strong>
      <bdi>{name}</bdi>
    </strong>
  );
}

/** The amount, what it is for and whose it is. The order number can be taken along to the bank's page. */
export function ReviewHead({
  sum,
  customer,
  order,
  children,
}: {
  sum?: ReactNode;
  customer?: string | null;
  order?: string;
  children: ReactNode;
}) {
  return (
    <header className="review-head">
      {sum && <bdi className="review-sum">{sum}</bdi>}
      <div className="review-name">{children}</div>
      {(customer || order) && (
        <p className="small muted">
          {customer && <bdi>{customer}</bdi>}
          {customer && order && ' · '}
          {order && (
            <>
              <OrderName order={{ ref: order, reference: null, owner: null }} />
              <CopyButton value={orderNumber(order)} name={orderNumber(order)} look="icon" />
            </>
          )}
        </p>
      )}
    </header>
  );
}

export function ReasonForm({
  label,
  question,
  confirm = label,
  name,
  onSubmit,
}: {
  label: string;
  question: string;
  /** What the button does that sends the reason, where the label alone does not say it. */
  confirm?: string;
  /** The folds of one entry share it, so that one answer is open at a time. */
  name?: string;
  onSubmit: (reason: string) => void;
}) {
  const { busy } = useWorkspace();
  return (
    <Fold label={label} name={name}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(String(new FormData(event.currentTarget).get('reason')).trim());
        }}
      >
        <label>
          {question}
          <input name="reason" required maxLength={500} pattern=".*\S.*" dir="auto" />
        </label>
        <div>
          <button className="danger" disabled={busy}>
            {confirm}
          </button>
        </div>
      </form>
    </Fold>
  );
}

/** The customer's word. Whoever looked either found the payment or says why there is none. */
function Claim({ claim }: { claim: PaymentClaim }) {
  const t = useText();
  const { active } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const sell = useSell();
  const confirm = usePayment();
  const confirming = useContext(Confirming);
  return (
    <>
      <div className="review-facts">
        <ReviewHead sum={money(claim.amount, claim.currency)} customer={claim.customer} order={claim.ref}>
          <DealLink {...claim} />
        </ReviewHead>
        <p>
          {claim.claimed_by === null
            ? fill(t.claimFromAgent, { time: date(claim.claimed_at) })
            : fill(t.claimBy, { name: claim.claimed_by, time: date(claim.claimed_at) })}
        </p>
        {claim.mine && <p className="hint">{t.claimMine}</p>}
      </div>
      <div className="review-decide">
        {claim.file && <ProofLink file={claim.file} large />}
        <Fold label={t.claimFound} look="primary" icon="coins" name={`claim-${claim.id}`}>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const found = paymentIn(new FormData(event.currentTarget), active.time_zone);
              confirming(
                confirm((sure) => ({
                  action: 'settle-claim',
                  claim: claim.id,
                  found: { ...found, ...sure },
                })),
              );
            }}
          >
            <PaymentFields />
            <div>
              <Save>{t.confirmPayment}</Save>
            </div>
          </form>
        </Fold>
        <ReasonForm
          name={`claim-${claim.id}`}
          label={t.claimNotFound}
          question={t.claimNotFoundWhy}
          confirm={t.claimNotFoundSay}
          onSubmit={(reason) => void sell({ action: 'settle-claim', claim: claim.id, reason })}
        />
      </div>
    </>
  );
}

function Recorded({ payment }: { payment: WaitingPayment }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const sell = useSell();
  const confirm = usePayment();
  const confirming = useContext(Confirming);
  return (
    <>
      <div className="review-facts">
        <ReviewHead sum={money(payment.amount, payment.currency)} order={payment.ref}>
          <DealLink {...payment} />
        </ReviewHead>
        <dl className="facts is-pairs">
          <div>
            <dt>{t.paymentMethod}</dt>
            <dd>{t[paymentMethods[payment.method]]}</dd>
          </div>
          <div>
            <dt>{t.paymentReference}</dt>
            <dd className="with-copy">
              <bdi>{payment.reference}</bdi>
              <CopyButton value={payment.reference} name={payment.reference} look="icon" />
            </dd>
          </div>
          {payment.note && (
            <div>
              <dt>{t.note}</dt>
              <dd>
                <bdi>{payment.note}</bdi>
              </dd>
            </div>
          )}
        </dl>
        <p className="small muted">
          {fill(t.paidOn, { time: date(payment.paid_at) })}.{' '}
          {fill(t.recordedBy, { name: payment.recorder, time: date(payment.recorded_at) })}.
        </p>
        {payment.elsewhere && (
          <p className="notice warning">
            {fill(t.referenceAlso, { method: t[paymentMethods[payment.elsewhere]] })}
          </p>
        )}
        {payment.settled && <p>{t.alreadyPaid}</p>}
      </div>
      <div className="review-decide">
        {payment.file && <ProofLink file={payment.file} large />}
        {!payment.settled && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              confirming(
                confirm((sure) => ({
                  action: 'review-payment',
                  payment: payment.id,
                  approve: true,
                  ...sure,
                })),
              );
            }}
          >
            <Icon name="check" size={20} />
            {t.confirmPayment}
          </button>
        )}
        <ReasonForm
          label={t.refusePayment}
          question={t.refuseWhy}
          confirm={t.refuseThis}
          onSubmit={(reason) =>
            void sell({ action: 'review-payment', payment: payment.id, approve: false, reason })
          }
        />
      </div>
    </>
  );
}

function Report({ issue }: { issue: RepairItem }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const sell = useSell();
  const { event, deal } = issue;
  const resolve = (as: string, more: object = {}) =>
    void sell({ action: 'resolve', issue: issue.id, as, ...more });
  const why = reasons[issue.code];
  return (
    <>
      <div className="review-facts">
        <ReviewHead
          sum={event?.amount != null && event.currency ? money(event.amount, event.currency) : undefined}
        >
          <h3 className="drawn-line">
            <Icon name="alert" size={20} />
            {t[kinds[issue.kind]]}
          </h3>
        </ReviewHead>
        <p>{why ? t[why] : fill(t.whyOther, { code: issue.code })}</p>
        {issue.code === 'offerDetails' && (
          <p>
            <bdi>{issue.subject}</bdi>
          </p>
        )}
        {deal && (
          <p>
            <DealLink {...deal} />
            {deal.customer && (
              <span className="muted">
                {' · '}
                <bdi>{deal.customer}</bdi>
              </span>
            )}
          </p>
        )}
        <p className="small muted">
          {date(event?.at ?? issue.opened_at)}
          {event?.order && (
            <>
              {' '}
              · <bdi>{fill(t.eventNumber, { order: event.order })}</bdi>
            </>
          )}
          {issue.owner && ` · ${fill(t.lookedAfterBy, { name: issue.owner })}`}
        </p>
      </div>
      <div className="review-decide">
        {issue.can.includes('same') && (
          <button className="primary" disabled={busy} onClick={() => resolve('same')}>
            {t.sameMoney}
          </button>
        )}
        {issue.can.includes('count') &&
          (deal ? (
            <button className="quiet" disabled={busy} onClick={() => resolve('count')}>
              {t.countSale}
            </button>
          ) : (
            <Fold label={t.countSale} name={`issue-${issue.id}`}>
              <DealPicker onPick={(opportunity) => resolve('count', { opportunity })} />
            </Fold>
          ))}
        <ReasonForm
          name={`issue-${issue.id}`}
          label={t.closeReport}
          question={t.closeWhy}
          onSubmit={(reason) => resolve('close', { reason })}
        />
      </div>
    </>
  );
}

function DealPicker({ onPick }: { onPick: (opportunity: string) => void }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const [typed, setTyped] = useState('');
  const [found, setFound] = useState<SalesOverview['rows']>();
  const [failed, setFailed] = useState(false);
  const q = typed.trim();
  useEffect(() => {
    setFound(undefined);
    setFailed(false);
    if (!q) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () =>
        load<SalesOverview>(`/api/sales?${new URLSearchParams({ q })}`, active.id, controller.signal)
          .then(({ rows }) => setFound(rows.slice(0, 8)))
          .catch(() => {
            if (!controller.signal.aborted) setFailed(true);
          }),
      250,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [q, active.id]);
  return (
    <div className="stack tight">
      <label>
        {t.belongsTo}
        <span className="search">
          <Icon name="search" size={20} />
          <input
            type="search"
            value={typed}
            maxLength={140}
            placeholder={t.findDeal}
            onChange={(event) => setTyped(event.target.value)}
          />
        </span>
      </label>
      {failed && (
        <div role="alert">
          <p>{t.unavailable}</p>
        </div>
      )}
      <div role="status">{found?.length === 0 && <p className="muted">{t.noDealsMatch}</p>}</div>
      {found && found.length > 0 && (
        <ul className="lines">
          {found.map((deal) => (
            <li key={deal.id} className="line">
              <span>
                <strong>
                  <bdi>{deal.name}</bdi>
                </strong>
                {deal.customer && (
                  <span className="muted">
                    {' · '}
                    <bdi>{deal.customer}</bdi>
                  </span>
                )}
              </span>
              <button
                className="quiet"
                disabled={busy}
                aria-label={`${t.countSale}: ${deal.name}`}
                onClick={() => onPick(deal.id)}
              >
                {t.countSale}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
