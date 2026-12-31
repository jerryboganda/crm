import { scoped, type Transaction } from './db.ts';

export type Job = {
  workspace_id: string;
  id: string;
  kind: string;
  subject: string;
  attempts: number;
};
export type Handler = (job: Job) => Promise<void>;

export const attemptsAllowed = 8;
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
  // PostgreSQL delivers this only when the enclosing transaction commits, waking the worker immediately.
  if (!delay) await tx.query("select pg_notify('crm_jobs', '')");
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

type Due = { workspace_id: string; id: string };
/** Only kinds with a handler are claimed, so an older worker leaves newer work alone during an upgrade. */
const dueJobs = async (kinds: string[], batch: number, engaged: string[] = [], most = batch) =>
  (
    await scoped('', '', (tx) =>
      tx.query<Due>('select workspace_id,id from due_jobs($1,$2,$3::uuid[],$4)', [
        kinds,
        batch,
        engaged,
        most,
      ]),
    )
  ).rows;

async function perform(handlers: Record<string, Handler>, due: Due) {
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
}

export async function runJobs(handlers: Record<string, Handler>, batch = 16) {
  const due = await dueJobs(Object.keys(handlers), batch);
  const results = await Promise.all(due.map((one) => perform(handlers, one)));
  return results.reduce<number>((total, done) => total + done, 0);
}

/**
 * Keeps up to `size` jobs going, and no more than `each` for one business. A slow job takes one place and holds up
 * nobody else, so a business with hundreds of jobs leaves room for one with a single message to send.
 */
export function jobPool(handlers: Record<string, Handler>, size = 16, each = 4) {
  const kinds = Object.keys(handlers);
  const running = new Map<string, string>();
  const share = (workspace: string) => [...running.values()].filter((home) => home === workspace).length;
  const work = new Set<Promise<void>>();
  let looking = false;
  let again = false;

  async function fill(): Promise<void> {
    if (looking) return void (again = true);
    looking = true;
    try {
      do {
        again = false;
        if (running.size >= size) break;
        const engaged = [...new Set(running.values())].filter((home) => share(home) >= each);
        for (const due of await dueJobs(kinds, size, engaged, each)) {
          if (running.size >= size || running.has(due.id) || share(due.workspace_id) >= each) continue;
          running.set(due.id, due.workspace_id);
          const one = perform(handlers, due)
            .then(
              (done) => done > 0,
              (error) => {
                console.error('A job was not settled', (error as { code?: string }).code ?? 'unknown');
                return false;
              },
            )
            .then((done) => {
              running.delete(due.id);
              work.delete(one);
              // A finished job frees a place at once. A failed look waits for the next round.
              if (done)
                void fill().catch(() => {
                  // The next round reports it.
                });
            });
          work.add(one);
        }
      } while (again);
    } finally {
      looking = false;
    }
  }
  return { fill, idle: () => Promise.all(work) };
}
