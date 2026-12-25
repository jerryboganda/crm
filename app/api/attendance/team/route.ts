import { readTeamAttendance, teamQuery } from '../../../../src/attendance';
import { requireUser } from '../../../../src/auth';
import { jsonRoute } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const day = new URL(request.url).searchParams.get('day') ?? undefined;
    return readTeamAttendance(id, workspace, teamQuery.parse({ day }));
  });
}
