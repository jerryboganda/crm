import { z } from 'zod';
import { audit } from '../access.ts';
import { readTable, type TableIssue } from '../csv.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { limit } from '../limits.ts';
import {
  currencyCode,
  marketCode,
  monthsOf,
  monthText,
  numbersOf,
  requireCosts,
  sheetBytes,
  type Costs,
} from './costs.ts';
import {
  amountFrom,
  categories,
  categoryFrom,
  marketFrom,
  mostAmount,
  mostMessages,
  nearest,
  quantityFrom,
  type Category,
  type CountedCategory,
} from './markets.ts';
import { microsPerMinor, tallyOf, type Tally } from './tally.ts';

const about = {
  month: monthText,
  /** Null when one invoice covers every number. */
  channel: uuid.nullable(),
  currency: currencyCode,
  reference: z.string().trim().min(1).max(120).nullable(),
};
const amountText = z
  .string()
  .max(30)
  .transform((text, context) => {
    const amount = amountFrom(text);
    if (amount === undefined) {
      context.addIssue({ code: 'custom' });
      return z.NEVER;
    }
    return amount;
  });
const lineMarket = z.union([marketCode, z.literal('unknown')]);
const lineCategory = z.enum([...categories, 'unknown']);
const most = 1000;

export const invoiceAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      /** Null for a new one. */
      id: uuid.nullable(),
      ...about,
      lines: z
        .object({
          market: marketCode,
          category: z.enum(categories),
          quantity: z.number().int().min(0).max(mostMessages),
          amount: amountText,
        })
        .strict()
        .array()
        .min(1)
        .max(most),
    })
    .strict(),
  z
    .object({
      action: z.literal('upload'),
      id: uuid.nullable(),
      ...about,
      csv: z.string().min(1).max(sheetBytes),
      mapping: z
        .partialRecord(
          z.enum(['market', 'category', 'quantity', 'amount', 'currency']),
          z.string().min(1).max(140),
        )
        .optional(),
      /** Without this the sheet is only checked. */
      save: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal('explain'),
      id: uuid,
      market: lineMarket,
      category: lineCategory,
      note: z.string().trim().min(1).max(500).nullable(),
    })
    .strict(),
  z.object({ action: z.literal('close'), id: uuid }).strict(),
  z.object({ action: z.literal('reopen'), id: uuid }).strict(),
  z.object({ action: z.literal('remove'), id: uuid }).strict(),
]);
export type InvoiceAction = z.infer<typeof invoiceAction>;
export const invoiceFilters = z.object({ month: monthText.optional() }).strict();

export type InvoiceField = 'market' | 'category' | 'quantity' | 'amount' | 'currency';
export type InvoiceIssue = {
  record?: number;
  field?: InvoiceField;
  code: TableIssue<InvoiceField>['code'] | 'value' | 'otherCurrency';
};
export type InvoiceEntry = { market: string; category: Category; quantity: number; amount: number };
export type InvoiceSheet = {
  status: 'invalid' | 'ready' | 'saved';
  columns: string[];
  mapping?: Partial<Record<InvoiceField, string>>;
  issues: InvoiceIssue[];
  lines: InvoiceEntry[];
  /** How many lines the sheet comes to once the ones about the same thing are added up. */
  total: number;
  quantity: number;
  amount: number;
};

/** What may explain a difference, counted. Only what is above zero is worth showing. */
export type Hints = {
  /** Delivered messages of this kind that were free by the rules here. */
  free: number;
  /** Sent in this month, with no report that they arrived. */
  undelivered: number;
  /** Sent to these countries, of a kind that nobody reported. */
  unknownKind: number;
  /** Counted without a price in the currency of the invoice. */
  unpriced: number;
  /** Delivered within hours of the start or the end, so a clock in another place puts them into another month. */
  edge: number;
};
export type InvoiceLine = {
  market: string;
  category: CountedCategory;
  quantity: number;
  /** Millionths of the currency, like `expected`. */
  amount: number;
  counted: number;
  expected: number;
  differs: boolean;
  hints: Hints;
  note: string | null;
  notedBy: string | null;
};
export type Invoice = {
  id: string;
  channel: string | null;
  currency: string;
  reference: string | null;
  addedBy: string;
  addedAt: string;
  closedBy: string | null;
  closedAt: string | null;
  lines: InvoiceLine[];
};
export type Invoices = {
  month: string;
  /** Finished months, newest first. */
  months: string[];
  /** What was counted here and is not free, as a start for typing an invoice in. */
  counted: { channel: string; market: string; category: CountedCategory; count: number }[];
  invoices: Invoice[];
  numbers: Costs['numbers'];
  currency: string;
  mayEdit: boolean;
};

type Saved = Omit<Invoice, 'lines'>;
type SavedLine = {
  invoice: string;
  market: string;
  category: CountedCategory;
  quantity: number;
  amount: number;
  note: string | null;
  notedBy: string | null;
  counted: number | null;
  expected: number | null;
};
type Loose = {
  kind: 'undelivered' | 'edge';
  channel: string;
  country: string | null;
  category: CountedCategory;
  count: number;
};

const monthBefore = (day: string) =>
  new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);

const savedInvoices = async (tx: Transaction, month: string) =>
  (
    await tx.query<Saved>(
      `select i.id,i.channel_id channel,i.currency::text currency,i.reference,a.name "addedBy",i.added_at "addedAt",
         c.name "closedBy",i.closed_at "closedAt"
       from message_invoices i join memberships a on (a.workspace_id,a.user_id)=(i.workspace_id,i.added_by)
         left join memberships c on (c.workspace_id,c.user_id)=(i.workspace_id,i.closed_by)
       where i.month=$1 order by i.added_at,i.id`,
      [`${month}-01`],
    )
  ).rows;
const savedLines = async (tx: Transaction, invoices: string[]) =>
  (
    await tx.query<SavedLine>(
      `select l.invoice_id invoice,l.market,l.category,l.quantity,l.amount::float8 amount,l.note,m.name "notedBy",
         l.counted,l.expected::float8 expected from message_invoice_lines l
         left join memberships m on (m.workspace_id,m.user_id)=(l.workspace_id,l.noted_by)
       where l.invoice_id=any($1::uuid[]) order by l.amount desc,l.quantity desc,l.market,l.category`,
      [invoices],
    )
  ).rows;

/** What the count itself does not hold but an invoice might. */
const looseEnds = async (tx: Transaction, workspace: string, month: string) =>
  (
    await tx.query<Loose>(
      `with span as (select $2::timestamp at time zone time_zone starts,($2::timestamp+interval '1 month') at time zone time_zone ends
         from workspaces where id=$1)
       select 'undelivered' kind,r.channel_id channel,r.country::text country,r.category,count(*)::int count
       from messages m cross join span s cross join lateral charge_of(m.workspace_id,m.id,coalesce(m.attempted_at,m.created_at)) r
       where m.workspace_id=$1 and m.direction='outgoing' and not m.imported and m.state in ('sent','unsure') and r.exempt is null
         and m.created_at>=s.starts and m.created_at<s.ends
         and not exists (select 1 from message_charges x where (x.workspace_id,x.message_id)=(m.workspace_id,m.id)) group by 2,3,4
       union all
       select 'edge',c.channel_id,c.country::text,c.category,count(*)::int from message_charges c cross join span s
       where c.workspace_id=$1 and c.exempt is null and (c.delivered_at between s.starts-interval '14 hours' and s.starts+interval '14 hours'
         or c.delivered_at between s.ends-interval '14 hours' and s.ends+interval '14 hours') group by 2,3,4`,
      [workspace, `${month}-01`],
    )
  ).rows;

const noHints = (): Hints => ({ free: 0, undelivered: 0, unknownKind: 0, unpriced: 0, edge: 0 });

/** Puts what was counted beside the lines of an invoice, each country under the closest line it could stand for. */
function compare(
  { channel, currency }: Pick<Saved, 'channel' | 'currency'>,
  saved: SavedLine[],
  tally: Tally[],
  loose: Loose[],
) {
  const lines = new Map<string, InvoiceLine>();
  const has = (market: string, category: string) => lines.has(`${market}/${category}`);
  for (const { market, category, quantity, amount, note, notedBy } of saved)
    lines.set(`${market}/${category}`, {
      market,
      category,
      quantity,
      amount,
      counted: 0,
      expected: 0,
      differs: false,
      hints: noHints(),
      note,
      notedBy,
    });
  const lineFor = (country: string | null, category: string) => {
    const market = nearest(country, (one) => has(one, category));
    return lines.get(`${market ?? country ?? 'unknown'}/${category}`);
  };
  const ours = <Row extends { channel: string }>(rows: Row[]) =>
    rows.filter((row) => !channel || row.channel === channel);
  for (const row of ours(tally)) {
    if (row.free) continue;
    let line = lineFor(row.country, row.category);
    if (!line) {
      const market = row.country ?? 'unknown';
      line = {
        ...{ market, category: row.category, quantity: 0, amount: 0, counted: 0, expected: 0 },
        ...{ differs: false, hints: noHints(), note: null, notedBy: null },
      };
      lines.set(`${market}/${row.category}`, line);
    }
    line.counted += row.count;
    if (row.price !== null && row.currency === currency) line.expected += row.count * row.price;
    else line.hints.unpriced += row.count;
  }
  for (const row of ours(tally)) {
    if (row.free) {
      const line = lineFor(row.country, row.category);
      if (line) line.hints.free += row.count;
    } else if (row.category === 'unknown')
      for (const category of categories) {
        const line = lineFor(row.country, category);
        if (line) line.hints.unknownKind += row.count;
      }
  }
  for (const row of ours(loose)) {
    const line = lineFor(row.country, row.category);
    if (line) line.hints[row.kind] += row.count;
  }
  for (const line of lines.values())
    line.differs =
      line.quantity !== line.counted ||
      Math.abs(line.amount - line.expected) >= microsPerMinor(currency) ||
      (line.quantity > 0 && line.hints.unpriced > 0);
  return [...lines.values()].sort(
    (a, b) => Number(b.differs) - Number(a.differs) || b.amount - a.amount || b.counted - a.counted,
  );
}

async function read(tx: Transaction, workspace: string, home: string, mayEdit: boolean, asked?: string) {
  const { months: all, today } = await monthsOf(tx, workspace);
  const finished = all.length > 1 ? all.slice(1) : [monthBefore(today)];
  const month = asked ?? finished[0];
  if (month >= all[0]) throw new ClientError(400, 'monthNotOver');
  const tally = await tallyOf(tx, workspace, `${month}-01`);
  const saved = await savedInvoices(tx, month);
  const lines = await savedLines(
    tx,
    saved.map(({ id }) => id),
  );
  const loose = saved.some(({ closedAt }) => !closedAt) ? await looseEnds(tx, workspace, month) : [];
  const counted = new Map<string, Invoices['counted'][number]>();
  for (const { channel, country, category, free, count } of tally) {
    if (free) continue;
    const market = country ?? 'unknown';
    const key = `${channel}/${market}/${category}`;
    counted.set(key, { channel, market, category, count: (counted.get(key)?.count ?? 0) + count });
  }
  const { rows: usual } = await tx.query<{ currency: string }>(
    `select currency from (select currency::text currency,added_at at from message_invoices
       union all select currency::text,'-infinity' from message_prices) x order by at desc,currency limit 1`,
  );
  return {
    month,
    months: finished.includes(month) ? finished : [month, ...finished],
    counted: [...counted.values()].sort((a, b) => b.count - a.count),
    invoices: saved.map((invoice) => {
      const own = lines.filter((line) => line.invoice === invoice.id);
      return {
        ...invoice,
        lines: invoice.closedAt
          ? own.map(({ invoice: _, counted, expected, ...line }) => ({
              ...line,
              counted: counted ?? 0,
              expected: expected ?? 0,
              differs: !!line.note,
              hints: noHints(),
            }))
          : compare(invoice, own, tally, loose),
      };
    }),
    numbers: await numbersOf(tx),
    currency: usual[0]?.currency ?? home,
    mayEdit,
  } satisfies Invoices;
}

function sheetOf({ csv, mapping, currency }: Extract<InvoiceAction, { action: 'upload' }>) {
  const table = readTable<InvoiceField>(csv, {
    required: ['market', 'category', 'quantity', 'amount'],
    optional: ['currency'],
    limit: 5000,
    mapping,
  });
  const issues: InvoiceIssue[] = [...table.issues];
  const lines = new Map<string, InvoiceEntry>();
  for (const { record, cells } of table.rows) {
    const market = marketFrom(cells.market ?? '');
    const category = categoryFrom(cells.category ?? '');
    const quantity = quantityFrom(cells.quantity ?? '');
    const amount = amountFrom(cells.amount ?? '');
    const wrong = { market, category, quantity, amount };
    for (const field of ['market', 'category', 'quantity', 'amount'] as const)
      if (wrong[field] === undefined) issues.push({ record, field, code: 'value' });
    if (cells.currency && cells.currency.toUpperCase() !== currency)
      issues.push({ record, field: 'currency', code: 'otherCurrency' });
    if (!market || !category || quantity === undefined || amount === undefined) continue;
    // One line for each number or price step comes to one line for the comparison.
    const line = lines.get(`${market}/${category}`) ?? { market, category, quantity: 0, amount: 0 };
    line.quantity += quantity;
    line.amount += amount;
    if (line.quantity > mostMessages) issues.push({ record, field: 'quantity', code: 'value' });
    if (line.amount > mostAmount) issues.push({ record, field: 'amount', code: 'value' });
    lines.set(`${market}/${category}`, line);
  }
  if (!issues.length && lines.size > most) issues.push({ code: 'limit' });
  return {
    columns: table.columns,
    mapping: table.mapping,
    issues: issues.slice(0, 100),
    lines: [...lines.values()],
  };
}

async function requireInvoice(tx: Transaction, id: string, open = true) {
  const { rows } = await tx.query<{
    month: string;
    channel: string | null;
    currency: string;
    closed: boolean;
  }>(
    `select to_char(month,'YYYY-MM') "month",channel_id channel,currency::text currency,closed_at is not null closed
     from message_invoices where id=$1 for update`,
    [id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  if (open && rows[0].closed) throw new ClientError(409, 'invoiceClosed');
  return rows[0];
}

/** Writes an invoice as it was read. A reason stays while the line it explains stays the same. */
async function save(
  tx: Transaction,
  workspace: string,
  actor: string,
  {
    id,
    month,
    channel,
    currency,
    reference,
  }: Pick<Extract<InvoiceAction, { action: 'save' }>, 'id' | 'month' | 'channel' | 'currency' | 'reference'>,
  lines: InvoiceEntry[],
) {
  const { months } = await monthsOf(tx, workspace);
  if (month >= months[0]) throw new ClientError(409, 'monthNotOver');
  if (new Set(lines.map(({ market, category }) => `${market}/${category}`)).size !== lines.length)
    throw new ClientError(400, 'invoiceTwice');
  if (channel && !(await numbersOf(tx)).some((number) => number.id === channel))
    throw new ClientError(404, 'missing');
  if (id) await requireInvoice(tx, id);
  // A message may stand on one invoice only, so one for every number leaves no room for one of a single number.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,141001))', [workspace]);
  const { rows: others } = await tx.query(
    `select 1 from message_invoices where month=$1 and currency=$2 and id is distinct from $3::uuid
       and (channel_id is null or $4::uuid is null or channel_id=$4::uuid) limit 1`,
    [`${month}-01`, currency, id, channel],
  );
  if (others.length) throw new ClientError(409, 'invoiceOverlap');
  const invoice = id ?? crypto.randomUUID();
  await tx.query(
    `insert into message_invoices (workspace_id,id,month,channel_id,currency,reference,added_by) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (workspace_id,id) do update set month=excluded.month,channel_id=excluded.channel_id,currency=excluded.currency,
       reference=excluded.reference`,
    [workspace, invoice, `${month}-01`, channel, currency, reference, actor],
  );
  const kept = lines.filter(({ quantity, amount }) => quantity || amount);
  const covers = (market: string, category: string) =>
    nearest(market === 'unknown' ? null : market, (one) =>
      kept.some((line) => line.market === one && line.category === category),
    );
  // An empty line only carries the reason why something is missing, until the invoice names it after all.
  const gone = (await savedLines(tx, [invoice])).filter(({ market, category, quantity, amount }) =>
    quantity || amount
      ? !kept.some((line) => line.market === market && line.category === category)
      : covers(market, category),
  );
  await tx.query(
    `delete from message_invoice_lines l using jsonb_to_recordset($2::jsonb) x(market text,category text)
     where l.invoice_id=$1 and (l.market,l.category)=(x.market,x.category)`,
    [invoice, JSON.stringify(gone)],
  );
  await tx.query(
    `insert into message_invoice_lines as l (workspace_id,invoice_id,market,category,quantity,amount)
     select $1,$2,x.market,x.category,x.quantity,x.amount from jsonb_to_recordset($3::jsonb) x(market text,category text,quantity int,amount bigint)
     on conflict (workspace_id,invoice_id,market,category) do update set quantity=excluded.quantity,amount=excluded.amount,
       note=null,noted_by=null,noted_at=null where (l.quantity,l.amount)<>(excluded.quantity,excluded.amount)`,
    [workspace, invoice, JSON.stringify(kept)],
  );
  await audit(tx, workspace, actor, 'invoice.saved', invoice, {
    after: { month, currency, lines: kept.length },
  });
}

async function act(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: Exclude<InvoiceAction, { action: 'upload' }>,
) {
  if (action.action === 'save') {
    await save(tx, workspace, actor, action, action.lines);
    return action.month;
  }
  const { month, channel, currency, closed } = await requireInvoice(
    tx,
    action.id,
    action.action !== 'reopen',
  );
  const log = (name: string, after: Record<string, string | number>, note?: string | null) =>
    audit(tx, workspace, actor, `invoice.${name}`, action.id, { after, ...(note && { note }) });
  const compared = async () =>
    compare(
      { channel, currency },
      await savedLines(tx, [action.id]),
      await tallyOf(tx, workspace, `${month}-01`),
      [],
    );
  switch (action.action) {
    case 'explain': {
      const { market, category, note } = action;
      if (!(await compared()).some((line) => line.market === market && line.category === category))
        throw new ClientError(404, 'missing');
      if (note)
        await tx.query(
          `insert into message_invoice_lines (workspace_id,invoice_id,market,category,quantity,amount,note,noted_by,noted_at)
           values ($1,$2,$3,$4,0,0,$5,$6,now()) on conflict (workspace_id,invoice_id,market,category)
           do update set note=excluded.note,noted_by=excluded.noted_by,noted_at=excluded.noted_at`,
          [workspace, action.id, market, category, note, actor],
        );
      else {
        await tx.query(
          'update message_invoice_lines set note=null,noted_by=null,noted_at=null where invoice_id=$1 and market=$2 and category=$3',
          [action.id, market, category],
        );
        await tx.query(
          'delete from message_invoice_lines where invoice_id=$1 and quantity=0 and amount=0 and note is null',
          [action.id],
        );
      }
      await log('explained', { market, category }, note);
      break;
    }
    case 'close': {
      const lines = await compared();
      if (lines.some(({ differs, note }) => differs && !note))
        throw new ClientError(409, 'invoiceUnexplained');
      await tx.query(
        `update message_invoice_lines l set counted=x.counted,expected=x.expected,note=case when x.differs then l.note end,
           noted_by=case when x.differs then l.noted_by end,noted_at=case when x.differs then l.noted_at end
         from jsonb_to_recordset($2::jsonb) x(market text,category text,counted int,expected bigint,differs boolean)
         where l.invoice_id=$1 and (l.market,l.category)=(x.market,x.category)`,
        [action.id, JSON.stringify(lines)],
      );
      await tx.query('update message_invoices set closed_by=$2,closed_at=now() where id=$1', [
        action.id,
        actor,
      ]);
      await log('closed', { month, differences: lines.filter(({ differs }) => differs).length });
      break;
    }
    case 'reopen':
      if (!closed) break;
      await tx.query('update message_invoices set closed_by=null,closed_at=null where id=$1', [action.id]);
      await tx.query('update message_invoice_lines set counted=null,expected=null where invoice_id=$1', [
        action.id,
      ]);
      await log('reopened', { month });
      break;
    case 'remove':
      await tx.query('delete from message_invoice_lines where invoice_id=$1', [action.id]);
      await tx.query('delete from message_invoices where id=$1', [action.id]);
      await log('removed', { month });
  }
  return month;
}

export const readInvoices = (
  actor: string,
  workspace: string,
  { month }: z.infer<typeof invoiceFilters> = {},
) => {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<Invoices> => {
      const { member, mayEdit } = await requireCosts(tx, workspace, actor);
      return read(tx, workspace, member.currency, mayEdit, month);
    },
    'invoices.view',
  );
};

export async function actInvoices(actor: string, workspace: string, action: InvoiceAction) {
  uuid.parse(workspace);
  if (action.action === 'upload') await limit('import', actor);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<Invoices | InvoiceSheet> => {
      const { member, mayEdit } = await requireCosts(tx, workspace, actor);
      if (!mayEdit) throw new ClientError(403, 'denied');
      if (action.action !== 'upload') {
        const month = await act(tx, workspace, actor, action);
        return read(tx, workspace, member.currency, mayEdit, month);
      }
      const { lines, ...sheet } = sheetOf(action);
      const answer = {
        ...sheet,
        lines: lines.slice(0, 20),
        total: lines.length,
        quantity: lines.reduce((sum, { quantity }) => sum + quantity, 0),
        amount: lines.reduce((sum, { amount }) => sum + amount, 0),
      };
      if (sheet.issues.length) return { ...answer, status: 'invalid' };
      if (!action.save) return { ...answer, status: 'ready' };
      await save(tx, workspace, actor, action, lines);
      return { ...answer, status: 'saved' };
    },
    `invoices.${action.action}`,
  );
}
