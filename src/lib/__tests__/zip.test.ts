import { describe, expect, it } from 'vitest';
import { crc32, zipStore } from '@/lib/zip';

const read = (view: DataView, at: number, length: number) =>
  new Uint8Array(view.buffer, at, length);

describe('store-only zip', () => {
  it('computes the standard CRC-32 of a known string', () => {
    expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686);
  });

  it('writes a local header, payload, central directory and end record', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const json = new TextEncoder().encode('{"a":1}');
    const zip = zipStore([
      { name: 'wisp-sheet.png', bytes: png },
      { name: 'wisp-sheet.json', bytes: json },
    ]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(0 + 8, true)).toBe(0); // stored, not deflated
    expect(view.getUint32(0 + 14, true)).toBe(crc32(png));
    expect(view.getUint32(0 + 18, true)).toBe(png.length);
    const nameLength = view.getUint16(0 + 26, true);
    expect(new TextDecoder().decode(read(view, 30, nameLength))).toBe('wisp-sheet.png');
    expect(Array.from(read(view, 30 + nameLength, png.length))).toEqual(Array.from(png));

    // The final 22 bytes are the EOCD and must count both entries.
    const eocd = zip.length - 22;
    expect(view.getUint32(eocd, true)).toBe(0x06054b50);
    expect(view.getUint16(eocd + 8, true)).toBe(2);
    expect(view.getUint16(eocd + 10, true)).toBe(2);
    // Central directory sizes point at real, in-bounds regions.
    expect(view.getUint32(eocd + 12, true) + view.getUint32(eocd + 16, true)).toBe(eocd);
  });

  it('refuses names that could escape the extraction folder', () => {
    expect(() => zipStore([{ name: '../evil.txt', bytes: new Uint8Array() }])).toThrow();
    expect(() => zipStore([{ name: '/abs.txt', bytes: new Uint8Array() }])).toThrow();
  });
});
