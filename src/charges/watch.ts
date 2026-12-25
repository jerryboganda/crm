import { ar, en } from '../../app/language.ts';
import { audit } from '../access.ts';
import { pushKeys } from '../config.ts';
import { scoped, type Transaction } from '../db.ts';
import { addressesOf } from '../identity.ts';
import { enqueue, type Job } from '../jobs.ts';
import { sendMail } from '../mail.ts';
import { homeOf } from '../places.ts';
import { queueAlerts, ringAbout } from '../push.ts';
import {
  costOf,
  freeReplies,
  microsPerMinor,
  monthAt,
  onTheWay,
  spendingRules,
  tallyOf,
  within,
} from './tally.ts';

/** 0 nothing to say, 1 past the share managers asked to hear about, 2 at the limit, where paid follow-ups wait. */
export type Level = 0 | 1 | 2;

/** Where this month stands against its limit. */
export async function standingOf(tx: Transaction, workspace: string) {
  const rules = await spendingRules(tx);
  const month = await monthAt(tx, workspace);
  if (rules.cap === null || !rules.currency)
    return { rules, month, spent: 0, leaving: 0, held: 0, level: 0 as Level };
  const spent =
    costOf(await tallyOf(tx, workspace, month)).amounts.find(({ currency }) => currency === rules.currency)
      ?.amount ?? 0;
  // One held back looks again an hour later, so one due sooner than that into a new month was held by the old one.
  const { rows } = await tx.query<{ held: number }>(
    `select count(*)::int held from outreach o join workspaces w on w.id=o.workspace_id where o.state='scheduled'
       and o.reason='spendCap' and o.due_at>=($1::date+interval '1 hour') at time zone w.time_zone`,
    [month],
  );
  const cap = rules.cap * microsPerMinor(rules.currency);
  // The last message that does not fit reaches the limit too, although a little of the money is left.
  const level: Level = spent >= cap || rows[0].held ? 2 : spent * 100 >= cap * rules.warn_share ? 1 : 0;
  return {
    rules,
    month,
    spent,
    leaving: await onTheWay(tx, workspace, rules.currency),
    held: rows[0].held,
    level,
  };
}

/** After a new limit or price, an old warning may no longer hold, and the next one has to be told again. */
export async function calmDown(tx: Transaction, workspace: string) {
  const { month, level } = await standingOf(tx, workspace);
  await tx.query('update message_months set told=least(told,$2::smallint) where month=$1::date', [
    month,
    level,
  ]);
}

const charged = (rule: string, month: string, zone: string) =>
  `exists (select 1 from message_charges c where (c.workspace_id,c.channel_id)=(h.workspace_id,h.id) and c.exempt is null
     and ${within('c.delivered_at', month, zone)} and ${rule})`;
/** Whether an invoice of this month is still open, or a number that cost something stands on none. */
const uncompared = (month: string, zone: string) => `(
  exists (select 1 from message_invoices i where i.month=${month} and i.closed_at is null)
  or exists (select 1 from channels h where h.kind='whatsapp'
    and not exists (select 1 from message_invoices i where i.month=${month} and coalesce(i.channel_id,h.id)=h.id)
    and (${charged("c.category<>'service'", month, zone)}
      or ${charged(`c.category='service' offset ${freeReplies(month)}`, month, zone)})))`;

/** What Today says about WhatsApp costs, to people who may do something about them. The round has worked it out. */
export async function spendingNotice(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<{ level: Level; invoice: string | null }>(
    `select coalesce((select told from message_months where month=f.first),0) "level",
       (select to_char(p.month,'YYYY-MM') from message_months p where p.month=(f.first-interval '1 month')::date
          and p.invoice_asked_at is not null and ${uncompared('p.month', 'w.time_zone')}) invoice
     from workspaces w cross join lateral (select date_trunc('month',now() at time zone w.time_zone)::date first) f
     where w.id=$1 and current_setting('crm.scope',true)='all'`,
    [workspace],
  );
  return rows[0] && (rows[0].level || rows[0].invoice) ? rows[0] : null;
}

let nextRound = 0;
export async function scheduleCharges(clock = Date.now()) {
  if (clock < nextRound) return;
  nextRound = clock + 10 * 60_000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string }>('select workspace_id from charged_workspaces()'),
  );
  for (const { workspace_id } of rows)
    await scoped('', workspace_id, (tx) => enqueue(tx, workspace_id, 'charges.watch', workspace_id));
}

/** Providers close a month a little after it ends, so nobody is asked for an invoice that does not exist yet. */
const invoiceDay = 3;

export async function watchCharges({ workspace_id: workspace }: Job) {
  await scoped('', workspace, async (tx) => {
    const { month, level } = await standingOf(tx, workspace);
    if (level) {
      const { rows } = await tx.query(
        `insert into message_months as m (workspace_id,month,told) values ($1,$2,$3)
         on conflict (workspace_id,month) do update set told=excluded.told where m.told<excluded.told returning 1`,
        [workspace, month, level],
      );
      if (rows.length)
        await enqueue(tx, workspace, 'charges.tell', `${level === 2 ? 'full' : 'near'}:${month}`);
    }
    // A month that cost nothing needs no comparison, and one that was compared needs no reminder.
    const { rows: asked } = await tx.query<{ month: string }>(
      `insert into message_months as m (workspace_id,month,invoice_asked_at)
       select $1,p.month,now() from (select ($2::date-interval '1 month')::date "month") p join workspaces w on w.id=$1
       where now() at time zone w.time_zone>=$2::date+${invoiceDay - 1}
         and exists (select 1 from message_prices) and ${uncompared('p.month', 'w.time_zone')}
       on conflict (workspace_id,month) do update set invoice_asked_at=now() where m.invoice_asked_at is null
       returning month::text "month"`,
      [workspace, month],
    );
    if (asked.length) await enqueue(tx, workspace, 'charges.tell', `invoice:${asked[0].month}`);
  });
}

const purposes = { near: 'spending-near', full: 'spending-full', invoice: 'invoice-compare' } as const;

const mayLimit = "revoked_at is null and (role='owner' or (role='manager' and scope<>'teams'))";

/** Everyone who may change the limit hears about it: owners, and managers of the whole business. */
export async function tellSpending({ workspace_id: workspace, subject, attempts }: Job) {
  const [about, month] = subject.split(':') as [keyof typeof purposes, string];
  const found = await scoped('', workspace, async (tx) => {
    // A limit raised while this waited needs no warning.
    if (about !== 'invoice') {
      const now = await standingOf(tx, workspace);
      if (now.month !== month || now.level < (about === 'full' ? 2 : 1)) return;
    }
    const { rows } = await tx.query<{ name: string; people: string[] }>(
      `select w.name,array(select user_id from memberships where workspace_id=w.id and ${mayLimit}) people from workspaces w where w.id=$1`,
      [workspace],
    );
    // Phones once, because a mail server in trouble would make this run again. An invoice to compare can wait for Today.
    const rings = about !== 'invoice' && attempts === 1 && !!pushKeys();
    return {
      ...rows[0],
      phones: rings ? await queueAlerts(tx, workspace, subject, rows[0].people, 'push.spending') : 0,
      url: `${await homeOf(tx)}/settings/${about === 'invoice' ? `invoices?month=${month.slice(0, 7)}` : 'costs'}`,
    };
  });
  if (!found) return;
  let told = found.phones > 0;
  try {
    for (const email of await addressesOf(found.people))
      told = (await sendMail(purposes[about], email, found.url, found.name, '')) || told;
  } finally {
    if (told) await scoped('', workspace, (tx) => audit(tx, workspace, 'system', 'spending.told', subject));
  }
}

export const sendSpending = (job: Job, clock?: Date) =>
  ringAbout(
    job,
    async (tx, code, { user_id: person, locale }) => {
      const { workspace_id: workspace } = job;
      const [about, month] = code.split(':');
      const now = await standingOf(tx, workspace);
      // The limit was raised meanwhile, or it is reached and the other notice says so.
      if (now.month !== month || now.level !== (about === 'full' ? 2 : 1)) return;
      const { rows } = await tx.query<{ name: string }>(
        `select w.name from workspaces w where w.id=$1
           and exists (select 1 from memberships where workspace_id=w.id and user_id=$2 and ${mayLimit})`,
        [workspace, person],
      );
      const t = { en, ar }[locale];
      return (
        rows[0] && {
          title: rows[0].name,
          body: about === 'full' ? t.spendingFull : t.spendingNear,
          url: `/settings/costs?workspace=${workspace}`,
          tag: `${workspace} spending`,
        }
      );
    },
    clock,
  );
