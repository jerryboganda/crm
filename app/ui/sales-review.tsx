'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import type { PaymentClaim, RepairItem, Repairs, WaitingPayment } from '../../src/repair';
import type { SalesOverview } from '../../src/sales';
import type { en } from '../language';
import { OrderName, ProofLink } from './claims';
import { load, useRecord } from './data';
import { Page } from './frame';
import { PaymentFields, paymentIn, paymentMethods, useSell } from './order-card';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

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
  const { date } = useFormats(active.time_zone);
  const sell = useSell();
  const back = (
    <Link href="/sales" className="line-link">
      {t.sales}
    </Link>
  );
  if (error === 'missing')
    return (
      <section className="panel stack">
        <h1>{t.toReview}</h1>
        <p>{t.denied}</p>
        {back}
      </section>
    );
  return (
    <Page title={t.toReview} note={t.toReviewHelp} actions={back}>
      {error && (
        <div role="alert" className="row">
          <p>{t.loadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {!value.claims.length && !value.payments.length && !value.issues.length && (
            <p>{t.nothingToReview}</p>
          )}
          <Group title={t.claimsTitle} count={value.claims.length}>
            {value.claims.map((claim) => (
              <Entry key={claim.id}>
                <Claim claim={claim} />
              </Entry>
            ))}
          </Group>
          <Group title={t.recordedByHand} count={value.payments.length}>
            {value.payments.map((payment) => (
              <Entry key={payment.id}>
                <Recorded payment={payment} />
              </Entry>
            ))}
          </Group>
          <Group title={t.siteReports} count={value.issues.length}>
            {value.issues.map((issue) => (
              <Entry key={issue.id}>
                <Report issue={issue} />
              </Entry>
            ))}
          </Group>
          {value.site && (
            <section className="section" aria-label={t.compareSite}>
              <p className="small muted">
                {value.site.synced_at
                  ? fill(t.lastCompared, { time: date(value.site.synced_at) })
                  : t.neverCompared}
                {value.site.sync_failure && ` ${t.compareFailed}`}
              </p>
              <div>
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() => void sell({ action: 'reconcile' }, 'comparing')}
                >
                  {t.compareSite}
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </Page>
  );
}

/** Stays until its last entry has left, so the final decision is seen to land. */
function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (!count) return null;
  return (
    <section className="section" aria-label={title}>
      <h2>{title}</h2>
      <ul className="reviews">
        <AnimatePresence initial={false}>{children}</AnimatePresence>
      </ul>
    </section>
  );
}

export const Entry = ({ children }: { children: ReactNode }) => (
  <m.li className="panel stack" layout exit={{ opacity: 0, x: 24 }}>
    {children}
  </m.li>
);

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
    <strong dir="auto">{name}</strong>
  );
}

export function ReasonForm({
  label,
  question,
  onSubmit,
}: {
  label: string;
  question: string;
  onSubmit: (reason: string) => void;
}) {
  const { busy } = useWorkspace();
  return (
    <details>
      <summary>{label}</summary>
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
            {label}
          </button>
        </div>
      </form>
    </details>
  );
}

/** Confirms a payment. The website may have reported one that looks the same, and only a person can tell. */
function useConfirm() {
  const t = useText();
  const { run, post, refresh, notify, ask } = useWorkspace();
  return (actionFor: (separate?: true) => object) =>
    void run(async () => {
      try {
        await post('/api/sales', actionFor());
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'matchingOnline') throw error;
        if (!(await ask({ title: t.twoPayments, confirm: t.countBoth }))) return;
        await post('/api/sales', actionFor(true));
      }
      await refresh();
      notify('saved');
    });
}

/** The customer's word. Whoever looked either found the payment or says why there is none. */
function Claim({ claim }: { claim: PaymentClaim }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const sell = useSell();
  const confirm = useConfirm();
  return (
    <>
      <div className="deal-head">
        <DealLink {...claim} />
        <bdi className="money-sum">{money(claim.amount, claim.currency)}</bdi>
      </div>
      <p className="small muted">
        {claim.customer && (
          <>
            <bdi>{claim.customer}</bdi> ·{' '}
          </>
        )}
        <OrderName order={{ ref: claim.ref, reference: null, owner: null }} />
      </p>
      <p>
        {claim.claimed_by === null
          ? fill(t.claimFromAgent, { time: date(claim.claimed_at) })
          : fill(t.claimBy, { name: claim.claimed_by, time: date(claim.claimed_at) })}
      </p>
      {claim.file && <ProofLink file={claim.file} />}
      {claim.mine && <p className="hint">{t.claimMine}</p>}
      <details>
        <summary>{t.claimFound}</summary>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            const found = paymentIn(new FormData(event.currentTarget), active.time_zone);
            confirm((separate) => ({
              action: 'settle-claim',
              claim: claim.id,
              found: { ...found, separate },
            }));
          }}
        >
          <PaymentFields />
          <div>
            <button className="primary" disabled={busy}>
              {t.confirmPayment}
            </button>
          </div>
        </form>
      </details>
      <ReasonForm
        label={t.claimNotFound}
        question={t.claimNotFoundWhy}
        onSubmit={(reason) => void sell({ action: 'settle-claim', claim: claim.id, reason })}
      />
    </>
  );
}

function Recorded({ payment }: { payment: WaitingPayment }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const sell = useSell();
  const confirm = useConfirm();
  return (
    <>
      <div className="deal-head">
        <DealLink {...payment} />
        <bdi className="money-sum">{money(payment.amount, payment.currency)}</bdi>
      </div>
      <dl className="facts">
        <dt>{t.paymentMethod}</dt>
        <dd>{t[paymentMethods[payment.method]]}</dd>
        <dt>{t.paymentReference}</dt>
        <dd>
          <bdi>{payment.reference}</bdi>
        </dd>
        {payment.note && (
          <>
            <dt>{t.note}</dt>
            <dd dir="auto">{payment.note}</dd>
          </>
        )}
      </dl>
      <p className="small muted">
        {fill(t.paidOn, { time: date(payment.paid_at) })}.{' '}
        {fill(t.recordedBy, { name: payment.recorder, time: date(payment.recorded_at) })}.
      </p>
      {payment.file && <ProofLink file={payment.file} />}
      {payment.settled ? (
        <p>{t.alreadyPaid}</p>
      ) : (
        <div>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              confirm((separate) => ({
                action: 'review-payment',
                payment: payment.id,
                approve: true,
                separate,
              }))
            }
          >
            {t.confirmPayment}
          </button>
        </div>
      )}
      <ReasonForm
        label={t.refusePayment}
        question={t.refuseWhy}
        onSubmit={(reason) =>
          void sell({ action: 'review-payment', payment: payment.id, approve: false, reason })
        }
      />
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
      <div className="deal-head">
        <h3>{t[kinds[issue.kind]]}</h3>
        {event?.amount != null && event.currency && (
          <bdi className="money-sum">{money(event.amount, event.currency)}</bdi>
        )}
      </div>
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
            <span className="muted" dir="auto">
              {' '}
              · {deal.customer}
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
      {issue.can.includes('same') && (
        <div>
          <button className="primary" disabled={busy} onClick={() => resolve('same')}>
            {t.sameMoney}
          </button>
        </div>
      )}
      {issue.can.includes('count') &&
        (deal ? (
          <div>
            <button className="quiet" disabled={busy} onClick={() => resolve('count')}>
              {t.countSale}
            </button>
          </div>
        ) : (
          <details>
            <summary>{t.countSale}</summary>
            <DealPicker onPick={(opportunity) => resolve('count', { opportunity })} />
          </details>
        ))}
      <ReasonForm
        label={t.closeReport}
        question={t.closeWhy}
        onSubmit={(reason) => resolve('close', { reason })}
      />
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
        <input
          type="search"
          value={typed}
          maxLength={140}
          placeholder={t.findDeal}
          onChange={(event) => setTyped(event.target.value)}
        />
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
                <strong dir="auto">{deal.name}</strong>
                {deal.customer && (
                  <span className="muted" dir="auto">
                    {' '}
                    · {deal.customer}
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
