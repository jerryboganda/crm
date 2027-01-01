import { Client } from 'pg';
import { importLead } from './meta-leads.ts';
import { expireCall } from './calls.ts';
import { setTimeout as wait } from 'node:timers/promises';
import { answerFailed, watchAnswer } from './ai/handover.ts';
import { answerCustomer } from './ai/turn.ts';
import { scheduleAds, syncAds } from './ad-accounts.ts';
import { runTests } from './ai/agent-tests.ts';
import { calibrate } from './ai/calibration.ts';
import { checkReply } from './ai/checks.ts';
import { transcribeVoice } from './ai/transcripts.ts';
import { fetchFile } from './attachments.ts';
import { recheckAddress } from './branding.ts';
import { catchUp, scheduleCatchUp } from './catch-up.ts';
import { removeChannel } from './channel-settings.ts';
import { answerComment } from './comment-answers.ts';
import { lookAtPost } from './comment-events.ts';
import { actOnComment } from './comment-sending.ts';
import { forgetPayer, sendConversion } from './conversion-sending.ts';
import { database, scoped } from './db.ts';
import { forgetUnseen } from './devices.ts';
import { buildExport, expireExport } from './exports.ts';
import { askForHistory, finishHistory } from './history.ts';
import { sendInvitation } from './invitations.ts';
import { checkGrant, tellRemoved } from './meta-access.ts';
import { provisionChatwoot } from './provisioning.ts';
import { fetchMail, scheduleMail } from './microsoft.ts';
import { jobPool, type Handler } from './jobs.ts';
import { checkOrder } from './orders.ts';
import { checkMessage, retryMessage, sendMessage } from './outbox.ts';
import { startBroadcast } from './broadcasts.ts';
import { clearToSend, missOutreach, planOutreach, sendOutreach } from './outreach.ts';
import { sendAlert, sendNotice } from './push.ts';
import type { Runner } from './postgres.ts';
import { reconcile, scheduleReconcile } from './reconcile.ts';
import { finishResets } from './recovery.ts';
import { deliverInboxEscalations, deliverStaffReminders } from './reminders.ts';
import { acknowledge, drainQueue, passOnWaiting, watchSharing } from './routing.ts';
import { watchShifts } from './attendance.ts';
import { saveDay, saveDays } from './reports/saved.ts';
import { notifyOwners } from './support.ts';
import { syncJob } from './billing.ts';
import { applyRetention, forgetCustomer, scheduleRetention, tellHealth, watchHealth } from './care.ts';
import { eraseWorkspace, finishClosing } from './closure.ts';
import { scheduleDigests, sendDigests } from './digest.ts';
import { deliverWebhook, tellStopped } from './webhooks.ts';
import { measureUse, scheduleBilling, tellOwners } from './platform/watch.ts';
import { scheduleCharges, sendSpending, tellSpending, watchCharges } from './charges/watch.ts';
import { watchPlatform } from './platform/management/alerts.ts';
import { settleOrderJob } from './platform/management/ledger.ts';
import { runOperations } from './platform/management/operations.ts';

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
  'mail.fetch': fetchMail,
  'queue.drain': drainQueue,
  'queue.pass-on': (job) => passOnWaiting(job),
  'channel.remove': removeChannel,
  'channel.tell': tellRemoved,
  'meta.check': checkGrant,
  'meta.lead': importLead,
  'comment.look': lookAtPost,
  'comment.answer': answerComment,
  'comment.act': actOnComment,
  'conversion.send': sendConversion,
  'conversion.forget': forgetPayer,
  'ads.sync': syncAds,
  'history.request': askForHistory,
  'history.finish': finishHistory,
  'call.expire': expireCall,
  'order.check': checkOrder,
  'sales.reconcile': reconcile,
  'outreach.send': (job) => sendOutreach(job),
  'outreach.undelivered': (job) => missOutreach(job),
  'broadcast.start': startBroadcast,
  'agent.reply': answerCustomer,
  'agent.watch': watchAnswer,
  'agent.undelivered': answerFailed,
  'ai.calibrate': calibrate,
  'agent.test': runTests,
  'voice.transcribe': transcribeVoice,
  'reply.check': checkReply,
  'export.build': buildExport,
  'export.expire': expireExport,
  'away.reply': (job) => acknowledge(job),
  'push.send': (job) => sendNotice(job),
  'push.alert': (job) => sendAlert(job),
  'push.spending': (job) => sendSpending(job),
  'webhook.send': deliverWebhook,
  'webhook.stopped': tellStopped,
  'health.tell': tellHealth,
  'retention.run': applyRetention,
  'customer.forget': forgetCustomer,
  'workspace.close': finishClosing,
  'workspace.erase': eraseWorkspace,
  'digest.send': sendDigests,
  'day.save': async ({ workspace_id, subject }) => void (await saveDay(workspace_id, subject)),
  'billing.sync': syncJob,
  'billing.measure': measureUse,
  'billing.tell': tellOwners,
  'charges.watch': watchCharges,
  'charges.tell': tellSpending,
  'platform.settle': settleOrderJob,
};

const run: Runner = (workspace, fn) => scoped('', workspace, fn);

const pool = jobPool(handlers);
const rounds: Record<string, () => Promise<unknown>> = {
  'catch-up': () => scheduleCatchUp(),
  mail: () => scheduleMail(),
  reconcile: () => scheduleReconcile(),
  billing: () => scheduleBilling(),
  charges: () => scheduleCharges(),
  ads: () => scheduleAds(),
  outreach: () => planOutreach(),
  health: () => watchHealth(),
  retention: () => scheduleRetention(),
  digests: scheduleDigests,
  shifts: () => watchShifts(),
  days: () => saveDays(),
  sharing: () => watchSharing(),
  // Before the queue, so that a message an operation asks for leaves in the same round.
  operations: () => runOperations(),
  platform: () => watchPlatform(),
  jobs: pool.fill,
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
  devices: forgetUnseen,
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

async function listenJobs(signal: AbortSignal, wake: () => void) {
  if ((await database()).mode !== 'postgres') return () => {};
  let client: Client | undefined;
  let retry: NodeJS.Timeout | undefined;
  let stopped = false;
  const connect = async (attempt = 0) => {
    if (stopped || signal.aborted) return;
    const next = new Client({
      connectionString: process.env.CRM_DATABASE_URL,
      keepAlive: true,
      application_name: `crm-jobs-${process.pid}`,
    });
    client = next;
    let lost = false;
    const reconnect = () => {
      if (lost || stopped || signal.aborted) return;
      lost = true;
      next.end().catch(() => {});
      if (client === next) client = undefined;
      retry = setTimeout(() => void connect(attempt + 1), Math.min(5_000, 500 * 2 ** attempt));
      retry.unref?.();
    };
    next.on('error', reconnect);
    next.on('end', reconnect);
    next.on('notification', wake);
    try {
      await next.connect();
      await next.query('listen crm_jobs');
      wake();
    } catch {
      reconnect();
    }
  };
  void connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    client?.end().catch(() => {});
  };
}

export async function runWorker(signal: AbortSignal, pause = 2000, names?: string[]) {
  const watchesJobs = !names || names.includes('jobs');
  let jobsDue = false;
  let resolveWake: (() => void) | undefined;
  let coalesce: NodeJS.Timeout | undefined;
  const wake = () => {
    jobsDue = true;
    if (coalesce) return;
    // Briefly coalesce bursts into one queue lookup instead of hitting PostgreSQL per enqueue.
    coalesce = setTimeout(() => {
      coalesce = undefined;
      const done = resolveWake;
      resolveWake = undefined;
      done?.();
    }, 10);
  };
  const stopListening = watchesJobs ? await listenJobs(signal, wake) : () => {};
  try {
    let lastFull = 0;
    while (!signal.aborted) {
      const now = Date.now();
      if (now - lastFull >= pause) {
        jobsDue = false;
        lastFull = now;
        await runOnce(names);
      } else if (jobsDue) {
        jobsDue = false;
        await runOnce(['jobs']);
      }
      if (jobsDue || signal.aborted) continue;
      const left = Math.max(10, lastFull + pause - Date.now());
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', done);
          if (resolveWake === done) resolveWake = undefined;
          resolve();
        };
        const timer = setTimeout(done, left);
        resolveWake = done;
        signal.addEventListener('abort', done, { once: true });
      });
    }
  } finally {
    clearTimeout(coalesce);
    stopListening();
  }
  // Work already begun gets a moment to finish. What does not is picked up by the next worker.
  await Promise.race([pool.idle(), wait(20_000, undefined, { ref: false })]);
}
