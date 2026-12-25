'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Intent } from '../../src/deals';
import type { ConversationRecord } from '../../src/records';
import type { en } from '../language';
import { settledStages } from '../stages';
import type { Quote } from './composer';
import { LossReasons, lossReasons, useMove } from './moves';
import { OfferForm } from './offer-form';
import { OrderCard } from './order-card';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { ThreadLine } from './thread-line';
import { useStages } from './use-stages';

type Deal = ConversationRecord['opportunities'][number];

const taskStates: Record<string, keyof typeof en> = {
  scheduled: 'scheduled',
  cancelled: 'cancelled',
  done: 'completed',
};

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
  return (
    <section aria-label={t.offers}>
      <h3>{t.offers}</h3>
      {record.opportunities.length === 0 && (
        <p className="muted">{readOnly ? t.nothingRecorded : t.noOffer}</p>
      )}
      <div className="deals">
        {record.opportunities.map((deal) => (
          <DealCard key={deal.id} deal={deal} record={record} focused={deal.id === focus} onUse={onUse} />
        ))}
      </div>
      <details key={record.opportunities.length} hidden={readOnly}>
        <summary>{t.addDeal}</summary>
        <form
          className="stack"
          onSubmit={(event) =>
            submit(event, async (fields) => {
              await write({
                action: 'opportunity',
                conversation: record.conversation.id,
                name: fields.get('name'),
                intent: fields.get('intent') || undefined,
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
          <button className="primary" disabled={busy}>
            {t.addDeal}
          </button>
        </form>
      </details>
    </section>
  );
}

function DealCard({
  deal,
  record,
  focused,
  onUse,
}: {
  deal: Deal;
  record: ConversationRecord;
  focused: boolean;
  onUse: (offer: Quote, link?: string) => void;
}) {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
  const { all, shown, nameOf, targets } = useStages();
  const card = useRef<HTMLElement>(null);
  const [quote, setQuote] = useState<Quote>();
  const [offering, setOffering] = useState(false);
  const move = useMove();
  const tasks = record.tasks.filter((task) => task.opportunity_id === deal.id);
  const orders = record.orders.filter((order) => order.opportunity_id === deal.id);
  const next = tasks.find((task) => task.status === 'scheduled');
  const readOnly = useReadOnly();
  const closed = ['Lost', ...settledStages].includes(deal.stage);
  const working = !closed && !readOnly;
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
      {!closed && (
        <p className="small muted">
          {next ? fill(t.nextFollowup, { time: date(next.due_at) }) : t.noFollowup}
        </p>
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
      <Counting deal={deal} />
      {quote && (
        <m.div className="offer" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <strong>{quote.offer.name}</strong>
          <bdi>{money(quote.offer.amount, quote.offer.currency)}</bdi>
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
        <details onToggle={(event) => setOffering(event.currentTarget.open)}>
          <summary>{t.prepareOffer}</summary>
          {offering && (
            <OfferForm
              opportunity={deal.id}
              conversation={record.conversation.id}
              known={JSON.stringify(record.contact.fields.map(({ id, value }) => [id, value]))}
              onQuote={setQuote}
            />
          )}
        </details>
      )}
      {orders.map((order) => (
        <OrderCard key={order.ref} order={order} />
      ))}
      {tasks.map((task) => (
        <TaskLine key={task.id} task={task} record={record} />
      ))}
      {working && (
        <details key={`task:${tasks.length}`}>
          <summary>{t.staffTask}</summary>
          <TaskForm deal={deal} record={record} />
        </details>
      )}
      {working && (
        <details>
          <summary>{t.markLost}</summary>
          <LossReasons onChoose={(reason) => void move(deal.id, 'Lost', reason)} />
        </details>
      )}
      {!deal.excluded_as && !readOnly && (
        <details>
          <summary>{t.leaveOut}</summary>
          <LeaveOutForm opportunity={deal.id} />
        </details>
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

function Assignees({ record, empty }: { record: ConversationRecord; empty: string }) {
  const t = useText();
  const { snapshot } = useWorkspace();
  const people = snapshot.staff.filter(
    ({ role, user_id }) =>
      role === 'owner' ||
      role === 'manager' ||
      (role === 'agent' && user_id === record.conversation.assignee),
  );
  if (people.length < 2) return null;
  return (
    <label>
      {t.reminderOwner}
      <select name="assignedTo">
        <option value="">{empty}</option>
        {people.map((person) => (
          <option value={person.user_id} key={person.user_id}>
            {person.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function TaskForm({ deal, record }: { deal: Deal; record: ConversationRecord }) {
  const t = useText();
  const { active, busy, submit, write } = useWorkspace();
  const [when, setWhen] = useState('tomorrow');
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, (fields) =>
          write({
            action: 'followup',
            opportunity: deal.id,
            due: when === 'specific' ? fields.get('due') : when,
            note: fields.get('note'),
            assignedTo: fields.get('assignedTo') || undefined,
          }),
        )
      }
    >
      <label>
        {t.chooseTime}
        <select value={when} onChange={(event) => setWhen(event.target.value)}>
          <option value="later-today">{t.laterToday}</option>
          <option value="tomorrow">{t.tomorrow}</option>
          <option value="specific">{t.specificTime}</option>
        </select>
      </label>
      {when === 'specific' && (
        <label>
          {t.time}
          <input name="due" type="datetime-local" required />
        </label>
      )}
      <p className="small muted">
        <bdi>{active.time_zone}</bdi>
      </p>
      <label>
        {t.taskNote}
        <input name="note" required maxLength={4000} />
      </label>
      <Assignees record={record} empty={t.me} />
      <button disabled={busy} className="primary">
        {t.task}
      </button>
    </form>
  );
}

function TaskLine({
  task,
  record,
}: {
  task: ConversationRecord['tasks'][number];
  record: ConversationRecord;
}) {
  const t = useText();
  const { active, snapshot, busy, run, submit, write } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  const owner = snapshot.staff.find(({ user_id }) => user_id === task.owner_id);
  return (
    <div className="task">
      <strong dir="auto">{task.note}</strong>
      <p className="small muted">
        {date(task.due_at)} · {t[taskStates[task.status]]}
        {owner && ` · ${owner.name}`}
      </p>
      {task.status === 'scheduled' && !readOnly && (
        <>
          <button
            className="quiet"
            disabled={busy}
            onClick={() => void run(() => write({ action: 'complete', task: task.id }))}
          >
            {t.done}
          </button>
          <details key={task.due_at}>
            <summary>{t.reschedule}</summary>
            <form
              className="stack"
              onSubmit={(event) =>
                submit(event, (fields) =>
                  write({
                    action: 'followup',
                    opportunity: task.opportunity_id,
                    task: task.id,
                    due: fields.get('due'),
                    note: task.note,
                    assignedTo: fields.get('assignedTo') || undefined,
                  }),
                )
              }
            >
              <label>
                {t.newTime}
                <input name="due" type="datetime-local" required />
              </label>
              <Assignees record={record} empty={t.keepAssignee} />
              <button className="quiet" disabled={busy}>
                {t.reschedule}
              </button>
            </form>
          </details>
        </>
      )}
    </div>
  );
}
