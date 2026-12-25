import type { ChannelKind } from './channels.ts';

export type FileRefusal = 'fileNotCarried' | 'pictureTooLarge';
/** Content that some channels refuse although the type looks right: a moving WebP, or Ogg sound that is not Opus. */
export type Variant = 'moving' | 'not-opus';
type Sent = { media_type: string; byte_count: number; variant?: Variant | null };

/** What Meta lists for each channel. The others take every type this app accepts. PROVIDERS.md names the pages. */
const carried: Partial<Record<ChannelKind, RegExp>> = {
  whatsapp:
    /^(image\/(jpeg|png|webp)|audio\/(aac|amr|mp4|mpeg|ogg)|video\/(mp4|3gpp)|text\/plain|application\/.+)$/,
  instagram: /^(image\/(jpeg|png)|audio\/(aac|mp4|wav)|video\/(mp4|quicktime|webm)|application\/pdf)$/,
};
const megabyte = 1024 * 1024;
const largestPicture: Partial<Record<ChannelKind, number>> = {
  whatsapp: 5,
  instagram: 8,
  messenger: 8,
  telegram: 10,
};

/** Why a channel would refuse this file, so nobody waits for a refusal that is already certain. */
export function refusalOf(kind: ChannelKind | null, file: Sent): FileRefusal | null {
  if (!kind) return null;
  const { media_type: type, byte_count: size, variant } = file;
  if (carried[kind] && !carried[kind].test(type)) return 'fileNotCarried';
  if (kind === 'whatsapp' && variant) return 'fileNotCarried';
  if (type.startsWith('image/') && size > (largestPicture[kind] ?? Infinity) * megabyte)
    return 'pictureTooLarge';
  return null;
}

/** WhatsApp cuts nothing. It refuses a caption longer than this. */
const longestCaption = 1024;
const holdsText = (kind: ChannelKind, text: string, first: Sent) =>
  ['web', 'test', 'sms'].includes(kind) ||
  (kind === 'whatsapp' && !first.media_type.startsWith('audio/') && text.length <= longestCaption);

/**
 * The messages one reply becomes. The message server passes only the first file of a message on to WhatsApp and
 * leaves out the words beside sound, and one state cannot describe several files, so each file is its own message.
 * An email carries all its files at once.
 */
export function messagesOf<T extends Sent>(kind: ChannelKind | null, text: string, files: T[]) {
  if (!kind || kind === 'email' || !files.length) return [{ text, files }];
  const each = files.map((file) => ({ text: '', files: [file] }));
  if (text && !holdsText(kind, text, files[0])) return [{ text, files: [] }, ...each];
  each[0].text = text;
  return each;
}
