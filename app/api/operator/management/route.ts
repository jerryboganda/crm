import { ClientError, jsonRoute, rawBody } from '../../../../src/http';
import { limit } from '../../../../src/limits';
import { requireOperator } from '../../../../src/operators';
import { requested } from '../../../../src/places';
import {
  actManagement,
  consentView,
  managementAction,
  readManagement,
  views,
} from '../../../../src/platform/management/console';

export const dynamic = 'force-dynamic';

async function here(request: Request, write = false) {
  const { brand } = await requested(request, write);
  if (brand) throw new ClientError(404, 'missing');
  return requireOperator(request);
}

export function GET(request: Request) {
  return jsonRoute(async () => {
    const person = await here(request);
    const { view, ...query } = Object.fromEntries(new URL(request.url).searchParams);
    // A code is asked for only from somebody who has set an authenticator up.
    const asked = <T extends object>(shown: T) =>
      'needsCode' in shown ? { ...shown, needsCode: shown.needsCode && person.mfaEnrolled } : shown;
    if (view === 'consent') return asked(await consentView(query));
    const found = views.find((one) => one === view);
    if (!found) throw new ClientError(400, 'invalid');
    return asked(await readManagement(person.id, found, query));
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const person = await here(request, true);
    const action = managementAction.parse(JSON.parse(await rawBody(request, 131_072)));
    await limit('recovery', person.id);
    return (await actManagement(person, request.headers, action)) ?? {};
  });
}
