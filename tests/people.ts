process.env.AUTH_SECRET ??= 'local-test-only-fixed-random-looking-31ef8a8b';
process.env.STARTUP_DB = 'memory://';
if (process.env.CRM_TEST_DATABASE_URL) {
  process.env.CRM_DATABASE_URL = process.env.CRM_TEST_DATABASE_URL;
  process.env.CRM_AUTH_DATABASE_URL = process.env.CRM_TEST_AUTH_DATABASE_URL;
}

export type User = { id: string; name: string; email: string; mfaVerified: boolean; mfaEnrolled: boolean };

/** Adds a signed-up person for specs that call the services in process. */
export async function person(name: string): Promise<User> {
  const { database } = await import('../src/db');
  const id = crypto.randomUUID();
  const email = `${name.toLowerCase().replaceAll(' ', '-')}-${id}@example.test`;
  const connection = await database();
  const sql = `insert into "user" (id,name,email,"createdAt","updatedAt") values ($1,$2,$3,now(),now())`;
  if (connection.mode === 'postgres-fixture') await connection.identityDb.query(sql, [id, name, email]);
  else await connection.db.query(sql, [id, name, email]);
  return { id, name, email, mfaVerified: true, mfaEnrolled: true };
}
