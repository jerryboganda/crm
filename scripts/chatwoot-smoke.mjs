import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Chatwoot } from '../src/chatwoot.ts';

const base = process.env.CHATWOOT_URL;
const token = process.env.CHATWOOT_LOCAL_PLATFORM_TOKEN;
if (
  !base ||
  !/^http:\/\/127\.0\.0\.1:\d+$/.test(base) ||
  !token ||
  process.env.CHATWOOT_ALLOW_LOCAL_FIXTURES !== '1'
) {
  console.error(
    'BLOCKED: needs a disposable loopback Chatwoot CE instance, a platform token and explicit local fixture mode. See docs/PROVIDERS.md.',
  );
  process.exit(2);
}

const client = new Chatwoot(base);
async function tenant(label) {
  const account = await client.createAccount(token, `Local smoke ${label}`);
  const user = await client.createUser(
    token,
    `Local ${label}`,
    `${crypto.randomUUID()}@example.test`,
    `Aa1!${randomBytes(24).toString('hex')}`,
  );
  await client.addAccountAdmin(token, account.id, user.id);
  const inbox = await client.createTestInbox(account.id, user.access_token, `Synthetic API ${label}`);
  return { account: account.id, token: user.access_token, inbox: inbox.inbox_identifier };
}

try {
  const first = await tenant('education');
  const other = await tenant('retail');
  assert.notEqual(first.account, other.account);
  const buyer = await client.createTestContact(first.inbox, 'Synthetic buyer');
  const conversation = await client.openConversation(first.inbox, buyer.source_id);
  const history = () => client.messages(first.account, first.token, conversation.id);
  const incoming = await client.customerMessage(
    first.inbox,
    buyer.source_id,
    conversation.id,
    'Local synthetic enquiry',
  );
  assert(
    (await history()).payload.some(
      (message) => message.id === incoming.id && message.content === 'Local synthetic enquiry',
    ),
  );
  const outgoing = await client.reply(first.account, first.token, conversation.id, 'Local synthetic reply');
  const note = await client.reply(first.account, first.token, conversation.id, 'For staff only', true);
  assert((await history()).payload.some((message) => message.id === outgoing.id && !message.private));
  assert((await history()).payload.some((message) => message.id === note.id && message.private));
  await assert.rejects(
    () => client.messages(first.account, other.token, conversation.id),
    /HTTP (401|403|404)/,
  );
  console.log(
    'Local Chatwoot CE round trip passed for API inbox and account isolation. Synthetic accounts remain on the disposable instance.',
  );
} catch (err) {
  console.error(
    err instanceof Error && /^Chatwoot returned HTTP \d{3}$/.test(err.message)
      ? err.message
      : 'Chatwoot contract failed. Inspect the local instance with masked logs.',
  );
  process.exitCode = 1;
}
