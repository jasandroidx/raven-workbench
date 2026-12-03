import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeAudio } from '@/formats/wav';
import {
  BamError,
  decodeBam,
  decodeBamAsync,
  encodeBam,
  frameRgba,
  indexFromRgba,
  inspectBam,
  paletteFromColors,
  type BamPaletteEntry,
  type BamSpecFrame,
} from '@/formats/bam';

function palette(): BamPaletteEntry[] {
  const entries: BamPaletteEntry[] = Array.from({ length: 256 }, () => ({ r: 0, g: 0, b: 0, a: 0 }));
  entries[0] = { r: 0, g: 255, b: 0, a: 0 };
  entries[1] = { r: 200, g: 32, b: 32, a: 0 };
  entries[2] = { r: 32, g: 200, b: 32, a: 0 };
  entries[3] = { r: 32, g: 32, b: 200, a: 0 };
  entries[4] = { r: 255, g: 255, b: 255, a: 0 };
  return entries;
}

function frame(
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  indexed: number[],
  compressed = true,
): BamSpecFrame {
  return { width, height, centerX, centerY, indexed: Uint8Array.from(indexed), compressed };
}

const TRANSPARENT = 0;

describe('encodeBam / decodeBam', () => {
  it('round-trips frames, centres, cycles and palette pixels', () => {
    const spec = {
      palette: palette(),
      transparentIndex: TRANSPARENT,
      frames: [
        frame(4, 3, 2, 3, [0, 0, 1, 2, 0, 3, 4, 0, 2, 2, 0, 0]),
        frame(5, 2, -1, 1, [4, 0, 4, 0, 4, 0, 1, 0, 1, 0], false),
      ],
      cycles: [[0, 1], [1, 1], [0]],
    };
    const bytes = encodeBam(spec);
    const bam = decodeBam(bytes);

    expect(bam.frameCount).toBe(2);
    expect(bam.cycleCount).toBe(3);
    expect(bam.transparentIndex).toBe(0);
    expect(bam.frames.map((entry) => [entry.width, entry.height, entry.centerX, entry.centerY])).toEqual([
      [4, 3, 2, 3],
      [5, 2, -1, 1],
    ]);
    expect(Array.from(bam.frames[0]!.indexed!)).toEqual([0, 0, 1, 2, 0, 3, 4, 0, 2, 2, 0, 0]);
    expect(Array.from(bam.frames[1]!.indexed!)).toEqual([4, 0, 4, 0, 4, 0, 1, 0, 1, 0]);
    expect(bam.frames[0]!.compressed).toBe(true);
    expect(bam.frames[1]!.compressed).toBe(false);
    expect(bam.cycles.map((cycle) => cycle.frames)).toEqual([[0, 1], [1, 1], [0]]);
  });

  it('keeps long transparent runs intact through RLE (a 256-pixel run needs two escapes)', () => {
    const pixels = [1, ...Array.from({ length: 250 }, () => 0), 2, 3];
    const bytes = encodeBam({
      palette: palette(),
      transparentIndex: 0,
      frames: [frame(11, 23, 0, 0, pixels)],
      cycles: [[0]],
    });
    const bam = decodeBam(bytes);
    expect(Array.from(bam.frames[0]!.indexed!)).toEqual(pixels);
  });

  it('reports the legacy green index and makes the transparent index alpha 0', () => {
    const bam = decodeBam(
      encodeBam({
        palette: palette(),
        transparentIndex: 0,
        frames: [frame(2, 1, 0, 0, [1, 2])],
        cycles: [[0]],
      }),
    );
    const rgba = frameRgba(bam, 0);
    expect(Array.from(rgba)).toEqual([200, 32, 32, 255, 32, 200, 32, 255]);
    const transparent = frameRgba(
      decodeBam(
        encodeBam({
          palette: palette(),
          transparentIndex: 0,
          frames: [frame(1, 1, 0, 0, [0])],
          cycles: [],
        }),
      ),
      0,
    );
    expect(Array.from(transparent)).toEqual([0, 0, 0, 0]);
  });

  it('refuses an empty canvas, an out-of-range cycle and a wrong palette length', () => {
    expect(() =>
      encodeBam({
        palette: palette(),
        transparentIndex: 0,
        frames: [frame(0, 1, 0, 0, [])],
        cycles: [[0]],
      }),
    ).toThrow(BamError);
    expect(() =>
      encodeBam({
        palette: palette(),
        transparentIndex: 0,
        frames: [frame(1, 1, 0, 0, [1])],
        cycles: [[3]],
      }),
    ).toThrow(/only 1 exist/);
    expect(() =>
      encodeBam({ palette: palette().slice(0, 4), transparentIndex: 0, frames: [frame(1, 1, 0, 0, [1])], cycles: [] }),
    ).toThrow(/256 entries/);
  });
});

describe('inspectBam', () => {
  const bytes = encodeBam({
    palette: palette(),
    transparentIndex: 0,
    frames: [frame(2, 2, 0, 0, [1, 1, 1, 1])],
    cycles: [[0]],
  });

  it('names a BAM V1 and its counts', () => {
    expect(inspectBam(bytes)).toMatchObject({ kind: 'bam-v1', frameCount: 1, cycleCount: 1, version: 'V1  ' });
  });

  it('names a v2 header and sends a sync decode to the async one', () => {
    const v2 = new Uint8Array(bytes);
    v2.set(new TextEncoder().encode('V2  '), 4);
    expect(inspectBam(v2).kind).toBe('bam-v2');
    // A v2 frame is cut from external PVRZ pages, so it cannot be decoded without them.
    expect(() => decodeBam(v2)).toThrow(/decodeBamAsync/);
  });

  it('rejects a non-BAM with the signature it found', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(inspectBam(png).kind).toBe('not-bam');
    expect(() => decodeBam(png)).toThrow(/signature/);
  });
});

describe('BAMC', () => {
  it('inflates a zlib payload that includes the BAM signature', async () => {
    const inner = encodeBam({
      palette: palette(),
      transparentIndex: 0,
      frames: [frame(3, 2, 1, 2, [1, 2, 3, 0, 0, 0])],
      cycles: [[0]],
    });
    const compressed = new Uint8Array(
      await new Response(
        new Blob([inner as BlobPart]).stream().pipeThrough(new CompressionStream('deflate')),
      ).arrayBuffer(),
    );
    const bamc = new Uint8Array(12 + compressed.length);
    bamc.set(new TextEncoder().encode('BAMCV1  '), 0);
    new DataView(bamc.buffer).setUint32(8, inner.length, true);
    bamc.set(compressed, 12);

    expect(inspectBam(bamc).kind).toBe('bamc');
    const bam = await decodeBamAsync(bamc);
    expect(bam.sourceCompressed).toBe(true);
    expect(bam.frames[0]!.width).toBe(3);
    expect(Array.from(bam.frames[0]!.indexed!)).toEqual([1, 2, 3, 0, 0, 0]);
  });

  it('refuses a BAMC synchronously instead of guessing at the payload', () => {
    const header = new Uint8Array(12);
    header.set(new TextEncoder().encode('BAMCV1  '), 0);
    expect(() => decodeBam(header)).toThrow(/decodeBamAsync/);
  });
});

/**
 * The committed demo files are written by the Python encoder in `tools/ravenpack`. Decoding
 * them here is a cross-implementation check: two independent encoders and decoders agreeing
 * on the same bytes, not a decoder agreeing with itself.
 */
describe('committed demo assets', () => {
  const demo = (name: string) =>
    new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../public/demo/${name}`, import.meta.url))));

  it('decodes the wisp as 29 frames over 5 cycles', () => {
    const bam = decodeBam(demo('ember-wisp.bam'));
    expect(bam.frames).toHaveLength(29);
    expect(bam.cycles).toHaveLength(5);
    expect(bam.cycles[0]!.frames).toHaveLength(6);
    expect(bam.frames[0]).toMatchObject({ width: 64, height: 64, centerX: 32, centerY: 56 });
    const rgba = frameRgba(bam, 0);
    let opaque = 0;
    for (let at = 3; at < rgba.length; at += 4) if (rgba[at]! > 0) opaque += 1;
    expect(opaque).toBeGreaterThan(120);
  });

  it('decodes the spell as 15 frames over 3 cycles', () => {
    const bam = decodeBam(demo('emberlance.bam'));
    expect(bam.frames).toHaveLength(15);
    expect(bam.cycles.map((cycle) => cycle.frames.length)).toEqual([4, 5, 6]);
    expect(bam.frames[0]).toMatchObject({ width: 96, height: 64 });
  });

  it('decodes the cue as 1.4 s of 22.05 kHz mono PCM', () => {
    const audio = decodeAudio(demo('cue-arcane.wav'));
    expect(audio.channels).toBe(1);
    expect(audio.sampleRate).toBe(22050);
    expect(audio.info.format).toBe('pcm');
    // The Python generator writes int(22050 * 1.4) frames, which truncates to 30869.
    expect(audio.info.samples).toBe(30869);
    expect(audio.info.durationMs).toBe(1400);
    let peak = 0;
    for (const sample of audio.pcm) peak = Math.max(peak, Math.abs(sample));
    expect(peak).toBeGreaterThan(0.2);
  });
});

describe('palette helpers', () => {
  it('builds a palette around the reserved transparent slot', () => {
    const entries = paletteFromColors(['#ff0000', '#00ff00', '#ff0000'], 0);
    expect(entries[0]).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(entries[1]).toEqual({ r: 0xff, g: 0, b: 0, a: 0 });
    expect(entries[2]).toEqual({ r: 0, g: 0xff, b: 0, a: 0 });
  });

  it('maps RGBA to the nearest palette entry and transparency to the reserved slot', () => {
    const entries = palette();
    const rgba = new Uint8ClampedArray([250, 20, 20, 255, 0, 0, 0, 0, 30, 190, 30, 255]);
    expect(Array.from(indexFromRgba(rgba, entries, 0))).toEqual([1, 0, 2]);
  });
});
