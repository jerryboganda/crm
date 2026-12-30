import { z } from 'zod';
import { auth, type requireUser } from '../../auth.ts';
import { verifiesAccounts } from '../../config.ts';
import { ClientError } from '../../http.ts';
import { limit } from '../../limits.ts';

/** Asked again for each decision that opens a door: the password, and the code where accounts have authenticators. */
export const proofShape = z
  .object({
    password: z.string().min(1).max(128),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/)
      .nullable()
      .default(null),
  })
  .strict();
export type Proof = z.infer<typeof proofShape>;
export type Proved = 'password' | 'password+code';

type Person = Pick<Awaited<ReturnType<typeof requireUser>>, 'id' | 'mfaEnrolled'>;

export async function freshProof(headers: Headers, person: Person, proof: Proof): Promise<Proved> {
  await limit('authenticator', person.id);
  const coded = verifiesAccounts();
  if (coded && !person.mfaEnrolled) throw new ClientError(403, 'authenticatorRequired');
  if (coded && !proof.code) throw new ClientError(403, 'proofRefused');
  const { api } = await auth();
  try {
    await api.verifyPassword({ headers, body: { password: proof.password } });
    if (coded) await api.verifyTOTP({ headers, body: { code: proof.code! } });
  } catch {
    throw new ClientError(403, 'proofRefused');
  }
  return coded ? 'password+code' : 'password';
}
