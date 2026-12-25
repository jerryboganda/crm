import { z } from 'zod';
import { audit, leadsAll, membership, worksInbox } from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import {
  approval,
  type Approved,
  approvedFields,
  endVersion,
  inForce,
  listed,
  pictureKey,
  requireOrder,
  requireProducts,
  requireSpace,
  retire,
  takeTurn,
  words,
  writtenIn,
} from './knowledge.ts';
import { limit } from './limits.ts';
import { mediaType } from './media.ts';
import { objectStore } from './object-store.ts';
import { assertRoom } from './platform/usage.ts';
import { uploadBytes } from './uploads.ts';

/** What WhatsApp takes, which is the strictest of the channels. */
export const largestPicture = 5 * 1024 * 1024;
const kinds = ['image/jpeg', 'image/png'];

const details = {
  /** Short, because it goes out with the picture. */
  caption: words(300),
  /** One product, or two and more for a picture that compares them. */
  products: uuid.array().min(1).max(10),
  ...approval,
};
export const libraryAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), image: uuid, ...details }),
  z.object({ action: z.literal('retire'), image: uuid }),
]);
/** What comes with a new file: the words for it, and the picture it replaces when there is one. */
export const pictureDetails = z.object({ image: uuid.optional(), ...details });
type Details = z.infer<typeof pictureDetails>;

export type LibraryImage = Approved & {
  asset_id: string;
  caption: string;
  byte_count: number;
  products: { id: string; name: string }[];
};
export type Library = { images: LibraryImage[]; mayEdit: boolean };
const most = 300;

const productsOf = `(select json_agg(json_build_object('id',p.id,'name',p.name) order by lower(p.name),p.id)
  from media_asset_products q join products p on (p.workspace_id,p.id)=(q.workspace_id,q.product_id)
  where (q.workspace_id,q.image_id)=(i.workspace_id,i.id))`;

async function enter(tx: Transaction, workspace: string, actor: string, change: boolean) {
  const member = await membership(tx, workspace, actor);
  const mayEdit = leadsAll(member);
  if (!worksInbox(member.role) || (change && !mayEdit)) throw new ClientError(403, 'denied');
  return mayEdit;
}

const read = async (tx: Transaction) =>
  (
    await tx.query<LibraryImage>(
      `select ${approvedFields('i', 'm')},i.asset_id,i.caption,i.byte_count,${productsOf} products
       from media_assets i join memberships m on (m.workspace_id,m.user_id)=(i.workspace_id,i.approved_by)
       where ${listed('i')} order by i.approved_at desc,i.id`,
    )
  ).rows;

export function imageLibrary(
  actor: string,
  workspace: string,
  action?: z.infer<typeof libraryAction>,
): Promise<Library> {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const mayEdit = await enter(tx, workspace, actor, !!action);
      if (action) await takeTurn(tx, workspace);
      if (action?.action === 'retire') {
        await retire(tx, 'media_assets', action.image);
        await audit(tx, workspace, actor, 'image.retired', action.image);
      }
      if (action?.action === 'save') await approve(tx, workspace, actor, action);
      return { images: await read(tx), mayEdit };
    },
    action ? `library.${action.action}` : 'library.view',
  );
}

type Picture = { file: string; type: string; bytes: number };
async function approve(tx: Transaction, workspace: string, actor: string, given: Details, added?: Picture) {
  requireOrder(given);
  const products = [...new Set(given.products)];
  await requireProducts(tx, products);
  const { image = crypto.randomUUID() } = given;
  const { rows } = await tx.query<Picture>(
    `select file_id file,media_type "type",byte_count bytes from media_assets where asset_id=$1 and retired_at is null`,
    [image],
  );
  const version = given.image ? await endVersion(tx, 'media_assets', given.image, given.validFrom) : 1;
  await requireSpace(tx, 'media_assets', most, 'libraryLimit');
  const picture = added ?? rows[0];
  const id = crypto.randomUUID();
  await tx.query(
    `insert into media_assets (workspace_id,id,asset_id,version,file_id,media_type,byte_count,caption,language,source,
       valid_from,valid_until,approved_by,approved_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce($11,clock_timestamp()),$12,$13,clock_timestamp())`,
    [
      workspace,
      id,
      image,
      version,
      picture.file,
      picture.type,
      picture.bytes,
      given.caption,
      given.language ?? writtenIn(given.caption),
      given.source,
      given.validFrom,
      given.validUntil,
      actor,
    ],
  );
  await tx.query(
    'insert into media_asset_products (workspace_id,image_id,product_id) select $1,$2,unnest($3::uuid[])',
    [workspace, id, products],
  );
  await audit(tx, workspace, actor, 'image.approved', id, { after: { version } });
}

/** Adds a picture, or puts a new one in the place of another. The body is the file itself. */
export async function uploadImage(request: Request, actor: string, workspace: string): Promise<Library> {
  uuid.parse(workspace);
  let given: Details;
  try {
    given = pictureDetails.parse(JSON.parse(decodeURIComponent(request.headers.get('x-details') ?? '')));
  } catch {
    throw new ClientError(400, 'invalid');
  }
  await limit('upload', actor);
  await scoped(
    actor,
    workspace,
    async (tx) => {
      await enter(tx, workspace, actor, true);
      await assertRoom(tx, workspace, 'file');
      requireOrder(given);
      await requireProducts(tx, given.products);
    },
    'library.add',
  );
  const bytes = await uploadBytes(request, largestPicture, 'imageTooLarge');
  const type = mediaType(bytes, '');
  if (!type || !kinds.includes(type)) throw new ClientError(415, 'imageUnsupported');
  const file = crypto.randomUUID();
  await objectStore().put(pictureKey(workspace, file), bytes, type);
  try {
    return await scoped(actor, workspace, async (tx) => {
      const mayEdit = await enter(tx, workspace, actor, true);
      await takeTurn(tx, workspace);
      await approve(tx, workspace, actor, given, { file, type, bytes: bytes.byteLength });
      return { images: await read(tx), mayEdit };
    });
  } catch (error) {
    // Refused, so nothing points at the file and nothing else would ever remove it.
    if (error instanceof ClientError) await objectStore().remove(pictureKey(workspace, file));
    throw error;
  }
}

/** Shows a picture of the library to staff. A version never changes, so a browser may keep it. */
export async function viewImage(actor: string, workspace: string, id: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  const picture = await scoped(
    actor,
    workspace,
    async (tx) => {
      await enter(tx, workspace, actor, false);
      const { rows } = await tx.query<Picture>(
        'select file_id file,media_type "type",byte_count bytes from media_assets where id=$1',
        [id],
      );
      if (!rows[0]) throw new ClientError(404, 'missing', { subject: id });
      return rows[0];
    },
    'library.view',
  );
  const bytes = await objectStore().get(pictureKey(workspace, picture.file), picture.bytes);
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Cache-Control': 'private, max-age=86400, immutable',
      'Content-Disposition': 'inline',
      'Content-Length': String(picture.bytes),
      'Content-Type': picture.type,
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export type KnownImage = Pick<LibraryImage, 'id' | 'version' | 'caption' | 'valid_until' | 'approved_at'> & {
  products: string[];
};
const shownBy = `(select array_agg(q.product_id::text) from media_asset_products q
  where (q.workspace_id,q.image_id)=(i.workspace_id,i.id))`;
/** The pictures that count now for customers who write in one language. */
export const imagesNow = async (tx: Transaction, language: 'en' | 'ar') =>
  (
    await tx.query<KnownImage>(
      `select i.id,i.version,i.caption,i.valid_until,i.approved_at,${shownBy} products from media_assets i where ${inForce('i')} and i.language in ($1,'both')
       order by i.language='both',i.approved_at desc,i.id`,
      [language],
    )
  ).rows;

/** The pictures whose date has passed without a version to follow them. */
export const imagesEnded = async (tx: Transaction, language: 'en' | 'ar') =>
  (
    await tx.query<Pick<KnownImage, 'caption' | 'products'>>(
      `select i.caption,${shownBy} products from media_assets i
       where ${listed('i')} and i.valid_until<=now() and i.language in ($1,'both')`,
      [language],
    )
  ).rows;

/** The picture of exactly these products, or else the smallest comparison that shows them all. */
export const pictureFor = <T extends { products: string[] }>(
  images: T[],
  products: string[],
): T | undefined =>
  products.length
    ? images
        .filter((image) => products.every((product) => image.products.includes(product)))
        .sort((a, b) => a.products.length - b.products.length)[0]
    : undefined;

/** What it takes to put one approved picture into a chat, or nothing when that version no longer counts. */
export const pictureNow = async (tx: Transaction, id: string) =>
  (
    await tx.query<Picture & { caption: string; products: { name: string }[] }>(
      `select i.file_id file,i.media_type "type",i.byte_count bytes,i.caption,${productsOf} products
       from media_assets i where i.id=$1 and ${inForce('i')}`,
      [id],
    )
  ).rows[0];

/** Whether a message holds a copy of an approved picture that has ended or been replaced since. */
export const carriesOldPicture = async (tx: Transaction, files: string[]) =>
  (
    await tx.query(
      `select 1 from attachments a join media_assets i on (i.workspace_id,i.id)=(a.workspace_id,a.image_id)
       where a.id=any($1::uuid[]) and not (${inForce('i')}) limit 1`,
      [files],
    )
  ).rows.length > 0;
