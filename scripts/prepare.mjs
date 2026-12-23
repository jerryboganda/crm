import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { escapeIdentifier, escapeLiteral } from 'pg';
import { storageUrl } from '../src/config.ts';
import { poolFor, postgresUrl } from '../src/postgres.ts';
import { migratePostgres } from './migrate-postgres.mjs';

const owner = postgresUrl(process.env.CRM_MIGRATION_DATABASE_URL).href;

async function logins() {
  const pool = poolFor(owner, 1);
  try {
    for (const name of ['CRM_DATABASE_URL', 'CRM_AUTH_DATABASE_URL']) {
      const { username, password } = postgresUrl(process.env[name]);
      if (!['crm_runtime', 'crm_identity'].includes(username)) throw new Error(`${name} names another login`);
      const { rows } = await pool.query('select 1 from pg_roles where rolname=$1', [username]);
      await pool.query(
        `${rows.length ? 'alter' : 'create'} role ${escapeIdentifier(username)}
         login noinherit nosuperuser nobypassrls password ${escapeLiteral(decodeURIComponent(password))}`,
      );
    }
  } finally {
    await pool.end();
  }
}

async function bucket() {
  const client = new S3Client({
    endpoint: storageUrl(process.env.CRM_S3_ENDPOINT),
    region: 'us-east-1',
    credentials: {
      accessKeyId: process.env.CRM_S3_OWNER_KEY,
      secretAccessKey: process.env.CRM_S3_OWNER_SECRET,
    },
    forcePathStyle: true,
  });
  const Bucket = process.env.CRM_S3_BUCKET;
  // The file store starts beside this script and needs a moment before it answers.
  for (let tries = 1; ; tries++)
    try {
      await client.send(new HeadBucketCommand({ Bucket }));
      return;
    } catch (error) {
      if (error.$metadata?.httpStatusCode === 404)
        try {
          await client.send(new CreateBucketCommand({ Bucket }));
          return;
        } catch (failure) {
          error = failure;
        }
      if (tries === 30) throw error;
      await new Promise((done) => setTimeout(done, 2000));
    }
}

try {
  await logins();
  await migratePostgres(owner);
  if (process.env.CRM_S3_OWNER_KEY) await bucket();
  console.log('The database and the file store are ready');
} catch (error) {
  console.error('Preparation failed', error.code ?? error.name, error.message);
  process.exitCode = 1;
}
