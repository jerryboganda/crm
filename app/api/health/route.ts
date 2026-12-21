import { database } from '../../../src/db';

export const dynamic = 'force-dynamic';
export async function GET() {
  const { db } = await database();
  await db.query('select 1');
  return Response.json({ status: 'ready', mode: 'fixture' });
}
