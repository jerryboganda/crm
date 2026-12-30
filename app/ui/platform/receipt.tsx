'use client';

import { Icon } from '../icons';
import { PanelHead } from '../panel-head';
import { fill, useText } from '../preferences';
import { State } from '../toolbar';
import { Facts, Id, useDays, useWords } from './shared';

export type Channel = {
  kind: string;
  state: 'connected' | 'attention';
  received: boolean;
  sent: boolean;
  checkedAt: string | null;
};
type Limits = { seats: number | null; channels: number | null; whatsappNumbers: number | null };
export type Receipt = {
  companyId: string;
  companyName: string;
  admin: string | null;
  signInAddress: string;
  setup: string;
  invitedAt: string | null;
  acceptedAt: string | null;
  liveAt: string | null;
  plan: {
    name: string | null;
    from: string | null;
    to: string | null;
    trialEndsAt: string | null;
    payment: string;
  } | null;
  limits: Limits;
  usage: { seats: number; channels: number; whatsappNumbers: number };
  channelTests: Channel[];
  working: string[];
  outstanding: { item: string; responsible: string; blocker: string | null }[];
  supportHours: string | null;
  supportContact: string | null;
  nextReview: string | null;
  environment: string;
  generatedAt: string;
};
export function ChannelList({ channels }: { channels: Channel[] }) {
  const t = useText();
  const word = useWords();
  if (!channels.length) return <p className="muted">{t.plNoChannels}</p>;
  return (
    <ul className="lines">
      {channels.map((channel, at) => (
        <li className="line line-wraps" key={`${channel.kind}.${at}`}>
          <div className="stack tight line-field">
            <span>{word(`plChannel_${channel.kind}`)}</span>
            <span className="small muted">
              {t.plReceived}: {channel.received ? t.plYes : t.plNotYet} · {t.plSent}:{' '}
              {channel.sent ? t.plYes : t.plNotYet}
            </span>
          </div>
          <State tone={channel.state === 'attention' ? 'bad' : 'good'}>
            {channel.state === 'attention' ? t.plAttention : t.plConnected}
          </State>
        </li>
      ))}
    </ul>
  );
}

/** One page for the client. It holds no password, key or link that opens anything. */
export function ReceiptSheet({ receipt }: { receipt: Receipt }) {
  const t = useText();
  const word = useWords();
  const { date, day } = useDays();
  const limits = (value: Limits) =>
    fill(t.plLimitsText, {
      seats: String(value.seats ?? t.plNoLimit),
      channels: String(value.channels ?? t.plNoLimit),
      numbers: String(value.whatsappNumbers ?? t.plNoLimit),
    });
  const plan = receipt.plan;
  return (
    <section className="panel stack receipt" aria-labelledby="receipt-title">
      <PanelHead icon="file" title={<span id="receipt-title">{t.plReceipt}</span>}>
        <button type="button" className="quiet with-icon no-print" onClick={() => window.print()}>
          <Icon name="print" size={20} />
          {t.plPrint}
        </button>
      </PanelHead>
      <p className="small muted">{t.plReceiptHelp}</p>
      {receipt.environment !== 'production' && <p className="notice warning">{t.plSimulated}</p>}
      <Facts
        rows={[
          [t.plCompany, <bdi key="name">{receipt.companyName}</bdi>],
          [t.plCompanyId, <Id key="id">{receipt.companyId}</Id>],
          receipt.admin ? [t.plAdmin, <Id key="admin">{receipt.admin}</Id>] : null,
          [t.plSignInAt, <Id key="at">{receipt.signInAddress}</Id>],
          [t.plStatus, word(`plSetup_${receipt.setup}`)],
          receipt.invitedAt ? [t.plInvitedAt, date(receipt.invitedAt)] : null,
          receipt.acceptedAt ? [t.plAcceptedAt, date(receipt.acceptedAt)] : null,
          receipt.liveAt ? [t.plLiveAt, date(receipt.liveAt)] : null,
          plan?.name ? [t.plPlan, <bdi key="plan">{plan.name}</bdi>] : null,
          plan && plan.from && plan.to ? [t.plTerm, `${date(plan.from)} – ${date(plan.to)}`] : null,
          plan?.trialEndsAt ? [t.plPay_trial, date(plan.trialEndsAt)] : null,
          plan && [t.plPayment, word(`plPay_${plan.payment}`, plan.payment)],
          [t.plLimits, limits(receipt.limits)],
          [
            t.plUsage,
            fill(t.plUsageText, {
              seats: String(receipt.usage.seats),
              channels: String(receipt.usage.channels),
              numbers: String(receipt.usage.whatsappNumbers),
            }),
          ],
          receipt.supportContact
            ? [
                t.plSupport,
                <bdi key="support">{`${receipt.supportContact} · ${receipt.supportHours ?? ''}`}</bdi>,
              ]
            : null,
          receipt.nextReview ? [t.plNextReview, day(receipt.nextReview)] : null,
        ]}
      />
      <h3>{t.plChannelTests}</h3>
      <ChannelList channels={receipt.channelTests} />
      <h3>{t.plOutstanding}</h3>
      {!receipt.outstanding.length && <p className="muted">{t.plNone}</p>}
      <ul className="lines">
        {receipt.outstanding.map((one) => (
          <li className="line line-wraps" key={one.item}>
            <span className="line-field">{word(`plItem_${one.item}`)}</span>
            <span className="small muted">
              {word(`plParty_${one.responsible}`)}
              {one.blocker && ` · ${word(`plBlock_${one.blocker}`)}`}
            </span>
          </li>
        ))}
      </ul>
      <h3>{t.plWorking}</h3>
      <ul className="tags">
        {receipt.working.map((item) => (
          <li key={item}>{word(`plItem_${item}`)}</li>
        ))}
      </ul>
      <p className="small muted">{fill(t.plGenerated, { date: date(receipt.generatedAt) })}</p>
    </section>
  );
}
