import { inflateRawSync } from 'node:zlib';
import { expect } from '@playwright/test';

/** Reads the directory at the end of a zip file, the way an unpacking program does. */
export function unzip(file: Uint8Array) {
  const bytes = Buffer.from(file);
  const end = bytes.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const found: Record<string, Buffer> = {};
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    const [packed, size, name, extra] = [
      bytes.readUInt32LE(at + 20),
      bytes.readUInt32LE(at + 24),
      bytes.readUInt16LE(at + 28),
      bytes.readUInt16LE(at + 30),
    ];
    const start = bytes.readUInt32LE(at + 42);
    const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
    const body = bytes.subarray(from, from + packed);
    const content = bytes.readUInt16LE(at + 10) ? inflateRawSync(body) : Buffer.from(body);
    expect(content.byteLength).toBe(size);
    found[bytes.toString('utf8', at + 46, at + 46 + name)] = content;
    at += 46 + name + extra;
  }
  return found;
}
