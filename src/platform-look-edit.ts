import { z } from 'zod';
import { pictureResponse, takePicture } from './branding.ts';
import { origin, scoped } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { limit } from './limits.ts';
import { objectStore } from './object-store.ts';
import { onlyOperators } from './operators.ts';
import { forgetLook, type LookRow, platformLook, storedLook } from './platform-look.ts';
import { neutralNames } from './platform-names.ts';

const name = z
  .string()
  .transform((text) => text.replace(/[\p{C}\s]+/gu, ' ').trim())
  .pipe(z.string().max(60));
export const lookAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      nameEn: name,
      nameAr: name,
      accent: z
        .string()
        .toLowerCase()
        .regex(/^#[0-9a-f]{6}$/)
        .nullable(),
      support: z.union([z.literal(''), z.string().trim().pipe(z.email().max(254))]),
    })
    .strict(),
  z.object({ action: z.literal('remove-logo') }).strict(),
]);

const shown = async () => {
  forgetLook();
  return { look: await platformLook(), neutral: neutralNames, home: origin };
};
export type OperatorLook = Awaited<ReturnType<typeof shown>>;

const asOperator = <T>(operator: { id: string }, work: Parameters<typeof scoped<T>>[2]) =>
  scoped(operator.id, '', async (tx) => {
    await onlyOperators(tx);
    return work(tx);
  });

export async function operatorLook(operator: { id: string }, action?: z.infer<typeof lookAction>) {
  const old = await asOperator(operator, async (tx) => {
    if (action?.action === 'save') {
      // One name in one language would leave the other half of every mail without one.
      if (!action.nameEn !== !action.nameAr) throw new ClientError(400, 'platformBothNames');
      await tx.query('select save_platform_look($1,$2,$3,$4)', [
        action.nameEn || null,
        action.nameAr || null,
        action.accent,
        action.support || null,
      ]);
    }
    if (action?.action !== 'remove-logo') return;
    const { rows } = await tx.query<LookRow>('select * from platform_look_now()');
    await tx.query('select save_platform_logo(null,null,null)');
    return rows[0];
  });
  await clear(old);
  return shown();
}

const place = (id: string) => `platform/${id}`;
const clear = async (row?: LookRow) => {
  for (const id of [row?.logo_id, row?.icon_id]) if (id) await objectStore().remove(place(id));
};

/** `made` names the logo that this square was made from. Without it the picture is a new logo. */
export async function savePlatformPicture(request: Request, operator: { id: string }, made: string | null) {
  if (made) uuid.parse(made);
  await limit('upload', operator.id);
  await asOperator(operator, async () => undefined);
  const { bytes, type } = await takePicture(request);
  if (made && type !== 'image/png') throw new ClientError(415, 'logoUnsupported');
  const id = crypto.randomUUID();
  await objectStore().put(place(id), bytes, type);
  const old = await asOperator(operator, async (tx) => {
    const { rows } = await tx.query<LookRow>('select * from platform_look_now()');
    if (!made) {
      await tx.query('select save_platform_logo($1,$2,$3)', [id, type, bytes.byteLength]);
      return rows[0];
    }
    const saved = await tx.query<{ at: string | null }>('select save_platform_icon($1,$2,$3) at', [
      id,
      bytes.byteLength,
      made,
    ]);
    if (!saved.rows[0]?.at) throw new ClientError(409, 'changed');
    return rows[0] && { ...rows[0], logo_id: null };
  }).catch(async (error) => {
    await objectStore().remove(place(id));
    throw error;
  });
  await clear(old);
  return shown();
}

/** Public on purpose: the sign-in page and the installed app show it to anyone. */
export async function readPlatformPicture(id: string) {
  uuid.parse(id);
  const row = await storedLook();
  const [type, size] =
    id === row?.logo_id
      ? [row.logo_type!, row.logo_bytes!]
      : id === row?.icon_id
        ? ['image/png', row.icon_bytes!]
        : [];
  if (!type || !size) throw new ClientError(404, 'missing');
  return pictureResponse(type, await objectStore().get(place(id), size));
}
