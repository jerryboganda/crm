import { crc32, deflateRawSync } from 'node:zlib';

/** A plain zip file, which every computer opens without extra software. */
export function zipWriter() {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  const add = (bytes: Buffer) => {
    parts.push(bytes);
    offset += bytes.byteLength;
  };
  return {
    get size() {
      return offset;
    },
    add(name: string, content: Uint8Array, packed = false) {
      const file = Buffer.from(name, 'utf8');
      // Pictures and sound are small already, so packing them again only costs time.
      const body = packed ? Buffer.from(content) : deflateRawSync(content);
      const fields = Buffer.alloc(26);
      fields.writeUInt16LE(20, 0);
      fields.writeUInt16LE(0x0800, 2);
      fields.writeUInt16LE(packed ? 0 : 8, 4);
      fields.writeUInt32LE(0x00210000, 6);
      fields.writeUInt32LE(crc32(content), 10);
      fields.writeUInt32LE(body.byteLength, 14);
      fields.writeUInt32LE(content.byteLength, 18);
      fields.writeUInt16LE(file.byteLength, 22);
      const at = Buffer.alloc(4);
      at.writeUInt32LE(offset);
      directory.push(
        Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), fields, Buffer.alloc(10), at, file]),
      );
      add(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), fields, file]));
      add(body);
    },
    finish() {
      const start = offset;
      const list = Buffer.concat(directory);
      const end = Buffer.alloc(18);
      end.writeUInt16LE(directory.length, 4);
      end.writeUInt16LE(directory.length, 6);
      end.writeUInt32LE(list.byteLength, 8);
      end.writeUInt32LE(start, 12);
      return Buffer.concat([...parts, list, Buffer.from('PK\x05\x06', 'latin1'), end]);
    },
  };
}
