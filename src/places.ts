import { clientHosts } from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';

const app = new URL(origin);
export type Brand = {
  id: string;
  name: string;
  locale: 'en' | 'ar';
  accent: string | null;
  logo_id: string | null;
};

const hostname = (headers: Headers) => (headers.get('host') ?? '').toLowerCase().replace(/:\d+$/, '');
export const originOf = (host: string) => `${app.protocol}//${host}${app.port && `:${app.port}`}`;

/** Where this request arrived: the shared address, or one client's own address with that client's look. */
export async function placeOf(headers: Headers): Promise<{ origin: string; brand?: Brand }> {
  const host = hostname(headers);
  if (!host || host === app.hostname || !clientHosts()) return { origin };
  const { rows } = await scoped('', '', (tx) => tx.query<Brand>('select * from workspace_at($1)', [host]));
  return rows[0] ? { origin: originOf(host), brand: rows[0] } : { origin };
}

/** Names the workspace a request is for. On a client's own address no other workspace can be reached. */
export async function requested(request: Request, write = false) {
  const { origin: here, brand } = await placeOf(request.headers);
  if (write && request.headers.get('origin') !== here) throw new ClientError(403, 'denied');
  // Pictures, sound and live updates are loaded by the browser itself, which cannot add a header.
  const named = write ? null : new URL(request.url).searchParams.get('workspace');
  const asked = (request.headers.get('x-workspace') ?? named)?.toLowerCase() ?? '';
  if (brand && asked && asked !== brand.id) throw new ClientError(403, 'denied');
  return { workspace: brand?.id ?? asked, brand };
}

/** The address staff should be sent to. A client address counts once a visit has proved it works. */
export async function homeOf(tx: Transaction) {
  if (!clientHosts()) return origin;
  const { rows } = await tx.query<{ host: string }>(
    `select host from workspace_addresses where verified_at is not null and seen_at is not null
     order by kind limit 1`,
  );
  return rows[0] ? originOf(rows[0].host) : origin;
}
