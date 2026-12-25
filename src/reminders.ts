import { workingMinuteDeadline } from './calendar.mjs';
import type { Runner } from './postgres.ts';
import { notifyStanding } from './routing.ts';
import type { EscalationPolicy } from './workspace.ts';

export async function deliverStaffReminders(run: Runner) {
  const { rows } = await run('', (tx) =>
    tx.query<{ workspace_id: string; task_id: string }>(
      'select workspace_id,task_id from due_staff_reminders()',
    ),
  );
  let delivered = 0;
  for (const { workspace_id, task_id } of rows) {
    delivered += await run(workspace_id, async (tx) => {
      const scheduled = await tx.query(
        `select t.id from tasks t join reminder_jobs j
        on (j.workspace_id,j.task_id)=(t.workspace_id,t.id)
        where (t.workspace_id,t.id)=($1,$2) and t.status='scheduled' and t.due_at<=now()
        for update of t skip locked`,
        [workspace_id, task_id],
      );
      if (!scheduled.rows.length) return 0;
      const alert = await tx.query<{ owner_id: string; conversation: string }>(
        `update tasks t set notified_at=now() from opportunities p
        where (t.workspace_id,t.id)=($1,$2) and t.notified_at is null
          and (p.workspace_id,p.id)=(t.workspace_id,t.opportunity_id)
        returning t.owner_id,p.conversation_id conversation`,
        [workspace_id, task_id],
      );
      for (const { owner_id, conversation } of alert.rows)
        await notifyStanding(tx, workspace_id, owner_id, 'task', conversation);
      await tx.query('delete from reminder_jobs where (workspace_id,task_id)=($1,$2)', [
        workspace_id,
        task_id,
      ]);
      return alert.rows.length;
    });
  }
  return delivered;
}

export async function deliverInboxEscalations(run: Runner, clock = new Date()) {
  const now = clock.toISOString();
  const { rows } = await run('', (tx) =>
    tx.query<{ workspace_id: string; conversation_id: string }>(
      'select workspace_id,conversation_id from due_inbox_escalations($1)',
      [now],
    ),
  );
  let delivered = 0;
  for (const { workspace_id, conversation_id } of rows) {
    delivered += await run(workspace_id, async (tx) => {
      const [waiting] = (
        await tx.query<{
          time_zone: string;
          escalation_policy: EscalationPolicy;
          waiting_since: Date;
          warned_at: Date | null;
        }>(
          `select w.time_zone,w.escalation_policy,e.waiting_since,e.warned_at
           from inbox_escalations e join workspaces w on w.id=e.workspace_id
           where (e.workspace_id,e.conversation_id)=($1,$2) and e.due_at <= $3
           for update of e skip locked`,
          [workspace_id, conversation_id, now],
        )
      ).rows;
      if (!waiting) return 0;
      const { hours, holidays, warningMinutes, escalationMinutes } = waiting.escalation_policy;
      const deadline = (minutes: number) =>
        workingMinuteDeadline(
          waiting.waiting_since.toISOString(),
          waiting.time_zone,
          hours,
          holidays,
          minutes,
        );
      const due = deadline(waiting.warned_at ? escalationMinutes : warningMinutes);
      if (Date.parse(due) > clock.getTime()) {
        await tx.query(
          'update inbox_escalations set due_at=$3 where (workspace_id,conversation_id)=($1,$2)',
          [workspace_id, conversation_id, due],
        );
        return 0;
      }
      await tx.query(
        `update inbox_escalations set due_at=$3, warned_at=coalesce(warned_at,$4),
         escalated_at=case when warned_at is not null then $4 else escalated_at end
         where (workspace_id,conversation_id)=($1,$2)`,
        [workspace_id, conversation_id, waiting.warned_at ? null : deadline(escalationMinutes), now],
      );
      return 1;
    });
  }
  return delivered;
}
