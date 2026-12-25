'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Presence } from '../../src/live';
import type { ConversationRecord } from '../../src/records';
import { ApprovedMaterial } from './approved-material';
import Attachments from './attachments';
import { load } from './data';
import { type FileSummary, useFileAddress, useUpload } from './files';
import { TakeOver, useHolder } from './ownership';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { WhoIsWriting } from './presence';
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
  /** The suggestion this reply grew from. */
  suggestion: string | null;
  /** Names the attempt to send exactly this, so trying again after a lost answer sends nothing twice. */
  attempt: string | null;
};
const nothing: Stored = {
  text: '',
  base: null,
  offers: [],
  files: [],
  suggestion: null,
  attempt: null,
};
type Note = { text: string; mentions: Attached[]; attempt: string | null };

const isolated = (name: string) => `\u2068${name}\u2069`;
const longest = 4000;
const mostFiles = 10;
const without = <T extends Attached>(items: T[], id: string) => items.filter((item) => item.id !== id);
const started = ({ text, files }: Stored) => !!text || files.length > 0;
const jotted = ({ text, mentions }: Note) => !!text || mentions.length > 0;
const asList = (items: unknown[]) => (items.length ? JSON.stringify(items) : '');
function put(values: Record<string, string | null>) {
  for (const [name, value] of Object.entries(values))
    if (value) localStorage.setItem(name, value);
    else localStorage.removeItem(name);
}

/**
 * Drafts live on this device, one for each person, workspace and conversation.
 * A private note has its own, and the two never share words, so a note cannot be sent to the customer.
 */
export function useDraft(conversation: string, shown: string, messages: ConversationRecord['messages']) {
  const t = useText();
  // The next draft can start before the message just sent has loaded back.
  const [sent, setSent] = useState<{ after: string; id: string }>();
  const latest = sent?.after === shown ? sent.id : shown;
  const { active, snapshot, busy } = useWorkspace();
  const { money } = useFormats(active.time_zone);
  const key = `crm:draft:${snapshot.viewer}:${active.id}:${conversation}`;
  const list = (name: string) => JSON.parse(localStorage.getItem(`${key}:${name}`) ?? '[]');
  const [stored, setStored] = useState<Stored>(() => ({
    text: localStorage.getItem(key) ?? '',
    base: localStorage.getItem(`${key}:base`),
    offers: list('offers'),
    files: list('files'),
    suggestion: localStorage.getItem(`${key}:suggestion`),
    attempt: localStorage.getItem(`${key}:attempt`),
  }));
  const [aside, setAside] = useState<Note>(() => ({
    text: localStorage.getItem(`${key}:note`) ?? '',
    mentions: list('note:mentions'),
    attempt: localStorage.getItem(`${key}:note:attempt`),
  }));
  const [note, showNote] = useState(() => localStorage.getItem(`${key}:mode`) === 'note');
  // An upload can finish after more was typed, so changes start from the newest draft and not the one on screen.
  const newest = useRef(stored);

  function save(next: Stored) {
    put({
      [key]: next.text,
      [`${key}:base`]: next.base,
      [`${key}:offers`]: asList(next.offers),
      [`${key}:files`]: asList(next.files),
      [`${key}:suggestion`]: next.suggestion,
      [`${key}:attempt`]: next.attempt,
    });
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
  function setNote(on: boolean) {
    put({ [`${key}:mode`]: on && jotted(aside) ? 'note' : null });
    showNote(on);
  }
  function jot(part: Partial<Note>) {
    const next = { ...aside, attempt: null, ...part };
    put({
      [`${key}:note`]: next.text,
      [`${key}:note:mentions`]: asList(next.mentions),
      [`${key}:note:attempt`]: next.attempt,
      [`${key}:mode`]: jotted(next) ? 'note' : null,
    });
    setAside(next);
  }

  // The service took this draft although its answer got lost on the way back.
  const taken = (attempt: string | null) =>
    !busy && !!attempt && messages.some(({ request }) => request === attempt);
  const [replyTaken, noteTaken] = [taken(stored.attempt), taken(aside.attempt)];
  const clear = useRef({ reply() {}, note() {} });
  clear.current = { reply: () => save(nothing), note: () => jot({ text: '', mentions: [] }) };
  useEffect(() => {
    if (replyTaken) clear.current.reply();
  }, [replyTaken]);
  useEffect(() => {
    if (noteTaken) clear.current.note();
  }, [noteTaken]);

  return {
    /** The reply, whichever of the two is on screen. */
    ...stored,
    /** The private note's own words and the colleagues it calls. */
    aside,
    note,
    setNote,
    /** The one that is not on screen has been started. */
    otherKept: note ? started(stored) : jotted(aside),
    latest,
    edit: (text: string) => (note ? jot({ text }) : change(() => ({ text }))),
    /** Someone wrote after this draft was started. */
    stale: started(stored) && (stored.base ?? '') !== latest,
    review: () => save({ ...newest.current, base: latest }),
    /** The name of this attempt. It stays the same until the reply, or the note, changes. */
    attemptOf() {
      const held = note ? aside.attempt : newest.current.attempt;
      if (held) return held;
      const attempt = crypto.randomUUID();
      if (note) jot({ attempt });
      else save({ ...newest.current, attempt });
      return attempt;
    },
    finish(id: string) {
      setSent({ after: shown, id });
      save(nothing);
    },
    /** A reply that had seen everything `before` this note does not wait for a look at the note. */
    finishNote(id: string, before: string | null) {
      setSent({ after: shown, id });
      jot({ text: '', mentions: [] });
      const held = newest.current;
      if (started(held) && (held.base || null) === before) save({ ...held, base: id });
    },
    /** False when the reply would grow past its limit. */
    insert(added: string, suggestion?: string) {
      const { text } = newest.current;
      const next = text ? `${text}\n\n${added}` : added;
      if (next.length > longest) return false;
      change((held) => ({ text: next, suggestion: suggestion ?? held.suggestion }));
      return true;
    },
    caption: (line: string) =>
      change(({ text }) => {
        const next = text.trim() ? `${text}\n\n${line}` : line;
        return text.includes(line) || next.length > longest ? {} : { text: next };
      }),
    drop: (id: string) => change(({ offers }) => ({ offers: without(offers, id) })),
    addFile: ({ id, name, media_type }: FileSummary) =>
      change(({ files }) => ({ files: [...without(files, id), { id, name, type: media_type }] })),
    dropFile: (id: string) => change(({ files }) => ({ files: without(files, id) })),
    call: (person: Attached) => jot({ mentions: [...without(aside.mentions, person.id), person] }),
    uncall: (id: string) => jot({ mentions: without(aside.mentions, id) }),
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
  present,
  back,
}: {
  record: ConversationRecord;
  draft: Draft;
  present: Presence;
  /** Where to go when this person hands the chat over. */
  back: string;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot, busy, notice, run, submit, write, notify, post, refresh } = useWorkspace();
  const router = useRouter();
  const channelName = useChannelName();
  const { id, kind, live, channel, window_until: until } = record.conversation;
  const upload = useUpload(id);
  const address = useFileAddress();
  const [adding, setAdding] = useState('');
  const [refused, setRefused] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [recording, setRecording] = useState(false);
  const suggesting = useSuggestion(id);
  const field = useRef<HTMLTextAreaElement>(null);

  const off = kind && !live ? 'channelOff' : null;
  const closed = useMinutesLeft(until)?.ended ? 'windowClosed' : null;
  const blocked = draft.note ? null : (off ?? closed);
  const holder = useHolder(record);
  const theirs = !draft.note && holder !== null;
  const ready = draft.note ? !!draft.aside.text.trim() : !!draft.text.trim() || draft.files.length > 0;
  const colleagues = snapshot.colleagues.filter(
    ({ user_id }) =>
      user_id !== snapshot.viewer && !draft.aside.mentions.some((person) => person.id === user_id),
  );

  function attach(chosen: { file: Blob; name: string; voice?: boolean }[]) {
    if (!chosen.length) return;
    if (draft.note) return notify('noteTextOnly');
    if (draft.files.length + chosen.length > mostFiles) return notify('tooManyFiles');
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
  /** The server copies the approved picture into this chat, and its caption goes into the words once. */
  async function addPicture({ id: image, caption }: { id: string; caption: string }) {
    if (draft.files.length >= mostFiles) throw new Error('tooManyFiles');
    draft.addFile(await post('/api/library/attach', { conversation: id, image }));
    draft.caption(caption);
  }
  const named = (files: FileList) => [...files].map((file) => ({ file, name: file.name }));
  async function saveNote() {
    const request = draft.attemptOf();
    let before = draft.latest || null;
    const attempt = () =>
      write({
        action: 'reply',
        private: true,
        conversation: id,
        text: draft.aside.text,
        mentions: draft.aside.mentions.map((person) => person.id),
        lastMessage: before,
        request,
      });
    const saved = await attempt().catch(async (error: Error) => {
      if (error.message !== 'changed') throw error;
      // Someone wrote this very moment. A note does not wait until that has been read.
      before = (await load<ConversationRecord>(`/api/conversations/${id}`, active.id)).latest;
      return attempt();
    });
    draft.finishNote(saved.id, before);
  }
  async function sendReply() {
    if (draft.stale) throw new Error('changed');
    const sent = await write({
      action: 'reply',
      private: false,
      conversation: id,
      text: draft.text,
      offers: draft.offers.map((offer) => offer.id),
      files: draft.files.map((file) => file.id),
      ...(draft.suggestion && { draft: draft.suggestion }),
      lastMessage: draft.base || null,
      request: draft.attemptOf(),
    });
    draft.finish(sent.id);
    setRefused([]);
  }

  return (
    <div
      className={`composer ${draft.note ? 'is-note' : ''} ${over ? 'is-over' : ''}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files') || busy) return;
        event.preventDefault();
        setOver(!draft.note);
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
      <WhoIsWriting {...present} />
      <div className="composer-tools">
        {record.ai.drafts && !draft.note && (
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
        {!draft.note && <SavedReplies onInsert={(reply) => draft.insert(reply)} />}
        {!draft.note && (
          <ApprovedMaterial
            onLink={(line) => draft.text.includes(line) || draft.insert(line) || notify('suggestTooLong')}
            onPicture={(image) => void run(() => addPicture(image))}
          />
        )}
        <Attachments
          conversation={id}
          onUse={
            draft.note
              ? undefined
              : (file) => {
                  if (draft.files.length >= mostFiles) return notify('tooManyFiles');
                  draft.addFile(file);
                }
          }
        />
      </div>
      {!draft.note && (
        <Suggestion
          suggesting={suggesting}
          onUse={({ id: suggestion, text, image }) => {
            if (!draft.insert(text, suggestion)) return false;
            if (image) void run(() => addPicture(image));
            suggesting.close(true);
            field.current?.focus();
            return true;
          }}
          onPass={(suggestion) =>
            void run(async () => {
              await post('/api/ai/drafts', { action: 'pass', draft: suggestion.id });
              suggesting.close(true);
              // The team that has it now may be one that this person does not see.
              if (active.scope !== 'all') router.push(back);
              await refresh();
              notify('handedOver');
            })
          }
        />
      )}
      <form className="stack tight" onSubmit={(event) => submit(event, draft.note ? saveNote : sendReply)}>
        {/* Each has a box of its own, so undo cannot bring the words of one into the other. */}
        <label key={draft.note ? 'note' : 'reply'}>
          {draft.note ? t.note : t.compose}
          <textarea
            ref={field}
            value={draft.note ? draft.aside.text : draft.text}
            dir="auto"
            onChange={(event) => draft.edit(event.target.value)}
            onPaste={(event) => {
              const { files, types } = event.clipboardData;
              // Cells copied from a sheet bring a picture beside their text, and a note can hold the text.
              if (!files.length || (draft.note && types.includes('text/plain'))) return;
              event.preventDefault();
              attach(named(files));
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
              event.preventDefault();
              if (!busy && ready) event.currentTarget.form?.requestSubmit();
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
            draft.aside.mentions.map((person) => (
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
        {(draft.note || draft.otherKept) && (
          <p className="small muted">
            {draft.note ? t.noteForTeam : t.noteKept} {draft.note && draft.otherKept && t.replyKept}
          </p>
        )}
        {draft.stale && !draft.note && (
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
        {theirs && <TakeOver record={record} holder={holder} />}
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
                onChange={(event) => {
                  if (recording) return notify('recordingFirst');
                  draft.setNote(event.target.checked);
                  if (notice === 'noteTextOnly' || notice === 'recordingFirst') notify(undefined);
                }}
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
                    <Recorder
                      kind={kind}
                      onRunning={setRecording}
                      onDone={(file, name) => attach([{ file, name, voice: true }])}
                    />
                  </>
                )}
          </div>
          <div className="composer-send">
            {!off && !closed && !theirs && !draft.note && <TimeLeft until={until} />}
            {draft.note ? (
              <button disabled={busy || !ready} className="primary save-note">
                {t.saveNote}
              </button>
            ) : (
              <button disabled={busy || !ready || draft.stale || !!blocked || theirs} className="primary">
                {kind ? fill(t.sendOn, { channel: channelName(channel) }) : t.send}
              </button>
            )}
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
