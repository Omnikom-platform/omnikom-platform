// A folder as one zip in memory, no dependency: names with "/", UTF-8, deflate. For folders under 4 GB and 65535 files.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export const filesOf = (dir, at = '') => readdirSync(join(dir, at), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
  .flatMap(e => (e.isDirectory() ? filesOf(dir, at + e.name + '/') : e.isFile() ? [at + e.name] : []));

export function zipFolder(dir) {
  const files = filesOf(dir), local = [], central = [];
  if (files.length > 65535) throw new Error('too many files for one zip');
  let at = 0;
  for (const f of files) {
    const raw = readFileSync(join(dir, f)), body = deflateRawSync(raw), name = Buffer.from(f, 'utf8'), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0x21, 8);   // the date is fixed (1 January 1980): the same folder is the same zip
    h.writeUInt32LE(crc32(raw), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(name.length, 22);
    const head = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, name]), c = Buffer.alloc(14);
    c.writeUInt32LE(at, 10);
    local.push(head, body); central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, c, name);
    at += head.length + body.length;
  }
  const dirBytes = Buffer.concat(central), end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1'); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dirBytes.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, dirBytes, end]);
}
