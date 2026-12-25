import type { Variant } from './channel-files.ts';

export const maximumFile = 16 * 1024 * 1024;

const starts = (bytes: Uint8Array, text: string, at = 0) =>
  Buffer.from(bytes.subarray(at, at + text.length)).toString('latin1') === text;

const office: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const oldOffice: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};

/** Reads the type from the file's own bytes. The name only settles which office document an archive is. */
export function mediaType(bytes: Uint8Array, name: string) {
  const ending = /\.([a-z0-9]{1,10})$/i.exec(name)?.[1].toLowerCase() ?? '';
  const sound = ['m4a', 'aac', 'mp4a'].includes(ending);
  if (starts(bytes, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (starts(bytes, '\xff\xd8\xff')) return 'image/jpeg';
  if (starts(bytes, 'GIF87a') || starts(bytes, 'GIF89a')) return 'image/gif';
  if (starts(bytes, 'RIFF') && starts(bytes, 'WEBP', 8)) return 'image/webp';
  if (starts(bytes, 'RIFF') && starts(bytes, 'WAVE', 8)) return 'audio/wav';
  if (starts(bytes, '%PDF-')) return 'application/pdf';
  if (starts(bytes, 'OggS')) return 'audio/ogg';
  if (starts(bytes, 'ID3')) return 'audio/mpeg';
  if (starts(bytes, '#!AMR')) return 'audio/amr';
  if (bytes[0] === 0xff && [0xf0, 0xf6].includes(bytes[1] & 0xf6)) return 'audio/aac';
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (starts(bytes, 'ftyp', 4)) {
    if (starts(bytes, 'M4A', 8) || sound) return 'audio/mp4';
    if (starts(bytes, 'qt  ', 8)) return 'video/quicktime';
    if (starts(bytes, '3g', 8)) return 'video/3gpp';
    // iPhone pictures share this container. No channel here takes them as they are.
    return /^(hei|hev|mif1|msf1|avi)/.test(Buffer.from(bytes.subarray(8, 12)).toString('latin1'))
      ? null
      : 'video/mp4';
  }
  if (starts(bytes, '\x1a\x45\xdf\xa3')) return ending === 'weba' ? 'audio/webm' : 'video/webm';
  if (starts(bytes, 'PK\x03\x04') && office[ending]) return office[ending];
  if (starts(bytes, '\xd0\xcf\x11\xe0') && oldOffice[ending]) return oldOffice[ending];
  if (['txt', 'csv'].includes(ending) && isText(bytes)) return ending === 'csv' ? 'text/csv' : 'text/plain';
  return null;
}

/** Read from the bytes, because the type alone does not show it. */
export function variantOf(bytes: Uint8Array, type: string): Variant | null {
  if (type === 'image/webp') return starts(bytes, 'VP8X', 12) && bytes[20] & 2 ? 'moving' : null;
  if (type === 'audio/ogg')
    return Buffer.from(bytes.subarray(0, 80)).includes('OpusHead', 0, 'latin1') ? null : 'not-opus';
  return null;
}

function isText(bytes: Uint8Array) {
  try {
    return !/[^\P{C}\r\n\t]/u.test(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\uFEFF/g, ''),
    );
  } catch {
    return false;
  }
}
