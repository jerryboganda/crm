import { z } from 'zod';
import { backupsOn } from './config.ts';
import { origin, scoped } from './db.ts';
import { ClientError } from './http.ts';
import { webhookToken } from './meta-events.ts';
import { onlyOperators } from './operators.ts';
import { blankPages, missingFrom, type PagesDetails } from './pages-fields.ts';

const text = (most: number) => z.string().trim().max(most);
const both = (most: number) => z.object({ en: text(most), ar: text(most) }).strict();
const pagesDetails = z
  .object({
    company: both(200),
    address: both(300),
    email: z.union([z.literal(''), z.string().trim().pipe(z.email().max(254))]),
    officer: text(300),
    law: both(200),
    hosting: both(300),
    suppliers: both(2000),
    backupDays: z.number().int().min(0).max(365).nullable(),
    privacyExtra: both(5000),
    termsExtra: both(5000),
  })
  .strict() satisfies z.ZodType<PagesDetails>;

export const pagesAction = z
  .object({ action: z.literal('save'), details: pagesDetails, show: z.boolean() })
  .strict();

export type PublicPages = { details: PagesDetails; changed_at: string };

/** Without backups the pages say nothing about them, whatever number was typed earlier. */
const asKept = (details: PagesDetails): PagesDetails =>
  backupsOn()
    ? details.backupDays === 0
      ? { ...details, backupDays: null }
      : details
    : { ...details, backupDays: 0 };

/** Null while the pages are switched off or a fact is missing. Nobody reads a privacy notice with a hole in it. */
export async function publicPages(): Promise<PublicPages | null> {
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ details: unknown; changed_at: Date }>('select details,changed_at from public_pages()'),
  );
  const told = pagesDetails.safeParse(rows[0]?.details);
  const details = told.success ? asKept(told.data) : null;
  if (!details || missingFrom(details).length) return null;
  return { details, changed_at: new Date(rows[0].changed_at).toISOString() };
}

type MetaRequest = {
  code: string;
  kind: 'permission' | 'deletion';
  received_at: string;
  held: number;
  waiting: number;
};

export function operatorPages(operator: { id: string }, action?: z.infer<typeof pagesAction>) {
  return scoped(operator.id, '', async (tx) => {
    await onlyOperators(tx);
    if (action) {
      if (action.show && missingFrom(asKept(action.details)).length)
        throw new ClientError(409, 'pagesHalfEmpty');
      await tx.query('select save_pages($1::jsonb,$2)', [JSON.stringify(action.details), action.show]);
    }
    const { rows } = await tx.query<{ details: unknown; shown: boolean; changed_at: string }>(
      'select details,shown,changed_at from operator_pages()',
    );
    const told = pagesDetails.safeParse(rows[0]?.details);
    const details = asKept(told.success ? told.data : blankPages);
    const { rows: requests } = await tx.query<MetaRequest>('select * from operator_meta_requests()');
    return {
      details,
      missing: missingFrom(details),
      backups: backupsOn(),
      shown: !!rows[0]?.shown,
      changed_at: rows[0]?.changed_at ?? null,
      requests,
      /** What the owner copies into the settings of the app at Meta. */
      addresses: {
        privacy: `${origin}/privacy`,
        terms: `${origin}/terms`,
        deletion: `${origin}/data-deletion`,
        deletionCallback: `${origin}/api/meta/data-deletion`,
        removalCallback: `${origin}/api/meta/deauthorize`,
        webhook: `${origin}/api/webhooks/meta`,
        webhookToken: webhookToken(),
      },
    };
  });
}
export type OperatorPages = Awaited<ReturnType<typeof operatorPages>>;
