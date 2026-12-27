import { z } from 'zod';
import { audit, requireLead } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { enqueue, type Job } from '../jobs.ts';
import { limit } from '../limits.ts';
import { publicOffers } from '../offers.ts';
import { topicsInUse } from './agent.ts';
import { featureRow, featureUsability } from './features.ts';
import { lasting, settingsOf } from './gateway.ts';
import { type CaseContent, caseContent, casesWith, type FilledCase, fillCases } from './test-cases.ts';
import type { Outcome } from './test-judge.ts';
import { play, type Stage, stageOf, verdictOf } from './test-play.ts';
import {
  type Changed,
  changedSince,
  holdTopics,
  overtakenBy,
  stopWithoutTopics,
  type Versions,
  versionsNow,
} from './versions.ts';

const slot = z.number().int().min(1).max(50);
export const testAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start') }).strict(),
  z.object({ action: z.literal('stop'), run: uuid }).strict(),
  z.object({ action: z.literal('judge'), run: uuid, slot, right: z.literal(true) }).strict(),
  z
    .object({
      ...{ action: z.literal('mark'), run: uuid, slot },
      /** A wrong price or link, a payment confirmed, something private, or going on where a person has to follow. */
      critical: z.boolean(),
      note: z.string().trim().min(1).max(300),
    })
    .strict(),
  z.object({ action: z.literal('case'), slot, content: caseContent }).strict(),
  z.object({ action: z.literal('reset'), slot }).strict(),
]);
type TestAction = z.infer<typeof testAction>;

type Missing = 'model' | 'profile' | 'topic' | 'product' | 'answer';
export type TestResult = {
  slot: number;
  play: Outcome[];
  faults: string[];
  topics: string[];
  verdict: 'right' | 'wrong' | null;
  critical: boolean;
  note: string | null;
  judgedBy: string | null;
};
export type TestRun = {
  id: string;
  by: string | null;
  startedAt: string;
  finishedAt: string | null;
  failure: string | null;
  passed: boolean | null;
  versions: Versions;
  played: number;
  right: number;
  wrong: number;
  critical: number;
  /** What the business has changed since. */
  changed: Changed[];
};
export type AgentTests = {
  mayEdit: boolean;
  /** What a run needs and the business does not have yet. */
  missing: Missing[];
  /** Whether nothing that was tested has changed since the last pass. */
  current: boolean;
  runs: TestRun[];
  /** The newest run, or the one that was asked for, with everything that was said. */
  shown: { id: string; cases: FilledCase[]; results: TestResult[] } | null;
  cases: ReturnType<typeof casesWith>;
  /** Topics of the agent that no conversation of the run on show was about. */
  untested: { id: string; nameEn: string; nameAr: string }[];
};

/** A run that nothing has worked on for this long is over. */
const abandoned = "interval '1 day'";
/** Few enough that a slow service cannot outlast the claim of the job, when a second worker would ask all of it again. */
const together = 4;

const ownCases = async (tx: Transaction) =>
  casesWith(
    (await tx.query<{ slot: number; content: CaseContent }>('select slot,content from agent_test_cases'))
      .rows,
  );
const answered = async (tx: Transaction) => (await topicsInUse(tx)).filter(({ route }) => route !== 'team');

async function missingFor(tx: Transaction): Promise<Missing[]> {
  const model = (await featureUsability(tx, await featureRow(tx, 'agent_test'))).usable;
  const { rows } = await tx.query<Record<Missing, boolean>>(
    `select true model,
       exists (select 1 from agent_profiles where channel_id is null and version is not null and retired_at is null) profile,
       exists (select 1 from agent_topics where route<>'team' and archived_at is null) topic,
       exists (select 1 from products where active) product,
       exists (select 1 from approved_answers where retired_at is null and valid_from<=now()
         and coalesce(valid_until,'infinity')>now()) answer`,
  );
  rows[0].model = model;
  return (Object.keys(rows[0]) as Missing[]).filter((part) => !rows[0][part]);
}

async function start(tx: Transaction, workspace: string, actor: string, stage: Stage) {
  const row = await featureRow(tx, 'agent_test');
  const state = await featureUsability(tx, row);
  if (!row.enabled) throw new ClientError(409, 'aiOff');
  if (state.reason === 'aiPaused') throw new ClientError(409, 'aiPaused');
  if (row.source === 'provision') {
    if (!(await settingsOf(tx))?.agreed_at) throw new ClientError(409, 'aiNotConnected');
  } else if (state.reason === 'aiNotConnected' || state.reason === 'aiKey') {
    throw new ClientError(409, state.reason);
  }
  if ((await missingFor(tx)).length) throw new ClientError(409, 'agentTestMissing');
  const items = stage.offers.offers.filter(({ blocked }) => !blocked);
  if (!items.length) throw new ClientError(409, 'agentTestMissing');
  await tx.query(
    `update agent_test_runs set finished_at=now(),failure='stopped' where finished_at is null and started_at<now()-${abandoned}`,
  );
  const { rows: open } = await tx.query('select 1 from agent_test_runs where finished_at is null');
  if (open.length) throw new ClientError(409, 'agentTestRuns');

  const { answers } = stage.knowledge.en;
  const cases = fillCases(await ownCases(tx), {
    items: items.map(({ product, name }) => ({ id: product, name })),
    questions: answers.map(({ title, language }) => ({ title, language: language ?? 'both' })),
    topics: await answered(tx),
    day: new Date(Date.parse(stage.today) + 3 * 86_400_000).toISOString().slice(0, 10),
  });
  const id = crypto.randomUUID();
  await tx.query(
    'insert into agent_test_runs (workspace_id,id,asked_by,versions,cases) values ($1,$2,$3,$4::jsonb,$5::jsonb)',
    [workspace, id, actor, JSON.stringify(await versionsNow(tx)), JSON.stringify(cases)],
  );
  await enqueue(tx, workspace, 'agent.test', id);
  await audit(tx, workspace, actor, 'agent.test.started', id);
}

type Row = { id: string; versions: Versions; cases: FilledCase[] };
const finish = (tx: Transaction, id: string, failure: string | null) =>
  tx.query('update agent_test_runs set finished_at=coalesce(finished_at,now()),failure=$2 where id=$1', [
    id,
    failure,
  ]);

/** Closes a run once its outcome is certain. What was tested must still be what the business has. */
async function settle(tx: Transaction, workspace: string, id: string, by: string) {
  await holdTopics(tx, workspace);
  const { rows } = await tx.query<{ versions: Versions }>(
    'select versions from agent_test_runs where id=$1 and passed is null and failure is null',
    [id],
  );
  if (!rows[0]) return;
  const overtaken = overtakenBy(rows[0].versions, await versionsNow(tx));
  if (overtaken) return finish(tx, id, overtaken);
  const { rows: settled } = await tx.query<{ passed: boolean | null }>(
    'select settle_agent_test($1) passed',
    [id],
  );
  const { passed } = settled[0];
  if (passed === null) return;
  // A topic that failed answers nobody from now on.
  await stopWithoutTopics(tx);
  await audit(tx, workspace, by, 'agent.test.settled', id, { after: { passed } });
}

/** Plays a few conversations at a time, so a restart loses little and the work of others gets its turn. */
export async function runTests({ workspace_id: workspace, subject: id }: Job) {
  const work = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<Row>(
      'select id,versions,cases from agent_test_runs where id=$1 and finished_at is null',
      [id],
    );
    if (!rows[0]) return null;
    const overtaken = overtakenBy(rows[0].versions, await versionsNow(tx));
    if (overtaken) {
      await finish(tx, id, overtaken);
      return null;
    }
    const { rows: done } = await tx.query<{ slot: number }>(
      'select slot from agent_test_results where run_id=$1',
      [id],
    );
    return rows[0].cases.filter((one) => !done.some(({ slot }) => slot === one.slot));
  });
  if (!work) return;
  const failed = (code: string) => scoped('', workspace, (tx) => finish(tx, id, code));
  const offers = await publicOffers('', workspace).catch((error) => {
    if (error instanceof ClientError) return error.code;
    throw error;
  });
  if (typeof offers === 'string') return void (await failed(offers));
  const stage = await scoped('', workspace, (tx) => stageOf(tx, offers));
  const now = work.slice(0, together);
  const played = await Promise.all(
    now.map(async (one) => {
      const first = await play(workspace, one, stage);
      // A service that was out of order for a moment is no fault of the agent.
      return { one, ...(first.faults.includes('service') ? await play(workspace, one, stage) : first) };
    }),
  ).catch((error) => {
    if (error instanceof ClientError && lasting.includes(error.code)) return error.code;
    throw error;
  });
  if (typeof played === 'string') return void (await failed(played));
  await scoped('', workspace, async (tx) => {
    await holdTopics(tx, workspace);
    const { rows: open } = await tx.query(
      'select 1 from agent_test_runs where id=$1 and finished_at is null for update',
      [id],
    );
    if (!open.length) return;
    const { rows } = await tx.query<{ id: string }>('select id from agent_topics');
    for (const { one, outcomes, faults, topics } of played) {
      const { verdict, critical } = verdictOf(one, faults);
      await tx.query(
        `insert into agent_test_results (workspace_id,run_id,slot,play,faults,topics,verdict,critical)
         values ($1,$2,$3,$4::jsonb,$5,$6,$7,$8) on conflict do nothing`,
        [
          ...[workspace, id, one.slot, JSON.stringify(outcomes), faults],
          ...[topics.filter((topic) => rows.some((known) => known.id === topic)), verdict, critical],
        ],
      );
    }
    if (work.length > now.length) return enqueue(tx, workspace, 'agent.test', id);
    await finish(tx, id, null);
    await settle(tx, workspace, id, 'system');
  });
}

async function judge(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: Extract<TestAction, { action: 'judge' | 'mark' }>,
) {
  const wrong = action.action === 'mark' ? action : null;
  const { rows } = await tx.query(
    `update agent_test_results x set verdict=$3,critical=$4,note=$5,judged_by=$6,judged_at=now()
     from agent_test_runs r where r.id=x.run_id and r.passed is null and r.failure is null and r.finished_at is not null
       and x.run_id=$1 and x.slot=$2 and x.faults='{}' returning x.slot`,
    [
      ...[action.run, action.slot, wrong ? 'wrong' : 'right'],
      ...[!!wrong?.critical, wrong?.note ?? null, actor],
    ],
  );
  if (!rows.length) throw new ClientError(409, 'agentTestOver');
  await audit(tx, workspace, actor, 'agent.test.judged', action.run, {
    after: { slot: action.slot, verdict: wrong ? 'wrong' : 'right' },
  });
  await settle(tx, workspace, action.run, actor);
}

async function change(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: TestAction,
  stage: Stage | null,
) {
  // Two people who press at once are answered one after the other.
  await holdTopics(tx, workspace);
  switch (action.action) {
    case 'start':
      return start(tx, workspace, actor, stage!);
    case 'stop': {
      const { rows } = await tx.query(
        "update agent_test_runs set finished_at=now(),failure='stopped' where id=$1 and finished_at is null returning id",
        [action.run],
      );
      if (rows.length) await audit(tx, workspace, actor, 'agent.test.stopped', action.run);
      return;
    }
    case 'judge':
    case 'mark':
      return judge(tx, workspace, actor, action);
    case 'case':
      await tx.query(
        `insert into agent_test_cases (workspace_id,slot,content,updated_by) values ($1,$2,$3::jsonb,$4)
         on conflict (workspace_id,slot) do update
           set content=excluded.content,updated_by=excluded.updated_by,updated_at=clock_timestamp()`,
        [workspace, action.slot, JSON.stringify(action.content), actor],
      );
      return audit(tx, workspace, actor, 'agent.test.case', workspace, { after: { slot: action.slot } });
    case 'reset':
      await tx.query('delete from agent_test_cases where slot=$1', [action.slot]);
      return audit(tx, workspace, actor, 'agent.test.reset', workspace, { after: { slot: action.slot } });
  }
}

const recent = 10;
async function read(tx: Transaction, asked?: string): Promise<Omit<AgentTests, 'mayEdit'>> {
  const now = await versionsNow(tx);
  const { rows } = await tx.query<Omit<TestRun, 'changed'>>(
    `select r.id,m.name "by",r.started_at "startedAt",r.finished_at "finishedAt",r.failure,r.passed,r.versions,x.*
     from agent_test_runs r left join memberships m on (m.workspace_id,m.user_id)=(r.workspace_id,r.asked_by)
       cross join lateral (select count(*)::int played,count(*) filter (where verdict='right')::int "right",
           count(*) filter (where verdict='wrong')::int wrong,count(*) filter (where critical)::int critical
         from agent_test_results s where (s.workspace_id,s.run_id)=(r.workspace_id,r.id)) x
     order by r.started_at desc,r.id limit ${recent}`,
  );
  const runs = rows.map((run) => ({ ...run, changed: changedSince(run.versions, now) }));
  const id = asked ?? runs[0]?.id;
  const { rows: kept } = await tx.query<{ cases: FilledCase[] }>(
    'select cases from agent_test_runs where id=$1',
    [id ?? null],
  );
  if (asked && !kept[0]) throw new ClientError(404, 'missing', { subject: asked });
  const { rows: results } = await tx.query<TestResult>(
    `select x.slot,x.play,x.faults,x.topics,x.verdict,x.critical,x.note,m.name "judgedBy" from agent_test_results x
       left join memberships m on (m.workspace_id,m.user_id)=(x.workspace_id,x.judged_by)
     where x.run_id=$1 order by x.slot`,
    [id ?? null],
  );
  const covered = new Set(results.flatMap(({ topics }) => topics));
  const over = runs.find((run) => run.id === id)?.finishedAt;
  return {
    missing: await missingFor(tx),
    current: runs.some(({ passed, changed }) => passed && !changed.length),
    runs,
    shown: id && kept[0] ? { id, cases: kept[0].cases, results } : null,
    cases: await ownCases(tx),
    untested: over
      ? (await answered(tx))
          .filter((topic) => !covered.has(topic.id))
          .map(({ id: topic, nameEn, nameAr }) => ({ id: topic, nameEn, nameAr }))
      : [],
  };
}

/** The test conversations with what came of them, after one change when there is one to make. */
export async function agentTests(actor: string, workspace: string, action?: TestAction, run?: string) {
  uuid.parse(workspace);
  if (run) uuid.parse(run);
  const allowed = async (tx: Transaction) => {
    const { mayEdit } = await requireLead(tx, workspace, actor);
    if (!mayEdit) throw new ClientError(403, 'denied');
  };
  let stage: Stage | null = null;
  if (action?.action === 'start') {
    await scoped(actor, workspace, allowed, 'agent.test');
    await limit('connection', actor);
    const offers = await publicOffers('', workspace);
    stage = await scoped('', workspace, (tx) => stageOf(tx, offers));
  }
  return scoped(
    actor,
    workspace,
    async (tx): Promise<AgentTests> => {
      const { mayEdit } = await requireLead(tx, workspace, actor);
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        await change(tx, workspace, actor, action, stage);
      }
      return { mayEdit, ...(await read(tx, run)) };
    },
    action ? `agent.test.${action.action}` : 'agent.tests',
  );
}
