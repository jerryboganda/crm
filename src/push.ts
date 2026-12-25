import { generateRequestDetails } from 'web-push';
import { ar, en } from '../app/language.ts';
import { membership } from './access.ts';
import { quietUntil } from './calendar.mjs';
import { pushKeys } from './config.ts';
import { local } from './connector.ts';
import { noticesFor } from './conversation-actions.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { deviceFor, forgetDevice } from './devices.ts';
import { enqueue, type Job } from './jobs.ts';
import { noticeKind } from './notice-kinds.ts';
import { call } from './outbound.ts';
import { digestOf } from './tokens.ts';

/** Only an owner can reconnect a channel or repair their own website. Support looks after the rest. */
export const ownersFix = ['channel', 'website'];

const language = { en, ar };
/** After this many tries the notice is old, and a push service in trouble is not trouble of ours. */
const tries = 5;
/** How long a phone that is switched off may still get it. */
const keepFor = 4 * 3600;
const longest = 140;

export type Device = NonNullable<Awaited<ReturnType<typeof deviceFor>>>;
/** What a phone is told. `public/sw.js` reads it. */
export type Shown = { title: string; body: string; url: string; tag: string };

/** The ones who sent it are named by their own address, so a push service knows whom to ask. */
const sender = () => (origin.startsWith('https:') ? origin : 'mailto:nobody@example.test');

async function deliver(job: Job, id: string, { address, locale }: Device, shown: Shown) {
  let request;
  try {
    request = generateRequestDetails(
      address,
      JSON.stringify({ ...shown, lang: locale, dir: locale === 'ar' ? 'rtl' : 'ltr' }),
      {
        vapidDetails: { subject: sender(), ...pushKeys()! },
        TTL: keepFor,
        urgency: 'high',
        topic: digestOf(shown.tag).slice(0, 32),
      },
    );
  } catch {
    // Its key is not a key, so nothing can ever be written for it.
    return void (await forgetDevice(id));
  }
  const { endpoint, method, headers, body } = request;
  const status = await call(
    endpoint,
    { method, body, headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)])) },
    { trusted: local(endpoint), maximum: 10_000, timeout: 5000 },
  ).then(
    (answer) => answer.status,
    () => 0,
  );
  if (status >= 200 && status < 300) return;
  // The browser's own service says that this device is gone.
  if (status === 404 || status === 410) return void (await forgetDevice(id));
  const passing = !status || status === 429 || status >= 500;
  if (passing && job.attempts < tries) throw new Error(`The push service answered ${status || 'nothing'}`);
  console.error('A phone was not told', status || 'no answer');
}

const later = (tx: Transaction, { workspace_id, kind, subject }: Job, seconds: number) =>
  enqueue(tx, workspace_id, kind, subject, Math.max(1, Math.ceil(seconds)));
/** Seconds until this person wants to hear anything, or 0. */
const quietFor = ({ choices: { quiet } }: Device, clock: Date) => {
  const until = quiet && quietUntil(clock.toISOString(), quiet.timeZone, quiet.from, quiet.until);
  return until ? (Date.parse(until) - clock.getTime()) / 1000 : 0;
};
const cut = (text: string) => {
  const signs = [...text.replace(/\s+/g, ' ').trim()];
  return signs.length > longest ? `${signs.slice(0, longest).join('').trimEnd()}…` : signs.join('');
};

/**
 * Tells one device about one chat. The job was made when something happened, so everything is asked again now: the
 * device, the person's place in the business, whether they may open the chat, and whether there is still news in it.
 */
export async function sendNotice(job: Job, clock = new Date()) {
  const { workspace_id: workspace, subject } = job;
  const [id, conversation] = subject.split(' ');
  const device = pushKeys() && (await deviceFor(id));
  if (!device || (device.place && device.place !== workspace)) return;
  const { user_id: person, locale, choices } = device;
  const shown = await scoped(person, workspace, async (tx): Promise<Shown | undefined> => {
    const { rows: works } = await tx.query(
      'select 1 from memberships where workspace_id=$1 and user_id=$2 and revoked_at is null',
      [workspace, person],
    );
    if (!works.length) return;
    const member = await membership(tx, workspace, person);
    const [notice] = (await noticesFor(tx, person, member, conversation)).filter(
      ({ kind }) => !choices.muted.includes(noticeKind(kind).group),
    );
    if (!notice) return;
    const wait = quietFor(device, clock);
    if (wait) return void (await later(tx, job, wait));
    // It is open in front of them. The phone rings only if they leave without reading it.
    const { rows: open } = await tx.query<{ seconds: number }>(
      `select extract(epoch from here_until-now())::float seconds from conversation_presence
       where conversation_id=$1 and user_id=$2 and here_until>now()`,
      [conversation, person],
    );
    if (open.length) return void (await later(tx, job, open[0].seconds + 1));

    const { words: key, page } = noticeKind(notice.kind);
    const words = language[locale][key] as string;
    const link = new URLSearchParams({
      workspace,
      ...(notice.message && { message: notice.message }),
    });
    const target = { url: `${page ?? `/inbox/${conversation}`}?${link}`, tag: conversation };
    const { rows } = await tx.query<{ names: boolean; text: string | null }>(
      `select w.names_in_notices names,(select text from messages where id=$2 and $3='message') text
       from workspaces w where w.id=$1`,
      [workspace, notice.message, notice.kind],
    );
    // A device whose sign-in ran out may be in anyone's hands by now.
    if (!rows[0].names || !notice.name || !device.signed_in)
      return { title: words, body: member.name, ...target };
    return { title: cut(notice.name), body: cut(rows[0].text ?? '') || words, ...target };
  });
  if (shown) await deliver(job, id, device, shown);
}

/** Asks for the phones of these people to ring about trouble in one business, and says how many will. */
export const queueAlerts = async (
  tx: Transaction,
  workspace: string,
  code: string,
  people: string[],
  kind: 'push.alert' | 'push.spending' = 'push.alert',
) =>
  (
    await tx.query(
      `insert into jobs (workspace_id,kind,subject) select $1,$4,device||' '||$2 from push_targets($3)
       on conflict (workspace_id,kind,subject) do update
         set run_at=now(),attempts=0,failed_at=null,last_error=null,id=gen_random_uuid() returning 1`,
      [workspace, code, people, kind],
    )
  ).rows.length;

/** Rings one device about trouble. `say` asks once more whether it still holds and still concerns this person. */
export async function ringAbout(
  job: Job,
  say: (tx: Transaction, code: string, device: Device) => Promise<Shown | undefined>,
  clock = new Date(),
) {
  const { workspace_id: workspace, subject } = job;
  const [id, code] = subject.split(' ');
  const device = pushKeys() && (await deviceFor(id));
  if (!device || (device.place && device.place !== workspace)) return;
  if (device.choices.muted.includes('trouble')) return;
  const shown = await scoped('', workspace, async (tx) => {
    const words = await say(tx, code, device);
    const wait = words && quietFor(device, clock);
    if (wait) return void (await later(tx, job, wait));
    return words;
  });
  if (shown) await deliver(job, id, device, shown);
}

export const sendAlert = (job: Job, clock?: Date) =>
  ringAbout(
    job,
    async (tx, code, { user_id: person, place, locale }) => {
      const { workspace_id: workspace } = job;
      const { rows } = await tx.query<{ name: string; owner: boolean; operator: boolean }>(
        `select w.name,exists(select 1 from memberships where workspace_id=$1 and user_id=$2 and role='owner'
           and revoked_at is null) owner,$2 in (select user_id from operators_to_tell()) operator
       from workspaces w,health_alerts a where w.id=$1 and a.code=$3 and a.cleared_at is null`,
        [workspace, person, code],
      );
      const [found] = rows;
      const owner = found?.owner && ownersFix.includes(code);
      if (!owner && !(found?.operator && !place)) return;
      const text = language[locale][`trouble_${code}` as keyof typeof en] ?? language[locale].noticeOther;
      return {
        title: found.name,
        body: text as string,
        url: owner ? `/today?workspace=${workspace}` : '/operator',
        tag: `${workspace} ${code}`,
      };
    },
    clock,
  );
