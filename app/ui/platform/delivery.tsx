'use client';

import { useEffect, useState } from 'react';
import { channelKinds, templateParts } from '../../../src/platform/management/lists';
import { ConsoleFrame } from '../console-frame';
import { LinkToShare } from '../copy-field';
import { Empty, Skeleton } from '../empty';
import { Fold } from '../fold';
import { LoadFault } from '../load-fault';
import { PanelHead } from '../panel-head';
import { fill, useText } from '../preferences';
import { Save } from '../save';
import { useSession } from '../session';
import { State } from '../toolbar';
import { ChannelList, ReceiptSheet, type Channel, type Receipt } from './receipt';
import { onSend, text, useDays, useManaged, useWords, whole, type Act } from './shared';

type Item = {
  id: string;
  step: number;
  state: 'done' | 'pending' | 'blocked' | 'notApplicable';
  responsible: 'operator' | 'client' | 'platform';
  verifiedAt: string | null;
  blocker: string | null;
  note: string | null;
};
type Chosen = {
  id: string;
  readiness: {
    setup: string;
    status: string;
    items: Item[];
    channels: Channel[];
    exit: { suspendedSince: string | null; closingEraseAt: string | null; subscriptionEndsAt: string | null };
  };
  receipt: Receipt;
  record: {
    region: string | null;
    display_name: string | null;
    next_review: string | null;
    contracted: Partial<Record<string, number>>;
  };
  offers: { id: string; name: string; offeredAt: string; reviewedAt: string | null }[];
  acceptances: {
    id: string;
    kind: 'order' | 'delivery';
    acceptedAt: string | null;
    name: string | null;
    reference: string | null;
    expiresAt: string | null;
    revokedAt: string | null;
  }[];
};
type View = {
  businesses: { id: string; name: string }[];
  templates: { id: string; name: string; content: Record<string, unknown[] | undefined> }[];
  chosen: Chosen | null;
};

export function Delivery() {
  const t = useText();
  const [business, setBusiness] = useState('');
  useEffect(() => setBusiness(new URLSearchParams(window.location.search).get('business') ?? ''), []);
  const { seen, failed, load, act } = useManaged<View>('delivery', business && `&business=${business}`);
  const choose = (id: string) => {
    window.history.replaceState(null, '', id ? `?business=${id}` : window.location.pathname);
    setBusiness(id);
  };
  const chosen = seen?.chosen?.id === business ? seen.chosen : null;
  return (
    <ConsoleFrame title={t.plDelivery} note={t.plDeliveryHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!seen && !failed && <Skeleton rows={6} label={t.loading} />}
      {seen && (
        <>
          <label>
            {t.plBusiness}
            <select value={business} onChange={(event) => choose(event.target.value)}>
              <option value="">{t.plChoose}</option>
              {seen.businesses.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
          {!business && <Empty icon="route" title={t.plChoose} />}
          {business && !chosen && !failed && <Skeleton rows={6} label={t.loading} />}
          {chosen && (
            <div className="stack" key={chosen.id}>
              <Steps chosen={chosen} act={act} />
              <Channels chosen={chosen} />
              <Details chosen={chosen} act={act} />
              <Acceptances chosen={chosen} act={act} />
              <ReceiptSheet receipt={chosen.receipt} />
              <Exit chosen={chosen} />
              <Templates view={seen} chosen={chosen} act={act} />
            </div>
          )}
        </>
      )}
    </ConsoleFrame>
  );
}

const tones = { done: 'good', blocked: 'bad', pending: 'off', notApplicable: 'off' } as const;

function Steps({ chosen, act }: { chosen: Chosen; act: Act }) {
  const t = useText();
  const word = useWords();
  const { busy } = useSession();
  const { date } = useDays();
  const check = (item: string, state: string, note: string) =>
    act({ action: 'check-save', check: { business: chosen.id, item, state, note } });
  const manual = [
    'agentTested',
    'managerTested',
    'contentReviewed',
    'enquiry',
    'assignment',
    'reply',
    'followUp',
    'sandboxCheckout',
    'accessGuide',
    'training',
    'checklist',
    'exitTerms',
  ];
  const optional = ['customAddress', 'aiConnected', 'templatesReviewed'];
  return (
    <section className="panel stack" aria-labelledby="steps-title">
      <PanelHead icon="steps" title={<span id="steps-title">{chosen.receipt.companyName}</span>}>
        <State tone={chosen.readiness.setup === 'live' ? 'good' : 'off'}>
          {word(`plSetup_${chosen.readiness.setup}`)}
        </State>
      </PanelHead>
      {[1, 2, 3, 4, 5, 6, 7].map((step) => (
        <div className="stack tight" key={step}>
          <h3>{word(`plStepName_${step}`)}</h3>
          <ul className="lines">
            {chosen.readiness.items
              .filter((item) => item.step === step)
              .map((item) => (
                <li className="line line-wraps" key={item.id}>
                  <div className="stack tight line-field">
                    <span>{word(`plItem_${item.id}`)}</span>
                    <span className="small muted">
                      {word(`plWho_${item.responsible}`)}
                      {item.verifiedAt && ` · ${fill(t.plVerified, { date: date(item.verifiedAt) })}`}
                      {item.blocker && ` · ${word(`plBlock_${item.blocker}`)}`}
                      {item.note && (
                        <>
                          {' '}
                          · <bdi>{item.note}</bdi>
                        </>
                      )}
                    </span>
                  </div>
                  <State tone={tones[item.state]}>{word(`plState_${item.state}`)}</State>
                  {manual.includes(item.id) && (
                    <div className="actions">
                      <Fold
                        label={
                          <>
                            {t.plRecordCheck}
                            <span className="sr-only">: {word(`plItem_${item.id}`)}</span>
                          </>
                        }
                        look="text"
                      >
                        <form
                          className="stack"
                          onSubmit={onSend((fields) =>
                            check(item.id, text(fields, 'state'), text(fields, 'note')),
                          )}
                        >
                          <div className="fields">
                            <label>
                              {t.plStatus}
                              <select
                                name="state"
                                defaultValue={item.state === 'pending' ? 'done' : item.state}
                              >
                                {(['done', 'pending', 'blocked', 'notApplicable'] as const).map((state) => (
                                  <option key={state} value={state}>
                                    {word(`plState_${state}`)}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              {t.plNote}
                              <input name="note" maxLength={500} defaultValue={item.note ?? ''} />
                            </label>
                          </div>
                          <div>
                            <Save>{t.plSaveCheck}</Save>
                          </div>
                        </form>
                      </Fold>
                    </div>
                  )}
                  {optional.includes(item.id) &&
                    (item.state === 'pending' || item.state === 'blocked' ? (
                      <button
                        type="button"
                        className="text"
                        disabled={busy}
                        onClick={() => void check(item.id, 'notApplicable', '')}
                      >
                        {t.plNotNeeded}
                      </button>
                    ) : (
                      // Only what a person set aside can be asked for again. What does not apply has no button.
                      item.state === 'notApplicable' &&
                      item.verifiedAt && (
                        <button
                          type="button"
                          className="text"
                          disabled={busy}
                          onClick={() => void check(item.id, 'pending', '')}
                        >
                          {t.plNeeded}
                        </button>
                      )
                    ))}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Channels({ chosen }: { chosen: Chosen }) {
  const t = useText();
  return (
    <section className="panel stack" aria-labelledby="channels-title">
      <PanelHead icon="chat" title={<span id="channels-title">{t.plChannelTests}</span>} />
      <ChannelList channels={chosen.readiness.channels} />
    </section>
  );
}

function Details({ chosen, act }: { chosen: Chosen; act: Act }) {
  const t = useText();
  const word = useWords();
  const record = chosen.record;
  return (
    <section className="panel stack" aria-labelledby="details-title">
      <PanelHead icon="edit" title={<span id="details-title">{t.plDeliveryDetails}</span>} />
      <form
        className="stack"
        onSubmit={onSend((fields) =>
          act({
            action: 'delivery-save',
            delivery: {
              business: chosen.id,
              displayName: text(fields, 'displayName'),
              region: text(fields, 'region'),
              nextReview: text(fields, 'nextReview') || null,
              contracted: Object.fromEntries(
                channelKinds.map((kind) => [kind, whole(fields, kind)]).filter(([, count]) => count),
              ),
            },
          }),
        )}
      >
        <div className="fields">
          <label>
            {t.plDisplayName}
            <input name="displayName" maxLength={140} defaultValue={record.display_name ?? ''} />
          </label>
          <label>
            {t.plRegion}
            <input name="region" maxLength={60} defaultValue={record.region ?? ''} />
          </label>
          <label>
            {t.plNextReview}
            <input type="date" name="nextReview" defaultValue={record.next_review ?? ''} />
          </label>
        </div>
        <fieldset className="stack tight">
          <legend>{t.plContracted}</legend>
          <div className="fields">
            {channelKinds.map((kind) => (
              <label key={kind}>
                {word(`plChannel_${kind}`)}
                <input
                  type="number"
                  name={kind}
                  min={0}
                  max={50}
                  defaultValue={record.contracted[kind] ?? 0}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <Save>{t.plSaveDetails}</Save>
        </div>
      </form>
    </section>
  );
}

function Acceptances({ chosen, act }: { chosen: Chosen; act: Act }) {
  const t = useText();
  const word = useWords();
  const { busy } = useSession();
  const { date } = useDays();
  const [link, setLink] = useState('');
  return (
    <section className="panel stack" aria-labelledby="acceptance-title">
      <PanelHead icon="check" title={<span id="acceptance-title">{t.plAcceptance}</span>} />
      {chosen.acceptances.length > 0 && (
        <ul className="lines">
          {chosen.acceptances.map((one) => (
            <li className="line line-wraps" key={one.id}>
              <div className="stack tight line-field">
                <span>{word(`plKind_${one.kind}`)}</span>
                <span className="small muted">
                  {one.acceptedAt
                    ? fill(t.plAcceptedRow, { name: one.name ?? '', date: date(one.acceptedAt) })
                    : one.revokedAt || !one.expiresAt
                      ? t.plRevokedLink
                      : fill(t.plPendingLink, { date: date(one.expiresAt) })}
                  {one.reference && (
                    <>
                      {' '}
                      · <bdi>{one.reference}</bdi>
                    </>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() =>
            void act(
              { action: 'acceptance-link', of: { kind: 'delivery', business: chosen.id } },
              ({ url }) => setLink(url),
            )
          }
        >
          {t.plDeliveryLink}
        </button>
        <Fold label={t.plRecordYes} look="text">
          <form
            className="stack"
            onSubmit={onSend((fields) =>
              act({
                action: 'acceptance-record',
                record: {
                  of: { kind: 'delivery', business: chosen.id },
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
      </div>
      {link && <LinkToShare value={link} name={t.plDeliveryLink} hint={t.plTermsLinkHelp} />}
    </section>
  );
}

function Exit({ chosen }: { chosen: Chosen }) {
  const t = useText();
  const { date } = useDays();
  const exit = chosen.readiness.exit;
  return (
    <section className="panel stack" aria-labelledby="exit-title">
      <PanelHead icon="leave" title={<span id="exit-title">{t.plExit}</span>} />
      <p>{t.plExitText}</p>
      {exit.suspendedSince && (
        <p className="notice warning">{fill(t.plSuspendedSince, { date: date(exit.suspendedSince) })}</p>
      )}
      {exit.subscriptionEndsAt && <p>{fill(t.plEndsOn, { date: date(exit.subscriptionEndsAt) })}</p>}
      {exit.closingEraseAt && (
        <p className="notice warning">{fill(t.plErasedOn, { date: date(exit.closingEraseAt) })}</p>
      )}
    </section>
  );
}

function Templates({ view, chosen, act }: { view: View; chosen: Chosen; act: Act }) {
  const t = useText();
  const word = useWords();
  const { busy } = useSession();
  const { date } = useDays();
  return (
    <section className="panel stack" aria-labelledby="templates-title">
      <PanelHead icon="copy" title={<span id="templates-title">{t.plTemplates}</span>} />
      <p className="small muted">{t.plTemplatesHelp}</p>
      {!view.templates.length && <p className="muted">{t.plNoTemplates}</p>}
      <ul className="lines">
        {view.templates.map((template) => (
          <li className="line line-wraps" key={template.id}>
            <div className="stack tight line-field">
              <strong>
                <bdi>{template.name}</bdi>
              </strong>
              <span className="small muted">
                {templateParts
                  .filter((part) => template.content[part]?.length)
                  .map(
                    (part) =>
                      `${word(`plPart_${part}`)}: ${fill(t.plCount, { count: String(template.content[part]!.length) })}`,
                  )
                  .join(' · ')}
              </span>
            </div>
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => void act({ action: 'template-offer', id: template.id, business: chosen.id })}
            >
              {t.plOffer}
            </button>
            <button
              type="button"
              className="text"
              disabled={busy}
              onClick={() => void act({ action: 'template-remove', id: template.id })}
            >
              {t.plRemoveTemplate}
            </button>
          </li>
        ))}
      </ul>
      {chosen.offers.length > 0 && (
        <ul className="lines">
          {chosen.offers.map((offer) => (
            <li className="line line-wraps" key={offer.id}>
              <span className="line-field">
                <bdi>{offer.name}</bdi> · {fill(t.plOffered, { date: date(offer.offeredAt) })}
              </span>
              <State tone={offer.reviewedAt ? 'good' : 'off'}>
                {offer.reviewedAt
                  ? fill(t.plReviewedOn, { date: date(offer.reviewedAt) })
                  : t.plWaitingReview}
              </State>
            </li>
          ))}
        </ul>
      )}
      <Fold label={t.plSaveTemplate} icon="plus" look="quiet">
        <form
          className="stack"
          onSubmit={onSend((fields) =>
            act({
              action: 'template-save',
              template: {
                id: null,
                name: text(fields, 'name'),
                business: chosen.id,
                parts: fields.getAll('part').map(String),
              },
            }),
          )}
        >
          <label>
            {t.plName}
            <input name="name" maxLength={80} required />
          </label>
          <fieldset className="stack tight">
            <legend>{t.plParts}</legend>
            <div className="ticks">
              {templateParts.map((part) => (
                <label className="toggle" key={part}>
                  <input type="checkbox" name="part" value={part} defaultChecked />
                  {word(`plPart_${part}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <Save>{t.plSaveAsTemplate}</Save>
          </div>
        </form>
      </Fold>
    </section>
  );
}
