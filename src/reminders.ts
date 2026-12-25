import { workingMinuteDeadline } from './calendar.mjs';
import type { Transaction } from './db.ts';
import { answers } from './handling.ts';
import type { Runner } from './postgres.ts';
import { inCharge, notify, notifyStanding, passOnLate, supervisors } from './routing.ts';
import { markDue } from './tasks.ts';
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
      const due = await markDue(tx, workspace_id, task_id);
      if (due?.conversation) {
        // One that nobody has is for whoever holds the chat, else for the people who can hand it out.
        const person = due.owner ?? due.holder;
        const people = person ? [person] : await supervisors(tx, due.conversation);
        for (const person of people) await notifyStanding(tx, workspace_id, person, 'task', due.conversation);
      }
      await tx.query('delete from reminder_jobs where (workspace_id,task_id)=($1,$2)', [
        workspace_id,
        task_id,
      ]);
      return due ? 1 : 0;
    });
  }
  return delivered;
}

/** A reply that was just written gets this long to leave before anybody is told that the customer has none. */
const leavingSeconds = 60;

/**
 * Warns whoever has the chat before its reply is due, and tells the managers when it is overdue. The clock is the
 * customer's: it began with the first message nobody answered and does not start again when the chat changes hands.
 */
export async function deliverInboxEscalations(run: Runner, clock = new Date()) {
  const { rows } = await run('', (tx) =>
    tx.query<{ workspace_id: string; conversation_id: string }>(
      'select workspace_id,conversation_id from due_inbox_escalations($1)',
      [clock.toISOString()],
    ),
  );
  let delivered = 0;
  for (const { workspace_id, conversation_id } of rows)
    try {
      if (await run(workspace_id, (tx) => escalate(tx, workspace_id, conversation_id, clock))) delivered++;
    } catch (error) {
      // One chat that cannot be handled leaves the others their warnings.
      console.error('A late reply was not reported', (error as { code?: string }).code ?? 'unknown');
    }
  return delivered;
}

async function escalate(tx: Transaction, workspace: string, conversation: string, clock: Date) {
  const now = clock.toISOString();
  // The chat comes before its clock, in the order in which a new message takes them.
  const { rows: chats } = await tx.query<{ assignee: string | null; leaving: Date | null }>(
    `select c.assignee,case when c.waiting_since is null then (select max(m.created_at) from messages m
       where m.conversation_id=c.id and ${answers('m')} and m.state in ('queued','sending')) end leaving
     from conversations c where c.id=$1 for no key update of c skip locked`,
    [conversation],
  );
  if (!chats[0]) return false;
  const { rows } = await tx.query<{
    time_zone: string;
    escalation_policy: EscalationPolicy;
    waiting_since: Date;
    warned_at: Date | null;
  }>(
    `select w.time_zone,w.escalation_policy,e.waiting_since,e.warned_at
     from inbox_escalations e join workspaces w on w.id=e.workspace_id
     where (e.workspace_id,e.conversation_id)=($1,$2) and e.due_at <= $3
     for update of e skip locked`,
    [workspace, conversation, now],
  );
  const waiting = rows[0];
  if (!waiting) return false;
  const { hours, holidays, warningMinutes, escalationMinutes, reassign } = waiting.escalation_policy;
  const deadline = (minutes: number) =>
    workingMinuteDeadline(waiting.waiting_since.toISOString(), waiting.time_zone, hours, holidays, minutes);
  const lookAgain = (at: string) =>
    tx.query('update inbox_escalations set due_at=$2 where conversation_id=$1', [conversation, at]);
  const late = !!waiting.warned_at;
  const due = deadline(late ? escalationMinutes : warningMinutes);
  if (Date.parse(due) > clock.getTime()) {
    await lookAgain(due);
    return false;
  }
  const { assignee, leaving } = chats[0];
  const patience = leaving ? leaving.getTime() + leavingSeconds * 1000 : 0;
  if (patience > clock.getTime()) {
    await lookAgain(new Date(patience).toISOString());
    return false;
  }
  await tx.query(
    `update inbox_escalations set due_at=$2,warned_at=coalesce(warned_at,$3),
       escalated_at=case when $4::boolean then $3::timestamptz end where conversation_id=$1`,
    [conversation, late ? null : deadline(escalationMinutes), now, late],
  );
  if (!late) {
    await notify(tx, workspace, await inCharge(tx, conversation, [assignee]), 'reply-due', conversation);
    return true;
  }
  const people = await supervisors(tx, conversation);
  await tx.query(
    `update notifications set read_at=now()
     where conversation_id=$1 and kind='reply-due' and read_at is null and user_id=any($2::text[])`,
    [conversation, people],
  );
  await notify(tx, workspace, people, 'reply-overdue', conversation);
  if (reassign) await passOnLate(tx, workspace, conversation);
  return true;
}
