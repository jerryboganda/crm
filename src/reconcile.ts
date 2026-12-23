import { membership } from './access.ts';
import { merchantEvent, type Site, site as ask, SiteUnavailable } from './connector.ts';
import { scoped } from './db.ts';
import { ClientError } from './http.ts';
import { openIssue, settleIssues } from './issues.ts';
import { enqueue, type Job } from './jobs.ts';
import { takeEvent } from './merchant.ts';
import { mirrorOffers } from './offers.ts';
import { commerceOf } from './site.ts';

const pages = 50;
let nextRound = 0;

/** Finds the businesses whose daily check is due. The job itself notes when it ran. */
export async function scheduleReconcile(clock = Date.now()) {
  if (clock < nextRound) return;
  nextRound = clock + 60_000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string }>('select workspace_id from due_reconciliations()'),
  );
  for (const { workspace_id } of rows)
    await scoped('', workspace_id, (tx) =>
      tx.query(
        `insert into jobs (workspace_id,kind,subject) values ($1::uuid,'sales.reconcile',$1::uuid::text)
         on conflict (workspace_id,kind,subject) do update
           set run_at=now(),attempts=0,failed_at=null,last_error=null,id=gen_random_uuid()
           where jobs.failed_at<now()-interval '1 hour'`,
        [workspace_id],
      ),
    );
}

export const reconcileNow = (actor: string, workspace: string) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (!['owner', 'manager', 'finance'].includes(role)) throw new ClientError(403, 'denied');
      if (!(await commerceOf(tx, workspace))?.site) throw new ClientError(409, 'noSite');
      await enqueue(tx, workspace, 'sales.reconcile', workspace);
      return { id: workspace };
    },
    'sales.reconcile',
  );

/** Reads every order change since the last complete read, through the same door as the website's live events. */
export async function readChanges(workspace: string, id: string, site: Site) {
  let more = true;
  for (let page = 0; more && page < pages; page++) {
    const { rows } = await scoped('', workspace, (tx) =>
      tx.query<{ sync_cursor: string | null }>('select sync_cursor from integrations where id=$1', [id]),
    );
    const cursor = rows[0].sync_cursor;
    const answer = await ask.changes(site, cursor);
    let unreadable = 0;
    for (const raw of answer.events) {
      const event = merchantEvent.safeParse(raw);
      if (event.success) await takeEvent(workspace, event.data);
      else unreadable++;
    }
    if (unreadable)
      await scoped('', workspace, (tx) =>
        openIssue(tx, workspace, {
          kind: 'connection',
          subject: `events:${cursor ?? 'start'}`,
          code: 'unreadableEvents',
        }),
      );
    // Saved after its events, so a stop halfway reads the page again instead of losing it.
    await scoped('', workspace, (tx) =>
      tx.query('update integrations set sync_cursor=$2 where id=$1', [id, answer.cursor]),
    );
    more = answer.more && answer.cursor !== cursor;
  }
}

/**
 * Reads what changed at the website since the last complete read, through the same door as its live events. An event
 * that already arrived is dropped there, so running this again or late changes nothing.
 */
export async function reconcile({ workspace_id: workspace, attempts }: Job) {
  const commerce = await scoped('', workspace, (tx) => commerceOf(tx, workspace));
  if (!commerce) return;
  const { id, site } = commerce;
  let failure: string | null = null;
  try {
    if (site) {
      const offers = await ask.offers(site, {});
      await scoped('', workspace, (tx) => mirrorOffers(tx, workspace, id, offers, true));
      await readChanges(workspace, id, site);
    }
  } catch (error) {
    if (!(error instanceof SiteUnavailable)) throw error;
    failure = error.reason;
  }
  await scoped('', workspace, async (tx) => {
    await tx.query(
      `update integrations set sync_failure=$2,synced_at=case when $3::boolean then synced_at else now() end where id=$1`,
      [id, failure, failure !== null],
    );
    // One missed answer is ordinary. A website that stays silent needs someone to look.
    if (failure && attempts >= 3)
      await openIssue(tx, workspace, { kind: 'connection', subject: id, code: failure.split(':')[0] });
    if (!failure) await settleIssues(tx, 'connection', id, 'Working again');
    const { rows } = await tx.query<{ event_id: string; order_id: string | null }>(
      `select event_id,payload->>'orderId' order_id from merchant_events
       where disposition='pending' and received_at<now()-interval '1 day' order by received_at limit 200`,
    );
    for (const { event_id, order_id } of rows)
      await openIssue(tx, workspace, {
        kind: 'missing',
        subject: order_id ?? event_id,
        code: 'noPayment',
        event: event_id,
      });
  });
  if (failure) throw new SiteUnavailable(failure);
}
