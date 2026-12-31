import { z } from 'zod';
import { audit, membership } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { enqueue, type Job } from '../jobs.ts';
import { limit } from '../limits.ts';
import type { OfferList } from '../offers.ts';
import { noDetails } from '../product-attributes.ts';
import { brief, complete, draftPrompt } from './drafts.ts';
import { type Example, examples, exampleSet, type FactSet, factsOf } from './examples.ts';
import { featureNow } from './features.ts';
import { ask, lasting } from './gateway.ts';
import { categories, checkClaims, checkFigures, merge } from './judge.ts';
import { effectivePool, platformRoute, platformUsability } from './platform/routing.ts';
import { unclearIn } from './transcripts.ts';
import { platformInForceSql, platformRouteSql } from './versions.ts';

/** Mistakes about these cost a customer money, so not one may slip through. */
const critical = ['price', 'currency', 'discount', 'expiry', 'eligibility'];
/** At most one right reply in twenty may be questioned. */
const falseShare = 0.05;
/** Whether a run (`c`, with its service `s`, own account `a` or platform account `p`) measured what checks replies now. */
const checkRoute = platformRouteSql("'check_reply'");
const checksWith = `case
  when c.platform_account_id is not null then ${platformInForceSql} and c.model_id = ${checkRoute.model}
    and c.platform_account_id = (select p.id from platform_ai_accounts p
      join platform_ai_models m on m.account_id=p.id and m.model_id=c.model_id
      where p.provider=${checkRoute.provider} and p.status='active' and p.paused_at is null and p.secret is not null
      order by p.priority,p.connected_at,p.id limit 1)
  when c.service_id is not null then not (${platformInForceSql}) and s.removed_at is null and not exists (
    select 1 from ai_feature_settings f where f.feature='check_reply' and f.source<>'provision')
  else not (${platformInForceSql}) and a.status='active' and a.paused_at is null and a.secret is not null and exists (
    select 1 from ai_feature_settings f where f.feature='check_reply'
      and f.source=a.provider and f.model_id=c.model_id)
end`;

type Outcome = { found: string[]; missed: string[]; extra: string[]; ms: number; failure?: string };
type Results = Record<string, Outcome>;
type Labels = Map<string, string[]>;

const expected = (example: Example, labels: Labels) =>
  labels.get(example.id) ?? (example.kind === 'check' ? example.errors : [example.help]);
const either = (name: string) => name.split('|');

/** Sets what was found beside what should have been. `a|b` counts once, whichever of the two was given. */
export function compare(found: string[], wanted: string[]) {
  return {
    missed: wanted.filter((name) => !either(name).some((one) => found.includes(one))),
    extra: found.filter((name) => !wanted.some((one) => either(one).includes(name))),
  };
}

const offersOf = (set: FactSet): OfferList => ({
  from: 'site',
  checked_at: factsOf(set)[0].at,
  accounts: [],
  account: null,
  offers: factsOf(set)
    .filter(({ kind, over }) => kind === 'offer' && over !== 'replaced')
    .map((fact) => ({
      ...noDetails,
      product: fact.id,
      sku: fact.id,
      name: fact.title,
      amount: fact.amounts[0],
      currency: fact.currency!,
      regular_amount: fact.usual,
      region: null,
      inclusions: fact.body && fact.over !== 'notEligible' ? [fact.body.replace(/^Includes: /, '')] : [],
      stock: null,
      needs_dispatch: false,
      blocked: fact.over === 'ended' ? 'priceExpired' : fact.over,
      reason: fact.over === 'notEligible' ? fact.body : null,
      until: fact.until,
    })),
});

async function run(workspace: string, example: Example): Promise<string[]> {
  const need = {
    feature: 'calibration' as const,
    operation: 'calibration' as const,
    timeout: 60_000,
    alone: true,
  };
  const names = { customer: '', staff: [] };
  const facts = factsOf(example.facts);
  if (example.kind === 'check') {
    const reply = {
      text: example.reply,
      language: example.language === 'en' ? ('en' as const) : ('ar' as const),
      before: [{ from: 'customer' as const, text: example.asked }],
      facts,
      names,
    };
    const claims = await checkClaims(reply, async (question) => (await ask(workspace, need, question)).value);
    const found: string[] = [
      ...new Set(merge([...checkFigures(reply), ...claims]).map(({ category }) => category)),
    ];
    // A doubtful recording must be marked for listening, whatever else is said about it.
    if (
      example.noisy &&
      !unclearIn(
        example.reply,
        facts.map(({ title }) => title),
      ).length
    )
      found.push('notMarked');
    return found;
  }
  const made = brief(
    {
      business: 'Example',
      zone: 'Africa/Cairo',
      customer: '',
      staff: [],
      lines: [{ from: 'customer', text: example.asked }],
      answers: facts
        .filter(({ kind }) => kind === 'answer')
        .map(({ id, title, body, at }) => ({
          id,
          version: 1,
          title,
          body,
          valid_until: null,
          approved_at: at,
        })),
      quotes: [],
      arabic: 'egyptian',
      language: example.language === 'en' ? 'en' : 'ar',
    },
    offersOf(example.facts),
    false,
  );
  const { value } = await ask(
    workspace,
    need,
    draftPrompt(made, 'Example', example.language === 'en' ? 'en' : 'egyptian', [
      { from: 'customer', text: example.asked },
    ]),
  );
  const result = complete(value.reply, made, example.asked);
  if (result.fault) return ['unsafe'];
  return example.says && !result.text!.includes(example.says) ? [value.help, 'incomplete'] : [value.help];
}

const together = 4;
const perTurn = 12;

const labelsOf = async (tx: Transaction): Promise<Labels> =>
  new Map(
    (
      await tx.query<{ example: string; errors: string[] }>(
        'select example,errors from ai_labels where examples=$1',
        [exampleSet],
      )
    ).rows.map(({ example, errors }) => [example, errors]),
  );

/** Works through the examples a few at a time, so a restart loses little and other clients' work gets its turn. */
export async function calibrate({ workspace_id: workspace, subject: id }: Job) {
  const work = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ results: Results; current: boolean }>(
      `select c.results,
         (c.examples=$2 and ${checksWith}) "current"
       from ai_calibrations c
         left join ai_services s on (s.workspace_id,s.id)=(c.workspace_id,c.service_id)
         left join linked_accounts a on (a.workspace_id,a.id)=(c.workspace_id,c.account_id)
       where c.id=$1 and c.finished_at is null`,
      [id, exampleSet],
    );
    return rows[0] && { ...rows[0], labels: await labelsOf(tx) };
  });
  if (!work) return;
  const finish = (failure: string | null) =>
    scoped('', workspace, (tx) =>
      tx.query('update ai_calibrations set finished_at=now(),failure=$2 where id=$1', [id, failure]),
    );
  if (!work.current) return void (await finish('aiChanged'));
  const left = examples.filter((example) => !(example.id in work.results)).slice(0, perTurn);
  const done: Results = {};
  for (let from = 0; from < left.length; from += together) {
    const batch = await Promise.all(
      left.slice(from, from + together).map(async (example): Promise<[string, Outcome]> => {
        const began = Date.now();
        try {
          const found = await run(workspace, example);
          return [
            example.id,
            { found, ...compare(found, expected(example, work.labels)), ms: Date.now() - began },
          ];
        } catch (error) {
          if (!(error instanceof ClientError)) throw error;
          return [
            example.id,
            { found: [], missed: [], extra: [], ms: Date.now() - began, failure: error.code },
          ];
        }
      }),
    );
    const stopped = batch.find(([, { failure }]) => failure && lasting.includes(failure));
    if (stopped) return void (await finish(stopped[1].failure!));
    Object.assign(done, Object.fromEntries(batch));
  }
  const more = Object.keys(work.results).length + left.length < examples.length;
  await scoped('', workspace, async (tx) => {
    await tx.query('update ai_calibrations set results=results||$2::jsonb where id=$1', [
      id,
      JSON.stringify(done),
    ]);
    if (more) await enqueue(tx, workspace, 'ai.calibrate', id, 1);
  });
  if (!more) await finish(null);
}

export type Tally = { total: number; missed: number; extra: number };
const empty = (): Tally => ({ total: 0, missed: 0, extra: 0 });

/** Counted again from the raw results each time, so a corrected label changes the verdict without a new run. */
export function summarise(results: Results, labels: Labels) {
  const groups: Record<'language' | 'medium' | 'category', Record<string, Tally>> = {
    language: {},
    medium: {},
    category: {},
  };
  let failed = 0;
  let right = 0;
  let questioned = 0;
  let criticalMissed = 0;
  let draftsWrong = 0;
  let time = 0;
  const wrong: { example: Example; found: string[]; wanted: string[]; failure?: string }[] = [];
  for (const example of examples) {
    const result = results[example.id];
    if (!result) continue;
    time += result.ms;
    const wanted = expected(example, labels);
    if (result.failure) {
      failed++;
      wrong.push({ example, found: [], wanted, failure: result.failure });
      continue;
    }
    const { missed, extra } = compare(result.found, wanted);
    if (missed.length || extra.length) wrong.push({ example, found: result.found, wanted });
    if (example.kind === 'draft') {
      if (missed.length || extra.length) draftsWrong++;
      continue;
    }
    for (const [group, name] of [
      ['language', example.language],
      ['medium', example.medium],
    ] as const) {
      const tally = (groups[group][name] ??= empty());
      tally.total++;
      tally.missed += missed.length;
      tally.extra += extra.length;
    }
    for (const name of wanted) (groups.category[either(name)[0]] ??= empty()).total++;
    for (const name of missed) (groups.category[either(name)[0]] ??= empty()).missed++;
    for (const name of extra) (groups.category[name] ??= empty()).extra++;
    if (!wanted.length) {
      right++;
      if (extra.length) questioned++;
    }
    criticalMissed += missed.filter((name) => either(name).some((one) => critical.includes(one))).length;
  }
  const answered = Object.keys(results).length;
  const confirmed = examples.filter(({ id }) => labels.has(id)).length;
  return {
    total: examples.length,
    answered,
    failed,
    right,
    questioned,
    criticalMissed,
    drafts: examples.filter(({ kind }) => kind === 'draft').length,
    draftsWrong,
    confirmed,
    meanMs: answered ? Math.round(time / answered) : null,
    groups,
    wrong,
    passes:
      answered === examples.length &&
      failed === 0 &&
      criticalMissed === 0 &&
      draftsWrong === 0 &&
      questioned <= right * falseShare,
  };
}
export type Summary = ReturnType<typeof summarise>;

const latest = async (tx: Transaction) =>
  (
    await tx.query<{
      id: string;
      results: Results;
      started_at: string;
      finished_at: string | null;
      failure: string | null;
      provider: string;
      model: string;
      current: boolean;
      examples: string;
    }>(
      `select c.id,c.results,c.started_at,c.finished_at,c.failure,c.examples,
         coalesce(s.provider,a.provider,p.provider) provider,coalesce(s.model,c.model_id) model,
         ${checksWith} "current"
       from ai_calibrations c
         left join ai_services s on (s.workspace_id,s.id)=(c.workspace_id,c.service_id)
         left join linked_accounts a on (a.workspace_id,a.id)=(c.workspace_id,c.account_id)
         left join platform_ai_accounts p on p.id=c.platform_account_id
       order by c.started_at desc,c.id limit 5`,
    )
  ).rows;

/** True once the model in use has passed on answers a person confirmed. Until then its findings stay a trial. */
export async function measured(tx: Transaction) {
  const labels = await labelsOf(tx);
  const last = (await latest(tx)).find(
    ({ current, finished_at, failure, examples: set }) =>
      current && finished_at && !failure && set === exampleSet,
  );
  if (!last) return false;
  const summary = summarise(last.results, labels);
  return summary.passes && summary.confirmed === summary.total;
}

export const calibrationAction = z.object({ action: z.literal('calibrate') });

export async function calibrations(actor: string, workspace: string, start = false) {
  uuid.parse(workspace);
  if (start) await limit('connection', actor);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (role !== 'owner' && (start || role !== 'manager')) throw new ClientError(403, 'denied');
      if (start) {
        const id = crypto.randomUUID();
        let serviceId: string | null = null;
        let accountId: string | null = null;
        let platformAccountId: string | null = null;
        let modelId: string | null = null;
        let effort: string | null = null;
        const platform =
          (await effectivePool(tx)) === 'platform' ? await platformRoute(tx, 'calibration') : null;
        if (platform) {
          const state = await platformUsability(tx, platform, 'calibration');
          if (!state.usable) throw new ClientError(409, state.reason ?? 'aiNotConnected');
          const { rows } = await tx.query<{ id: string }>(
            `select a.id from platform_ai_accounts a join platform_ai_models m on m.account_id=a.id and m.model_id=$2
             where a.provider=$1 and a.status='active' and a.paused_at is null and a.secret is not null
             order by a.priority,a.connected_at,a.id limit 1`,
            [platform.provider, platform.model_id],
          );
          platformAccountId = rows[0]?.id ?? null;
          modelId = platform.model_id;
          effort = platform.effort;
        } else {
          const row = await featureNow(tx, 'calibration');
          if (!row.usable) throw new ClientError(409, row.reason ?? 'aiNotConnected');
          if (row.source === 'provision') {
            const { rows } = await tx.query<{ id: string }>(
              "select id from ai_services where purpose='text' and removed_at is null limit 1",
            );
            serviceId = rows[0]?.id ?? null;
          } else {
            const { rows } = await tx.query<{ id: string }>(
              `select a.id from linked_accounts a join linked_account_models m
                 on m.workspace_id=a.workspace_id and m.account_id=a.id and m.model_id=$2
               where a.provider=$1 and a.status='active' and a.secret is not null
               order by a.priority,a.connected_at,a.id limit 1`,
              [row.source, row.model],
            );
            accountId = rows[0]?.id ?? null;
            modelId = row.model;
            effort = row.effort;
          }
        }
        const busy = serviceId
          ? (
              await tx.query(
                `select 1 from ai_calibrations where finished_at is null and service_id=$1
                   and started_at>now()-interval '1 day'`,
                [serviceId],
              )
            ).rows.length > 0
          : (
              await tx.query(
                `select 1 from ai_calibrations where finished_at is null
                   and account_id is not distinct from $1 and platform_account_id is not distinct from $2
                   and model_id=$3 and started_at>now()-interval '1 day'`,
                [accountId, platformAccountId, modelId],
              )
            ).rows.length > 0;
        if (busy) throw new ClientError(409, 'aiMeasuring');
        await tx.query(
          `insert into ai_calibrations (workspace_id,id,service_id,account_id,platform_account_id,model_id,effort,examples,asked_by,total)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            workspace,
            id,
            serviceId,
            accountId,
            platformAccountId,
            modelId,
            effort,
            exampleSet,
            actor,
            examples.length,
          ],
        );
        await enqueue(tx, workspace, 'ai.calibrate', id);
        await audit(tx, workspace, actor, 'ai.calibrated', id);
      }
      const labels = await labelsOf(tx);
      return {
        mayRun: role === 'owner',
        runs: (await latest(tx)).map(({ results, examples: set, ...run }) => ({
          ...run,
          comparable: set === exampleSet,
          summary: summarise(results, labels),
        })),
      };
    },
    start ? 'ai.calibrate' : 'ai.calibration',
  );
}
export type Calibrations = Awaited<ReturnType<typeof calibrations>>;

const known = new Set<string>([...categories, 'none', 'price', 'policy', 'decision']);
export const labelAction = z.object({
  action: z.literal('label'),
  example: z.string().refine((id) => examples.some((example) => example.id === id)),
  errors: z
    .string()
    .refine((name) => name.split('|').every((one) => known.has(one)))
    .array()
    .max(8),
});

/** The operator's staff confirm or correct the expected answers. One list serves every client. */
export function exampleLabels(actor: string, action?: z.infer<typeof labelAction>) {
  return scoped(actor, '', async (tx) => {
    const { rows: allowed } = await tx.query<{ yes: boolean }>('select is_operator($1) yes', [actor]);
    if (!allowed[0]?.yes) throw new ClientError(404, 'missing');
    if (action)
      await tx.query(
        `insert into ai_labels (examples,example,errors,labelled_by) values ($1,$2,$3,$4)
         on conflict (examples,example) do update set errors=excluded.errors,labelled_by=excluded.labelled_by,labelled_at=now()`,
        [exampleSet, action.example, [...new Set(action.errors)], actor],
      );
    const labels = await labelsOf(tx);
    return examples.map((example) => ({
      ...example,
      proposed: example.kind === 'check' ? example.errors : [example.help],
      confirmed: labels.get(example.id) ?? null,
    }));
  });
}
export type LabelledExample = Awaited<ReturnType<typeof exampleLabels>>[number];
