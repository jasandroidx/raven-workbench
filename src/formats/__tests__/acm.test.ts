import { describe, expect, it } from 'vitest';
import { AcmError, decodeAcm, decodeAcmFloat, inspectAcm, looksLikeAcm } from '../acm';
import { SYNTHETIC_ACM_PCM, syntheticAcm, syntheticWavc } from './acmFixture';

describe('Interplay ACM', () => {
  it('reads the header of a bare stream', () => {
    const info = inspectAcm(syntheticAcm());
    expect(info).toEqual({
      channels: 2,
      sampleRate: 22050,
      totalValues: 32,
      frames: 16,
      level: 1,
      rows: 8,
      wrapped: false,
      headerBytes: 0,
    });
  });

  it('decodes the synthetic stream to the reference PCM', () => {
    const { pcm, truncated, description } = decodeAcm(syntheticAcm());
    expect(truncated).toBe(false);
    expect(description.frames).toBe(16);
    expect(Array.from(pcm)).toEqual(SYNTHETIC_ACM_PCM);
  });

  it('parses the 28-byte WAVC wrapper and trusts the ACM header over its channel field', () => {
    const bytes = syntheticWavc();
    expect(looksLikeAcm(bytes)).toBe(true);
    const info = inspectAcm(bytes);
    expect(info?.wrapped).toBe(true);
    expect(info?.headerBytes).toBe(28);
    expect(info?.channels).toBe(2);
    expect(info?.sampleRate).toBe(22050);
    const { pcm } = decodeAcm(bytes);
    expect(Array.from(pcm)).toEqual(SYNTHETIC_ACM_PCM);
  });

  it('normalises decoded values to float samples for Web Audio', () => {
    const audio = decodeAcmFloat(syntheticAcm());
    expect(audio.channels).toBe(2);
    expect(audio.sampleRate).toBe(22050);
    expect(audio.frames).toBe(16);
    expect(audio.samples).toHaveLength(32);
    expect(audio.samples[3]).toBeCloseTo(-5 / 32768, 10);
    expect(audio.samples[4]).toBeCloseTo(4 / 32768, 10);
  });

  it('keeps the samples it decoded when the stream ends before the declared count', () => {
    const bytes = syntheticAcm();
    // Claim 3,200 values instead of 32; the two real blocks decode, then the padded
    // bitstream runs out and the result reports itself as short rather than pretending.
    bytes[4] = 0x80;
    bytes[5] = 0x0c;
    bytes[6] = 0;
    bytes[7] = 0;
    const { pcm, truncated } = decodeAcm(bytes);
    expect(truncated).toBe(true);
    expect(pcm.length).toBeLessThan(3200);
    expect(Array.from(pcm.slice(0, SYNTHETIC_ACM_PCM.length))).toEqual(SYNTHETIC_ACM_PCM);
  });

  it('rejects bytes that are not ACM', () => {
    expect(inspectAcm(Uint8Array.from([0x52, 0x49, 0x46, 0x46]))).toBeNull();
    expect(() => decodeAcm(Uint8Array.from([0x52, 0x49, 0x46, 0x46]))).toThrow(AcmError);
  });

  it('rejects a header with an unsupported channel count', () => {
    const bytes = syntheticAcm();
    bytes[8] = 3;
    expect(inspectAcm(bytes)).toBeNull();
  });
});
