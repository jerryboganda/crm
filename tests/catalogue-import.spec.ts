import { expect, test } from '@playwright/test';
import { openWorkspacePool, pgTransaction } from '../src/postgres';

test('S2.05 · preview and atomically import a mapped catalogue with scoped, repeatable commits', async ({
  baseURL,
  playwright,
}) => {
  const origin = new URL(baseURL!).origin;
  async function account(name: string) {
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin } });
    const response = await api.post('/api/auth/sign-up/email', {
      data: { email: `${name}@example.test`, name, password: 'only-a-local-catalogue-fixture' },
    });
    expect(response.ok()).toBeTruthy();
    return { api, id: (await response.json()).user.id as string };
  }
  const owner = await account('catalogue-owner');
  const outsider = await account('catalogue-outsider');
  const agent = await account('catalogue-agent');
  try {
    async function workspace({ api }: typeof owner, name: string) {
      const response = await api.post('/api/workspace', {
        data: { action: 'create', name, locale: 'en', currency: 'GBP', template: 'retail' },
      });
      expect(response.ok()).toBeTruthy();
      const id = (await response.json()).id as string;
      const headers = { 'x-workspace': id };
      return { id, headers, api };
    }
    const first = await workspace(owner, 'Catalogue A');
    const second = await workspace(outsider, 'Catalogue B');
    const snapshot = async ({ api, headers }: typeof first) => {
      const response = await api.get('/api/workspace', { headers });
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    const initial = await snapshot(first);
    const other = await snapshot(second);
    const existing = initial.products[0];
    const post = (data: object) => owner.api.post('/api/catalogue/import', { headers: first.headers, data });
    const act = (data: object) => owner.api.post('/api/workspace', { headers: first.headers, data });
    const draft = `\uFEFFTitle,Unit pennies,Code,Currency\r\n"Plan ""Pro"", annual",2399,${existing.sku},GBP\r\nStarter kit,825,NEW-001,GBP\r\n`;
    const mapping = { sku: 'Code', name: 'Title', amount_minor: 'Unit pennies' };

    const unmapped = await post({ action: 'preview', csv: draft });
    expect(unmapped.status()).toBe(200);
    expect(await unmapped.json()).toMatchObject({
      status: 'invalid',
      columns: ['Title', 'Unit pennies', 'Code', 'Currency'],
      issues: [{ code: 'mapping' }],
    });
    const response = await post({ action: 'preview', csv: draft, mapping });
    expect(response.status()).toBe(200);
    const preview = await response.json();
    expect(preview).toMatchObject({
      status: 'ready',
      currency: 'GBP',
      rows: [
        { sku: existing.sku, name: 'Plan "Pro", annual', amount: 2399, change: 'update' },
        { sku: 'NEW-001', name: 'Starter kit', amount: 825, change: 'add' },
      ],
    });
    expect((await snapshot(first)).products).toEqual(initial.products);

    const commit = { action: 'commit', csv: draft, mapping, revision: preview.revision };
    expect(
      (await outsider.api.post('/api/catalogue/import', { headers: first.headers, data: commit })).status(),
    ).toBe(403);
    expect(
      (await outsider.api.post('/api/catalogue/import', { headers: second.headers, data: commit })).status(),
    ).toBe(409);
    const invitation = await act({ action: 'invite', role: 'agent', email: 'catalogue-agent@example.test' });
    expect(invitation.ok()).toBeTruthy();
    const token = new URL((await invitation.json()).url).hash.split('.')[1];
    expect(
      (
        await agent.api.post('/api/workspace', { headers: first.headers, data: { action: 'join', token } })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await agent.api.post('/api/catalogue/import', {
          headers: first.headers,
          data: { action: 'preview', csv: draft },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await owner.api.post('/api/catalogue/import', {
          headers: { ...first.headers, origin: 'https://other.example.test' },
          data: commit,
        })
      ).status(),
    ).toBe(403);

    const invalid = await post({
      ...commit,
      csv:
        'sku,name,amount_minor,currency\r\nNO-WRITE,Would be valid,25,GBP\r\n' +
        'BAD,=SUM(1),2.99,USD\r\nBAD,A duplicate,299,GBP\r\n',
      mapping: { sku: 'sku', name: 'name', amount_minor: 'amount_minor' },
    });
    expect(invalid.status()).toBe(422);
    expect((await invalid.json()).issues).toEqual(
      expect.arrayContaining([
        { record: 3, code: 'currency' },
        { record: 3, field: 'name', code: 'formula' },
        { record: 3, field: 'amount_minor', code: 'value' },
        { record: 4, field: 'sku', code: 'duplicate' },
      ]),
    );
    expect((await snapshot(first)).products).toEqual(initial.products);
    const malformed = await post({
      action: 'preview',
      csv: 'sku,name,amount_minor\nA,"Missing closing quote,200',
    });
    expect(await malformed.json()).toMatchObject({ status: 'invalid', issues: [{ code: 'malformed' }] });

    const result = await post(commit);
    expect(result.status(), await result.text()).toBe(200);
    expect(await result.json()).toEqual({ status: 'committed', changed: 2 });
    const imported = (await snapshot(first)).products;
    expect(imported).toEqual(
      expect.arrayContaining([
        { ...existing, name: 'Plan "Pro", annual', amount: 2399 },
        expect.objectContaining({ sku: 'NEW-001', name: 'Starter kit', amount: 825, currency: 'GBP' }),
      ]),
    );
    expect((await snapshot(second)).products).toEqual(other.products);
    expect(await (await post(commit)).json()).toEqual({ status: 'committed', changed: 0 });
    expect((await snapshot(first)).products).toEqual(imported);

    const stale = 'sku,name,amount_minor\r\nNEW-001,New preview,1000\r\nWOULD-ADD,Do not insert,100';
    const stalePreview = await (await post({ action: 'preview', csv: stale })).json();
    expect(stalePreview.status).toBe('ready');
    expect(
      (await act({ action: 'product', sku: 'NEW-001', name: 'Changed since preview', amount: 777 })).ok(),
    ).toBeTruthy();
    expect((await post({ action: 'commit', csv: stale, revision: stalePreview.revision })).status()).toBe(
      409,
    );
    const afterStale = (await snapshot(first)).products;
    expect(afterStale).toContainEqual(
      expect.objectContaining({ sku: 'NEW-001', name: 'Changed since preview', amount: 777 }),
    );
    expect(afterStale.some(({ sku }: { sku: string }) => sku === 'WOULD-ADD')).toBe(false);

    if (process.env.CRM_TEST_DATABASE_URL) {
      const pool = await openWorkspacePool(process.env.CRM_TEST_DATABASE_URL);
      try {
        const entries = await pgTransaction(pool, async (tx) => {
          await tx.query("select set_config('crm.workspace',$1,true)", [first.id]);
          return tx.query('select actor,subject from tenant_audit where action=$1', ['catalogue.csv_import']);
        });
        expect(entries.rows).toEqual([{ actor: owner.id, subject: preview.revision }]);
      } finally {
        await pool.end();
      }
    }
  } finally {
    await Promise.all([owner.api.dispose(), outsider.api.dispose(), agent.api.dispose()]);
  }
});
