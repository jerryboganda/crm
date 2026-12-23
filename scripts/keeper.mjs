import { spawn } from 'node:child_process';
import { readFile, rm, statfs, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { sendTrouble } from '../src/mail.ts';
import { poolFor, postgresUrl } from '../src/postgres.ts';
import { backupDue, look, outdated, stampOf } from '../src/watch.ts';

const {
  CRM_MIGRATION_DATABASE_URL: owner,
  CRM_CHAT_DATABASE_URL: chat,
  CRM_BACKUP_REMOTE: remote = '/backups',
  CRM_BACKUP_PASSWORD: password,
  CRM_BACKUP_SALT: salt,
  CRM_OPERATOR_EMAIL: operator,
  CRM_WATCH_APP: app = 'http://app:3000',
  CRM_WATCH_PUBLIC: address,
} = process.env;
const hour = Number(process.env.CRM_BACKUP_HOUR ?? 1);
const keepDays = Number(process.env.CRM_BACKUP_DAYS ?? 30);
const missing = Object.entries({
  CRM_MIGRATION_DATABASE_URL: owner,
  CRM_BACKUP_PASSWORD: password,
  CRM_BACKUP_SALT: salt,
  CRM_OPERATOR_EMAIL: operator,
}).filter(([, value]) => !value);
if (missing.length || !(hour >= 0 && hour < 24) || !(keepDays >= 7)) {
  console.error(
    'The keeper needs',
    missing.map(([name]) => name).join(', ') || 'a valid CRM_BACKUP_HOUR and at least 7 CRM_BACKUP_DAYS',
  );
  process.exit(2);
}
const offServer = !remote.startsWith('/');
const place = process.env.CRM_KEEPER_DIR ?? '/work';
const pool = poolFor(postgresUrl(owner).href, 1);

function command(name, args, { input, env = {}, stdio } = {}) {
  const child = spawn(name, args, {
    env: { ...process.env, ...env },
    stdio: stdio ?? [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });
  let out = '';
  let problem = '';
  if (!stdio) child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr?.on('data', (chunk) => (problem = (problem + chunk).slice(-2000)));
  if (input !== undefined) child.stdin.end(input);
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve(out)
        : reject(new Error(`${name} ${args[0]} stopped with ${code}: ${problem.trim()}`)),
    );
  });
  return { child, done };
}
const run = (name, args, options) => command(name, args, options).done;

/** Tools read the login from their environment, because arguments are visible to every process on the server. */
function login(url, database) {
  const { hostname, port, username, password: secret, pathname } = new URL(url);
  return {
    PGHOST: hostname,
    PGPORT: port || '5432',
    PGUSER: decodeURIComponent(username),
    PGPASSWORD: decodeURIComponent(secret),
    PGDATABASE: database ?? pathname.slice(1),
  };
}

const hidden = async (value) => (await run('rclone', ['obscure', '-'], { input: value })).trim();
const cloud = {
  RCLONE_CONFIG: '/dev/null',
  RCLONE_CONFIG_SAFE_TYPE: 'crypt',
  RCLONE_CONFIG_SAFE_REMOTE: remote,
  RCLONE_CONFIG_SAFE_PASSWORD: await hidden(password),
  RCLONE_CONFIG_SAFE_PASSWORD2: await hidden(salt),
  RCLONE_CONFIG_STORE_TYPE: 's3',
  RCLONE_CONFIG_STORE_PROVIDER: 'SeaweedFS',
  RCLONE_CONFIG_STORE_ENDPOINT: process.env.CRM_S3_ENDPOINT ?? '',
  RCLONE_CONFIG_STORE_ACCESS_KEY_ID: process.env.CRM_S3_ACCESS_KEY ?? '',
  RCLONE_CONFIG_STORE_SECRET_ACCESS_KEY: process.env.CRM_S3_SECRET_KEY ?? '',
};
const rclone = (...args) => run('rclone', [...args, '--stats=0', '--retries=3'], { env: cloud });

async function backup(at) {
  const stamp = stampOf(at);
  const dumps = [['crm.dump', owner], ...(chat ? [['chat.dump', chat]] : [])];
  for (const [file, url] of dumps) {
    const local = `${place}/${file}`;
    await rm(local, { force: true });
    try {
      await run('pg_dump', ['--format=custom', '--file', local], { env: login(url) });
      await rclone('copyto', local, `safe:db/${stamp}/${file}`);
      // Reading the stored copy back is the only proof that it arrived whole and that the password opens it.
      await rclone('check', place, `safe:db/${stamp}`, '--download', '--one-way', '--include', `/${file}`);
      await run('pg_restore', ['--list', local]);
    } finally {
      await rm(local, { force: true });
    }
  }
  for (const [from, name] of [
    [`store:${process.env.CRM_S3_BUCKET}`, 'files'],
    ...(process.env.CRM_CHAT_FILES ? [[process.env.CRM_CHAT_FILES, 'chat-files']] : []),
  ])
    await rclone('sync', from, `safe:${name}/now`, '--backup-dir', `safe:${name}/old/${stamp}`);
  for (const folder of ['db', 'files/old', 'chat-files/old']) {
    const names = await rclone('lsf', `safe:${folder}`, '--dirs-only').catch(() => '');
    for (const name of outdated(names.split('\n').filter(Boolean), keepDays, at))
      await rclone('purge', `safe:${folder}/${name}`);
  }
  return stamp;
}

const copies = async () => (await rclone('lsf', 'safe:db', '--dirs-only')).split('\n').filter(Boolean).sort();
async function chosen(name = 'latest') {
  const all = await copies();
  const found = name === 'latest' ? all.at(-1) : all.find((one) => one === `${name}/`);
  if (!found) throw new Error(`There is no backup named ${name}. "list" shows what there is.`);
  return found.slice(0, -1);
}

/** Replaces one database with a dump from the backup, without the dump ever touching the disk. */
async function bringIn(stamp, dump, url, name) {
  const source = command('rclone', ['cat', `safe:db/${stamp}/${dump}`], {
    env: cloud,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const target = command('pg_restore', ['--exit-on-error', '--dbname', name], {
    env: login(url, name),
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  await Promise.all([pipeline(source.child.stdout, target.child.stdin), source.done, target.done]);
}
async function emptied(url, name) {
  const admin = { env: login(url, 'postgres') };
  await run('psql', ['-qXc', `drop database if exists "${name}" with (force)`], admin);
  await run('psql', ['-qXc', `create database "${name}"`], admin);
}
const databaseOf = (url) => new URL(url).pathname.slice(1);
const spare = 'crm_backup';
const discard = (name) =>
  run('psql', ['-qXc', `drop database if exists "${name}" with (force)`], { env: login(owner, 'postgres') });

/** Puts the newest copy into a spare database and counts what came back. */
async function rehearse(stamp) {
  const name = 'crm_rehearsal';
  await emptied(owner, name);
  try {
    await bringIn(stamp, 'crm.dump', owner, name);
    const url = new URL(owner);
    url.pathname = `/${name}`;
    const copy = poolFor(url.href, 1);
    try {
      const count =
        'select (select count(*) from workspaces)::int businesses,(select count(*) from messages)::int messages';
      return (await copy.query(count)).rows[0];
    } finally {
      await copy.end();
    }
  } finally {
    await discard(name);
  }
}

/** Puts everything back as it was at one backup. The app, the worker and the message server must be stopped. */
async function replaceAll(stamp) {
  for (const [dump, url] of [['crm.dump', owner], ...(chat ? [['chat.dump', chat]] : [])]) {
    const { rows } =
      url === owner
        ? await pool.query(
            "select count(*)::int n from pg_stat_activity where datname=current_database() and usename in ('crm_runtime','crm_identity')",
          )
        : { rows: [{ n: 0 }] };
    if (rows[0].n) throw new Error('The app or the worker is still connected. Stop them first.');
    if (url === owner) await pool.end();
    await emptied(url, databaseOf(url));
    await bringIn(stamp, dump, url, databaseOf(url));
    console.log(`${dump} is back`);
  }
  await rclone('copy', 'safe:files/now', `store:${process.env.CRM_S3_BUCKET}`);
  if (process.env.CRM_CHAT_FILES) await rclone('copy', 'safe:chat-files/now', process.env.CRM_CHAT_FILES);
  console.log('The files are back. Next: node scripts/restore.mjs server');
}

const beat = () =>
  pool.query(
    `insert into worker_beats (name,beat_at) values ('backup',now()) on conflict (name) do update set beat_at=now()`,
  );
const answer = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'manual' });
  return { ok: response.status < 400, body: await response.json().catch(() => ({})) };
};

const file = `${place}/keeper.json`;
const kept = await readFile(file, 'utf8').then(JSON.parse, () => ({}));
const state = {
  watch: { seen: [], told: [], toldAt: 0 },
  backup: { day: '', triedAt: 0 },
  failed: [],
  rehearsed: '',
  ...kept,
};
const save = () => writeFile(file, JSON.stringify(state), { mode: 0o600 });

async function backUp(at) {
  state.backup.triedAt = at.getTime();
  try {
    const stamp = await backup(at);
    state.backup.day = at.toISOString().slice(0, 10);
    state.failed = state.failed.filter((one) => one !== 'backup-failed');
    // A copy beside the original does not survive the loss of the server, so it never counts as today's backup.
    if (offServer) await beat();
    console.log(`Backed up ${stamp}${offServer ? '' : ' on this server only'}`);
    const week = `${at.getUTCFullYear()}-${Math.floor(at.getTime() / 604_800_000)}`;
    if (state.rehearsed !== week)
      try {
        const { businesses, messages } = await rehearse(stamp);
        state.rehearsed = week;
        state.failed = state.failed.filter((one) => one !== 'restore-failed');
        console.log(
          `Restored that copy into a spare database: ${businesses} businesses, ${messages} messages`,
        );
      } catch (error) {
        state.failed = [...new Set([...state.failed, 'restore-failed'])];
        console.error('The restore rehearsal failed.', error.message);
      }
  } catch (error) {
    state.failed = [...new Set([...state.failed, 'backup-failed'])];
    console.error('The backup failed.', error.message);
  }
  await save();
}

async function round() {
  const found = new Set(state.failed);
  if (!offServer) found.add('backup-local');
  await answer(`${app}/api/health/work`).then(
    ({ ok, body }) => {
      if (ok) return;
      if (!Array.isArray(body.problems)) return found.add('app');
      for (const problem of body.problems) if (problem !== 'backup' || offServer) found.add(problem);
    },
    () => found.add('app'),
  );
  if (process.env.CRM_CHATWOOT_URL)
    await answer(`${process.env.CRM_CHATWOOT_URL}/api`).then(
      ({ ok }) => ok || found.add('chat'),
      () => found.add('chat'),
    );
  if (address)
    await answer(`${address}/api/health`).then(
      ({ ok }) => ok || found.add('public'),
      () => found.add('public'),
    );
  const { bavail, blocks, bsize } = await statfs(place);
  if (bavail / blocks < 0.1 || bavail * bsize < 5e9) found.add('disk');
  const { tell, watch } = look(state.watch, [...found], Date.now());
  if (tell) {
    await sendTrouble(operator, `${process.env.APP_ORIGIN}/operator`, tell);
    console.log(
      `Told the operator. Open: ${tell.problems.join(', ') || 'nothing'}. Ended: ${tell.ended.join(', ') || 'nothing'}`,
    );
  }
  state.watch = watch;
  await save();
}

const [once, name, sure] = process.argv.slice(2);
const commands = {
  look: round,
  list: async () =>
    console.log((await copies()).map((one) => one.slice(0, -1)).join('\n') || 'No backup yet'),
  backup: async () => {
    await backUp(new Date());
    if (state.failed.length) process.exitCode = 1;
  },
  open: async () => {
    const stamp = await chosen(name);
    await emptied(owner, spare);
    await bringIn(stamp, 'crm.dump', owner, spare);
    console.log(`${stamp} is open beside the live database. Next: node scripts/restore.mjs look <business>`);
  },
  close: () => discard(spare),
  replace: async () => {
    if (!name || sure !== '--everything') throw new Error('Name a backup and add --everything');
    await replaceAll(await chosen(name));
  },
};
if (once) {
  try {
    if (!commands[once]) throw new Error(`Choose one of: ${Object.keys(commands).join(', ')}`);
    await commands[once]();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
  if (!pool.ended) await pool.end();
  process.exit();
}
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort());
console.log(`Keeper ready. Backups at ${hour}:00 UTC, kept ${keepDays} days.`);
while (!stop.signal.aborted) {
  const at = new Date();
  if (backupDue(state.backup, hour, at)) await backUp(at);
  await round().catch((error) => console.error('This look failed.', error.message));
  await new Promise((done) => {
    const wait = setTimeout(done, 300_000);
    stop.signal.addEventListener('abort', () => (clearTimeout(wait), done()), { once: true });
  });
}
await pool.end();
