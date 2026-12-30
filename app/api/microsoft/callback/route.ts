import { requireUser } from '../../../../src/auth';
import { finishMicrosoft, type SignInEnd } from '../../../../src/microsoft';
import { limit } from '../../../../src/limits';
import { placeOf } from '../../../../src/places';

export const dynamic = 'force-dynamic';

/** Microsoft sends the person back here. Whatever happens, they land on the channel settings, which says how it went. */
export async function GET(request: Request) {
  const { origin } = await placeOf(request.headers);
  const query = new URL(request.url).searchParams;
  let end: SignInEnd | 'failed';
  try {
    const actor = await requireUser(request);
    await limit('connection', actor.id);
    end = await finishMicrosoft(actor.id, query.get('state') ?? '', query.get('code') ?? '');
  } catch (error) {
    console.error('A Microsoft sign-in did not finish', (error as { code?: unknown }).code ?? 'unknown');
    end = 'failed';
  }
  return Response.redirect(`${origin}/settings/channels?microsoft=${end}`, 303);
}
