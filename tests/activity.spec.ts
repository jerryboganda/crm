import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { act, shop } from './commerce';
import { person } from './people';
import { activityFilters, describe, readActivity } from '../src/activity';
import { readContact } from '../src/records';

const read = (actor: string, workspace: string, filters: object = {}) =>
  readActivity(actor, workspace, activityFilters.parse(filters));

test('B.044 · every action this product records has its own words in the activity log', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) =>
    /\.ts$/.test(name),
  );
  const found = new Set<string>();
  for (const name of files) {
    const code = readFileSync(join('src', name), 'utf8');
    for (const [call] of code.matchAll(/\baudit(?:Once)?\([^;]{0,240}/g)) {
      const words = [...call.matchAll(/['`]([a-z_]+\.[a-z_.-]*)/g)].map(([, word]) => word);
      for (const word of words) found.add(word);
    }
  }
  expect(found.size).toBeGreaterThan(70);
  expect([...found].filter((action) => !describe(action))).toEqual([]);
});

test('B.044 · an owner sees who did what, by topic and person, and nobody else can', async () => {
  const [owner, agent, other] = [
    await person('Activity Owner'),
    await person('Activity Agent'),
    await person('Activity Other'),
  ];
  const [one, two] = [await shop(owner, 'Watched'), await shop(other, 'Next door')];
  await one.join(agent, 'agent');
  await two.say('Next door says hello', other);
  await act(owner, one.id, {
    action: 'assign',
    conversation: one.conversation,
    member: agent.id,
    note: 'Better placed to help',
  });
  await one.say('Hello from the agent', agent);
  await readContact(agent.id, one.id, one.contact);
  await expect(
    act(agent, one.id, { action: 'invite', email: 'x@example.test', role: 'agent' }),
  ).rejects.toThrow();

  const all = await read(owner.id, one.id);
  const of = (rows: typeof all.rows) => rows.map(({ did, person: who }) => `${who}: ${did}`);
  for (const line of [
    'Activity Agent: reply',
    'Activity Agent: contactOpened',
    'Activity Agent: denied',
    'Activity Agent: joined',
    'Activity Owner: created',
  ])
    expect(of(all.rows)).toContain(line);
  expect(all.rows.filter(({ did }) => !did)).toEqual([]);
  expect(all.rows.find(({ did }) => did === 'contactOpened')!.link).toEqual({ customer: one.contact });
  expect(all.people.map(({ name }) => name)).toEqual(['Activity Agent', 'Activity Owner']);

  const access = await read(owner.id, one.id, { topic: 'access', person: agent.id });
  expect(new Set(of(access.rows))).toEqual(
    new Set(['Activity Agent: contactOpened', 'Activity Agent: denied']),
  );
  const kinds = await Promise.all(
    (['access', 'people', 'customers', 'sales', 'automatic', 'settings'] as const).map((topic) =>
      read(owner.id, one.id, { topic }),
    ),
  );
  const ids = kinds.flatMap(({ rows }) => rows.map(({ id }) => id));
  expect(new Set(ids).size, 'each entry has one topic').toBe(ids.length);
  expect([...ids].sort()).toEqual((await read(owner.id, one.id)).rows.map(({ id }) => id).sort());

  for (let turn = 0; turn < 60; turn++)
    await one.query(
      "insert into tenant_audit (workspace_id,id,actor,action,subject) values ($1,gen_random_uuid(),$2,'reply','x')",
      [one.id, agent.id],
    );
  const first = await read(owner.id, one.id, { person: agent.id });
  expect(first.rows).toHaveLength(50);
  const rest = await read(owner.id, one.id, { person: agent.id, cursor: first.next! });
  expect(rest.next).toBeNull();
  expect(new Set([...first.rows, ...rest.rows].map(({ id }) => id)).size).toBe(
    first.rows.length + rest.rows.length,
  );

  for (const who of [agent, other]) await expect(read(who.id, one.id)).rejects.toMatchObject({ status: 403 });
});
