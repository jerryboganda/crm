'use client';

import { useEffect, useState } from 'react';
import { load } from './data';
import { Skeleton } from './empty';
import { type FileSummary, useDownload, useFileSize, useUpload } from './files';
import { Icon } from './icons';
import { Save } from './save';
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
    <details className="fold is-quiet" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <Icon name="lock" size={20} />
        {t.attachments}
      </summary>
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
                  <Icon name="download" size={20} />
                  {t.downloadFile}
                </button>
              </div>
            </div>
          ))}
          {files?.length === 0 && <p className="small muted">{t.noFiles}</p>}
          {!files &&
            (failed ? (
              <p className="small muted" role="status">
                {t.unavailable}
              </p>
            ) : (
              <Skeleton rows={2} label={t.loading} />
            ))}
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const file = new FormData(form).get('file');
              if (!(file instanceof File) || !file.size) return;
              void run(async () => {
                const added = await upload(file, file.name);
                setFiles((shown) => [added, ...(shown ?? [])]);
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
              <Save className="quiet" disabled={!files}>
                {t.addFile}
              </Save>
            </div>
          </form>
        </>
      )}
    </details>
  );
}
