import { z } from 'zod';
import { membership } from '../access.ts';
import type { Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';

export const journeys = [
  'facebook',
  'instagram',
  'meta',
  'tiktok',
  'google',
  'campaign',
  'organic',
  'direct',
  'told',
  'unknown',
] as const;
export type Journey = (typeof journeys)[number];

const day = z.iso.date().refine((value) => value >= '2000-01-01' && value <= '9999-12-30');
const oneOrNone = z.union([z.literal('none'), uuid]);
export const filterShape = {
  from: day.optional(),
  through: day.optional(),
  grain: z.enum(['day', 'week']).default('day'),
  channel: z.string().trim().min(1).max(128).optional(),
  team: oneOrNone.optional(),
  /** A member, or `none` for work nobody is credited with. */
  staff: z.string().trim().min(1).max(100).optional(),
  product: uuid.optional(),
  source: z.enum(journeys).optional(),
  campaign: uuid.optional(),
};

const daysBetween = (from: string, through: string) => (Date.parse(through) - Date.parse(from)) / 86_400_000;
export const validPeriod = ({ from, through, grain }: { from?: string; through?: string; grain: string }) => {
  if (!from || !through) return !from && !through;
  const days = daysBetween(from, through);
  return days >= 0 && days < (grain === 'week' ? 366 : 93);
};
const reportQuery = z
  .object({ ...filterShape, compare: z.enum(['previous']).optional() })
  .strict()
  .refine(validPeriod);
export type ReportFilters = z.infer<typeof reportQuery>;
export type Period = Omit<ReportFilters, 'compare' | 'from' | 'through'> & { from: string; through: string };

export const fromQuery = (search: URLSearchParams) =>
  Object.fromEntries([...search].filter(([, value]) => value !== ''));

export const reportFilters = (search: URLSearchParams) => reportQuery.parse(fromQuery(search));

const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

/** Seven days ending today, unless the reader asked for others. */
export function periodOf(filters: Omit<ReportFilters, 'compare'>, timeZone: string): Period {
  const today = Temporal.Now.plainDateISO(timeZone).toString();
  const { from = shift(today, -6), through = today, ...rest } = filters;
  return { ...rest, from, through };
}

/** The same number of days, ending the day before this period starts. */
export function previousOf(period: Period): Period {
  const days = daysBetween(period.from, period.through) + 1;
  return { ...period, from: shift(period.from, -days), through: shift(period.from, -1) };
}

export async function requireReader(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
  return member;
}

/** The values every report query starts with, in the order `facts` names them. */
export const factValues = (workspace: string, timeZone: string, period: Period) => [
  workspace,
  timeZone,
  period.from,
  period.through,
  period.channel ?? null,
  period.team ?? null,
  period.staff ?? null,
  period.product ?? null,
  period.source ?? null,
  period.campaign ?? null,
];
