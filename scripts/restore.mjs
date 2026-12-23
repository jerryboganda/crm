import { audit } from '../src/access.ts';
import { objectStore } from '../src/object-store.ts';
import { pgTransaction, poolFor, postgresUrl } from '../src/postgres.ts';
import { erasuresNoted, settleRestored } from '../src/recover.ts';
import { restoreWorkspace } from '../src/restore.ts';

const [command, workspace, ...rest] = process.argv.slice(2);
const listed = (flag) =>
  rest
    .find((arg) => arg.startsWith(`--${flag}=`))
    ?.split('=')[1]
    .split(',') ?? [];
if (!['look', 'bring', 'server'].includes(command) || (command !== 'server' && !workspace)) {
  console.error(`Usage:
  npm run restore -- look <business> [--replace=table,table] [--include=table]
  npm run restore -- bring <business> [--replace=table,table] [--include=table]
  npm run restore -- server
"look" shows what would come back and changes nothing. "server" settles a database that was put back whole.`);
  process.exit(2);
}
const pools = [];
const open = (address) => {
  pools.push(poolFor(postgresUrl(address).href, 1));
  return pools.at(-1);
};
/** The keeper opens a backup under this name, beside the live database. */
function beside() {
  const url = new URL(process.env.CRM_MIGRATION_DATABASE_URL);
  url.pathname = '/crm_backup';
  return url.href;
}
const looked = new Error('looked');
try {
  if (!process.env.CRM_MIGRATION_DATABASE_URL) throw new Error('Set CRM_MIGRATION_DATABASE_URL');
  const live = open(process.env.CRM_MIGRATION_DATABASE_URL);
  if (command === 'server') {
    const erasures = await erasuresNoted();
    const done = await pgTransaction(live, (tx) => settleRestored(tx, erasures));
    console.log(`Everyone was signed out.
${done.erased} erasures will run again when the worker starts.
${done.replies} replies on their way out will be looked up before anything is sent.
${done.stopped} planned messages were stopped.
Follow-ups are held for ${done.held} businesses. Release them in the service console after checking.`);
  } else {
    const backup = open(process.env.CRM_BACKUP_DATABASE_URL ?? beside());
    const options = { workspace, replace: listed('replace'), include: listed('include') };
    let done;
    try {
      await pgTransaction(live, async (tx) => {
        // A whole business takes longer than one screen's query may.
        await tx.exec('set local statement_timeout=0');
        done = await pgTransaction(backup, async (old) => {
          await old.exec('set local statement_timeout=0');
          return restoreWorkspace(old, tx, options);
        });
        if (command === 'look') throw looked;
        await audit(tx, workspace, 'system', 'workspace.restored', workspace, {
          tables: done.lines.filter(({ action }) => /added|replaced/.test(action)).map(({ table }) => table),
        });
      });
    } catch (error) {
      if (error !== looked) throw error;
    }
    if (done.lines.length) console.table(done.lines);
    else console.log('This business has everything the backup has.');
    const stored = new Set(await objectStore().list(`${workspace}/`));
    const lost = done.files.filter((id) => !stored.has(`${workspace}/${id}`));
    if (lost.length) console.log(`Copy these files from the backup of the file store:\n${lost.join('\n')}`);
    console.log(command === 'look' ? 'Nothing was changed.' : 'The records are back.');
  }
} catch (error) {
  console.error('Nothing was changed.', error.code ?? '', error.message);
  process.exitCode = 1;
} finally {
  await Promise.all(pools.map((pool) => pool.end()));
}
