import { backupsOn, isProduction } from '../../../../src/config';
import { scoped } from '../../../../src/db';

export const dynamic = 'force-dynamic';
/** For a monitor outside this app, because a worker that stopped cannot report that it stopped. */
export async function GET() {
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ problem: string }>('select problem from service_health()'),
  );
  const watched = isProduction() && backupsOn();
  const problems = rows.map(({ problem }) => problem).filter((one) => one !== 'backup' || watched);
  return Response.json(
    { status: problems.length ? 'attention' : 'ready', problems },
    { status: problems.length ? 503 : 200, headers: { 'cache-control': 'no-store' } },
  );
}
