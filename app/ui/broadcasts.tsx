'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Audience, BroadcastPreview, Broadcasts, BroadcastView } from '../../src/broadcasts';
import type { ContactRow } from '../../src/records';
import type { ChannelKind } from '../../src/channels';
import {
  fieldsFor,
  type Language,
  render,
  sampleLeaveLine,
  stopLine,
  type Values,
} from '../../src/outreach-text';
import { fillTemplate, pick } from '../../src/templates';
import { ar, en } from '../language';
import { stageLabels } from '../stages';
import { kinds } from './channels';
import { load, useList } from './data';
import { TemplateChoice } from './followups';
import { Page } from './frame';
import { Bubble, useReason, WordingField } from './outreach-words';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
type Draft = Pick<
  BroadcastView,
  'name' | 'channel' | 'audience' | 'en' | 'ar' | 'templates' | 'perMinute'
> & { due: string | null };

const path = '/api/broadcasts';
const listPath = `${path}?view=list`;
const everyone: Audience = {
  language: 'any',
  labels: [],
  interests: [],
  professions: [],
  countries: [],
  stages: [],
  bought: 'any',
  product: null,
  wroteWithin: null,
  silentFor: null,
};
const draftOf = ({
  name,
  channel,
  audience,
  en,
  ar,
  templates,
  dueLocal,
  perMinute,
}: BroadcastView): Draft => ({ name, channel, audience, en, ar, templates, due: dueLocal, perMinute });

/** Several broadcasts can wait, and only an owner can let one go. */
export function BroadcastPrompt() {
  const t = useText();
  const { snapshot, active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  if (!snapshot.broadcasts) return null;
  return (
    <section className="panel stack tight">
      <h2>{fill(t.broadcastWaitingOwner, { count: count(snapshot.broadcasts) })}</h2>
      <div>
        <Link className="button quiet" href="/settings/broadcasts">
          {t.broadcastReview}
        </Link>
      </div>
    </section>
  );
}

function useSend() {
  const { post, refresh, notify } = useWorkspace();
  return async (action: object) => {
    try {
      await post(path, action);
      notify('saved');
    } finally {
      await refresh();
    }
  };
}

export function BroadcastsPage() {
  const t = useText();
  const { page, rows, more, busy, failed, retry, showMore } = useList<
    BroadcastView,
    Omit<Broadcasts, 'rows' | 'next'>
  >(listPath);
  const [writing, setWriting] = useState<boolean>();
  const places = page && (page.channels.length > 0 || page.practice);
  return (
    <Page title={t.broadcasts} note={t.broadcastsHelp}>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.broadcastsError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!page && !failed && <ThreadLoader label={t.loading} />}
      {page && rows && (
        <>
          <Moving page={page} rows={rows} />
          {!page.mayEdit && <p className="muted">{t.leadOnly}</p>}
          {!places && <p>{t.broadcastsNoChannel}</p>}
          {places && page.mayEdit && !writing && (
            <div>
              <button className="primary" autoFocus={writing === false} onClick={() => setWriting(true)}>
                {t.broadcastNew}
              </button>
            </div>
          )}
          {writing && (
            <section className="section" aria-label={t.broadcastNew}>
              <h2>{t.broadcastNew}</h2>
              <BroadcastForm page={page} onDone={() => setWriting(false)} />
            </section>
          )}
          {places && rows.length === 0 && !writing && <p className="muted">{t.broadcastsNone}</p>}
          <ul className="flows">
            {rows.map((row) => (
              <Broadcast key={row.id} row={row} page={page} />
            ))}
          </ul>
          {more && (
            <div>
              <button className="quiet" disabled={busy} onClick={() => void showMore()}>
                {t.showMore}
              </button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}

type Shared = Omit<Broadcasts, 'rows' | 'next'>;

/** The emergency stop. It is here only while something could still leave. */
function Moving({ page, rows }: { page: Shared; rows: BroadcastView[] }) {
  const t = useText();
  const { active, busy, run, post, refresh, notify } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const moving = rows.filter(({ state }) => state === 'scheduled' || state === 'sending').length;
  const { paused } = page;
  if (!paused && !moving) return null;
  return (
    <section className="flow-state" data-on={paused ? undefined : ''} aria-live="polite">
      <div>
        <h2>{paused ? t.broadcastsPaused : fill(t.broadcastsMoving, { count: count(moving) })}</h2>
        {paused && (
          <p className="small">{fill(t.broadcastsPausedBy, { by: paused.by, time: date(paused.at) })}</p>
        )}
      </div>
      {page.mayEdit &&
        (paused?.everything ? (
          <Link className="button quiet" href="/settings/followups">
            {t.autoFollowups}
          </Link>
        ) : (
          <button
            className={paused ? 'primary' : 'danger'}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/outreach', { action: 'pause', target: 'workflow:broadcast', on: !paused });
                await refresh();
                notify('saved');
              })
            }
          >
            {paused ? t.resume : t.pauseBroadcasts}
          </button>
        ))}
    </section>
  );
}

const stateNames: Record<BroadcastView['state'], Label> = {
  draft: 'broadcastDraft',
  asked: 'broadcastAsked',
  scheduled: 'broadcastScheduled',
  sending: 'broadcastSending',
  done: 'broadcastDone',
  stopped: 'broadcastStopped',
};
const reads = ['whatsapp', 'instagram', 'messenger'];

function useSample() {
  const { active } = useWorkspace();
  return (language: Language): Values => ({
    name: { en, ar }[language].sampleName,
    business: active.name,
  });
}

const withEnding = (words: string, sample: Values, language: Language, kind?: ChannelKind) =>
  `${render(words, sample)}\n\n${kind === 'email' ? sampleLeaveLine(language) : stopLine[language]}`;

/** The message in one language as a customer would read it, so an owner sees what they agree to. */
function says(
  { en, ar, templates, channel }: BroadcastView,
  page: Shared,
  language: Language,
  sample: Values,
) {
  const words = { en, ar }[language];
  if (words) return withEnding(words, sample, language, page.channels.find(({ id }) => id === channel)?.kind);
  const choice = templates[language];
  const here = page.templates.filter(({ channel_id }) => channel_id === channel);
  const template = choice && pick('broadcast', here, choice.name, language);
  if (!template) return null;
  return fillTemplate(
    template,
    Object.fromEntries(Object.entries(choice.values).map(([part, field]) => [part, sample[field] ?? ''])),
  );
}

function Broadcast({ row, page }: { row: BroadcastView; page: Shared }) {
  const t = useText();
  const { active, busy, run, post, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const send = useSend();
  const sample = useSample();
  const [editing, setEditing] = useState<boolean>();
  const [review, setReview] = useState<{ revision: string; seen: BroadcastPreview }>();
  const { id, name, revision, state } = row;
  const open = state === 'draft' || state === 'asked';
  const seen = review?.revision === revision ? review.seen : undefined;
  const channel = page.channels.find((one) => one.id === row.channel);
  const steps: [Label, boolean][] = [
    ['stepWritten', true],
    ['stepApproved', !!row.approvedAt],
    [state === 'sending' ? 'stepSending' : 'stepSent', state === 'done' || row.sent > 0],
  ];
  const settle = async (question: string, confirm: string, action: string, detail?: string) => {
    if (await ask({ title: fill(question, { name }), detail, confirm }))
      await run(() => send({ action, id }));
  };
  return (
    <li className="flow">
      <div className="flow-head">
        <h2 dir="auto">{name}</h2>
        <strong className={state === 'sending' || state === 'done' ? 'channel-good' : 'muted'}>
          {t[stateNames[state]]}
        </strong>
      </div>
      <ol className="flow-path">
        {steps.map(([label, reached]) => (
          <li key={label} data-reached={reached ? '' : undefined}>
            {t[label]}
          </li>
        ))}
      </ol>
      <p className="small muted">
        {channel ? <bdi>{channel.name ?? t[kinds[channel.kind]]}</bdi> : !row.channel && t.broadcastPractice}
        {(channel || !row.channel) && ' · '}
        {row.stoppedAt
          ? fill(t.broadcastStoppedBy, { by: row.stoppedBy ?? '', time: date(row.stoppedAt) })
          : row.approvedAt
            ? fill(t.broadcastApprovedBy, { by: row.approvedBy ?? '', time: date(row.approvedAt) })
            : row.askedBy
              ? fill(t.broadcastAskedBy, { by: row.askedBy })
              : fill(t.broadcastWrittenBy, { by: row.createdBy })}
        {row.due && !row.stoppedAt && state !== 'done' && ` · ${fill(t.approveAt, { time: date(row.due) })}`}
      </p>
      {!editing &&
        (['en', 'ar'] as const).map((language) => {
          const text = says(row, page, language, sample(language));
          return text && <Bubble key={language} language={language} text={text} />;
        })}
      {!open && <Results row={row} read={reads.includes(channel?.kind ?? '')} />}
      {open && page.mayEdit && !editing && (
        <>
          {seen ? (
            <Rehearsal seen={seen}>
              {seen.reach > 0 && (
                <>
                  <p>
                    {row.due ? fill(t.approveAt, { time: date(row.due) }) : page.mayApprove && t.approveNow}
                  </p>
                  <div>
                    <Decide row={row} page={page} reach={seen.reach} />
                  </div>
                </>
              )}
            </Rehearsal>
          ) : (
            <div className="row">
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    setReview({ revision, seen: await post(path, { action: 'preview', ...draftOf(row) }) }),
                  )
                }
              >
                {page.mayApprove ? t.approveReview : t.askReview}
              </button>
              <button
                className="quiet"
                autoFocus={editing === false}
                disabled={busy}
                onClick={() => setEditing(true)}
              >
                {t.editDraft}
              </button>
              <button
                className="danger"
                disabled={busy}
                onClick={() => void settle(t.discardConfirm, t.discardDraft, 'discard')}
              >
                {t.discardDraft}
              </button>
            </div>
          )}
          <Trial row={row} />
        </>
      )}
      {editing && open && <BroadcastForm page={page} row={row} onDone={() => setEditing(false)} />}
      {page.mayEdit && (state === 'scheduled' || state === 'sending') && (
        <div>
          <button
            className="danger"
            disabled={busy}
            onClick={() =>
              void settle(t.stopBroadcastConfirm, t.stopBroadcast, 'stop', t.stopBroadcastDetail)
            }
          >
            {t.stopBroadcast}
          </button>
        </div>
      )}
    </li>
  );
}

function Decide({ row, page, reach }: { row: BroadcastView; page: Shared; reach: number }) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSend();
  if (!page.mayApprove && row.state === 'asked') return <strong>{t.broadcastAsked}</strong>;
  return (
    <button
      className="primary"
      disabled={busy}
      onClick={() =>
        void run(() =>
          send({ action: page.mayApprove ? 'approve' : 'ask', id: row.id, revision: row.revision }),
        )
      }
    >
      {page.mayApprove ? fill(t.approveSend, { count: count(reach) }) : t.askSend}
    </button>
  );
}

/** Each figure is a count of messages, except the last two, which count people. */
function Results({ row, read }: { row: BroadcastView; read: boolean }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const reason = useReason();
  const missed = row.missed.reduce((sum, one) => sum + one.count, 0);
  const done = row.sent + row.failed + missed;
  const total = done + row.waiting;
  if (!total) return null;
  const progress = fill(t.broadcastProgress, { done: count(done), total: count(total) });
  const figures: [Label, number][] = [
    ['broadcastSent', row.sent],
    ...(row.waiting ? ([['broadcastWaiting', row.waiting]] as [Label, number][]) : []),
    ...(row.channel ? ([['broadcastDelivered', row.delivered]] as [Label, number][]) : []),
    ...(read ? ([['broadcastRead', row.read]] as [Label, number][]) : []),
    ['broadcastFailed', row.failed],
    ['broadcastReplied', row.replied],
    ['broadcastLeft', row.left],
  ];
  return (
    <>
      {row.state === 'sending' && (
        <div className="stack tight">
          <span className="small">{progress}</span>
          <progress value={done} max={total} aria-label={progress} />
        </div>
      )}
      <dl className="tally">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt>{t[label]}</dt>
            <dd>{count(value)}</dd>
          </div>
        ))}
      </dl>
      {row.held.length > 0 && (
        <ul className="stack tight small" aria-label={t.broadcastWaiting}>
          {row.held.map((one) => (
            <li key={one.reason}>
              {t.broadcastWaiting}: {count(one.count)} · {reason(one.reason)}
            </li>
          ))}
        </ul>
      )}
      {missed > 0 && (
        <details>
          <summary>{fill(t.broadcastMissed, { count: count(missed) })}</summary>
          <ul className="stack tight small">
            {row.missed.map((one) => (
              <li key={one.reason}>
                {count(one.count)} · {reason(one.reason)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Trial({ row }: { row: BroadcastView }) {
  const t = useText();
  const { active, busy, run, submit } = useWorkspace();
  const send = useSend();
  const [found, setFound] = useState<ContactRow[]>();
  const [sent, setSent] = useState(false);
  return (
    <details>
      <summary>
        {t.testTitle}
        <span className="sr-only">: {row.name}</span>
      </summary>
      <div className="stack">
        <p className="hint">{t.testHelp}</p>
        <form
          className="stack tight"
          onSubmit={(event) =>
            submit(event, async (fields) => {
              setSent(false);
              const query = new URLSearchParams({ q: String(fields.get('q')) });
              const { rows } = await load<{ rows: ContactRow[] }>(`/api/contacts?${query}`, active.id);
              setFound(rows.slice(0, 5));
            })
          }
        >
          <label>
            {t.testFind}
            <input name="q" type="search" required placeholder={t.searchCustomers} />
          </label>
          <div>
            <button className="quiet" disabled={busy}>
              {t.testSearch}
            </button>
          </div>
        </form>
        <div role="status" className="stack tight">
          {found?.length === 0 && <p>{t.testNobody}</p>}
          {sent && <p>{t.testSent}</p>}
        </div>
        {!!found?.length && (
          <ul className="lines">
            {found.map((one) => (
              <li className="line" key={one.id}>
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const { id } = row;
                      await send({ action: 'test', id, contact: one.id, request: crypto.randomUUID() });
                      setSent(true);
                    })
                  }
                >
                  {fill(t.testSend, { name: one.name })}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

function Rehearsal({ seen, children }: { seen: BroadcastPreview; children?: ReactNode }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const reason = useReason();
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that asked for this is gone, so the keyboard continues from the answer.
  useEffect(() => heading.current?.focus(), []);
  const counts: [Label, number][] = [
    ['broadcastMatched', seen.matched],
    ['broadcastNoConsent', seen.noConsent],
    ['broadcastOptedOut', seen.optedOut],
    ['broadcastDuplicates', seen.duplicates],
  ];
  return (
    <m.section
      className="rehearsal stack"
      aria-label={t.broadcastCheckTitle}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div role="status">
        <h3 ref={heading} tabIndex={-1}>
          {fill(t.broadcastReach, { count: count(seen.reach) })}
        </h3>
        <ul className="small">
          {counts.map(([label, value]) => (
            <li key={label}>{fill(t[label], { count: count(value) })}</li>
          ))}
        </ul>
      </div>
      {seen.reach === 0 && <p>{t.broadcastNobody}</p>}
      {seen.samples.length > 0 && (
        <div>
          <h4>{t.broadcastFirst}</h4>
          <ul className="lines">
            {seen.samples.map((sample) => (
              <li className="stack tight rehearsal-row" key={sample.conversation}>
                <p>
                  <Link href={conversationLink(sample.conversation)}>
                    <bdi>{sample.name}</bdi>
                  </Link>
                  {' · '}
                  <span className="small muted">
                    {sample.do === 'send'
                      ? fill(t.wouldGo, { time: date(sample.at) })
                      : fill(sample.do === 'wait' ? t.wouldWait : t.wouldStop, {
                          reason: reason(sample.reason),
                        })}
                  </span>
                </p>
                {sample.text && <Bubble text={sample.text} language={sample.language} />}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="small">
        {t.dryNothingSent} {t.broadcastChecksAgain}
      </p>
      {children}
    </m.section>
  );
}

function Several({
  label,
  options,
  chosen,
  onChange,
}: {
  label: string;
  options: { value: string; name: string }[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  // Something chosen earlier stays visible even when no customer has it any more.
  const all = [
    ...options,
    ...chosen
      .filter((value) => !options.some((option) => option.value === value))
      .map((value) => ({ value, name: value })),
  ];
  if (!all.length) return null;
  return (
    <details>
      <summary>
        {label}
        {chosen.length > 0 && (
          <span className="small muted">&nbsp;· {fill(t.chosenCount, { count: count(chosen.length) })}</span>
        )}
      </summary>
      <fieldset>
        <legend className="sr-only">{label}</legend>
        <div className="row">
          {all.map(({ value, name }) => (
            <label className="toggle" key={value}>
              <input
                type="checkbox"
                checked={chosen.includes(value)}
                onChange={(event) =>
                  onChange(event.target.checked ? [...chosen, value] : chosen.filter((one) => one !== value))
                }
              />
              <bdi>{name}</bdi>
            </label>
          ))}
        </div>
      </fieldset>
    </details>
  );
}

const paces = [10, 30, 60];

/** Saving keeps a draft. The check shows who it would reach and sends nothing. */
function BroadcastForm({ page, row, onDone }: { page: Shared; row?: BroadcastView; onDone: () => void }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run, post } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const send = useSend();
  const [id] = useState(() => row?.id ?? crypto.randomUUID());
  const [draft, setDraft] = useState<Draft>(() =>
    row
      ? draftOf(row)
      : {
          name: '',
          channel: page.channels[0]?.id ?? null,
          audience: everyone,
          en: null,
          ar: null,
          templates: {},
          due: null,
          perMinute: paces[1],
        },
  );
  const [timed, setTimed] = useState(!!draft.due);
  const [seen, setSeen] = useState<BroadcastPreview>();
  const change = (part: Partial<Draft>) => {
    setDraft((now) => ({ ...now, ...part }));
    setSeen(undefined);
  };
  const choose = (part: Partial<Audience>) => change({ audience: { ...draft.audience, ...part } });
  const { audience } = draft;
  const { options } = page;
  const kind = page.channels.find((one) => one.id === draft.channel)?.kind;
  const whatsapp = kind === 'whatsapp';
  const languages: Language[] = audience.language === 'any' ? ['en', 'ar'] : [audience.language];
  const regions = new Intl.DisplayNames(locale, { type: 'region' });
  const plain = (values: string[]) => values.map((value) => ({ value, name: value }));
  const number = (value: string) => (value ? Number(value) : null);
  const sample = useSample();
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const step = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    // Only what the chosen channel and language use is kept, so nobody approves words that never leave.
    const used = <Value,>(language: Language, value: Value) => (languages.includes(language) ? value : null);
    const body = {
      ...draft,
      en: whatsapp ? null : used('en', draft.en),
      ar: whatsapp ? null : used('ar', draft.ar),
      templates: whatsapp
        ? Object.fromEntries(languages.map((language) => [language, draft.templates[language]]))
        : {},
      due: timed ? draft.due : null,
    };
    void run(async () => {
      if (step !== 'save') return setSeen(await post(path, { action: 'preview', ...body }));
      await send({ action: 'save', id, revision: row?.revision ?? null, ...body });
      onDone();
    });
  };
  return (
    <form className="stack" onSubmit={save}>
      <div className="fields">
        <label>
          {t.broadcastName}
          <input
            autoFocus
            required
            maxLength={140}
            dir="auto"
            value={draft.name}
            onChange={(event) => change({ name: event.target.value })}
          />
          <span className="hint">{t.broadcastNameHelp}</span>
        </label>
        <label>
          {t.broadcastOn}
          <select
            value={draft.channel ?? ''}
            onChange={(event) => change({ channel: event.target.value || null })}
          >
            {page.channels.map((channel) => (
              <option key={channel.id} value={channel.id}>
                {channel.name ?? t[kinds[channel.kind]]}
              </option>
            ))}
            {(page.practice || !draft.channel) && <option value="">{t.broadcastPractice}</option>}
          </select>
        </label>
      </div>
      <fieldset className="stack tight">
        <legend>{t.broadcastWho}</legend>
        <p className="hint">{t.broadcastWhoHelp}</p>
        <div className="fields">
          <label>
            {t.broadcastReaders}
            <select
              value={audience.language}
              onChange={(event) => choose({ language: event.target.value as Audience['language'] })}
            >
              <option value="any">{t.readersAny}</option>
              <option value="en">{t.readersEn}</option>
              <option value="ar">{t.readersAr}</option>
            </select>
          </label>
          <label>
            {t.boughtBefore}
            <select
              value={audience.bought}
              onChange={(event) =>
                choose({ bought: event.target.value as Audience['bought'], product: null })
              }
            >
              <option value="any">{t.boughtAny}</option>
              <option value="yes">{t.boughtYes}</option>
              <option value="no">{t.boughtNo}</option>
            </select>
          </label>
          {audience.bought !== 'any' && options.products.length > 0 && (
            <label>
              {t.boughtWhat}
              <select
                value={audience.product ?? ''}
                onChange={(event) => choose({ product: event.target.value || null })}
              >
                <option value="">{t.boughtAnything}</option>
                {options.products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t.wroteWithin}
            <input
              type="number"
              min={1}
              max={3650}
              value={audience.wroteWithin ?? ''}
              onChange={(event) => choose({ wroteWithin: number(event.target.value) })}
            />
          </label>
          <label>
            {t.silentFor}
            <input
              type="number"
              min={1}
              max={3650}
              value={audience.silentFor ?? ''}
              onChange={(event) => choose({ silentFor: number(event.target.value) })}
            />
          </label>
        </div>
        <Several
          label={t.broadcastStages}
          options={Object.entries(stageLabels).map(([value, label]) => ({ value, name: t[label] }))}
          chosen={audience.stages}
          onChange={(stages) => choose({ stages: stages as Audience['stages'] })}
        />
        <Several
          label={t.labels}
          options={plain(options.labels)}
          chosen={audience.labels}
          onChange={(labels) => choose({ labels })}
        />
        <Several
          label={t.interests}
          options={plain(options.interests)}
          chosen={audience.interests}
          onChange={(interests) => choose({ interests })}
        />
        <Several
          label={t.profession}
          options={plain(options.professions)}
          chosen={audience.professions}
          onChange={(professions) => choose({ professions })}
        />
        <Several
          label={t.country}
          options={options.countries.map((value) => ({ value, name: regions.of(value) ?? value }))}
          chosen={audience.countries}
          onChange={(countries) => choose({ countries })}
        />
      </fieldset>
      <fieldset className="stack">
        <legend>{t.broadcastSays}</legend>
        <p className="hint">{whatsapp ? t.broadcastTemplateHelp : t.broadcastStopLine}</p>
        {languages.map((language) =>
          whatsapp ? (
            <TemplateChoice
              key={language}
              named="broadcastTemplateFor"
              none="broadcastTemplateNone"
              required
              workflow="broadcast"
              language={language}
              templates={page.templates.filter(({ channel_id }) => channel_id === draft.channel)}
              fields={fieldsFor.broadcast}
              chosen={draft.templates[language]}
              sample={sample(language)}
              onChange={(choice) => change({ templates: { ...draft.templates, [language]: choice } })}
            />
          ) : (
            <div className="stack" key={language}>
              <WordingField
                label={language === 'en' ? t.englishWording : t.arabicWording}
                language={language}
                fields={fieldsFor.broadcast}
                value={draft[language] ?? ''}
                onChange={(value) => change({ [language]: value })}
              />
              {draft[language] && (
                <Bubble
                  label={t.looksLike}
                  language={language}
                  text={withEnding(draft[language], sample(language), language, kind)}
                />
              )}
            </div>
          ),
        )}
      </fieldset>
      <div className="fields">
        <label>
          {t.broadcastWhen}
          <select
            value={timed ? 'set' : 'now'}
            onChange={(event) => {
              setTimed(event.target.value === 'set');
              setSeen(undefined);
            }}
          >
            <option value="now">{t.whenApproved}</option>
            <option value="set">{t.whenSet}</option>
          </select>
        </label>
        {timed && (
          <label>
            {t.time}
            <input
              type="datetime-local"
              required
              value={draft.due ?? ''}
              onChange={(event) => change({ due: event.target.value })}
            />
          </label>
        )}
        <label>
          {t.broadcastPace}
          <select
            value={draft.perMinute}
            onChange={(event) => change({ perMinute: Number(event.target.value) })}
          >
            {[...new Set([...paces, draft.perMinute])]
              .sort((a, b) => a - b)
              .map((pace) => (
                <option key={pace} value={pace}>
                  {fill(t.perMinute, { count: count(pace) })}
                </option>
              ))}
          </select>
          <span className="hint">{t.broadcastPaceHelp}</span>
        </label>
      </div>
      {seen && <Rehearsal seen={seen} />}
      <div className="row">
        <button className="primary" value="save" disabled={busy}>
          {t.saveDraft}
        </button>
        <button className="quiet" value="check" disabled={busy}>
          {t.checkFirst}
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
