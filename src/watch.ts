/** What the keeper can report. The words are in `src/mail.ts`. */
export const troubles = [
  'app',
  'worker',
  'queue',
  'backup',
  'backup-failed',
  'backup-local',
  'backup-missing',
  'restore-failed',
  'recovery-log',
  'chat',
  'disk',
  'public',
] as const;
export type Trouble = (typeof troubles)[number];
export type Watch = { seen: Trouble[]; told: Trouble[]; toldAt: number };

const day = 86_400_000;
const same = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((item) => other.includes(item));

/**
 * One look is not enough, because a restart takes a minute. The operator hears about a problem that two looks in a
 * row found, about its end, and once a day while it lasts.
 */
export function look(watch: Watch, now: Trouble[], at: number) {
  const lasting = now.filter((one) => watch.seen.includes(one) || watch.told.includes(one));
  const gone = watch.told.filter((one) => !now.includes(one) && !watch.seen.includes(one));
  const standing = [...lasting, ...watch.told.filter((one) => !lasting.includes(one) && !gone.includes(one))];
  const changed = !same(standing, watch.told);
  const remind = standing.length > 0 && at - watch.toldAt >= day;
  const tell = changed || remind ? { problems: standing, ended: gone } : null;
  return {
    tell,
    watch: {
      seen: now,
      told: tell ? standing : watch.told,
      toldAt: tell ? at : watch.toldAt,
    } satisfies Watch,
  };
}

/** Folders are named by the moment of the backup, so age is read from the name and not from the store. */
export const stampOf = (at: Date) => at.toISOString().slice(0, 16).replace(/[-:]/g, '') + 'Z';
export function outdated(names: string[], keepDays: number, at: Date) {
  const limit = stampOf(new Date(at.getTime() - keepDays * day));
  const dated = names.map((name) => name.replace(/\/$/, '')).filter((name) => /^\d{8}T\d{4}Z$/.test(name));
  // The newest copy stays however old it is, in case backups stopped.
  return dated
    .sort()
    .slice(0, -1)
    .filter((name) => name < limit);
}

export function backupDue(last: { day: string; triedAt: number }, hour: number, at: Date) {
  const today = at.toISOString().slice(0, 10);
  return last.day < today && at.getUTCHours() >= hour && at.getTime() - last.triedAt >= 3_600_000;
}
