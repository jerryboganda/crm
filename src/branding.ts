import { randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { z } from 'zod';
import { audit, membership } from './access.ts';
import { clientHosts, isProduction } from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue, type Job } from './jobs.ts';
import { limit } from './limits.ts';
import { objectStore } from './object-store.ts';
import { originOf } from './places.ts';
import { uploadBytes } from './uploads.ts';

export type Address = {
  kind: 'platform' | 'custom';
  host: string;
  token: string;
  checked_at: string | null;
  verified_at: string | null;
  missing_since: string | null;
  taken: boolean;
  seen_at: string | null;
};
const fields = 'kind,host,token,checked_at,verified_at,missing_since,taken,seen_at';
const day = 86_400;
const recordName = (host: string) => `_crm-verify.${host}`;
const recordValue = (token: string) => `crm-verify=${token}`;

const reserved = new Set(
  'www api app admin mail smtp clients support help status operator auth static cdn docs blog billing'.split(
    ' ',
  ),
);
const label = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export const brandingAction = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('accent'),
    accent: z
      .string()
      .toLowerCase()
      .regex(/^#[0-9a-f]{6}$/)
      .nullable(),
  }),
  z.object({ action: z.literal('remove-logo') }),
  z.object({
    action: z.literal('platform-address'),
    name: z.string().trim().toLowerCase().max(40),
  }),
  z.object({
    action: z.literal('custom-address'),
    host: z.string().trim().toLowerCase().max(253),
  }),
  z.object({ action: z.literal('check-address') }),
  z.object({
    action: z.literal('remove-address'),
    kind: z.enum(['platform', 'custom']),
  }),
]);

function customHost(value: string) {
  const { parent, target } = clientHosts() ?? {};
  if (!target) throw new ClientError(409, 'addressesUnavailable');
  let host: string;
  try {
    // Turns an Arabic or accented name into the form DNS uses.
    host = new URL(`https://${value}`).host;
  } catch {
    throw new ClientError(400, 'addressInvalid');
  }
  const labels = host.split('.');
  const wellFormed =
    labels.length >= 2 &&
    labels.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) &&
    /[a-z]/.test(labels.at(-1)!) &&
    (!isProduction() || !/\.(?:local|localhost|internal|test|example|invalid|onion|arpa)$/.test(host));
  const ours = [new URL(origin).hostname, parent, target];
  if (
    !wellFormed ||
    ours.some((own) => own && (host === own || host.endsWith(`.${own}`) || own.endsWith(`.${host}`)))
  )
    throw new ClientError(400, 'addressInvalid');
  return host;
}

async function owner(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner') throw new ClientError(403, 'denied');
}

const isTaken = (error: unknown) => (error as { code?: string }).code === '23505';

export async function branding(actor: string, workspace: string, action?: z.infer<typeof brandingAction>) {
  uuid.parse(workspace);
  if (action) await limit('connection', actor);
  if (action?.action === 'check-address') {
    await scoped(actor, workspace, (tx) => owner(tx, workspace, actor), 'branding.check-address');
    await checkAddress(workspace);
  }
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await owner(tx, workspace, actor);
      const hosts = clientHosts();
      if (action?.action === 'accent')
        await tx.query('update workspaces set accent=$2 where id=$1', [workspace, action.accent]);
      if (action?.action === 'remove-logo')
        await tx.query('update workspaces set logo_id=null,logo_type=null,logo_bytes=null where id=$1', [
          workspace,
        ]);
      if (action?.action === 'platform-address') {
        if (!hosts?.parent) throw new ClientError(409, 'addressesUnavailable');
        if (!label.test(action.name) || reserved.has(action.name))
          throw new ClientError(400, 'addressInvalid');
        await tx.query("delete from workspace_addresses where kind='platform'");
        await tx
          .query(
            `insert into workspace_addresses (workspace_id,kind,host,token,verified_at)
             values ($1,'platform',$2,'',now())`,
            [workspace, `${action.name}.${hosts.parent}`],
          )
          .catch((error) => {
            throw isTaken(error) ? new ClientError(409, 'addressTaken') : error;
          });
      }
      if (action?.action === 'custom-address') {
        const host = customHost(action.host);
        await tx.query("delete from workspace_addresses where kind='custom'");
        await tx.query(
          "insert into workspace_addresses (workspace_id,kind,host,token) values ($1,'custom',$2,$3)",
          [workspace, host, randomBytes(18).toString('hex')],
        );
        await enqueue(tx, workspace, 'address.check', 'custom', 60);
      }
      if (action?.action === 'remove-address') {
        await tx.query('delete from workspace_addresses where kind=$1', [action.kind]);
        if (action.kind === 'custom') await tx.query("delete from jobs where kind='address.check'");
      }
      if (action) await audit(tx, workspace, actor, `branding.${action.action}`, workspace);
      const { rows } = await tx.query<Address>(`select ${fields} from workspace_addresses order by kind`);
      return {
        parent: hosts?.parent ?? null,
        target: hosts?.target ?? null,
        addresses: rows.map(({ token, ...row }) => ({
          ...row,
          url: originOf(row.host),
          record: row.kind === 'custom' ? { name: recordName(row.host), value: recordValue(token) } : null,
        })),
      };
    },
    `branding.${action?.action ?? 'view'}`,
  );
}
export type Branding = Awaited<ReturnType<typeof branding>>;

async function hasRecord(host: string, token: string) {
  const resolver = new Resolver({ timeout: 3000, tries: 2 });
  const servers = process.env.CRM_DNS_SERVERS;
  if (servers) resolver.setServers(servers.split(',').map((server) => server.trim()));
  try {
    const records = await resolver.resolveTxt(recordName(host));
    return records.some((parts) => parts.join('') === recordValue(token));
  } catch (error) {
    if (['ENOTFOUND', 'ENODATA'].includes((error as { code?: string }).code ?? '')) return false;
    throw new ClientError(503, 'addressLookupFailed');
  }
}

/** Reads the ownership record and stores what it proves. A lookup that fails changes nothing. */
async function checkAddress(workspace: string) {
  const read = (tx: Transaction) =>
    tx.query<Address & { created_at: string }>(
      `select ${fields},created_at from workspace_addresses where kind='custom'`,
    );
  const row = (await scoped('', workspace, read)).rows[0];
  if (!row) return;
  const found = await hasRecord(row.host, row.token);
  try {
    await scoped('', workspace, async (tx) => {
      const { rows } = await tx.query<{ verified: boolean; fresh: boolean }>(
        found
          ? `update workspace_addresses set checked_at=now(),verified_at=coalesce(verified_at,now()),
               missing_since=null,taken=false where kind='custom' and token=$1 returning true verified,true fresh`
          : `update workspace_addresses set checked_at=now(),
               missing_since=case when verified_at is not null then coalesce(missing_since,now()) end,
               verified_at=case when missing_since<now()-interval '7 days' then null else verified_at end
             where kind='custom' and token=$1
             returning verified_at is not null verified,created_at>now()-interval '3 days' fresh`,
        [row.token],
      );
      const state = rows[0];
      if (!state) return;
      if (!!row.verified_at !== state.verified)
        await audit(tx, workspace, '', state.verified ? 'address.verified' : 'address.released', row.host);
      if (state.verified) await enqueue(tx, workspace, 'address.check', 'custom', day);
      else if (state.fresh) await enqueue(tx, workspace, 'address.check', 'custom', 600);
    });
  } catch (error) {
    if (!isTaken(error)) throw error;
    await scoped('', workspace, (tx) =>
      tx.query(
        "update workspace_addresses set checked_at=now(),taken=true where kind='custom' and token=$1",
        [row.token],
      ),
    );
  }
}
export const recheckAddress = ({ workspace_id }: Job) => checkAddress(workspace_id);

const logoLimit = 512 * 1024;
function logoType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp';
  throw new ClientError(415, 'logoUnsupported');
}

/** A picture for a logo, checked by what it holds and never by what it calls itself. */
export async function takePicture(request: Request) {
  const bytes = await uploadBytes(request, logoLimit, 'logoTooLarge');
  return { bytes, type: logoType(bytes) };
}

export async function uploadLogo(request: Request, actor: string, workspace: string) {
  uuid.parse(workspace);
  await limit('upload', actor);
  await scoped(actor, workspace, (tx) => owner(tx, workspace, actor), 'branding.logo');
  const { bytes, type } = await takePicture(request);
  const id = crypto.randomUUID();
  await objectStore().put(`${workspace}/logo-${id}`, bytes, type);
  return scoped(actor, workspace, async (tx) => {
    await owner(tx, workspace, actor);
    await tx.query('update workspaces set logo_id=$2,logo_type=$3,logo_bytes=$4 where id=$1', [
      workspace,
      id,
      type,
      bytes.byteLength,
    ]);
    await audit(tx, workspace, actor, 'branding.logo', id);
    return { id };
  });
}

/** Public on purpose: the sign-in page of a client's own address shows its logo to anyone. */
export async function readLogo(workspace: string, id: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ logo_type: string; logo_bytes: number }>('select * from workspace_logo($1,$2)', [
      workspace,
      id,
    ]),
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  const bytes = await objectStore().get(`${workspace}/logo-${id}`, rows[0].logo_bytes);
  return pictureResponse(rows[0].logo_type, bytes);
}

/** The address of a picture changes with the picture, so a browser may keep it. */
export const pictureResponse = (type: string, bytes: Uint8Array) =>
  new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': type,
      'content-length': String(bytes.byteLength),
      'cache-control': 'public, max-age=31536000, immutable',
      'content-security-policy': "default-src 'none'",
      'x-content-type-options': 'nosniff',
    },
  });
