'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { Fragment, useState, type FormEvent } from 'react';
import type { ReminderPreview, ReminderSettings, RuleView, StepView } from '../../src/reminder-settings';
import {
  type Language,
  priced,
  reminderFields,
  type ReminderTrigger,
  reminderTriggers,
  render,
  spokenDate,
  usualReminder,
  type Values,
} from '../../src/outreach-text';
import { ar, en } from '../language';
import { whenIn, zoneName } from './clock';
import { useFieldWords } from './custom-fields';
import { useRecord } from './data';
import { Empty } from './empty';
import { Fold } from './fold';
import { OnlyChannels, TemplateChoice } from './followups';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { Bubble, useReason, WordingField } from './outreach-words';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { State } from './toolbar';

const path = '/api/reminders';
const triggers: Record<ReminderTrigger, keyof typeof en> = {
  date: 'triggerDate',
  'access-end': 'triggerAccess',
  unpaid: 'triggerUnpaid',
};

function useSend() {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

/** When a step comes, such as "7 days before, at 18:30". */
function useStepWords() {
  const t = useText();
  const { active } = useWorkspace();
  const { duration } = useFormats(active.time_zone);
  return ({ days, at }: Pick<StepView, 'days' | 'at'>) =>
    fill(days === 0 ? t.stepOn : days < 0 ? t.stepBefore : t.stepAfter, {
      days: duration(Math.abs(days) * 1440),
      time: `\u2068${at}\u2069`,
    });
}

export function Reminders() {
  const t = useText();
  const { locale } = usePreferences();
  const { name: nameOf } = useFieldWords();
  const { value, error, retry } = useRecord<ReminderSettings>(path);
  const dates = value && [...value.fields.map(nameOf), t.triggerAccess, t.triggerUnpaid];
  return (
    <Page title={t.reminders} note={t.remindersHelp}>
      {error && <LoadFault label={t.remindersError} onRetry={retry} />}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {value.mayEdit ? (
            <Fold key={value.rules.length} icon="plus" look="primary" label={t.reminderAdd}>
              <RuleForm settings={value} />
            </Fold>
          ) : (
            <p className="muted">{t.leadOnly}</p>
          )}
          {value.rules.length === 0 && (
            <Empty
              icon="bell"
              title={t.remindersNone}
              text={fill(t.remindersFrom, {
                dates: dates!.map((name) => `\u2068${name}\u2069`).join(' · '),
              })}
            />
          )}
          {value.rules.length > 0 && (
            <ul className="flows panel">
              {value.rules.map((rule) => (
                <Rule key={rule.id} rule={rule} settings={value} />
              ))}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}

function Rule({ rule, settings }: { rule: RuleView; settings: ReminderSettings }) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { name: nameOf } = useFieldWords();
  const words = useStepWords();
  const send = useSend();
  const steps = [...rule.steps].sort((a, b) => a.days - b.days || a.at.localeCompare(b.at));
  // Steps that come before the day stand before its mark, all others after it.
  const early = steps.filter(({ days }) => days < 0).length;
  const day = (
    <li key="day" data-day="">
      <strong>{t.theDayItself}</strong>
    </li>
  );
  const field = settings.fields.find(({ id }) => id === rule.field);
  const numbers = {
    ...{ waiting: count(rule.waiting), sent: count(rule.sent) },
    ...{ tasks: count(rule.tasks), stopped: count(rule.stopped) },
  };
  return (
    <li className="flow">
      <div className="flow-head">
        <h2 dir="auto">{rule.name}</h2>
        <strong>
          <State tone={rule.on ? 'good' : 'off'}>{rule.on ? t.reminderOn : t.reminderOff}</State>
        </strong>
      </div>
      <p>
        {t.reminderCounts}:{' '}
        <bdi>
          {rule.trigger === 'date' ? (field ? nameOf(field) : t.reminderField) : t[triggers[rule.trigger]]}
        </bdi>
      </p>
      <ol className="day-path" data-on={rule.on || undefined} data-short={steps.length < 5 || undefined}>
        {steps.map((step, at) => (
          <Fragment key={step.id}>
            {at === early && day}
            <li>
              {words(step)}
              <span className="muted">{step.acts === 'task' ? t.endTask : t.endMessage}</span>
            </li>
          </Fragment>
        ))}
        {early === steps.length && day}
      </ol>
      <p className="small muted">{fill(t.reminderTotals, numbers)}</p>
      {settings.mayEdit && (
        <div className="actions">
          <Fold
            icon="dials"
            label={
              <span>
                {t.changeReminder}
                <span className="sr-only">: {rule.name}</span>
              </span>
            }
          >
            <RuleForm key={JSON.stringify([rule.on, draftOf(rule)])} rule={rule} settings={settings} />
          </Fold>
          <button
            className="quiet"
            disabled={busy}
            aria-label={fill(rule.on ? t.turnOffNamed : t.turnOnNamed, { name: rule.name })}
            onClick={() => void run(() => send({ action: 'switch', id: rule.id, on: !rule.on }))}
          >
            {rule.on ? t.turnOff : t.turnOn}
          </button>
        </div>
      )}
    </li>
  );
}

const draftOf = ({ name, trigger, field, untilPaid, channels, steps }: Omit<RuleView, 'id'>) => ({
  name,
  trigger,
  field,
  untilPaid,
  channels,
  steps,
});
type Draft = Omit<ReturnType<typeof draftOf>, 'steps'> & { steps: DraftStep[] };
/** `key` keeps a new step its own boxes until the server names it. */
type DraftStep = Omit<StepView, 'id'> & { id?: string; key: string };

const newStep = (trigger: ReminderTrigger): DraftStep => ({
  key: crypto.randomUUID(),
  days: trigger === 'unpaid' ? 1 : trigger === 'access-end' ? -7 : -1,
  at: '10:00',
  acts: 'send',
  ...usualReminder[trigger],
  templates: {},
});

/** Nothing can be turned on before the person has seen whom it reaches and whom it leaves out. */
function RuleForm({ rule, settings }: { rule?: RuleView; settings: ReminderSettings }) {
  const t = useText();
  const { locale } = usePreferences();
  const { busy, run, post, ask } = useWorkspace();
  const { name: nameOf } = useFieldWords();
  const send = useSend();
  const { fields } = settings;
  const [draft, setDraft] = useState<Draft>(() => {
    if (rule) return { ...draftOf(rule), steps: rule.steps.map((step) => ({ ...step, key: step.id })) };
    const trigger = fields.length ? 'date' : 'access-end';
    return {
      ...{ name: '', trigger, field: fields[0]?.id ?? null, untilPaid: true, channels: [] },
      steps: [newStep(trigger)],
    };
  });
  const [seen, setSeen] = useState<ReminderPreview>();
  const [added, setAdded] = useState<string>();
  const change = (part: Partial<Draft>) => {
    setDraft((now) => ({ ...now, ...part }));
    setSeen(undefined);
  };
  const changeStep = (key: string, part: Partial<DraftStep>) =>
    change({ steps: draft.steps.map((step) => (step.key === key ? { ...step, ...part } : step)) });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const save = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'save';
    const asked = { ...(rule && { id: rule.id }), ...draft };
    void run(async () => {
      if (save) return send({ action: 'save', on: true, ...asked });
      setSeen(await post(path, { action: 'preview', ...asked }));
    });
  };
  const remove = async () => {
    const sure = await ask({
      title: fill(t.reminderRemoveNamed, { name: rule!.name }),
      detail: t.reminderRemoveSure,
      confirm: t.remove,
    });
    if (sure) void run(() => send({ action: 'remove', id: rule!.id }));
  };
  const place = (
    <Link className="line-link" href="/settings/fields">
      {t.customerFields}
    </Link>
  );
  const [before, after] = t.reminderNoFields.split('{name}');
  return (
    <form className="stack split-frame" onSubmit={submit}>
      <fieldset className="stack rule-part">
        <legend>{t.reminderPartDate}</legend>
        <label>
          {t.reminderName}
          <input
            required
            maxLength={60}
            dir="auto"
            autoComplete="off"
            value={draft.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        {!rule && (
          <label>
            {t.reminderCounts}
            <select
              value={draft.trigger}
              onChange={(event) => {
                const trigger = event.target.value as ReminderTrigger;
                const field = trigger === 'date' ? (fields[0]?.id ?? null) : null;
                change({ trigger, field, steps: [newStep(trigger)] });
              }}
            >
              {reminderTriggers.map((trigger) => (
                <option key={trigger} value={trigger} disabled={trigger === 'date' && !fields.length}>
                  {t[triggers[trigger]]}
                </option>
              ))}
            </select>
            {!fields.length && (
              <span className="hint">
                {before}
                {place}
                {after}
              </span>
            )}
          </label>
        )}
        {draft.trigger === 'date' && (
          <label>
            {t.reminderWhich}
            <select
              required
              value={fields.some(({ id }) => id === draft.field) ? draft.field! : ''}
              onChange={(event) => change({ field: event.target.value })}
            >
              <option value="" disabled>
                {t.reminderWhich}
              </option>
              {fields.map((field) => (
                <option key={field.id} value={field.id}>
                  {nameOf(field)}
                </option>
              ))}
            </select>
          </label>
        )}
        {draft.trigger === 'date' && (
          <label className="toggle">
            <input
              type="checkbox"
              checked={draft.untilPaid}
              onChange={(event) => change({ untilPaid: event.target.checked })}
            />
            {t.reminderUntilPaid}
          </label>
        )}
        <OnlyChannels
          channels={settings.channels}
          chosen={draft.channels}
          onChange={(channels) => change({ channels })}
        />
      </fieldset>
      <p className="hint">{fill(t.reminderZone, { zone: zoneName(settings.timeZone, locale) })}</p>
      {draft.steps.map((step, at) => (
        <Step
          key={step.key}
          fresh={step.key === added}
          step={step}
          number={at + 1}
          draft={draft}
          settings={settings}
          onChange={(part) => changeStep(step.key, part)}
          onRemove={
            draft.steps.length > 1
              ? () => change({ steps: draft.steps.filter(({ key }) => key !== step.key) })
              : undefined
          }
        />
      ))}
      {draft.steps.length < 10 && (
        <div>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              const step = newStep(draft.trigger);
              setAdded(step.key);
              change({ steps: [...draft.steps, step] });
            }}
          >
            <Icon name="plus" size={20} />
            {t.reminderStepAdd}
          </button>
        </div>
      )}
      {seen && <Preview seen={seen} />}
      <div className="foot-bar">
        {(rule?.on || seen) && <Save value="save">{rule?.on ? t.saveFlow : t.turnOn}</Save>}
        {!seen && (
          <button className={rule?.on ? 'quiet' : 'primary'} value="check" disabled={busy}>
            <Icon name="eye" size={20} />
            {t.checkFirst}
          </button>
        )}
      </div>
      {/* After the bar, so it is met at the end and never stands under the thumb while the form is filled in. */}
      {rule && (
        <div>
          <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>
            <Icon name="trash" size={20} />
            {t.reminderRemove}
          </button>
        </div>
      )}
    </form>
  );
}

function Step({
  fresh,
  step,
  number,
  draft,
  settings,
  onChange,
  onRemove,
}: {
  /** Just added by a press, so the cursor goes to its first box. */
  fresh: boolean;
  step: DraftStep;
  number: number;
  draft: Draft;
  settings: ReminderSettings;
  onChange: (part: Partial<DraftStep>) => void;
  onRemove?: () => void;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  // Kept apart from the number, so a box can be empty while somebody types.
  const [length, setLength] = useState(() => String(Math.abs(step.days)));
  const [side, setSide] = useState(step.days > 0 || draft.trigger === 'unpaid' ? 1 : -1);
  const move = (value: string, by: number) => {
    setLength(value);
    setSide(by);
    // Adding zero keeps the day itself from becoming minus zero.
    onChange({ days: Math.round(Number(value)) * by + 0 });
  };
  const fields = reminderFields[draft.trigger];
  const task = step.acts === 'task';
  const whatsapp = settings.channels.some(
    ({ id, kind }) => kind === 'whatsapp' && (!draft.channels.length || draft.channels.includes(id)),
  );
  const sample = (language: Language): Values => ({
    name: { en, ar }[language].sampleName,
    business: active.name,
    offer: { en, ar }[language].sampleOffer,
    amount: priced(12_000, active.currency, language),
    link: `${window.location.origin}/pay/…`,
    date: spokenDate(new Date().toISOString().slice(0, 10), language),
  });
  return (
    <m.fieldset
      className="stack rule-part"
      initial={fresh && { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      <legend>{fill(t.reminderStep, { number: count(number) })}</legend>
      <div className="fields step-when">
        <label>
          {t.reminderDays}
          <input
            type="number"
            autoFocus={fresh}
            required
            min={0}
            max={365}
            step={1}
            value={length}
            onChange={(event) => move(event.target.value, side)}
          />
        </label>
        {draft.trigger !== 'unpaid' && (
          <label>
            {t.reminderSide}
            <select value={side} onChange={(event) => move(length, Number(event.target.value))}>
              <option value={-1}>{t.sideBefore}</option>
              <option value={1}>{t.sideAfter}</option>
            </select>
          </label>
        )}
        <label>
          {t.reminderAt}
          <input
            type="time"
            required
            dir="ltr"
            value={step.at}
            onChange={(event) => onChange({ at: event.target.value })}
          />
        </label>
        <label>
          {t.whatHappens}
          <select
            value={step.acts}
            onChange={(event) => onChange({ acts: event.target.value as DraftStep['acts'] })}
          >
            <option value="send">{t.sendMessage}</option>
            <option value="task">{t.leaveTaskOnly}</option>
          </select>
        </label>
      </div>
      {(['en', 'ar'] as const).map((language) => (
        <div className="stack" key={language}>
          <div className="split">
            <WordingField
              label={
                language === 'en'
                  ? task
                    ? t.englishTask
                    : t.englishWording
                  : task
                    ? t.arabicTask
                    : t.arabicWording
              }
              language={language}
              fields={fields}
              value={step[language]}
              onChange={(value) => onChange({ [language]: value })}
            />
            {!task && (
              <Bubble
                label={t.looksLike}
                language={language}
                text={render(step[language], sample(language))}
              />
            )}
          </div>
          {!task && whatsapp && (
            <TemplateChoice
              workflow="rule"
              language={language}
              templates={settings.templates.filter(
                ({ channel_id }) => !draft.channels.length || draft.channels.includes(channel_id),
              )}
              fields={fields}
              chosen={step.templates[language]}
              sample={sample(language)}
              onChange={(choice) => onChange({ templates: { ...step.templates, [language]: choice } })}
            />
          )}
        </div>
      ))}
      {onRemove && (
        <div>
          <button type="button" className="quiet" onClick={onRemove}>
            <Icon name="trash" size={20} />
            {fill(t.reminderStepRemove, { number: count(number) })}
          </button>
        </div>
      )}
    </m.fieldset>
  );
}

function Preview({ seen: { next, more, left } }: { seen: ReminderPreview }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const reason = useReason();
  return (
    <m.section
      className="rehearsal stack"
      aria-label={t.reminderNext}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div>
        <h3>{t.reminderNext}</h3>
        <p role="status">
          {!next.length && `${t.reminderNextNone} `}
          {t.dryNothingSent}
        </p>
      </div>
      {next.length > 0 && (
        <ul className="lines">
          {next.map((one) => (
            <li className="stack tight rehearsal-row" key={`${one.contact}:${one.days}:${one.at}`}>
              <p>
                <strong>{fill(t.goesAt, { time: whenIn(one.zone, locale, one.at) })}</strong>
                {' · '}
                <Link href={conversationLink(one.conversation)}>
                  <bdi>{one.name}</bdi>
                </Link>
                <span className="small muted">
                  {one.do !== 'send' &&
                    ` · ${
                      one.reason === 'byHand'
                        ? t.endTask
                        : fill(one.do === 'wait' ? t.wouldWait : t.wouldTask, {
                            reason: reason(one.reason, 'rule'),
                          })
                    }`}
                </span>
              </p>
              {one.text && <Bubble text={one.text} language={one.language} />}
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <p className="small">{fill(t.reminderMore, { count: count(more) })}</p>}
      {left.length > 0 && (
        <div className="stack tight">
          <h3>{t.reminderLeft}</h3>
          <ul className="stack tight small">
            {left.map((one) => (
              <li key={one.reason}>
                {fill(t.reminderLeftCount, { reason: reason(one.reason, 'rule'), count: count(one.count) })}{' '}
                <bdi className="muted">
                  {new Intl.ListFormat(locale).format(one.names)}
                  {one.count > one.names.length && '…'}
                </bdi>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="small">{t.dryStop}</p>
    </m.section>
  );
}
