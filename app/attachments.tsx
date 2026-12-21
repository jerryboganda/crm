'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ar, en } from './language';

type FileSummary = { id: string; name: string; byte_count: number };

export default function Attachments({
  workspace,
  conversation,
  locale,
}: {
  workspace: string;
  conversation: string;
  locale: 'en' | 'ar';
}) {
  const t = locale === 'ar' ? ar : en;
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<FileSummary[]>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<keyof typeof en>();

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(`/api/attachments?conversation=${encodeURIComponent(conversation)}`, {
      headers: { 'x-workspace': workspace },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('attachments');
        setFiles(await response.json());
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('unavailable');
      });
    return () => controller.abort();
  }, [open, conversation, workspace]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('file');
    if (!(file instanceof File) || !file.size) return;
    setBusy(true);
    setStatus(undefined);
    try {
      const result = await fetch('/api/attachments', {
        method: 'POST',
        body: file,
        headers: {
          'x-workspace': workspace,
          'x-conversation': conversation,
          'x-file-name': encodeURIComponent(file.name),
        },
      });
      if (!result.ok) {
        setStatus(
          result.status === 413 ? 'fileTooLarge' : result.status === 415 ? 'unsupportedFile' : 'unavailable',
        );
        return;
      }
      const uploaded = await result.json();
      setFiles((old) => [uploaded, ...(old ?? [])]);
      setStatus('saved');
      form.reset();
    } catch {
      setStatus('unavailable');
    } finally {
      setBusy(false);
    }
  }

  async function download(file: FileSummary) {
    setBusy(true);
    setStatus(undefined);
    try {
      const headers = { 'x-workspace': workspace, 'content-type': 'application/json' };
      const url = `/api/attachments/${file.id}`;
      const grant = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ action: 'grant' }) });
      if (!grant.ok) throw new Error('grant');
      const { token } = await grant.json();
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'download', token }),
      });
      if (!response.ok) throw new Error('download');
      const blob = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = blob;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(blob), 1000);
    } catch {
      setStatus('fileUnavailable');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details
      className="thread-files"
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next) {
          setFiles(undefined);
          setStatus(undefined);
        }
        setOpen(next);
      }}
    >
      <summary>{t.attachments}</summary>
      {open && (
        <>
          {files?.map((file) => (
            <div className="list-row" key={file.id}>
              <bdi>{file.name}</bdi>
              <button type="button" className="quiet" disabled={busy} onClick={() => void download(file)}>
                {t.downloadFile}
              </button>
            </div>
          ))}
          {files?.length === 0 ? (
            <p className="small muted">{t.noFiles}</p>
          ) : !files && !status ? (
            <p className="small muted">{t.loading}</p>
          ) : null}
          <form className="stack" onSubmit={(event) => void upload(event)}>
            <label>
              {t.chooseFile}
              <input required type="file" name="file" accept=".jpg,.jpeg,.png,.pdf" />
            </label>
            <p className="small muted">{t.fileLimit}</p>
            <button className="quiet" disabled={busy || !files}>
              {t.addFile}
            </button>
          </form>
          {status && (
            <p className="small" role="status">
              {t[status]}
            </p>
          )}
        </>
      )}
    </details>
  );
}
