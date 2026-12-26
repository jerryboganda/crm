import { z } from 'zod';
import { audit } from './access.ts';
import { requireOwner } from './channel-account.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { openIssue, settleIssues } from './issues.ts';
import { enqueue, type Job } from './jobs.ts';
import { limit } from './limits.ts';
import { adDays, lookAtAccount, sameDays, tooMuch, type AdDay } from './meta-ads.ts';
import { MetaCommentError } from './meta-comments.ts';
import { accountFamily } from './reports/costs.ts';
import { campaignFor, unitFor, unitList, type Unit } from './reports/spend.ts';
import { open, seal } from './vault.ts';

const sealFor = (workspace: string, account: string) => `ads:${workspace}:${account}`;
const issueOf = (id: string) => `ads:${id}`;

export const adAccountAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      /** Ads Manager shows the number alone, and its address has `act_` before it. */
      account: z
        .string()
        .trim()
        .regex(/^(act_)?\d{5,30}$/)
        .transform((value) => value.replace('act_', '')),
      /** Left out while the stored one stays. */
      token: z.string().trim().min(20).max(1000).optional(),
      from: z.iso.date(),
    })
    .strict(),
  z.object({ action: z.literal('refresh'), id: uuid }).strict(),
  /** Ends the reading and forgets the key. What was read stays. */
  z.object({ action: z.literal('stop'), id: uuid }).strict(),
  z.object({ action: z.literal('remove'), id: uuid }).strict(),
]);
export type AdAccountAction = z.infer<typeof adAccountAction>;

export type AdFailure = 'token' | 'permission' | 'gone' | 'refused' | 'busy';
/** Nothing changes for these until a person does something about them. */
const lasting: string[] = ['token', 'permission', 'gone', 'refused'];
const failureOf = (error: MetaCommentError): AdFailure =>
  lasting.includes(error.kind) ? (error.kind as AdFailure) : 'busy';
const said = {
  token: 'adToken',
  permission: 'adPermission',
  gone: 'adGone',
  refused: 'adRefused',
  busy: 'adBusy',
} as const;

const todayIn = (zone: string) => Temporal.Now.plainDateISO(zone);
/**
 * The first day Meta still tells about. It keeps days for 37 months, and hours, which days on another clock are made of,
 * for 13.
 */
export function earliestDay(zone: string, home: string) {
  const today = todayIn(home);
  const same = sameDays(today.subtract({ months: 12 }).toString(), today.toString(), zone, home);
  return today.subtract({ months: same ? 36 : 12 }).toString();
}

type Stored = { id: string; secret: string | null };

async function save(actor: string, workspace: string, given: Extract<AdAccountAction, { action: 'save' }>) {
  await limit('connection', actor);
  const known = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const { rows } = await tx.query<Stored>('select id,secret from ad_accounts where account=$1', [
        given.account,
      ]);
      return rows[0];
    },
    'ads.save',
  );
  const key = given.token ?? (known?.secret && (await open(sealFor(workspace, given.account), known.secret)));
  if (!key) throw new ClientError(400, 'conversionTokenNeeded');
  const look = await lookAtAccount(given.account, key).catch((error) => {
    if (!(error instanceof MetaCommentError)) throw error;
    throw new ClientError(409, said[failureOf(error)]);
  });
  const secret = await seal(sealFor(workspace, given.account), key);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const { rows: homes } = await tx.query<{ time_zone: string }>(
        'select time_zone from workspaces where id=$1',
        [workspace],
      );
      const home = homes[0].time_zone;
      if (given.from < earliestDay(look.zone, home) || given.from > todayIn(home).toString())
        throw new ClientError(400, 'adFirstDay');
      const { rows } = await tx.query<{ id: string }>(
        `insert into ad_accounts (workspace_id,account,name,currency,time_zone,secret,from_day,changed_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (workspace_id,account) do update set name=excluded.name,
           currency=excluded.currency,time_zone=excluded.time_zone,secret=excluded.secret,from_day=excluded.from_day,
           changed_by=excluded.changed_by,changed_at=now(),ended_at=null,failure=null returning id`,
        [workspace, given.account, look.name, look.currency, look.zone, secret, given.from, actor],
      );
      const { id } = rows[0];
      await settleIssues(tx, 'connection', issueOf(id), 'Working again');
      await enqueue(tx, workspace, 'ads.sync', id);
      await audit(tx, workspace, actor, 'ads.saved', id, {
        after: { account: given.account, from: given.from, newToken: !!given.token },
      });
      return { id };
    },
    'ads.save',
  );
}

export async function actAdAccounts(actor: string, workspace: string, action: AdAccountAction) {
  uuid.parse(workspace);
  if (action.action === 'save') return save(actor, workspace, action);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const { rows } = await tx.query<{ ended: boolean }>(
        'select ended_at is not null ended from ad_accounts where id=$1 for update',
        [action.id],
      );
      if (!rows[0]) throw new ClientError(404, 'missing', { subject: action.id });
      if (action.action === 'refresh') {
        if (rows[0].ended) throw new ClientError(409, 'adEnded');
        await enqueue(tx, workspace, 'ads.sync', action.id);
        return { id: action.id };
      }
      await tx.query("delete from jobs where kind='ads.sync' and subject=$1", [action.id]);
      await settleIssues(tx, 'connection', issueOf(action.id), 'Disconnected');
      await tx.query(
        `update ad_accounts set ended_at=coalesce(ended_at,now()),secret=null,failure=null,changed_by=$2,changed_at=now()
         where id=$1`,
        [action.id, actor],
      );
      if (action.action === 'remove') {
        await tx.query('delete from ad_spend where account_id=$1', [action.id]);
        await tx.query('delete from ad_spend_days where account_id=$1', [action.id]);
      }
      await audit(tx, workspace, actor, action.action === 'stop' ? 'ads.stopped' : 'ads.removed', action.id);
      return { id: action.id };
    },
    `ads.${action.action}`,
  );
}

export type AdAccount = {
  id: string;
  account: string;
  name: string;
  currency: string;
  zone: string;
  from: string;
  syncedAt: string | null;
  triedAt: string | null;
  failure: AdFailure | null;
  ended: boolean;
  /** Days that are over, that were asked for and that did not arrive yet. */
  open: number;
  /** Whether a reading waits or runs now. */
  busy: boolean;
  /** Whether its days begin at other moments, so that its hours are put on the business's own days. */
  shifted: boolean;
  days: number;
};

export const readAdAccounts = (actor: string, workspace: string) =>
  scoped(
    actor,
    uuid.parse(workspace),
    async (tx) => {
      const { rows: homes } = await tx.query<{ time_zone: string }>(
        'select time_zone from workspaces where id=$1',
        [workspace],
      );
      await requireOwner(tx, workspace, actor);
      const home = homes[0].time_zone;
      const { rows } = await tx.query<Omit<AdAccount, 'shifted'>>(
        `select a.id,a.account,a.name,a.currency,a.time_zone zone,a.from_day::text "from",a.synced_at "syncedAt",
           a.tried_at "triedAt",a.failure,a.ended_at is not null ended,
           (select count(*)::int from ad_spend_days d where d.account_id=a.id) days,
           case when a.ended_at is null then (select count(*)::int
             from generate_series(a.from_day::timestamp,(now() at time zone $1)::date-interval '1 day',interval '1 day') g(day)
             where not exists (select 1 from ad_spend_days d where d.account_id=a.id and d.day=g.day::date and d.time_zone=$1
               and d.read_at>=(d.day+1)::timestamp at time zone $1)) else 0 end open,
           exists (select 1 from jobs j where j.kind='ads.sync' and j.subject=a.id::text and j.failed_at is null) busy
         from ad_accounts a where a.ended_at is null or exists (select 1 from ad_spend_days d where d.account_id=a.id)
         order by a.ended_at is not null,a.name,a.id`,
        [home],
      );
      const today = todayIn(home);
      return {
        zone: home,
        today: today.toString(),
        accounts: rows.map((row): AdAccount => ({
          ...row,
          shifted: !sameDays(today.subtract({ months: 12 }).toString(), today.toString(), row.zone, home),
        })),
      };
    },
    'ads.read',
  );
export type AdAccounts = Awaited<ReturnType<typeof readAdAccounts>>;

let nextRound = 0;
/** Finds the accounts that were not read for some hours. */
export async function scheduleAds(clock = Date.now()) {
  if (clock < nextRound) return;
  nextRound = clock + 60_000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string; id: string }>('select workspace_id,id from due_ad_accounts()'),
  );
  for (const { workspace_id, id } of rows)
    await scoped('', workspace_id, (tx) =>
      tx.query(
        `insert into jobs (workspace_id,kind,subject) values ($1,'ads.sync',$2)
         on conflict (workspace_id,kind,subject) do update
           set run_at=now(),attempts=0,failed_at=null,last_error=null,id=gen_random_uuid()
           where jobs.failed_at<now()-interval '1 hour'`,
        [workspace_id, id],
      ),
    );
}

type Reading = {
  id: string;
  account: string;
  secret: string;
  zone: string;
  from: string;
  home: string;
};
type Span = { since: string; until: string };

/** Meta corrects a day for four weeks, so a day is final when it was read after them. */
const correctedFor = 28;
const longest = 7;

/** The days to read now: the ones that are missing, the ones Meta still corrects, and always yesterday and today. */
async function wanted(tx: Transaction, { id, zone, from, home }: Reading) {
  const earliest = earliestDay(zone, home);
  const { rows } = await tx.query<{ day: string }>(
    `select g.day::date::text "day" from (select (now() at time zone $2)::date today) t
       cross join generate_series($3::date::timestamp,t.today::timestamp,interval '1 day') g(day)
       left join ad_spend_days d on d.account_id=$1 and d.day=g.day::date and d.time_zone=$2
     where d.day is null or d.day>=t.today-1 or d.read_at<(d.day+1)::timestamp at time zone $2
       or d.read_at<least(t.today,d.day+$4::int+1)::timestamp at time zone $2
     order by g.day desc`,
    [id, home, from > earliest ? from : earliest, correctedFor],
  );
  const found: Span[] = [];
  for (const { day } of rows) {
    const last = found.at(-1);
    const next = last && Temporal.PlainDate.from(day).add({ days: 1 }).toString() === last.since;
    if (next && Temporal.PlainDate.from(day).until(last.until).days < longest) last.since = day;
    else found.push({ since: day, until: day });
  }
  return found;
}

/** The campaign of an account. Meta allows two with one name, and here the second carries its id as well. */
async function campaignOf(tx: Transaction, workspace: string, { id, name }: AdDay['campaign']) {
  const { rows } = await tx.query<{ taken: boolean }>(
    `select exists (select 1 from campaign_keys n join campaign_keys o
         on (o.workspace_id,o.campaign_id)=(n.workspace_id,n.campaign_id) and o.proof='id' and o.key<>$2
           and not exists (select 1 from ad_units u where (u.workspace_id,u.family,u.ref)=(o.workspace_id,o.family,o.key))
         where n.family=$1 and n.key=lower($3::text))
       and not exists (select 1 from campaign_keys where family=$1 and key=$2) taken`,
    [accountFamily, id, name],
  );
  const own = rows[0].taken ? `${name.slice(0, 200 - id.length - 3)} (${id})` : name;
  const campaign = await campaignFor(tx, workspace, { source: accountFamily, campaign: own, id });
  // Somebody renamed it at Meta. One that a person joined from several keeps the name it has.
  await tx.query(
    `update campaigns g set name=$3 where id=$1 and name<>$3
       and exists (select 1 from campaign_keys k where k.campaign_id=g.id and k.family=$4 and k.key=$2 and k.proof='id')
       and (select count(*) from campaign_keys k where k.campaign_id=g.id and k.proof='id' and not exists (
         select 1 from ad_units u where (u.workspace_id,u.family,u.ref)=(k.workspace_id,k.family,k.key)))=1
       and not exists (select 1 from campaigns o where o.family=$4 and lower(o.name)=lower($3) and o.id<>g.id)`,
    [campaign, id, name, accountFamily],
  );
  return campaign;
}

/** Puts these days in place of what was here for them, all at once, so a day is never there twice or in part. */
async function keep(
  workspace: string,
  reading: Reading,
  { since, until }: Span,
  readAt: Date,
  rows: AdDay[],
) {
  return scoped('', workspace, async (tx) => {
    const { rows: live } = await tx.query<{ changed_by: string }>(
      `select a.changed_by from ad_accounts a join workspaces w on w.id=a.workspace_id
       where a.id=$1 and a.ended_at is null and w.time_zone=$2 for update of a`,
      [reading.id, reading.home],
    );
    // Somebody ended the reading or moved the business to another zone meanwhile.
    if (!live[0]) return false;
    // A file that comes in at the same moment makes campaigns of its own.
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 28001))', [workspace]);
    const { rows: units } = await tx.query<Unit>(
      `select id,campaign_id,level,parent_id,family,ref,name from ad_units where family=$1 order by name,id`,
      [accountFamily],
    );
    const known = unitList(units);
    const campaigns = new Map<string, string>();
    const places = new Map<string, { campaign: string; set: string; ad: string }>();
    for (const { campaign, set, ad } of rows) {
      if (places.has(ad.id)) continue;
      const owner = campaigns.get(campaign.id) ?? (await campaignOf(tx, workspace, campaign));
      campaigns.set(campaign.id, owner);
      const about = { campaign_id: owner, family: accountFamily };
      const parent = await unitFor(
        tx,
        workspace,
        { ...about, level: 'set', parent_id: null, ref: set.id, name: set.name },
        known,
      );
      const place = await unitFor(
        tx,
        workspace,
        { ...about, level: 'ad', parent_id: parent, ref: ad.id, name: ad.name },
        known,
      );
      places.set(ad.id, { campaign: owner, set: parent, ad: place });
    }
    await tx.query('delete from ad_spend where account_id=$1 and day between $2 and $3', [
      reading.id,
      since,
      until,
    ]);
    if (rows.length)
      await tx.query(
        `insert into ad_spend (workspace_id,campaign_id,adset_id,ad_id,account_id,day,currency,amount,conversations,purchases,
           purchase_value,updated_at,updated_by)
         select $1,x.campaign,x."set",x.ad,$2,x.day,x.currency,x.amount,x.conversations,x.purchases,x.purchase_value,$3,$4
         from jsonb_to_recordset($5::jsonb) x(campaign uuid,"set" uuid,ad uuid,day date,currency text,amount bigint,
           conversations int,purchases numeric,purchase_value bigint)`,
        [
          workspace,
          reading.id,
          readAt,
          live[0].changed_by,
          JSON.stringify(
            rows.map(({ ad, set: _, campaign: __, ...row }) => ({ ...row, ...places.get(ad.id) })),
          ),
        ],
      );
    await tx.query(
      `insert into ad_spend_days (workspace_id,family,day,account_id,time_zone,read_at)
       select $1,$2,g.day::date,$3,$4,$5 from generate_series($6::date::timestamp,$7::date::timestamp,interval '1 day') g(day)
       on conflict (workspace_id,family,day,account_id) do update set time_zone=excluded.time_zone,read_at=excluded.read_at`,
      [workspace, accountFamily, reading.id, reading.home, readAt, since, until],
    );
    return true;
  });
}

/** What a reading says about its account, unless the owner entered another token meanwhile. */
const settle = (workspace: string, { id, secret }: Reading, failure: AdFailure | null) =>
  scoped('', workspace, async (tx) => {
    const { rows } = await tx.query(
      `update ad_accounts set failure=$2,synced_at=case when $2::text is null then now() else synced_at end
       where id=$1 and secret=$3 returning id`,
      [id, failure, secret],
    );
    if (!rows.length) return;
    if (failure && lasting.includes(failure))
      await openIssue(tx, workspace, { kind: 'connection', subject: issueOf(id), code: 'adsRefused' });
    else if (!failure) await settleIssues(tx, 'connection', issueOf(id), 'Working again');
  });

/** How long one job reads before it lets others have a turn. Far below the time after which a claim is lost. */
const turn = 100_000;

export async function syncAds({ workspace_id: workspace, subject: id }: Job) {
  const begun = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<Reading>(
      `update ad_accounts a set tried_at=now() from workspaces w where a.id=$1 and a.ended_at is null and w.id=a.workspace_id
       returning a.id,a.account,a.secret,a.time_zone zone,a.from_day::text "from",w.time_zone home`,
      [id],
    );
    return rows[0] && { reading: rows[0], left: await wanted(tx, rows[0]) };
  });
  if (!begun) return;
  const { reading, left } = begun;
  const started = Date.now();
  try {
    const key = await open(sealFor(workspace, reading.account), reading.secret);
    while (left.length) {
      if (Date.now() - started > turn)
        return void (await scoped('', workspace, (tx) => enqueue(tx, workspace, 'ads.sync', id)));
      const span = left.shift()!;
      const readAt = new Date();
      let rows: AdDay[];
      try {
        rows = await adDays(
          { account: reading.account, key, zone: reading.zone },
          { ...span, home: reading.home },
        );
      } catch (error) {
        const length = Temporal.PlainDate.from(span.since).until(span.until).days;
        const slow = error instanceof MetaCommentError && error.kind === 'unknown';
        if (!(slow || tooMuch(error)) || !length) throw error;
        // One day at a time then, the newest first as before.
        for (let back = length; back >= 0; back--) {
          const day = Temporal.PlainDate.from(span.until).subtract({ days: back }).toString();
          left.unshift({ since: day, until: day });
        }
        continue;
      }
      if (!(await keep(workspace, reading, span, readAt, rows))) return;
    }
  } catch (error) {
    if (!(error instanceof MetaCommentError)) throw error;
    const failure = failureOf(error);
    await settle(workspace, reading, failure);
    if (failure === 'busy') throw error;
    return;
  }
  await settle(workspace, reading, null);
}
