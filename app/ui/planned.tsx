'use client';

import * as m from 'motion/react-m';
import { useState } from 'react';
import type { ManualPreview } from '../../src/outreach-manual';
import { type Field } from '../../src/outreach-text';
import type { ConversationRecord } from '../../src/records';
import { fillTemplate } from '../../src/templates';
import { Bubble, flowNames, useReason, WordingField } from './outreach-words';
import type { Draft } from './composer';
import { TakeOver, useHolder } from './ownership';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';

/** What will go to this customer by itself, what already did, and a way to plan one more message. */
export function Planned({ record, onNoted }: { record: ConversationRecord; onNoted: Draft['passNote'] }) {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const reason = useReason();
  const readOnly = useReadOnly();
  const { conversation, outreach } = record;
  const waiting = outreach.filter(({ state }) => state === 'scheduled');
  const past = outreach.filter(({ state }) => state !== 'scheduled');
  const held = !!conversation.held_at;
  const holder = useHolder(record);
  const source = ({ workflow, planned_by: name }: (typeof outreach)[number]) =>
    name ? fill(t.scheduledBy, { name }) : t[flowNames[workflow]];
  const hold = (on: boolean) => void run(() => write({ action: 'hold', conversation: conversation.id, on }));
  return (
    <section aria-label={t.followupsHere}>
      <h3>{t.followupsHere}</h3>
      {held && (
        <p className="small unowned">
          {fill(t.heldBy, { time: date(conversation.held_at!), by: conversation.held_by ?? '' })}
        </p>
      )}
      {record.inCase && <p className="small unowned">{t.caseHolds}</p>}
      {waiting.length === 0 && !held && <p className="small muted">{t.nothingPlanned}</p>}
      {waiting.length > 0 && (
        <ul className="stack">
          {waiting.map((plan) => (
            <m.li
              className="offer"
              key={plan.id}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <strong>{fill(t.goesAt, { time: date(plan.due_at) })}</strong>
              <span className="small muted">
                {source(plan)}
                {plan.reason && ` · ${reason(plan.reason)}`}
              </span>
              {plan.text && (
                <p className="reply-body" dir="auto">
                  {plan.text}
                </p>
              )}
              {!readOnly && (
                <div>
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() => void run(() => write({ action: 'cancel-message', id: plan.id }))}
                  >
                    {t.cancelMessage}
                  </button>
                </div>
              )}
            </m.li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <>
          <details key={waiting.map(({ id }) => id).join()}>
            <summary>{t.writeLater}</summary>
            {holder === null ? (
              <PlanForm record={record} />
            ) : (
              <TakeOver record={record} holder={holder} onNoted={onNoted} />
            )}
          </details>
          <div>
            <button className="quiet" disabled={busy} onClick={() => hold(!held)}>
              {held ? t.releaseAll : t.holdAll}
            </button>
          </div>
        </>
      )}
      {past.length > 0 && (
        <details>
          <summary>{t.whatHappened}</summary>
          <ul className="lines">
            {past.map((plan) => (
              <li className="rehearsal-row small" key={plan.id}>
                <p>
                  <strong>
                    {plan.state === 'sent'
                      ? t.sentState
                      : plan.state === 'task'
                        ? t.taskState
                        : t.stoppedState}
                  </strong>
                  {` · ${source(plan)}`}
                  {plan.reason && ` · ${reason(plan.reason)}`}
                  {plan.settled_at && <span className="muted">{` · ${date(plan.settled_at)}`}</span>}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function PlanForm({ record }: { record: ConversationRecord }) {
  const t = useText();
  const { active, busy, submit, run, post, write } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const reason = useReason();
  const { conversation, opportunities, orders, templates } = record;
  const [about, setAbout] = useState('');
  const [when, setWhen] = useState('tomorrow');
  const [due, setDue] = useState('');
  const [wording, setWording] = useState('');
  const [text, setText] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<{ asked: object; result: ManualPreview }>();
  const template = templates.find(({ id }) => id === wording);
  const unpaid = orders.filter(
    (order) => order.status === 'awaiting' && order.sent_at && Date.parse(order.expires_at) > Date.now(),
  );
  const order = unpaid.find(({ ref }) => ref === about);
  const quoted = !!order || orders.some(({ opportunity_id }) => opportunity_id === about);
  const fields: Field[] = [
    'name',
    'business',
    ...(quoted ? (['offer', 'amount'] as const) : []),
    ...(order ? (['link'] as const) : []),
  ];
  // What was checked is what is planned, so any later edit asks for a new check.
  const edit = (change: () => void) => {
    change();
    setChecked(undefined);
  };
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async () => {
          const asked = {
            conversation: conversation.id,
            due: when === 'specific' ? due : when,
            ...(order ? { ref: order.ref } : about && { opportunity: about }),
            ...(template ? { template: { id: template.id, values } } : { text }),
          };
          const result = await post('/api/outreach', { action: 'preview-message', ...asked });
          setChecked({ asked: { ...asked, request: crypto.randomUUID() }, result });
        })
      }
    >
      {opportunities.length > 0 && (
        <label>
          {t.about}
          <select value={about} onChange={(event) => edit(() => setAbout(event.target.value))}>
            <option value="">{t.aboutConversation}</option>
            {opportunities.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            {unpaid.map(({ ref, name }) => (
              <option key={ref} value={ref}>
                {fill(t.aboutPayment, { name })}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {t.sendWhen}
        <select value={when} onChange={(event) => edit(() => setWhen(event.target.value))}>
          <option value="later-today">{t.laterToday}</option>
          <option value="tomorrow">{t.tomorrow}</option>
          <option value="specific">{t.specificTime}</option>
        </select>
      </label>
      {when === 'specific' && (
        <label>
          {t.time}
          <input
            type="datetime-local"
            required
            value={due}
            onChange={(event) => edit(() => setDue(event.target.value))}
          />
        </label>
      )}
      {templates.length > 0 && (
        <label>
          {t.whichWording}
          <select
            value={wording}
            onChange={(event) =>
              edit(() => {
                setWording(event.target.value);
                setValues({});
              })
            }
          >
            <option value="">{t.ownWording}</option>
            {templates.map(({ id, name, language }) => (
              <option key={id} value={id}>
                {name} ({language})
              </option>
            ))}
          </select>
        </label>
      )}
      {template ? (
        <>
          {template.fields.map((part) => (
            <label key={part}>
              {fill(t.templatePart, { part })}
              <input
                required
                maxLength={200}
                dir="auto"
                value={values[part] ?? ''}
                onChange={(event) => edit(() => setValues({ ...values, [part]: event.target.value }))}
              />
            </label>
          ))}
          {!checked?.result.text && <Bubble label={t.looksLike} text={fillTemplate(template, values)} />}
        </>
      ) : (
        <WordingField
          label={t.messageLater}
          fields={fields}
          value={text}
          onChange={(value) => edit(() => setText(value))}
        />
      )}
      {checked && (
        <div className="stack tight" role="status">
          <p className={checked.result.do === 'stop' ? 'notice warning' : 'small'}>
            {checked.result.do === 'send'
              ? fill(t.wouldGo, { time: date(checked.result.at) })
              : fill(
                  checked.result.do === 'wait'
                    ? t.wouldWait
                    : checked.result.do === 'task'
                      ? t.wouldTask
                      : t.wouldStop,
                  { reason: reason(checked.result.reason) },
                )}
          </p>
          {checked.result.text && <Bubble text={checked.result.text} />}
        </div>
      )}
      <div className="row">
        {checked && checked.result.do !== 'stop' ? (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void run(() => write({ action: 'plan-message', ...checked.asked }))}
          >
            {t.planMessage}
          </button>
        ) : (
          <button className="primary" disabled={busy}>
            {t.checkMessage}
          </button>
        )}
      </div>
    </form>
  );
}

/** Ends the wait for a chat that needs no answer. Shown once, beside the name or in the side panel. */
export function CloseConversation({ record: { conversation } }: { record: ConversationRecord }) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  if (conversation.resolved_at) return null;
  return (
    <button
      className="quiet"
      disabled={busy}
      onClick={() => void run(() => write({ action: 'resolve', conversation: conversation.id }))}
    >
      {t.closeConversation}
    </button>
  );
}

export function ClosedNote({ record: { conversation } }: { record: ConversationRecord }) {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  if (!conversation.resolved_at) return null;
  return (
    <m.div className="closed-note" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <p className="small">
        {fill(t.conversationClosed, {
          by: conversation.resolved_by ?? '',
          time: date(conversation.resolved_at),
        })}
      </p>
      {!readOnly && (
        <button
          className="quiet"
          disabled={busy}
          onClick={() => void run(() => write({ action: 'reopen', conversation: conversation.id }))}
        >
          {t.openAgain}
        </button>
      )}
    </m.div>
  );
}
