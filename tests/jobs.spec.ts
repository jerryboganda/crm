import { expect, test } from '@playwright/test';
import { person, takesTurns } from './people';
import { scoped } from '../src/db';
import { enqueue, PermanentFailure, runJobs, type Job } from '../src/jobs';

takesTurns(test);

async function workspace() {
  const id = crypto.randomUUID();
  const { id: user } = await person('Job owner');
  await scoped(user, id, (tx) =>
    tx.query("insert into workspaces (id,name,locale,currency) values ($1,'Jobs','en','GBP')", [id]),
  );
  return id;
}
const pending = (id: string) =>
  scoped(
    '',
    id,
    async (tx) =>
      (
        await tx.query<{ subject: string; attempts: number; failed_at: Date | null; last_error: string }>(
          'select subject,attempts,failed_at,last_error from jobs order by subject',
        )
      ).rows,
  );
const makeDue = (id: string) =>
  scoped('', id, (tx) => tx.query('update jobs set run_at=now() where failed_at is null'));

test('S1.06 · jobs stay inside their workspace, share turns and disappear with a rolled back change', async () => {
  const kind = `test.${crypto.randomUUID()}`;
  const [busy, quiet] = [await workspace(), await workspace()];
  await scoped('', busy, async (tx) => {
    for (let count = 0; count < 5; count++) await enqueue(tx, busy, kind, `busy-${count}`);
    await enqueue(tx, busy, kind, 'busy-0');
  });
  await scoped('', quiet, (tx) => enqueue(tx, quiet, kind, 'quiet'));
  await expect(
    scoped('', quiet, async (tx) => {
      await enqueue(tx, quiet, kind, 'never');
      throw new Error('undo');
    }),
  ).rejects.toThrow('undo');
  await expect(scoped('', quiet, (tx) => enqueue(tx, busy, kind, 'stolen'))).rejects.toThrow();
  expect((await pending(quiet)).map(({ subject }) => subject)).toEqual(['quiet']);
  expect(await pending(busy)).toHaveLength(5);

  const seen: Job[] = [];
  const record = async (job: Job) => void seen.push(job);
  expect(await runJobs({ [`${kind}.other`]: record })).toBe(0);
  expect(await runJobs({ [kind]: record }, 2)).toBe(2);
  expect(new Set(seen.map(({ workspace_id }) => workspace_id))).toEqual(new Set([busy, quiet]));
  const rest = await Promise.all([runJobs({ [kind]: record }), runJobs({ [kind]: record })]);
  expect(rest[0] + rest[1]).toBe(4);
  expect(new Set(seen.map(({ subject }) => subject)).size).toBe(6);
  expect(await pending(busy)).toEqual([]);
});

test('S1.02 · a failing job waits, retries, then stops where an operator can see it', async () => {
  const kind = `test.${crypto.randomUUID()}`;
  const id = await workspace();
  await scoped('', id, (tx) => enqueue(tx, id, kind, 'flaky'));
  let tries = 0;
  const flaky = async () => {
    tries++;
    throw new Error('Provider is down');
  };
  await runJobs({ [kind]: flaky });
  expect(await runJobs({ [kind]: flaky })).toBe(0);
  expect(await pending(id)).toMatchObject([{ attempts: 1, failed_at: null, last_error: 'Provider is down' }]);
  for (let round = 0; round < 10; round++) {
    await makeDue(id);
    await runJobs({ [kind]: flaky });
  }
  expect(tries).toBe(8);
  expect((await pending(id))[0].failed_at).toBeTruthy();

  await scoped('', id, (tx) => enqueue(tx, id, kind, 'flaky'));
  await runJobs({ [kind]: async () => {} });
  expect(await pending(id)).toEqual([]);

  await scoped('', id, (tx) => enqueue(tx, id, kind, 'refused'));
  await runJobs({
    [kind]: async () => {
      throw new PermanentFailure('Wrong key');
    },
  });
  expect((await pending(id))[0]).toMatchObject({ attempts: 1, last_error: 'Wrong key' });
});

test('S1.02 · work requested again while a job runs is not lost', async () => {
  const kind = `test.${crypto.randomUUID()}`;
  const id = await workspace();
  await scoped('', id, (tx) => enqueue(tx, id, kind, 'again'));
  let runs = 0;
  const handler = async () => {
    if (++runs === 1) await scoped('', id, (tx) => enqueue(tx, id, kind, 'again'));
  };
  await runJobs({ [kind]: handler });
  expect(await pending(id)).toHaveLength(1);
  await runJobs({ [kind]: handler });
  expect(runs).toBe(2);
  expect(await pending(id)).toEqual([]);
});
