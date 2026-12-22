/** `CRM_CREDENTIAL_KEYS` holds `version:base64key` pairs. The highest version seals, and older ones still open. */
export function parseVaultKeys(value: string) {
  const keys = new Map<number, Buffer>();
  for (const pair of value.split(',')) {
    const [version, key, extra] = pair.trim().split(':');
    const bytes = Buffer.from(key ?? '', 'base64');
    if (!/^[1-9]\d{0,5}$/.test(version) || extra !== undefined || bytes.length !== 32 || keys.has(+version))
      throw new Error('CRM_CREDENTIAL_KEYS must hold unique version:base64 pairs of 32-byte keys');
    keys.set(+version, bytes);
  }
  return keys;
}
