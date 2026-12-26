import { z } from 'zod';
import { audit, can, membership, type Membership } from './access.ts';
import { filesAfter, writeFiles, writeRecords } from './business-file.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue, PermanentFailure, type Job } from './jobs.ts';
import { limit } from './limits.ts';
import { objectStore } from './object-store.ts';
import { platformLook } from './platform-look.ts';
import { buildReport, filtersFor, type Format, type ReportKind, reportKinds } from './reports/files.ts';
import { csvFile, pageFile } from './sheets.ts';
import { workbook } from './xlsx.ts';
import { seen } from './views.ts';

/** What the page of downloads offers. The other reports and lists are asked for where they are read. */
const offered = ['sales', 'customers', 'staff'] as const;
export type ExportKind = (typeof offered)[number];
type AnyKind = ReportKind | 'business';
/** What each role can read on screen, as files. Finance sees money and no names, and staff reports are for supervisors. */
const readable: Partial<Record<Membership['role'], readonly ReportKind[]>> = {
  owner: reportKinds,
  manager: reportKinds,
  finance: ['sales', 'deals', 'targets'],
  agent: ['sales', 'customers', 'deals', 'targets', 'results', 'summary', 'saved'],
};
const kindsFor = (member: Membership) =>
  (can(member, 'export_data') && readable[member.role]) || ([] as readonly ReportKind[]);

async function requireExporter(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  const allowed = kindsFor(member);
  if (!allowed.length) throw new ClientError(403, 'denied');
  return { role: member.role, allowed };
}
const lifetimeHours = 24;

const written: Record<Format, [ending: string, type: string]> = {
  csv: ['csv', 'text/csv; charset=utf-8'],
  xlsx: ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  page: ['json', 'application/json; charset=utf-8'],
};

export const exportAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('request'),
      kind: z.enum(reportKinds),
      /** The address of the report or list on the screen, without its place. */
      filters: z.record(z.string().max(20), z.string().max(8000)).default({}),
      fullContacts: z.boolean().default(false),
      format: z.enum(['csv', 'xlsx', 'page']).optional(),
      locale: z.enum(['en', 'ar']).optional(),
    })
    .strict()
    .superRefine(({ kind, filters }, context) => {
      if (!filtersFor[kind].safeParse(filters).success)
        context.addIssue({ code: 'custom', path: ['filters'], message: 'Unknown filter' });
    }),
  z.object({ action: z.literal('business') }).strict(),
  z.object({ action: z.literal('discard'), export: uuid }).strict(),
]);

export type ExportRow = {
  id: string;
  kind: AnyKind;
  part: number;
  filters: Record<string, string>;
  format: Format;
  full_contacts: boolean;
  by: string;
  mine: boolean;
  state: 'waiting' | 'ready' | 'failed' | 'gone';
  /** Why there is no file, where asking again the same way would not help. */
  failure: 'tooLarge' | 'tooLong' | null;
  rows: number | null;
  byte_count: number | null;
  created_at: string;
  expires_at: string | null;
};

const objectKey = (workspace: string, id: string) => `exports/${workspace}/${id}`;

export function readExports(actor: string, workspace: string) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role, allowed } = await requireExporter(tx, workspace, actor);
      const { rows } = await tx.query<ExportRow>(
        `select e.id,e.kind,e.part,e.filters,e.format,e.failure,e.full_contacts,m.name "by",e.requested_by=$1 mine,
           case when e.state='ready' and e.expires_at<=now() then 'gone' else e.state end state,e.rows,e.byte_count::float8 byte_count,
           e.created_at,e.expires_at from exports e join memberships m on (m.workspace_id,m.user_id)=(e.workspace_id,e.requested_by)
         where $2 or e.requested_by=$1 order by e.created_at desc,e.id limit 50`,
        [actor, role === 'owner'],
      );
      return {
        kinds: offered.filter((kind) => allowed.includes(kind)),
        fullContacts: role === 'owner',
        rows,
      };
    },
    'export.list',
  );
}
export type Exports = Awaited<ReturnType<typeof readExports>>;

export async function actExports(actor: string, workspace: string, action: z.infer<typeof exportAction>) {
  uuid.parse(workspace);
  if (action.action !== 'discard') await limit('export', actor);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role, allowed } = await requireExporter(tx, workspace, actor);
      if (action.action === 'discard') {
        const { rows } = await tx.query(
          "select id from exports where id=$1 and ($2 or requested_by=$3) and state<>'gone' for update",
          [action.export, role === 'owner', actor],
        );
        if (!rows.length) throw new ClientError(404, 'missing', { subject: action.export });
        await enqueue(tx, workspace, 'export.expire', action.export);
        await tx.query("update exports set state='gone' where id=$1", [action.export]);
        await audit(tx, workspace, actor, 'export.discarded', action.export);
        return { id: action.export };
      }
      if (action.action === 'business') {
        if (role !== 'owner') throw new ClientError(403, 'denied');
        const { rows: busy } = await tx.query(
          "select 1 from exports where kind='business' and state='waiting'",
        );
        if (busy.length) throw new ClientError(409, 'exportRunning');
        const id = await nextPart(tx, workspace, actor);
        await audit(tx, workspace, actor, 'export.requested', id, { after: { kind: 'business' } });
        return { id };
      }
      if (!allowed.includes(action.kind) || (action.fullContacts && role !== 'owner'))
        throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{ id: string }>(
        `insert into exports (workspace_id,kind,filters,full_contacts,requested_by,format,locale)
         values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [
          workspace,
          action.kind,
          action.filters,
          action.fullContacts && action.kind === 'customers',
          actor,
          action.format ?? 'csv',
          action.locale ?? 'en',
        ],
      );
      await enqueue(tx, workspace, 'export.build', rows[0].id);
      await audit(tx, workspace, actor, 'export.requested', rows[0].id, {
        after: {
          kind: action.kind,
          format: action.format ?? 'csv',
          contacts: action.fullContacts ? 'full' : 'masked',
        },
      });
      return { id: rows[0].id };
    },
    `export.${action.action}`,
  );
}

async function nextPart(tx: Transaction, workspace: string, actor: string, part = 1, after?: string) {
  const { rows } = await tx.query<{ id: string }>(
    `insert into exports (workspace_id,kind,filters,requested_by,part,after_file) values ($1,'business','{}',$2,$3,$4)
     returning id`,
    [workspace, actor, part, after ?? null],
  );
  await enqueue(tx, workspace, 'export.build', rows[0].id);
  return rows[0].id;
}

/** Reads the file for one download. The person must still be allowed to have it, and each download leaves a record. */
export async function openExport(actor: string, workspace: string, id: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  await limit('download', actor);
  const file = await scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      const { role } = member;
      const allowed = kindsFor(member);
      const { rows } = await tx.query<{
        kind: AnyKind;
        format: Format;
        part: number;
        byte_count: number;
        full_contacts: boolean;
      }>(
        `select kind,format,part,byte_count::float8 byte_count,full_contacts from exports where id=$1 and ($2 or requested_by=$3)
           and state='ready' and expires_at>now()`,
        [id, role === 'owner', actor],
      );
      const found = rows[0];
      if (!allowed.length || (found && found.kind !== 'business' && !allowed.includes(found.kind)))
        throw new ClientError(403, 'denied', { subject: id });
      if (!found) throw new ClientError(404, 'missing', { subject: id });
      if ((found.full_contacts || found.kind === 'business') && role !== 'owner')
        throw new ClientError(403, 'denied', { subject: id });
      await audit(tx, workspace, actor, 'export.downloaded', id);
      await seen(tx, workspace, actor, 'export', id);
      return found;
    },
    'export.download',
  );
  const [ending, type] = file.kind === 'business' ? ['zip', 'application/zip'] : written[file.format];
  const name =
    file.kind !== 'business'
      ? file.kind
      : file.part === 1
        ? 'business-records'
        : `business-files-${file.part - 1}`;
  return {
    bytes: await objectStore().get(objectKey(workspace, id), file.byte_count),
    name: `${name}.${ending}`,
    type,
  };
}

/**
 * A file holds what somebody could see on the day they asked. When they see less, it closes and they ask again. One
 * that is still being made closes too, because it may have been read before the change.
 */
export async function closeFiles(tx: Transaction, workspace: string, people: string[]) {
  const { rows } = await tx.query<{ id: string }>(
    `update exports e set state='gone' from memberships m
     where (m.workspace_id,m.user_id)=(e.workspace_id,e.requested_by) and m.user_id=any($1::text[])
       and (m.role in ('agent','finance') or m.scope='teams') and e.kind<>'business' and e.state in ('waiting','ready')
     returning e.id`,
    [people],
  );
  for (const { id } of rows) await enqueue(tx, workspace, 'export.expire', id);
}

/** Builds as the person who asked, so the file holds only what they could have read on the screen. */
export async function buildExport({ workspace_id: workspace, subject: id }: Job) {
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{
      kind: AnyKind;
      filters: Record<string, string>;
      format: Format;
      locale: 'en' | 'ar';
      full_contacts: boolean;
      requested_by: string;
      part: number;
      after_file: string | null;
    }>(
      "select kind,filters,format,locale,full_contacts,requested_by,part,after_file from exports where id=$1 and state='waiting'",
      [id],
    ),
  );
  const asked = rows[0];
  if (!asked) return;
  const fail = (reason: string | null) =>
    scoped('', workspace, (tx) =>
      tx.query("update exports set state='failed',failure=$2 where id=$1 and state='waiting'", [id, reason]),
    );
  const { kind } = asked;
  let made: { bytes: Buffer; rows: number };
  let next: string | undefined;
  try {
    if (kind === 'business') {
      const look = await platformLook();
      const found = await scoped(asked.requested_by, workspace, async (tx) => {
        if ((await membership(tx, workspace, asked.requested_by)).role !== 'owner')
          throw new ClientError(403, 'denied');
        return asked.part === 1
          ? { records: await writeRecords(tx, look), ...(await filesAfter(tx, null)) }
          : { records: null, ...(await filesAfter(tx, asked.after_file)) };
      });
      made = found.records ?? (await writeFiles(workspace, found.files));
      // The first part holds the records, so its files all still wait.
      if (found.records ? found.files.length : found.more) next = found.records ? '' : found.files.at(-1)!.id;
    } else {
      const report = await buildReport(
        kind,
        asked.filters,
        {
          actor: asked.requested_by,
          workspace,
          locale: asked.locale,
          format: asked.format,
          full: asked.full_contacts,
        },
        (member) => kindsFor(member).includes(kind),
      );
      const file = { csv: csvFile, xlsx: workbook, page: pageFile }[asked.format];
      made = { bytes: file(report), rows: report.rows };
    }
  } catch (error) {
    // Someone who has left, or a file nobody could open, will not get better by trying again.
    if (error instanceof ClientError || error instanceof PermanentFailure || error instanceof z.ZodError) {
      await fail(['tooLarge', 'tooLong'].includes(error.message) ? error.message : null);
      return;
    }
    throw error;
  }
  const { bytes } = made;
  const key = objectKey(workspace, id);
  // A try that stopped half way may have left the file behind.
  await objectStore().remove(key);
  await objectStore().put(key, bytes, kind === 'business' ? 'application/zip' : written[asked.format][1]);
  await scoped('', workspace, async (tx) => {
    const { rows: kept } = await tx.query(
      `update exports set state='ready',rows=$2,byte_count=$3,ready_at=now(),expires_at=now()+interval '${lifetimeHours} hours'
       where id=$1 and state='waiting' returning id`,
      [id, made.rows, bytes.byteLength],
    );
    if (kept.length && next !== undefined)
      await nextPart(tx, workspace, asked.requested_by, asked.part + 1, next || undefined);
    // Discarded while it was being written, so it goes at once.
    await enqueue(tx, workspace, 'export.expire', id, kept.length ? lifetimeHours * 3600 : 0);
  });
}

export async function expireExport({ workspace_id: workspace, subject: id }: Job) {
  await objectStore().remove(objectKey(workspace, id));
  await scoped('', workspace, (tx) => tx.query("update exports set state='gone' where id=$1", [id]));
}
