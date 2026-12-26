import { audit } from './access.ts';
import { Chatwoot, ChatwootError } from './chatwoot.ts';
import { clearOldComments } from './comments.ts';
import { chatwootServer } from './config.ts';
import { scoped } from './db.ts';
import { addressesOf } from './identity.ts';
import { credentialsFor } from './integrations.ts';
import { enqueue, type Job } from './jobs.ts';
import { sendMail } from './mail.ts';
import { objectStore } from './object-store.ts';
import { noteErasure } from './recover.ts';
import { origin } from './db.ts';
import { homeOf } from './places.ts';
import { ownersFix, queueAlerts } from './push.ts';

const due = new Map<string, number>();
/** Several workers may each take a round. The queue holds one job for one subject, so nothing runs twice. */
const every = (name: string, minutes: number, clock: number) => {
  if (clock < (due.get(name) ?? 0)) return false;
  due.set(name, clock + minutes * 60_000);
  return true;
};

export async function watchHealth(clock = Date.now()) {
  if (!every('health', 5, clock)) return;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string; code: string; opened: boolean }>('select * from health_changes()'),
  );
  for (const { workspace_id: workspace, code, opened } of rows)
    await scoped('', workspace, async (tx) => {
      if (!opened)
        return void (await tx.query(
          'update health_alerts set cleared_at=now() where code=$1 and cleared_at is null',
          [code],
        ));
      const { rows: fresh } = await tx.query(
        `insert into health_alerts as a (workspace_id,code,told_at) values ($1,$2,now())
         on conflict (workspace_id,code) do update set opened_at=now(),cleared_at=null,
           told_at=case when a.told_at<now()-interval '1 day' then now() else a.told_at end
         returning told_at=now() tell`,
        [workspace, code],
      );
      // A problem that comes and goes is told once a day.
      if ((fresh[0] as { tell: boolean }).tell) await enqueue(tx, workspace, 'health.tell', code);
    });
}

export async function tellHealth({ workspace_id: workspace, subject: code, attempts }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ name: string; owners: string[] }>(
      `select w.name,array(select user_id from memberships where role='owner' and revoked_at is null) owners
       from workspaces w,health_alerts a where w.id=$1 and a.code=$2 and a.cleared_at is null`,
      [workspace, code],
    );
    const { rows: staff } = await tx.query<{ user_id: string }>('select user_id from operators_to_tell()');
    return rows[0] && { ...rows[0], operators: staff.map(({ user_id }) => user_id), home: await homeOf(tx) };
  });
  if (!found) return;
  const owners = ownersFix.includes(code) ? found.owners : [];
  // Phones first and once, because a mail server in trouble would make this run again.
  if (attempts === 1)
    await scoped('', workspace, (tx) => queueAlerts(tx, workspace, code, [...found.operators, ...owners]));
  for (const email of await addressesOf(found.operators))
    await sendMail('client-trouble', email, `${origin}/operator`, found.name, '');
  for (const email of await addressesOf(owners))
    await sendMail('needs-attention', email, `${found.home}/today`, found.name, '');
}

export async function scheduleRetention(clock = Date.now()) {
  if (!every('retention', 24 * 60, clock)) return;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string }>('select workspace_id from open_workspaces()'),
  );
  for (const { workspace_id } of rows)
    await scoped('', workspace_id, (tx) => enqueue(tx, workspace_id, 'retention.run', workspace_id));
}

const filesAtOnce = 100;
const peopleAtOnce = 50;
const commentsAtOnce = 500;
/** Applies the owner's rules for how long things are kept. Without rules only what this app itself left behind is cleared. */
export async function applyRetention({ workspace_id: workspace }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    await tx.query(
      "delete from webhook_deliveries where state in ('delivered','failed') and created_at<now()-interval '30 days'",
    );
    const { rows: rules } = await tx.query<{ files_months: number | null; people_months: number | null }>(
      'select files_months,people_months from retention_rules',
    );
    // The agent copies a picture before its answer is certain, and nobody sends an answer of it that failed again.
    const { rows: unsent } = await tx.query<{ id: string }>(
      `select f.id from attachments f left join messages m on (m.workspace_id,m.id)=(f.workspace_id,f.message_id)
       where f.uploaded_by is null and f.image_id is not null and f.failure is null
         and f.created_at<now()-interval '1 day'
         and (f.message_id is null or (m.state='failed' and m.answers_id is not null))
       order by f.created_at,f.id limit ${filesAtOnce}`,
    );
    const { files_months: files = null, people_months: people = null } = rules[0] ?? {};
    // Somebody whose access still runs is a customer, however quiet.
    const { rows: gone } = await tx.query<{ id: string }>(
      `select p.id from contacts p where $1::int is not null and p.erased_at is null and p.merged_into is null
         and p.created_at<now()-make_interval(months=>$1::int)
         and not exists (select 1 from conversations c where c.contact_id=p.id
           and coalesce(c.last_message_at,c.created_at)>=now()-make_interval(months=>$1::int))
         and not exists (select 1 from orders o join quotes q on q.id=o.quote_id join opportunities d on d.id=q.opportunity_id
           join conversations c on c.id=d.conversation_id where c.contact_id=p.id
             and (o.access_until>now() or o.settled_at>=now()-make_interval(months=>$1::int)))
         and not exists (select 1 from jobs j where j.kind='customer.forget' and j.subject=p.id::text)
       order by p.created_at,p.id limit ${peopleAtOnce}`,
      [people],
    );
    for (const { id } of gone) await enqueue(tx, workspace, 'customer.forget', id);
    const comments = people ? await clearOldComments(tx, workspace, people, commentsAtOnce) : 0;
    const { rows: old } = await tx.query<{ id: string }>(
      `select id from attachments where $1::int is not null and ready_at is not null
         and created_at<now()-make_interval(months=>$1::int) order by created_at,id limit ${filesAtOnce}`,
      [files],
    );
    if (gone.length || old.length || comments)
      await audit(tx, workspace, 'system', 'retention.applied', workspace, {
        after: { people: gone.length, files: old.length, ...(comments && { comments }) },
      });
    return {
      files: old.map(({ id }) => id),
      unsent: unsent.map(({ id }) => id),
      more:
        gone.length === peopleAtOnce ||
        old.length === filesAtOnce ||
        unsent.length === filesAtOnce ||
        comments === commentsAtOnce,
    };
  });
  for (const [failure, files] of [
    ['fileUnsent', found.unsent],
    ['fileExpired', found.files],
  ] as const) {
    if (!files.length) continue;
    for (const id of files) await objectStore().remove(`${workspace}/${id}`);
    await scoped('', workspace, (tx) =>
      tx.query(
        'update attachments set ready_at=null,failure=$2 where id=any($1::uuid[]) and (ready_at is not null or failure is null)',
        [files, failure],
      ),
    );
  }
  await scoped('', workspace, async (tx) => {
    if (found.more) await enqueue(tx, workspace, 'retention.run', workspace, 5);
  });
}

/** Removes one customer everywhere this service put them: the message server, the file store, then our own records. */
export async function forgetCustomer({ workspace_id: workspace, subject: id }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    // Merged profiles are one person, and a request about any of them is about all.
    const { rows: people } = await tx.query<{ id: string }>(
      `select p.id from contacts p join contacts asked on asked.id=$1
       where coalesce(p.merged_into,p.id)=coalesce(asked.merged_into,asked.id) and p.erased_at is null`,
      [id],
    );
    if (!people.length) return;
    const everyone = people.map((person) => person.id);
    const { rows: files } = await tx.query<{ id: string }>(
      'select a.id from attachments a join conversations c on c.id=a.conversation_id where c.contact_id=any($1::uuid[])',
      [everyone],
    );
    const { rows: sources } = await tx.query<{ external_id: string }>(
      `select s.external_id::text external_id from contact_sources s join integrations i on i.id=s.integration_id
       where s.contact_id=any($1::uuid[]) and i.kind='chatwoot' and i.status='active'`,
      [everyone],
    );
    const api = sources.length ? await credentialsFor(tx, workspace, 'chatwoot', 'api') : null;
    return { files, sources, api, everyone };
  });
  if (!found) return;
  for (const person of found.everyone) await noteErasure(workspace, person);
  const [token] = found.api?.secrets ?? [];
  if (token)
    for (const { external_id } of found.sources)
      await gone(() =>
        new Chatwoot(chatwootServer()).deleteContact(
          Number(found.api!.external_id),
          token,
          Number(external_id),
        ),
      );
  for (const file of found.files) await objectStore().remove(`${workspace}/${file.id}`);
  await scoped('', workspace, async (tx) => {
    await tx.query('select forget_customer($1)', [id]);
    for (const person of found.everyone) await audit(tx, workspace, 'system', 'contact.erased', person);
  });
}

export async function gone(remove: () => Promise<unknown>) {
  try {
    await remove();
  } catch (error) {
    if (!(error instanceof ChatwootError && error.status === 404)) throw error;
  }
}
