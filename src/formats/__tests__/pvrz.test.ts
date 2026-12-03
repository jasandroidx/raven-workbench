import { describe, expect, it } from 'vitest';
import { BamError, decodeBam, decodeBamAsync, frameRgba, inspectBam } from '@/formats/bam';
import { decodePvr, decodePvrz, PvrzError } from '@/formats/pvrz';
import {
  bamV2,
  colour565,
  packBc3Block,
  packBlock,
  pvrPage,
  solidBlocks,
  zlib,
} from './pvrzFixture';

function fill(count: number, value: number): number[] {
  return Array.from({ length: count }, () => value);
}

describe('PVR v3 / PVRZ', () => {
  it('decodes a DXT1 page to the colour its blocks encode', () => {
    const page = pvrPage({ width: 16, height: 16, blocks: solidBlocks(16, 16, 255, 0, 0) });
    const image = decodePvr(page);
    expect(image).toMatchObject({ width: 16, height: 16, pixelFormat: 7, pixelFormatName: 'DXT1 (BC1)' });
    for (let pixel = 0; pixel < 16 * 16; pixel += 1) {
      expect(Array.from(image.rgba.subarray(pixel * 4, pixel * 4 + 4))).toEqual([255, 0, 0, 255]);
    }
  });

  it('honours the three-colour mode that makes a DXT1 pixel transparent', () => {
    // c0 <= c1 selects three colours plus transparent black at index 3.
    const blocks = packBlock(0, 0, fill(16, 3));
    const image = decodePvr(pvrPage({ width: 4, height: 4, blocks }));
    expect(image.rgba[3]).toBe(0);
    for (let pixel = 0; pixel < 16; pixel += 1) expect(image.rgba[pixel * 4 + 3]).toBe(0);
  });

  it('decodes BC3 alpha from its endpoint table', () => {
    // a0 <= a1: index 0 is a0 (0), index 7 is 255; colour block stays four-colour.
    const alphaIndices = Array.from({ length: 16 }, (_, pixel) => (pixel % 2 === 0 ? 0 : 7));
    const blocks = packBc3Block(0, 255, alphaIndices, colour565(0, 255, 0), 0, fill(16, 0));
    const image = decodePvr(pvrPage({ width: 4, height: 4, pixelFormat: 11, blocks }));
    expect(image.pixelFormatName).toBe('DXT5 (BC3)');
    expect(image.rgba[3]).toBe(0);
    expect(image.rgba[4 + 3]).toBe(255);
    expect(Array.from(image.rgba.subarray(4, 7))).toEqual([0, 255, 0]);
  });

  it('inflates a zlib-wrapped page', async () => {
    const page = pvrPage({ width: 4, height: 4, blocks: solidBlocks(4, 4, 0, 0, 255) });
    const image = await decodePvrz(await zlib(page));
    expect(Array.from(image.rgba.subarray(0, 4))).toEqual([0, 0, 255, 255]);
    await expect(decodePvrz(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(/zlib/);
  });

  it('refuses another pixel format, a byte-swapped header and a truncated page by name', () => {
    const pvrtc = pvrPage({ width: 4, height: 4, pixelFormat: 3, blocks: new Uint8Array(8) });
    expect(() => decodePvr(pvrtc)).toThrow(PvrzError);
    expect(() => decodePvr(pvrtc)).toThrow(/PVRTC 4bpp RGBA/);
    const swapped = pvrPage({ width: 4, height: 4, version: 0x5056_5203, blocks: solidBlocks(4, 4, 1, 1, 1) });
    expect(() => decodePvr(swapped)).toThrow(/byte-swapped/);
    const truncated = pvrPage({ width: 16, height: 16, blocks: solidBlocks(4, 4, 1, 1, 1) });
    expect(() => decodePvr(truncated)).toThrow(/pixel data/);
  });
});

describe('BAM v2', () => {
  const pages = new Map<number, Uint8Array>([
    [1000, pvrPage({ width: 16, height: 16, blocks: solidBlocks(16, 16, 255, 0, 0) })],
    [1001, pvrPage({ width: 16, height: 16, blocks: solidBlocks(16, 16, 0, 0, 255) })],
  ]);
  const readPage = async (page: number) => zlib(pages.get(page)!);

  const file = bamV2(
    [
      { width: 8, height: 8, centerX: 4, centerY: 4, startBlock: 0, blockCount: 1 },
      { width: 16, height: 8, centerX: 8, centerY: 8, startBlock: 1, blockCount: 2 },
    ],
    [
      [0, 1],
      [1],
    ],
    [
      { page: 1000, srcX: 0, srcY: 0, width: 8, height: 8, dstX: 0, dstY: 0 },
      { page: 1000, srcX: 0, srcY: 0, width: 8, height: 8, dstX: 0, dstY: 0 },
      { page: 1001, srcX: 0, srcY: 0, width: 8, height: 8, dstX: 8, dstY: 0 },
    ],
  );

  it('composites frames from their pages and reads the dword counts', async () => {
    const bam = await decodeBamAsync(file, { pvrzPage: readPage });
    expect(bam.version).toBe('V2');
    expect(bam.palette).toEqual([]);
    expect(inspectBam(file)).toMatchObject({ kind: 'bam-v2', frameCount: 2, cycleCount: 2 });
    expect(bam.frames.map((frame) => [frame.width, frame.height, frame.centerX, frame.centerY])).toEqual([
      [8, 8, 4, 4],
      [16, 8, 8, 8],
    ]);
    expect(bam.cycles.map((cycle) => cycle.frames)).toEqual([
      [0, 1],
      [1],
    ]);
    expect(Array.from(frameRgba(bam, 0).subarray(0, 4))).toEqual([255, 0, 0, 255]);
    const wide = frameRgba(bam, 1);
    expect(Array.from(wide.subarray(0, 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(wide.subarray(12 * 4, 12 * 4 + 4))).toEqual([0, 0, 255, 255]);
    expect(bam.warnings).toEqual([]);
  });

  it('names the page file it needs instead of guessing, and refuses a sync decode', async () => {
    await expect(decodeBamAsync(file)).rejects.toThrow(/MOS1000\.PVRZ/);
    await expect(
      decodeBamAsync(file, {
        pvrzPage: (page) => {
          throw new Error(`no file for page ${page}`);
        },
      }),
    ).rejects.toThrow(/no file for page 1000/);
    expect(() => decodeBam(file)).toThrow(/decodeBamAsync/);
    expect(() => decodeBam(file)).toThrow(BamError);
  });
});
