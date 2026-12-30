'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Intent } from '../../src/deals';
import type { ConversationRecord } from '../../src/records';
import { lossReasons } from '../../src/reports/words';
import type { en } from '../language';
import { settledStages } from '../stages';
import type { Quote } from './composer';
import { DealCorrections, DealFacts } from './deal-facts';
import { Fold } from './fold';
import { Icon } from './icons';
import { LossReasons, useMove } from './moves';
import { OfferForm } from './offer-form';
import { OrderCard } from './order-card';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { AddTask, FollowupFields, followupIn, TaskLine } from './tasks';
import { ThreadLine } from './thread-line';
import { useStages } from './use-stages';

type Deal = ConversationRecord['opportunities'][number];

const closedStages = ['Lost', ...settledStages];

const intentLabels: Record<Intent, keyof typeof en> = {
  buy: 'intentBuy',
  access: 'intentAccess',
  question: 'intentQuestion',
  other: 'intentOther',
};

/** The words come from the business, and the colour from what the stage means. */
export function Stage({ stage, id }: { stage: string; id: string }) {
  const { nameOf } = useStages();
  return (
    <span className="stage" data-stage={stage} dir="auto">
      {nameOf(id, stage)}
    </span>
  );
}

function IntentOptions() {
  const t = useText();
  return (
    <>
      <option value="">{t.intentUnknown}</option>
      {Object.entries(intentLabels).map(([value, label]) => (
        <option key={value} value={value}>
          {t[label]}
        </option>
      ))}
    </>
  );
}

export function Deals({
  record,
  focus,
  onUse,
}: {
  record: ConversationRecord;
  focus: string | null;
  onUse: (offer: Quote, link?: string) => void;
}) {
  const t = useText();
  const { busy, submit, write } = useWorkspace();
  const readOnly = useReadOnly();
  const current = record.opportunities.filter(({ stage }) => !closedStages.includes(stage));
  // One coloured button in the column: the deal that was asked for, or else the first one that is still open.
  // With none open it is a sale that was paid for and still has to be handed over.
  const leading =
    (current.find(({ id }) => id === focus) ?? current[0])?.id ??
    record.orders.find(({ status }) => status === 'paid')?.opportunity_id;
  return (
    <section aria-label={t.offers} data-learn="offers">
      <h3>{t.offers}</h3>
      {record.opportunities.length === 0 && (
        <p className="muted">{readOnly ? t.nothingRecorded : t.noOffer}</p>
      )}
      <div className="deals">
        {record.opportunities.map((deal) => (
          <DealCard
            key={deal.id}
            deal={deal}
            record={record}
            focused={deal.id === focus}
            leads={deal.id === leading}
            onUse={onUse}
          />
        ))}
      </div>
      {!readOnly && (
        <Fold
          key={record.opportunities.length}
          icon="plus"
          label={t.addDeal}
          look={record.opportunities.length ? 'quiet' : 'primary'}
        >
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, async (fields) => {
                await write({
                  action: 'opportunity',
                  conversation: record.conversation.id,
                  name: fields.get('name'),
                  intent: fields.get('intent') || undefined,
                  followup: followupIn(fields),
                });
              })
            }
          >
            <label>
              {t.dealName}
              <input name="name" required maxLength={140} />
            </label>
            <label>
              {t.intentAsk}
              <select name="intent">
                <IntentOptions />
              </select>
            </label>
            <FollowupFields label={t.firstTask} none={t.noneForNow} />
            <button className="primary" disabled={busy}>
              {t.addDeal}
            </button>
          </form>
        </Fold>
      )}
    </section>
  );
}

function DealCard({
  deal,
  record,
  focused,
  leads,
  onUse,
}: {
  deal: Deal;
  record: ConversationRecord;
  focused: boolean;
  /** Its next step is the one main action beside this chat. */
  leads: boolean;
  onUse: (offer: Quote, link?: string) => void;
}) {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const { all, shown, nameOf, targets } = useStages();
  const card = useRef<HTMLElement>(null);
  const [quote, setQuote] = useState<Quote>();
  const [offering, setOffering] = useState(false);
  const move = useMove();
  const tasks = record.tasks.filter((task) => task.opportunity_id === deal.id);
  const orders = record.orders.filter((order) => order.opportunity_id === deal.id);
  const readOnly = useReadOnly();
  const closed = closedStages.includes(deal.stage);
  const working = !closed && !readOnly;
  // An offer that the customer can still pay asks for the payment. Before that the next step is the offer itself.
  const payable = orders.find(
    ({ status, sent_at, expires_at, recorded }) =>
      status === 'awaiting' &&
      sent_at &&
      Date.parse(expires_at) > Date.now() &&
      recorded?.state !== 'waiting',
  );
  const recorded = orders.some(({ recorded }) => recorded?.state === 'waiting');
  const others = `deal-${deal.id}`;
  const step = all.find(({ id }) => id === deal.stage_id)?.next;
  const unopened =
    deal.stage === 'Paid' &&
    active.completion_stage === 'Active' &&
    orders.some(
      (order) =>
        order.settled_at && !order.fulfilled_at && !order.needs_dispatch && order.refunded < order.amount,
    );
  const back = shown.find(({ kind }) => kind === 'Interested') ?? shown.find(({ kind }) => kind === 'New');
  // One stage of each kind leaves one likely move, which a button says better than a list.
  const choices = new Set(shown.map(({ kind }) => kind)).size < shown.length;
  const places = targets({ stage: deal.stage, stageId: deal.stage_id }).filter(({ kind }) => kind !== 'Lost');

  useEffect(() => {
    if (focused) card.current?.scrollIntoView({ block: 'nearest' });
  }, [focused]);

  return (
    <article className="deal" aria-label={deal.name} ref={card}>
      <div className="deal-head">
        <h4>{deal.name}</h4>
        <Stage stage={deal.stage} id={deal.stage_id} />
      </div>
      <ThreadLine stage={deal.stage} completion={active.completion_stage} />
      {unopened && <p>{t.checkActivation}</p>}
      {step && <p>{fill(t.nextStep, { step })}</p>}
      {quote && (
        <m.div
          className="offer is-ready"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
        >
          <p>
            <Icon name="tag" size={20} />
            <strong>{quote.offer.name}</strong>
            <bdi>{money(quote.offer.amount, quote.offer.currency)}</bdi>
          </p>
          <div className="row">
            <button className="primary" onClick={() => onUse(quote, quote.url)}>
              {t.copyDraft}
            </button>
            <button className="quiet" onClick={() => onUse(quote)}>
              {t.attachOffer}
            </button>
          </div>
        </m.div>
      )}
      {working && (
        <Fold
          icon="tag"
          label={t.prepareOffer}
          look={leads && !quote && !payable && !recorded ? 'primary' : 'quiet'}
          onToggle={setOffering}
        >
          {offering && (
            <OfferForm
              opportunity={deal.id}
              conversation={record.conversation.id}
              known={JSON.stringify(record.contact.fields.map(({ id, value }) => [id, value]))}
              onQuote={setQuote}
            />
          )}
        </Fold>
      )}
      {orders.map((order) => (
        <OrderCard
          key={order.ref}
          order={order}
          conversation={deal.conversation_id}
          leads={leads && !quote && (order === payable || order.status === 'paid')}
        />
      ))}
      {tasks.map((task) => (
        <TaskLine key={task.id} task={task} helpers={record.helpers} />
      ))}
      <DealFacts deal={deal} open={!closed} listed />
      <div className="deal-picks">
        {working ? (
          <label>
            {t.intentAsk}
            <select
              value={deal.intent ?? ''}
              disabled={busy}
              onChange={(event) =>
                void run(() =>
                  write({ action: 'intent', opportunity: deal.id, intent: event.target.value || null }),
                )
              }
            >
              <IntentOptions />
            </select>
          </label>
        ) : (
          deal.intent && (
            <p className="small muted">{fill(t.intentSaid, { intent: t[intentLabels[deal.intent]] })}</p>
          )
        )}
        {deal.lost_reason && (
          <p className="small muted">
            {t.lossReason} ·{' '}
            {lossReasons[deal.lost_reason] ? t[lossReasons[deal.lost_reason]] : deal.lost_reason}
          </p>
        )}
        {!readOnly && choices ? (
          places.length > 0 && (
            <label>
              {t.stage}
              <select value="" disabled={busy} onChange={(event) => void move(deal.id, event.target.value)}>
                <option value="">{nameOf(deal.stage_id, deal.stage)}</option>
                {places.map(({ key, name }) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )
        ) : !readOnly &&
          back &&
          (deal.stage === 'Lost' || (deal.stage === 'New' && back.kind === 'Interested')) ? (
          <button className="quiet" disabled={busy} onClick={() => void move(deal.id, back.key)}>
            {deal.stage === 'Lost'
              ? t.reopen
              : back.name === t.interested
                ? t.markInterested
                : fill(t.moveToStage, { stage: back.name })}
          </button>
        ) : null}
      </div>
      <Counting deal={deal} />
      {!readOnly && (working || !deal.excluded_as) && (
        <div className="deal-more" role="group" aria-label={fill(t.dealActions, { name: deal.name })}>
          {working && (
            <>
              <AddTask label={t.staffTask} about={{ opportunity: deal.id }} helpers={record.helpers} />
              <Fold icon="close" label={t.markLost} name={others}>
                <LossReasons offered={deal.offered} onChoose={(loss) => void move(deal.id, 'Lost', loss)} />
              </Fold>
              <DealCorrections deal={deal} helpers={record.helpers} name={others} />
            </>
          )}
          {!deal.excluded_as && (
            <Fold icon="minus" label={t.leaveOut} name={others}>
              <LeaveOutForm opportunity={deal.id} />
            </Fold>
          )}
        </div>
      )}
    </article>
  );
}

/** Says that conversion leaves this opportunity out and why, or that it looks like one the customer already has. */
function Counting({ deal }: { deal: Deal }) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  const readOnly = useReadOnly();
  const { excluded_as: as, excluded_reason: reason, excluded_by: name, twin } = deal;
  if (as)
    return (
      <div className="stack tight">
        <strong>{as === 'duplicate' ? t.leftOutDuplicate : t.leftOutSupport}</strong>
        {reason && (
          <p className="hint">{name ? fill(t.leftOutWhy, { reason, name }) : <bdi>{reason}</bdi>}</p>
        )}
        {!readOnly && (
          <div>
            <button
              className="quiet"
              disabled={busy}
              onClick={() => void run(() => write({ action: 'include', opportunity: deal.id }))}
            >
              {t.countAgain}
            </button>
          </div>
        )}
      </div>
    );
  if (!twin || readOnly) return null;
  const same = fill(t.twinReason, { name: twin.name.slice(0, 110) });
  return (
    <div className="stack tight">
      <p>
        {t.twinFound}{' '}
        <Link href={conversationLink(twin.conversation, 'all', twin.id)} prefetch={false}>
          <bdi>{twin.name}</bdi>
        </Link>
      </p>
      <div>
        <button
          className="quiet"
          disabled={busy}
          onClick={() =>
            void run(() => write({ action: 'exclude', opportunity: deal.id, as: 'duplicate', reason: same }))
          }
        >
          {t.twinMark}
        </button>
      </div>
    </div>
  );
}

/** Asks what the opportunity is instead of a sale of its own, and why. */
export function LeaveOutForm({ opportunity, onDone }: { opportunity: string; onDone?: () => void }) {
  const t = useText();
  const { busy, submit, write } = useWorkspace();
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await write({ action: 'exclude', opportunity, as: fields.get('as'), reason: fields.get('reason') });
          onDone?.();
        })
      }
    >
      <p className="hint">{t.leaveOutHelp}</p>
      <label>
        {t.leaveOutAs}
        <select name="as" defaultValue="support">
          <option value="support">{t.aSupportMatter}</option>
          <option value="duplicate">{t.aDuplicate}</option>
        </select>
      </label>
      <label>
        {t.leaveOutReason}
        <input name="reason" required maxLength={140} dir="auto" />
      </label>
      <button className="primary" disabled={busy}>
        {t.leaveOutSave}
      </button>
    </form>
  );
}
