'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { mostCopies } from '../../src/email-text';
import type { Presence } from '../../src/live';
import type { ConversationRecord } from '../../src/records';
import { ApprovedMaterial } from './approved-material';
import Attachments from './attachments';
import { SaysPaid } from './claims';
import { load } from './data';
import { type FileSummary, useFileAddress, useUpload } from './files';
import { Icon, type IconName } from './icons';
import { addressesIn, MailCopies } from './mail';
import { TakeOver, useHolder } from './ownership';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { WhoIsWriting } from './presence';
import { Recorder } from './recorder';
import { Save } from './save';
import SavedReplies from './saved-replies';
import { useFormats, useWorkspace } from './session';
import { useMedia } from './sheet';
import { KeyNames } from './shortcuts';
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
/**
 * Something sent whose arrival is not certain yet. Sending the same again uses the same name, so nothing goes twice,
 * and once it shows in the chat only this part leaves the draft. What was written after it stays.
 */
type Tried = { request: string; text: string; parts: string[] };
type Stored = {
  text: string;
  base: string | null;
  offers: Attached[];
  files: AttachedFile[];
  /** The suggestion this reply grew from. */
  suggestion: string | null;
  tried: Tried[];
  /** Who gets a copy of an email, once somebody changed it. Until then it goes to whom the customer copied. */
  cc: string[] | null;
};
type Note = { text: string; mentions: Attached[]; tried: Tried[] };

const isolated = (name: string) => `\u2068${name}\u2069`;
const longest = 4000;
const mostFiles = 10;
const without = <T extends Attached>(items: T[], id: string) => items.filter((item) => item.id !== id);
const started = ({ text, files }: Stored) => !!text || files.length > 0;
const jotted = ({ text, mentions }: Note) => !!text || mentions.length > 0;
const partsOf = (...lists: Attached[][]) =>
  lists
    .flat()
    .map(({ id }) => id)
    .sort();
/** The words that are left once these were sent. Words that were changed in the middle are not taken apart. */
const beyond = (text: string, sent: string) =>
  text.startsWith(sent) ? text.slice(sent.length).trimStart() : text;
const mostTried = 5;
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
    tried: list('tried'),
    cc: localStorage.getItem(`${key}:cc`) && list('cc'),
  }));
  const [aside, setAside] = useState<Note>(() => ({
    text: localStorage.getItem(`${key}:note`) ?? '',
    mentions: list('note:mentions'),
    tried: list('note:tried'),
  }));
  const [note, showNote] = useState(() => localStorage.getItem(`${key}:mode`) === 'note');
  // An upload can finish after more was typed, so changes start from the newest draft and not the one on screen.
  const newest = useRef(stored);
  const newestNote = useRef(aside);

  function save(next: Stored) {
    put({
      [key]: next.text,
      [`${key}:base`]: next.base,
      [`${key}:offers`]: asList(next.offers),
      [`${key}:files`]: asList(next.files),
      [`${key}:suggestion`]: next.suggestion,
      [`${key}:tried`]: asList(next.tried),
      [`${key}:cc`]: next.cc && JSON.stringify(next.cc),
    });
    newest.current = next;
    setStored(next);
  }
  function change(part: (held: Stored) => Partial<Stored>) {
    const held = newest.current;
    const next = { ...held, ...part(held) };
    next.offers = next.offers.filter(({ name }) => next.text.includes(name));
    if (!next.text.trim()) next.suggestion = null;
    next.base = started(next) ? (started(held) ? held.base : latest) : null;
    if (!started(next) && !busy) next.tried = [];
    save(next);
  }
  function setNote(on: boolean) {
    put({ [`${key}:mode`]: on && jotted(aside) ? 'note' : null });
    showNote(on);
  }
  function jot(part: Partial<Note>) {
    const next = { ...newestNote.current, ...part };
    if (!jotted(next) && !busy) next.tried = [];
    put({
      [`${key}:note`]: next.text,
      [`${key}:note:mentions`]: asList(next.mentions),
      [`${key}:note:tried`]: asList(next.tried),
      [`${key}:mode`]: jotted(next) ? 'note' : null,
    });
    newestNote.current = next;
    setAside(next);
  }

  /** The reply that went out leaves the draft. What was added since then answers `id`, the message it became. */
  function sentReply(request: string, id: string) {
    const held = newest.current;
    const one = held.tried.find((tried) => tried.request === request);
    if (!one) return;
    const left = (items: Attached[]) => items.filter((item) => !one.parts.includes(item.id));
    const next = {
      text: beyond(held.text, one.text),
      offers: left(held.offers),
      files: left(held.files) as AttachedFile[],
      suggestion: null,
      tried: held.tried.filter((tried) => tried !== one),
      cc: held.cc,
    };
    const more = started({ ...next, base: null });
    // The copies were chosen for that letter. Only words that are still here keep them.
    save({ ...next, cc: more ? held.cc : null, base: more ? id : null });
  }
  function sentNote(request: string) {
    const held = newestNote.current;
    const one = held.tried.find((tried) => tried.request === request);
    if (!one) return;
    jot({
      text: beyond(held.text, one.text),
      mentions: held.mentions.filter((person) => !one.parts.includes(person.id)),
      tried: held.tried.filter((tried) => tried !== one),
    });
  }
  /** A reply that had seen everything `before` this person's own note does not wait for a look at the note. */
  function passNote(id: string, before: string | null) {
    setSent({ after: shown, id });
    const held = newest.current;
    if (started(held) && (held.base || null) === before) save({ ...held, base: id });
  }

  // The service took these although its answer got lost on the way back.
  const taken = (tried: Tried[]) =>
    busy ? undefined : messages.find(({ request }) => tried.some((one) => one.request === request));
  const [replyTaken, noteTaken] = [taken(stored.tried), taken(aside.tried)];
  const settle = useRef({ sentReply, sentNote });
  settle.current = { sentReply, sentNote };
  useEffect(() => {
    if (replyTaken) settle.current.sentReply(replyTaken.request!, replyTaken.id);
  }, [replyTaken]);
  useEffect(() => {
    if (noteTaken) settle.current.sentNote(noteTaken.request!);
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
    /** The name of this attempt. Exactly the same reply, or note, to the same people keeps it. */
    attemptOf(copies: string[] = []) {
      const held = note ? newestNote.current : newest.current;
      const parts =
        'mentions' in held ? partsOf(held.mentions) : [...partsOf(held.offers, held.files), ...copies];
      const same = held.tried.find((one) => one.text === held.text && one.parts.join() === parts.join());
      if (same) return same.request;
      const request = crypto.randomUUID();
      const tried = [...held.tried, { request, text: held.text, parts }].slice(-mostTried);
      if (note) jot({ tried });
      else save({ ...newest.current, tried });
      return request;
    },
    finish(id: string, request: string) {
      setSent({ after: shown, id });
      sentReply(request, id);
    },
    passNote,
    /** A reply that had seen everything `before` this note does not wait for a look at the note. */
    finishNote(id: string, request: string, before: string | null) {
      sentNote(request);
      passNote(id, before);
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
    copyTo: (cc: string[]) => change(() => ({ cc })),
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

const tried = 2500;
/** Opens the saved replies from the keyboard and goes to the first thing in them, which is still on its way. */
function openSaved(tools: HTMLElement | null) {
  const list = tools?.querySelector<HTMLDetailsElement>('[data-part="saved"] > details');
  if (!list || list.open) return false;
  list.open = true;
  list.querySelector('summary')!.focus();
  const first = () => list.querySelector<HTMLElement>(':scope > :not(summary) :is(input, button)');
  const watch = new MutationObserver(() => {
    const found = first();
    if (!found) return;
    watch.disconnect();
    // Somebody who has already gone elsewhere is left there.
    if (list.contains(document.activeElement)) found.focus();
  });
  watch.observe(list, { childList: true, subtree: true });
  window.setTimeout(() => watch.disconnect(), tried);
  return true;
}

/** Leads to the form for a message at a later time, which stands with the customer. */
function openLater() {
  const place = () => document.querySelector<HTMLElement>('[data-part="later"] > details');
  // On a smaller screen the customer is in a sheet, which has to be open before anything in it can be seen.
  if (!place()?.checkVisibility())
    document.querySelector<HTMLElement>('[data-part="context"] > .sheet-open')?.click();
  window.setTimeout(() => {
    const form = place();
    if (!(form instanceof HTMLDetailsElement)) return;
    form.open = true;
    form.scrollIntoView({ block: 'start' });
    form.querySelector('summary')!.focus({ preventScroll: true });
  }, 60);
}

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
  const { active, snapshot, busy, notice, fail, run, submit, write, notify, post, refresh } = useWorkspace();
  const router = useRouter();
  const channelName = useChannelName();
  const { id, kind, surface, live, channel, window_until: until } = record.conversation;
  const upload = useUpload(id);
  const address = useFileAddress();
  // An upload can take minutes on a slow line, so it holds back this reply and nothing else in the app.
  const [adding, setAdding] = useState<string[]>([]);
  const [refused, setRefused] = useState<string[]>([]);
  const [copy, setCopy] = useState('');
  const [sentId, setSentId] = useState('');
  const [over, setOver] = useState(false);
  const [recording, setRecording] = useState(false);
  const [tools, setTools] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const send = useRef<HTMLDivElement>(null);
  const roomy = useMedia('(min-width: 720px)');
  const wide = useMedia('(min-width: 1100px)');

  // One list at a time, or two of them would push the box out of sight.
  useEffect(() => {
    const element = bar.current!;
    const toggled = ({ target }: Event) => {
      if (!(target instanceof HTMLDetailsElement) || !target.open) return;
      for (const other of element.querySelectorAll('details'))
        if (other !== target && !other.contains(target) && !target.contains(other)) other.open = false;
    };
    element.addEventListener('toggle', toggled, true);
    return () => element.removeEventListener('toggle', toggled, true);
  }, []);

  const off = kind && !live ? 'channelOff' : null;
  const closed = useMinutesLeft(until)?.ended ? 'windowClosed' : null;
  const blocked = draft.note ? null : (off ?? closed);
  const holder = useHolder(record);
  const theirs = !draft.note && holder !== null;
  const suggesting = useSuggestion(
    { action: 'draft', conversation: id },
    holder === null ? (record.agent?.draft ?? null) : null,
  );
  const ready = draft.note
    ? !!draft.aside.text.trim()
    : (!!draft.text.trim() || draft.files.length > 0) && !adding.length;
  const colleagues = snapshot.colleagues.filter(
    ({ user_id }) =>
      record.readers.includes(user_id) && !draft.aside.mentions.some((person) => person.id === user_id),
  );

  function attach(chosen: { file: Blob; name: string; voice?: boolean }[]) {
    if (!chosen.length) return;
    if (draft.note) return notify('noteTextOnly');
    if (draft.files.length + adding.length + chosen.length > mostFiles) return notify('tooManyFiles');
    setRefused([]);
    notify(undefined);
    setAdding((names) => [...names, ...chosen.map(({ name }) => name)]);
    void (async () => {
      let problem: unknown;
      for (const { file, name, voice } of chosen) {
        try {
          draft.addFile(await upload(file, name, { voice, reply: true }));
        } catch (error) {
          // One file the channel does not carry must not keep the others back.
          problem ??= error;
          setRefused((names) => [...names, name]);
        }
        setAdding((names) => names.filter((_, at) => at !== names.indexOf(name)));
      }
      if (problem) await fail(problem);
    })();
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
    draft.finishNote(saved.id, request, before);
  }
  async function sendReply() {
    if (draft.stale) throw new Error('changed');
    // An address that was typed and not yet added counts, or its owner would miss the letter unnoticed.
    const typed = addressesIn(copy);
    if (!typed) throw new Error('copyInvalid');
    const cc = [...new Set([...(draft.cc ?? record.mail?.copies ?? []), ...typed])];
    if (cc.length > mostCopies) throw new Error('tooManyCopies');
    const request = draft.attemptOf(record.mail ? cc : []);
    const sent = await write({
      action: 'reply',
      private: false,
      conversation: id,
      text: draft.text,
      offers: draft.offers.map((offer) => offer.id),
      files: draft.files.map((file) => file.id),
      ...(draft.suggestion && { draft: draft.suggestion }),
      ...(record.mail && { cc }),
      lastMessage: draft.base || null,
      request,
    });
    draft.finish(sent.id, request);
    setRefused([]);
    // What was typed while this one was on its way belongs to the next letter.
    setCopy((now) => (now === copy ? '' : now));
    setSentId(sent.id);
  }

  return (
    <div
      className={`composer ${draft.note ? 'is-note' : ''} ${over ? 'is-over' : ''} ${recording ? 'is-recording' : ''}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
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
      <div
        className="composer-tools"
        ref={bar}
        onKeyDown={(event) => {
          const list = event.target instanceof Element && event.target.closest('details[open]');
          if (event.key !== 'Escape' || !(list instanceof HTMLDetailsElement)) return;
          event.preventDefault();
          list.open = false;
          field.current?.focus();
        }}
      >
        {record.ai.drafts && !draft.note && (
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
        )}
        {!draft.note && <SaysPaid record={record} />}
        <div className={`reply-tools ${tools || draft.note ? 'is-open' : ''}`}>
          {!draft.note && (
            <button
              type="button"
              className="tools-open phone-only"
              aria-expanded={tools}
              onClick={() => setTools(!tools)}
            >
              {t.replyTools}
            </button>
          )}
          {!draft.note && (
            <div className="contents" data-part="saved">
              <SavedReplies
                onInsert={(reply) => {
                  if (!draft.insert(reply)) return false;
                  // The next thing is to read it through, so the list makes room and the box is ready.
                  bar.current!.querySelector<HTMLDetailsElement>('[data-part="saved"] > details')!.open =
                    false;
                  requestAnimationFrame(() => {
                    const box = field.current;
                    box?.focus();
                    box?.setSelectionRange(box.value.length, box.value.length);
                  });
                }}
              />
            </div>
          )}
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
        {record.mail && !draft.note && (
          // Sending closes the list, so the thread has its room back.
          <MailCopies key={sentId} mail={record.mail} draft={draft} typed={copy} onTyped={setCopy} />
        )}
        {/* Each has a box of its own, so undo cannot bring the words of one into the other. */}
        <label key={draft.note ? 'note' : 'reply'}>
          <span className="box-name">{draft.note ? t.note : t.compose}</span>
          <textarea
            ref={field}
            data-key="reply"
            data-learn="reply-box"
            placeholder={roomy ? (draft.note ? t.keyNote : wide ? t.replyHint : t.compose) : undefined}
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
              if (
                event.key === '/' &&
                roomy &&
                !draft.note &&
                !event.currentTarget.value &&
                openSaved(bar.current)
              )
                return event.preventDefault();
              if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
              event.preventDefault();
              // Pressed like the button itself, so it shows the same work and the same tick.
              if (!event.repeat) send.current?.querySelector<HTMLButtonElement>('button.primary')?.click();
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
                icon="tag"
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
                icon={
                  file.type.startsWith('audio/') ? 'mic' : file.type.startsWith('image/') ? 'image' : 'file'
                }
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
                icon="user"
                name={fill(t.mentioned, { names: person.name })}
                label={fill(t.removeMention, { name: person.name })}
                onRemove={() => draft.uncall(person.id)}
              />
            ))}
        </AnimatePresence>
        <p className="small muted" role="status">
          {over
            ? t.dropFile
            : adding.length
              ? fill(t.attaching, { name: isolated(adding[0]) })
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
        {/* One reason at a time, the one that has to be settled first. */}
        {blocked ? (
          <Hold
            icon={blocked === 'channelOff' ? 'plug' : 'clock'}
            words={`${blocked === 'channelOff' && active.role === 'owner' ? t.channelOffOwner : t[blocked]} ${t.noteStillWorks}`}
          >
            {blocked === 'windowClosed' ? (
              <button className="quiet" type="button" onClick={openLater}>
                {t.writeLater}
              </button>
            ) : (
              active.role === 'owner' && (
                <Link className="button quiet" href="/settings/channels">
                  {t.channelsTitle}
                </Link>
              )
            )}
          </Hold>
        ) : theirs ? (
          <TakeOver record={record} holder={holder} onNoted={draft.passNote} />
        ) : (
          draft.stale &&
          !draft.note && (
            <Hold icon="alert" words={t.changed}>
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
            </Hold>
          )
        )}
        <div className="composer-foot">
          <div className="row">
            <label className="toggle is-switch" data-learn="note">
              <input
                type="checkbox"
                data-key="note"
                checked={draft.note}
                onChange={(event) => {
                  if (recording) return notify('recordingFirst');
                  flushSync(() => draft.setNote(event.target.checked));
                  field.current?.focus();
                  if (notice === 'noteTextOnly' || notice === 'recordingFirst') notify(undefined);
                }}
              />
              <Icon name="lock" size={18} />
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
                        onChange={(event) => {
                          attach(named(event.target.files!));
                          event.target.value = '';
                        }}
                      />
                      <Icon name="attach" size={20} />
                      <span className="tool-word">{t.attachFile}</span>
                    </label>
                    <Recorder
                      kind={surface ?? kind}
                      onRunning={setRecording}
                      onDone={(file, name) => attach([{ file, name, voice: true }])}
                    />
                  </>
                )}
          </div>
          {/* Tapping Send leaves the keyboard open, so the button does not move away under the finger. */}
          <div
            className="composer-send"
            data-learn="send"
            ref={send}
            onMouseDown={(event) => event.preventDefault()}
          >
            {!off && !closed && !theirs && !draft.note && <TimeLeft until={until} />}
            {wide && (
              <span className="send-keys" aria-hidden="true">
                <KeyNames keys={`${onMac() ? '⌘' : 'Ctrl'} Enter`} />
              </span>
            )}
            {draft.note ? (
              <Save key="note" disabled={!ready} className="primary save-note">
                {t.saveNote}
              </Save>
            ) : (
              <Save key="reply" disabled={!ready || draft.stale || !!blocked || theirs}>
                <Icon name="send" size={20} />
                {kind ? fill(t.sendOn, { channel: channelName(channel) }) : t.send}
              </Save>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

const onMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** Why no reply can leave now, and the one thing that helps. */
function Hold({ icon, words, children }: { icon: IconName; words: string; children?: ReactNode }) {
  return (
    <div className="hold">
      <Icon name={icon} size={20} />
      <p role="status">{words}</p>
      {children}
    </div>
  );
}

function Chip({
  icon,
  kind,
  name,
  label,
  onRemove,
  children,
}: {
  icon: IconName;
  kind?: string;
  name: string;
  label: string;
  onRemove: () => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  return (
    <m.div
      className="attached"
      initial={{ opacity: 0, x: locale === 'ar' ? -96 : 96 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0 }}
    >
      <Icon name={icon} size={20} />
      <span className="small" title={name}>
        {kind && `${kind} · `}
        <strong>
          <bdi>{name}</bdi>
        </strong>
      </span>
      {children}
      <button className="icon-button" type="button" aria-label={label} title={label} onClick={onRemove}>
        <Icon name="close" size={20} />
      </button>
    </m.div>
  );
}
