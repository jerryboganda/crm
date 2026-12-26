import { asOwner } from './people';
import { scoped } from '../src/db';
import { versionsNow } from '../src/ai/versions';

/**
 * Leaves the topics of a business as a passed test would, for a spec that is about what comes after it. How a pass is
 * earned is what `agent-tests.spec.ts` covers.
 */
export async function passTopics(workspace: string, { where = 'true', approved = true, versions = {} } = {}) {
  const now = await scoped('', workspace, versionsNow);
  const run = crypto.randomUUID();
  const { rows } = await asOwner(
    "select user_id from memberships where workspace_id=$1 and role='owner' and revoked_at is null limit 1",
    [workspace],
  );
  const owner = (rows[0] as { user_id: string }).user_id;
  await asOwner(
    `insert into agent_test_runs (workspace_id,id,asked_by,versions,cases,finished_at,passed,settled_at)
     values ($1,$2,$3,$4::jsonb,'[]',clock_timestamp(),true,clock_timestamp())`,
    [workspace, run, owner, JSON.stringify({ ...now, ...versions })],
  );
  await asOwner(
    `update agent_topics set passed_at=now(),passed_run=$2,approved_at=case when $4::boolean then now() else approved_at end,
       approved_by=case when $4::boolean then $3 else approved_by end where workspace_id=$1 and ${where}`,
    [workspace, run, owner, approved],
  );
}
