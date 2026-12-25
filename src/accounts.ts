import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit, inScope, membership, worksInbox } from './access.ts';
import { type MerchantEvent, site as ask } from './connector.ts';
import { scoped, type Transaction } from './db.ts';
import { openDeals } from './deal-facts.ts';
import { ClientError, uuid } from './http.ts';
import { limit } from './limits.ts';
import { requireSite } from './site.ts';
import { noteVisit } from './touches.ts';

const digestOf = (token: string) => createHash('sha256').update(token).digest('hex');

export const accountAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('find'), contact: uuid, identity: uuid }).strict(),
  z
    .object({
      action: z.literal('ask'),
      contact: uuid,
      account: z.string().min(1).max(120).optional(),
      /** The deal the customer registers for. Left out, it is their only open one, if there is just one. */
      opportunity: uuid.optional(),
    })
    .strict(),
  z.object({ action: z.literal('unlink'), account: uuid }).strict(),
]);

export type Account = { id: string; hint: string | null; method: 'sign-in' | 'email'; linked_at: string };
export const accountsOf = async (tx: Transaction, contact: string) =>
  (
    await tx.query<Account & { external_id: string }>(
      `select a.id,a.external_id,a.hint,a.method,a.linked_at from customer_accounts a
         join integrations i on (i.workspace_id,i.id)=(a.workspace_id,a.integration_id) and i.status='active'
       where a.contact_id=$1 and a.unlinked_at is null order by a.linked_at,a.id`,
      [contact],
    )
  ).rows;

/** A website should mask what it returns. This covers one that does not, because other people share the number. */
export const masked = (hint: string) =>
  hint
    .replace(/([^\s@]{1,64})@([^\s@.]+)/g, (_, name: string, host: string) => `${name[0]}•••@${host[0]}•••`)
    .replace(/\d(?=(?:[\s().-]?\d){3})/g, '•');

async function requireContact(tx: Transaction, workspace: string, actor: string, contact: string) {
  if (!worksInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
  const { rows } = await tx.query(
    `select p.id from contacts p where p.id=$1 and exists (select 1 from conversations c
       where (c.workspace_id,c.contact_id)=(p.workspace_id,p.id) and ${inScope('c')}) for update`,
    [contact],
  );
  if (!rows.length) throw new ClientError(404, 'missing', { subject: contact });
}

async function link(
  tx: Transaction,
  workspace: string,
  row: {
    integration: string;
    contact: string;
    external: string;
    hint?: string;
    method: Account['method'];
    by: string;
  },
) {
  const { rows } = await tx.query<{ id: string }>(
    `insert into customer_accounts (workspace_id,integration_id,contact_id,external_id,hint,method,linked_by)
     values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning id`,
    [
      workspace,
      row.integration,
      row.contact,
      row.external,
      row.hint ? masked(row.hint) : null,
      row.method,
      row.by,
    ],
  );
  if (rows[0]) {
    await audit(tx, workspace, row.by, 'account.linked', row.contact, { reason: row.method });
    return true;
  }
  const { rows: held } = await tx.query<{ id: string; contact_id: string }>(
    'select id,contact_id from customer_accounts where integration_id=$1 and external_id=$2 and unlinked_at is null',
    [row.integration, row.external],
  );
  if (!held[0] || held[0].contact_id === row.contact) return !!held[0];
  // One account and two profiles, so staff are asked whether both are the same person.
  await tx.query(
    `insert into contact_pairs (workspace_id,one_id,two_id,account_id,claimed_at)
     values ($1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),$4,now())
     on conflict (workspace_id,one_id,two_id) do update set account_id=excluded.account_id,claimed_at=excluded.claimed_at`,
    [workspace, row.contact, held[0].contact_id, held[0].id],
  );
  return false;
}

type Found = { linked: boolean; choices: { id: string; hint: string }[] };

/**
 * Looks for the customer's account by a number or address on record. Only a verified email with one match links by
 * itself. A phone never does, because families and shops share them.
 */
async function find(actor: string, workspace: string, contact: string, identity: string): Promise<Found> {
  const { at, by, integration } = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireContact(tx, workspace, actor, contact);
      const { rows } = await tx.query<{ kind: 'phone' | 'email'; value: string; verified: boolean }>(
        'select kind,value,verified_at is not null verified from contact_identities where id=$1 and contact_id=$2',
        [identity, contact],
      );
      if (!rows[0]) throw new ClientError(404, 'missing');
      const { id, site } = await requireSite(tx, workspace);
      await audit(tx, workspace, actor, 'account.searched', contact);
      return { at: site, by: rows[0], integration: id };
    },
    'account.find',
  );
  const found = await ask.findAccounts(at, by.kind === 'phone' ? { phone: by.value } : { email: by.value });
  const choices = found.map(({ id, hint }) => ({ id, hint: masked(hint) }));
  if (by.kind !== 'email' || !by.verified || choices.length !== 1) return { linked: false, choices };
  const linked = await scoped(actor, workspace, async (tx) => {
    await requireContact(tx, workspace, actor, contact);
    return link(tx, workspace, {
      integration,
      contact,
      external: choices[0].id,
      hint: choices[0].hint,
      method: 'email',
      by: actor,
    });
  });
  if (!linked) throw new ClientError(409, 'accountTaken');
  return { linked, choices: [] };
}

/** Makes the page where the customer signs in on the business's own website and agrees to be linked. */
async function askCustomer(
  actor: string,
  workspace: string,
  { contact, account, opportunity }: Extract<z.infer<typeof accountAction>, { action: 'ask' }>,
) {
  const token = randomBytes(32).toString('hex');
  const at = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireContact(tx, workspace, actor, contact);
      const { id, site } = await requireSite(tx, workspace);
      const { rows: deals } = await tx.query<{ id: string }>(
        `select p.id from opportunities p join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
         where c.contact_id=$1 and ${inScope('c')} and p.stage in ${openDeals} and ($2::uuid is null or p.id=$2) limit 2`,
        [contact, opportunity ?? null],
      );
      if (opportunity && !deals.length) throw new ClientError(404, 'missing');
      await tx.query(
        `insert into account_requests (workspace_id,integration_id,contact_id,digest,expected_id,requested_by,opportunity_id)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [
          workspace,
          id,
          contact,
          digestOf(token),
          account ?? null,
          actor,
          deals.length === 1 ? deals[0].id : null,
        ],
      );
      await audit(tx, workspace, actor, 'account.requested', contact);
      return site;
    },
    'account.ask',
  );
  return ask.linkAccount(at, { link: token, account });
}

export async function actAccount(
  actor: string,
  workspace: string,
  action: z.infer<typeof accountAction>,
): Promise<Found | { url: string } | { id: string }> {
  uuid.parse(workspace);
  await limit('lookup', actor);
  if (action.action === 'find') return find(actor, workspace, action.contact, action.identity);
  if (action.action === 'ask') return askCustomer(actor, workspace, action);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { rows } = await tx.query<{ contact_id: string }>(
        'select contact_id from customer_accounts where id=$1 and unlinked_at is null',
        [action.account],
      );
      if (!rows[0]) throw new ClientError(404, 'missing');
      await requireContact(tx, workspace, actor, rows[0].contact_id);
      await tx.query('update customer_accounts set unlinked_at=now() where id=$1', [action.account]);
      await audit(tx, workspace, actor, 'account.unlinked', rows[0].contact_id);
      return { id: action.account };
    },
    'account.unlink',
  );
}

/** Finishes a link the customer agreed to. Returns a reason when the account and the request do not fit. */
export async function claimAccount(
  tx: Transaction,
  workspace: string,
  event: Extract<MerchantEvent, { event: 'registration' }>,
) {
  const { account, link: token } = event;
  if (!token) return 'unclaimed';
  const { rows } = await tx.query<{
    id: string;
    integration_id: string;
    contact_id: string;
    expected_id: string | null;
    requested_by: string;
    opportunity_id: string | null;
  }>(
    `update account_requests set used_at=now() where digest=$1 and used_at is null and expires_at>now()
     returning id,integration_id,contact_id,expected_id,requested_by,opportunity_id`,
    [digestOf(token)],
  );
  const request = rows[0];
  if (!request) return 'linkExpired';
  if (request.expected_id && request.expected_id !== account.id) return 'accountDiffers';
  const { rows: chats } = await tx.query<{ id: string }>(
    `select c.id from conversations c left join opportunities p on (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) and p.id=$2
     where c.contact_id=$1 order by p.id is null,coalesce(c.last_message_at,c.created_at) desc,c.id limit 1`,
    [request.contact_id, request.opportunity_id],
  );
  if (chats[0]) await noteVisit(tx, workspace, chats[0].id, event);
  const linked = await link(tx, workspace, {
    integration: request.integration_id,
    contact: request.contact_id,
    external: account.id,
    hint: account.hint,
    method: 'sign-in',
    by: request.requested_by,
  });
  return linked ? 'linked' : 'accountTaken';
}
