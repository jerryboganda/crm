import type { Pool } from 'pg';
import { pgTransaction } from './postgres.ts';

export async function deliverStaffReminders(pool: Pool) {
  const { rows } = await pool.query<{ workspace_id: string; task_id: string }>(
    'select workspace_id,task_id from due_staff_reminders()',
  );
  let delivered = 0;
  for (const { workspace_id, task_id } of rows) {
    delivered += await pgTransaction(pool, async (tx) => {
      await tx.query("select set_config('crm.workspace',$1,true),set_config('crm.actor','',true)", [
        workspace_id,
      ]);
      const scheduled = await tx.query(
        `select t.id from tasks t join reminder_jobs j
        on (j.workspace_id,j.task_id)=(t.workspace_id,t.id)
        where (t.workspace_id,t.id)=($1,$2) and t.status='scheduled' and t.due_at<=now()
        for update of t skip locked`,
        [workspace_id, task_id],
      );
      if (!scheduled.rows.length) return 0;
      const alert = await tx.query(
        `update tasks set notified_at=now()
        where (workspace_id,id)=($1,$2) and notified_at is null returning id`,
        [workspace_id, task_id],
      );
      await tx.query('delete from reminder_jobs where (workspace_id,task_id)=($1,$2)', [
        workspace_id,
        task_id,
      ]);
      return alert.rows.length;
    });
  }
  return delivered;
}
