import { requireUser } from '../../../src/auth';
import { actDevices, deviceAction, devicesOf } from '../../../src/devices';
import { jsonRoute, rawBody } from '../../../src/http';
import { requested } from '../../../src/places';

export const dynamic = 'force-dynamic';

/** Devices belong to a person, so no business is named here. */
export function GET(request: Request) {
  return jsonRoute(async () => devicesOf(await requireUser(request)));
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { brand } = await requested(request, true);
    const person = await requireUser(request);
    const action = deviceAction.parse(JSON.parse(await rawBody(request)));
    return actDevices(person, { place: brand?.id ?? null, agent: request.headers.get('user-agent') }, action);
  });
}
