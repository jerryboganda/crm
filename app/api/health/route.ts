import { database } from '../../../src/db';

export const dynamic = 'force-dynamic';
export async function GET() {
  const connection = await database();
  if (connection.mode === 'postgres') {
    await connection.identityDb.query('select 1');
    await connection.db.query('select 1');
  } else {
    await connection.db.query('select 1');
  }
  // The commit that was built, so whoever reports a fault can say which one is running.
  const revision = process.env.CRM_REVISION;
  return Response.json({ status: 'ready', mode: connection.mode, ...(revision && { revision }) });
}
