/** Fills a running local demo with accounts for each role. The password is public, so it works on this computer only. */
const address = process.argv[2] ?? 'http://127.0.0.1:3100';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(address)) throw new Error('The demo runs on this computer only');
const password = 'demo-accounts-only';
const people = {
  owner: ['Demo Owner', 'owner@demo.test'],
  manager: ['Demo Manager', 'manager@demo.test'],
  agent: ['Demo Agent', 'agent@demo.test'],
  finance: ['Demo Finance', 'finance@demo.test'],
};

async function signedIn(name, email) {
  let cookie = '';
  const ask = async (path, body, workspace = '') => {
    const response = await fetch(address + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        origin: address,
        cookie,
        'x-workspace': workspace,
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    const fresh = response.headers.getSetCookie().map((line) => line.split(';')[0]);
    if (fresh.length) cookie = fresh.join('; ');
    const answer = await response.json();
    if (!response.ok) throw new Error(`${path}: ${answer.error ?? answer.code}`);
    return answer;
  };
  await ask('/api/auth/sign-up/email', { name, email, password });
  return ask;
}

const { mode } = await (await fetch(`${address}/api/health`)).json();
if (mode !== 'fixture') throw new Error('Demo accounts are only for the embedded demo database');

const owner = await signedIn(...people.owner);
const businesses = [];
for (const [name, template, currency] of [
  ['Demo College', 'education', 'GBP'],
  ['Demo Shop', 'retail', 'EGP'],
])
  businesses.push(
    await owner('/api/workspace', {
      action: 'create',
      name,
      template,
      currency,
      locale: 'en',
      timeZone: 'Africa/Cairo',
    }),
  );
for (const role of ['manager', 'agent', 'finance']) {
  const member = await signedIn(...people[role]);
  for (const { id } of businesses) {
    const { url } = await owner('/api/workspace', { action: 'invite', role, email: people[role][1] }, id);
    await member('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, id);
  }
}
console.log(
  `Ready at ${address}. Accounts: ${Object.values(people)
    .map(([, email]) => email)
    .join(', ')}`,
);
