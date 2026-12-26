import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit } from './access.ts';
import { scoped } from './db.ts';
import { ClientError } from './http.ts';
import { clientAddress, limit } from './limits.ts';
import { placeOf } from './places.ts';
import { isSuspended } from './suspension.ts';
import {
  attributesInUse,
  changedDetails,
  type Details,
  detailsInput,
  noDetails,
  withDetails,
} from './product-attributes.ts';
import { pageOf, readOne, readPage, type Resource } from './resources.ts';
import { seen, type ViewList } from './views.ts';

export const scopes = [
  'contacts:read',
  'conversations:read',
  'opportunities:read',
  'orders:read',
  'catalogue:read',
  'catalogue:write',
] as const;
export type Scope = (typeof scopes)[number];
export const collections: Record<string, { resource: Resource; scope: Scope }> = {
  contacts: { resource: 'contact', scope: 'contacts:read' },
  conversations: { resource: 'conversation', scope: 'conversations:read' },
  opportunities: { resource: 'opportunity', scope: 'opportunities:read' },
  orders: { resource: 'order', scope: 'orders:read' },
  catalogue: { resource: 'product', scope: 'catalogue:read' },
};

/** What a program reads as a list, under the name that staff know it by. The catalogue names no customer. */
const lists: Partial<Record<Resource, ViewList>> = {
  contact: 'customers',
  conversation: 'inbox',
  opportunity: 'opportunities',
  order: 'orders',
};

const digestOf = (key: string) => createHash('sha256').update(key).digest('hex');
/** The key names its business, so finding it never needs a look across businesses. */
export function makeKey(workspace: string) {
  const key = `crm_${workspace.replaceAll('-', '')}_${randomBytes(32).toString('hex')}`;
  return { key, digest: digestOf(key), hint: key.slice(-4) };
}

type Caller = { workspace: string; key: string };
async function callerOf(request: Request, scope: Scope): Promise<Caller> {
  const [, key, home] =
    request.headers.get('authorization')?.match(/^Bearer (crm_([a-f0-9]{32})_[a-f0-9]{64})$/) ?? [];
  if (!key) throw new ClientError(401, 'keyInvalid');
  const workspace = home.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  await limit('client', `${workspace}:${clientAddress(request.headers)}`);
  const { brand } = await placeOf(request.headers);
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ id: string; scopes: Scope[] }>(
      `select id,scopes from api_keys where digest=$1 and revoked_at is null and (expires_at is null or expires_at>now())`,
      [digestOf(key)],
    );
    if (rows[0] && (await isSuspended(tx, workspace))) throw new ClientError(403, 'suspended');
    // A minute is close enough to tell a live key from a forgotten one.
    if (rows[0])
      await tx.query(
        "update api_keys set used_at=now() where id=$1 and (used_at is null or used_at<now()-interval '1 minute')",
        [rows[0].id],
      );
    return rows[0];
  });
  if (!found || (brand && brand.id !== workspace)) throw new ClientError(401, 'keyInvalid');
  if (!found.scopes.includes(scope)) throw new ClientError(403, 'scopeMissing');
  await limit('client', workspace);
  return { workspace, key: found.id };
}

export async function readClient(request: Request, name: string, id?: string) {
  const collection = Object.hasOwn(collections, name) ? collections[name] : undefined;
  if (!collection) throw new ClientError(404, 'missing');
  const { workspace, key } = await callerOf(request, collection.scope);
  const page = id === undefined && pageOf.parse(Object.fromEntries(new URL(request.url).searchParams));
  return scoped('', workspace, async (tx) => {
    const viewer = `key:${key}`;
    if (page) {
      const list = lists[collection.resource];
      if (list) await seen(tx, workspace, viewer, 'list', list);
      return readPage(tx, collection.resource, page);
    }
    const found = await readOne(tx, collection.resource, id!);
    if (!found) throw new ClientError(404, 'missing');
    if (collection.resource === 'contact') await seen(tx, workspace, viewer, 'customer', id!);
    if (collection.resource === 'conversation') await seen(tx, workspace, viewer, 'conversation', id!);
    return found;
  });
}

export const item = z
  .object({
    name: z.string().trim().min(1).max(140),
    amount: z.number().int().positive().max(1_000_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
    /** Left out, the count stays as it is. `null` stops counting. */
    stock: z.number().int().min(0).max(999_999_999).nullable().optional(),
    active: z.boolean().default(true),
    /** By the key of each attribute. Whatever is left out stays as it is. */
    ...detailsInput,
  })
  .strict();
const code = z.string().trim().min(1).max(140);

/** Says what the item should be, so sending it twice changes nothing the second time. */
export async function writeItem(request: Request, name: string, body: string) {
  const { workspace, key } = await callerOf(request, 'catalogue:write');
  const sku = code.parse(name);
  const wanted = item.parse(JSON.parse(body));
  return scoped('', workspace, async (tx) => {
    // The trigger that keeps versions names whoever made this key.
    await tx.query("select set_config('crm.key',$1,true)", [key]);
    const { rows: home } = await tx.query<{ currency: string }>(
      'select currency from workspaces where id=$1',
      [workspace],
    );
    if (home[0].currency !== wanted.currency) throw new ClientError(422, 'currencyOther');
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [`product ${workspace} ${sku}`]);
    const { rows } = await tx.query<
      Details & {
        id: string;
        name: string;
        amount: number;
        stock: number | null;
        active: boolean;
        managed: boolean;
      }
    >(
      `select id,name,amount,stock,active,source_id is not null and active managed,attributes,valid_for,link_en,link_ar
       from products where sku=$1 for update`,
      [sku],
    );
    const old = rows[0];
    if (old?.managed) throw new ClientError(409, 'managedOnSite');
    const held: Details = old ?? noDetails;
    const { details, wrong, unknown } = withDetails(await attributesInUse(tx, true), held, wanted, 'key');
    if (unknown.length) throw new ClientError(422, 'attributeUnknown', { about: unknown[0] });
    if (wrong.length) throw new ClientError(422, 'attributeValue', { about: wrong[0] });
    const stock = wanted.stock === undefined ? (old?.stock ?? null) : wanted.stock;
    const same =
      old &&
      old.name === wanted.name &&
      old.amount === wanted.amount &&
      old.stock === stock &&
      old.active === wanted.active &&
      !changedDetails(held, details).length;
    if (!same) {
      const { rows: saved } = await tx.query<{ id: string }>(
        `insert into products (workspace_id,id,sku,name,amount,currency,stock,active,
           attributes,valid_for,link_en,link_ar) values ($1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11)
         on conflict (workspace_id,sku) do update set name=excluded.name,amount=excluded.amount,currency=excluded.currency,
           stock=excluded.stock,active=excluded.active,source_id=null,
           attributes=excluded.attributes,valid_for=excluded.valid_for,link_en=excluded.link_en,link_ar=excluded.link_ar,updated_at=now() returning id`,
        [
          workspace,
          sku,
          wanted.name,
          wanted.amount,
          wanted.currency,
          stock,
          wanted.active,
          JSON.stringify(details.attributes),
          details.valid_for,
          details.link_en,
          details.link_ar,
        ],
      );
      const moved = (stock ?? 0) - (old?.stock ?? 0);
      if (moved)
        await tx.query(
          "insert into stock_moves (workspace_id,product_id,change,reason,actor) values ($1,$2,$3,'counted',$4)",
          [workspace, saved[0].id, moved, `key:${key}`],
        );
      await audit(tx, workspace, `key:${key}`, 'product', saved[0].id);
    }
    return readOne(tx, 'product', sku);
  });
}
