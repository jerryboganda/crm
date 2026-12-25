'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Presence } from '../../src/live';
import type { ConversationRecord } from '../../src/records';
import Attachments from './attachments';
import { type FileSummary, useFileAddress, useUpload } from './files';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { WhoIsReplying } from './presence';
import { Recorder } from './recorder';
import SavedReplies from './saved-replies';
import { useFormats, useWorkspace } from './session';
import { Suggestion, useSuggestion } from './suggestion';
import { TimeLeft, useMinutesLeft } from './time-left';

export type Quote = {
  id: string;
  ref: string;
  url: string;
  offer: { name: string; amount: number; currency: string };
};
type Attached = { id: string; name: string };
type AttachedFile = Attached & { type: string };
type Stored = {
  text: string;
  base: string | null;
  offers: Attached[];
  files: AttachedFile[];
  mentions: Attached[];
  /** The suggestion this reply grew from. */
  suggestion: string | null;
  /** Names the attempt to send exactly this, so trying again after a lost answer sends nothing twice. */
  attempt: { request: string; note: boolean } | null;
};
const nothing: Stored = {
  text: '',
  base: null,
  offers: [],
  files: [],
  mentions: [],
  suggestion: null,
  attempt: null,
};

const isolated = (name: string) => `\u2068${name}\u2069`;
const longest = 4000;
const mostFiles = 10;
const without = <T extends Attached>(items: T[], id: string) => items.filter((item) => item.id !== id);
const started = ({ text, files }: Stored) => !!text || files.length > 0;

/** Drafts live on this device, one for each person, workspace and conversation. */
export function useDraft(conversation: string, shown: string, messages: ConversationRecord['messages']) {
  const t = useText();
  // The next draft can start before the message just sent has loaded back.
  const [sent, setSent] = useState<{ after: string; id: string }>();
  const latest = sent?.after === shown ? sent.id : shown;
  const { active, snapshot, busy } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const key = `crm:draft:${snapshot.viewer}:${active.id}:${conversation}`;
  const [stored, setStored] = useState<Stored>(() => {
    const list = (name: string) => JSON.parse(localStorage.getItem(`${key}:${name}`) ?? '[]');
    return {
      text: localStorage.getItem(key) ?? '',
      base: localStorage.getItem(`${key}:base`),
      offers: list('offers'),
      files: list('files'),
      mentions: list('mentions'),
      suggestion: localStorage.getItem(`${key}:suggestion`),
      attempt: JSON.parse(localStorage.getItem(`${key}:attempt`) ?? 'null'),
    };
  });
  const [note, setNote] = useState(false);
  // An upload can finish after more was typed, so changes start from the newest draft and not the one on screen.
  const newest = useRef(stored);

  function save(next: Stored) {
    const list = (items: unknown[]) => (items.length ? JSON.stringify(items) : '');
    const values = {
      [key]: next.text,
      [`${key}:base`]: next.base,
      [`${key}:offers`]: list(next.offers),
      [`${key}:files`]: list(next.files),
      [`${key}:mentions`]: list(next.mentions),
      [`${key}:suggestion`]: next.suggestion,
      [`${key}:attempt`]: next.attempt && JSON.stringify(next.attempt),
    };
    for (const [name, value] of Object.entries(values))
      if (value) localStorage.setItem(name, value);
      else localStorage.removeItem(name);
    newest.current = next;
    setStored(next);
  }
  function change(part: (held: Stored) => Partial<Stored>) {
    const held = newest.current;
    const next = { ...held, attempt: null, ...part(held) };
    next.offers = next.offers.filter(({ name }) => next.text.includes(name));
    if (!next.text.trim()) next.suggestion = null;
    next.base = started(next) ? (started(held) ? held.base : latest) : null;
    save(next);
  }

  // The service took this draft although its answer got lost on the way back.
  const taken = !busy && messages.some(({ request }) => request && request === stored.attempt?.request);
  const clear = useRef(() => {});
  clear.current = () => save(nothing);
  useEffect(() => {
    if (taken) clear.current();
  }, [taken]);

  return {
    ...stored,
    note,
    setNote,
    edit: (text: string) => change(() => ({ text })),
    /** Someone wrote after this draft was started. */
    stale: started(stored) && (stored.base ?? '') !== latest,
    review: () => save({ ...newest.current, base: latest }),
    /** The name of this attempt. It stays the same until the draft changes. */
    attemptOf() {
      const held = newest.current.attempt;
      if (held?.note === note) return held.request;
      const request = crypto.randomUUID();
      save({ ...newest.current, attempt: { request, note } });
      return request;
    },
    finish(id: string) {
      setSent({ after: shown, id });
      save(nothing);
    },
    /** False when the reply would grow past its limit. */
    insert(added: string, suggestion?: string) {
      const { text } = newest.current;
      const next = text ? `${text}\n\n${added}` : added;
      if (next.length > longest) return false;
      change((held) => ({ text: next, suggestion: suggestion ?? held.suggestion }));
      return true;
    },
    drop: (id: string) => change(({ offers }) => ({ offers: without(offers, id) })),
    addFile: ({ id, name, media_type }: FileSummary) =>
      change(({ files }) => ({ files: [...without(files, id), { id, name, type: media_type }] })),
    dropFile: (id: string) => change(({ files }) => ({ files: without(files, id) })),
    call: (person: Attached) =>
      change(({ mentions }) => ({ mentions: [...without(mentions, person.id), person] })),
    uncall: (id: string) => change(({ mentions }) => ({ mentions: without(mentions, id) })),
    useOffer({ id, offer }: Quote, link?: string) {
      const line = fill(t.offerLine, { name: offer.name, price: money(offer.amount, offer.currency) });
      change(({ text, offers }) => ({
        text: [text.trim(), ...[line, link].filter((part) => part && !text.includes(part))]
          .filter(Boolean)
          .join('\n'),
        offers: [...without(offers, id), { id, name: offer.name }],
      }));
      setNote(false);
    },
  };
}
export type Draft = ReturnType<typeof useDraft>;

export function Composer({
  record,
  draft,
  people,
}: {
  record: ConversationRecord;
  draft: Draft;
  people: Presence[];
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot, busy, notice, run, submit, write, notify } = useWorkspace();
  const channelName = useChannelName();
  const { id, kind, live, channel, window_until: until } = record.conversation;
  const upload = useUpload(id);
  const address = useFileAddress();
  const [adding, setAdding] = useState('');
  const [refused, setRefused] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const suggesting = useSuggestion(id);
  const field = useRef<HTMLTextAreaElement>(null);

  const off = kind && !live ? 'channelOff' : null;
  const closed = useMinutesLeft(until)?.ended ? 'windowClosed' : null;
  const blocked = draft.note ? null : (off ?? closed);
  const ready = draft.note ? !!draft.text.trim() : !!draft.text.trim() || draft.files.length > 0;
  const colleagues = snapshot.colleagues.filter(
    ({ user_id }) => user_id !== snapshot.viewer && !draft.mentions.some((person) => person.id === user_id),
  );

  function attach(chosen: { file: Blob; name: string; voice?: boolean }[]) {
    if (!chosen.length) return;
    if (draft.files.length + chosen.length > mostFiles) return notify('tooManyFiles');
    draft.setNote(false);
    setRefused([]);
    void run(async () => {
      let problem: unknown;
      for (const { file, name, voice } of chosen) {
        setAdding(name);
        try {
          draft.addFile(await upload(file, name, { voice, reply: true }));
        } catch (error) {
          // One file the channel does not carry must not keep the others back.
          problem ??= error;
          setRefused((names) => [...names, name]);
        }
      }
      if (problem) throw problem;
    }).finally(() => setAdding(''));
  }
  const named = (files: FileList) => [...files].map((file) => ({ file, name: file.name }));

  return (
    <div
      className={`composer ${over ? 'is-over' : ''}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files') || busy) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        setOver(false);
        attach(named(event.dataTransfer.files));
      }}
    >
      <WhoIsReplying people={people} />
      <div className="composer-tools">
        {record.ai.drafts && (
          <button
            type="button"
            className="quiet"
            disabled={suggesting.working}
            aria-expanded={suggesting.open}
            onClick={() => void suggesting.ask()}
          >
            {t.suggestReply}
          </button>
        )}
        <SavedReplies onInsert={(reply) => draft.insert(reply)} />
        <Attachments
          conversation={id}
          onUse={(file) => {
            if (draft.files.length >= mostFiles) return notify('tooManyFiles');
            draft.setNote(false);
            draft.addFile(file);
          }}
        />
      </div>
      <Suggestion
        suggesting={suggesting}
        onUse={({ id: suggestion, text }) => {
          if (!draft.insert(text, suggestion)) return false;
          draft.setNote(false);
          suggesting.close(true);
          field.current?.focus();
          return true;
        }}
      />
      <form
        className="stack tight"
        onSubmit={(event) =>
          submit(event, async () => {
            if (draft.stale) throw new Error('changed');
            const sent = await write({
              action: 'reply',
              conversation: id,
              text: draft.text,
              lastMessage: draft.base || null,
              request: draft.attemptOf(),
              private: draft.note,
              ...(draft.note
                ? { mentions: draft.mentions.map((person) => person.id) }
                : {
                    offers: draft.offers.map((offer) => offer.id),
                    files: draft.files.map((file) => file.id),
                    ...(draft.suggestion && { draft: draft.suggestion }),
                  }),
            });
            draft.finish(sent.id);
            setRefused([]);
          })
        }
      >
        <label>
          {draft.note ? t.note : t.compose}
          <textarea
            ref={field}
            value={draft.text}
            dir="auto"
            onChange={(event) => draft.edit(event.target.value)}
            onPaste={(event) => {
              if (!event.clipboardData.files.length) return;
              event.preventDefault();
              attach(named(event.clipboardData.files));
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
            maxLength={longest}
            rows={3}
          />
        </label>
        <AnimatePresence initial={false}>
          {!draft.note &&
            draft.offers.map((offer) => (
              <Chip
                key={offer.id}
                kind={t.attachedOffer}
                name={offer.name}
                label={fill(t.removeOffer, { name: offer.name })}
                onRemove={() => draft.drop(offer.id)}
              />
            ))}
          {!draft.note &&
            draft.files.map((file) => (
              <Chip
                key={file.id}
                kind={t.attachedFile}
                name={file.name}
                label={fill(t.removeFile, { name: file.name })}
                onRemove={() => draft.dropFile(file.id)}
              >
                {file.type.startsWith('audio/') && (
                  <audio controls preload="metadata" src={address(file.id)} aria-label={file.name} />
                )}
              </Chip>
            ))}
          {draft.note &&
            draft.mentions.map((person) => (
              <Chip
                key={person.id}
                name={fill(t.mentioned, { names: person.name })}
                label={fill(t.removeMention, { name: person.name })}
                onRemove={() => draft.uncall(person.id)}
              />
            ))}
        </AnimatePresence>
        <p className="small muted" role="status">
          {over
            ? t.dropFile
            : adding
              ? fill(t.attaching, { name: isolated(adding) })
              : refused.length > 0 &&
                fill(t.notAttached, {
                  names: new Intl.ListFormat(locale).format(refused.map(isolated)),
                })}
        </p>
        {draft.stale && (
          <div className="row">
            <p className="notice warning" role="status">
              {t.changed}
            </p>
            <button
              className="quiet"
              type="button"
              disabled={busy}
              onClick={() => {
                draft.review();
                if (notice === 'changed') notify(undefined);
              }}
            >
              {t.reviewLatest}
            </button>
          </div>
        )}
        {blocked && (
          <p className="notice warning" role="status">
            {t[blocked]} {t.noteStillWorks}
          </p>
        )}
        <div className="composer-foot">
          <div className="row">
            <label className="toggle">
              <input
                type="checkbox"
                checked={draft.note}
                onChange={(event) => draft.setNote(event.target.checked)}
              />
              {t.note}
            </label>
            {draft.note
              ? colleagues.length > 0 && (
                  <select
                    className="call"
                    aria-label={t.mention}
                    value=""
                    onChange={(event) => {
                      const person = colleagues.find(({ user_id }) => user_id === event.target.value);
                      if (person) draft.call({ id: person.user_id, name: person.name });
                    }}
                  >
                    <option value="">{t.mention}</option>
                    {colleagues.map((person) => (
                      <option key={person.user_id} value={person.user_id}>
                        {person.name}
                      </option>
                    ))}
                  </select>
                )
              : !blocked && (
                  <>
                    <label className="button quiet attach" title={t.attachHelp}>
                      <input
                        type="file"
                        multiple
                        className="sr-only"
                        disabled={busy}
                        onChange={(event) => {
                          attach(named(event.target.files!));
                          event.target.value = '';
                        }}
                      />
                      {t.attachFile}
                    </label>
                    <Recorder kind={kind} onDone={(file, name) => attach([{ file, name, voice: true }])} />
                  </>
                )}
          </div>
          <div className="composer-send">
            {!off && !closed && <TimeLeft until={until} />}
            <button disabled={busy || !ready || draft.stale || !!blocked} className="primary">
              {draft.note ? t.saveNote : kind ? fill(t.sendOn, { channel: channelName(channel) }) : t.send}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function Chip({
  kind,
  name,
  label,
  onRemove,
  children,
}: {
  kind?: string;
  name: string;
  label: string;
  onRemove: () => void;
  children?: ReactNode;
}) {
  const t = useText();
  const { locale } = usePreferences();
  return (
    <m.div
      className="attached"
      initial={{ opacity: 0, x: locale === 'ar' ? -96 : 96 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0 }}
    >
      <span className="small">
        {kind && `${kind} · `}
        <strong>
          <bdi>{name}</bdi>
        </strong>
      </span>
      {children}
      <button className="text" type="button" aria-label={label} onClick={onRemove}>
        {t.remove}
      </button>
    </m.div>
  );
}
