'use client';

import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import type { OwnerRequest } from '../../src/order-owner';
import { OrderName } from './claims';
import { useRecord } from './data';
import { Page } from './frame';
import { useSell } from './order-card';
import { fill, useText } from './preferences';
import { DealLink, Entry, ReasonForm } from './sales-review';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const path = '/api/sales?view=owners';

/** Leads to the requests, and is there only while one waits. */
export function OwnersWaiting() {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { value } = useRecord<OwnerRequest[]>(path);
  if (!value?.length) return null;
  return (
    <Link href="/sales/owners" className="setup-prompt">
      <strong>{t.ownerRequests}</strong>
      <span>{fill(t.toReviewCount, { count: count(value.length) })}</span>
    </Link>
  );
}

export function SaleOwners() {
  const t = useText();
  const { value, error, retry } = useRecord<OwnerRequest[]>(path);
  const back = (
    <Link href="/sales" className="line-link">
      {t.sales}
    </Link>
  );
  if (error === 'missing')
    return (
      <section className="panel stack">
        <h1>{t.ownerRequests}</h1>
        <p>{t.denied}</p>
        {back}
      </section>
    );
  return (
    <Page title={t.ownerRequests} note={t.ownerRequestsHelp} actions={back}>
      {error && (
        <div role="alert" className="row">
          <p>{t.loadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value?.length === 0 && <p>{t.ownerRequestsNone}</p>}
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

/** Somebody says that a paid sale is another person's. A manager who did not ask decides. */
function NewOwner({ request }: { request: OwnerRequest }) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const sell = useSell();
  const decide = (approve: boolean, reason?: string) =>
    void sell({ action: 'decide-owner', request: request.id, approve, reason });
  return (
    <>
      <div className="deal-head">
        <DealLink {...request} />
        <bdi className="money-sum">{money(request.amount, request.currency)}</bdi>
      </div>
      <p className="small muted">
        <bdi>{request.customer}</bdi> ·{' '}
        <OrderName order={{ ref: request.ref, reference: null, owner: null }} />
      </p>
      <p>
        <strong>{fill(t.ownerMove, { from: request.from ?? t.repNobody, to: request.to })}</strong>
      </p>
      <p dir="auto">{request.reason}</p>
      <p className="small muted">
        {fill(t.ownerAskedBy, { name: request.asked_by, time: date(request.asked_at) })}
      </p>
      {request.may ? (
        <>
          <div>
            <button className="primary" disabled={busy} onClick={() => decide(true)}>
              {t.ownerApprove}
            </button>
          </div>
          <ReasonForm
            label={t.ownerRefuse}
            question={t.ownerRefuseWhy}
            onSubmit={(reason) => decide(false, reason)}
          />
        </>
      ) : (
        <p className="hint">{t.ownerNotYours}</p>
      )}
    </>
  );
}
