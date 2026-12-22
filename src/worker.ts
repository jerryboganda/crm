import { setTimeout as wait } from 'node:timers/promises';
import { recheckAddress } from './branding.ts';
import { scoped } from './db.ts';
import { sendInvitation } from './invitations.ts';
import { provisionChatwoot } from './provisioning.ts';
import { runJobs, type Handler } from './jobs.ts';
import type { Runner } from './postgres.ts';
import { finishResets } from './recovery.ts';
import { deliverInboxEscalations, deliverStaffReminders } from './reminders.ts';
import { notifyOwners } from './support.ts';

const handlers: Record<string, Handler> = {
  'invitation.send': sendInvitation,
  'chatwoot.provision': provisionChatwoot,
  'address.check': recheckAddress,
  'support.notify': notifyOwners,
};

const run: Runner = (workspace, fn) => scoped('', workspace, fn);

const rounds: Record<string, () => Promise<unknown>> = {
  jobs: () => runJobs(handlers),
  reminders: () => deliverStaffReminders(run),
  escalations: () => deliverInboxEscalations(run),
  resets: finishResets,
  beat: () =>
    run('', (tx) =>
      tx.query(
        "insert into worker_beats (name,beat_at) values ('main',now()) on conflict (name) do update set beat_at=now()",
      ),
    ),
  limits: () => run('', (tx) => tx.query('delete from request_limits where resets_at<now()')),
};

/** One failing round must not hold up the others. */
export async function runOnce(names = Object.keys(rounds)) {
  for (const name of names) {
    try {
      await rounds[name]();
    } catch (error) {
      console.error(`Worker round failed: ${name}`, (error as { code?: string }).code ?? 'unknown');
    }
  }
}

export async function runWorker(signal: AbortSignal, pause = 2000, names?: string[]) {
  while (!signal.aborted) {
    await runOnce(names);
    await wait(pause, undefined, { signal }).catch(() => {});
  }
}
