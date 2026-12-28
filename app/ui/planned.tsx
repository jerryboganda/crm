'use client';

import * as m from 'motion/react-m';
import { type ReactNode, useState } from 'react';
import type { ManualPreview } from '../../src/outreach-manual';
import type { Field } from '../../src/outreach-text';
import type { ConversationRecord } from '../../src/records';
import { fillTemplate } from '../../src/templates';
import { localOf, whenIn, zoneName } from './clock';
import { Bubble, flowNames, useReason, WordingField } from './outreach-words';
import type { Draft } from './composer';
import { Fold } from './fold';
import { Icon } from './icons';
import { NextWaiting } from './next-waiting';
import { TakeOver, useHolder } from './ownership';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';

/** What will go to this customer by itself, what already did, and a way to plan one more message. */
export function Planned({ record, onNoted }: { record: ConversationRecord; onNoted: Draft['passNote'] }) {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  const { locale } = usePreferences();
  const { date } = useFormats(active.time_zone);
  const reason = useReason();
  const readOnly = useReadOnly();
  const { conversation, outreach } = record;
  const waiting = outreach.filter(({ state }) => state === 'scheduled');
  const past = outreach.filter(({ state }) => state !== 'scheduled');
  const said = record.messages
    .filter(
      ({ direction, automated, text, files }) =>
        direction === 'incoming' && !automated && (text.trim() || files.some(({ voice }) => voice)),
    )
    .map(({ files, ...one }) => ({
      ...one,
      // A yes is often spoken. What was written down of it says more than its name.
      text: one.text.trim() || files.find(({ voice }) => voice)!.transcript?.text || t.voiceNote,
    }))
    .slice(-10)
    .reverse();
  const held = !!conversation.held_at;
  const holder = useHolder(record);
  const source = ({ workflow, planned_by: name, rule }: (typeof outreach)[number]) =>
    workflow === 'agreed'
      ? name
        ? fill(t.agreedBy, { name })
        : t.agreedByAgent
      : name
        ? fill(t.scheduledBy, { name })
        : (rule ?? t[flowNames[workflow]]);
  const when = (plan: (typeof outreach)[number]) =>
    plan.time_zone ? whenIn(plan.time_zone, locale, plan.due_at) : date(plan.due_at);
  const form = (agreedIn?: typeof said) =>
    holder === null ? (
      <PlanForm record={record} said={agreedIn} />
    ) : (
      <TakeOver record={record} holder={holder} onNoted={onNoted} />
    );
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
              <strong>{fill(t.goesAt, { time: when(plan) })}</strong>
              <span className="small muted">
                {source(plan)}
                {plan.reason && ` · ${reason(plan.reason, plan.workflow)}`}
              </span>
              <Agreed plan={plan} />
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
          {/* The reply box leads here when the channel has closed for the day. */}
          <div className="actions" data-part="later">
            <Fold icon="clock" label={t.writeLater} key={`later:${waiting.map(({ id }) => id).join()}`}>
              {form()}
            </Fold>
            {said.length > 0 && (
              <Agreeing key={`agreed:${waiting.map(({ id }) => id).join()}`}>{() => form(said)}</Agreeing>
            )}
            <button className="quiet" disabled={busy} onClick={() => hold(!held)}>
              <Icon name={held ? 'play' : 'pause'} size={20} />
              {held ? t.releaseAll : t.holdAll}
            </button>
          </div>
        </>
      )}
      {past.length > 0 && (
        <Fold look="text" icon="history" label={t.whatHappened}>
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
                  {plan.reason && ` · ${reason(plan.reason, plan.workflow)}`}
                  {plan.settled_at && <span className="muted">{` · ${date(plan.settled_at)}`}</span>}
                </p>
                <Agreed plan={plan} />
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </section>
  );
}

/** Builds its form when somebody opens it, because most chats never need one. */
function Agreeing({ children }: { children: () => ReactNode }) {
  const t = useText();
  const [open, setOpen] = useState(false);
  return (
    <Fold icon="calendar" label={t.agreeFollowup} onToggle={setOpen}>
      {open && children()}
    </Fold>
  );
}

/** What a customer said yes to, and the words in which they did. */
function Agreed({ plan: { purpose, agreed_in } }: { plan: ConversationRecord['outreach'][number] }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  if (!purpose) return null;
  return (
    <>
      <p className="small" dir="auto">
        {fill(t.agreedPurpose, { purpose })}
      </p>
      {agreed_in && (
        <p className="small muted breaks" dir="auto">
          {fill(t.agreedSaid, { time: date(agreed_in.at), text: agreed_in.text || t.voiceNote })}
        </p>
      )}
    </>
  );
}

/** One message for later. With `said`, one that the customer agreed to in one of those messages. */
function PlanForm({
  record,
  said,
}: {
  record: ConversationRecord;
  said?: Pick<ConversationRecord['messages'][number], 'id' | 'text' | 'created_at'>[];
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, submit, run, post, write } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const reason = useReason();
  const { conversation, contact, opportunities, orders, templates } = record;
  const zone = contact.time_zone ?? active.time_zone;
  const [purpose, setPurpose] = useState('');
  const [message, setMessage] = useState(said?.[0].id ?? '');
  const [about, setAbout] = useState('');
  const [when, setWhen] = useState('tomorrow');
  const [due, setDue] = useState('');
  const [wording, setWording] = useState('');
  const [text, setText] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<{ asked: object; result: ManualPreview }>();
  const [earliest] = useState(() => localOf(Date.now(), zone));
  const instead = checked?.result.agreed?.replaces;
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
            due: said || when === 'specific' ? due : when,
            ...(said && { purpose, message, timeZone: zone }),
            ...(order ? { ref: order.ref } : about && { opportunity: about }),
            ...(template ? { template: { id: template.id, values } } : { text }),
          };
          const result: ManualPreview = await post('/api/outreach', {
            action: said ? 'preview-agreed' : 'preview-message',
            ...asked,
          });
          const replaces = said && { replaces: result.agreed?.replaces?.id ?? null };
          setChecked({ asked: { ...asked, ...replaces, request: crypto.randomUUID() }, result });
        })
      }
    >
      {said && (
        <>
          <p className="hint">{t.agreeHelp}</p>
          <label>
            {t.agreePurpose}
            <input
              required
              maxLength={200}
              dir="auto"
              autoComplete="off"
              value={purpose}
              onChange={(event) => edit(() => setPurpose(event.target.value))}
            />
          </label>
          <label>
            {t.agreeMessage}
            <select value={message} onChange={(event) => edit(() => setMessage(event.target.value))}>
              {said.map(({ id, text, created_at }) => (
                <option key={id} value={id}>
                  {`\u2068${text.length > 60 ? `${text.slice(0, 60)}…` : text}\u2069 · ${date(created_at)}`}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.agreeWhen}
            <input
              type="datetime-local"
              required
              min={earliest}
              value={due}
              onChange={(event) => edit(() => setDue(event.target.value))}
            />
            <span className="hint">
              {fill(contact.time_zone ? t.agreeOwnZone : t.agreeOurZone, { zone: zoneName(zone, locale) })}
            </span>
          </label>
        </>
      )}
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
      {!said && (
        <label>
          {t.sendWhen}
          <select value={when} onChange={(event) => edit(() => setWhen(event.target.value))}>
            <option value="later-today">{t.laterToday}</option>
            <option value="tomorrow">{t.tomorrow}</option>
            <option value="specific">{t.specificTime}</option>
          </select>
        </label>
      )}
      {!said && when === 'specific' && (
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
              ? fill(t.wouldGo, {
                  time: said ? whenIn(zone, locale, checked.result.at) : date(checked.result.at),
                })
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
          {checked.result.agreed && (
            <>
              <p className="small" dir="auto">
                {fill(t.agreedPurpose, { purpose: checked.result.agreed.purpose })}
              </p>
              <p className="small breaks" dir="auto">
                {t.agreeMessage}: {`\u2068${said!.find(({ id }) => id === message)?.text ?? ''}\u2069`}
              </p>
            </>
          )}
          {instead && (
            <p className="notice warning">
              {fill(t.agreeReplaces, {
                by: instead.by ?? t.theAgent,
                time: whenIn(instead.time_zone, locale, instead.due_at),
                purpose: instead.purpose,
              })}
            </p>
          )}
        </div>
      )}
      <div className="row">
        {checked && checked.result.do !== 'stop' ? (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={async () => {
              const saved = await run(() =>
                write({ action: said ? 'agree-followup' : 'plan-message', ...checked.asked }),
              );
              // What was refused is looked at again before it can be saved.
              if (!saved && said) setChecked(undefined);
            }}
          >
            {!said ? t.planMessage : instead ? t.agreeSaveInstead : t.agreeSave}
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
      className="quiet shut"
      title={t.closeConversation}
      disabled={busy}
      onClick={() => void run(() => write({ action: 'resolve', conversation: conversation.id }))}
    >
      <Icon name="check" size={20} />
      <span>{t.closeConversation}</span>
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
        <div className="row">
          <button
            className="quiet"
            disabled={busy}
            onClick={() => void run(() => write({ action: 'reopen', conversation: conversation.id }))}
          >
            {t.openAgain}
          </button>
          {/* Closing one chat is the moment to go on to the next. */}
          <NextWaiting id={conversation.id} waits={false} />
        </div>
      )}
    </m.div>
  );
}
