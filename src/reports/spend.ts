import { createHash } from 'node:crypto';
import { z } from 'zod';
import { audit, inScope, leadsAll, membership } from '../access.ts';
import { controls, readTable, unsafeCell, type TableIssue } from '../csv.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { limit } from '../limits.ts';
import { currencyDigits, minorUnits } from '../money.ts';
import { requireReader } from './filters.ts';

const required = ['source', 'campaign', 'date', 'amount'] as const;
/** What the platform says it achieved. A file with costs alone leaves out all three. */
const results = ['conversations', 'purchases', 'purchase_value'] as const;
/** Without these four a cost belongs to the whole campaign. */
const parts = ['adset', 'adset_id', 'ad', 'ad_id'] as const;
const optional = ['currency', 'id', ...parts, ...results] as const;
export type SpendField = (typeof required)[number] | (typeof optional)[number];
export const spendRows = 2000;
const maximumBytes = 393_216;

const column = z.string().min(1).max(140);
const input = {
  csv: z.string().min(1).max(maximumBytes),
  mapping: z
    .object({
      source: column,
      campaign: column,
      date: column,
      amount: column,
      currency: column.optional(),
      id: column.optional(),
      conversations: column.optional(),
      purchases: column.optional(),
      purchase_value: column.optional(),
      adset: column.optional(),
      adset_id: column.optional(),
      ad: column.optional(),
      ad_id: column.optional(),
    })
    .strict()
    .optional(),
};
const day = z.iso.date().refine((value) => value >= '2000-01-01');
/** The days that the file speaks for. A campaign without a row on one of them cost nothing that day. */
const covers = z
  .object({ from: day, through: day })
  .strict()
  .refine(
    ({ from, through }) => from <= through && Date.parse(through) - Date.parse(from) < 732 * 86_400_000,
  );
export const spendAction = z.discriminatedUnion('action', [
  z.object({ ...input, action: z.literal('preview'), covers: covers.optional() }).strict(),
  z
    .object({
      ...input,
      action: z.literal('commit'),
      revision: z.string().regex(/^[a-f0-9]{64}$/),
      covers: covers.optional(),
    })
    .strict(),
  z.object({ action: z.literal('link'), campaign: uuid, key: z.string().trim().min(1).max(200) }).strict(),
  z.object({ action: z.literal('unlink'), campaign: uuid, key: z.string().trim().min(1).max(200) }).strict(),
]);

export type SpendIssue = {
  record?: number;
  field?: SpendField;
  code: TableIssue<SpendField>['code'] | 'formula' | 'value' | 'duplicate' | 'levels';
};
export type SpendRow = {
  source: string;
  campaign: string;
  id: string | null;
  date: string;
  currency: string;
  amount: number;
  /** Null where the file says nothing, and then what is stored already stays. */
  conversations: number | null;
  purchases: number | null;
  purchase_value: number | null;
  /** The ad set and the advert that the cost is for, by name and id as far as the file has them. */
  adset: string | null;
  adset_id: string | null;
  ad: string | null;
  ad_id: string | null;
  change: 'add' | 'update' | 'unchanged';
};
export type SpendPreview = {
  status: 'invalid' | 'ready';
  columns: string[];
  mapping?: Partial<Record<SpendField, string>>;
  issues: SpendIssue[];
  currency: string;
  /** The first rows, for a person to look over. The counts cover every row. */
  rows: SpendRow[];
  counts: Record<SpendRow['change'], number>;
  totals: { currency: string; amount: number }[];
  /** The days that count as known after the import. */
  covers?: { from: string; through: string };
  /** Rows for days that a connected account reports. They are kept, and the account's figures count. */
  connected: number;
  /** Costs from an earlier file at another level, which this file replaces so that nothing counts twice. */
  replaced: number;
  revision?: string;
};

const known: Record<string, string> = {
  fb: 'meta',
  facebook: 'meta',
  ig: 'meta',
  instagram: 'meta',
  meta: 'meta',
  'meta ads': 'meta',
  'facebook ads': 'meta',
  'instagram ads': 'meta',
  google: 'google',
  adwords: 'google',
  'google ads': 'google',
  tiktok: 'tiktok',
  'tiktok ads': 'tiktok',
};

export const familyOf = (source: string) => known[source.toLowerCase()] ?? source.toLowerCase();

type Parsed = Omit<SpendRow, 'change'>;
const levelOf = (row: { adset: unknown; adset_id: unknown; ad: unknown; ad_id: unknown }) =>
  row.ad || row.ad_id ? 'ad' : row.adset || row.adset_id ? 'set' : 'campaign';
type Achieved = Pick<Parsed, (typeof results)[number]>;

function spendTable(csv: string, mapping: Partial<Record<SpendField, string>> | undefined, home: string) {
  const table = readTable<SpendField>(csv, { required, optional, limit: spendRows, mapping });
  const issues: SpendIssue[] = [...table.issues];
  const rows: Parsed[] = [];
  const seen = new Set<string>();
  const levels = new Map<string, string>();
  for (const { record, cells } of table.rows) {
    const wrong = (field: SpendField, code: SpendIssue['code'] = 'value') =>
      issues.push({ record, field, code });
    const [source = '', campaign = '', date = '', amountText = ''] = required.map((field) => cells[field]);
    const id = cells.id || null;
    for (const [field, value, longest] of [
      ['source', source, 60],
      ['campaign', campaign, 200],
      ['id', id ?? '-', 200],
    ] as const) {
      if (field === 'id' && !id) continue;
      if (!value || value.length > longest || controls.test(value)) wrong(field);
      else if (unsafeCell(value)) wrong(field, 'formula');
    }
    const named = Object.fromEntries(parts.map((field) => [field, cells[field] || null])) as Record<
      (typeof parts)[number],
      string | null
    >;
    for (const field of parts) {
      const value = named[field];
      if (!value) continue;
      if (value.length > 200 || controls.test(value)) wrong(field);
      else if (unsafeCell(value)) wrong(field, 'formula');
    }
    if (!z.iso.date().safeParse(date).success || date < '2000-01-01') wrong('date');
    const currency = (cells.currency || home).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency) || !Intl.supportedValuesOf('currency').includes(currency)) {
      wrong('currency');
      continue;
    }
    // A day without spend is written as zero, which the price reader refuses.
    const amount = /^0+(\.0*)?$/.test(amountText) ? 0 : minorUnits(amountText, currencyDigits(currency));
    if (amount === undefined) {
      wrong('amount');
      continue;
    }
    const achieved = { conversations: null, purchases: null, purchase_value: null } as Achieved;
    for (const field of results) {
      const text = cells[field];
      if (!text) continue;
      const value =
        field === 'purchase_value'
          ? /^0+(\.0*)?$/.test(text)
            ? 0
            : minorUnits(text, currencyDigits(currency))
          : (field === 'purchases' ? /^\d{1,9}(\.\d{1,2})?$/ : /^\d{1,9}$/).test(text)
            ? Number(text)
            : undefined;
      if (value === undefined) wrong(field);
      else achieved[field] = value;
    }
    const family = familyOf(source);
    const whole = JSON.stringify([family, campaign.toLowerCase(), date, currency]);
    const same = JSON.stringify([
      whole,
      (named.adset_id ?? named.adset)?.toLowerCase(),
      (named.ad_id ?? named.ad)?.toLowerCase(),
    ]);
    if (seen.has(same)) wrong('campaign', 'duplicate');
    seen.add(same);
    // A row for the campaign beside rows for its adverts would count the same money twice.
    const level = levelOf(named);
    if ((levels.get(whole) ?? level) !== level) wrong('campaign', 'levels');
    levels.set(whole, level);
    rows.push({ source: family, campaign, id, date, currency, amount, ...achieved, ...named });
  }
  return { ...table, issues: issues.slice(0, 100), rows };
}

async function requireBudget(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (!leadsAll(member)) throw new ClientError(403, 'denied');
  return member;
}

/** The campaign a row belongs to: the one that owns its id, else the one that owns its name, else a new one. */
export async function campaignFor(
  tx: Transaction,
  workspace: string,
  { source, campaign, id }: Pick<Parsed, 'source' | 'campaign' | 'id'>,
) {
  const { rows } = await tx.query<{ campaign_id: string }>(
    `select campaign_id from campaign_keys where family=$1 and key in (lower($2::text),lower($3::text))
     order by key=lower($2::text) desc nulls last limit 1`,
    [source, id, campaign],
  );
  let found = rows[0]?.campaign_id;
  if (!found) {
    const { rows: made } = await tx.query<{ id: string }>(
      `with made as (insert into campaigns (workspace_id,family,name) values ($1,$2,$3) on conflict do nothing returning id)
       select id from made union all select id from campaigns where family=$2 and lower(name)=lower($3) limit 1`,
      [workspace, source, campaign],
    );
    found = made[0].id;
  }
  for (const [key, proof] of [
    [id, 'id'],
    [campaign, 'name'],
  ])
    if (key)
      await tx.query(
        `insert into campaign_keys (workspace_id,family,key,campaign_id,proof) values ($1,$2,lower($3::text),$4,$5)
         on conflict do nothing`,
        [workspace, source, key, found, proof],
      );
  return found;
}

export type Unit = {
  id: string;
  campaign_id: string;
  level: 'set' | 'ad';
  parent_id: string | null;
  family: string;
  ref: string | null;
  name: string;
};
type Part = Pick<Unit, 'campaign_id' | 'level' | 'parent_id' | 'family'> & {
  ref: string | null;
  name: string;
};

/** The ad sets and adverts that are known already, and the way to one of them. The id decides, else the name. */
export function unitList(units: Unit[]) {
  const byRef = new Map<string, Unit>();
  const byName = new Map<string, Unit>();
  const named = (part: Omit<Part, 'ref'>) =>
    JSON.stringify([part.campaign_id, part.level, part.parent_id, part.name.toLowerCase()]);
  const add = (unit: Unit) => {
    if (unit.ref) byRef.set(JSON.stringify([unit.family, unit.level, unit.ref]), unit);
    if (!byName.has(named(unit))) byName.set(named(unit), unit);
  };
  units.forEach(add);
  const find = (part: Part) => {
    const ref = part.ref?.toLowerCase();
    const sure = ref && byRef.get(JSON.stringify([part.family, part.level, ref]));
    if (sure) return sure;
    const alike = byName.get(named(part));
    // Two ids under one name are two adverts.
    return alike && !(ref && alike.ref) ? alike : undefined;
  };
  return { add, find };
}

/** The ad set or advert of a cost, made on first sight. Its id leads to the campaign from then on, as in a link. */
export async function unitFor(
  tx: Transaction,
  workspace: string,
  part: Part,
  known: ReturnType<typeof unitList>,
) {
  const ref = part.ref?.toLowerCase() ?? null;
  let unit = known.find(part);
  const parent = part.parent_id ?? unit?.parent_id ?? null;
  // A file may call an advert by its id alone, which says less than the name that is here.
  const name = part.name === part.ref && unit ? unit.name : part.name;
  if (
    !unit ||
    unit.name !== name ||
    unit.parent_id !== parent ||
    unit.campaign_id !== part.campaign_id ||
    (ref && unit.ref !== ref)
  ) {
    const { rows } = await tx.query<Unit>(
      `insert into ad_units (workspace_id,id,campaign_id,level,parent_id,family,ref,name)
       values ($1,coalesce($2::uuid,gen_random_uuid()),$3,$4,$5,$6,$7,$8)
       on conflict (workspace_id,id) do update set campaign_id=excluded.campaign_id,parent_id=excluded.parent_id,
         ref=coalesce(excluded.ref,ad_units.ref),name=excluded.name
       returning id,campaign_id,level,parent_id,family,ref,name`,
      [workspace, unit?.id ?? null, part.campaign_id, part.level, parent, part.family, ref, name],
    );
    unit = rows[0];
    known.add(unit);
    if (ref)
      await tx.query(
        `insert into campaign_keys (workspace_id,family,key,campaign_id,proof) values ($1,$2,$3,$4,'id')
         on conflict (workspace_id,family,key) do update set campaign_id=excluded.campaign_id where campaign_keys.proof='id'`,
        [workspace, part.family, ref, part.campaign_id],
      );
  }
  return unit.id;
}

/** The ad set and the advert in one row of a file, as something to look for. */
const partsOf = (row: Parsed, campaign: string) => {
  const about = { campaign_id: campaign, family: row.source };
  const [set, ad] = [row.adset ?? row.adset_id, row.ad ?? row.ad_id];
  return {
    set: set ? { ...about, level: 'set' as const, parent_id: null, ref: row.adset_id, name: set } : undefined,
    ad: ad ? { ...about, level: 'ad' as const, parent_id: null, ref: row.ad_id, name: ad } : undefined,
  };
};

export async function actSpend(actor: string, workspace: string, action: z.infer<typeof spendAction>) {
  uuid.parse(workspace);
  if (action.action === 'preview' || action.action === 'commit') await limit('import', actor);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { currency, time_zone: zone } = await requireBudget(tx, workspace, actor);
      if (action.action === 'link' || action.action === 'unlink') {
        const { rows } = await tx.query<{ family: string }>('select family from campaigns where id=$1', [
          action.campaign,
        ]);
        if (!rows[0]) throw new ClientError(404, 'missing');
        const { rows: changed } =
          action.action === 'link'
            ? await tx.query(
                `insert into campaign_keys (workspace_id,family,key,campaign_id,proof,added_by) values ($1,$2,lower($3::text),$4,'person',$5)
                 on conflict (workspace_id,family,key) do update set campaign_id=excluded.campaign_id,proof='person',added_by=excluded.added_by
                 returning key`,
                [workspace, rows[0].family, action.key, action.campaign, actor],
              )
            : await tx.query(
                "delete from campaign_keys where campaign_id=$1 and key=lower($2::text) and proof='person' returning key",
                [action.campaign, action.key],
              );
        if (!changed.length) throw new ClientError(404, 'missing');
        await audit(tx, workspace, actor, `campaign.${action.action}`, action.campaign);
        return { id: action.campaign };
      }

      // Two people importing at once would both read the same sheet as new.
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 28001))', [workspace]);
      const table = spendTable(action.csv, action.mapping, currency);
      const { rows: stored } = await tx.query<{
        family: string;
        campaign_id: string;
        key: string;
      }>('select family,campaign_id,key from campaign_keys order by family,key');
      const keys = new Map(stored.map((row) => [`${row.family}\n${row.key}`, row.campaign_id]));
      const dates = table.rows.filter(() => !table.issues.length).map(({ date }) => date);
      const { rows: spent } = await tx.query<{
        campaign_id: string;
        day: string;
        currency: string;
        adset_id: string | null;
        ad_id: string | null;
        amount: string;
        conversations: string | null;
        purchases: string | null;
        purchase_value: string | null;
      }>(
        `select campaign_id,day::text,currency,adset_id,ad_id,amount::text,conversations::text,purchases::text,purchase_value::text
         from ad_spend where account_id is null and day=any($1::date[]) order by campaign_id,day,currency,adset_id,ad_id`,
        [[...new Set(dates)]],
      );
      const ownerOf = (row: Parsed) =>
        (row.id && keys.get(`${row.source}\n${row.id.toLowerCase()}`)) ||
        keys.get(`${row.source}\n${row.campaign.toLowerCase()}`);
      const detailed = table.rows.some((row) => levelOf(row) !== 'campaign');
      const { rows: units } = detailed
        ? await tx.query<Unit>(
            `select id,campaign_id,level,parent_id,family,ref,name from ad_units
             where campaign_id=any($1::uuid[]) or ref=any($2::text[]) order by name,id`,
            [
              [...new Set(table.rows.flatMap((row) => ownerOf(row) || []))],
              table.rows.flatMap((row) =>
                [row.adset_id, row.ad_id].flatMap((ref) => ref?.toLowerCase() ?? []),
              ),
            ],
          )
        : { rows: [] };
      const known = unitList(units);
      const before = new Map(
        spent.map((row) => [
          [row.campaign_id, row.day, row.currency, row.adset_id, row.ad_id].join(' '),
          row,
        ]),
      );
      const rows = table.rows.map((row): SpendRow => {
        const owner = ownerOf(row);
        const place = () => {
          if (!owner) return;
          const wanted = partsOf(row, owner);
          const set = wanted.set && known.find(wanted.set);
          const ad = wanted.ad && known.find({ ...wanted.ad, parent_id: set?.id ?? null });
          if ((wanted.set && !set) || (wanted.ad && !ad)) return;
          return before.get([owner, row.date, row.currency, set?.id, ad?.id].join(' '));
        };
        const old = place();
        return {
          ...row,
          change: !old
            ? 'add'
            : Number(old.amount) === row.amount &&
                results.every(
                  (field) =>
                    row[field] === null || (old[field] !== null && Number(old[field]) === row[field]),
                )
              ? 'unchanged'
              : 'update',
        };
      });
      const levels = new Map(
        rows.map((row) => [[ownerOf(row), row.date, row.currency].join(' '), levelOf(row)]),
      );
      const replaced = spent.filter((row) => {
        const level = levels.get([row.campaign_id, row.day, row.currency].join(' '));
        return level && level !== (row.ad_id ? 'ad' : row.adset_id ? 'set' : 'campaign');
      }).length;
      const counts = { add: 0, update: 0, unchanged: 0 };
      const totals = new Map<string, number>();
      for (const row of rows) {
        counts[row.change] += 1;
        totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amount);
      }
      dates.sort();
      const spoken = dates.length ? (action.covers ?? { from: dates[0], through: dates.at(-1)! }) : undefined;
      const today = Temporal.Now.plainDateISO(zone).toString();
      if (
        spoken &&
        (spoken.from > dates[0] ||
          spoken.through < dates.at(-1)! ||
          (spoken.through > today && spoken.through > dates.at(-1)!))
      )
        throw new ClientError(400, 'spendDays');
      const families = [...new Set(rows.map(({ source }) => source))];
      const { rows: accounts } = await tx.query<{ family: string; day: string }>(
        `select distinct family,day::text from ad_spend_days
         where account_id is not null and family=any($1::text[]) and day=any($2::date[])`,
        [families, dates],
      );
      const reported = new Set(accounts.map((row) => `${row.family} ${row.day}`));
      // The first look finds the columns in the order of the file, and the screen sends them back in another.
      const mapped = Object.entries(table.mapping ?? {}).sort();
      const revision = createHash('sha256')
        .update(JSON.stringify([workspace, actor, currency, action.csv, mapped, stored, spent]))
        .digest('hex');
      const preview: SpendPreview = {
        status: table.issues.length ? 'invalid' : 'ready',
        columns: table.columns,
        mapping: table.mapping,
        issues: table.issues,
        currency,
        rows: rows.slice(0, 20),
        counts,
        totals: [...totals].map(([code, amount]) => ({ currency: code, amount })),
        covers: spoken,
        connected: rows.filter((row) => reported.has(`${row.source} ${row.date}`)).length,
        replaced,
        ...(!table.issues.length && { revision }),
      };
      if (table.issues.length || action.action === 'preview') return preview;

      const changes = rows.filter(({ change }) => change !== 'unchanged');
      // The same sheet twice changes nothing, so it needs no fresh look.
      if (changes.length && action.revision !== revision) throw new ClientError(409, 'spendChanged');
      const owners = new Map<string, string>();
      for (const row of changes) {
        const key = JSON.stringify([row.source, row.id, row.campaign.toLowerCase()]);
        const campaign = owners.get(key) ?? (await campaignFor(tx, workspace, row));
        owners.set(key, campaign);
        const wanted = partsOf(row, campaign);
        const set = wanted.set ? await unitFor(tx, workspace, wanted.set, known) : null;
        const ad = wanted.ad ? await unitFor(tx, workspace, { ...wanted.ad, parent_id: set }, known) : null;
        await tx.query(
          `delete from ad_spend where account_id is null and campaign_id=$1 and day=$2 and currency=$3
             and case when ad_id is not null then 'ad' when adset_id is not null then 'set' else 'campaign' end<>$4`,
          [campaign, row.date, row.currency, levelOf(row)],
        );
        await tx.query(
          `insert into ad_spend (workspace_id,campaign_id,day,currency,amount,updated_by,adset_id,ad_id,${results.join(',')})
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict on constraint ad_spend_once do update
             set amount=excluded.amount,updated_at=now(),updated_by=excluded.updated_by,
               ${results.map((field) => `${field}=coalesce(excluded.${field},ad_spend.${field})`).join(',')}`,
          [
            workspace,
            campaign,
            row.date,
            row.currency,
            row.amount,
            actor,
            set,
            ad,
            ...results.map((field) => row[field]),
          ],
        );
      }
      const { rows: learned } = await tx.query<{ fresh: boolean }>(
        `insert into ad_spend_days as d (workspace_id,family,day,time_zone,read_by)
         select $1,f.family,g.day::date,$4,$5 from unnest($6::text[]) f(family)
           cross join generate_series($2::date::timestamp,$3::date::timestamp,interval '1 day') g(day)
         on conflict (workspace_id,family,day,account_id) do update
           set time_zone=excluded.time_zone,read_at=excluded.read_at,read_by=excluded.read_by
         returning xmax=0 fresh`,
        [workspace, spoken!.from, spoken!.through, zone, actor, families],
      );
      const days = learned.filter(({ fresh }) => fresh).length;
      if (changes.length || days)
        await audit(tx, workspace, actor, 'spend.imported', revision, {
          after: { added: counts.add, changed: counts.update, ...spoken },
        });
      return { status: 'committed' as const, changed: changes.length };
    },
    `spend.${action.action}`,
  );
}

export const rateAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('set'),
      currency: z.string().regex(/^[A-Z]{3}$/),
      day: z.iso.date().refine((value) => value >= '2000-01-01' && value <= '9999-12-30'),
      rate: z.string().regex(/^\d{1,9}(\.\d{1,10})?$/),
    })
    .strict(),
  z
    .object({ action: z.literal('remove'), currency: z.string().regex(/^[A-Z]{3}$/), day: z.iso.date() })
    .strict(),
]);

export type Rate = { currency: string; day: string; rate: string; by: string; set_at: string };

export function readRates(actor: string, workspace: string) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { currency: home } = await requireReader(tx, workspace, actor);
      const { rows } = await tx.query<Rate>(
        `select r.currency,r.day::text,trim_scale(r.rate)::text rate,m.name "by",r.set_at from fx_rates r
           join memberships m on (m.workspace_id,m.user_id)=(r.workspace_id,r.set_by)
         where r.home=$1 order by r.currency,r.day desc limit 200`,
        [home],
      );
      // Money came in or went out in these, so a combined total needs a rate for them.
      const { rows: used } = await tx.query<{ currency: string }>(
        `select currency from (select q.currency from quotes q join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
             join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
             where ${inScope('c')} and exists (select 1 from orders o
               where (o.workspace_id,o.quote_id)=(q.workspace_id,q.id) and o.settled_at is not null)
           union select currency from ad_spend where current_setting('crm.scope',true)='all') c where currency<>$1 order by currency`,
        [home],
      );
      return { home, rates: rows, used: used.map(({ currency }) => currency) };
    },
    'rates.view',
  );
}
export type Rates = Awaited<ReturnType<typeof readRates>>;

export function actRates(actor: string, workspace: string, action: z.infer<typeof rateAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { currency: home, role } = await requireBudget(tx, workspace, actor);
      if (role !== 'owner') throw new ClientError(403, 'denied');
      if (action.currency === home || !Intl.supportedValuesOf('currency').includes(action.currency))
        throw new ClientError(400, 'invalid');
      if (action.action === 'remove') {
        const { rows } = await tx.query(
          'delete from fx_rates where home=$1 and currency=$2 and day=$3 returning day',
          [home, action.currency, action.day],
        );
        if (!rows.length) throw new ClientError(404, 'missing');
      } else {
        if (!Number(action.rate)) throw new ClientError(400, 'invalid');
        await tx.query(
          `insert into fx_rates (workspace_id,home,currency,day,rate,set_by) values ($1,$2,$3,$4,$5,$6)
           on conflict (workspace_id,home,currency,day) do update set rate=excluded.rate,set_by=excluded.set_by,set_at=now()`,
          [workspace, home, action.currency, action.day, action.rate, actor],
        );
      }
      await audit(tx, workspace, actor, `rate.${action.action}`, `${action.currency}/${action.day}`, {
        after: { rate: action.action === 'set' ? action.rate : null },
      });
      return { currency: action.currency };
    },
    `rate.${action.action}`,
  );
}
