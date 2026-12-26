'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CommentSettings as Settings, CommentTopic } from '../../src/comment-answers';
import { commentSteps, type CommentStep, commentSupport, permissionsFor } from '../../src/comment-support';
import type { en } from '../language';
import { platformNames, placementNames } from './comments';
import { useRecord } from './data';
import { Page } from './frame';
import { NumberTable } from './number-table';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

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
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

export function CommentSettings() {
  const t = useText();
  const { value, error, retry } = useRecord<Settings>(path);
  return (
    <Page title={t.commentSettingsTitle} note={t.commentSettingsHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.commentSettingsError}</p>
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
          <Lines lines={value.lines} />
          <Topics settings={value} />
          <Support />
        </>
      )}
    </Page>
  );
}

function Lines({ lines }: { lines: Settings['lines'] }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const names = (list: string[]) =>
    `\u2066${new Intl.ListFormat(locale, { type: 'conjunction' }).format(list)}\u2069`;
  const words = ({ state, missing }: Settings['lines'][number]) =>
    ({
      ready: t.commentLineReady,
      off: t.commentLineOff,
      token: t.commentWhyToken,
      silent: t.commentLineSilent,
      missing: fill(t.commentLineMissing, { names: names(missing) }),
    })[state];
  return (
    <section className="section" aria-label={t.commentLines}>
      <h2>{t.commentLines}</h2>
      {!lines.length && <p>{t.commentLinesNone}</p>}
      <ul className="lines">
        {lines.map((line) => (
          <li key={`${line.channel}:${line.platform}`} className="stack tight rehearsal-row">
            <h3>
              {t[platformNames[line.platform]]} · <bdi>{line.name}</bdi>
            </h3>
            <p className={line.state === 'ready' ? undefined : 'notice warning'}>{words(line)}</p>
            <p className="small muted">
              {line.last_at ? fill(t.commentLineLast, { time: date(line.last_at) }) : t.commentLineNever}
            </p>
          </li>
        ))}
      </ul>
      {active.role === 'owner' && (!lines.length || lines.some(({ state }) => state !== 'ready')) && (
        <p>
          <Link href="/settings/channels">{t.commentToChannels}</Link>
        </p>
      )}
    </section>
  );
}

function Topics({ settings }: { settings: Settings }) {
  const t = useText();
  const [added, setAdded] = useState(0);
  const { topics, mayEdit } = settings;
  return (
    <section className="section" aria-label={t.commentTopicsTitle}>
      <h2>{t.commentTopicsTitle}</h2>
      <p className="muted">{t.commentTopicsHelp}</p>
      {!topics.length && <p>{t.topicsNone}</p>}
      <ul className="lines">
        {topics.map((topic) => (
          <li key={topic.id} className="stack tight rehearsal-row">
            <Topic topic={topic} settings={settings} />
          </li>
        ))}
      </ul>
      {mayEdit && (
        <details key={added}>
          <summary>{t.commentTopicAdd}</summary>
          <TopicForm settings={settings} onSaved={() => setAdded((times) => times + 1)} />
        </details>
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
      <h3 dir="auto">{topic.name}</h3>
      <p className="small muted">
        {fill(t.topicFor, {
          words: `\u2068${topic.words.join(locale === 'ar' ? '، ' : ', ')}\u2069`,
          platform: topic.platform ? t[platformNames[topic.platform]] : t.commentsBoth,
          where: topic.placement
            ? t[topic.placement === 'ad' ? 'commentsOnAds' : 'commentsOnPosts']
            : t.commentsAnywhere,
        })}
      </p>
      {topic.en && (
        <p className="reply-body" lang="en" dir="ltr">
          {topic.en}
        </p>
      )}
      {topic.ar && (
        <p className="reply-body" lang="ar" dir="rtl">
          {topic.ar}
        </p>
      )}
      <p className={on ? 'small' : 'notice warning'}>
        {on
          ? fill(t.topicOn, {
              name: `\u2068${topic.approved_by ?? ''}\u2069`,
              time: date(topic.approved_at!),
            })
          : t.topicOff}
      </p>
      {topic.sent > 0 && <p className="small muted">{fill(t.topicSent, { count: count(topic.sent) })}</p>}
      {settings.mayEdit && (
        <>
          <div>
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
              {on ? t.topicPause : t.commentTopicApprove}
              <span className="sr-only">: {topic.name}</span>
            </button>
          </div>
          <details key={JSON.stringify(topic)}>
            <summary>
              {t.change}
              <span className="sr-only">: {topic.name}</span>
            </summary>
            <TopicForm topic={topic} settings={settings}>
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() =>
                  void ask({ title: topic.name, detail: t.topicRemoveAsk, confirm: t.remove }).then(
                    (agreed) => {
                      if (agreed) void run(() => send({ action: 'remove', topic: topic.id }));
                    },
                  )
                }
              >
                {t.remove}
              </button>
            </TopicForm>
          </details>
        </>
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
  const { busy, submit } = useWorkspace();
  const send = useSend();
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          const text = (name: string) => String(fields.get(name)).trim() || null;
          await send({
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
          });
          onSaved?.();
        })
      }
    >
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
      <label>
        {t.topicEnglish}
        <textarea name="en" rows={3} dir="ltr" lang="en" maxLength={1000} defaultValue={topic?.en ?? ''} />
      </label>
      <label>
        {t.topicArabic}
        <textarea name="ar" rows={3} dir="rtl" lang="ar" maxLength={1000} defaultValue={topic?.ar ?? ''} />
      </label>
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
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.topicSave}
        </button>
        {children}
      </div>
    </form>
  );
}

function Support() {
  const t = useText();
  return (
    <section className="section" aria-label={t.supportTitle}>
      <h2>{t.supportTitle}</h2>
      <p className="muted">{t.supportHelp}</p>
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
    </section>
  );
}
