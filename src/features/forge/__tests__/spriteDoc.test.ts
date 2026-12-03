import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeBam, decodeBamAsync, frameRgba } from '@/formats/bam';
import { bamBytesFromDoc, docFromBam, gifBytesFromDoc, sheetLayoutFor, sheetManifest } from '../spriteDoc';
import type { SpriteDoc } from '../types';

function wispDoc(): SpriteDoc {
  const bytes = new Uint8Array(
    readFileSync(fileURLToPath(new URL('../../../../public/demo/ember-wisp.bam', import.meta.url))),
  );
  return docFromBam(decodeBam(bytes), {
    label: 'Ember Wisp',
    fileName: 'ember-wisp.bam',
    origin: 'demo',
    bytes: bytes.length,
    cycleLabels: ['Idle', 'Walk', 'Attack', 'Cast', 'Hit'],
  });
}

describe('sprite documents', () => {
  it('turns a BAM into editable frames with the same sequences', () => {
    const doc = wispDoc();
    expect(doc.frames).toHaveLength(29);
    expect(doc.sequences.map((sequence) => sequence.label)).toEqual([
      'Idle',
      'Walk',
      'Attack',
      'Cast',
      'Hit',
    ]);
    expect(doc.frames[0]).toMatchObject({ width: 64, height: 64, centerX: 32, centerY: 56 });
    // Swatches are colours the art uses, not filler palette slots.
    expect(doc.palette.length).toBeGreaterThan(3);
    expect(doc.palette.length).toBeLessThanOrEqual(48);
  });

  it('exports an edited document as a BAM that decodes back with its cycles and pixels', async () => {
    const doc = wispDoc();
    // Paint the top-left pixel of the first frame a colour the palette can round to.
    doc.frames[0]!.rgba.set([255, 0, 0, 255], 0);
    const bytes = bamBytesFromDoc(doc);
    expect(bytes[0]).toBe(0x42); // 'B'
    const again = await decodeBamAsync(bytes);
    expect(again.frames).toHaveLength(29);
    expect(again.cycles.map((cycle) => cycle.frames.length)).toEqual([6, 8, 5, 7, 3]);
    expect(again.frames[0]).toMatchObject({ width: 64, height: 64, centerX: 32, centerY: 56 });
    const first = frameRgba(again, 0);
    // The edit survives as the nearest colour in the source palette: opaque and red-dominant,
    // which the original top-left pixel (transparent) was not.
    expect(first[3]).toBe(255);
    expect(first[0]!).toBeGreaterThan(first[1]!);
    expect(first[0]!).toBeGreaterThan(first[2]!);
    // The source palette travels with the export, so every other frame keeps its look.
    expect(again.transparentIndex).toBe(doc.transparentIndex);
  });

  it('keeps a painted colour the source palette did not contain on BAM export', async () => {
    const doc = wispDoc();
    // #00e000 is not in the wisp's palette; nearest-colour mapping would turn it brown.
    doc.frames[0]!.rgba.set([0, 224, 0, 255], 0);
    const again = await decodeBamAsync(bamBytesFromDoc(doc));
    const pixels = frameRgba(again, 0);
    expect([pixels[0], pixels[1], pixels[2], pixels[3]]).toEqual([0, 224, 0, 255]);
  });

  it('quantises a PNG-derived document to a fresh palette on BAM export', async () => {
    const width = 4;
    const height = 4;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      const at = pixel * 4;
      const red = pixel % 2 === 0;
      rgba[at] = red ? 220 : 20;
      rgba[at + 1] = 30;
      rgba[at + 2] = red ? 20 : 200;
      rgba[at + 3] = 255;
    }
    const doc: SpriteDoc = {
      id: 'png-test',
      label: 'TEST',
      fileName: 'test.png',
      origin: 'png',
      frames: [{ width, height, rgba, centerX: null, centerY: null, delayMs: 100 }],
      sequences: [{ label: 'All frames', frames: [0] }],
      palette: ['#dc1e14', '#141ec8'],
      warnings: [],
      transparentIndex: 0,
      bamPalette: null,
      bytes: rgba.length,
    };
    const again = await decodeBamAsync(bamBytesFromDoc(doc));
    expect(again.frames).toHaveLength(1);
    expect(again.frames[0]).toMatchObject({ width: 4, height: 4, centerX: 0, centerY: 0 });
    const pixels = frameRgba(again, 0);
    expect(pixels[0]).toBeGreaterThan(150);
    expect(pixels[8]).toBeGreaterThan(100);
  });

  it('exports a looping GIF and a sheet manifest for one sequence', () => {
    const doc = wispDoc();
    const gif = gifBytesFromDoc(doc, 0, 12);
    expect(String.fromCharCode(...gif.subarray(0, 6))).toBe('GIF89a');

    const { layout } = sheetLayoutFor(doc, 0);
    expect(layout.cells).toHaveLength(6);
    expect(layout.width).toBe(64 * 6);
    const manifest = JSON.parse(sheetManifest(doc, 0, layout, 12)) as {
      sequence: string;
      frames: { centerX: number | null; w: number }[];
    };
    expect(manifest.sequence).toBe('Idle');
    expect(manifest.frames).toHaveLength(6);
    expect(manifest.frames[0]).toMatchObject({ centerX: 32, w: 64 });
  });
});
