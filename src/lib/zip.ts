/**
 * A tiny ZIP writer for store-only (uncompressed) archives.
 *
 * One user gesture may only start one download in Chrome — a second automatic download is
 * held behind a permission prompt — so a PNG and its JSON sidecar have to travel as one
 * file. Store-only keeps this honest: the payload under each entry is the exact bytes the
 * exporter produced, and every zip tool reads it. PNG and JSON are already compressed or
 * tiny, so deflating them would buy nothing.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export type ZipEntry = { name: string; bytes: Uint8Array };

/** Fixed 1980-01-01 00:00 so the same input always produces the same archive. */
const DOS_TIME = 0;
const DOS_DATE = 0x0021;

const encoder = new TextEncoder();

export function zipStore(entries: ZipEntry[]): Uint8Array {
  const prepared = entries.map((entry) => {
    if (!entry.name || entry.name.includes('..') || entry.name.startsWith('/')) {
      throw new Error(`unsafe zip entry name: ${entry.name}`);
    }
    return {
      name: encoder.encode(entry.name),
      bytes: entry.bytes,
      crc: crc32(entry.bytes),
    };
  });

  const localSize = prepared.reduce(
    (sum, entry) => sum + 30 + entry.name.length + entry.bytes.length,
    0,
  );
  const centralSize = prepared.reduce((sum, entry) => sum + 46 + entry.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  // Most zip writers stay under 4 GiB per entry; sizes here are a few hundred KB.
  const check = (value: number, field: string) => {
    if (value > 0xffffffff) throw new Error(`${field} is too large for this writer`);
    return value >>> 0;
  };

  let at = 0;
  const offsets: number[] = [];
  for (const entry of prepared) {
    offsets.push(at);
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 0, true); // flags
    view.setUint16(at + 8, 0, true); // store
    view.setUint16(at + 10, DOS_TIME, true);
    view.setUint16(at + 12, DOS_DATE, true);
    view.setUint32(at + 14, entry.crc, true);
    view.setUint32(at + 18, check(entry.bytes.length, 'entry'), true);
    view.setUint32(at + 22, check(entry.bytes.length, 'entry'), true);
    view.setUint16(at + 26, entry.name.length, true);
    view.setUint16(at + 28, 0, true);
    at += 30;
    out.set(entry.name, at);
    at += entry.name.length;
    out.set(entry.bytes, at);
    at += entry.bytes.length;
  }

  const centralStart = at;
  prepared.forEach((entry, index) => {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 20, true);
    view.setUint16(at + 8, 0, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, DOS_TIME, true);
    view.setUint16(at + 14, DOS_DATE, true);
    view.setUint32(at + 16, entry.crc, true);
    view.setUint32(at + 20, check(entry.bytes.length, 'entry'), true);
    view.setUint32(at + 24, check(entry.bytes.length, 'entry'), true);
    view.setUint16(at + 28, entry.name.length, true);
    view.setUint16(at + 30, 0, true);
    view.setUint16(at + 32, 0, true);
    view.setUint16(at + 34, 0, true);
    view.setUint16(at + 36, 0, true);
    view.setUint32(at + 38, 0, true);
    view.setUint32(at + 42, offsets[index]!, true);
    at += 46;
    out.set(entry.name, at);
    at += entry.name.length;
  });

  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 4, 0, true);
  view.setUint16(at + 6, 0, true);
  view.setUint16(at + 8, prepared.length, true);
  view.setUint16(at + 10, prepared.length, true);
  view.setUint32(at + 12, check(at - centralStart, 'directory'), true);
  view.setUint32(at + 16, check(centralStart, 'directory'), true);
  view.setUint16(at + 20, 0, true);
  return out;
}
