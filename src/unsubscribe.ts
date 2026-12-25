import { createHmac } from 'node:crypto';
import { hasLeft, recordLeave } from './consent.ts';
import { database, origin, scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { sameText } from './tokens.ts';

type Reader = { workspace: string } & ({ digest: string } | { conversation: string });
export type LeaveLinks = {
  /** For people. Opening it changes nothing, because mail scanners open every link. */
  page: string;
  /** For the mail program's own button, which posts here without asking anything. */
  click: string;
};
export type LeaveView = {
  what: 'digest' | 'messages';
  business: string;
  locale: 'en' | 'ar';
  left: boolean;
};

const bytes = (uuid: string) => Buffer.from(uuid.replaceAll('-', ''), 'hex');
const uuidOf = (part: Buffer) =>
  part.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/** One letter for what is left, sixteen bytes of proof, the business, then who leaves. Nothing about it is stored. */
async function tokenOf(what: 'd' | 'c', workspace: Buffer, who: Buffer) {
  const { secret } = await database();
  const proof = createHmac('sha256', secret)
    .update('unsubscribe-v1')
    .update(what)
    .update(workspace)
    .update(who)
    .digest()
    .subarray(0, 16);
  return Buffer.concat([Buffer.from(what), proof, workspace, who]).toString('base64url');
}

export async function leaveLinks(reader: Reader, home = origin): Promise<LeaveLinks> {
  const token =
    'digest' in reader
      ? await tokenOf('d', bytes(reader.workspace), Buffer.from(reader.digest))
      : await tokenOf('c', bytes(reader.workspace), bytes(reader.conversation));
  return { page: `${home}/unsubscribe/${token}`, click: `${home}/api/unsubscribe/${token}` };
}

async function readerOf(token: string): Promise<Reader | null> {
  if (!/^[\w-]{60,200}$/.test(token)) return null;
  const parts = Buffer.from(token, 'base64url');
  const [what, workspace, who] = [
    parts.subarray(0, 1).toString(),
    parts.subarray(17, 33),
    parts.subarray(33),
  ];
  if ((what !== 'd' && what !== 'c') || !sameText(token, await tokenOf(what, workspace, who))) return null;
  return what === 'd'
    ? { workspace: uuidOf(workspace), digest: who.toString() }
    : { workspace: uuidOf(workspace), conversation: uuidOf(who) };
}

async function viewOf(tx: Transaction, reader: Reader): Promise<LeaveView | null> {
  if ('digest' in reader) {
    const { rows } = await tx.query<Omit<LeaveView, 'what'>>(
      `select w.name business,w.locale,not exists (select 1 from memberships where user_id=$2 and digest
         and revoked_at is null) "left" from workspaces w where w.id=$1`,
      [reader.workspace, reader.digest],
    );
    return rows[0] ? { what: 'digest', ...rows[0] } : null;
  }
  const { rows } = await tx.query<Omit<LeaveView, 'what'>>(
    `select w.name business,coalesce(c.language,w.locale) locale,c.erased_at is not null "left"
     from conversations c join workspaces w on w.id=c.workspace_id where c.id=$1`,
    [reader.conversation],
  );
  if (!rows[0]) return null;
  const left = rows[0].left || (await hasLeft(tx, reader.workspace, reader.conversation));
  return { what: 'messages', ...rows[0], left };
}

export async function leaveView(token: string) {
  const reader = await readerOf(token);
  return reader && scoped('', reader.workspace, (tx) => viewOf(tx, reader));
}

/** Anyone who holds the email may do this, and doing it twice is the same as once. */
export async function leave(token: string): Promise<LeaveView> {
  const reader = await readerOf(token);
  const view =
    reader &&
    (await scoped('', reader.workspace, async (tx) => {
      // The mail program's button and the page can be pressed together. The second one finds it done.
      if ('conversation' in reader)
        await tx.query('select 1 from conversations where id=$1 for update', [reader.conversation]);
      const before = await viewOf(tx, reader);
      if (!before || before.left) return before;
      if ('digest' in reader)
        await tx.query('update memberships set digest=false where user_id=$1', [reader.digest]);
      else await recordLeave(tx, reader.workspace, reader.conversation);
      return { ...before, left: true };
    }));
  if (!view) throw new ClientError(404, 'missing');
  return view;
}
