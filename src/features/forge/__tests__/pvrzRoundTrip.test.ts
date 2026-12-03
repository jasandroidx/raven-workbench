/**
 * The v2 → document → v1 round trip, tested where the document model lives.
 *
 * It began in `src/formats/__tests__/pvrz.test.ts`, which meant a decoder's test imported
 * `@/features/forge/spriteDoc` — the format layer depending on a feature, and in commit
 * terms a test that could not compile until the Forge existed. The decoder tests stay in
 * `formats/`; the one test that needs a document sits here.
 */
import { describe, expect, it } from 'vitest';
import { decodeBam, decodeBamAsync, frameRgba } from '@/formats/bam';
import { bamV2, pvrPage, solidBlocks, zlib } from '@/formats/__tests__/pvrzFixture';
import { bamBytesFromDoc, docFromBam } from '../spriteDoc';

describe('a decoded BAM v2 in the Forge', () => {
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

  it('opens as an editable document and exports as a readable BAM V1', async () => {
    const bam = await decodeBamAsync(file, { pvrzPage: readPage });
    const doc = docFromBam(bam, { label: 'V2TEST', fileName: 'v2test.bam', origin: 'bam', bytes: file.length });
    expect(doc.bamPalette).toBeNull();
    expect(doc.frames).toHaveLength(2);
    expect(doc.sequences.map((sequence) => sequence.frames)).toEqual([
      [0, 1],
      [1],
    ]);
    expect(doc.palette).toContain('#ff0000');

    // Paint one pixel green, then export: the document has no palette to inherit, so the
    // encoder quantises its own colours, which is what an edited v2 sprite must do.
    doc.frames[0]!.rgba.set([0, 255, 0, 255], 0);
    const exported = bamBytesFromDoc(doc);
    const decoded = decodeBam(exported);
    expect(decoded.version).toBe('V1');
    expect(decoded.frames).toHaveLength(2);
    expect(decoded.cycles.map((cycle) => cycle.frames)).toEqual([
      [0, 1],
      [1],
    ]);
    expect(Array.from(frameRgba(decoded, 0).subarray(0, 4))).toEqual([0, 255, 0, 255]);
  });
});
