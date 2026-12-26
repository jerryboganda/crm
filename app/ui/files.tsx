'use client';

import type { MessageFile } from '../../src/records';
import { fill, usePreferences, useText } from './preferences';
import { useWorkspace } from './session';
import { Words } from './words';

export type FileSummary = {
  id: string;
  name: string;
  media_type: string;
  byte_count: number;
  sendable?: boolean;
};

export const useFileAddress = () => {
  const { active } = useWorkspace();
  return (id: string) => `/api/attachments/${id}/view?workspace=${encodeURIComponent(active.id)}`;
};

export function useFileSize() {
  const { locale } = usePreferences();
  return (bytes: number) => {
    const large = bytes >= 1024 * 1024;
    return new Intl.NumberFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en', {
      style: 'unit',
      unit: large ? 'megabyte' : 'kilobyte',
      maximumFractionDigits: large ? 1 : 0,
    }).format(large ? bytes / 1024 / 1024 : Math.max(1, bytes / 1024));
  };
}

/** Uploads one file to this chat. Nothing is sent to the customer yet. */
export function useUpload(conversation: string) {
  const { active } = useWorkspace();
  return async (
    file: Blob,
    name: string,
    /** A file for a reply is refused here if this chat's channel would refuse it. */
    use: { voice?: boolean; reply?: boolean } = {},
  ): Promise<FileSummary> => {
    if (file.size > 16 * 1024 * 1024) throw new Error('fileTooLarge');
    const response = await fetch('/api/attachments', {
      method: 'POST',
      body: file,
      headers: {
        'x-workspace': active.id,
        'x-conversation': conversation,
        'x-file-name': encodeURIComponent(name),
        ...(use.voice && { 'x-voice': '1' }),
        ...(use.reply && { 'x-reply': '1' }),
      },
    });
    const result = await response.json().catch(() => ({ error: 'unavailable' }));
    if (!response.ok) throw new Error(response.status === 413 ? 'fileTooLarge' : result.error);
    return result;
  };
}

export function useDownload() {
  const { active } = useWorkspace();
  return async ({ id, name }: { id: string; name: string }) => {
    const address = `/api/attachments/${id}`;
    const ask = async (body: object) => {
      const response = await fetch(address, {
        method: 'POST',
        headers: { 'x-workspace': active.id, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error('fileUnavailable');
      return response;
    };
    const { token } = await (await ask({ action: 'grant' })).json();
    const blob = URL.createObjectURL(await (await ask({ action: 'download', token })).blob());
    const link = document.createElement('a');
    link.href = blob;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(blob), 1000);
  };
}

/** One file inside a message: shown, played or offered for download, with a way on when it did not arrive. */
export function SentFile({ file, helped }: { file: MessageFile; helped: boolean }) {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  const download = useDownload();
  const size = useFileSize();
  const address = useFileAddress()(file.id);
  const named = (text: string) => fill(text, { name: `\u2068${file.name}\u2069` });

  if (file.failure === 'historyFile') return <p className="file-note small">{t.fileInHistory}</p>;
  if (file.failure === 'fileExpired') return <p className="file-note small muted">{named(t.fileExpired)}</p>;
  if (file.failure === 'fileUnsent') return <p className="file-note small muted">{named(t.fileUnsent)}</p>;
  if (file.failure === 'fileTooLarge') return <p className="file-note small">{named(t.fileOver)}</p>;
  if (file.failure)
    return (
      <div className="file-note stack tight small">
        <p>{named(t.fileLost)}</p>
        {file.failure === 'fileUnavailable' && active.role !== 'support' && (
          <div>
            <button
              className="quiet"
              disabled={busy}
              onClick={() => void run(() => write({ action: 'fetch-file', file: file.id }))}
            >
              {t.fileAgain}
            </button>
          </div>
        )}
      </div>
    );
  if (!file.ready) return <p className="file-note small muted">{named(t.fileComing)}</p>;
  if (file.media_type?.startsWith('image/'))
    return (
      <a className="picture" href={address} target="_blank" rel="noreferrer">
        <img
          src={address}
          alt={fill(t.picture, { name: file.name })}
          width={280}
          height={200}
          loading="lazy"
        />
      </a>
    );
  if (file.media_type?.startsWith('audio/'))
    return (
      <figure className="sound">
        <figcaption className="small">{file.voice ? t.voiceNote : <bdi>{file.name}</bdi>}</figcaption>
        <audio controls preload="metadata" src={address} />
        <Words file={file} helped={helped} />
      </figure>
    );
  if (file.media_type?.startsWith('video/'))
    return <video className="film" controls preload="metadata" width={320} height={220} src={address} />;
  return (
    <div className="line file-line">
      <span>
        <bdi>{file.name}</bdi>{' '}
        {file.byte_count !== null && <span className="small muted">{size(file.byte_count)}</span>}
      </span>
      {active.role !== 'support' && (
        <button
          className="quiet"
          disabled={busy}
          aria-label={`${t.downloadFile}: ${file.name}`}
          onClick={() => void run(() => download(file))}
        >
          {t.downloadFile}
        </button>
      )}
    </div>
  );
}
