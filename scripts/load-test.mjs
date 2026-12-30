import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import { poolFor } from '../src/postgres.ts';
import { fakeChatwoot } from '../tests/fake-chatwoot.ts';
import { Browser, markForm, Person } from './load-person.mjs';
import { failures, percentile, report, tally, withoutSecrets } from './load-report.mjs';

const {
  CRM_TEST_DATABASE_URL: dataUrl,
  CRM_TEST_AUTH_DATABASE_URL: identityUrl,
  CRM_TEST_OWNER_URL: ownerUrl,
} = process.env;
if (!dataUrl || !identityUrl || !ownerUrl) {
  console.error(
    'Run this with: npm run test:load. It needs the database that scripts/test-postgres.mjs makes',
  );
  process.exit(2);
}
const words = process.argv.slice(2);
const short = words.includes('short');
// Fifty people in one minute would be six times as many messages a minute as the full run. Ten are about as many.
const settings = {
  people: short ? 10 : 50,
  minutes: short ? 1 : 30,
  rounds: short ? 2 : 10,
  customers: 2000,
  browsers: 2,
};
// 'assign' lets the app share new chats out by itself, and whoever gets one answers it.
const assign = words.includes('assign');
for (const word of words) {
  const [name, value] = word.split('=');
  if (['short', 'built', 'assign'].includes(word)) continue;
  if (!Object.hasOwn(settings, name) || !/^\d+$/.test(value ?? '')) {
    console.error(`Unknown setting: ${word}`);
    process.exit(2);
  }
  settings[name] = Number(value);
}
// One owner may invite sixty people an hour.
if (!settings.people || settings.people > 60 || !settings.minutes || !settings.rounds) {
  console.error('Choose 1 to 60 people, and at least one minute and one round');
  process.exit(2);
}
settings.browsers = Math.min(settings.browsers, settings.people);

const shift = Number(process.env.CRM_TEST_PORT_SHIFT ?? 0);
const port = 3111 + shift;
// A proxy with HTTPS in front of the app, for a run that goes through one.
const through = process.env.CRM_LOAD_THROUGH;
const base = through ?? `http://127.0.0.1:${port}`;
const origin = 'https://crm.example.test';
const office = '198.51.100.7';
const password = randomBytes(18).toString('base64url');
const slot = (settings.minutes * 60_000) / settings.rounds;
const between = (least, most) => least + Math.random() * (most - least);
const pause = (least, most) => wait(between(least, most));
const hex = () => randomBytes(6).toString('hex');
const say = (text) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);

/* What was measured. */
const problems = new Map();
function trouble(said) {
  const text = withoutSecrets(said);
  problems.set(text, (problems.get(text) ?? 0) + 1);
}
const routes = new Map();
const refusals = new Map();
const minutes = new Map();
const line = { renewed: 0, breaks: 0 };
const signing = { signIns: 0, refused: 0 };
let measuring = false;
function note({ who, route, status, took }) {
  if (!measuring) return;
  if (!routes.has(route)) routes.set(route, []);
  routes.get(route).push(took);
  if (!status || status >= 400) {
    const key = `${status} ${route}`;
    refusals.set(key, (refusals.get(key) ?? 0) + 1);
  }
  if (!who) return;
  const minute = `${who.address} ${who.name} ${Math.floor(Date.now() / 60_000)}`;
  minutes.set(minute, (minutes.get(minute) ?? 0) + 1);
}

/* The machine. */
const cpuTimes = () =>
  os
    .cpus()
    .reduce(
      ([idle, all], { times }) => [
        idle + times.idle,
        all + Object.values(times).reduce((sum, value) => sum + value, 0),
      ],
      [0, 0],
    );
const busySince = ([idle, all]) => {
  const [nowIdle, nowAll] = cpuTimes();
  return Math.round(100 * (1 - (nowIdle - idle) / Math.max(1, nowAll - all)));
};
const gb = (bytes) => (bytes / 2 ** 30).toFixed(1);
const run = promisify(execFile);
/** Memory in MB and processor seconds of one process. */
async function useOf({ pid }) {
  const { stdout } =
    process.platform === 'win32'
      ? await run('powershell', [
          '-NoProfile',
          '-Command',
          `$p=Get-Process -Id ${pid}; '{0} {1}' -f $p.WorkingSet64,[int]$p.TotalProcessorTime.TotalMilliseconds`,
        ])
      : await run('sh', ['-c', `ps -o rss=,cputimes= -p ${pid} | awk '{print $1*1024, $2*1000}'`]);
  const [bytes, milliseconds] = stdout.trim().split(/\s+/).map(Number);
  return { mb: Math.round(bytes / 2 ** 20), seconds: milliseconds / 1000 };
}
class Track {
  most = 0;
  add(value) {
    this.first ??= value;
    this.last = value;
    this.most = Math.max(this.most, value);
  }
}

/* The parts of the service. */
const children = [];
const ending = [];
let over = false;
async function clean() {
  over = true;
  for (const end of ending.splice(0).reverse()) await end().catch(() => {});
  for (const child of children.splice(0)) {
    if (child.exitCode !== null) continue;
    child.kill();
    await Promise.race([once(child, 'exit'), wait(5000)]);
  }
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.once(signal, () => void clean().finally(() => process.exit(130)));

const outside = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^(CRM_|PG|CLAUDE|STARTUP_DB$|NODE_ENV$)/.test(name)),
);
const chatPort = 3112 + shift;
const env = {
  ...outside,
  NODE_ENV: 'production',
  APP_ORIGIN: origin,
  CRM_DIST_DIR: '.next-production',
  AUTH_SECRET: randomBytes(32).toString('hex'),
  CRM_CREDENTIAL_KEYS: `1:${randomBytes(32).toString('base64')}`,
  CRM_DATABASE_URL: dataUrl,
  CRM_AUTH_DATABASE_URL: identityUrl,
  CRM_TRUSTED_PROXIES: '127.0.0.1/32',
  CRM_CHATWOOT_URL: `http://127.0.0.1:${chatPort}`,
  CRM_CHATWOOT_PUBLIC_URL: 'https://chat.example.test',
  CRM_CHATWOOT_PLATFORM_TOKEN: randomBytes(16).toString('hex'),
  // No round sends a file, so nothing listens here.
  CRM_S3_ENDPOINT: 'http://127.0.0.1:9',
  CRM_S3_BUCKET: 'unused',
  CRM_S3_ACCESS_KEY: 'unused',
  CRM_S3_SECRET_KEY: 'unused',
};
function start(name, args) {
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  children.push(child);
  child.said = '';
  child.stdout.on('data', (text) => (child.said += text));
  child.stderr.on('data', (text) => {
    for (const one of String(text).split('\n')) if (one.trim()) trouble(`${name} wrote: ${one.trim()}`);
  });
  child.on('exit', () => !over && trouble(`${name} stopped by itself`));
  return child;
}
async function within(seconds, what, ready) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(250)) {
    const found = await ready().catch(() => undefined);
    if (found) return found;
  }
  throw new Error(`${what} took longer than ${seconds} seconds`);
}
async function eachOf(list, size, work) {
  const left = [...list.entries()];
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let next; (next = left.shift());) await work(next[1], next[0]);
    }),
  );
}

async function main() {
  const quiet = cpuTimes();
  const machine = { free: `${gb(os.freemem())} of ${gb(os.totalmem())} GB` };
  await wait(5000);
  machine.busy = busySince(quiet);
  const git = (...args) => spawnSync('git', args, { encoding: 'utf8', windowsHide: true }).stdout.trim();
  const changed = git('status', '--porcelain', '--', 'app', 'src', 'scripts', 'tests', 'migrations');
  const commit = `${git('rev-parse', '--short', 'HEAD')}${changed ? ', with changes that were not committed' : ''}`;

  if (!words.includes('built')) {
    say('Building the app');
    const built = spawnSync(process.execPath, ['node_modules/next/dist/bin/next', 'build'], {
      stdio: ['ignore', 'ignore', 'inherit'],
      env,
      windowsHide: true,
    });
    if (built.status) throw new Error('The build failed');
  }

  const server = await fakeChatwoot(env.CRM_CHATWOOT_PLATFORM_TOKEN, chatPort);
  ending.push(server.close);
  const owner = poolFor(ownerUrl, 3);
  ending.push(() => owner.end());
  say('Starting the app and the worker');
  const app = start('The app', [
    'node_modules/next/dist/bin/next',
    'start',
    '--hostname',
    '127.0.0.1',
    '--port',
    String(port),
  ]);
  const worker = start('The worker', ['scripts/worker.mjs']);
  await within(60, 'Starting the app', async () => (await fetch(`${base}/api/health`)).ok);
  await within(60, 'Starting the worker', async () => worker.said.includes('Worker ready'));

  /* The business and its people, through the same links that a real one uses. */
  say(`Making a business with ${settings.people} people`);
  const boss = new Browser({ base, origin, address: '203.0.113.250', note });
  const bossEmail = `owner-${hex()}@example.test`;
  const made = spawnSync(process.execPath, ['scripts/operator.mjs', 'invite', bossEmail], {
    env: { ...env, CRM_MIGRATION_DATABASE_URL: ownerUrl },
    encoding: 'utf8',
    windowsHide: true,
  });
  const link = /#owner=([0-9a-f]{64})/.exec(made.stdout)?.[1];
  if (!link) throw new Error('The operator script made no link');
  await boss.ask('/api/auth/sign-up/email', { name: 'Load Owner', email: bossEmail, password, link });
  await boss.ask('/api/link', { action: 'claim', token: link });
  const { id: workspace } = await boss.ask('/api/workspace', {
    action: 'create',
    name: 'Load test shop',
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  });
  boss.workspace = workspace;
  await within(60, 'Preparing the message account', async () => (await boss.ask('/api/channels')).ready);
  await boss.ask('/api/channels', {
    action: 'connect-web',
    name: 'Website chat',
    site: 'https://shop.example.test',
    greeting: 'Hello',
  });
  const inbox = server.items.inboxes.at(-1);
  const hook = server.items.webhooks.find(({ account_id }) => account_id === inbox.account_id);
  await boss.ask('/api/workspace', {
    action: 'routing',
    autoAssign: assign,
    awayReply: { on: false, en: '', ar: '' },
  });
  for (let turn = 1; turn <= settings.rounds; turn++)
    await boss.ask('/api/labels', { action: 'create', name: `Label ${turn}`, colour: '#2563eb' });
  const labels = (await boss.ask('/api/labels')).rows.filter(({ name }) => /^Label \d+$/.test(name));

  const sent = new Map();
  const others = [];
  const people = Array.from({ length: settings.people }, (_, index) => {
    const person = new Person({
      base,
      origin,
      address: `203.0.113.${index + 1}`,
      note,
      shown: (who, mark) => {
        const one = sent.get(mark);
        if (one && one.person !== who) others.push([mark, Date.now()]);
      },
      broke: () => measuring && line.breaks++,
      renewed: () => line.renewed++,
    });
    person.name = `Seller ${index + 1}`;
    person.email = `seller-${index + 1}-${hex()}@example.test`;
    return person;
  });
  await eachOf(people, 4, async (person) => {
    const { url } = await boss.ask('/api/workspace', {
      action: 'invite',
      role: 'agent',
      email: person.email,
    });
    const token = new URL(url).hash.split('.')[1];
    await person.ask('/api/auth/sign-up/email', {
      name: person.name,
      email: person.email,
      password,
      link: token,
    });
    person.workspace = workspace;
    await person.ask('/api/workspace', { action: 'join', token });
    person.id = (await person.ask('/api/workspace')).viewer;
  });
  if (settings.customers) await fillWith(owner, workspace, inbox.id, people, settings.customers);

  // The morning of an office: everybody signs in at about the same time, from one address.
  say('Everyone signs in');
  await Promise.all(
    people.map(async (person) => {
      person.cookies.clear();
      person.address = office;
      await pause(0, short ? 10_000 : 60_000);
      for (;;) {
        signing.signIns++;
        const answer = await fetch(`${base}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json', 'x-forwarded-for': office },
          body: JSON.stringify({ email: person.email, password }),
        });
        if (answer.ok) {
          for (const cookie of answer.headers.getSetCookie()) {
            const [name, ...value] = cookie.split(';')[0].split('=');
            person.cookies.set(name, value.join('='));
          }
          await answer.body?.cancel();
          return;
        }
        if (answer.status !== 429) throw new Error(`Signing in answered ${answer.status}`);
        signing.refused++;
        await pause(3000, 12_000);
      }
    }),
  );
  ending.push(async () => people.forEach((person) => person.stop()));
  await Promise.all(
    people.map(async (person) => {
      await pause(0, 5000);
      await person.start();
    }),
  );
  await within(60, 'Opening the live lines', async () => people.every(({ connected }) => connected));

  const drawn = new Map();
  if (settings.browsers) await openPages(people.slice(0, settings.browsers), drawn);

  /* The message server's side. */
  let reports = 0;
  let repeated = 0;
  async function deliver(event) {
    const body = JSON.stringify(event);
    const stamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', hook.secret).update(`${stamp}.${body}`).digest('hex');
    const post = async () => {
      const began = performance.now();
      let status = 0;
      try {
        const answer = await fetch(`${base}${new URL(hook.url).pathname}`, {
          method: 'POST',
          body,
          signal: AbortSignal.timeout(30_000),
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '192.0.2.10',
            'x-chatwoot-timestamp': stamp,
            'x-chatwoot-signature': `sha256=${signature}`,
          },
        });
        await answer.text();
        status = answer.status;
      } catch {
        // Counted as a request without an answer.
      }
      note({ route: 'POST /api/webhooks/chatwoot/[id]', status, took: performance.now() - began });
    };
    const twice = ++reports % 10 === 0;
    if (twice) repeated++;
    await Promise.all([post(), ...(twice ? [post()] : [])]);
  }
  const left = new Map();
  const confirmed = new Map();
  let handled = server.messages.length;
  const relay = setInterval(() => {
    for (const message of server.messages.slice(handled)) {
      handled++;
      if (message.message_type !== 'outgoing') continue;
      const mark = message.content?.match(markForm)?.[0];
      if (mark && !left.has(mark)) left.set(mark, message.created_at.getTime());
      const chat = server.conversations.find(({ id }) => id === message.conversation_id);
      const tell = (name, status) => {
        message.status = status;
        return deliver(server.event(name, chat, message));
      };
      void (async () => {
        await pause(50, 300);
        await tell('message_created', 'sent');
        await tell('message_updated', 'sent');
        await pause(500, 1500);
        if (mark) confirmed.set(mark, Date.now());
        await tell('message_updated', 'delivered');
        await pause(1000, 3000);
        await tell('message_updated', 'read');
      })();
    }
  }, 20);
  ending.push(async () => clearInterval(relay));

  /* What the machine does meanwhile. */
  const use = {
    app: new Track(),
    worker: new Track(),
    connections: new Track(),
    active: new Track(),
    locked: new Track(),
    queue: new Track(),
    free: Infinity,
  };
  /** The oldest job that is due and that no worker has taken, in milliseconds. */
  const queueDelay = async () =>
    use.queue.add(
      Math.round(
        (
          await owner.query(
            `select coalesce(extract(epoch from now()-min(run_at)),0)::float8*1000 ms from jobs
             where failed_at is null and run_at<=now()`,
          )
        ).rows[0].ms,
      ),
    );
  const [before, workerBefore] = [await useOf(app), await useOf(worker)];
  const sample = async () => {
    use.free = Math.min(use.free, os.freemem());
    const [mine, his, { rows }] = await Promise.all([
      useOf(app),
      useOf(worker),
      owner.query(
        `select count(*)::int held,(count(*) filter (where state='active'))::int active,
           (count(*) filter (where wait_event_type='Lock'))::int locked
         from pg_stat_activity where datname=current_database() and usename in ('crm_runtime','crm_identity')`,
      ),
    ]);
    use.app.add(mine.mb);
    use.worker.add(his.mb);
    use.connections.add(rows[0].held);
    use.active.add(rows[0].active);
    use.locked.add(rows[0].locked);
    return [mine, his];
  };
  const { rows: about } = await owner.query(
    "select current_setting('server_version') version,current_setting('max_connections')::int most",
  );
  use.allowed = about[0].most;
  await sample();
  await queueDelay();

  /* The rounds. */
  say(`${settings.people} people work for ${settings.minutes} minutes`);
  const began = new Date();
  const busy = cpuTimes();
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  measuring = true;
  const sampler = setInterval(
    () => void sample().catch(() => say('A sample could not be taken')),
    short ? 3000 : 10_000,
  );
  ending.push(async () => clearInterval(sampler));
  const queueSampler = setInterval(() => void queueDelay().catch(() => {}), 1000);
  ending.push(async () => clearInterval(queueSampler));
  const assigned = [];
  const replies = [];
  const marked = [];
  const slow = settings.minutes * 60 < settings.rounds * 25 ? 0.4 : 1;

  /** The person the app gave this chat to. */
  async function holderOf(chat, patience) {
    for (const end = Date.now() + patience; Date.now() < end; await wait(200)) {
      const { rows } = await owner.query(
        'select assignee from conversations where workspace_id=$1 and external_id=$2 and assignee is not null',
        [workspace, String(chat.id)],
      );
      if (rows[0]) return people.find(({ id }) => id === rows[0].assignee);
    }
  }
  // One person does one round at a time, also when the app hands them somebody else's customer.
  const inTurn = (person, work) => {
    const mine = (person.before ?? Promise.resolve()).then(work);
    person.before = mine.catch(() => {});
    return mine;
  };
  async function round(sender, turn) {
    if (turn % 2 === 0)
      sender.customer = server.chat(inbox.account_id, inbox.id, {
        id: 1_000_000 + people.indexOf(sender) * 1000 + turn,
        name: `Customer ${people.indexOf(sender) + 1}-${turn + 1}`,
      });
    const chat = sender.customer;
    const mark = `q-${hex()}`;
    const answer = `r-${hex()}`;
    const label = labels[turn];
    const one = { person: sender, mark, chat };
    const reply = { mark: answer, person: sender };
    sent.set(mark, one);
    replies.push(reply);
    marked.push({ mark: `${mark} ${label.id}`, one, label: label.id });
    const message = server.addMessage(chat, { content: `${mark} Is the blue bicycle still for sale?` });
    one.external = String(message.id);
    if (turn % 2) await deliver(server.typing(true, chat));
    const written = Date.now();
    await deliver(server.event('message_created', chat, message));
    const patience = Math.min(30_000, slot / 2);
    const person = assign ? await holderOf(chat, patience) : sender;
    if (!person) return trouble('A chat was given to nobody');
    if (assign && turn % 2 === 0) assigned.push(Date.now() - written);
    one.person = reply.person = person;
    await inTurn(person, () => handle(person, one, answer, label, turn, patience));
  }
  async function handle(person, one, answer, label, turn, patience) {
    const { mark } = one;
    one.conversation = await person.until(() => person.marks.has(mark) && person.chatOf.get(mark), patience);
    if (!one.conversation) return trouble('A person waited in vain for a message');
    await pause(500 * slow, 3000 * slow);
    if (!(await person.open(one.conversation))) return trouble('A chat did not open');
    if (!assign && turn % 2 === 0)
      await person.save('/api/workspace', { action: 'take', conversation: one.conversation });
    person.writing = true;
    void person.tell();
    await pause(2000 * slow, 6000 * slow);
    one.pressed = Date.now();
    one.answer = answer;
    await person.save('/api/workspace', {
      action: 'reply',
      conversation: one.conversation,
      text: `${answer} Yes, it is. Would you like to see it on Saturday?`,
      lastMessage: person.record.latest,
      request: crypto.randomUUID(),
    });
    person.writing = false;
    void person.tell();
    await pause(500 * slow, 1500 * slow);
    await person.save(`/api/contacts/${person.record.contact.id}`, { action: 'add-label', label: label.id });
  }
  const zero = Date.now();
  await Promise.all(
    people.map(async (person) => {
      for (let turn = 0; turn < settings.rounds; turn++) {
        await wait(Math.max(0, zero + turn * slot + Math.random() * slot * 0.4 - Date.now()));
        await round(person, turn).catch((error) => trouble(error.message));
      }
    }),
  );
  await wait(Math.max(0, zero + settings.minutes * 60_000 - Date.now()));

  say('Waiting for the last replies');
  const jobs = async () =>
    (
      await owner.query(
        `select count(*)::int left from jobs where workspace_id=$1 and (failed_at is not null
           or kind in ('message.send','message.check','message.retry'))`,
        [workspace],
      )
    ).rows[0].left;
  await within(60, 'Sending the last replies', async () => {
    const settled = replies.every(({ mark, person }) => person.delivered.has(mark));
    return settled && !(await jobs());
  }).catch(() => {});
  await wait(4000);
  const [mine, his] = await sample();
  clearInterval(sampler);
  clearInterval(queueSampler);
  measuring = false;
  const seconds = (Date.now() - began.getTime()) / 1000;
  use.app.cores = ((mine.seconds - before.seconds) / seconds).toFixed(2);
  use.worker.cores = ((his.seconds - workerBefore.seconds) / seconds).toFixed(2);
  use.machine = busySince(busy);
  use.free = gb(use.free);
  use.lag = Math.max(0, lag.max / 1e6 - 10);

  /* Everything is looked up again: in the database, on the screens and at the message server. */
  say('Counting');
  const { rows: stored } = await owner.query(
    "select text from messages where workspace_id=$1 and direction in ('incoming','outgoing')",
    [workspace],
  );
  const inDatabase = stored.flatMap(({ text }) => text.match(markForm) ?? []);
  const onScreen = [];
  const labelled = [];
  await eachOf([...sent.values()], 8, async (one) => {
    if (!one.conversation) return;
    const { messages, contact } = await one.person.ask(`/api/conversations/${one.conversation}`);
    const found = messages.flatMap(({ text }) => text.match(markForm) ?? []);
    onScreen.push(...found.filter((mark) => mark === one.mark || mark === one.answer));
    for (const label of contact.labels) labelled.push(`${one.mark} ${label.id}`);
  });
  for (const { twice } of people) onScreen.push(...twice, ...twice);
  const live = people.flatMap((person) =>
    [...person.marks.keys()].filter((mark) => sent.get(mark)?.person === person),
  );
  const atServer = server.reached.flatMap(({ text }) => text.match(markForm) ?? []);
  const asked = marked.map(({ mark }) => mark);
  const { rows: events } = await owner.query(
    `select message_id::text id,event_name,(extract(epoch from received_at)*1000)::float8 at from chatwoot_events
     where workspace_id=$1 and message_type='incoming' and event_name in ('message_created','message_recovered')`,
    [workspace],
  );
  const receivedAt = new Map(events.map(({ id, at }) => [id, at]));
  const receiptOf = (mark) => receivedAt.get(sent.get(mark).external);
  const waits = {
    screen: [...sent.values()].flatMap(({ person, mark }) =>
      person.marks.has(mark) && receiptOf(mark) ? [person.marks.get(mark) - receiptOf(mark)] : [],
    ),
    // With chats shared out there is no queue that everybody watches.
    others: assign ? [] : others.flatMap(([mark, at]) => (receiptOf(mark) ? [at - receiptOf(mark)] : [])),
    assigned,
    drawn: [...drawn].flatMap(([key, at]) => {
      const mark = key.split(' ')[1];
      return sent.has(mark) && receiptOf(mark) ? [at - receiptOf(mark)] : [];
    }),
    sent: [...sent.values()].flatMap(({ pressed, answer }) =>
      left.has(answer) ? [left.get(answer) - pressed] : [],
    ),
    delivered: replies.flatMap(({ mark, person }) =>
      confirmed.has(mark) && person.delivered.has(mark)
        ? [Math.max(0, person.delivered.get(mark) - confirmed.get(mark))]
        : [],
    ),
  };
  const result = {
    settings,
    began,
    commit,
    built: words.includes('built'),
    assign,
    through: !!through,
    machine: {
      ...machine,
      name: `${os.cpus()[0].model.trim()}, ${os.cpus().length} threads, ${os.platform()} ${os.release()}`,
      software: `Node ${process.versions.node}, PostgreSQL ${about[0].version}`,
    },
    waits,
    received: tally([...sent.keys()], { inDatabase, onScreen, live }),
    replies: tally(
      replies.map(({ mark }) => mark),
      {
        inDatabase,
        onScreen,
        atServer,
        delivered: replies.flatMap(({ mark, person }) => (person.delivered.has(mark) ? [mark] : [])),
      },
    ),
    labels: tally(asked, { labelled }),
    late: {
      most: percentile(waits.screen, 0.95),
      ...(settings.browsers && { drawn: percentile(waits.drawn, 0.95) }),
    },
    errors: [...refusals].map(([key, count]) => {
      const [status, ...route] = key.split(' ');
      return { route: route.join(' '), status: Number(status), count };
    }),
    breaks: line.breaks,
    jobs: await jobs(),
    routes: [...routes]
      .map(([route, times]) => ({ route, times }))
      .sort((a, b) => b.times.length - a.times.length),
    use,
    counts: {
      ...line,
      ...signing,
      repeated,
      recovered: events.filter(({ event_name }) => event_name === 'message_recovered').length,
      requests: [...routes.values()].reduce((sum, times) => sum + times.length, 0),
      busiest: Math.max(0, ...minutes.values()),
    },
    problems: [...problems].map(([text, count]) => (count > 1 ? `${text} (${count} times)` : text)),
  };
  return result;
}

/** Older customers with ten messages each, written straight into the database as if they had come over months. */
async function fillWith(owner, workspace, inbox, people, customers) {
  say(`Adding ${customers} earlier customers`);
  const client = await owner.connect();
  try {
    await client.query('begin');
    await client.query("set local session_replication_role='replica'");
    await client.query('set local statement_timeout=0');
    await client.query(
      `create temporary table earlier on commit drop as
         select n,gen_random_uuid() contact,gen_random_uuid() chat,now()-n*interval '1 hour' as began
         from generate_series(1,$1::int) n`,
      [customers],
    );
    await client.query(
      `insert into contacts (workspace_id,id,name,created_at) select $1,contact,'Earlier customer '||n,began from earlier`,
      [workspace],
    );
    await client.query(
      `insert into conversations (workspace_id,id,contact_id,channel,channel_id,external_id,assignee,created_at,last_message_at)
       select $1,chat,contact,coalesce(h.name,h.kind),h.id,2000000000+n,
         ($2::text[])[1+n%cardinality($2::text[])],began,began+interval '20 minutes'
       from earlier,channels h where h.workspace_id=$1 and h.external_id=$3`,
      [workspace, people.map(({ id }) => id), String(inbox)],
    );
    await client.query(
      `insert into messages (workspace_id,id,conversation_id,direction,text,created_at,external_id,state)
       select $1,gen_random_uuid(),chat,case when m%2=1 then 'incoming' else 'outgoing' end,
         'Earlier message '||m||' about a bicycle',began+m*interval '2 minutes',3000000000+n*10+m,
         case when m%2=0 then 'read' end from earlier,generate_series(1,10) m order by n desc,m`,
      [workspace],
    );
    await client.query('commit');
    // The database gathers these figures by itself on a server that has run for a while.
    await client.query('analyze contacts,conversations,messages');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** The same people once more in a real Chromium, which writes down when each mark is drawn. */
async function openPages(people, drawn) {
  say(`Opening ${people.length} real browsers`);
  const chrome = await chromium.launch();
  ending.push(() => chrome.close());
  for (const person of people) {
    const context = await chrome.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
      // The proxy of a test run signs its own certificate.
      ignoreHTTPSErrors: !!through,
      extraHTTPHeaders: { 'x-forwarded-for': office },
    });
    await context.addCookies(
      [...person.cookies].map(([name, value]) => ({
        name,
        value,
        domain: '127.0.0.1',
        path: '/',
        secure: name.startsWith('__Secure-'),
        httpOnly: true,
      })),
    );
    const page = await context.newPage();
    // The service lives at another address than this door, and refuses writes that name the door.
    await page.route(/\/api\//, async (route) => {
      const request = route.request();
      if (request.method() !== 'POST') return route.fallback();
      try {
        await route.fulfill({
          response: await route.fetch({ headers: { ...(await request.allHeaders()), origin } }),
        });
      } catch {
        // The page moved on or closed meanwhile.
        await route.abort().catch(() => {});
      }
    });
    page.on('response', (response) => {
      if (response.status() >= 400)
        trouble(`A real browser got ${response.status()} from ${new URL(response.url()).pathname}`);
    });
    page.on('pageerror', (error) => trouble(`A real browser failed: ${error.message}`));
    await page.exposeFunction('drawn', (mark, at) => {
      const key = `${person.name.replaceAll(' ', '-')} ${mark}`;
      if (!drawn.has(key)) drawn.set(key, at);
    });
    await page.addInitScript(() => {
      const seen = new Set();
      let due = false;
      new MutationObserver(() => {
        if (due) return;
        due = true;
        requestAnimationFrame(() => {
          due = false;
          for (const mark of document.body?.innerText.match(/\bq-[0-9a-f]{12}\b/g) ?? [])
            if (!seen.has(mark)) {
              seen.add(mark);
              window.drawn(mark, Date.now());
            }
        });
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    const listed = page.waitForResponse(/\/api\/inbox\?/, { timeout: 60_000 });
    await page.goto(`${base}/inbox`);
    await listed;
  }
}

try {
  const result = await main();
  const target = short ? 'test-results/load-short.md' : 'docs/LOAD.md';
  await mkdir('test-results', { recursive: true });
  const text = report(result);
  await writeFile(target, text);
  const wrong = failures(result);
  console.log(text.split('\n## What is real')[0]);
  for (const problem of result.problems) console.log(`- ${problem}`);
  say(`${wrong.length ? `Failed: ${wrong.join('; ')}` : 'Passed'}. Written to ${target}`);
  process.exitCode = wrong.length ? 1 : 0;
} catch (error) {
  // A failed connection can carry its address, so only the message of our own errors is shown.
  console.error(
    'The load test stopped.',
    [error.code, error.constraint].filter(Boolean).join(' ') || withoutSecrets(error.message),
  );
  for (const [problem] of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
} finally {
  await clean();
}
