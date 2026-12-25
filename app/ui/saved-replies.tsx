'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { SavedReply } from '../../src/saved-replies';
import { fill, usePreferences } from './preferences';
import { useWorkspace } from './session';

const copy = {
  en: {
    library: 'Saved replies',
    manage: 'Manage saved replies',
    language: 'Language',
    en: 'English',
    ar: 'Arabic',
    title: 'Reply title',
    message: 'Reply text',
    save: 'Approve and save',
    add: 'Add a saved reply',
    edit: 'Edit',
    editNamed: 'Edit \u2068{name}\u2069',
    editHelp: 'The new text is used from now on. Messages that were already sent do not change.',
    change: 'Save changes',
    cancel: 'Cancel',
    archive: 'Archive',
    insert: 'Insert into draft',
    empty: 'No saved replies yet.',
    pending: 'Loading replies…',
    failed: 'Could not update saved replies.',
    duplicate: 'This language already has an active reply with that title.',
    limit: 'Archive a reply before saving another.',
    tooLong: 'This reply would exceed the draft length.',
    inserted: 'Inserted. Review the draft before sending.',
    approved: 'Saved as an approved workspace reply.',
    archived: 'Reply archived.',
    updated: 'Saved. Everyone now uses the new text.',
    changed:
      'Somebody else changed or archived this reply. Copy your text if you need it, then press Cancel to see the current replies.',
  },
  ar: {
    library: 'الردود المحفوظة',
    manage: 'إدارة الردود المحفوظة',
    language: 'اللغة',
    en: 'الإنجليزية',
    ar: 'العربية',
    title: 'عنوان الرد',
    message: 'نص الرد',
    save: 'اعتماد وحفظ',
    add: 'إضافة رد محفوظ',
    edit: 'تعديل',
    editNamed: 'تعديل \u2068{name}\u2069',
    editHelp: 'يُستخدم النص الجديد من الآن. الرسائل التي أُرسلت من قبل لا تتغير.',
    change: 'حفظ التعديلات',
    cancel: 'إلغاء',
    archive: 'أرشفة',
    insert: 'إدراج في المسودة',
    empty: 'لا توجد ردود محفوظة بعد.',
    pending: 'جارٍ تحميل الردود…',
    failed: 'تعذّر تحديث الردود المحفوظة.',
    duplicate: 'يوجد رد نشط بهذا العنوان في هذه اللغة.',
    limit: 'أرشف ردًا قبل حفظ رد آخر.',
    tooLong: 'سيؤدي هذا الرد إلى تجاوز طول المسودة.',
    inserted: 'تم الإدراج. راجع المسودة قبل الإرسال.',
    approved: 'حُفظ كَرَد معتمد في مساحة العمل.',
    archived: 'تمت أرشفة الرد.',
    updated: 'تم الحفظ. يستخدم الجميع النص الجديد الآن.',
    changed: 'غيّر شخص آخر هذا الرد أو أرشفه. انسخ نصك إن احتجت إليه، ثم اضغط إلغاء لترى الردود الحالية.',
  },
};
/** Every other refusal reads as a failed save. */
const refusals: Record<string, 'duplicate' | 'limit' | 'changed'> = {
  replyExists: 'duplicate',
  replyLimit: 'limit',
  replyChanged: 'changed',
};

function useReplies(open: boolean) {
  const { locale } = usePreferences();
  const { id: workspace } = useWorkspace().active;
  const t = copy[locale];
  const [replies, setReplies] = useState<SavedReply[]>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch('/api/saved-replies', { headers: { 'x-workspace': workspace }, signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('replies');
        setReplies(await response.json());
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus(t.failed);
      });
    return () => controller.abort();
  }, [open, workspace, t.failed, round]);

  async function write(action: object) {
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch('/api/saved-replies', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-workspace': workspace },
        body: JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) {
        setStatus(t[refusals[result.error] ?? 'failed']);
        return undefined;
      }
      return result;
    } catch {
      setStatus(t.failed);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  const reload = () => setRound((count) => count + 1);
  return { t, locale, replies, setReplies, busy, status, setStatus, write, reload };
}
type Replies = ReturnType<typeof useReplies>;

function ReplyList({
  t,
  replies,
  status,
  action,
  instead,
}: Pick<Replies, 't' | 'replies' | 'status'> & {
  action: (reply: SavedReply) => ReactNode;
  /** What stands in the place of a reply, such as the form that edits it. */
  instead?: (reply: SavedReply) => ReactNode;
}) {
  return (
    <>
      {replies && replies.length > 0 && (
        <ul className="lines">
          {replies.map((reply) => (
            <li className="line" key={reply.id}>
              {instead?.(reply) || (
                <>
                  <div>
                    <strong>
                      <bdi>{reply.title}</bdi>
                    </strong>
                    <p className="small muted">{t[reply.language]}</p>
                    <p dir="auto" className="reply-body">
                      {reply.body}
                    </p>
                  </div>
                  {action(reply)}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {replies?.length === 0 ? (
        <p className="small muted">{t.empty}</p>
      ) : !replies && !status ? (
        <p className="small muted">{t.pending}</p>
      ) : null}
    </>
  );
}

export default function SavedReplies({ onInsert }: { onInsert: (text: string) => boolean | void }) {
  const [open, setOpen] = useState(false);
  const { t, replies, status, setStatus } = useReplies(open);
  return (
    <details onToggle={({ currentTarget }) => setOpen(currentTarget.open)}>
      <summary>{t.library}</summary>
      {open && (
        <>
          <ReplyList
            t={t}
            replies={replies}
            status={status}
            action={(reply) => (
              <button
                className="quiet"
                type="button"
                onClick={() => setStatus(onInsert(reply.body) === false ? t.tooLong : t.inserted)}
              >
                {t.insert}
              </button>
            )}
          />
          {status && (
            <p className="small" role="status">
              {status}
            </p>
          )}
        </>
      )}
    </details>
  );
}

function ReplyFields({ t, locale, reply }: Pick<Replies, 't' | 'locale'> & { reply?: SavedReply }) {
  return (
    <>
      <label>
        {t.language}
        <select name="language" defaultValue={reply?.language ?? locale}>
          <option value="en">{t.en}</option>
          <option value="ar">{t.ar}</option>
        </select>
      </label>
      <label>
        {t.title}
        <input name="title" maxLength={100} required autoFocus={!!reply} defaultValue={reply?.title} />
      </label>
      <label>
        {t.message}
        <textarea
          name="body"
          dir="auto"
          maxLength={4000}
          rows={reply ? 5 : 3}
          required
          defaultValue={reply?.body}
        />
      </label>
    </>
  );
}

export function ManageReplies() {
  const library = useReplies(true);
  const { t, replies, setReplies, busy, status, setStatus, write, reload } = library;
  const [editing, setEditing] = useState('');
  /** The reply whose form has just closed. The keyboard goes back to its button. */
  const [left, setLeft] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const result = await write({ action: 'create', ...Object.fromEntries(new FormData(form)) });
    if (!result) return;
    setReplies((current) => [...(current ?? []), result as SavedReply]);
    setStatus(t.approved);
    form.reset();
  }

  async function change(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const result: SavedReply | undefined = await write({ action: 'update', id, ...fields });
    if (!result) return;
    setReplies((current) => current?.map((reply) => (reply.id === id ? result : reply)));
    setStatus(t.updated);
    close(result.id);
  }
  function close(id: string) {
    setEditing('');
    setLeft(id);
  }

  async function archive(id: string) {
    if (!(await write({ action: 'archive', id }))) return;
    setReplies((current) => current?.filter((reply) => reply.id !== id));
    setStatus(t.archived);
  }

  const said = status && (
    <p className="small" role="status">
      {status}
    </p>
  );
  return (
    <>
      <ReplyList
        t={t}
        replies={replies}
        status={status}
        instead={(reply) =>
          reply.id === editing && (
            <form
              className="stack line-field"
              aria-label={fill(t.editNamed, { name: reply.title })}
              onSubmit={(event) => void change(event, reply.id)}
            >
              <ReplyFields {...library} reply={reply} />
              <p className="hint">{t.editHelp}</p>
              {said}
              <div className="row">
                <button className="primary" disabled={busy}>
                  {t.change}
                </button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    setStatus('');
                    close(reply.id);
                    reload();
                  }}
                >
                  {t.cancel}
                </button>
              </div>
            </form>
          )
        }
        action={(reply) => (
          <div className="row">
            <button
              className="quiet"
              type="button"
              aria-label={fill(t.editNamed, { name: reply.title })}
              autoFocus={reply.id === left}
              // One form at a time, or opening the next would drop what was typed in this one.
              disabled={busy || !!editing}
              onClick={() => {
                setStatus('');
                setEditing(reply.id);
              }}
            >
              {t.edit}
            </button>
            <button className="quiet" type="button" disabled={busy} onClick={() => void archive(reply.id)}>
              {t.archive}
            </button>
          </div>
        )}
      />
      {!editing && said}
      <form className="section" aria-label={t.add} onSubmit={(event) => void save(event)}>
        <h2>{t.add}</h2>
        <ReplyFields {...library} />
        <div>
          <button className="primary" disabled={busy || !replies}>
            {t.save}
          </button>
        </div>
      </form>
    </>
  );
}
