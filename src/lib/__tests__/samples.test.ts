/**
 * The generated sample library is the app's floor when no game install is present, so every
 * file the manifest names must exist, decode with the app's own decoders, and carry the
 * format its label claims. A missing or mislabelled sample would be a dead end on the
 * published site, which is exactly what these tests exist to prevent.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeBamAsync, frameRgba } from '@/formats/bam';
import { decodeSpl, encodeSpl } from '@/formats/spl';
import { decodeAudio } from '@/formats/wav';
import { SAMPLE_SOUNDS, SAMPLE_SPELL, SAMPLE_SPRITES } from '@/lib/samples';

const demo = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../public/demo/${name}`, import.meta.url))));

function opaquePixels(rgba: Uint8ClampedArray): number {
  let opaque = 0;
  for (let at = 3; at < rgba.length; at += 4) if ((rgba[at] ?? 0) > 0) opaque += 1;
  return opaque;
}

describe('generated sample sprites', () => {
  for (const sprite of SAMPLE_SPRITES) {
    it(`${sprite.file} decodes with at least one visible frame`, async () => {
      const bytes = demo(sprite.file);
      const bam = await decodeBamAsync(bytes, {
        pvrzPage: async () => demo(sprite.pages?.[0] ?? ''),
      });
      expect(bam.frames.length).toBeGreaterThan(0);
      expect(bam.cycles.length).toBeGreaterThan(0);
      const visible = bam.frames.filter((_, index) => opaquePixels(frameRgba(bam, index)) > 0);
      expect(visible.length).toBeGreaterThan(0);
      if (sprite.pages?.length) expect(bam.version).toBe('V2');
      else expect(bam.version).toBe('V1');
    });
  }

  it('the v2 sample is three distinct 48x48 frames from page 9000', async () => {
    const bam = await decodeBamAsync(demo('cinder-gate.bam'), { pvrzPage: async () => demo('MOS9000.PVRZ') });
    expect(bam.version).toBe('V2');
    expect(bam.frames.map((frame) => [frame.width, frame.height])).toEqual([
      [48, 48],
      [48, 48],
      [48, 48],
    ]);
    const centres = bam.frames.map((_, index) => {
      const rgba = frameRgba(bam, index);
      const at = (24 * 48 + 24) * 4;
      return `${rgba[at]},${rgba[at + 1]},${rgba[at + 2]},${rgba[at + 3]}`;
    });
    expect(new Set(centres).size).toBe(3);
  });

  it('the item icon is a 32x32 one-frame BAM', async () => {
    const bam = await decodeBamAsync(demo('RVICON01.bam'));
    expect(bam.frames).toHaveLength(1);
    expect(bam.frames[0]).toMatchObject({ width: 32, height: 32 });
    expect(opaquePixels(frameRgba(bam, 0))).toBeGreaterThan(40);
  });
});

describe('generated sample audio', () => {
  it('the WAVC voice unwraps to two seconds of mono PCM', () => {
    const audio = decodeAudio(demo('sample-voice.wavc'));
    expect(audio.info.container).toBe('wavc');
    expect(audio.channels).toBe(1);
    expect(audio.sampleRate).toBe(22050);
    expect(audio.info.samples).toBe(44100);
    expect(audio.info.durationMs).toBe(2000);
    let peak = 0;
    for (const sample of audio.pcm) peak = Math.max(peak, Math.abs(sample));
    expect(peak).toBeGreaterThan(0.2);
  });

  it('every manifest sound decodes and has a positive duration', () => {
    for (const sound of SAMPLE_SOUNDS) {
      const audio = decodeAudio(demo(sound.file));
      expect(audio.info.durationMs).toBeGreaterThan(500);
      expect(audio.pcm.length).toBeGreaterThan(0);
    }
  });
});

describe('generated sample spell', () => {
  it('opens as SPL fields and exports a patch that reads back', () => {
    const bytes = demo(SAMPLE_SPELL.file);
    const spell = decodeSpl(bytes);
    expect(spell.fields).toMatchObject({
      type: 1,
      level: 3,
      school: 5,
      castingGraphics: 9,
      icon: 'RVICON01',
      completionSound: 'RVCASTA1',
    });
    // The generated sample declares no extended headers, so the only note is that it has no
    // effects to cast. That is a fact about the sample, not a decode failure.
    expect(spell.warnings.every((warning) => /extended headers/.test(warning))).toBe(true);

    const patched = encodeSpl(bytes, { ...spell.fields, level: 7, icon: 'RVICON01' });
    expect(patched.length).toBe(bytes.length);
    expect(decodeSpl(patched).fields.level).toBe(7);
    // The one byte that changed is the level's low byte at 0x34.
    const changed: number[] = [];
    for (let at = 0; at < bytes.length; at += 1) if (bytes[at] !== patched[at]) changed.push(at);
    expect(changed).toEqual([0x34]);
  });
});
