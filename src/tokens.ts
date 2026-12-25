import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const newToken = () => randomBytes(32).toString('hex');
/** Only this is stored, so nobody who reads the database can use a link. */
export const digestOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** Takes the same time whether the first letter differs or the last, so a guess teaches nothing. */
export function sameText(left: string, right: string) {
  const [a, b] = [Buffer.from(left), Buffer.from(right)];
  return a.length === b.length && timingSafeEqual(a, b);
}
