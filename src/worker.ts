import { setTimeout as wait } from 'node:timers/promises';
import { calibrate } from './ai/calibration.ts';
import { checkReply } from './ai/checks.ts';
import { transcribeVoice } from './ai/transcripts.ts';
import { fetchFile } from './attachments.ts';
import { recheckAddress } from './branding.ts';
import { catchUp, scheduleCatchUp } from './catch-up.ts';
import { removeChannel } from './channel-settings.ts';
import { scoped } from './db.ts';
import { askForHistory, finishHistory } from './history.ts';
import { sendInvitation } from './invitations.ts';
import { provisionChatwoot } from './provisioning.ts';
import { runJobs, type Handler } from './jobs.ts';
import { checkOrder } from './orders.ts';
import { checkMessage, retryMessage, sendMessage } from './outbox.ts';
import { clearToSend, planOutreach, sendOutreach } from './outreach.ts';
import type { Runner } from './postgres.ts';
import { reconcile, scheduleReconcile } from './reconcile.ts';
import { finishResets } from './recovery.ts';
import { deliverInboxEscalations, deliverStaffReminders } from './reminders.ts';
import { acknowledge, drainQueue } from './routing.ts';
import { notifyOwners } from './support.ts';

export const handlers: Record<string, Handler> = {
  'invitation.send': sendInvitation,
  'chatwoot.provision': provisionChatwoot,
  'address.check': recheckAddress,
  'support.notify': notifyOwners,
  'message.send': (job) => sendMessage(job, clearToSend),
  'message.check': checkMessage,
  'message.retry': retryMessage,
  'file.fetch': fetchFile,
  'inbox.catch-up': catchUp,
  'queue.drain': drainQueue,
  'channel.remove': removeChannel,
  'history.request': askForHistory,
  'history.finish': finishHistory,
  'order.check': checkOrder,
  'sales.reconcile': reconcile,
  'outreach.send': (job) => sendOutreach(job),
  'ai.calibrate': calibrate,
  'voice.transcribe': transcribeVoice,
  'reply.check': checkReply,
  'away.reply': (job) => acknowledge(job),
};

const run: Runner = (workspace, fn) => scoped('', workspace, fn);

const rounds: Record<string, () => Promise<unknown>> = {
  'catch-up': () => scheduleCatchUp(),
  reconcile: () => scheduleReconcile(),
  outreach: () => planOutreach(),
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
