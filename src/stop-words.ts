/** Spelling differences that do not change what a customer means. */
const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u0640\p{Mn}]/gu, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const list = (text: string) =>
  text
    .trim()
    .split(/\s*\n\s*/)
    .map(plain);

/** Clear only when nothing else is said: "stop by tomorrow" is not a request to stop. */
const alone = new Set(
  list(`stop
    stop all
    unsubscribe
    optout
    توقف
    وقف
    اوقف
    إيقاف
    كفاية
    بس كفاية
    إلغاء
    الغي`),
);
const phrases = list(`stop messaging me
  stop texting me
  stop writing to me
  stop contacting me
  stop sending me
  stop sending messages
  stop these messages
  stop the messages
  opt out
  opt me out
  unsubscribe me
  no more messages
  do not contact me
  do not write to me
  dont write to me
  dont contact me
  do not message me
  dont message me
  do not text me
  dont text me
  remove me from your list
  take me off your list
  إلغاء الاشتراك
  الغي الاشتراك
  أوقف الرسائل
  أوقفوا الرسائل
  إيقاف الرسائل
  وقف الرسائل
  وقف الرسايل
  وقفوا الرسايل
  وقفوا الرسائل
  بطلوا رسايل
  بطلوا تبعتوا
  بلاش رسايل
  كفاية رسايل
  مش عايز رسايل
  مش عايزة رسايل
  مش عاوز رسايل
  مش عاوزة رسايل
  متبعتليش رسايل
  متبعتوليش رسايل
  ما تبعتليش تاني
  متبعتليش تاني
  متبعتوليش تاني
  لا أريد رسائل
  لا ترسل لي
  لا ترسلوا لي
  لا تراسلني
  لا تراسلوني
  احذفوا رقمي
  شيلوا رقمي`);
const courtesy = new RegExp(
  `(^| )(${list(`please
    pls
    thanks
    thank you
    hi
    hello
    من فضلك
    من فضلكم
    لو سمحت
    لو سمحتم
    لو سمحتوا
    شكرا`).join('|')})(?= |$)`,
  'gu',
);
const refusals = new Set(
  list(`dont
  not
  never
  لا
  مش
  ما`),
);
const longest = 14;

/** True for a customer asking to be left alone. A long message that only mentions the words is left to a person. */
export function asksToStop(text: string) {
  const said = plain(text).replace(courtesy, ' ').replace(/\s+/g, ' ').trim();
  if (alone.has(said)) return true;
  if (said.split(' ').length > longest) return false;
  return phrases.some((phrase) => {
    const at = ` ${said} `.indexOf(` ${phrase} `);
    if (at < 0) return false;
    const before = said.slice(0, at).trim().split(' ').at(-1) ?? '';
    return !refusals.has(before);
  });
}

const declines = list(`not interested
  no longer interested
  not interested anymore
  no thanks
  no thank you
  dont want it
  do not want it
  dont want it anymore
  do not want it anymore
  لا شكرا
  غير مهتم
  غير مهتمة
  لست مهتما
  لست مهتمة
  مش مهتم
  مش مهتمة
  مش عايز
  مش عايزة
  مش عاوز
  مش عاوزة
  مش عايز حاجة
  مش عايزة حاجة
  لا أريد
  لا أريد شيئا
  مش محتاج
  مش محتاجة
  صرفت نظر`);

/**
 * True for a customer who says no to what is on offer. It has to be how the message ends: "not interested in the red
 * one" is about the red one. This is no request to be left alone for good, which `asksToStop` finds.
 */
export function refuses(text: string) {
  const said = plain(text);
  if (said.split(' ').length > longest) return false;
  const bare = said.replace(courtesy, ' ').replace(/\s+/g, ' ').trim();
  return declines.some((phrase) => [said, bare].some((one) => ` ${one}`.endsWith(` ${phrase}`)));
}

/**
 * What a message does to the time that was agreed with its customer. Whatever they say ends it, and an answer of the agent
 * brings it back only after `replied`.
 */
export const endsAgreed = (text: string) =>
  asksToStop(text) ? 'optedOut' : refuses(text) ? 'refused' : 'replied';

/** A rating is one number from 1 to 5, alone or set apart from a comment. "2 bags please" is an order. */
export function ratingIn(text: string) {
  const latin = text
    .normalize('NFKC')
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .trim();
  const stars = /^(?:⭐|🌟|★){1,5}$/u.exec(latin.replace(/\ufe0f|\s/g, ''));
  if (stars) return { score: [...stars[0]].length, comment: false };
  const match = /^([1-5])\ufe0f?\u20e3?(?:\s*(?:\/|out of|of|من)\s*5)?\s*(?:$|[.,،:;!\-\n]\s*(.*)$)/isu.exec(
    latin,
  );
  if (!match || /^\d/.test(match[2] ?? '')) return null;
  return { score: Number(match[1]), comment: /\p{L}/u.test(match[2] ?? '') };
}
