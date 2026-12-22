import type { APIRequestContext } from '@playwright/test';
import type { ConversationRecord } from '../src/records';
import type { Snapshot } from '../src/workspace';

const compose = (summary: Snapshot, records: ConversationRecord[]) => ({
  ...summary,
  conversations: records.map(({ conversation, contact }) => ({
    ...conversation,
    name: contact.name,
    phone: contact.identities.find(({ kind }) => kind === 'phone')?.value ?? null,
  })),
  messages: records.flatMap(({ messages }) => messages),
  opportunities: records.flatMap(({ opportunities }) => opportunities),
  tasks: records.flatMap(({ tasks }) => tasks),
});

/** The workspace summary with every conversation this person can open, loaded the way the inbox does it. */
export async function whole(client: APIRequestContext, workspace: string) {
  const get = async (path: string) => {
    const response = await client.get(path, { headers: { 'x-workspace': workspace } });
    if (!response.ok()) throw new Error(`${path} answered ${response.status()}`);
    return response.json();
  };
  const summary = await get('/api/workspace');
  const { rows } = summary.counts ? await get('/api/inbox') : { rows: [] };
  const ids = new Set<string>(rows.map((row: { conversation: string }) => row.conversation));
  return compose(summary, await Promise.all([...ids].map((id) => get(`/api/conversations/${id}`)))) as any;
}

export async function wholeInProcess(actor: string, workspace: string) {
  const { inboxFilters, listInbox } = await import('../src/inbox');
  const { readConversation } = await import('../src/records');
  const { readWorkspace } = await import('../src/workspace');
  const { rows } = await listInbox(actor, workspace, inboxFilters(new URLSearchParams()));
  const records = [];
  for (const id of new Set(rows.map(({ conversation }) => conversation)))
    records.push(await readConversation(actor, workspace, id));
  return compose(await readWorkspace(actor, workspace), records);
}
