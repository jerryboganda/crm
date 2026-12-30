/** What the load test promises: 95 in 100 messages are on the screen this soon after the server got them. */
export const promised = 2000;
/** Percent of the processor that a machine without other work may use before the run. */
const quiet = 5;

const number = new Intl.NumberFormat('en');
const plural = (count, one, many = `${one}s`) => `${number.format(count)} ${count === 1 ? one : many}`;

/** The smallest wait that covers this share of all waits. */
export function percentile(waits, share) {
  if (!waits.length) return null;
  const sorted = Float64Array.from(waits).sort();
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];
}

/** Every mark has to stand exactly once in every place. */
export function tally(marks, places) {
  const counts = Object.values(places).map((found) => {
    const count = new Map();
    for (const mark of found) count.set(mark, (count.get(mark) ?? 0) + 1);
    return count;
  });
  return {
    expected: marks.length,
    lost: marks.filter((mark) => counts.some((count) => !count.has(mark))),
    doubled: marks.filter((mark) => counts.some((count) => count.get(mark) > 1)),
  };
}

/** The report is public, and an error of a database driver can name its address with the password. */
export const withoutSecrets = (text) => text.replace(/\/\/[^\s/@]*@/g, '//');

/** Why a run did not pass. Empty when it did. */
export function failures({ received, replies, labels, errors, breaks, jobs, late, problems }) {
  const failed = errors.reduce((sum, { count }) => sum + count, 0);
  return [
    !received.expected && 'no customer message was sent',
    !replies.expected && 'no reply was sent',
    !labels.expected && 'no label was put on',
    received.lost.length && `${plural(received.lost.length, 'customer message')} lost`,
    received.doubled.length && `${plural(received.doubled.length, 'customer message')} doubled`,
    replies.lost.length && `${plural(replies.lost.length, 'reply', 'replies')} lost`,
    replies.doubled.length && `${plural(replies.doubled.length, 'reply', 'replies')} doubled`,
    labels.lost.length && `${plural(labels.lost.length, 'label')} lost`,
    labels.doubled.length && `${plural(labels.doubled.length, 'label')} doubled`,
    failed && plural(failed, 'failed request'),
    breaks && `${plural(breaks, 'live line')} broken before their time`,
    jobs && `${plural(jobs, 'job')} left over`,
    late.most === null
      ? 'no message was seen on a screen'
      : late.most > promised && `95 in 100 messages took up to ${ms(late.most)} ms`,
    late.drawn === null
      ? 'no message was drawn on a page'
      : late.drawn > promised && `95 in 100 messages took up to ${ms(late.drawn)} ms to be drawn`,
    problems.length && `${plural(problems.length, 'problem')} seen during the run`,
  ].filter(Boolean);
}

const ms = (value) => (value === null ? 'none' : number.format(Math.round(value)));
const table = (head, rows) =>
  [head, head.map((_, index) => (index ? '---:' : '---')), ...rows]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n');
const spread = (name, waits) => [
  name,
  number.format(waits.length),
  ms(percentile(waits, 0.5)),
  ms(percentile(waits, 0.95)),
  ms(percentile(waits, 0.99)),
  ms(percentile(waits, 1)),
];

export function report(run) {
  const { settings, machine, waits, routes, use, counts, problems } = run;
  const wrong = failures(run);
  const share = (list) => {
    const quick = list.filter((wait) => wait <= promised).length;
    return list.length ? `${((quick / list.length) * 100).toFixed(1)}%` : 'none';
  };
  const sums = (name, { expected, lost, doubled }) => [
    name,
    number.format(expected),
    number.format(lost.length),
    number.format(doubled.length),
  ];
  return `# Load test

This page is written by \`scripts/load-test.mjs\`. Another run replaces it.

**Result: ${wrong.length ? `failed. ${wrong.join('; ')}` : 'passed'}.**${machine.busy > quiet ? ' Other work shared the machine, so this is a first look and not the final run.' : ''}

${settings.people} people worked at the same time for ${plural(settings.minutes, 'minute')}, each with the live line open. Each went ${settings.rounds} times through one round: a customer writes, the person answers and puts a label on the customer. ${share(waits.screen)} of the messages were on the screen of the person who answers within 2 seconds after the server got them.

| | |
| --- | --- |
| Date | ${run.began.toISOString().slice(0, 16).replace('T', ' ')} UTC |
| Commit | ${run.commit}${run.built ? ', with an app that was built before' : ''} |
| Machine | ${machine.name} |
| Software | ${machine.software} |
| Free memory before the run | ${machine.free} |
| Other work on the machine before the run | ${machine.busy}% of the processor |

## From the server to the screen

In milliseconds. The clock starts when the server receives the message and stops when the screen has it.

${table(
  ['Wait', 'Measured', 'p50', 'p95', 'p99', 'Longest'],
  [
    spread('To the person who answers', waits.screen),
    ...(run.assign
      ? [spread('From a new message arriving to the app giving the chat to a person', waits.assigned)]
      : [spread('To everyone else who saw the new customer in the shared queue', waits.others)]),
    ...(settings.browsers
      ? [spread(`Drawn on the page of ${settings.browsers} real browsers`, waits.drawn)]
      : []),
    spread('From sending a reply to the message server having it', waits.sent),
    spread('From “delivered” at the message server to the screen', waits.delivered),
  ],
)}

## Lost and doubled

Every message is looked up in the database, on the screens and at the message server. A reply also counts as lost when the screen never shows it as delivered.

${table(
  ['', 'Expected', 'Lost', 'Doubled'],
  [sums('Customer messages', run.received), sums('Replies', run.replies), sums('Labels', run.labels)],
)}

${counts.repeated} of the reports from the message server were sent twice on purpose. ${plural(counts.recovered, 'message')} came through catch-up instead of a report. Jobs left over at the end: ${run.jobs}.

## Requests

${table(
  ['Request', 'Count', 'p50', 'p95', 'Longest'],
  routes.map(({ route, times }) => [
    `\`${route}\``,
    number.format(times.length),
    ms(percentile(times, 0.5)),
    ms(percentile(times, 0.95)),
    ms(percentile(times, 1)),
  ]),
)}

${number.format(counts.requests)} requests, ${number.format(Math.round(counts.requests / settings.minutes))} a minute. The busiest person made ${number.format(counts.busiest)} in one minute, and the server allows 600.

${
  run.errors.length
    ? `Failed requests:\n\n${table(
        ['Request', 'Answer', 'Count'],
        run.errors.map(({ route, status, count }) => [`\`${route}\``, status || 'no answer', count]),
      )}`
    : 'No request failed.'
} Live lines that the server renewed after ten minutes, as it always does: ${counts.renewed}. Broken before that: ${run.breaks}. Sign-ins refused because too many came from the office's one address: ${counts.refused} of ${counts.signIns} tries.

## Memory, processor and database

${table(
  ['', 'At the start', 'At the end', 'Most'],
  [
    ['App, MB', use.app.first, use.app.last, use.app.most],
    ['Worker, MB', use.worker.first, use.worker.last, use.worker.most],
    ['Database connections', use.connections.first, use.connections.last, use.connections.most],
    ['Of these at work at one moment', use.active.first, use.active.last, use.active.most],
    ['Of these waiting for a lock', use.locked.first, use.locked.last, use.locked.most],
    ...(use.queue
      ? [['Oldest job waiting for a worker, ms', use.queue.first, use.queue.last, use.queue.most]]
      : []),
  ],
)}

The app used ${use.app.cores} processor cores on average and the worker ${use.worker.cores}. The whole machine was ${use.machine}% busy, with ${use.free} GB of memory free at the least. The database accepts ${use.allowed} connections. The test itself was held up for at most ${ms(use.lag)} ms, which counts in every wait above.

## What is real here and what is not

- Real: the production build of the app, the worker, PostgreSQL, sign-in, permissions, and every request that a person's screen makes.
- The people are programs. They send the requests of the app's own screens, hold the live line, reload when something changes, and say when they write. They do not draw anything.${settings.browsers ? ` ${settings.browsers} of them also had the app open in a real Chromium, which gives the drawn figure.` : ''}
- ${
    run.assign
      ? 'Every second message comes from a new customer. The app gives each new chat to one person by itself, and that person answers. The other half are customers who write again.'
      : 'Every second message comes from a new customer, whom all people see in the shared queue until one takes the chat. The other half are customers who write again. Sharing chats out by itself is off.'
  }
- The business already had ${number.format(settings.customers)} customers with ten messages each.
- The message server is a stand-in on the same machine. It signs its reports like the real one and gives four for each reply. ${
    run.through
      ? 'Every request went through a proxy with HTTPS on the same machine. WhatsApp and the internet are not part of this.'
      : 'WhatsApp, the internet, the proxy and HTTPS are not part of this.'
  }
- Everything runs on one machine, so the people take processor time from the server.
- Phones and laptops of real people have not been tried.
${problems.length ? `\n## Seen during the run\n\n${problems.map((problem) => `- ${problem}`).join('\n')}\n` : ''}
## Run it again

On a machine with a PostgreSQL that is only for tests, after setting the three variables in [POSTGRES.md](POSTGRES.md):

\`\`\`bash
npm run test:load
\`\`\`

It makes a database, builds and starts the app and the worker, runs for half an hour, writes this page and removes what it made. \`npm run test:load -- short\` takes about two minutes after the build and leaves this page alone. Settings follow as words: \`people=50 minutes=30 rounds=10 customers=2000 browsers=2\`, \`assign\` lets the app share chats out by itself, and \`built\` uses the last build again. Set \`CRM_LOAD_THROUGH\` to the https address of a proxy in front of the app to send every request through it.
`;
}
