import { z } from 'zod';
import { audit, membership } from '../access.ts';
import { aiSpending, type AiSpending } from '../ai/settings.ts';
import { readTable, type TableIssue } from '../csv.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { limit } from '../limits.ts';
import { resumeOutreach } from '../outreach-stop.ts';
import { categories, isMarket, marketFrom, microsFrom, type Category } from './markets.ts';
import { costOf, tallyOf, type Tally } from './tally.ts';
import { calmDown, standingOf, type Level } from './watch.ts';

export const monthText = z.string().regex(/^2\d{3}-(0[1-9]|1[0-2])$/);
export const currencyCode = z
  .string()
  .refine((code) => /^[A-Z]{3}$/.test(code) && Intl.supportedValuesOf('currency').includes(code));
export const marketCode = z.string().max(20).refine(isMarket);
const day = z.iso.date().refine((value) => value >= '2000-01-01' && value <= '2999-12-31');
/** In a currency whose unit is worth little, one message can cost thousands of them. */
const dearest = 1_000_000_000_000;
export const priceText = z
  .string()
  .max(30)
  .transform((text, context) => {
    const price = microsFrom(text);
    if (price === undefined || price > dearest) {
      context.addIssue({ code: 'custom' });
      return z.NEVER;
    }
    return price;
  });
const column = z.string().min(1).max(140);
export const sheetBytes = 262_144;

export const costAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('limits'),
      paidFollowups: z.boolean(),
      /** In the smallest unit of the currency. Null keeps no limit. */
      cap: z.number().int().min(1).max(1_000_000_000).nullable(),
      currency: currencyCode.nullable(),
      warnShare: z.number().int().min(1).max(99),
    })
    .strict()
    .refine(({ cap, currency }) => (cap === null) === (currency === null)),
  z
    .object({
      action: z.literal('price'),
      market: marketCode,
      category: z.enum(categories),
      startsOn: day,
      currency: currencyCode,
      price: priceText,
    })
    .strict(),
  /** Without a market it takes back everything that starts on this day. */
  z.object({ action: z.literal('remove-prices'), market: marketCode.nullable(), startsOn: day }).strict(),
  z
    .object({
      action: z.literal('upload'),
      csv: z.string().min(1).max(sheetBytes),
      mapping: z.partialRecord(z.enum(['market', 'currency', ...categories]), column).optional(),
      startsOn: day,
      currency: currencyCode,
      /** Without this the sheet is only checked. */
      save: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal('allowance'),
      month: monthText,
      freeReplies: z.number().int().min(0).max(100_000_000),
    })
    .strict(),
  z.object({ action: z.literal('remove-allowance'), month: monthText }).strict(),
]);
export type CostAction = z.infer<typeof costAction>;
export const costFilters = z.object({ month: monthText.optional() }).strict();

export type PriceField = 'market' | 'currency' | Category;
export type PriceIssue = {
  record?: number;
  field?: PriceField;
  code: TableIssue<PriceField>['code'] | 'value' | 'duplicate';
};
export type PriceRow = { market: string; currency: string; prices: Partial<Record<Category, number>> };
export type PriceSheet = {
  status: 'invalid' | 'ready' | 'saved';
  columns: string[];
  mapping?: Partial<Record<PriceField, string>>;
  issues: PriceIssue[];
  rows: PriceRow[];
  /** Single prices in the sheet, and how many of them say something new. */
  prices: number;
  changed: number;
};

export type Costs = {
  month: string;
  thisMonth: string;
  /** The months that can be looked at, newest first. */
  months: string[];
  rules: {
    paidFollowups: boolean;
    cap: number | null;
    currency: string | null;
    warnShare: number;
    by: string | null;
    at: string | null;
  };
  /** This month against its limit, in millionths. Null while there is no limit or another month is shown. */
  standing: { spent: number; leaving: number; held: number; level: Level } | null;
  amounts: { currency: string; amount: number }[];
  unpriced: number;
  rows: Tally[];
  numbers: { id: string; name: string | null; address: string | null }[];
  prices: (PriceRow & { startsOn: string; by: string })[];
  allowances: { month: string; freeReplies: number; by: string }[];
  /** The bill of every team together, so null for somebody who leads only some of them. */
  ai: AiSpending[] | null;
  /** What a linked account reported in US dollars. The business pays that service itself. Null when it was not used. */
  linkedAi: number | null;
  currency: string;
  today: string;
  mayEdit: boolean;
};

export async function requireCosts(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
  const { rows } = await tx.query<{ all: boolean }>("select current_setting('crm.scope',true)='all' \"all\"");
  // One team's manager may look, but the money is the whole business's.
  return { member, mayEdit: rows[0].all };
}

export const numbersOf = async (tx: Transaction) =>
  (
    await tx.query<Costs['numbers'][number]>(
      `select id,name,address from channels h where kind='whatsapp' and (archived_at is null
         or exists (select 1 from message_charges c where (c.workspace_id,c.channel_id)=(h.workspace_id,h.id)))
       order by archived_at is not null,name,id`,
    )
  ).rows;

/** Months with something to show, the present one always among them. */
export async function monthsOf(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<{ month: string; today: string }>(
    `select to_char(m,'YYYY-MM') "month",(now() at time zone w.time_zone)::date::text today
     from workspaces w cross join lateral (select date_trunc('month',now() at time zone w.time_zone) last,
         date_trunc('month',coalesce((select min(delivered_at) from message_charges where workspace_id=w.id),now()) at time zone w.time_zone) first) s
       cross join lateral generate_series(greatest(s.first,s.last-interval '35 months'),s.last,interval '1 month') m
     where w.id=$1 order by m desc`,
    [workspace],
  );
  return { months: rows.map(({ month }) => month), today: rows[0].today };
}

async function read(
  tx: Transaction,
  workspace: string,
  home: string,
  mayEdit: boolean,
  asked?: string,
): Promise<Costs> {
  const { months, today } = await monthsOf(tx, workspace);
  const month = asked ?? months[0];
  const first = `${month}-01`;
  const rows = await tallyOf(tx, workspace, first);
  const standing = await standingOf(tx, workspace);
  const { rows: saved } = await tx.query<{ by: string; at: string }>(
    `select m.name "by",s.updated_at at from message_spending s join memberships m
       on (m.workspace_id,m.user_id)=(s.workspace_id,s.updated_by)`,
  );
  const { rows: prices } = await tx.query<Costs['prices'][number]>(
    `select p.market,p.starts_on::text "startsOn",p.currency::text currency,json_object_agg(p.category,p.price) prices,max(m.name) "by"
     from message_prices p join memberships m on (m.workspace_id,m.user_id)=(p.workspace_id,p.set_by)
     group by p.starts_on,p.market,p.currency order by p.starts_on desc,p.market limit 2000`,
  );
  const { rows: allowances } = await tx.query<Costs['allowances'][number]>(
    `select to_char(a.starts_on,'YYYY-MM') "month",a.free_replies "freeReplies",m.name "by" from message_allowances a
       join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.set_by) order by a.starts_on desc limit 60`,
  );
  const { rules, spent, leaving, held, level } = standing;
  return {
    month,
    thisMonth: months[0],
    months: months.includes(month) ? months : [month, ...months],
    rules: {
      paidFollowups: rules.paid_followups,
      cap: rules.cap,
      currency: rules.currency,
      warnShare: rules.warn_share,
      by: saved[0]?.by ?? null,
      at: saved[0]?.at ?? null,
    },
    standing: rules.cap !== null && month === months[0] ? { spent, leaving, held, level } : null,
    ...costOf(rows),
    rows,
    numbers: await numbersOf(tx),
    prices,
    allowances,
    ai: mayEdit ? await aiSpending(tx, workspace, first) : null,
    linkedAi: mayEdit ? await linkedSpending(tx, workspace, first) : null,
    currency: home,
    today,
    mayEdit,
  };
}

const linkedSpending = async (tx: Transaction, workspace: string, first: string) =>
  (
    await tx.query<{ cost: number | null }>(
      `select sum(u.cost)::float8 cost from linked_usage u join workspaces w on w.id=u.workspace_id
       where u.workspace_id=$1 and u.finished_at is not null and u.started_at>=$2::date::timestamp at time zone w.time_zone
         and u.started_at<($2::date+interval '1 month') at time zone w.time_zone`,
      [workspace, first],
    )
  ).rows[0].cost;

function sheetOf({ csv, mapping, currency }: Extract<CostAction, { action: 'upload' }>) {
  const table = readTable<PriceField>(csv, {
    required: ['market'],
    optional: [...categories, 'currency'],
    limit: 400,
    mapping,
  });
  const issues: PriceIssue[] = [...table.issues];
  if (!issues.length && !categories.some((category) => table.mapping?.[category]))
    issues.push({ code: 'mapping' });
  const rows: PriceRow[] = [];
  const seen = new Set<string>();
  for (const { record, cells } of table.rows) {
    const market = marketFrom(cells.market ?? '');
    if (!market) {
      issues.push({ record, field: 'market', code: 'value' });
      continue;
    }
    if (seen.has(market)) issues.push({ record, field: 'market', code: 'duplicate' });
    seen.add(market);
    const own = currencyCode.safeParse(
      (cells.currency || currency).replace(/^\$(US)?$/, 'USD').toUpperCase(),
    );
    if (!own.success) issues.push({ record, field: 'currency', code: 'value' });
    const prices: PriceRow['prices'] = {};
    for (const category of categories) {
      const text = cells[category] ?? '';
      // Providers leave out what they do not sell in a country.
      if (!text || /^(n\/?a|[-–—])$/i.test(text)) continue;
      const price = microsFrom(text.replace(/^(US\$|[$€£])\s*/, ''));
      if (price === undefined || price > dearest) issues.push({ record, field: category, code: 'value' });
      else prices[category] = price;
    }
    rows.push({ market, currency: own.data ?? currency, prices });
  }
  return { columns: table.columns, mapping: table.mapping, issues: issues.slice(0, 100), rows };
}

type NewPrice = { market: string; category: Category; currency: string; price: number };
async function savePrices(
  tx: Transaction,
  workspace: string,
  actor: string,
  startsOn: string,
  prices: NewPrice[],
) {
  const { rows } = await tx.query(
    `insert into message_prices as p (workspace_id,market,category,starts_on,currency,price,set_by)
     select $1,x.market,x.category,$2::date,x.currency,x.price,$3 from jsonb_to_recordset($4::jsonb) x(market text,category text,currency text,price bigint)
     on conflict (workspace_id,market,category,starts_on) do update set currency=excluded.currency,price=excluded.price,
       set_by=excluded.set_by,set_at=now() where (p.currency,p.price)<>(excluded.currency,excluded.price) returning 1`,
    [workspace, startsOn, actor, JSON.stringify(prices)],
  );
  return rows.length;
}

/** What waited for a price, for money or for the switch is looked at again, and an old warning is taken back. */
async function lookAgain(tx: Transaction, workspace: string, actor: string, reasons: string[]) {
  for (const reason of reasons) await resumeOutreach(tx, workspace, { reason }, reason, actor);
  await calmDown(tx, workspace);
}

export const readCosts = (actor: string, workspace: string, { month }: z.infer<typeof costFilters> = {}) => {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { member, mayEdit } = await requireCosts(tx, workspace, actor);
      return read(tx, workspace, member.currency, mayEdit, month);
    },
    'costs.view',
  );
};

export async function actCosts(actor: string, workspace: string, action: CostAction) {
  uuid.parse(workspace);
  if (action.action === 'upload') await limit('import', actor);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<Costs | PriceSheet> => {
      const { member, mayEdit } = await requireCosts(tx, workspace, actor);
      if (!mayEdit) throw new ClientError(403, 'denied');
      const log = (name: string, subject: string, after: Record<string, string | number | boolean | null>) =>
        audit(tx, workspace, actor, name, subject, { after });
      switch (action.action) {
        case 'limits': {
          const { paidFollowups, cap, currency, warnShare } = action;
          // Without a price in this currency the limit could never be reached, and would only look like one.
          if (currency) {
            const { rows } = await tx.query(
              'select 1 from message_prices where currency=$1 and price>0 limit 1',
              [currency],
            );
            if (!rows.length) throw new ClientError(409, 'capNeedsPrices');
          }
          await tx.query(
            `insert into message_spending (workspace_id,paid_followups,cap,currency,warn_share,updated_by) values ($1,$2,$3,$4,$5,$6)
             on conflict (workspace_id) do update set paid_followups=excluded.paid_followups,cap=excluded.cap,
               currency=excluded.currency,warn_share=excluded.warn_share,updated_by=excluded.updated_by,updated_at=now()`,
            [workspace, paidFollowups, cap, currency, warnShare, actor],
          );
          await log('spending.saved', workspace, { paidFollowups, cap, currency, warnShare });
          await lookAgain(tx, workspace, actor, [
            'spendCap',
            'noPrice',
            ...(paidFollowups ? ['paidOff'] : []),
          ]);
          break;
        }
        case 'price': {
          const { market, category, startsOn, currency, price } = action;
          await savePrices(tx, workspace, actor, startsOn, [{ market, category, currency, price }]);
          await log('price.set', `${market}/${category}/${startsOn}`, { price: price / 1e6, currency });
          await lookAgain(tx, workspace, actor, ['spendCap', 'noPrice']);
          break;
        }
        case 'remove-prices': {
          const { rows } = await tx.query(
            'delete from message_prices where starts_on=$2 and ($1::text is null or market=$1) returning 1',
            [action.market, action.startsOn],
          );
          if (!rows.length) throw new ClientError(404, 'missing');
          await log('price.removed', `${action.market ?? 'all'}/${action.startsOn}`, { prices: rows.length });
          await lookAgain(tx, workspace, actor, ['spendCap', 'noPrice']);
          break;
        }
        case 'upload': {
          const { rows, ...sheet } = sheetOf(action);
          const prices = rows.flatMap(({ market, currency, prices: own }) =>
            Object.entries(own).map(([category, price]) => ({
              market,
              currency,
              category: category as Category,
              price,
            })),
          );
          if (!sheet.issues.length && !prices.length) sheet.issues.push({ code: 'empty' });
          const answer = { ...sheet, rows: rows.slice(0, 20), prices: prices.length };
          if (sheet.issues.length) return { ...answer, status: 'invalid', changed: 0 };
          if (!action.save) {
            const { rows: same } = await tx.query(
              `select 1 from jsonb_to_recordset($1::jsonb) x(market text,category text,currency text,price bigint)
                 join message_prices p on (p.market,p.category,p.currency::text,p.price)=(x.market,x.category,x.currency,x.price)
               where p.starts_on=$2::date`,
              [JSON.stringify(prices), action.startsOn],
            );
            return { ...answer, status: 'ready', changed: prices.length - same.length };
          }
          const changed = await savePrices(tx, workspace, actor, action.startsOn, prices);
          if (changed) await log('prices.imported', action.startsOn, { prices: prices.length, changed });
          await lookAgain(tx, workspace, actor, ['spendCap', 'noPrice']);
          return { ...answer, status: 'saved', changed };
        }
        case 'allowance':
          await tx.query(
            `insert into message_allowances (workspace_id,starts_on,free_replies,set_by) values ($1,$2,$3,$4)
             on conflict (workspace_id,starts_on) do update set free_replies=excluded.free_replies,set_by=excluded.set_by,set_at=now()`,
            [workspace, `${action.month}-01`, action.freeReplies, actor],
          );
          await log('allowance.set', action.month, { freeReplies: action.freeReplies });
          await lookAgain(tx, workspace, actor, ['spendCap', 'noPrice']);
          break;
        case 'remove-allowance': {
          const { rows } = await tx.query('delete from message_allowances where starts_on=$1 returning 1', [
            `${action.month}-01`,
          ]);
          if (!rows.length) throw new ClientError(404, 'missing');
          await log('allowance.removed', action.month, {});
          await lookAgain(tx, workspace, actor, ['spendCap', 'noPrice']);
        }
      }
      return read(tx, workspace, member.currency, mayEdit);
    },
    `costs.${action.action}`,
  );
}
