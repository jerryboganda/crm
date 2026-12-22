'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { SavedReply } from '../../src/saved-replies';
import { usePreferences } from './preferences';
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
  },
};

function useReplies(open: boolean) {
  const { locale } = usePreferences();
  const { id: workspace } = useWorkspace().active;
  const t = copy[locale];
  const [replies, setReplies] = useState<SavedReply[]>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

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
  }, [open, workspace, t.failed]);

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
        setStatus(
          result.error === 'replyExists' ? t.duplicate : result.error === 'replyLimit' ? t.limit : t.failed,
        );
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

  return { t, locale, replies, setReplies, busy, status, setStatus, write };
}
type Replies = ReturnType<typeof useReplies>;

function ReplyList({
  t,
  replies,
  status,
  action,
}: Pick<Replies, 't' | 'replies' | 'status'> & { action: (reply: SavedReply) => ReactNode }) {
  return (
    <>
      {replies && replies.length > 0 && (
        <ul className="lines">
          {replies.map((reply) => (
            <li className="line" key={reply.id}>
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

export function ManageReplies() {
  const { t, locale, replies, setReplies, busy, status, setStatus, write } = useReplies(true);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const result = await write({ action: 'create', ...Object.fromEntries(new FormData(form)) });
    if (!result) return;
    setReplies((current) => [...(current ?? []), result as SavedReply]);
    setStatus(t.approved);
    form.reset();
  }

  async function archive(id: string) {
    if (!(await write({ action: 'archive', id }))) return;
    setReplies((current) => current?.filter((reply) => reply.id !== id));
    setStatus(t.archived);
  }

  return (
    <>
      <ReplyList
        t={t}
        replies={replies}
        status={status}
        action={(reply) => (
          <button className="quiet" type="button" disabled={busy} onClick={() => void archive(reply.id)}>
            {t.archive}
          </button>
        )}
      />
      {status && (
        <p className="small" role="status">
          {status}
        </p>
      )}
      <form className="section" onSubmit={(event) => void save(event)}>
        <label>
          {t.language}
          <select name="language" defaultValue={locale}>
            <option value="en">{t.en}</option>
            <option value="ar">{t.ar}</option>
          </select>
        </label>
        <label>
          {t.title}
          <input name="title" maxLength={100} required />
        </label>
        <label>
          {t.message}
          <textarea name="body" dir="auto" maxLength={4000} rows={3} required />
        </label>
        <div>
          <button className="primary" disabled={busy || !replies}>
            {t.save}
          </button>
        </div>
      </form>
    </>
  );
}
