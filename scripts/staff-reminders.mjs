import { setTimeout } from 'node:timers/promises';
import { openWorkspacePool } from '../src/postgres.ts';
import { deliverInboxEscalations, deliverStaffReminders } from '../src/reminders.ts';

if (!process.env.CRM_DATABASE_URL) {
  console.error('Set CRM_DATABASE_URL for the worker');
  process.exit(2);
}
const controller = new AbortController();
process.once('SIGINT', () => controller.abort());
process.once('SIGTERM', () => controller.abort());
const pool = await openWorkspacePool(process.env.CRM_DATABASE_URL);
console.log('Staff reminder worker ready');
try {
  while (!controller.signal.aborted) {
    try {
      await deliverStaffReminders(pool);
      await deliverInboxEscalations(pool);
      await pool.query('delete from request_limits where resets_at<now()');
    } catch (error) {
      console.error('Staff reminder iteration failed', error.code ?? error.name);
    }
    await setTimeout(2000, undefined, { signal: controller.signal }).catch((error) => {
      if (error.name !== 'AbortError') throw error;
    });
  }
} finally {
  await pool.end();
}
