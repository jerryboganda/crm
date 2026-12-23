import { createHash, randomBytes } from 'node:crypto';

export const newToken = () => randomBytes(32).toString('hex');
/** Only this is stored, so nobody who reads the database can use a link. */
export const digestOf = (token: string) => createHash('sha256').update(token).digest('hex');
