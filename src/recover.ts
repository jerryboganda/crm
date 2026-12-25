import type { Transaction } from './migrations.ts';
import { objectStore } from './object-store.ts';

const folder = 'erasures/';

/** Kept with the files, so a database that goes back in time still learns who asked to be removed. */
export async function noteErasure(workspace: string, subject: string) {
  const key = `${folder}${workspace}/${subject}`;
  await objectStore().remove(key);
  await objectStore().put(key, Buffer.from('{}'), 'application/json');
}

export const erasuresNoted = async () =>
  (await objectStore().list(folder)).map((key) => {
    const [workspace, subject] = key.slice(folder.length).split('/');
    return { workspace, subject };
  });

export type Recovered = { erased: number; replies: number; stopped: number; held: number };

/**
 * Settles a database that was put back from a dump, before any worker starts. What happened after the dump is
 * unknown here, so nothing that may already have reached a customer goes out again. Runs as the database owner.
 */
export async function settleRestored(
  tx: Transaction,
  erasures: Awaited<ReturnType<typeof erasuresNoted>>,
): Promise<Recovered> {
  const { rows: beats } = await tx.query(
    "select 1 from worker_beats where name='main' and beat_at>now()-interval '1 minute' limit 1",
  );
  if (beats.length) throw new Error('Stop every worker first');
  const count = async (sql: string, args: unknown[] = []) => (await tx.query(sql, args)).rows.length;

  // Someone whose access ended after the dump may still hold a session that the dump knows as valid.
  await tx.exec('delete from "session"');
  // The same goes for a phone. Each person turns theirs on again.
  await tx.exec('delete from push_devices');
  let erased = 0;
  for (const { workspace, subject } of erasures) {
    const whole = workspace === subject;
    if (whole)
      await tx.query(
        `insert into workspace_closures (workspace_id,requested_by,requested_at,erase_at)
         select id,'system',now()-interval '1 second',now() from workspaces where id=$1
         on conflict (workspace_id) do update set requested_at=least(workspace_closures.requested_at,excluded.requested_at),
           erase_at=excluded.erase_at`,
        [workspace],
      );
    erased += await count(
      `insert into jobs (workspace_id,kind,subject)
       select w.id,$2::text,$3::text from workspaces w where w.id=$1 and ($2::text='workspace.erase'
         or exists (select 1 from contacts c where c.workspace_id=w.id and c.id::text=$3::text and c.erased_at is null))
       on conflict (workspace_id,kind,subject) do update set run_at=now(),attempts=0,failed_at=null,last_error=null
       returning 1`,
      [workspace, whole ? 'workspace.erase' : 'customer.forget', subject],
    );
  }
  // An earlier try makes the worker look on the message server before it sends.
  const replies = await count(
    `update messages set state=case when automated then 'unsure' else 'sending' end,
       attempted_at=coalesce(attempted_at,created_at) where state in ('queued','sending') returning 1`,
  );
  const stopped = await count(
    `update outreach set state='stopped',reason='restored',settled_at=now()
     where state='scheduled' and due_at<=now() returning 1`,
  );
  await count(
    `update broadcasts set stopped_at=now() where approved_at is not null and planned_at is null and stopped_at is null
       and greatest(due_at,approved_at)<=now() returning 1`,
  );
  const held = await count(
    `insert into service_pauses (workspace_id,target,reason,paused_by)
     select id,'followups',case locale when 'ar' then 'نراجع السجلات بعد استعادتها من نسخة احتياطية.'
       else 'We are checking the records after bringing them back from a backup.' end,'system' from workspaces w
     where not exists (select 1 from workspace_closures c where c.workspace_id=w.id)
     on conflict (workspace_id,target) do nothing returning 1`,
  );
  return { erased, replies, stopped, held };
}
