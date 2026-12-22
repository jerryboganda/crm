/** The embedded database has one process, so without PostgreSQL the app also does the background work. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV === 'production') return;
  const rounds = process.env.CRM_WORKER ?? (process.env.CRM_DATABASE_URL ? '' : 'inline');
  if (!rounds) return;
  const { runWorker } = await import('./src/worker.ts');
  void runWorker(new AbortController().signal, 500, rounds === 'inline' ? undefined : rounds.split(','));
}
