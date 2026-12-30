// Keeps the licence notices equal to what is really installed, listed and deployed.
// node scripts/notices.mjs generate | check [folder]
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [command = 'check', root = '.'] = process.argv.slice(2);
const at = (...parts) => path.join(root, ...parts);
const read = (name) => readFileSync(at(name), 'utf8').replaceAll('\r\n', '\n');
const problems = [];

/** Every licence somebody has read. A package under any other one stops the check until it is added here. */
const known = [
  '(AFL-2.1 OR BSD-3-Clause)',
  '0BSD',
  'Apache-2.0',
  'Apache-2.0 AND LGPL-3.0-or-later',
  'Apache-2.0 AND LGPL-3.0-or-later AND MIT',
  'BSD-3-Clause',
  'CC-BY-4.0',
  'ISC',
  'LGPL-3.0-or-later',
  'MIT',
  'MIT-0',
  'MPL-2.0',
  'OFL-1.1',
];

const lock = Object.entries(JSON.parse(read('package-lock.json')).packages)
  .filter(([folder]) => folder)
  .map(([folder, entry]) => {
    const name = entry.name ?? folder.split('node_modules/').pop();
    const manifest = at(folder, 'package.json');
    const own = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : null;
    if (!known.includes(entry.license))
      problems.push(`${name} is under ${entry.license ?? 'no named licence'}, which nobody has read yet`);
    if (own && own.version !== entry.version)
      problems.push(`${name} is installed as ${own.version}, and the lockfile says ${entry.version}`);
    if (own && (own.license?.type ?? own.license) !== entry.license)
      problems.push(
        `${name} says ${own.license?.type ?? own.license}, and the lockfile says ${entry.license}`,
      );
    const platform = Boolean(entry.os ?? entry.cpu);
    if (!own && !entry.optional && !entry.devOptional) problems.push(`${name} is not installed`);
    return {
      ...{ folder, name, version: entry.version, licence: entry.license, platform, installed: Boolean(own) },
      kind: entry.dev ? 'tools' : platform || (entry.optional && !own) ? 'machine' : 'shipped',
    };
  });

const label = ({ name, version }) => `${name}@${version}`;
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const unique = (list) => [...new Set(list)].sort(order);

const listed = JSON.parse(read('docs/sbom.cdx.json')).components.map(({ group, name, version }) =>
  label({ name: group ? `${group}/${name}` : name, version }),
);
const locked = lock.map(label);
for (const one of unique(locked.filter((one) => !listed.includes(one))))
  problems.push(`docs/sbom.cdx.json misses ${one}`);
for (const one of unique(listed.filter((one) => !locked.includes(one))))
  problems.push(`docs/sbom.cdx.json still has ${one}`);

const images = JSON.parse(read('docs/images.json'));
const recipes = ['deploy', 'infra', '.github/workflows']
  .filter((folder) => existsSync(at(folder)))
  .flatMap((folder) => readdirSync(at(folder)).map((name) => `${folder}/${name}`))
  .filter((name) => /\.ya?ml$|Dockerfile$/.test(name));
const used = new Set();
for (const recipe of recipes) {
  const stages = new Set();
  for (const [, reference, stage] of read(recipe).matchAll(
    /^\s*(?:image:|FROM)\s+(\S+)(?:[ \t]+AS[ \t]+(\S+))?/gim,
  )) {
    const earlier = stages.has(reference);
    if (stage) stages.add(stage);
    // Built here, from the recipe itself or on an earlier stage of it.
    if (earlier || reference.includes('${')) continue;
    const [image, digest] = reference.split('@');
    if (!digest) problems.push(`${recipe}: ${image} has no digest`);
    else if (!images.some((one) => one.image === image && one.digest === digest))
      problems.push(`${recipe}: ${reference} is not in docs/images.json`);
    used.add(reference);
  }
}
for (const { image, digest } of images)
  if (!used.has(`${image}@${digest}`)) problems.push(`docs/images.json still has ${image}`);

const table = (kind) => {
  const mine = lock.filter((one) => one.kind === kind);
  const rows = unique(mine.map(({ licence }) => String(licence))).map((licence) => {
    const names = unique(mine.filter((one) => String(one.licence) === licence).map(label));
    return `| ${licence} | ${names.length} | ${names.join(', ')} |`;
  });
  return rows.length
    ? ['| Licence | Packages | Which |', '| --- | --- | --- |', ...rows].join('\n')
    : 'None.';
};
const made = `
### Packages in every installation

${table('shipped')}

### Packages that depend on the machine

npm installs only those that fit the system and processor. The parts of \`libvips\` bring no licence text, so it stands in THIRD_PARTY_LICENCES.txt. The others on Windows and on a Linux server bring their own.

${table('machine')}

### Packages used only to build and test

They are removed before the app is shipped.

${table('tools')}

### Programs that run beside the app

| Program | Licence | What it does here | Image |
| --- | --- | --- | --- |
${images.map(({ part, licence, source, use, image }) => `| ${part} | [${licence}](${source}) | ${use} | \`${image}\` |`).join('\n')}
`;

const licenceFile = /^(licen[cs]e|copying|notice|third.?party)/i;
const texts = new Map();
const without = [];
const licenceFiles = (folder) =>
  readdirSync(folder)
    .filter((name) => licenceFile.test(name) && statSync(path.join(folder, name)).isFile())
    .sort(order);
function collect(owner, folder) {
  const files = licenceFiles(folder);
  for (const name of files) {
    const text = readFileSync(path.join(folder, name), 'utf8')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+$/gm, '')
      .trim();
    if (text) texts.set(text, [...(texts.get(text) ?? []), owner]);
  }
  return files.length;
}
/** Folders of code that a package carries inside itself. */
function inside(owner, folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => order(a.name, b.name)))
    if (entry.isDirectory()) {
      const next = path.join(folder, entry.name);
      collect(
        `${path.relative(at('node_modules/next/dist/compiled'), next).replaceAll('\\', '/')}, inside ${owner}`,
        next,
      );
      inside(owner, next);
    }
}
for (const one of lock.filter(({ kind, installed }) => kind === 'shipped' && installed)) {
  if (!collect(label(one), at(one.folder))) without.push(one);
  const carried = at(one.folder, 'dist/compiled');
  if (one.name === 'next' && existsSync(carried)) inside(label(one), carried);
}
// Parts for one kind of machine differ from place to place, so a licence that they name without its text is kept here.
const machine = lock.filter(({ kind }) => kind === 'machine');
const kept = existsSync(at('docs/licences')) ? readdirSync(at('docs/licences')).sort(order) : [];
const keeps = (one) => kept.some((name) => String(one.licence).includes(path.parse(name).name));
for (const name of kept)
  texts.set(
    read(`docs/licences/${name}`).trim(),
    machine.filter(({ licence }) => String(licence).includes(path.parse(name).name)).map(label),
  );
for (const one of machine)
  if (one.installed && !keeps(one) && !licenceFiles(at(one.folder)).length)
    problems.push(`${label(one)} brings no text of its licence. Put it into docs/licences`);
const line = '='.repeat(80);
const licences = `Licence texts of the packages in every installation
Made by scripts/notices.mjs from the installed packages. Do not edit by hand.
${
  without.length
    ? `
These packages name a licence and bring no text of it:
${without.map((one) => `  ${label(one)} (${one.licence})`).join('\n')}
`
    : ''
}
${[...texts]
  .map(([text, owners]) => [unique(owners).join('\n'), text])
  .sort(([a], [b]) => order(a, b))
  .map(([owners, text]) => `${line}\n${owners}\n${line}\n\n${text}\n`)
  .join('\n')}`;

const [start, end] = ['<!-- made:start -->', '<!-- made:end -->'];
const notices = read('THIRD_PARTY_NOTICES.md');
const [before, rest = ''] = notices.split(start);
const after = rest.split(end)[1];
if (after === undefined) problems.push('THIRD_PARTY_NOTICES.md has lost the marks around its tables');
const files = {
  'THIRD_PARTY_NOTICES.md': `${before}${start}\n${made}\n${end}${after ?? ''}`,
  'THIRD_PARTY_LICENCES.txt': licences,
};
if (command === 'generate') {
  if (!problems.length) for (const [name, text] of Object.entries(files)) writeFileSync(at(name), text);
} else
  for (const [name, text] of Object.entries(files))
    if (!existsSync(at(name)) || read(name) !== text)
      problems.push(`${name} is out of date. Run npm run notices`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else
  console.log(
    `${lock.length} packages and ${images.length} images fit what is installed, listed and deployed`,
  );
