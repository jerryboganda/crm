import { scoped } from './db.ts';
import { neutralLook, neutralNames, type PlatformLook } from './platform-names.ts';

export type LookRow = {
  name_en: string | null;
  name_ar: string | null;
  accent: string | null;
  support: string | null;
  logo_id: string | null;
  logo_type: string | null;
  logo_bytes: number | null;
  icon_id: string | null;
  icon_bytes: number | null;
};

const kept = globalThis as typeof globalThis & { crmLook?: { at: number; look: PlatformLook } };
const fresh = 60_000;
/** Nothing waits longer than this for a name. A mail sent inside a transaction could wait for itself. */
const patience = 2000;

export const storedLook = () =>
  scoped('', '', async (tx) => (await tx.query<LookRow>('select * from platform_look_now()')).rows[0]);
const lookOf = (row?: LookRow): PlatformLook =>
  row
    ? {
        names: row.name_en && row.name_ar ? { en: row.name_en, ar: row.name_ar } : neutralNames,
        named: !!row.name_en,
        accent: row.accent,
        support: row.support,
        logo: row.logo_id,
        icon: row.icon_id,
      }
    : neutralLook;

/** How the service looks. It is asked again after a minute, and a failed question keeps the last answer. */
export async function platformLook(): Promise<PlatformLook> {
  const last = kept.crmLook;
  if (last && Date.now() - last.at < fresh) return last.look;
  const asked = storedLook().then(
    (row) => (kept.crmLook = { at: Date.now(), look: lookOf(row) }).look,
    () => undefined,
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tired = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), patience);
  });
  const look = await Promise.race([asked, tired]).finally(() => clearTimeout(timer));
  return look ?? last?.look ?? neutralLook;
}
export const forgetLook = () => void (kept.crmLook = undefined);
