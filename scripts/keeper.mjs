import { spawn } from 'node:child_process';
import { readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { countedWith, countsQuery, differences, missingFrom } from '../src/backup-list.ts';
import { pgTransaction, poolFor, postgresUrl } from '../src/postgres.ts';
import { recordService, tellService } from '../src/service-alerts.ts';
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
  CRM_WAL_DIRS: walDirs = '',
} = process.env;
const hour = Number(process.env.CRM_BACKUP_HOUR ?? 1);
const keepDays = Number(process.env.CRM_BACKUP_DAYS ?? 30);
/** Off where the owner of the installation chose to keep no backups. The watch over the service goes on. */
const copying = process.env.CRM_BACKUPS !== 'off';
const missing = Object.entries({
  CRM_MIGRATION_DATABASE_URL: owner,
  ...(copying && { CRM_BACKUP_PASSWORD: password, CRM_BACKUP_SALT: salt }),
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
const chatPool = chat && walDirs ? poolFor(postgresUrl(chat).href, 1) : null;

/** Point-in-time recovery works while the change log goes out and a base copy from the last day is there. */
async function recoveryWorks() {
  for (const db of [pool, chatPool].filter(Boolean)) {
    const { rows } = await db.query(
      `select coalesce(last_failed_time>coalesce(last_archived_time,'-infinity'),false) stuck from pg_stat_archiver`,
    );
    if (rows[0].stuck) return false;
  }
  for (const dir of walDirs.split(',').filter(Boolean)) {
    const names = (await readdir(`${dir}/base`)).filter((name) => !name.endsWith('partial')).sort();
    const last = names.at(-1);
    if (!last || Date.now() - (await stat(`${dir}/base/${last}/finished`)).mtimeMs > 26 * 3_600_000)
      return false;
  }
  return true;
}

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

const databases = [{ dump: 'crm.dump', url: owner }, ...(chat ? [{ dump: 'chat.dump', url: chat }] : [])];
const databaseOf = (url) => new URL(url).pathname.slice(1);
const ask = async (url, name, query) =>
  (
    await run('psql', ['-qXAtc', query], {
      // Counting what one login may see would give fewer than there are, so that is an error instead.
      env: { ...login(url, name), PGOPTIONS: '-c row_security=off' },
    })
  ).trim();
const countIn = async (url, name, dump) => JSON.parse(await ask(url, name, countsQuery(dump)));

/** A dump only goes back into a server of its own version, so each server is served by its own tools. */
async function tool(name, url) {
  const version = await ask(url, 'postgres', 'show server_version_num');
  return `/usr/lib/postgresql/${Math.floor(Number(version) / 10_000)}/bin/${name}`;
}

const hidden = async (value) => (await run('rclone', ['obscure', '-'], { input: value })).trim();
const cloud = {
  RCLONE_CONFIG: '/dev/null',
  RCLONE_CONFIG_SAFE_TYPE: 'crypt',
  RCLONE_CONFIG_SAFE_REMOTE: remote,
  RCLONE_CONFIG_SAFE_PASSWORD: password ? await hidden(password) : '',
  RCLONE_CONFIG_SAFE_PASSWORD2: salt ? await hidden(salt) : '',
  RCLONE_CONFIG_STORE_TYPE: 's3',
  RCLONE_CONFIG_STORE_PROVIDER: 'SeaweedFS',
  RCLONE_CONFIG_STORE_ENDPOINT: process.env.CRM_S3_ENDPOINT ?? '',
  RCLONE_CONFIG_STORE_ACCESS_KEY_ID: process.env.CRM_S3_ACCESS_KEY ?? '',
  RCLONE_CONFIG_STORE_SECRET_ACCESS_KEY: process.env.CRM_S3_SECRET_KEY ?? '',
};
const rclone = (...args) => run('rclone', [...args, '--stats=0', '--retries=3'], { env: cloud });

/** Puts one file into the backup. Reading it back is the only proof that it arrived whole and that the password opens it. */
async function store(stamp, file) {
  await rclone('copyto', `${place}/${file}`, `safe:db/${stamp}/${file}`);
  await rclone('check', place, `safe:db/${stamp}`, '--download', '--one-way', '--include', `/${file}`);
}

/** Dumps one database and counts what the dump holds, both on the same view of it. */
async function dumpTo(local, { dump, url }) {
  const program = await tool('pg_dump', url);
  const counting = poolFor(url, 1);
  try {
    return await pgTransaction(counting, (tx) =>
      countedWith(tx, dump, (snapshot) =>
        run(program, ['--format=custom', `--snapshot=${snapshot}`, '--file', local], { env: login(url) }),
      ),
    );
  } finally {
    await counting.end();
  }
}

const listFile = 'list.json';
async function backup(at) {
  const stamp = stampOf(at);
  const list = { stamp, dumps: {}, files: [] };
  for (const one of databases) {
    const { dump: file, url } = one;
    const local = `${place}/${file}`;
    await rm(local, { force: true });
    try {
      list.dumps[file] = await dumpTo(local, one);
      list.files.push({ name: file, bytes: (await stat(local)).size });
      await store(stamp, file);
      await run(await tool('pg_restore', url), ['--list', local]);
    } finally {
      await rm(local, { force: true });
    }
  }
  await writeFile(`${place}/${listFile}`, JSON.stringify(list), { mode: 0o600 });
  await store(stamp, listFile);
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
  return list;
}

const copies = async () => (await rclone('lsf', 'safe:db', '--dirs-only')).split('\n').filter(Boolean).sort();
async function chosen(name = 'latest') {
  const all = await copies();
  const found = name === 'latest' ? all.at(-1) : all.find((one) => one === `${name}/`);
  if (!found) throw new Error(`There is no backup named ${name}. "list" shows what there is.`);
  return found.slice(0, -1);
}

const discard = (url, name) => ask(url, 'postgres', `drop database if exists "${name}" with (force)`);

/** Fills a new database from the backup, without the dump ever touching the disk. */
async function bringIn(stamp, { dump, url }, name) {
  await discard(url, name);
  await ask(url, 'postgres', `create database "${name}"`);
  const source = command('rclone', ['cat', `safe:db/${stamp}/${dump}`], {
    env: cloud,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const target = command(await tool('pg_restore', url), ['--exit-on-error', '--dbname', name], {
    env: login(url, name),
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  await Promise.all([pipeline(source.child.stdout, target.child.stdin), source.done, target.done]);
}
const spare = 'crm_backup';

/** The list that was stored with a backup. Those made before lists existed have none. */
async function listOf(stamp) {
  const names = (await rclone('lsf', `safe:db/${stamp}`)).split('\n');
  return names.includes(listFile) ? JSON.parse(await rclone('cat', `safe:db/${stamp}/${listFile}`)) : null;
}
const inWords = (counts) =>
  Object.entries(counts)
    .map(([name, count]) => `${name} ${count}`)
    .join(', ');

/** Puts the newest copies into spare databases and compares what came back with the list that was stored beside them. */
async function rehearse(stamp) {
  const list = await listOf(stamp);
  if (!list) throw new Error('The backup has no list of what it holds');
  const same = [];
  const wrong = [];
  for (const one of databases) {
    const name = `${databaseOf(one.url)}_rehearsal`;
    try {
      await bringIn(stamp, one, name);
      const found = await countIn(one.url, name, one.dump);
      const differs = differences(list.dumps[one.dump] ?? {}, found);
      if (differs.length) wrong.push(`${one.dump}: ${differs.join('; ')}`);
      else same.push(`${one.dump}: ${inWords(found)}`);
    } finally {
      await discard(one.url, name);
    }
  }
  if (wrong.length) throw new Error(`Other numbers came back. ${wrong.join('. ')}`);
  return same.join('. ');
}

/** Puts everything back as it was at one backup. The app, the worker and the message server must be stopped. */
async function replaceAll(stamp) {
  await pool.end();
  for (const { url } of databases) {
    const connected = await ask(
      url,
      'postgres',
      `select count(*) from pg_stat_activity where datname='${databaseOf(url)}'`,
    );
    if (connected !== '0') throw new Error('Something still uses the databases. Stop the services first.');
  }
  const list = await listOf(stamp);
  if (!list) console.log('This backup is older than the lists, so its numbers cannot be compared.');
  // Every copy has to come back whole before the first live database goes.
  for (const one of databases) {
    const name = `${databaseOf(one.url)}_incoming`;
    try {
      await bringIn(stamp, one, name);
      const found = await countIn(one.url, name, one.dump);
      const differs = list ? differences(list.dumps[one.dump] ?? {}, found) : [];
      if (differs.length) throw new Error(`Other numbers came back. ${differs.join('; ')}`);
      console.log(`${one.dump} came back whole. ${inWords(found)}`);
    } catch (error) {
      for (const { url } of databases) await discard(url, `${databaseOf(url)}_incoming`);
      throw new Error(`Nothing was replaced. ${error.message}`, { cause: error });
    }
  }
  for (const { url } of databases) {
    const name = databaseOf(url);
    await discard(url, name);
    await ask(url, 'postgres', `alter database "${name}_incoming" rename to "${name}"`);
  }
  for (const [folder, to] of [
    ['files', `store:${process.env.CRM_S3_BUCKET}`],
    ...(process.env.CRM_CHAT_FILES ? [['chat-files', process.env.CRM_CHAT_FILES]] : []),
  ]) {
    // A service that never stored a file has no such folder in its backup.
    const folders = await rclone('lsf', `safe:${folder}`, '--dirs-only').catch((error) => {
      if (/directory not found/.test(error.message)) return '';
      throw error;
    });
    if (folders.split('\n').includes('now/')) await rclone('copy', `safe:${folder}/now`, to);
    else console.log(`The backup holds no ${folder}`);
  }
  console.log('The databases and files are back. Next: node scripts/restore.mjs server');
}

/** The service console reads these: `backup` for a copy outside the server, `backup-here` for one on it. */
const beat = (name) =>
  pool.query(
    `insert into worker_beats (name,beat_at) values ($1,now()) on conflict (name) do update set beat_at=now()`,
    [name],
  );
const answer = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'manual' });
  return { ok: response.status < 400, body: await response.json().catch(() => ({})) };
};

const file = `${place}/keeper.json`;
const notes = () => readFile(file, 'utf8').then(JSON.parse, () => ({}));
const state = {
  watch: { seen: [], told: [], toldAt: 0 },
  backup: { day: '', triedAt: 0 },
  failed: [],
  details: {},
  rehearsed: '',
  newest: null,
  lookedAt: 0,
  ...(await notes()),
};
const save = () => writeFile(file, JSON.stringify(state), { mode: 0o600 });

const failed = (code, error) => {
  state.failed = [...new Set([...state.failed, code])];
  state.details[code] = error.message.slice(0, 1000);
};
const mended = (code) => {
  state.failed = state.failed.filter((one) => one !== code);
  delete state.details[code];
};

const sixHours = 6 * 3_600_000;
/** A copy that arrived can still go: somebody empties the account, or a rule there deletes it. */
async function seeNewest(at) {
  if (at.getTime() - state.lookedAt < sixHours) return;
  try {
    // A keeper that lost its notes finds the newest list again. Before the first backup there is nothing to look for.
    const [stamp] = state.newest ? [] : (await copies().catch(() => [])).slice(-1);
    const list = state.newest ?? (stamp && (await listOf(stamp.slice(0, -1))));
    if (!list) return;
    const found = JSON.parse(await rclone('lsjson', `safe:db/${list.stamp}`));
    const missing = missingFrom(list, found);
    if (missing.length) throw new Error(`Not whole in ${list.stamp}: ${missing.join(', ')}`);
    state.newest = { stamp: list.stamp, files: list.files };
    // One that is missing is looked for again in every round.
    state.lookedAt = at.getTime();
    mended('backup-missing');
    await beat('backup-seen');
  } catch (error) {
    failed('backup-missing', error);
    console.error('The newest copy is not where it was put.', error.message);
  }
}

async function backUp(at) {
  state.backup.triedAt = at.getTime();
  try {
    const { stamp, files } = await backup(at);
    state.newest = { stamp, files };
    state.lookedAt = at.getTime();
    mended('backup-missing');
    state.backup.day = at.toISOString().slice(0, 10);
    mended('backup-failed');
    // A copy beside the original does not survive the loss of the server, so it never counts as today's backup.
    await beat(offServer ? 'backup' : 'backup-here');
    await beat('backup-seen');
    console.log(`Backed up ${stamp}${offServer ? '' : ' on this server only'}`);
    const week = `${at.getUTCFullYear()}-${Math.floor(at.getTime() / 604_800_000)}`;
    if (state.rehearsed !== week)
      try {
        const counts = await rehearse(stamp);
        state.rehearsed = week;
        mended('restore-failed');
        await beat('restore');
        console.log(
          `Restored that copy into spare databases, and the numbers agree with its list. ${counts}`,
        );
      } catch (error) {
        failed('restore-failed', error);
        console.error('The restore rehearsal failed.', error.message);
      }
  } catch (error) {
    failed('backup-failed', error);
    console.error('The backup failed.', error.message);
  }
  // A backup by hand takes a while, and the keeper that runs beside it may have told somebody meanwhile.
  state.watch = (await notes()).watch ?? state.watch;
  await save();
}

/** What only matters while copies are made. */
const aboutCopies = ['backup', 'backup-failed', 'backup-local', 'backup-missing', 'restore-failed'];
async function round() {
  const found = new Set(state.failed.filter((code) => copying || !aboutCopies.includes(code)));
  if (copying && !offServer) found.add('backup-local');
  await answer(`${app}/api/health/work`).then(
    ({ ok, body }) => {
      if (ok) return;
      if (!Array.isArray(body.problems)) return found.add('app');
      for (const problem of body.problems)
        if (problem !== 'backup' || (copying && offServer)) found.add(problem);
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
  if (walDirs && !(await recoveryWorks().catch(() => false))) found.add('recovery-log');
  const { bavail, blocks, bsize } = await statfs(place);
  if (bavail / blocks < 0.1 || bavail * bsize < 5e9) found.add('disk');
  const { tell, watch } = look(state.watch, [...found], Date.now());
  if (tell) {
    const { mails, phones, who, lost } = await tellService(
      pool,
      { ...tell, details: state.details },
      { fallback: operator, origin: process.env.APP_ORIGIN },
    );
    console.log(
      `${mails || phones ? `Told ${who} (emails ${mails}, phones ${phones})` : 'Nobody could be told, so this is only logged'}. Open: ${tell.problems.join(', ') || 'nothing'}. Ended: ${tell.ended.join(', ') || 'nothing'}`,
    );
    if (lost) return console.error('The mail server took nothing. The next round tries again.');
  }
  state.watch = watch;
  // Written every time, because the database may have been the part that was down.
  if (!tell) await recordService(pool, watch.told, { details: state.details }).catch(() => {});
  await save();
  // Last, because a storage account that hangs must not hold up the news about everything else.
  if (copying) await seeNewest(new Date());
  await save();
}

const [once, name, sure] = process.argv.slice(2);
const commands = {
  look: round,
  list: async () =>
    console.log((await copies()).map((one) => one.slice(0, -1)).join('\n') || 'No backup yet'),
  backup: async () => {
    if (!copying) return console.log('Backups are off (CRM_BACKUPS=off).');
    await backUp(new Date());
    if (state.failed.length) process.exitCode = 1;
  },
  open: async () => {
    const stamp = await chosen(name);
    await bringIn(stamp, databases[0], spare);
    console.log(`${stamp} is open beside the live database. Next: node scripts/restore.mjs look <business>`);
  },
  close: () => discard(owner, spare),
  /** Removes every copy there is, for an owner who turned backups off. Nothing can bring them back. */
  erase: async () => {
    if (copying || name !== '--every-copy') throw new Error('Set CRM_BACKUPS=off and add --every-copy');
    const absent = (error) => {
      if (!/not found/i.test(error.message)) throw error;
      return '';
    };
    for (const folder of ['db', 'files', 'chat-files']) await rclone('purge', `safe:${folder}`).catch(absent);
    state.newest = null;
    await save();
    // The names are ciphered, so the storage itself is asked. Copies made with another password would be left.
    const left = (await rclone('lsf', '-R', '--files-only', remote).catch(absent))
      .split('\n')
      .filter(Boolean);
    if (left.length) throw new Error(`${left.length} files are still in ${remote}. Remove them there.`);
    console.log('Every backup copy is erased.');
  },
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
console.log(
  copying
    ? `Keeper ready. Backups at ${hour}:00 UTC, kept ${keepDays} days.`
    : 'Keeper ready. Backups are off.',
);
while (!stop.signal.aborted) {
  const at = new Date();
  // Somebody may have made a backup by hand, which ends the trouble with the last one.
  Object.assign(state, await notes());
  if (copying && backupDue(state.backup, hour, at)) await backUp(at);
  await round().catch((error) => console.error('This look failed.', error.message));
  await new Promise((done) => {
    const wait = setTimeout(done, 300_000);
    stop.signal.addEventListener('abort', () => (clearTimeout(wait), done()), { once: true });
  });
}
await pool.end();
