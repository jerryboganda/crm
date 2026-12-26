import type { Transaction } from './db.ts';

export const viewKinds = ['customer', 'conversation', 'file', 'export', 'list'] as const;
export type ViewKind = (typeof viewKinds)[number];
/** Lists that show the names of customers. Each has its words on the screen under `list_`. */
export const viewLists = [
  'customers',
  'matches',
  'inbox',
  'sales',
  'records',
  'losses',
  'reviews',
  'cases',
  'comments',
  'opportunities',
  'orders',
  'outreach',
  'alerts',
  'reminders',
  'payments',
  'owners',
  'results',
  'saved',
  'targets',
  'conversions',
] as const;
export type ViewList = (typeof viewLists)[number];
export const keepViews = { least: 1, most: 24, usual: 6 };

/** Notes that this person looked at a record, or a key when a program did. The same again within a quarter of an hour adds nothing. */
export const seen = (
  tx: Transaction,
  workspace: string,
  viewer: string,
  ...[kind, subject]: [Exclude<ViewKind, 'list'>, string] | ['list', ViewList]
) =>
  tx.query(
    'insert into record_views (workspace_id,viewer,kind,subject) values ($1,$2,$3,$4) on conflict do nothing',
    // An id in capitals is the same record.
    [workspace, viewer, kind, subject.toLowerCase()],
  );

/** Lines past the time the business chose. A business that chose nothing keeps them for the usual time. */
export const endViews = (tx: Transaction) =>
  tx.query(
    `delete from record_views where viewed_at<now()-make_interval(months=>
       coalesce((select views_months from retention_rules),${keepViews.usual}))`,
  );
