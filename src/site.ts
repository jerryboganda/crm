import type { Site } from './connector.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { credentialsFor } from './integrations.ts';

/** How this business takes payment: through its own website, a payment page, or neither. */
export async function commerceOf(tx: Transaction, workspace: string) {
  const commerce = await credentialsFor(tx, workspace, 'commerce');
  if (!commerce) return null;
  const { id, endpoint, payment_link: paymentLink, secrets } = commerce;
  const site: Site | null = endpoint && secrets[0] ? { endpoint, key: secrets[0] } : null;
  return { id, paymentLink, site };
}

export async function requireSite(tx: Transaction, workspace: string) {
  const commerce = await commerceOf(tx, workspace);
  if (!commerce?.site) throw new ClientError(409, 'noSite');
  return { id: commerce.id, site: commerce.site };
}
