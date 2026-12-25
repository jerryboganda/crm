'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  type CommentPlatform,
  type CommentStep,
  permissionsFor,
  type Placement,
} from '../../src/comment-support';
import type { CommentEntry, CommentRecord, CommentRow } from '../../src/comments';
import type { en } from '../language';
import { type ListPlace, useList, usePlace, useRecord, useScrollMemory } from './data';
import { serverNow } from './now';
import { Person } from './frame';
import { SalesOnly } from './inbox';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { Suggestion, useSuggestion } from './suggestion';
import { useReadOnly } from './support';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
type Said = CommentRecord['comments'][number];
const path = '/api/comments';
const longest = 2000;

export const platformNames: Record<CommentPlatform, Label> = {
  facebook: 'commentFacebook',
  instagram: 'commentInstagram',
};
export const placementNames: Record<Placement, Label> = { post: 'commentPost', ad: 'commentAd' };
const views = { waiting: 'commentsToAnswer', mine: 'commentsMine', all: 'commentsAll' } as const;
type View = keyof typeof views;
type Filters = { view: View; platform: string; placement: string };
const first: Filters = { view: 'waiting', platform: '', placement: '' };

const kindNames: Record<CommentEntry['kind'], Label> = {
  reply: 'commentEntryReply',
  private: 'commentEntryPrivate',
  hide: 'commentEntryHide',
  unhide: 'commentEntryUnhide',
  delete: 'commentEntryDelete',
};
const stepOf = (kind: CommentEntry['kind']): CommentStep => (kind === 'unhide' ? 'hide' : kind);
const stateNames: Record<CommentEntry['state'], Label> = {
  queued: 'commentStateGoing',
  sending: 'commentStateGoing',
  sent: 'commentStateSent',
  failed: 'commentStateFailed',
  unsure: 'commentStateUnsure',
};
const whys: Record<string, Label> = {
  cancelled: 'commentWhyCancelled',
  commentGone: 'commentWhyCommentGone',
  notConnected: 'commentWhyNotConnected',
  permission: 'commentWhyPermission',
  token: 'commentWhyToken',
  tooLate: 'tooLate',
  changed: 'commentWhyChanged',
  answered: 'commentWhyAnswered',
  takenOver: 'commentWhyTakenOver',
  suspended: 'commentWhySuspended',
  alreadyPrivate: 'alreadyPrivate',
  neverLeft: 'commentWhyNeverLeft',
};

export function CommentsFrame({ children }: { children: ReactNode }) {
  const t = useText();
  const { active, cache } = useWorkspace();
  const { id } = useParams<{ id?: string }>();
  const [filters, setFilters] = useState<Filters>(
    (cache.get('comments:filters') as Filters | undefined) ?? first,
  );
  useEffect(() => void cache.set('comments:filters', filters), [cache, filters]);
  if (active.role === 'finance') return <SalesOnly />;
  const pick = (name: keyof Filters, label: string, options: [string, string][]) => (
    <label>
      {label}
      <select
        value={filters[name]}
        onChange={(event) => setFilters({ ...filters, [name]: event.target.value })}
      >
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className={`inbox ${id ? 'has-open' : ''}`}>
      <section className="inbox-list" aria-label={t.comments}>
        <h1>{t.comments}</h1>
        {pick(
          'view',
          t.commentsView,
          Object.entries(views).map(([view, label]) => [view, t[label]]),
        )}
        <div className="fields">
          {pick('platform', t.commentsPlatform, [
            ['', t.commentsBoth],
            ['facebook', t.commentFacebook],
            ['instagram', t.commentInstagram],
          ])}
          {pick('placement', t.commentsWhere, [
            ['', t.commentsAnywhere],
            ['post', t.commentsOnPosts],
            ['ad', t.commentsOnAds],
          ])}
        </div>
        <List filters={filters} open={id} />
      </section>
      <div className="inbox-main">{children}</div>
    </div>
  );
}

function List({ filters, open }: { filters: Filters; open?: string }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  const place = usePlace<ListPlace>(`comments:${params}`);
  const { rows, more, busy, failed, retry, showMore } = useList<CommentRow>(`${path}?${params}`, {
    held: place.read()?.rows,
  });
  const pane = useScrollMemory(place, rows?.length, open);
  return (
    <div className="inbox-scroll stack" ref={pane}>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.queueError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!rows && !failed && (
        <p className="muted" role="status">
          {t.queueLoading}
        </p>
      )}
      {rows && rows.length > 0 && (
        <ul className="rows" aria-label={t[views[filters.view]]}>
          {rows.map((row) => (
            <m.li layout="position" key={row.id}>
              <Link
                className="thread-row"
                href={`/comments/${row.id}`}
                prefetch={false}
                aria-current={row.id === open ? 'true' : undefined}
              >
                <Person id={row.id} name={row.author ?? t.commentSomeone} travels={false} />
                <span className="detail">
                  <span className="row-subject">
                    {t[platformNames[row.platform]]} · {t[placementNames[row.placement]]}
                    {(row.campaign ?? row.excerpt) && (
                      <>
                        {' · '}
                        <bdi>{row.campaign ?? row.excerpt}</bdi>
                      </>
                    )}
                  </span>
                  <span dir="auto">
                    {row.text === null ? t.commentWasDeleted : row.text || t.commentNoText}
                  </span>
                </span>
                <span className="when">
                  <time dateTime={row.at}>{date(row.at)}</time>
                  {row.waiting && !row.assignee && <strong className="unowned">{t.sharedQueue}</strong>}
                </span>
              </Link>
            </m.li>
          ))}
        </ul>
      )}
      {rows?.length === 0 &&
        (filters.platform || filters.placement ? (
          <div className="stack tight">
            <p className="muted">{t.noMatches}</p>
          </div>
        ) : (
          <p className="muted">{filters.view === 'all' ? t.commentsNoneYet : t.commentsNone}</p>
        ))}
      {more && (
        <button className="quiet" disabled={busy} onClick={() => void showMore()}>
          {t.showMore}
        </button>
      )}
    </div>
  );
}

export function CommentsEmpty() {
  const t = useText();
  return (
    <section className="inbox-empty">
      <h2>{t.commentsChoose}</h2>
      <p className="muted">{t.commentsHelp}</p>
    </section>
  );
}

export function CommentThread({ id }: { id: string }) {
  const t = useText();
  const { value, error, owner, retry } = useRecord<CommentRecord>(`${path}/${id}`);
  if (value && error !== 'missing') return <Thread key={id} record={value} />;
  return (
    <section className="thread">
      <header className="thread-head">
        <Link className="button quiet phone-only" href="/comments">
          {t.commentsBack}
        </Link>
      </header>
      <div className="timeline">
        {error ? (
          <div role="alert" className="stack tight">
            <p>
              {error !== 'missing'
                ? t.recordError
                : owner
                  ? fill(t.commentOwned, { name: owner })
                  : t.recordMissing}
            </p>
            {error === 'missing' ? (
              <p className="muted">{t.recordMissingHelp}</p>
            ) : (
              <button className="quiet" onClick={retry}>
                {t.retry}
              </button>
            )}
          </div>
        ) : (
          <ThreadLoader label={t.loading} />
        )}
      </div>
    </section>
  );
}

function useAct(thread: string) {
  const { post, cache, refresh, notify, run } = useWorkspace();
  return (action: object, notice?: Label) =>
    run(async () => {
      cache.set(`${path}/${thread}`, await post(path, action));
      await refresh();
      notify(notice);
    });
}
type Act = ReturnType<typeof useAct>;

function Thread({ record }: { record: CommentRecord }) {
  const t = useText();
  const { busy, snapshot } = useWorkspace();
  const readOnly = useReadOnly();
  const { thread, comments } = record;
  const act = useAct(thread.id);
  const theirs = !!thread.assignee && thread.assignee !== snapshot.viewer;
  const writable = !readOnly && !theirs;
  const open = comments.filter(({ own, gone }) => !own && !gone);
  const field = useRef<HTMLTextAreaElement>(null);
  const draft = useWords(thread.id);
  // Words for a comment that is gone wait until somebody chooses whom they are for.
  const about = open.find(({ id }) => id === draft.about) ?? (draft.text ? undefined : open.at(-1));
  const name = comments.find(({ own, author }) => !own && author)?.author ?? t.commentSomeone;
  useEffect(() => {
    document.title = `${name} · ${t.brand}`;
  }, [name, t.brand]);
  const pane = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (pane.current) pane.current.scrollTop = pane.current.scrollHeight;
  }, [comments.length]);

  return (
    <section className="thread" aria-label={t.commentsThread}>
      <header className="thread-head">
        <Link
          className="button back phone-only"
          href="/comments"
          aria-label={t.commentsBack}
          title={t.commentsBack}
        />
        <h2>
          <Person id={thread.id} name={name} travels={false} />
        </h2>
        <div className="thread-facts">
          {thread.assignee && !theirs && <span className="small muted">{t.commentHandledByYou}</span>}
          {!readOnly && !thread.assignee && (
            <button
              className="quiet"
              disabled={busy}
              onClick={() => void act({ action: 'take', thread: thread.id }, 'commentTaken')}
            >
              {t.commentTake}
            </button>
          )}
          {writable && open.length > 0 && (
            <button
              className="quiet"
              disabled={busy}
              onClick={() =>
                void act(
                  { action: thread.waiting ? 'done' : 'reopen', thread: thread.id },
                  thread.waiting ? 'commentSettled' : 'commentWaitsAgain',
                )
              }
            >
              {thread.waiting ? t.commentDone : t.commentReopen}
            </button>
          )}
        </div>
        <div className="thread-subject small">
          <p>
            {t[platformNames[thread.platform]]} · {t[placementNames[thread.placement]]}
            {thread.account && (
              <>
                {' · '}
                <bdi>{thread.account}</bdi>
              </>
            )}
            {thread.campaign && ` · ${fill(t.commentCampaign, { name: `\u2068${thread.campaign}\u2069` })}`}
          </p>
          {thread.excerpt && (
            <p className="muted" dir="auto">
              {thread.excerpt}
            </p>
          )}
          <a className="line-link" href={thread.url} target="_blank" rel="noreferrer">
            {thread.placement === 'ad' ? t.commentOpenAd : t.commentOpenPost}
          </a>
        </div>
      </header>
      <ol className="timeline" aria-label={t.commentsThread} tabIndex={0} ref={pane}>
        {comments.map((comment) => (
          <li key={comment.id} className={`message ${comment.own ? 'outgoing' : 'incoming'}`}>
            <Comment
              comment={comment}
              record={record}
              act={act}
              writable={writable}
              onAnswer={
                writable && !comment.own && comment.id !== about?.id
                  ? () => {
                      draft.set({ text: draft.text, about: comment.id });
                      field.current?.focus();
                    }
                  : undefined
              }
              onReuse={({ text, kind }) => {
                draft.set({ text, about: comment.id, place: kind === 'private' ? 'private' : 'public' });
                field.current?.focus();
              }}
            />
          </li>
        ))}
      </ol>
      {!readOnly && theirs && (
        <div className="composer">
          <p>{fill(t.commentTheirs, { name: `\u2068${thread.holder ?? ''}\u2069` })}</p>
          <div>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void act({ action: 'take', thread: thread.id }, 'commentTaken')}
            >
              {t.commentTake}
            </button>
          </div>
        </div>
      )}
      {writable && about && (
        <Answer key={about.id} about={about} record={record} draft={draft} act={act} field={field} />
      )}
    </section>
  );
}

type Words = { text: string; about?: string; place?: 'public' | 'private' };
/**
 * What somebody has typed, for which comment and for whose eyes, kept through a reload of this tab. A comment that
 * comes in meanwhile must not turn it into an answer to somebody else, or a private one into a public one.
 */
function useWords(thread: string) {
  const kept = usePlace<Words>(`comment:${thread}`);
  const [words, setWords] = useState<Words>(() => kept.read() ?? { text: '' });
  return {
    ...words,
    set(next: Words) {
      kept.keep(next.text || next.about ? next : null);
      setWords(next);
    },
  };
}

function HandLink({ platform, link }: { platform: CommentPlatform; link: string }) {
  const t = useText();
  return (
    <a className="line-link" href={link} target="_blank" rel="noreferrer">
      {platform === 'facebook' ? t.commentOnFacebook : t.commentOnInstagram}
    </a>
  );
}

function useWhy({ thread, missing }: CommentRecord) {
  const t = useText();
  const { locale } = usePreferences();
  const list = new Intl.ListFormat(locale, { type: 'conjunction' });
  const names = (step: CommentStep) =>
    `\u2066${list.format(missing[step].length ? missing[step] : permissionsFor[thread.platform][step])}\u2069`;
  return {
    needs: (step: CommentStep) => fill(t.commentWhyPermission, { names: names(step) }),
    why({ kind, failure }: CommentEntry) {
      const code = /^refused:(.+)$/.exec(failure ?? '')?.[1];
      if (code) return fill(t.commentWhyRefused, { code });
      return fill(t[whys[failure ?? ''] ?? 'unavailable'], { names: names(stepOf(kind)) });
    },
  };
}

function Comment({
  comment,
  record,
  act,
  writable,
  onAnswer,
  onReuse,
}: {
  comment: Said;
  record: CommentRecord;
  act: Act;
  writable: boolean;
  onAnswer?: () => void;
  onReuse: (entry: CommentEntry) => void;
}) {
  const t = useText();
  const { active, busy, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { platform } = record.thread;
  if (comment.gone) return <p className="muted">{t.commentWasDeleted}</p>;
  const change = (action: 'hide' | 'unhide' | 'delete') =>
    act({ action, comment: comment.id, request: crypto.randomUUID() }, 'commentQueued');
  const settling = comment.entries.some(
    ({ kind, state }) =>
      ['hide', 'unhide', 'delete'].includes(kind) && (state === 'queued' || state === 'sending'),
  );
  const mayHide = !comment.own && record.access === 'on';
  return (
    <>
      <strong className="small" dir="auto">
        {comment.own ? (comment.by ?? t.commentUs) : (comment.author ?? t.commentSomeone)}
      </strong>
      {comment.text ? <p dir="auto">{comment.text}</p> : <p className="muted">{t.commentNoText}</p>}
      <p className="meta">
        <time dateTime={comment.at}>{date(comment.at)}</time>
        {comment.topic && ` · ${fill(t.commentByTopic, { name: `\u2068${comment.topic}\u2069` })}`}
        {comment.hidden && ` · ${t.commentHidden}`}
      </p>
      {comment.personal && !comment.hidden && <p className="notice warning">{t.commentPersonal}</p>}
      <div className="row">
        {onAnswer && (
          <button className="quiet" onClick={onAnswer}>
            {t.commentAnswerThis}
          </button>
        )}
        {writable && mayHide && (
          <button
            className="quiet"
            disabled={busy || settling}
            onClick={() => void change(comment.hidden ? 'unhide' : 'hide')}
          >
            {comment.hidden ? t.commentUnhide : t.commentHide}
          </button>
        )}
        <HandLink platform={platform} link={comment.link} />
      </div>
      {writable && record.mayDelete && (
        <details>
          <summary>{t.commentMore}</summary>
          <div className="row">
            {record.access === 'on' && (
              <button
                className="danger"
                disabled={busy || settling}
                onClick={() =>
                  void ask({
                    title: t.commentDeleteAsk,
                    detail: t.commentDeleteDetail,
                    confirm: t.commentDelete,
                  }).then((agreed) => {
                    if (agreed) void change('delete');
                  })
                }
              >
                {t.commentDelete}
              </button>
            )}
            {!comment.own && (
              <button
                className="quiet"
                disabled={busy}
                onClick={() =>
                  void ask({
                    title: t.commentForgetAsk,
                    detail: t.commentForgetDetail,
                    confirm: t.commentForget,
                  }).then((agreed) => {
                    if (agreed) void act({ action: 'forget', comment: comment.id }, 'commentForgotten');
                  })
                }
              >
                {t.commentForget}
              </button>
            )}
          </div>
        </details>
      )}
      {comment.entries.length > 0 && (
        <ul className="stack tight">
          {comment.entries.map((entry) => (
            <Entry
              key={entry.id}
              entry={entry}
              record={record}
              link={comment.link}
              act={act}
              writable={writable}
              onReuse={onReuse}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function Entry({
  entry,
  record,
  link,
  act,
  writable,
  onReuse,
}: {
  entry: CommentEntry;
  record: CommentRecord;
  link: string;
  act: Act;
  writable: boolean;
  onReuse: (entry: CommentEntry) => void;
}) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { why } = useWhy(record);
  const { kind, state, text } = entry;
  const by = entry.topic ? fill(t.commentByTopic, { name: `\u2068${entry.topic}\u2069` }) : entry.by;
  return (
    <li className={`comment-entry stack tight ${state === 'failed' || state === 'unsure' ? 'is-stuck' : ''}`}>
      <p className="meta">
        <strong>
          {t[kindNames[kind]]}: {t[stateNames[state]]}
        </strong>
        {by && (
          <>
            {' · '}
            <bdi>{by}</bdi>
          </>
        )}
        {' · '}
        <time dateTime={entry.at}>{date(entry.at)}</time>
      </p>
      {text && <p dir="auto">{text}</p>}
      {state === 'failed' && <p>{why(entry)}</p>}
      {state === 'unsure' && <p>{t.commentUnsureHelp}</p>}
      {(state === 'failed' || state === 'unsure') && (
        <div className="row">
          {writable && state === 'unsure' && (
            <>
              <button
                className="quiet"
                disabled={busy}
                onClick={() => void act({ action: 'arrived', entry: entry.id }, 'saved')}
              >
                {t.commentArrived}
              </button>
              <button
                className="quiet"
                disabled={busy}
                onClick={() => void act({ action: 'again', entry: entry.id }, 'commentQueued')}
              >
                {t.commentAgain}
              </button>
            </>
          )}
          {writable && state === 'failed' && text && (
            <button className="quiet" onClick={() => onReuse(entry)}>
              {t.commentReuse}
            </button>
          )}
          <HandLink platform={record.thread.platform} link={link} />
        </div>
      )}
    </li>
  );
}

function Answer({
  about,
  record,
  draft,
  act,
  field,
}: {
  about: Said;
  record: CommentRecord;
  draft: ReturnType<typeof useWords>;
  act: Act;
  field: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const t = useText();
  const { active, busy } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { needs } = useWhy(record);
  const used = about.entries.some(({ kind, state }) => kind === 'private' && state !== 'failed');
  const late = Date.parse(about.private_until) < serverNow();
  const closed = used || late;
  const place = draft.place ?? (about.personal && !closed ? 'private' : 'public');
  const write = (change: Partial<Words>) =>
    draft.set({ text: draft.text, about: about.id, place, ...change });
  const suggesting = useSuggestion({ action: 'draft-comment', comment: about.id, place });
  const [suggestion, setSuggestion] = useState<string>();
  // Sending the same words again after a lost answer uses the same name, so nothing goes twice.
  const tried = useRef<{ request: string; what: string }>(undefined);
  const step = place === 'public' ? 'reply' : 'private';
  const lacks = record.missing[step].length > 0;
  // Words written for one person never turn public by themselves.
  const stopped = lacks || (place === 'private' && closed);

  if (record.access !== 'on')
    return (
      <div className="composer">
        <p className="notice warning">
          {record.access === 'off'
            ? t.commentAccessOff
            : record.access === 'token'
              ? t.commentWhyToken
              : t.commentAccessGone}
        </p>
        <p>{t.commentByHand}</p>
        <div className="row">
          <HandLink platform={record.thread.platform} link={about.link} />
        </div>
      </div>
    );

  async function send() {
    const text = draft.text.trim();
    const what = `${step}:${text}`;
    if (tried.current?.what !== what) tried.current = { request: crypto.randomUUID(), what };
    const { request } = tried.current;
    const sent = await act(
      { action: step, comment: about.id, text, request, ...(suggestion && { draft: suggestion }) },
      'commentQueued',
    );
    if (!sent) return;
    tried.current = undefined;
    setSuggestion(undefined);
    draft.set({ text: '' });
  }
  const option = (value: 'public' | 'private', label: string, hint: string, disabled = false) => (
    <label className="choice">
      <input
        type="radio"
        name="comment-place"
        checked={place === value}
        disabled={disabled}
        onChange={() => {
          suggesting.close();
          write({ place: value });
        }}
      />
      <span>
        {label}
        <span className="hint">{hint}</span>
      </span>
    </label>
  );
  return (
    <div className="composer">
      <p className="small">
        {fill(t.commentAnswering, { name: `\u2068${about.author ?? t.commentSomeone}\u2069` })}
      </p>
      {record.drafts && (
        <div className="composer-tools">
          <button
            type="button"
            className="quiet"
            disabled={suggesting.working}
            aria-expanded={suggesting.open}
            onClick={() => void suggesting.ask()}
          >
            {t.suggestReply}
          </button>
        </div>
      )}
      <Suggestion
        suggesting={suggesting}
        onUse={({ id, text }) => {
          const next = draft.text ? `${draft.text}\n\n${text}` : text;
          if (next.length > longest) return false;
          write({ text: next });
          setSuggestion(id);
          suggesting.close(true);
          field.current?.focus();
          return true;
        }}
      />
      <form
        className="stack tight"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <fieldset className="comment-place">
          <legend className="sr-only">{t.commentsWhere}</legend>
          {option('public', t.commentPublic, t.commentPublicHint)}
          {option(
            'private',
            t.commentPrivate,
            used
              ? t.commentPrivateUsed
              : late
                ? t.commentPrivateLate
                : fill(t.commentPrivateHint, { time: date(about.private_until) }),
            closed,
          )}
        </fieldset>
        {lacks && (
          <div className="notice warning stack tight" role="status">
            <p>{needs(step)}</p>
            <p>{t.commentByHand}</p>
          </div>
        )}
        <label>
          {t.commentWrite}
          <textarea
            ref={field}
            dir="auto"
            rows={3}
            maxLength={longest}
            value={draft.text}
            onChange={(event) => write({ text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
              event.preventDefault();
              if (!busy && !stopped && draft.text.trim()) event.currentTarget.form?.requestSubmit();
            }}
          />
        </label>
        <div className="row">
          <button className="primary" disabled={busy || stopped || !draft.text.trim()}>
            {place === 'public' ? t.commentSendPublic : t.commentSendPrivate}
          </button>
        </div>
      </form>
    </div>
  );
}
