import { z } from 'zod';
import { pushKeys } from './config.ts';
import { local } from './connector.ts';
import type { Transaction } from './db.ts';
import { ClientError, timeZone, uuid } from './http.ts';
import { identity } from './identity.ts';
import { noticeGroups, type NoticeGroup } from './notice-kinds.ts';
import { digestOf } from './tokens.ts';
import { open, seal } from './vault.ts';

/** More than this and the oldest makes room. */
const most = 10;
/** The same fortnight as in `push_targets`. */
const forgottenAfter = '14 days';

const bytes = (size: number) =>
  z
    .string()
    .regex(/^[\w-]+$/)
    .refine((value) => Buffer.from(value, 'base64url').byteLength === size);
const endpoint = z
  .url()
  .max(1000)
  .refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && (url.protocol === 'https:' || !!local(value));
  });
const address = z.object({ endpoint, keys: z.object({ p256dh: bytes(65), auth: bytes(16) }) });
export type Address = z.infer<typeof address>;

const locale = z.enum(['en', 'ar']);
const minute = z.iso.time({ precision: -1 });
export const deviceAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('on'), address, locale }),
  /** The app opened on a device that already has notifications on. */
  z.object({ action: z.literal('seen'), endpoint, locale }),
  /** The browser gave this device a new address by itself. */
  z.object({ action: z.literal('moved'), from: endpoint, address }),
  z.object({ action: z.literal('off'), endpoint }),
  z.object({ action: z.literal('remove'), device: uuid }),
  z.object({
    action: z.literal('choose'),
    muted: z
      .enum(Object.keys(noticeGroups) as [NoticeGroup, ...NoticeGroup[]])
      .array()
      .max(20),
    quiet: z
      .object({ from: minute, until: minute, timeZone })
      .refine(({ from, until }) => from !== until)
      .nullable(),
  }),
]);

/** Someone signed in, and which of their sign-ins this is. */
type Signed = { id: string; sessionId: string };
type Here = {
  /** The business whose own address the browser is at. */
  place: string | null;
  agent: string | null;
};
export type Device = { id: string; label: string; current: boolean; created_at: Date; seen_at: Date };
export type Choices = {
  muted: NoticeGroup[];
  quiet: { from: string; until: string; timeZone: string } | null;
};

/** Enough to tell a phone from a laptop in a list. Both halves are names, so they read the same in either language. */
export function deviceLabel(agent: string | null) {
  const found = (names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(agent ?? ''))?.[1];
  const browser = found([
    [/Edg/, 'Edge'],
    [/SamsungBrowser/, 'Samsung Internet'],
    [/OPR|Opera/, 'Opera'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ]);
  const system = found([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac/, 'Mac'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ]);
  return [browser, system].filter(Boolean).join(', ') || 'Browser';
}

export async function choicesOf(tx: Pick<Transaction, 'query'>, person: string): Promise<Choices> {
  const { rows } = await tx.query<{
    muted: NoticeGroup[];
    quiet_from: string | null;
    quiet_until: string;
    time_zone: string;
  }>('select muted,quiet_from,quiet_until,time_zone from push_choices where user_id=$1', [person]);
  const [kept] = rows;
  return {
    muted: kept?.muted ?? [],
    quiet: kept?.quiet_from
      ? { from: kept.quiet_from, until: kept.quiet_until, timeZone: kept.time_zone }
      : null,
  };
}

export const devicesOf = ({ id, sessionId }: Signed) =>
  identity(async (tx) => ({
    devices: (
      await tx.query<Device>(
        `select id,label,session_id=$2 "current",created_at,seen_at from push_devices
         where user_id=$1 order by session_id=$2 desc,seen_at desc,id`,
        [id, sessionId],
      )
    ).rows,
    choices: await choicesOf(tx, id),
  }));

const context = (digest: string) => `push:${digest}`;
export const openAddress = async (digest: string, sealed: string) =>
  JSON.parse(await open(context(digest), sealed)) as Address;

export async function actDevices(
  { id, sessionId }: Signed,
  { place, agent }: Here,
  action: z.infer<typeof deviceAction>,
) {
  switch (action.action) {
    case 'on': {
      if (!pushKeys()) throw new ClientError(404, 'missing');
      const digest = digestOf(action.address.endpoint);
      const sealed = await seal(context(digest), JSON.stringify(action.address));
      return identity(async (tx) => {
        // A browser has one address for everyone who signs in there, so the newest person takes it over.
        // A new address under the same sign-in is the same browser, so the old one goes.
        await tx.query(
          `delete from push_devices where (endpoint_digest=$1 and user_id<>$2)
             or (endpoint_digest<>$1 and user_id=$2 and session_id=$3)`,
          [digest, id, sessionId],
        );
        const { rows } = await tx.query<{ id: string }>(
          `insert into push_devices (user_id,session_id,endpoint_digest,sealed,label,locale,place)
           values ($1,$2,$3,$4,$5,$6,$7) on conflict (endpoint_digest) do update set session_id=excluded.session_id,
             sealed=excluded.sealed,label=excluded.label,locale=excluded.locale,place=excluded.place,seen_at=now()
           returning id`,
          [id, sessionId, digest, sealed, deviceLabel(agent), action.locale, place],
        );
        await tx.query(
          `delete from push_devices where id in (select id from push_devices where user_id=$1
             order by seen_at desc,created_at desc,id offset ${most})`,
          [id],
        );
        return { id: rows[0].id };
      });
    }
    case 'seen': {
      const digest = digestOf(action.endpoint);
      return identity(async (tx) => {
        const { rows } = await tx.query(
          `update push_devices set session_id=$3,seen_at=now(),label=$4,locale=$5,place=$6
           where endpoint_digest=$1 and user_id=$2 returning id`,
          [digest, id, sessionId, deviceLabel(agent), action.locale, place],
        );
        // It was somebody else's. They are not the one in front of it now.
        if (!rows.length) await tx.query('delete from push_devices where endpoint_digest=$1', [digest]);
        return { known: rows.length > 0 };
      });
    }
    case 'moved': {
      const digest = digestOf(action.address.endpoint);
      const sealed = await seal(context(digest), JSON.stringify(action.address));
      return identity(async (tx) => {
        const { rows } = await tx.query(
          `update push_devices set endpoint_digest=$3,sealed=$4 where endpoint_digest=$1 and user_id=$2
             and not exists (select 1 from push_devices where endpoint_digest=$3) returning id`,
          [digestOf(action.from), id, digest, sealed],
        );
        return { known: rows.length > 0 };
      });
    }
    case 'off':
      return identity(async (tx) => {
        await tx.query('delete from push_devices where endpoint_digest=$1 and user_id=$2', [
          digestOf(action.endpoint),
          id,
        ]);
        return {};
      });
    case 'remove':
      return identity(async (tx) => {
        const { rows } = await tx.query('delete from push_devices where id=$1 and user_id=$2 returning id', [
          action.device,
          id,
        ]);
        if (!rows.length) throw new ClientError(404, 'missing');
        return { id: action.device };
      });
    case 'choose':
      return identity(async (tx) => {
        await tx.query(
          `insert into push_choices (user_id,muted,quiet_from,quiet_until,time_zone) values ($1,$2,$3,$4,$5)
           on conflict (user_id) do update set muted=excluded.muted,quiet_from=excluded.quiet_from,
             quiet_until=excluded.quiet_until,time_zone=excluded.time_zone`,
          [
            id,
            [...new Set(action.muted)],
            action.quiet?.from ?? null,
            action.quiet?.until ?? null,
            action.quiet?.timeZone ?? null,
          ],
        );
        return { id };
      });
  }
}

/** Everything a job needs to reach one device, read when it runs. Null once the device ended. */
export async function deviceFor(id: string) {
  const row = await identity(async (tx) => {
    const { rows } = await tx.query<{
      user_id: string;
      endpoint_digest: string;
      sealed: string;
      locale: 'en' | 'ar';
      place: string | null;
      signed_in: boolean;
    }>(
      `select user_id,endpoint_digest,sealed,locale,place,exists(select 1 from session s
         where s.id=session_id and s."userId"=user_id and s."expiresAt">now()) signed_in
       from push_devices where id=$1`,
      [id],
    );
    return rows[0] && { ...rows[0], choices: await choicesOf(tx, rows[0].user_id) };
  });
  if (!row) return null;
  const { sealed, endpoint_digest: digest, ...device } = row;
  try {
    return { ...device, address: await openAddress(digest, sealed) };
  } catch {
    // The server's key was replaced since. The person turns this device on again.
    await forgetDevice(id);
    return null;
  }
}

export const forgetDevice = (id: string) =>
  identity((tx) => tx.query('delete from push_devices where id=$1', [id]));
/** Nobody opened the app there for a while, so nothing about it is kept. */
export const forgetUnseen = () =>
  identity((tx) => tx.query('delete from push_devices where seen_at<now()-$1::interval', [forgottenAfter]));
/** Every device of this person, except the one they are holding. */
export const forgetOthers = (tx: Transaction, person: string, keep: string | null) =>
  tx.query('delete from push_devices where user_id=$1 and session_id is distinct from $2', [person, keep]);
