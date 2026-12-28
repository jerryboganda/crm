'use client';

import { AnimatePresence } from 'motion/react';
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
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Person } from './frame';
import { Icon } from './icons';
import { SalesOnly } from './inbox';
import { LoadFault } from './load-fault';
import { serverNow } from './now';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { useMedia } from './sheet';
import { Suggestion, useSuggestion } from './suggestion';
import { useReadOnly } from './support';
import { useClock, useEachMinute } from './time-left';
import { Segmented, State } from './toolbar';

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
const stateTones = { queued: 'wait', sending: 'wait', sent: 'good', failed: 'bad', unsure: 'bad' } as const;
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
  const { active, cache, snapshot } = useWorkspace();
  const { id } = useParams<{ id?: string }>();
  const [filters, setFilters] = useState<Filters>(
    (cache.get('comments:filters') as Filters | undefined) ?? first,
  );
  useEffect(() => void cache.set('comments:filters', filters), [cache, filters]);
  if (active.role === 'finance') return <SalesOnly page="comments" />;
  const pick = (name: 'platform' | 'placement', label: string, options: [string, string][]) => (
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
        <div className="inbox-now">
          <h1>{t.comments}</h1>
        </div>
        <Segmented
          label={t.commentsView}
          value={filters.view}
          options={(Object.keys(views) as View[]).map((view) => ({
            value: view,
            label: t[views[view]],
            count: view === 'waiting' ? snapshot.comments?.waiting || undefined : undefined,
          }))}
          onChange={(view) => setFilters({ ...filters, view })}
        />
        <div className="comment-filters">
          {pick('platform', t.commentsPlatform, [
            ['', t.commentsAnyPlatform],
            ['facebook', t.commentFacebook],
            ['instagram', t.commentInstagram],
          ])}
          {pick('placement', t.commentsWhere, [
            ['', t.commentsAnyPlace],
            ['post', t.commentsOnPosts],
            ['ad', t.commentsOnAds],
          ])}
        </div>
        <List
          filters={filters}
          open={id}
          onClear={() => setFilters({ ...filters, platform: '', placement: '' })}
        />
      </section>
      <div className="inbox-main">{children}</div>
    </div>
  );
}

function List({ filters, open, onClear }: { filters: Filters; open?: string; onClear: () => void }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, since } = useFormats(active.time_zone);
  const { brief } = useClock(active.time_zone);
  useEachMinute();
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  const place = usePlace<ListPlace>(`comments:${params}`);
  const { rows, more, busy, failed, retry, showMore } = useList<CommentRow>(`${path}?${params}`, {
    held: place.read()?.rows,
  });
  const pane = useScrollMemory(place, rows?.length, open);
  return (
    <div className="inbox-scroll stack" ref={pane}>
      {failed && <LoadFault label={t.queueError} onRetry={retry} />}
      {!rows && !failed && <Skeleton rows={6} label={t.queueLoading} />}
      {rows && rows.length > 0 && (
        <ul className="rows" aria-label={t[views[filters.view]]}>
          <AnimatePresence initial={false}>
            {rows.map((row) => (
              <m.li layout="position" key={row.id} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
                <Link
                  className="thread-row"
                  href={`/comments/${row.id}`}
                  prefetch={false}
                  aria-current={row.id === open ? 'true' : undefined}
                >
                  <Person id={row.id} name={row.author ?? t.commentSomeone} travels={false} />
                  {/* In the first list the time says since when the comment waits. In the others it says when it moved. */}
                  <time className="row-time" dateTime={row.at} title={date(row.at)}>
                    {filters.view === 'waiting' ? fill(t.waitingFor, { time: since(row.at) }) : brief(row.at)}
                  </time>
                  <span className="detail">
                    <span className="comment-words" dir="auto">
                      {row.text === null ? t.commentWasDeleted : row.text || t.commentNoText}
                    </span>
                  </span>
                  <span className="when">
                    <span>
                      {t[platformNames[row.platform]]} · {t[placementNames[row.placement]]}
                      {(row.campaign ?? row.excerpt) && (
                        <>
                          {' · '}
                          <bdi>{row.campaign ?? row.excerpt}</bdi>
                        </>
                      )}
                    </span>
                    {row.waiting && !row.assignee && <strong className="unowned">{t.sharedQueue}</strong>}
                  </span>
                </Link>
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {rows?.length === 0 &&
        (filters.platform || filters.placement ? (
          <Empty
            icon="filter"
            title={t.commentsNoMatch}
            action={
              <button className="quiet" onClick={onClear}>
                {t.commentsClear}
              </button>
            }
          />
        ) : filters.view === 'all' ? (
          <Empty
            icon="comments"
            title={t.commentsNoneYet}
            action={
              (active.role === 'owner' || active.role === 'manager') && (
                <Link className="button quiet" href="/settings/comments">
                  {t.commentsConnect}
                </Link>
              )
            }
          />
        ) : (
          <Empty icon="check" title={t.commentsNone} />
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
  // A phone shows the list alone, so nothing is asked for what stands beside it.
  const beside = useMedia('(min-width: 720px)');
  return <section className="inbox-empty">{beside && <LongestWait />}</section>;
}

/** Whom to answer first, or that nobody waits. */
function LongestWait() {
  const t = useText();
  const { active } = useWorkspace();
  const { date, since } = useFormats(active.time_zone);
  useEachMinute();
  const { rows, failed } = useList<CommentRow>(`${path}?view=waiting`);
  if (!rows && !failed) return null;
  const choose = (
    <div>
      <h2>{t.commentsChoose}</h2>
      <p className="muted">{t.commentsHelp}</p>
    </div>
  );
  if (!rows) return choose;
  const [first] = rows;
  if (!first)
    return (
      <Empty
        icon="check"
        title={t.commentsQuiet}
        text={t.commentsHelp}
        action={
          <Link className="button quiet" href="/inbox">
            {t.openInbox}
          </Link>
        }
      />
    );
  return (
    <>
      {choose}
      <div className="first-up">
        <p className="small muted">{t.longestWait}</p>
        <p className="first-name">
          <strong>
            <bdi>{first.author ?? t.commentSomeone}</bdi>
          </strong>
          <time dateTime={first.at} title={date(first.at)}>
            <Icon name="clock" size={16} />
            {fill(t.waitingFor, { time: since(first.at) })}
          </time>
        </p>
        <p className="first-words" dir="auto">
          {first.text || t.commentNoText}
        </p>
        <Link className="button primary" href={`/comments/${first.id}`} prefetch={false}>
          {t.answerFirst}
          <Icon name="arrow" size={20} />
        </Link>
      </div>
    </>
  );
}

export function CommentThread({ id }: { id: string }) {
  const t = useText();
  const { value, error, owner, retry } = useRecord<CommentRecord>(`${path}/${id}`);
  if (value && error !== 'missing') return <Thread key={id} record={value} />;
  return (
    <section className="thread">
      <header className="thread-head">
        <Link
          className="button back phone-only"
          href="/comments"
          aria-label={t.commentsBack}
          title={t.commentsBack}
        />
      </header>
      <div className="timeline">
        {!error ? (
          <Skeleton rows={4} label={t.loading} />
        ) : error === 'missing' ? (
          <Empty
            icon="comments"
            title={owner ? fill(t.commentOwned, { name: owner }) : t.recordMissing}
            text={t.recordMissingHelp}
          />
        ) : (
          <LoadFault label={t.recordError} onRetry={retry} />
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
  // Only what comes in while the thread is open moves into its place.
  const known = useRef<Set<string>>(null);
  known.current ??= new Set(comments.map(({ id }) => id));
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
              <Icon name="user" size={20} />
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
              <Icon name={thread.waiting ? 'check' : 'undo'} size={20} />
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
            <p className="muted comment-excerpt" dir="auto">
              {thread.excerpt}
            </p>
          )}
          <a className="line-link" href={thread.url} target="_blank" rel="noreferrer">
            {thread.placement === 'ad' ? t.commentOpenAd : t.commentOpenPost}
            <Icon name="open" size={18} />
          </a>
        </div>
      </header>
      <ol className="timeline" aria-label={t.commentsThread} tabIndex={0} ref={pane}>
        {comments.map((comment) => (
          <m.li
            key={comment.id}
            className={`message comment ${comment.own ? 'outgoing' : 'incoming'} ${comment.hidden ? 'is-hidden' : ''} ${writable && open.length > 1 && comment.id === about?.id ? 'is-answered' : ''}`}
            initial={known.current?.has(comment.id) ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
          >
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
          </m.li>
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
              <Icon name="user" size={20} />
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

const Warning = ({ children }: { children: ReactNode }) => (
  <p className="notice warning with-icon">
    <Icon name="alert" size={18} />
    <span>{children}</span>
  </p>
);

function HandLink({ platform, link }: { platform: CommentPlatform; link: string }) {
  const t = useText();
  return (
    <a className="line-link" href={link} target="_blank" rel="noreferrer">
      {platform === 'facebook' ? t.commentOnFacebook : t.commentOnInstagram}
      <Icon name="open" size={18} />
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
      </p>
      {comment.hidden && <State icon="eye">{t.commentHidden}</State>}
      {comment.personal && !comment.hidden && <Warning>{t.commentPersonal}</Warning>}
      <div className="actions">
        {onAnswer && (
          <button className="quiet" onClick={onAnswer}>
            <Icon name="reply" size={20} />
            {t.commentAnswerThis}
          </button>
        )}
        {writable && mayHide && (
          <button
            className="quiet"
            disabled={busy || settling}
            onClick={() => void change(comment.hidden ? 'unhide' : 'hide')}
          >
            <Icon name="eye" size={20} />
            {comment.hidden ? t.commentUnhide : t.commentHide}
          </button>
        )}
        <HandLink platform={platform} link={comment.link} />
        {writable && record.mayDelete && (
          <Fold label={t.commentMore} icon="more">
            <div className="actions">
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
                  <Icon name="trash" size={20} />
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
          </Fold>
        )}
      </div>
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
        <State tone={stateTones[state]}>{`${t[kindNames[kind]]}: ${t[stateNames[state]]}`}</State>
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
        <Warning>
          {record.access === 'off'
            ? t.commentAccessOff
            : record.access === 'token'
              ? t.commentWhyToken
              : t.commentAccessGone}
        </Warning>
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
    <label className={`comment-side ${place === value ? 'is-chosen' : ''}`}>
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
        <strong>
          <Icon name={value === 'public' ? 'globe' : 'lock'} size={18} />
          {label}
        </strong>
        <span className="hint">{hint}</span>
      </span>
    </label>
  );
  return (
    <div className={`composer comment-answer ${place === 'private' ? 'is-private' : ''}`}>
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
            <Icon name="draft" size={20} />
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
          <div className="stack tight" role="status">
            <Warning>{needs(step)}</Warning>
            <p>{t.commentByHand}</p>
          </div>
        )}
        <label>
          <span className="sr-only">{t.commentWrite}</span>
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
          <Save disabled={stopped || !draft.text.trim()}>
            <Icon name={place === 'public' ? 'send' : 'lock'} size={20} />
            {place === 'public' ? t.commentSendPublic : t.commentSendPrivate}
          </Save>
        </div>
      </form>
    </div>
  );
}
