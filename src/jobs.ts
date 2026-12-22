import { scoped, type Transaction } from './db.ts';

export type Job = {
  workspace_id: string;
  id: string;
  kind: string;
  subject: string;
  attempts: number;
};
export type Handler = (job: Job) => Promise<void>;

const attemptsAllowed = 8;
/** A crashed worker loses its claim after this long, and another one picks the job up. */
const claimSeconds = 300;

/** Thrown when trying again cannot help. The job stops at once and waits for a person. */
export class PermanentFailure extends Error {}

/** Joins the caller's transaction, so the job exists only if the change that needs it does. */
export async function enqueue(tx: Transaction, workspace: string, kind: string, subject: string, delay = 0) {
  await tx.query(
    `insert into jobs (workspace_id,kind,subject,run_at) values ($1,$2,$3,now()+make_interval(secs=>$4))
     on conflict (workspace_id,kind,subject) do update
       set run_at=excluded.run_at,attempts=0,failed_at=null,last_error=null,id=gen_random_uuid()`,
    [workspace, kind, subject, delay],
  );
}

const claim = (workspace: string, id: string) =>
  scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<Job>(
      `update jobs set attempts=attempts+1,run_at=now()+make_interval(secs=>$2)
       where id=(select id from jobs where id=$1 and run_at<=now() and failed_at is null for update skip locked)
       returning workspace_id,id,kind,subject,attempts`,
      [id, claimSeconds],
    );
    return rows[0];
  });

/** Every write names the attempt, so a worker that lost its claim cannot settle the job for the next one. */
async function settle(job: Job, error?: unknown) {
  const { workspace_id, id, attempts } = job;
  await scoped('', workspace_id, async (tx) => {
    if (error === undefined) {
      await tx.query('delete from jobs where id=$1 and attempts=$2', [id, attempts]);
      return;
    }
    const stop = error instanceof PermanentFailure || attempts >= attemptsAllowed;
    const wait = Math.min(3600, 5 * 3 ** (attempts - 1));
    await tx.query(
      `update jobs set last_error=$3,failed_at=case when $4::boolean then now() end,
         run_at=now()+make_interval(secs=>$5) where id=$1 and attempts=$2`,
      [id, attempts, (error instanceof Error ? error.message : 'unknown').slice(0, 200), stop, wait],
    );
  });
}

/** Only kinds with a handler are claimed, so an older worker leaves newer work alone during an upgrade. */
export async function runJobs(handlers: Record<string, Handler>, batch = 16) {
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string; id: string }>('select workspace_id,id from due_jobs($1,$2)', [
      Object.keys(handlers),
      batch,
    ]),
  );
  const results = await Promise.all(
    rows.map(async (due) => {
      const job = await claim(due.workspace_id, due.id);
      if (!job) return 0;
      try {
        await handlers[job.kind](job);
      } catch (error) {
        await settle(job, error);
        return 1;
      }
      await settle(job);
      return 1;
    }),
  );
  return results.reduce<number>((total, done) => total + done, 0);
}
