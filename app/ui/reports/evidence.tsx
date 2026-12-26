'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useId, useState, type ReactNode } from 'react';
import type { CampaignNames } from '../../../src/reports/campaigns';
import type { EvidenceVisit, OrderEvidence, SourceDecision } from '../../../src/reports/evidence';
import type { en } from '../../language';
import { conversionNames, conversionStates, conversionWhy } from '../conversion-words';
import { useRecord } from '../data';
import { Page } from '../frame';
import { useSourceName, wayKnown } from '../heard';
import { fill, useChannelName, useText } from '../preferences';
import { conversationLink } from '../queue';
import { useFormats, useWorkspace } from '../session';
import { ThreadLoader } from '../thread-line';
import { proofLabels } from './attribution';
import { journeyLabels } from '../../../src/reports/words';

type Label = keyof typeof en;
const because = {
  ad: 'eviBecauseAd',
  late: 'eviBecauseLate',
  organic: 'eviBecauseOrganic',
  other: 'eviBecauseOther',
  unknown: 'eviBecauseUnknown',
} as const satisfies Record<OrderEvidence['verdict'], Label>;
const choices = {
  campaign: 'eviChooseCampaign',
  organic: 'eviChooseOrganic',
  unknown: 'jUnknown',
  automatic: 'eviAutomatic',
} as const satisfies Record<SourceDecision['choice'], Label>;
/** What a person may need to find the advert again, in the order it narrows down. */
const recorded: [keyof EvidenceVisit, Label][] = [
  ['medium', 'eviMedium'],
  ['headline', 'eviHeadline'],
  ['ad_id', 'eviAd'],
  ['adset_id', 'eviAdset'],
  ['ad_campaign_id', 'eviCampaignId'],
  ['campaign_ref', 'eviRef'],
  ['utm_term', 'eviTerm'],
  ['utm_content', 'eviContent'],
  ['source_url', 'eviPlace'],
  ['landing', 'eviPage'],
  ['click_id', 'eviClick'],
  ['recorded_by', 'eviNotedBy'],
];
const platforms = ['meta', 'google', 'tiktok'];
/** How sure it is that a visit belongs to its campaign. */
const joins = {
  id: 'eviJoinId',
  name: 'eviJoinName',
  person: 'eviJoinPerson',
} as const satisfies Record<NonNullable<EvidenceVisit['joined_by']>, Label>;

export function Evidence() {
  const t = useText();
  const { active } = useWorkspace();
  const params = useSearchParams();
  const ref = params.get('order') ?? '';
  if (active.role !== 'owner' && active.role !== 'manager')
    return (
      <section className="panel stack">
        <h1>{t.overview}</h1>
        <p>{t.denied}</p>
      </section>
    );
  return <Order key={ref} order={ref} list={params.get('list')} />;
}

function Order({
  order,
  list,
}: {
  order: string;
  /** What the list of orders that led here was asked for. */
  list: string | null;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { money, duration } = useFormats(active.time_zone);
  const family = useSourceName();
  const { value, error, retry } = useRecord<OrderEvidence>(
    `/api/attribution?order=${encodeURIComponent(order)}`,
  );
  const back = (
    <Link className="line-link" href={list ? `/overview/records?${list}` : '/overview/campaigns'}>
      {t.recBack}
    </Link>
  );
  if (!value)
    return (
      <Page title={t.eviTitle} actions={back}>
        {error === 'missing' ? (
          <p>{t.eviGone}</p>
        ) : error ? (
          <div role="alert" className="row">
            <p>{t.repLoadError}</p>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        ) : (
          <ThreadLoader label={t.loading} />
        )}
      </Page>
    );
  const { payment, customer, verdict, byHand, journey, campaign, decisions } = value;
  // An unknown source, or one without an ad, is already said in full by the verdict.
  const where = [
    !['unknown', 'direct', 'organic'].includes(journey) && t[journeyLabels[journey]],
    campaign,
    value.proof === 'name' && t.repLikely,
  ].filter((part) => part);
  return (
    <Page
      title={t.eviTitle}
      note={
        <>
          <bdi>{customer.name}</bdi>
          {' · '}
          <bdi>{payment.item}</bdi>
          {' · '}
          <bdi>{money(payment.amount - payment.refunded, payment.currency)}</bdi>
        </>
      }
      actions={back}
    >
      <section className="section">
        <h2>{t[proofLabels[verdict]]}</h2>
        {where.length > 0 && (
          <p>
            {where.map((part, index) => (
              <Fragment key={index}>
                {index > 0 && ' · '}
                <bdi>{part}</bdi>
              </Fragment>
            ))}
          </p>
        )}
        <p className="muted">
          {byHand
            ? fill(t.eviBecauseHand, { name: decisions[0].by })
            : fill(t[because[verdict]], { days: duration(value.window * 1440) })}
        </p>
      </section>
      <Steps evidence={value} />
      {decisions.length > 0 && (
        <section className="section">
          <h2>{t.eviDecisions}</h2>
          <ul className="lines">
            {decisions.map((decision) => (
              <Decision
                key={decision.id}
                decision={decision}
                campaign={decision.family && `${family(decision.family)} · ${decision.campaign}`}
              />
            ))}
          </ul>
        </section>
      )}
      <Match key={decisions[0]?.id ?? 'none'} evidence={value} />
    </Page>
  );
}

function Decision({ decision, campaign }: { decision: SourceDecision; campaign: string | null }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  return (
    <li className="line">
      <span className="stack tight">
        <strong>
          <bdi>{campaign ?? t[choices[decision.choice]]}</bdi>
        </strong>
        <span>
          <bdi>{decision.reason === '[erased]' ? t.eviReasonGone : decision.reason}</bdi>
        </span>
        <span className="small muted">
          <bdi>{decision.by}</bdi>
          {' · '}
          <time dateTime={decision.at}>{date(decision.at)}</time>
        </span>
      </span>
    </li>
  );
}

function Steps({ evidence }: { evidence: OrderEvidence }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const channelName = useChannelName();
  const { visits, conversation, deal, registrations, offer, payment } = evidence;
  const at = (label: Label, time: string) => fill(t[label], { time: date(time) });
  const step = (key: string, name: string, title: ReactNode, lines: (string | null)[]) => (
    <li key={key} className="line">
      <span className="stack tight">
        <span className="small muted">{name}</span>
        {title && <strong>{title}</strong>}
        {lines
          .filter((text) => text !== null)
          .map((text) => (
            <span key={text}>{text}</span>
          ))}
      </span>
    </li>
  );
  return (
    <section className="section">
      <h2>{t.eviSteps}</h2>
      <ol className="lines">
        {visits.length ? (
          visits.map((visit) => <Visit key={visit.id} visit={visit} evidence={evidence} />)
        ) : (
          <li className="line">
            <span className="stack tight">
              <span className="small muted">{t.eviVisit}</span>
              <span>{t.eviNoVisit}</span>
            </span>
          </li>
        )}
        {step(
          'chat',
          t.eviChat,
          <Link href={conversationLink(conversation.id, 'all', deal.id)} prefetch={false}>
            <bdi>{channelName(conversation.channel)}</bdi>
            {conversation.account && conversation.account !== conversation.channel && (
              <>
                {' · '}
                <bdi>{conversation.account}</bdi>
              </>
            )}
          </Link>,
          [at('eviBegan', conversation.startedAt)],
        )}
        {step('deal', t.eviDeal, <bdi>{deal.name}</bdi>, [
          at('eviMade', deal.createdAt),
          deal.qualifiedAt ? at('eviQualified', deal.qualifiedAt) : t.eviNotQualified,
        ])}
        {registrations.map(({ sentAt, usedAt }) =>
          step(`registration ${sentAt}`, t.eviRegister, null, [
            at('eviLinkMade', sentAt),
            usedAt ? at('eviUsed', usedAt) : t.eviUnused,
          ]),
        )}
        {step('offer', t.eviOffer, <bdi>{payment.item}</bdi>, [
          offer.sentAt ? at('eviSent', offer.sentAt) : t.eviNotSent,
          offer.openedAt ? at('eviOpened', offer.openedAt) : t.eviNotOpened,
        ])}
        {step('payment', t.eviPayment, null, [
          at('eviPaidAt', payment.at),
          payment.by === 'website'
            ? t.eviByWebsite
            : payment.approver
              ? fill(t.eviByPerson, { name: payment.approver })
              : t.attPaidByHand,
          payment.reference && `${t.eviReference}: \u2068${payment.reference}\u2069`,
        ])}
        {evidence.reported.map((event) =>
          step(event.name, t.eviMeta, t[conversionNames[event.name]], [
            t[conversionStates[event.state]] + (event.test ? ` · ${t.cvTest}` : ''),
            event.reason && t[conversionWhy[event.reason]],
          ]),
        )}
      </ol>
    </section>
  );
}

function Visit({ visit, evidence }: { visit: EvidenceVisit; evidence: OrderEvidence }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { id } = visit;
  const marks = [
    id === evidence.first && t.attFirst,
    id === evidence.last && t.attLast,
    id === evidence.credited && t.eviCredited,
  ].filter((mark) => mark);
  const details = recorded.flatMap(([name, label]) => (visit[name] ? [[t[label], String(visit[name])]] : []));
  const campaign = visit.joined ?? visit.campaign;
  return (
    <li className="line line-wraps">
      <div className="stack tight">
        <span className="small muted">
          {t.eviVisit}
          {marks.length > 0 && ` · ${marks.join(' · ')}`}
        </span>
        <strong>
          <bdi>
            {['campaign', 'told', 'unknown'].includes(visit.journey)
              ? visit.source
              : t[journeyLabels[visit.journey]]}
          </bdi>
          {campaign && (
            <>
              {' · '}
              <bdi>{campaign}</bdi>
            </>
          )}
        </strong>
        <span>
          <time dateTime={visit.at}>{date(visit.at)}</time>
          {' · '}
          {t[wayKnown[visit.evidence]]}
          {visit.paid && ` · ${t.eviPaid}`}
        </span>
        {visit.joined_by && <span>{t[joins[visit.joined_by]]}</span>}
        {!visit.conversation && <span className="small muted">{t.eviOtherTeam}</span>}
        {details.length > 0 && (
          <details>
            <summary>{t.eviDetails}</summary>
            <dl className="facts">
              {details.map(([label, text]) => (
                <div key={label} className="contents">
                  <dt>{label}</dt>
                  <dd>
                    <bdi>{text}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </div>
    </li>
  );
}

/** Sets the source by hand, or gives the word back to what was recorded. */
function Match({ evidence }: { evidence: OrderEvidence }) {
  const t = useText();
  const { busy, submit, post, refresh, notify } = useWorkspace();
  const { value } = useRecord<CampaignNames>('/api/reports/names');
  const family = useSourceName();
  const help = useId();
  const [choice, setChoice] = useState<SourceDecision['choice']>('campaign');
  const [campaign, setCampaign] = useState('');
  const { decisions, byHand, mayName, ref } = evidence;
  const named = campaign === 'new';
  const families = new Set([...platforms, ...(value?.campaigns.map((known) => known.family) ?? []), 'other']);
  return (
    <details className="section">
      <summary>{t.eviMatch}</summary>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            await post('/api/attribution', {
              ref,
              choice,
              reason: fields.get('reason'),
              seen: decisions[0]?.id ?? null,
              ...(choice === 'campaign' &&
                (named
                  ? { named: { platform: fields.get('platform'), name: fields.get('name') } }
                  : { campaign })),
            });
            await refresh();
            notify('sourceSaved');
          })
        }
      >
        <div className="fields">
          <label>
            {t.eviChoice}
            <select
              value={choice}
              onChange={(event) => setChoice(event.target.value as SourceDecision['choice'])}
            >
              {(Object.keys(choices) as SourceDecision['choice'][])
                .filter((name) => name !== 'automatic' || byHand)
                .map((name) => (
                  <option key={name} value={name}>
                    {t[choices[name]]}
                  </option>
                ))}
            </select>
          </label>
          {choice === 'campaign' && (
            <label>
              {t.repCampaign}
              <select required value={campaign} onChange={(event) => setCampaign(event.target.value)}>
                <option value="">{t.repPickCampaign}</option>
                {value?.campaigns.map(({ id, name, family: platform }) => (
                  <option key={id} value={id}>
                    {name} · {family(platform)}
                  </option>
                ))}
                {mayName && <option value="new">{t.eviOtherCampaign}</option>}
              </select>
            </label>
          )}
          {choice === 'campaign' && named && (
            <>
              <label>
                {t.attPlatform}
                <select name="platform">
                  {[...families].map((name) => (
                    <option key={name} value={name}>
                      {family(name)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t.eviCampaignName}
                <input name="name" required maxLength={200} dir="auto" />
              </label>
            </>
          )}
        </div>
        <label>
          {t.eviReason}
          <input name="reason" required maxLength={400} dir="auto" aria-describedby={help} />
        </label>
        <p id={help} className="hint">
          {t.eviReasonHelp}
        </p>
        <div>
          <button className="primary" disabled={busy}>
            {t.eviSave}
          </button>
        </div>
      </form>
    </details>
  );
}
