import { database } from '../src/db.ts';
import { runWorker } from '../src/worker.ts';

if (!process.env.CRM_DATABASE_URL) {
  console.error('Set CRM_DATABASE_URL for the worker');
  process.exit(2);
}
const controller = new AbortController();
process.once('SIGINT', () => controller.abort());
process.once('SIGTERM', () => controller.abort());
const connection = await database();
console.log('Worker ready');
await runWorker(controller.signal);
await Promise.all([connection.db.end(), connection.identityDb.end()]);
