import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { database } from './db.ts';
import { parseVaultKeys } from './vault-keys.ts';

async function vaultKeys() {
  const configured = process.env.CRM_CREDENTIAL_KEYS;
  if (configured) return parseVaultKeys(configured);
  if (process.env.NODE_ENV === 'production') throw new Error('CRM_CREDENTIAL_KEYS is required in production');
  const { secret } = await database();
  return new Map([[1, Buffer.from(hkdfSync('sha256', secret, '', 'crm-local-credential-key', 32))]]);
}

/** `context` names the owning row, so a sealed value copied to another row or workspace does not open. */
export async function seal(context: string, value: string) {
  const keys = await vaultKeys();
  const version = Math.max(...keys.keys());
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys.get(version)!, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [version, ...[iv, body, cipher.getAuthTag()].map((part) => part.toString('base64url'))].join('.');
}

export async function open(context: string, sealed: string) {
  const [version, ...parts] = sealed.split('.');
  const key = (await vaultKeys()).get(Number(version));
  if (!key || parts.length !== 3) throw new Error('No key opens this credential');
  const [iv, body, tag] = parts.map((part) => Buffer.from(part, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
    .setAAD(Buffer.from(context))
    .setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}
