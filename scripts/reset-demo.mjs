import { rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const source = fileURLToPath(new URL('.data', root));
const target = fileURLToPath(new URL(`.data-archive-${Date.now()}`, root));
try {
  const response = await fetch('http://127.0.0.1:3100/api/health', { signal: AbortSignal.timeout(1500) });
  if (response) throw new Error('Stop the local server on port 3100 before archiving its data');
} catch (error) {
  if (error.cause?.code !== 'ECONNREFUSED') throw error;
}
await rename(source, target);
console.log(`Archived the demo database at ${target}`);
