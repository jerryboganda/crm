/** Every chat this person can open, loaded one by one the way the inbox does it. */
export async function readAll(actor: string, workspace: string) {
  const { inboxFilters, listInbox } = await import('../src/inbox');
  const { readConversation } = await import('../src/records');
  const { rows } = await listInbox(actor, workspace, inboxFilters(new URLSearchParams()));
  return Promise.all(
    [...new Set(rows.map(({ conversation }) => conversation))].map((id) =>
      readConversation(actor, workspace, id),
    ),
  );
}
