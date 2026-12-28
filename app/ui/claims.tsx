'use client';

import { useEffect, useState } from 'react';
import type { ProofFile } from '../../src/claims';
import type { ConversationRecord, Order } from '../../src/records';
import { load } from './data';
import { type FileSummary, useFileAddress, useUpload } from './files';
import { Fold } from './fold';
import { Icon } from './icons';
import { useSell } from './order-card';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';

const isProof = ({ media_type: type }: { media_type: string }) => /^image\/|^application\/pdf$/.test(type);
const unclaimed = (order: Order) =>
  order.status === 'awaiting' && order.claim?.state !== 'open' && order.recorded?.state !== 'waiting';

/** The short form of a number that is too long to read out. Sales finds an order by it. */
export const orderNumber = (ref: string) => ref.slice(0, 8).toUpperCase();

/** What an order is known by. The payment reference and the owner come with the payment. */
export function OrderName({
  order,
}: {
  order: { ref: string; reference: string | null; owner: string | null };
}) {
  const t = useText();
  return (
    <>
      {fill(t.orderNumber, { number: orderNumber(order.ref) })}
      {order.reference && ` · ${fill(t.orderReference, { reference: order.reference })}`}
      {order.owner && ` · ${fill(t.orderOwner, { name: order.owner })}`}
    </>
  );
}

export function ProofLink({ file, large }: { file: ProofFile; large?: boolean }) {
  const t = useText();
  const address = useFileAddress();
  const words = fill(t.proofOpen, { name: file.name });
  if (!large)
    return (
      <a className="line-link" href={address(file.id)} target="_blank" rel="noreferrer">
        {words}
      </a>
    );
  return (
    <a className="proof-large" href={address(file.id)} target="_blank" rel="noreferrer">
      {file.media_type.startsWith('image/') ? (
        <img src={address(file.id)} alt="" width={96} height={96} loading="lazy" />
      ) : (
        <Icon name="file" size={32} />
      )}
      <span>{words}</span>
    </a>
  );
}

function SaysPaidButton({ order, label }: { order: Order; label: string }) {
  const { busy } = useWorkspace();
  const sell = useSell();
  return (
    <button
      type="button"
      className="quiet says-paid"
      disabled={busy}
      onClick={() => void sell({ action: 'claim-payment', ref: order.ref }, 'claimSent')}
    >
      <Icon name="coins" size={20} />
      {label}
    </button>
  );
}

/** One tap beside the reply. Only a customer with more than one unpaid offer needs a choice. */
export function SaysPaid({ record }: { record: ConversationRecord }) {
  const t = useText();
  const { active } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const lost = new Set(record.opportunities.filter(({ stage }) => stage === 'Lost').map(({ id }) => id));
  const orders = record.orders.filter(
    (order) => unclaimed(order) && order.sent_at && !lost.has(order.opportunity_id),
  );
  if (!orders.length) return null;
  if (orders.length === 1) return <SaysPaidButton order={orders[0]} label={t.saysPaid} />;
  return (
    <details className="fold is-quiet" key={orders.length}>
      <summary>
        <Icon name="coins" size={20} />
        {t.saysPaid}
      </summary>
      <div className="stack tight" role="group" aria-label={t.saysPaidWhich}>
        <p className="hint">{t.saysPaidWhich}</p>
        {orders.map((order) => (
          <SaysPaidButton
            key={order.ref}
            order={order}
            label={`\u2068${order.name}\u2069 · ${orderNumber(order.ref)} · ${money(order.amount, order.currency)}`}
          />
        ))}
      </div>
    </details>
  );
}

/** What the customer said about paying, how it ended, and the way to pass it on. */
export function ClaimState({ order, conversation }: { order: Order; conversation: string | null }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  const { claim } = order;
  if (order.status !== 'awaiting')
    return claim?.state === 'verified' && claim.file ? <ProofLink file={claim.file} /> : null;
  if (claim?.state === 'open')
    return (
      <div className="stack tight">
        <p className="small unowned">
          {claim.by === null
            ? fill(t.claimByAgent, { time: date(claim.at) })
            : fill(t.claimOpen, { by: claim.by, time: date(claim.at) })}
        </p>
        {claim.file && <ProofLink file={claim.file} />}
        {!readOnly && conversation && (
          <ProofForm
            key={claim.file?.id}
            order={order.ref}
            conversation={conversation}
            label={claim.file ? t.proofChange : t.proofAdd}
          />
        )}
      </div>
    );
  return (
    <>
      {claim?.state === 'not_found' && (
        <p className="small muted">
          {fill(t.claimMissed, { by: claim.closed_by ?? t.nobody, reason: claim.reason ?? '' })}
        </p>
      )}
      {!readOnly && conversation && unclaimed(order) && order.sent_at && (
        <div>
          <SaysPaidButton order={order} label={t.saysPaid} />
        </div>
      )}
    </>
  );
}

/** A picture or PDF for whoever looks for the payment: one the customer sent here, or one from this device. */
function ProofForm({ order, conversation, label }: { order: string; conversation: string; label: string }) {
  const t = useText();
  const { active, busy, run, post, refresh, notify } = useWorkspace();
  const upload = useUpload(conversation);
  const address = useFileAddress();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<FileSummary[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setFailed(false);
    load<FileSummary[]>(
      `/api/attachments?conversation=${encodeURIComponent(conversation)}`,
      active.id,
      controller.signal,
    )
      .then((found) => setFiles(found.filter(isProof)))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [open, conversation, active.id]);
  const attach = (find: () => Promise<string>) =>
    void run(async () => {
      await post('/api/sales', { action: 'claim-payment', ref: order, attachment: await find() });
      await refresh();
      notify('saved');
    });
  return (
    <Fold label={label} icon="attach" onToggle={setOpen}>
      {open && (
        <div className="stack tight">
          <p className="hint">{t.proofHelp}</p>
          {!files && (
            <p className="small muted" role="status">
              {failed ? t.unavailable : t.loading}
            </p>
          )}
          {files && files.length > 0 && (
            <ul className="lines" aria-label={t.proofHere}>
              {files.map((file) => (
                <li key={file.id} className="line line-wraps">
                  <a className="proof" href={address(file.id)} target="_blank" rel="noreferrer">
                    {file.media_type.startsWith('image/') && (
                      <img src={address(file.id)} alt="" width={56} height={56} loading="lazy" />
                    )}
                    <bdi>{file.name}</bdi>
                  </a>
                  <button
                    className="quiet"
                    disabled={busy}
                    aria-label={`${t.proofUse}: ${file.name}`}
                    onClick={() => attach(async () => file.id)}
                  >
                    {t.proofUse}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="stack tight"
            onSubmit={(event) => {
              event.preventDefault();
              const file = new FormData(event.currentTarget).get('file');
              if (file instanceof File && file.size)
                attach(async () => {
                  if (!isProof({ media_type: file.type })) throw new Error('unsupportedFile');
                  return (await upload(file, file.name)).id;
                });
            }}
          >
            <label>
              {t.proofUpload}
              <input required type="file" name="file" accept="image/*,application/pdf" />
            </label>
            <div>
              <button className="quiet" disabled={busy}>
                {t.addFile}
              </button>
            </div>
          </form>
        </div>
      )}
    </Fold>
  );
}
