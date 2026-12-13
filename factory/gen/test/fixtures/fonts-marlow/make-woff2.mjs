// Makes the tiny woff2 files of this folder: a real WOFF2 container (header, table directory, brotli stream) that holds one
// 'head' table of zeros. It is a test stand-in for a font file, not a usable font. Run: node make-woff2.mjs (writes next to itself).
import { writeFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function tinyWoff2() {
  const head = Buffer.alloc(54);
  head.writeUInt32BE(0x5f0f3cf5, 12);                       // the head table magic number
  const packed = brotliCompressSync(head);
  const dir = Buffer.from([0x01, 54]);                       // flags: known tag index 1 = head, no transform; origLength 54 (UIntBase128)
  const sfnt = 12 + 16 + 56;                                 // sfnt header, one table record, table padded to 4
  const h = Buffer.alloc(48);
  h.write('wOF2', 0, 'latin1');
  h.writeUInt32BE(0x00010000, 4);                            // flavor: TrueType
  h.writeUInt32BE(48 + dir.length + packed.length, 8);       // total length (the brotli stream ends the file)
  h.writeUInt16BE(1, 12);                                    // numTables
  h.writeUInt32BE(sfnt, 16);                                 // totalSfntSize
  h.writeUInt32BE(packed.length, 20);                        // totalCompressedSize
  h.writeUInt16BE(1, 24);                                    // majorVersion
  return Buffer.concat([h, dir, packed]);
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('make-woff2.mjs')) {
  for (const n of ['fraunces-400.woff2', 'inter-400.woff2', 'inter-700.woff2']) writeFileSync(join(here, n), tinyWoff2());
  console.log('wrote 3 files');
}
