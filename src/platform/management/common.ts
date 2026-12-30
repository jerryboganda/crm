import { createHash } from 'node:crypto';
import { isProduction } from '../../config.ts';
import { scoped, type Transaction } from '../../db.ts';
import { ClientError } from '../../http.ts';
import { onlyOperators } from '../../operators.ts';
import {
  roles,
  roleScopes,
  scopes,
  writeScopes,
  actions,
  type Action,
  type Role,
  type Scope,
} from './lists.ts';

export { actions, roles, roleScopes, scopes, writeScopes, type Action, type Role, type Scope };

export const environments = ['production', 'staging', 'development'] as const;
export type Environment = (typeof environments)[number];
/** An approval or a token from one of these means nothing in another. */
export function environment(env: Record<string, string | undefined> = process.env): Environment {
  const own = env.CRM_ENVIRONMENT;
  if (!own) return isProduction() ? 'production' : 'development';
  if (!(environments as readonly string[]).includes(own))
    throw new Error('CRM_ENVIRONMENT must be production, staging or development');
  return own as Environment;
}

/** The person or program that a change is recorded under. */
export type Actor = { id: string; kind: 'operator' | 'assistant' | 'system' | 'client' | 'provider' };

/** Runs for one operator, on the operator's own records, or on one business when its id is given. */
export function asOperator<T>(operator: string, fn: (tx: Transaction) => Promise<T>, business = '') {
  return scoped(operator, business, async (tx) => {
    await onlyOperators(tx);
    return fn(tx);
  });
}
/** Runs for nobody, for what a signed event or a client's link brings in. The database allows only its functions. */
export const asNobody = <T>(fn: (tx: Transaction) => Promise<T>) => scoped('', '', fn);

/** Keys in one order, so two requests that say the same give one digest. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, one]) => one !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, one]) => `${JSON.stringify(key)}:${canonical(one)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
export const fingerprint = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');

const random = (bytes: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('hex');
export const reference = (prefix: 'pr' | 'ord' | 'contact') => `${prefix}_${random(8)}`;
export const longReference = (prefix: 'ap' | 'op') => `${prefix}_${random(12)}`;

/** Enough to recognise an address and not enough to write to it. */
export function maskEmail(email: string | null | undefined) {
  if (!email) return null;
  const [local, domain = ''] = email.split('@');
  const dot = domain.lastIndexOf('.');
  return `${local.slice(0, 1)}***@${domain.slice(0, 1)}***${dot > 0 ? domain.slice(dot) : ''}`;
}
export const maskName = (name: string | null | undefined) => (name ? `${[...name][0]}***` : null);

export const missing = () => new ClientError(404, 'missing');
/** What a program sent cannot be read or does not fit. The second word says which part. */
export const invalid = (about: string) => new ClientError(422, 'invalid', { about });
export const conflict = (code: string, about?: string) => new ClientError(409, code, { about });
export const denied = (code = 'denied', about?: string) => new ClientError(403, code, { about });

export const iso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;
