import { database } from '../../../src/db';

export const dynamic = 'force-dynamic';
export async function GET() {
  const connection = await database();
  if (connection.mode === 'postgres-fixture') {
    await connection.identityDb.query('select 1');
    await connection.db.query('select 1');
  } else {
    await connection.db.query('select 1');
  }
  return Response.json({ status: 'ready', mode: connection.mode });
}
