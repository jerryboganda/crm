'use client';

import { useEffect, useState } from 'react';
import { load } from './data';
import { type FileSummary, useDownload, useFileSize, useUpload } from './files';
import { useText } from './preferences';
import { useWorkspace } from './session';

/** Files kept with this chat for the team. A person's own unsent ones can go into a reply. */
export default function Attachments({
  conversation,
  onUse,
}: {
  conversation: string;
  onUse?: (file: FileSummary) => void;
}) {
  const t = useText();
  const { active, busy, run, notify, version } = useWorkspace();
  const upload = useUpload(conversation);
  const download = useDownload();
  const size = useFileSize();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<FileSummary[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    load<FileSummary[]>(
      `/api/attachments?conversation=${encodeURIComponent(conversation)}`,
      active.id,
      controller.signal,
    )
      .then((found) => {
        setFiles(found);
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [open, conversation, active.id, version]);

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.attachments}</summary>
      {open && (
        <>
          {files?.map((file) => (
            <div className="line line-wraps" key={file.id}>
              <span>
                <bdi>{file.name}</bdi> <span className="small muted">{size(file.byte_count)}</span>
              </span>
              <div className="row">
                {onUse && file.sendable && (
                  <button
                    type="button"
                    className="quiet"
                    aria-label={`${t.useInReply}: ${file.name}`}
                    onClick={() => onUse(file)}
                  >
                    {t.useInReply}
                  </button>
                )}
                <button
                  type="button"
                  className="quiet"
                  disabled={busy}
                  onClick={() => void run(() => download(file))}
                >
                  {t.downloadFile}
                </button>
              </div>
            </div>
          ))}
          {files?.length === 0 && <p className="small muted">{t.noFiles}</p>}
          {!files && (
            <p className="small muted" role="status">
              {failed ? t.unavailable : t.loading}
            </p>
          )}
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const file = new FormData(form).get('file');
              if (!(file instanceof File) || !file.size) return;
              void run(async () => {
                const added = await upload(file, file.name);
                setFiles((shown) => [{ ...added, sendable: true }, ...(shown ?? [])]);
                form.reset();
                notify('saved');
              });
            }}
          >
            <label>
              {t.chooseFile}
              <input required type="file" name="file" />
            </label>
            <p className="small muted">{t.fileLimit}</p>
            <div>
              <button className="quiet" disabled={busy || !files}>
                {t.addFile}
              </button>
            </div>
          </form>
        </>
      )}
    </details>
  );
}
