import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { executionFiles } from './execution-register.mjs';

const path = (name) => new URL(`../docs/${name}`, import.meta.url);
const text = readFileSync(path('BRIEF.md'), 'utf8');
const [body, ...cases] = text.split(/^\[ \] /m);
const annotations = JSON.parse(readFileSync(path('requirement-evidence.json'), 'utf8'));
const required = ['S1', 'S2', '0', '1', '2', '3', '4', '5'].flatMap((phase) =>
  Array.from({ length: 10 }, (_, index) => `${phase}.${String(index + 1).padStart(2, '0')}`),
);
const components = {
  S1: 'Workspace, access, setup',
  S2: 'Billing and operations',
  0: 'Integration and baseline',
  1: 'Inbox and customers',
  2: 'Commerce',
  3: 'Tasks and automation',
  4: 'AI and review',
  5: 'Reporting and release',
};
const entries = [];
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

function add(id, title, original, behaviour, approach, component, line) {
  assert(behaviour.trim(), `${id} is empty`);
  const make = (identifier, clause) => ({
    id: identifier,
    sourceLine: line,
    originalText: clause,
    expected: clause,
    failure: `Record a failure if this obligation is omitted or its expected outcome differs: ${clause}`,
    component,
    dependencies: [],
    owner: null,
    implementation: 'open',
    verification: 'pending',
    tests: [],
    build: null,
    evidence: [],
    reviewer: null,
    blockers: [],
    ...annotations[identifier],
  });
  const children = [...sentences.segment(behaviour)]
    .flatMap(({ segment }) => segment.trim().split(/;\s+/))
    .filter(Boolean)
    .map((clause, index) => make(`${id}/${String(index + 1).padStart(2, '0')}`, clause));
  entries.push({ ...make(id, original), title, approach, children });
}

let offset = body.length;
const trailing = [];
for (const raw of cases) {
  const line = text.slice(0, offset).split('\n').length;
  offset += '[ ] '.length + raw.length;
  const [original] = raw.split(/\r?\n/);
  const parsed = original.match(/^(\S+) · (.+) \((Reuse|Adapt|Build|Verify)\) — (.+)$/);
  assert(parsed, `Invalid acceptance row at line ${line}: ${original}`);
  const [, id, title, approach, behaviour] = parsed;
  add(id, title, `[ ] ${original}`, behaviour, approach, components[id.split('.')[0]], line);
  raw
    .split(/\r?\n/)
    .slice(1)
    .forEach((part, index) => {
      if (!/^(Owner \/ build|\[.*\]\(https:\/\/)/.test(part))
        trailing.push({ text: part, line: line + index + 1 });
    });
}
assert.deepEqual(
  entries.map(({ id }) => id),
  required,
  'Acceptance IDs or ordering changed',
);

let paragraph = [];
function flush() {
  if (!paragraph.length) return;
  const line = paragraph[0].line;
  const source = paragraph.map((part) => part.text).join('\n');
  add(
    `B.${String(line).padStart(3, '0')}`,
    `Brief, line ${line}`,
    source,
    source,
    'Brief',
    'Cross-cutting',
    line,
  );
  paragraph = [];
}
body.split(/\r?\n/).forEach((part, index) => {
  if (part.trim()) paragraph.push({ text: part, line: index + 1 });
  else flush();
});
flush();
for (const part of trailing) {
  if (!part.text.trim()) flush();
  else paragraph.push(part);
}
flush();

const all = entries.flatMap((entry) => [entry, ...entry.children]);
assert.equal(new Set(all.map(({ id }) => id)).size, all.length, 'Duplicate subcase ID');
for (const id of Object.keys(annotations))
  assert(
    all.some((row) => row.id === id),
    `Unknown evidence ID ${id}`,
  );
for (const row of all) {
  assert(['open', 'partial', 'implemented'].includes(row.implementation), `Invalid implementation ${row.id}`);
  assert(
    ['pending', 'fixture', 'sandbox', 'live', 'human', 'accepted'].includes(row.verification),
    `Invalid verification ${row.id}`,
  );
  if (row.verification !== 'pending')
    assert(row.tests.length && row.evidence.length && row.build, `Missing evidence ${row.id}`);
  if (row.verification === 'accepted') {
    assert(
      row.implementation === 'implemented' && row.reviewer && row.owner && !row.blockers.length,
      `Incomplete acceptance ${row.id}`,
    );
    assert(
      row.children?.every(({ verification }) => verification === 'accepted') ?? true,
      `Unaccepted child ${row.id}`,
    );
  }
}

const files = {
  ...executionFiles(entries, required.length),
  'requirements.json': JSON.stringify({ acceptanceCount: required.length, entries }, null, 2) + '\n',
  'ACCEPTANCE.md':
    '# Acceptance checklist\n\nGenerated from [the brief](BRIEF.md) and [the evidence ledger](requirement-evidence.json).\n\n' +
    entries
      .map(
        (row) =>
          `- [${row.verification === 'accepted' ? 'x' : ' '}] **${row.id} ${row.title}** · ${row.implementation} / ${row.verification}\n` +
          row.children
            .map(
              (child) =>
                `  - [${child.verification === 'accepted' ? 'x' : ' '}] [${child.id}](BRIEF.md#L${child.sourceLine}) ${child.originalText.replace(/\n/g, ' ')}\n`,
            )
            .join(''),
      )
      .join(''),
};
if (process.argv[2] === 'generate') {
  for (const [name, contents] of Object.entries(files)) writeFileSync(path(name), contents);
} else {
  for (const [name, contents] of Object.entries(files)) {
    assert.equal(
      readFileSync(path(name), 'utf8'),
      contents,
      `Run npm run requirements to regenerate ${name}`,
    );
  }
}
const open = all.filter(({ verification }) => verification !== 'accepted');
console.log(
  `${required.length} acceptance IDs, ${entries.length - required.length} cross-cutting entries, ${all.length - entries.length} linked subcases, ${open.length} unaccepted`,
);
if (process.argv[2] === 'release' && open.length) {
  console.error(
    `Release blocked. Open acceptance IDs: ${entries
      .filter((row) => required.includes(row.id) && row.verification !== 'accepted')
      .map(({ id }) => id)
      .join(', ')}`,
  );
  process.exitCode = 1;
}
