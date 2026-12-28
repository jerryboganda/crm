'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CommentSettings as Settings, CommentTopic } from '../../src/comment-answers';
import { commentSteps, type CommentStep, commentSupport, permissionsFor } from '../../src/comment-support';
import type { en } from '../language';
import { platformNames, placementNames } from './comments';
import { useRecord } from './data';
import { Empty } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { NumberTable } from './number-table';
import { Bubble } from './outreach-words';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { State } from './toolbar';

type Label = keyof typeof en;
const path = '/api/comments/topics';
const stepNames: Record<CommentStep, Label> = {
  read: 'supportRead',
  reply: 'supportReply',
  private: 'supportPrivate',
  hide: 'supportHide',
  delete: 'supportDelete',
};

function useSend() {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object, onSaved?: () => void) => {
    cache.set(path, await post(path, action));
    // Before the rest is fetched, so a form opened again at once is not cleared under somebody's hands.
    onSaved?.();
    await refresh();
    notify('saved');
  };
}

export function CommentSettings() {
  const t = useText();
  const { value, error, retry } = useRecord<Settings>(path);
  return (
    <Page title={t.commentSettingsTitle} note={t.commentSettingsHelp}>
      {error && <LoadFault label={t.commentSettingsError} onRetry={retry} />}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {/* A page that delivers nothing comes before the answers, since none of them can leave through it. */}
          {!value.lines.length && <NoPage />}
          <Lines
            name={t.commentPagesFix}
            lines={value.lines.filter(({ state }) => state !== 'ready')}
            broken
          />
          <Topics settings={value} />
          <Lines name={t.commentPagesWork} lines={value.lines.filter(({ state }) => state === 'ready')} />
          <Support missing={[...new Set(value.lines.flatMap(({ missing }) => missing))]} />
        </>
      )}
    </Page>
  );
}

function NoPage() {
  const t = useText();
  const { active } = useWorkspace();
  return (
    <Empty
      icon="plug"
      title={t.commentLinesNone}
      action={
        active.role === 'owner' && (
          <Link className="button primary" href="/settings/channels">
            {t.commentToChannels}
          </Link>
        )
      }
    />
  );
}

function Lines({ name, lines, broken }: { name: string; lines: Settings['lines']; broken?: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const names = (list: string[]) =>
    new Intl.ListFormat(locale, { type: 'conjunction' }).format(list.map((name) => `\u2068${name}\u2069`));
  const words = ({ state, missing }: Settings['lines'][number]) =>
    ({
      ready: t.commentLineReady,
      off: t.commentLineOff,
      token: t.commentWhyToken,
      silent: t.commentLineSilent,
      missing: fill(t.commentLineMissing, { names: names(missing) }),
    })[state];
  if (!lines.length) return null;
  return (
    <section className="panel chat-panel" aria-label={name}>
      <h2>{name}</h2>
      <ul className="lines">
        {lines.map((line) => (
          <li key={`${line.channel}:${line.platform}`} className="stack tight rehearsal-row">
            <div className="channel-line">
              <h3>
                {t[platformNames[line.platform]]} · <bdi>{line.name}</bdi>
              </h3>
              <State tone={broken ? 'bad' : 'good'}>{broken ? t.commentStateFix : t.commentStateReady}</State>
            </div>
            <p className={broken ? undefined : 'small'}>{words(line)}</p>
            <p className="small muted">
              {line.last_at ? fill(t.commentLineLast, { time: date(line.last_at) }) : t.commentLineNever}
            </p>
          </li>
        ))}
      </ul>
      {active.role === 'owner' && broken && (
        <div>
          <Link className="button primary" href="/settings/channels">
            {t.commentToChannels}
          </Link>
        </div>
      )}
    </section>
  );
}

function Topics({ settings }: { settings: Settings }) {
  const t = useText();
  const [added, setAdded] = useState(0);
  const { topics, mayEdit } = settings;
  return (
    <section className="panel chat-panel" aria-label={t.commentTopicsTitle}>
      <h2>{t.commentTopicsTitle}</h2>
      <p className="muted">{t.commentTopicsHelp}</p>
      {!topics.length && <p>{t.topicsNone}</p>}
      {mayEdit && (
        <Fold key={added} icon="plus" label={t.commentTopicAdd}>
          <TopicForm settings={settings} onSaved={() => setAdded((times) => times + 1)} />
        </Fold>
      )}
      {topics.length > 0 && (
        <ul className="lines">
          {topics.map((topic) => (
            <li key={topic.id} className="stack tight rehearsal-row">
              <Topic topic={topic} settings={settings} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Topic({ topic, settings }: { topic: CommentTopic; settings: Settings }) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const { locale } = usePreferences();
  const send = useSend();
  const on = !!topic.approved_at;
  return (
    <>
      <div className="channel-line">
        <h3 dir="auto">{topic.name}</h3>
        <State tone={on ? 'good' : 'wait'}>{on ? t.topicStateOn : t.topicStateOff}</State>
      </div>
      <p className="small muted">
        {fill(t.topicFor, {
          words: `\u2068${topic.words.join(locale === 'ar' ? '، ' : ', ')}\u2069`,
          platform: topic.platform ? t[platformNames[topic.platform]] : t.commentsBoth,
          where: topic.placement
            ? t[topic.placement === 'ad' ? 'commentsOnAds' : 'commentsOnPosts']
            : t.commentsAnywhere,
        })}
      </p>
      <div className="both-languages">
        {topic.en && <Bubble language="en" text={topic.en} />}
        {topic.ar && <Bubble language="ar" text={topic.ar} />}
      </div>
      <p className={on ? 'small muted' : undefined}>
        {on
          ? fill(t.topicOn, {
              name: `\u2068${topic.approved_by ?? ''}\u2069`,
              time: date(topic.approved_at!),
            })
          : t.topicOff}
      </p>
      {topic.sent > 0 && <p className="small muted">{fill(t.topicSent, { count: count(topic.sent) })}</p>}
      {settings.mayEdit && (
        <div className="actions">
          <button
            className={on ? 'quiet' : 'primary'}
            disabled={busy}
            onClick={() =>
              void run(() =>
                send({
                  topic: topic.id,
                  ...(on ? { action: 'pause' } : { action: 'approve', version: topic.version }),
                }),
              )
            }
          >
            <Icon name={on ? 'pause' : 'check'} size={20} />
            {on ? t.topicPause : t.commentTopicApprove}
            <span className="sr-only">: {topic.name}</span>
          </button>
          <Fold
            key={JSON.stringify(topic)}
            icon="edit"
            label={
              <span>
                {t.change}
                <span className="sr-only">: {topic.name}</span>
              </span>
            }
          >
            <TopicForm topic={topic} settings={settings}>
              <button
                type="button"
                className="danger at-end"
                disabled={busy}
                onClick={() =>
                  void ask({ title: topic.name, detail: t.topicRemoveAsk, confirm: t.remove }).then(
                    (agreed) => {
                      if (agreed) void run(() => send({ action: 'remove', topic: topic.id }));
                    },
                  )
                }
              >
                <Icon name="trash" size={20} />
                {t.remove}
              </button>
            </TopicForm>
          </Fold>
        </div>
      )}
    </>
  );
}

function TopicForm({
  topic,
  settings,
  onSaved,
  children,
}: {
  topic?: CommentTopic;
  settings: Settings;
  onSaved?: () => void;
  children?: React.ReactNode;
}) {
  const t = useText();
  const { submit } = useWorkspace();
  const send = useSend();
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          const text = (name: string) => String(fields.get(name)).trim() || null;
          await send(
            {
              action: 'save',
              ...(topic && { topic: topic.id }),
              name: text('name'),
              words: String(fields.get('words'))
                .split('\n')
                .map((word) => word.trim())
                .filter(Boolean),
              platform: text('platform'),
              placement: text('placement'),
              en: text('en'),
              ar: text('ar'),
              product: text('product'),
            },
            onSaved,
          );
        })
      }
    >
      <fieldset className="stack rule-part">
        <legend>{t.topicWhen}</legend>
        <label>
          {t.topicName}
          <input name="name" required maxLength={80} dir="auto" defaultValue={topic?.name} />
        </label>
        <label>
          {t.topicWords}
          <textarea name="words" required rows={3} dir="auto" defaultValue={topic?.words.join('\n')} />
        </label>
        <div className="fields">
          <label>
            {t.commentsPlatform}
            <select name="platform" defaultValue={topic?.platform ?? ''}>
              <option value="">{t.commentsBoth}</option>
              <option value="facebook">{t.commentFacebook}</option>
              <option value="instagram">{t.commentInstagram}</option>
            </select>
          </label>
          <label>
            {t.commentsWhere}
            <select name="placement" defaultValue={topic?.placement ?? ''}>
              <option value="">{t.commentsAnywhere}</option>
              <option value="post">{t.commentsOnPosts}</option>
              <option value="ad">{t.commentsOnAds}</option>
            </select>
          </label>
        </div>
      </fieldset>
      <fieldset className="stack rule-part">
        <legend>{t.topicAnswer}</legend>
        <div className="fields in-pairs">
          <label>
            {t.topicEnglish}
            <textarea
              name="en"
              rows={3}
              dir="ltr"
              lang="en"
              maxLength={1000}
              defaultValue={topic?.en ?? ''}
            />
          </label>
          <label>
            {t.topicArabic}
            <textarea
              name="ar"
              rows={3}
              dir="rtl"
              lang="ar"
              maxLength={1000}
              defaultValue={topic?.ar ?? ''}
            />
          </label>
        </div>
        <p className="hint">{t.topicTextHint}</p>
        <label>
          {t.topicPriceOf}
          <select name="product" defaultValue={topic?.product ?? ''}>
            <option value="">{t.topicNoPrice}</option>
            {settings.products.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <div className="row apart">
        <Save className={topic ? 'quiet' : 'primary'}>{t.topicSave}</Save>
        {children}
      </div>
    </form>
  );
}

function Support({ missing }: { missing: string[] }) {
  const t = useText();
  const { locale } = usePreferences();
  return (
    <section className="panel chat-panel" aria-label={t.supportTitle}>
      <h2>{t.supportTitle}</h2>
      <p className="muted">{t.supportHelp}</p>
      {/* What is still missing here never hides in the fold. */}
      {missing.length > 0 && (
        <p className="cost-word">
          <Icon name="alert" size={20} />
          <span>
            {fill(t.supportMissing, {
              names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(
                missing.map((name) => `\u2068${name}\u2069`),
              ),
            })}
          </span>
        </p>
      )}
      <Fold icon="lock" label={t.supportShow}>
        <NumberTable role="region" aria-label={t.supportTitle}>
          <table className="support-table">
            <thead>
              <tr>
                <th scope="col">{t.commentsWhere}</th>
                {commentSteps.map((step) => (
                  <th scope="col" key={step}>
                    {t[stepNames[step]]}
                  </th>
                ))}
                <th scope="col">{t.supportNote}</th>
              </tr>
            </thead>
            <tbody>
              {commentSupport.map(({ platform, placement, note }) => (
                <tr key={note}>
                  <th scope="row">
                    {t[platformNames[platform]]} · {t[placementNames[placement]]}
                  </th>
                  {commentSteps.map((step) => (
                    <td key={step}>{step === 'private' ? t.supportOnce : t.supportYes}</td>
                  ))}
                  <td>{t[note]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </NumberTable>
        <NumberTable role="region" aria-label={t.supportPermissions}>
          <table className="support-table">
            <caption>{t.supportPermissions}</caption>
            <thead>
              <tr>
                <th scope="col">{t.supportStep}</th>
                <th scope="col">{t.commentFacebook}</th>
                <th scope="col">{t.commentInstagram}</th>
              </tr>
            </thead>
            <tbody>
              {commentSteps.map((step) => (
                <tr key={step}>
                  <th scope="row">{t[stepNames[step]]}</th>
                  {(['facebook', 'instagram'] as const).map((platform) => (
                    <td key={platform}>
                      <span className="stack tight">
                        {permissionsFor[platform][step].map((name) => (
                          <code dir="ltr" key={name}>
                            {name}
                          </code>
                        ))}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </NumberTable>
      </Fold>
    </section>
  );
}
