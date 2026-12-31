import { createHash } from 'node:crypto';
import type { Transaction } from '../db.ts';
import { inForce } from '../knowledge.ts';
import { holdBack, withoutTopics } from './mode.ts';
import { standardCases } from './test-cases.ts';

/**
 * The conversations that come with the product, as one word. When they change, nothing that was passed before says anything
 * about the new ones, so the change comes with a migration that ends those passes, as 176 did.
 */
export const standardSet = createHash('sha256')
  .update(JSON.stringify(standardCases))
  .digest('hex')
  .slice(0, 12);

/** What a run of the test conversations was made with. A pass says nothing about anything else. */
export type Versions = {
  /** Every profile that speaks, as its number and its version. */
  profile: string;
  /** The one that answers customers, from our own service or from a linked account. */
  model: string;
  /** The approved answers, links and pictures, the products, the customer fields and the topics. Prices are left out. */
  knowledge: string;
  /** The conversations that the business wrote itself. */
  cases: string;
  /** The conversations that came with the product. A run from before this was kept has none. */
  set?: string;
};
export type Changed = Exclude<keyof Versions, 'set'>;

/**
 * The operator's platform route for one feature, as SQL that reads the workspace's rows through row security.
 * Tests follow the feature they test, so callers pass the feature that answers (`agent_reply`, `check_reply`).
 */
export const platformRouteSql = (feature: string) => ({
  provider: `coalesce((select f.provider from workspace_ai_feature_routing f where f.feature=${feature}),
    (select r.provider from workspace_ai_routing r where r.provider is not null),
    (select d.default_provider from platform_ai_settings d where d.default_provider is not null))`,
  model: `coalesce((select f.model_id from workspace_ai_feature_routing f where f.feature=${feature}),
    (select r.model_id from workspace_ai_routing r where r.provider is not null),
    (select d.default_model_id from platform_ai_settings d where d.default_provider is not null))`,
  effort: `coalesce((select f.effort from workspace_ai_feature_routing f where f.feature=${feature}),
    (select r.effort from workspace_ai_routing r where r.provider is not null),
    (select d.default_effort from platform_ai_settings d where d.default_provider is not null))`,
});
/** Whether the operator's platform pool is in force for this workspace. */
export const platformInForceSql = `(exists (select 1 from workspace_ai_routing r where r.pool='platform')
  or (not exists (select 1 from workspace_ai_routing r where r.pool='own')
    and (${platformRouteSql("'agent_reply'").provider}) is not null))`;
/** The model behind a feature: the platform pool's route when it serves the workspace, else own linked account or provision. */
export const modelOf = (feature: string) => {
  const route = platformRouteSql(feature);
  return `coalesce(
    case when ${platformInForceSql} then
      (select nullif(concat_ws(' ', 'platform', x.provider, x.model, x.effort), '')
       from (select ${route.provider} provider, ${route.model} model, ${route.effort} effort) x
       where x.provider is not null) end,
    (select concat_ws(' ',f.source,f.model_id) from ai_feature_settings f
       where f.feature=${feature} and f.source<>'provision'),
    (select max(concat_ws(' ',s.provider,s.endpoint,s.model)) from ai_services s
      where s.purpose='text' and s.removed_at is null),'')`;
};

export const versionsNow = async (tx: Transaction): Promise<Versions> => ({
  ...(
    await tx.query<Omit<Versions, 'set'>>(
      `select (select coalesce(string_agg(coalesce(p.channel_id::text,'all')||' '||p.version,',' order by p.channel_id nulls first),'')
           from agent_profiles p where p.version is not null and p.retired_at is null) profile,
         ${modelOf("'agent_reply'")} model,
         md5(concat_ws('|',
           (select string_agg(a.id::text,',' order by a.id) from approved_answers a where ${inForce('a')}),
           (select string_agg(l.id::text,',' order by l.id) from approved_links l where ${inForce('l')}),
           (select string_agg(i.id::text,',' order by i.id) from media_assets i where ${inForce('i')}),
           (select string_agg(md5(concat_ws('|',p.id,p.name,p.inclusions,p.attributes,p.valid_for,p.link_en,p.link_ar)),',' order by p.id)
             from products p where p.active),
           (select string_agg(md5(concat_ws('|',f.id,f.label_en,f.label_ar,f.type,f.options)),',' order by f.id)
             from custom_fields f where f.archived_at is null),
           (select string_agg(md5(concat_ws('|',b.id,b.label_en,b.label_ar,b.options,b.matters,b.field_id,b.rule)),',' order by b.id)
             from product_attributes b where b.archived_at is null),
           (select string_agg(t.id||' '||t.changed_at,',' order by t.id) from agent_topics t where t.archived_at is null))) knowledge,
         (select coalesce(md5(string_agg(c.slot||c.content::text,',' order by c.slot)),'') from agent_test_cases c) cases`,
    )
  ).rows[0],
  set: standardSet,
});

export const changedSince = (then: Versions, now: Versions) =>
  (['profile', 'model', 'knowledge', 'cases'] as const).filter(
    (part) => then[part] !== now[part] || (part === 'cases' && then.set !== now.set),
  );
/** A test with other words of its own, or by another model, was a test of something else. */
const isOther = (changed: Changed[]) => changed.includes('profile') || changed.includes('model');
/** Why a run that began with `then` can no longer say anything, or null. */
export const overtakenBy = (then: Versions, now: Versions) =>
  then.set !== now.set ? 'setChanged' : isOther(changedSince(then, now)) ? 'agentChanged' : null;

/** One change at a time to what the agent may answer, so an approval and what takes it away never pass each other. */
export const holdTopics = (tx: Transaction, workspace: string) =>
  tx.query('select pg_advisory_xact_lock(hashtextextended($1,130131))', [workspace]);

/** What waits to leave may be about the topic that just lost its approval, and nobody can tell once it is written. */
export async function stopWithoutTopics(tx: Transaction) {
  await withoutTopics(tx);
  await holdBack(tx);
}

/** After another profile or another model every topic has to pass again, and the agent goes back to suggestions. */
export async function endPasses(tx: Transaction, workspace: string) {
  await holdTopics(tx, workspace);
  const { rows } = await tx.query<{ ended: number }>('select end_agent_passes() ended');
  if (rows[0].ended) await stopWithoutTopics(tx);
}
