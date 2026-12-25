import { z } from 'zod';
import { scoped } from './db.ts';
import { ClientError } from './http.ts';
import { identity } from './identity.ts';
import { digestOf } from './tokens.ts';

const linkToken = z.string().regex(/^[0-9a-f]{64}$/);

export const linkAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), token: linkToken }),
  z.object({ action: z.literal('claim'), token: linkToken }),
]);

type OpenLink = {
  email: string;
  business: string | null;
  role: 'owner' | 'agent' | 'manager' | 'finance' | null;
};
/** Whom a link was made for. Whoever holds it was given it by an owner or the operator. */
async function openLink(token: string): Promise<(OpenLink & { known: boolean }) | undefined> {
  return identity(async (tx) => {
    const { rows } = await tx.query<OpenLink>(
      `select email,business,role from invitation_link($1)
       union all select address,null,null from owner_link($1) address where address is not null`,
      [digestOf(token)],
    );
    if (!rows[0]) return;
    const { rows: people } = await tx.query('select 1 from "user" where lower(email)=lower($1)', [
      rows[0].email,
    ]);
    return { ...rows[0], known: people.length > 0 };
  });
}

export async function readLink(token: string) {
  const link = await openLink(token);
  if (!link) throw new ClientError(404, 'linkClosed');
  return link;
}

export async function linkFits(token: unknown, email: unknown) {
  const { data, success } = linkToken.safeParse(token);
  if (!success || typeof email !== 'string') return false;
  return (await openLink(data))?.email.toLowerCase() === email.trim().toLowerCase();
}

/** Ties an owner's link to this account, which may then open one business. */
export async function claimLink(person: { id: string; email: string }, token: string) {
  const { rows } = await scoped(person.id, '', (tx) =>
    tx.query<{ claimed: boolean }>('select claim_owner_link($1,$2,$3) claimed', [
      digestOf(token),
      person.id,
      person.email,
    ]),
  );
  if (!rows[0].claimed) throw new ClientError(403, 'linkClosed');
  return { claimed: true };
}
