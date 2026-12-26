import { choicesOf, openAddress } from './devices.ts';
import { quietUntil } from './calendar.mjs';
import { pushKeys, sendsMail } from './config.ts';
import { sendTrouble, troubleWords } from './mail.ts';
import type { Transaction } from './migrations.ts';
import { sendToPhone } from './phone.ts';
import type { Trouble } from './watch.ts';

type Database = Pick<Transaction, 'query'>;
type Person = { id: string; name: string; email: string };

/** Whoever takes the alerts, or everyone who runs the service while nobody was chosen. */
async function peopleToTell(db: Database) {
  const { rows } = await db.query<Person>(
    `select u.id,u.name,u.email from operators_to_tell() o join "user" u on u.id=o.user_id order by u.email`,
  );
  return rows;
}

/** Keeps the list in the service console the same as what was told. */
export async function recordService(
  db: Database,
  open: Trouble[],
  { who = null, details = {} }: { who?: string | null; details?: Partial<Record<Trouble, string>> } = {},
) {
  await db.query(
    'update service_alerts set cleared_at=now() where cleared_at is null and code<>all($1::text[])',
    [open],
  );
  for (const code of open)
    await db.query(
      `insert into service_alerts as a (code,told_to,detail) values ($1,$2,left($3,1000)) on conflict (code) do update
         set opened_at=case when a.cleared_at is null then a.opened_at else now() end,cleared_at=null,
           told_to=coalesce(excluded.told_to,a.told_to),detail=excluded.detail`,
      [code, who, details[code] ?? null],
    );
}

/** Rings the phones of one person, unless they muted trouble or want quiet now. The email waits for them anyway. */
async function ring(db: Database, person: Person, body: Record<'en' | 'ar', string>, origin: string) {
  if (!pushKeys()) return 0;
  const { muted, quiet } = await choicesOf(db, person.id);
  if (muted.includes('trouble')) return 0;
  if (quiet && quietUntil(new Date().toISOString(), quiet.timeZone, quiet.from, quiet.until)) return 0;
  const { rows } = await db.query<{
    id: string;
    endpoint_digest: string;
    sealed: string;
    locale: 'en' | 'ar';
  }>(
    `select id,endpoint_digest,sealed,locale from push_devices
     where user_id=$1 and place is null and seen_at>now()-interval '14 days'`,
    [person.id],
  );
  let rung = 0;
  for (const { id, endpoint_digest, sealed, locale } of rows) {
    const address = await openAddress(endpoint_digest, sealed).catch(() => null);
    if (!address) continue;
    const { answer } = await sendToPhone(
      { address, locale },
      { title: new URL(origin).host, body: body[locale], url: '/operator', tag: 'service' },
      origin,
    );
    if (answer === 'sent') rung++;
    if (answer === 'gone') await db.query('delete from push_devices where id=$1', [id]);
  }
  return rung;
}

/**
 * Tells whoever runs the service that something broke or works again, and says how it reached them. The database may
 * be the part that is down, so then `fallback`, an address from the settings, is told.
 */
export async function tellService(
  db: Database,
  news: { problems: Trouble[]; ended: Trouble[]; details?: Partial<Record<Trouble, string>> },
  { fallback, origin }: { fallback: string; origin: string },
) {
  const known = await peopleToTell(db).catch(() => []);
  const who = known.map(({ name, email }) => name || email).join(', ');
  const first = news.problems[0];
  const more = news.problems.length > 1 ? ` (+${news.problems.length - 1})` : '';
  const body = first
    ? { en: troubleWords[first].en[0] + more, ar: troubleWords[first].ar[0] + more }
    : { en: 'The service works again.', ar: 'عادت الخدمة إلى عملها.' };
  let phones = 0;
  // One phone or address in trouble must not keep the news from the others.
  for (const person of known) phones += await ring(db, person, body, origin).catch(() => 0);
  let mails = 0;
  for (const to of known.length ? known.map(({ email }) => email) : [fallback])
    if (await sendTrouble(to, `${origin}/operator`, { ...news, who: who || to }).catch(() => false)) mails++;
  await recordService(db, news.problems, { who: who || fallback, details: news.details }).catch(() => {});
  // Mail is set up and still nobody was reached. The caller then says it again.
  return { phones, mails, who: who || fallback, lost: sendsMail() && !phones && !mails };
}
