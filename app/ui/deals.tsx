'use client';

import * as m from 'motion/react-m';
import { useEffect, useRef, useState } from 'react';
import type { ConversationRecord } from '../../src/records';
import type { en } from '../language';
import { settledStages, stageLabels } from '../stages';
import type { Quote } from './composer';
import { LossForm, lossReasons, useMove } from './moves';
import { OfferForm } from './offer-form';
import { OrderCard } from './order-card';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { ThreadLine } from './thread-line';

type Deal = ConversationRecord['opportunities'][number];

const taskStates: Record<string, keyof typeof en> = {
  scheduled: 'scheduled',
  cancelled: 'cancelled',
  done: 'completed',
};

export function Stage({ stage }: { stage: string }) {
  const t = useText();
  return (
    <span className="stage" data-stage={stage}>
      {t[stageLabels[stage]]}
    </span>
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
              });
            })
          }
        >
          <label>
            {t.dealName}
            <input name="name" required maxLength={140} />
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
  const { active, busy, ask } = useWorkspace();
  const { money, date } = useFormats(active.time_zone);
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

  useEffect(() => {
    if (focused) card.current?.scrollIntoView({ block: 'nearest' });
  }, [focused]);

  return (
    <article className="deal" aria-label={deal.name} ref={card}>
      <div className="deal-head">
        <h4>{deal.name}</h4>
        <Stage stage={deal.stage} />
      </div>
      <ThreadLine stage={deal.stage} completion={active.completion_stage} />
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
      {!readOnly && (deal.stage === 'New' || deal.stage === 'Lost') && (
        <button className="quiet" disabled={busy} onClick={() => void move(deal.id, 'Interested')}>
          {deal.stage === 'New' ? t.markInterested : t.reopen}
        </button>
      )}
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
            <OfferForm opportunity={deal.id} conversation={record.conversation.id} onQuote={setQuote} />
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
          <LossForm
            onSubmit={(reason) =>
              void ask({ title: t.confirmLoss, confirm: t.markLost }).then((agreed) => {
                if (agreed) void move(deal.id, 'Lost', reason);
              })
            }
          />
        </details>
      )}
    </article>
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
