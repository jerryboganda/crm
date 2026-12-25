import { openClaims } from './claims.ts';
import { can, inMoneyScope, inScope, membership, readsInbox } from './access.ts';
import { scoped } from './db.ts';
import { addressesOf } from './identity.ts';
import { enqueue, type Job } from './jobs.ts';
import { sendDigest, type DigestLine } from './mail.ts';
import { currencyDigits } from './money.ts';
import { homeOf } from './places.ts';
import { tasksWith } from './tasks.ts';
import { leaveLinks } from './unsubscribe.ts';

/** Once a morning in each business's own time zone, for the people who asked for it. */
export async function scheduleDigests() {
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string; today: string }>('select workspace_id,today::text from digests_due()'),
  );
  for (const { workspace_id, today } of rows)
    await scoped('', workspace_id, async (tx) => {
      const { rows: first } = await tx.query(
        'update workspaces set digested_on=$2::date where id=$1 and digested_on is distinct from $2::date returning 1',
        [workspace_id, today],
      );
      if (first.length) await enqueue(tx, workspace_id, 'digest.send', today);
    });
}

type Counts = Record<'waiting' | 'overdue' | 'today' | 'reviews' | 'payments', number>;

/** Counts what this one person may see, and says nothing about what is zero. */
export async function digestFor(person: string, workspace: string) {
  return scoped(person, workspace, async (tx) => {
    const member = await membership(tx, workspace, person);
    const reads = readsInbox(member.role);
    const leads = member.role === 'owner' || member.role === 'manager';
    const { rows } = await tx.query<Counts>(
      `select
        (select count(*)::int from conversations c where $2 and c.waiting_since is not null and ${inScope('c')}) waiting,
        (select count(*)::int from ${tasksWith()}
          where $2 and t.status='scheduled' and t.due_at<now() and ($3 or t.owner_id is null or t.owner_id=$1)
            and ${inScope('c')}) overdue,
        (select count(*)::int from ${tasksWith()}
          where $2 and t.status='scheduled' and t.due_at>=now() and t.due_at<now()+interval '16 hours'
            and ($3 or t.owner_id is null or t.owner_id=$1) and ${inScope('c')}) today,
        (select count(*)::int from reviews r join conversations c on c.id=r.conversation_id
          where $3 and r.state='open' and ${inScope('c')}) reviews,
        (select count(*)::int from manual_payments m join orders o on o.ref=m.ref join quotes q on q.id=o.quote_id
          join opportunities p on p.id=q.opportunity_id join conversations c on c.id=p.conversation_id
          where $4 and m.state='waiting' and ${inMoneyScope('c')})
        +(select count(*)::int from ${openClaims} where $4 and ${inMoneyScope('c')}) payments`,
      [person, reads, leads, can(member, 'verify_payments')],
    );
    const { rows: sales } = await tx.query<{ currency: string; paid: number; count: number }>(
      `select q.currency,sum(q.amount)::float8 paid,count(*)::int count from orders o join quotes q on q.id=o.quote_id
         join opportunities p on p.id=q.opportunity_id join conversations c on c.id=p.conversation_id
       where $1 and ${inScope('c')} and o.settled_at>=(date_trunc('day',now() at time zone $2)-interval '1 day') at time zone $2
         and o.settled_at<date_trunc('day',now() at time zone $2) at time zone $2 group by 1 order by 1`,
      [leads || member.role === 'finance', member.time_zone],
    );
    const money = sales.map(({ currency, paid, count }) => ({
      count,
      amount: `${currency} ${(paid / 10 ** currencyDigits(currency)).toFixed(currencyDigits(currency))}`,
    }));
    const lines: DigestLine[] = [
      ...(['waiting', 'overdue', 'today', 'reviews', 'payments'] as const)
        .filter((name) => rows[0][name] > 0)
        .map((name) => ({ name, count: rows[0][name] })),
      ...money.map(({ count, amount }) => ({ name: 'sales' as const, count, amount })),
    ];
    return { lines, business: member.name, url: `${await homeOf(tx)}/today` };
  });
}

export async function sendDigests({ workspace_id: workspace }: Job) {
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{ user_id: string }>('select user_id from memberships where digest and revoked_at is null'),
  );
  for (const { user_id } of rows) {
    const { lines, business, url } = await digestFor(user_id, workspace);
    // A quiet day needs no email.
    if (!lines.length) continue;
    const leave = await leaveLinks({ workspace, digest: user_id });
    for (const email of await addressesOf([user_id])) await sendDigest(email, url, business, lines, leave);
  }
}
