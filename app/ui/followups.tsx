'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import type { DryRun, OutreachSettings, WorkflowView } from '../../src/outreach-settings';
import {
  fieldsFor,
  type Field,
  type Language,
  type OutreachKind,
  priced,
  render,
  sampleLeaveLine,
  type Values,
  type WorkflowKind,
} from '../../src/outreach-text';
import { fillTemplate, ready, speaks, suits, type Template } from '../../src/templates';
import { ar, en } from '../language';
import { kinds } from './channels';
import { useRecord } from './data';
import { Page } from './frame';
import { Bubble, fieldLabels, flowNames, useReason, WordingField } from './outreach-words';
import { fill, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { type Unit, unitOf, units } from './site-form';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
const path = '/api/outreach';

const starts: Record<WorkflowKind, Label> = {
  unanswered: 'startUnanswered',
  interested: 'startInterested',
  'offer-sent': 'startOfferSent',
  'awaiting-payment': 'startAwaiting',
  'abandoned-checkout': 'startAbandoned',
  survey: 'startSurvey',
};

function useSend() {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

export function Followups() {
  const t = useText();
  const { value, error, retry } = useRecord<OutreachSettings>(path);
  return (
    <Page title={t.autoFollowups} note={t.followupsHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.followupsError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <State settings={value} />
          {!value.mayEdit && <p className="muted">{t.leadOnly}</p>}
          <ul className="flows">
            {value.workflows.map((flow) => (
              <Flow key={flow.kind} flow={flow} settings={value} />
            ))}
          </ul>
          {value.mayEdit && <Limits policy={value.policy} />}
          {value.mayEdit && <Sources settings={value} />}
          <Templates settings={value} />
        </>
      )}
    </Page>
  );
}

/** Whether anything goes out by itself at all, and the one button that stops it. */
function State({ settings }: { settings: OutreachSettings }) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const send = useSend();
  const on = settings.workflows.filter((flow) => flow.on).length;
  const stopped = settings.pauses.find(({ target }) => target === 'all');
  return (
    <section className="flow-state" data-on={on > 0 && !stopped ? '' : undefined} aria-live="polite">
      <div>
        <h2>
          {stopped ? t.followupsPaused : on ? fill(t.followupsOn, { count: count(on) }) : t.followupsNone}
        </h2>
        {(stopped || !on) && (
          <p className="small">
            {stopped
              ? fill(t.followupsPausedBy, { by: stopped.by, time: date(stopped.at) })
              : t.followupsNoneHelp}
          </p>
        )}
      </div>
      {settings.mayEdit && (stopped || on > 0) && (
        <button
          className={stopped ? 'primary' : 'quiet'}
          disabled={busy}
          onClick={() => void run(() => send({ action: 'pause', target: 'all', on: !stopped }))}
        >
          {stopped ? t.resume : t.pauseAll}
        </button>
      )}
    </section>
  );
}

function Flow({ flow, settings }: { flow: WorkflowView; settings: OutreachSettings }) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { duration, count } = useFormats(active.time_zone);
  const send = useSend();
  const target = `workflow:${flow.kind}`;
  const paused = settings.pauses.some((pause) => pause.target === target || pause.target === 'all');
  const own = settings.pauses.some((pause) => pause.target === target);
  const name = t[flowNames[flow.kind]];
  const running = flow.on && !paused;
  const { ratings } = settings;
  const time = duration(flow.delay);
  const numbers = { sent: count(flow.sent), stopped: count(flow.stopped), waiting: count(flow.waiting) };
  return (
    <li className="flow" data-on={running ? '' : undefined}>
      <div className="flow-head">
        <h2>{name}</h2>
        <strong className={running ? 'channel-good' : 'muted'}>
          {!flow.on ? t.flowOff : paused ? t.flowPaused : t.flowOn}
        </strong>
      </div>
      <ol className="flow-path">
        <li>{t[starts[flow.kind]]}</li>
        <li>
          {flow.delay === 0
            ? t.waitNone
            : fill(flow.kind === 'survey' ? t.waitAfter : t.waitSilent, { time })}
        </li>
        <li>{flow.acts === 'task' ? t.endTask : t.endMessage}</li>
      </ol>
      {(flow.on || flow.sent + flow.stopped + flow.waiting > 0) && (
        <p className="small muted">{fill(t.flowTotals, numbers)}</p>
      )}
      {flow.kind === 'survey' && ratings.asked > 0 && (
        <p>
          {fill(t.ratingTotals, {
            asked: count(ratings.asked),
            answered: count(ratings.answered),
            good: count(ratings.good),
            low: count(ratings.low),
          })}
          {ratings.answered < 10 && <span className="small muted"> {t.ratingFew}</span>}
        </p>
      )}
      {settings.mayEdit && (
        <>
          {flow.on && (own || !paused) && (
            <div>
              <button
                className="quiet"
                disabled={busy}
                aria-label={fill(own ? t.resumeNamed : t.pauseNamed, { name })}
                onClick={() => void run(() => send({ action: 'pause', target, on: !own }))}
              >
                {own ? t.resume : t.pause}
              </button>
            </div>
          )}
          <details>
            <summary>
              {t.changeFlow}
              <span className="sr-only">: {name}</span>
            </summary>
            <FlowForm key={JSON.stringify([flow.on, draftOf(flow)])} flow={flow} settings={settings} />
          </details>
        </>
      )}
    </li>
  );
}

const draftOf = ({ kind, delay, acts, channels, en, ar, templates }: WorkflowView) => ({
  kind,
  delay,
  acts,
  channels,
  en,
  ar,
  templates,
});
type Draft = ReturnType<typeof draftOf>;

/** Nothing can be turned on before the person has seen who it reaches and how to stop it. */
function FlowForm({ flow, settings }: { flow: WorkflowView; settings: OutreachSettings }) {
  const t = useText();
  const { active, busy, run, post } = useWorkspace();
  const send = useSend();
  const [draft, setDraft] = useState<Draft>(() => draftOf(flow));
  const [unit, setUnit] = useState<Unit>(() => unitOf(flow.delay));
  const [length, setLength] = useState(() => String(flow.delay / units[unitOf(flow.delay)]));
  const [dry, setDry] = useState<DryRun>();
  const survey = flow.kind === 'survey';
  const change = (part: Partial<Draft>) => {
    setDraft((now) => ({ ...now, ...part }));
    setDry(undefined);
  };
  const wait = (value: string, by: Unit) => {
    setLength(value);
    setUnit(by);
    change({ delay: Math.round(Number(value) * units[by]) });
  };
  const send_ = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const step = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    void run(async () => {
      if (step === 'save') return send({ action: 'save-workflow', on: true, ...draft });
      setDry(await post(path, { action: 'preview-workflow', ...draft }));
    });
  };
  const sample = (language: Language): Values => ({
    name: { en, ar }[language].sampleName,
    business: active.name,
    offer: { en, ar }[language].sampleOffer,
    amount: priced(12_000, active.currency, language),
    link: `${window.location.origin}/pay/…`,
  });
  const whatsapp = settings.channels.some(({ kind }) => kind === 'whatsapp');
  const email = settings.channels.some(
    ({ id, kind }) => kind === 'email' && (!draft.channels.length || draft.channels.includes(id)),
  );
  return (
    <form className="stack" onSubmit={send_}>
      <div className="fields">
        <label>
          {t.waitLength}
          <input
            type="number"
            required
            min={0}
            max={Math.floor(43_200 / units[unit])}
            value={length}
            onChange={(event) => wait(event.target.value, unit)}
          />
        </label>
        <label>
          {t.waitUnit}
          <select value={unit} onChange={(event) => wait(length, event.target.value as Unit)}>
            {(Object.keys(units) as Unit[]).map((name) => (
              <option key={name} value={name}>
                {t[name]}
              </option>
            ))}
          </select>
        </label>
        {!survey && (
          <label>
            {t.whatHappens}
            <select
              value={draft.acts}
              onChange={(event) => change({ acts: event.target.value as Draft['acts'] })}
            >
              <option value="send">{t.sendMessage}</option>
              <option value="task">{t.leaveTask}</option>
            </select>
          </label>
        )}
      </div>
      <OnlyChannels
        channels={settings.channels}
        chosen={draft.channels}
        onChange={(channels) => change({ channels })}
      />
      {draft.acts === 'send' &&
        (['en', 'ar'] as const).map((language) => (
          <div className="stack" key={language}>
            <WordingField
              label={language === 'en' ? t.englishWording : t.arabicWording}
              language={language}
              fields={fieldsFor[flow.kind]}
              value={draft[language]}
              onChange={(value) => change({ [language]: value })}
            />
            <Bubble
              label={t.looksLike}
              language={language}
              text={render(draft[language], sample(language))}
            />
            {email && (
              <p className="hint">
                {t.leaveAdded} <bdi lang={language}>{sampleLeaveLine(language)}</bdi>
              </p>
            )}
            {whatsapp && (
              <TemplateChoice
                workflow={flow.kind}
                language={language}
                templates={settings.templates.filter(
                  ({ channel_id }) => !draft.channels.length || draft.channels.includes(channel_id),
                )}
                fields={fieldsFor[flow.kind]}
                chosen={draft.templates[language]}
                sample={sample(language)}
                onChange={(choice) => change({ templates: { ...draft.templates, [language]: choice } })}
              />
            )}
          </div>
        ))}
      {dry && <Rehearsal dry={dry} />}
      <div className="row">
        {(flow.on || dry) && (
          <button className="primary" value="save" disabled={busy}>
            {flow.on ? t.saveFlow : t.turnOn}
          </button>
        )}
        {!dry && (
          <button className={flow.on ? 'quiet' : 'primary'} value="check" disabled={busy}>
            {t.checkFirst}
          </button>
        )}
        {flow.on && (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => void run(() => send({ action: 'save-workflow', on: false, ...draftOf(flow) }))}
          >
            {t.turnOff}
          </button>
        )}
      </div>
    </form>
  );
}

export function OnlyChannels({
  channels,
  chosen,
  onChange,
}: {
  channels: OutreachSettings['channels'];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  const t = useText();
  if (channels.length < 2) return null;
  return (
    <fieldset className="stack tight">
      <legend>{t.onlyChannels}</legend>
      <div className="row">
        {channels.map(({ id, kind, name }) => (
          <label className="toggle" key={id}>
            <input
              type="checkbox"
              checked={chosen.includes(id)}
              onChange={(event) =>
                onChange(event.target.checked ? [...chosen, id] : chosen.filter((one) => one !== id))
              }
            />
            {name ?? t[kinds[kind]]}
          </label>
        ))}
      </div>
      <p className="hint">{t.onlyChannelsHelp}</p>
    </fieldset>
  );
}

/** Which approved wording stands in when WhatsApp no longer takes free text, and what fills its gaps. */
export function TemplateChoice({
  named = 'templateFor',
  none = 'noTemplateChosen',
  required,
  workflow,
  language,
  templates,
  fields,
  chosen,
  sample,
  onChange,
}: {
  named?: Label;
  none?: Label;
  required?: boolean;
  workflow: OutreachKind;
  language: Language;
  templates: Template[];
  fields: readonly Field[];
  chosen?: { name: string; values: Record<string, Field> };
  sample: Values;
  onChange: (choice?: { name: string; values: Record<string, Field> }) => void;
}) {
  const t = useText();
  const usable = templates.filter((one) => ready(one) && speaks(one, language));
  const options = usable.filter((one) => suits(workflow, one));
  const template = options.find(({ name }) => name === chosen?.name);
  // One that was chosen earlier stays in view, so its owner sees why it no longer goes and can take it out.
  const lost = !!chosen && !template;
  const label = fill(t[named], { language: language === 'en' ? t.english : t.arabic });
  if (!options.length && !lost)
    return (
      <p className="hint">
        <strong>{label}</strong>
        <br />
        {workflow === 'survey' ? t.noTemplateYet : t.noMarketingTemplate}
      </p>
    );
  return (
    <>
      <label>
        {label}
        <select
          required={required}
          value={chosen?.name ?? ''}
          onChange={(event) =>
            onChange(event.target.value ? { name: event.target.value, values: {} } : undefined)
          }
        >
          <option value="">{t[none]}</option>
          {[...new Set([...(lost ? [chosen.name] : []), ...options.map(({ name }) => name)])].map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        {lost && (
          <span className="hint">
            {usable.some(({ name }) => name === chosen.name) ? t.why_wrongTemplate : t.templateGone}
          </span>
        )}
      </label>
      {template && chosen && (
        <>
          {template.fields.length > 0 && (
            <div className="fields">
              {template.fields.map((part) => (
                <label key={part}>
                  {fill(t.templatePart, { part })}
                  <select
                    required
                    value={chosen.values[part] ?? ''}
                    onChange={(event) =>
                      onChange({
                        ...chosen,
                        values: { ...chosen.values, [part]: event.target.value as Field },
                      })
                    }
                  >
                    <option value="" disabled>
                      {t.chooseWord}
                    </option>
                    {fields.map((field) => (
                      <option key={field} value={field}>
                        {t[fieldLabels[field]]}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          <Bubble
            label={t.looksLike}
            language={language}
            text={fillTemplate(
              template,
              Object.fromEntries(
                Object.entries(chosen.values).map(([part, field]) => [part, sample[field] ?? '']),
              ),
            )}
          />
        </>
      )}
    </>
  );
}

function Rehearsal({ dry }: { dry: DryRun }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const reason = useReason();
  return (
    <m.section
      className="rehearsal stack"
      aria-label={t.dryTitle}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div>
        <h3>{t.dryTitle}</h3>
        <p role="status">
          {dry.total ? fill(t.dryCount, { count: count(dry.total) }) : t.dryNone}{' '}
          {dry.total > dry.samples.length && `${fill(t.dryLatest, { shown: count(dry.samples.length) })} `}
          {t.dryNothingSent}
        </p>
      </div>
      {dry.samples.length > 0 && (
        <ul className="lines">
          {dry.samples.map((sample, at) => (
            <li className="stack tight rehearsal-row" key={`${sample.conversation}:${at}`}>
              <p>
                <Link href={conversationLink(sample.conversation)}>
                  <bdi>{sample.name}</bdi>
                </Link>
                {' · '}
                <span className="small muted">
                  {sample.do === 'send'
                    ? fill(t.wouldGo, { time: date(sample.at) })
                    : fill(
                        sample.do === 'wait' ? t.wouldWait : sample.do === 'task' ? t.wouldTask : t.wouldStop,
                        { reason: reason(sample.reason) },
                      )}
                </span>
              </p>
              {sample.text && <Bubble text={sample.text} language={sample.language} />}
            </li>
          ))}
        </ul>
      )}
      <ul className="stack tight small">
        <li>{t.dryFromNow}</li>
        <li>{t.dryStop}</li>
        <li>{t.dryPause}</li>
      </ul>
    </m.section>
  );
}

function Limits({ policy }: { policy: OutreachSettings['policy'] }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const send = useSend();
  const [day, setDay] = useState(policy.perDay);
  return (
    <section className="section" aria-label={t.limitsTitle}>
      <h2>{t.limitsTitle}</h2>
      <form
        className="stack"
        key={JSON.stringify(policy)}
        onSubmit={(event) =>
          submit(event, (fields) =>
            send({
              action: 'save-policy',
              policy: {
                quietFrom: fields.get('quietFrom'),
                quietTo: fields.get('quietTo'),
                perDay: Number(fields.get('perDay')),
                perWeek: Number(fields.get('perWeek')),
                perDeal: Number(fields.get('perDeal')),
                consent: fields.get('consent'),
              },
            }),
          )
        }
      >
        <div className="fields">
          <label>
            {t.quietFrom}
            <input name="quietFrom" type="time" dir="ltr" required defaultValue={policy.quietFrom} />
          </label>
          <label>
            {t.quietTo}
            <input name="quietTo" type="time" dir="ltr" required defaultValue={policy.quietTo} />
          </label>
        </div>
        <p className="hint">{t.quietHelp}</p>
        <div className="fields">
          <label>
            {t.perDay}
            <input
              name="perDay"
              type="number"
              min={1}
              max={5}
              required
              defaultValue={policy.perDay}
              onChange={(event) => setDay(Number(event.target.value) || 1)}
            />
          </label>
          <label>
            {t.perWeek}
            <input name="perWeek" type="number" min={day} max={14} required defaultValue={policy.perWeek} />
          </label>
          <label>
            {t.perDeal}
            <input name="perDeal" type="number" min={1} max={3} required defaultValue={policy.perDeal} />
          </label>
        </div>
        <fieldset className="stack tight choices">
          <legend>{t.whoMayGet}</legend>
          <label className="choice">
            <input
              type="radio"
              name="consent"
              value="recorded"
              defaultChecked={policy.consent === 'recorded'}
            />
            <span>
              {t.consentRecorded}
              <span className="hint">{t.consentRecordedHelp}</span>
            </span>
          </label>
          <label className="choice">
            <input
              type="radio"
              name="consent"
              value="wroteFirst"
              defaultChecked={policy.consent === 'wroteFirst'}
            />
            <span>
              {t.consentWroteFirst}
              <span className="hint">{t.consentWroteFirstHelp}</span>
            </span>
          </label>
        </fieldset>
        <div>
          <button className="primary" disabled={busy}>
            {t.saveLimits}
          </button>
        </div>
      </form>
    </section>
  );
}

function Sources({ settings }: { settings: OutreachSettings }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const send = useSend();
  const sources = [
    { target: 'workflow:manual', name: t.flowManual },
    { target: 'workflow:rule', name: t.flowRule },
    ...settings.channels.map(({ id, kind, name }) => ({
      target: `channel:${id}`,
      name: name ?? t[kinds[kind]],
    })),
  ];
  return (
    <section className="section" aria-label={t.pauseChannels}>
      <div>
        <h2>{t.pauseChannels}</h2>
        <p className="muted">{t.pauseChannelsHelp}</p>
      </div>
      <ul className="lines">
        {sources.map(({ target, name }) => {
          const paused = settings.pauses.some((pause) => pause.target === target);
          return (
            <li className="line line-wraps" key={target}>
              <span>
                <strong>
                  <bdi>{name}</bdi>
                </strong>
                {paused && <span className="small muted"> · {t.flowPaused}</span>}
              </span>
              <button
                className={paused ? 'primary' : 'quiet'}
                disabled={busy}
                aria-label={fill(paused ? t.resumeNamed : t.pauseNamed, { name })}
                onClick={() => void run(() => send({ action: 'pause', target, on: !paused }))}
              >
                {paused ? t.resume : t.pause}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Templates({ settings }: { settings: OutreachSettings }) {
  const t = useText();
  if (!settings.templates.length) return null;
  const state = (one: Template) =>
    ready(one)
      ? suits('manual', one)
        ? t.templateReady
        : t.templateService
      : one.status === 'APPROVED'
        ? t.templateUnusable
        : one.status === 'PENDING'
          ? t.templatePending
          : t.templateRefused;
  return (
    <section className="section" aria-label={t.templatesTitle}>
      <div>
        <h2>{t.templatesTitle}</h2>
        <p className="muted">{t.templatesHelp}</p>
      </div>
      <ul className="lines">
        {settings.templates.map((one) => (
          <li className="stack tight rehearsal-row" key={one.id}>
            <p>
              <strong>
                <bdi>{one.name}</bdi>
              </strong>{' '}
              <span className="small muted">
                <bdi>{one.language}</bdi> · {state(one)}
              </span>
            </p>
            <p className="small" dir="auto">
              {one.body}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
