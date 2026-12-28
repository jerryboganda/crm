'use client';

import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import type { OwnerRequest } from '../../src/order-owner';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { initials, Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { useSell } from './order-card';
import { fill, useText } from './preferences';
import { DealLink, Entry, ReasonForm, ReviewHead } from './sales-review';
import { useFormats, useWorkspace } from './session';

const path = '/api/sales?view=owners';

/** Leads to the requests, and is there only while one waits. */
export function OwnersWaiting() {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { value } = useRecord<OwnerRequest[]>(path);
  if (!value?.length) return null;
  return (
    <Link href="/sales/owners" className="setup-prompt waits">
      <span className="sign is-signal">
        <Icon name="users" />
      </span>
      <strong>{t.ownerRequests}</strong>
      <span>{fill(t.toReviewCount, { count: count(value.length) })}</span>
      <Icon name="chevron" size={20} />
    </Link>
  );
}

export function SaleOwners() {
  const t = useText();
  const { value, error, retry } = useRecord<OwnerRequest[]>(path);
  const back = { href: '/sales', label: t.backToSales };
  if (error === 'missing')
    return (
      <Page title={t.ownerRequests} back={back}>
        <Empty icon="lock" title={t.denied} />
      </Page>
    );
  return (
    <Page title={t.ownerRequests} note={t.ownerRequestsHelp} back={back}>
      {error && <LoadFault label={t.loadError} onRetry={retry} />}
      {!value && !error && (
        <div className="panel">
          <Skeleton rows={4} label={t.loading} />
        </div>
      )}
      {value?.length === 0 && <Empty icon="users" title={t.ownerRequestsNone} />}
      <ul className="reviews">
        <AnimatePresence initial={false}>
          {value?.map((request) => (
            <Entry key={request.id}>
              <NewOwner request={request} />
            </Entry>
          ))}
        </AnimatePresence>
      </ul>
    </Page>
  );
}

/** Without a name the sale is nobody's, and initials would invent a person. */
const Face = ({ name }: { name: string | null }) => (
  <span className="avatar" aria-hidden="true">
    {name ? initials(name) : <Icon name="user" size={20} />}
  </span>
);

/** Somebody says that a paid sale is another person's. A manager who did not ask decides. */
function NewOwner({ request }: { request: OwnerRequest }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const sell = useSell();
  const from = request.from ?? t.repNobody;
  const decide = (approve: boolean, reason?: string) =>
    void sell({ action: 'decide-owner', request: request.id, approve, reason });
  return (
    <>
      <div className="review-facts">
        <ReviewHead
          sum={money(request.amount, request.currency)}
          customer={request.customer}
          order={request.ref}
        >
          <DealLink {...request} />
        </ReviewHead>
        <p className="hand-to">
          <Face name={request.from} />
          <Icon name="arrow" size={20} />
          <Face name={request.to} />
          <strong>{fill(t.ownerMove, { from, to: request.to })}</strong>
        </p>
        <blockquote dir="auto">{request.reason}</blockquote>
        <p className="small muted">
          {fill(t.ownerAskedBy, { name: request.asked_by, time: date(request.asked_at) })}
        </p>
      </div>
      <div className="review-decide">
        {request.may ? (
          <>
            <button className="primary" disabled={busy} onClick={() => decide(true)}>
              <Icon name="check" size={20} />
              {t.ownerApprove}
            </button>
            <ReasonForm
              label={t.ownerRefuse}
              question={t.ownerRefuseWhy}
              onSubmit={(reason) => decide(false, reason)}
            />
          </>
        ) : (
          <p className="hint">{t.ownerNotYours}</p>
        )}
      </div>
    </>
  );
}
