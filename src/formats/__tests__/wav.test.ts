import { describe, expect, it } from 'vitest';
import {
  decodeAudio,
  encodeWav16,
  inspectAudio,
  toAudioBuffer,
} from '../wav';
import { SYNTHETIC_ACM_PCM, syntheticAcm, syntheticWavc } from './acmFixture';

const PCM = 0x0001;
const MS_ADPCM = 0x0002;
const FLOAT = 0x0003;
const IMA_ADPCM = 0x0011;

function le16(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff];
}

function le32(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff];
}

function ascii(text: string): number[] {
  return [...text].map((character) => character.charCodeAt(0));
}

type FmtSpec = {
  tag: number;
  channels: number;
  rate: number;
  bits: number;
  blockAlign?: number;
  /** Bytes after the 16-byte WAVEFORMAT base, including cbSize when the codec adds one. */
  extra?: number[];
};

function chunk(id: string, body: number[]): number[] {
  const out = [...ascii(id), ...le32(body.length), ...body];
  if (body.length % 2 === 1) out.push(0);
  return out;
}

function wav(spec: FmtSpec, data: number[], overrideDataSize?: number): Uint8Array {
  const blockAlign =
    spec.blockAlign ?? Math.max(1, spec.channels * Math.max(1, Math.floor(spec.bits / 8)));
  const byteRate = spec.rate * blockAlign;
  const fmtBody = [
    ...le16(spec.tag),
    ...le16(spec.channels),
    ...le32(spec.rate),
    ...le32(byteRate),
    ...le16(blockAlign),
    ...le16(spec.bits),
    ...(spec.extra ?? []),
  ];
  const dataSize = overrideDataSize ?? data.length;
  const body = [
    ...ascii('WAVE'),
    ...chunk('fmt ', fmtBody),
    ...ascii('data'),
    ...le32(dataSize),
    ...data,
  ];
  if (data.length % 2 === 1) body.push(0);
  return Uint8Array.from([...ascii('RIFF'), ...le32(body.length), ...body]);
}

function wavc(payload: number[], classic: boolean): Uint8Array {
  if (!classic) {
    return Uint8Array.from([...ascii('WAVC'), ...ascii('V1  '), ...le32(payload.length), ...payload]);
  }
  const header = [
    ...ascii('WAVC'),
    ...ascii('V1.0'),
    ...le32(44 + payload.length),
    ...le32(payload.length),
    ...le32(28),
    ...le16(1),
    ...le16(16),
    ...le16(22050),
    ...le16(0x777e),
  ];
  return Uint8Array.from([...header, ...payload]);
}

function acmStream(samples: number, channels: number, rate: number): number[] {
  return [
    0x97, 0x28, 0x03, 0x01,
    ...le32(samples),
    ...le16(channels),
    ...le16(rate),
    ...le16((2 << 4) | 4),
    ...new Array(64).fill(0),
  ];
}

describe('linear PCM', () => {
  it('decodes 16-bit stereo into interleaved float', () => {
    const data = [
      ...le16(-32768),
      ...le16(32767),
      ...le16(0),
      ...le16(16384),
    ];
    const audio = decodeAudio(wav({ tag: PCM, channels: 2, rate: 22050, bits: 16 }, data));
    expect(audio.channels).toBe(2);
    expect(audio.info.samples).toBe(2);
    expect(audio.info.durationMs).toBe(0);
    expect(Array.from(audio.pcm)).toEqual([-1, 32767 / 32768, 0, 0.5]);
    expect(audio.info.compressed).toBe(false);
    expect(audio.info.container).toBe('wav');
  });

  it('decodes 8-bit unsigned PCM around 128', () => {
    const audio = decodeAudio(
      wav({ tag: PCM, channels: 1, rate: 8000, bits: 8 }, [0, 128, 255]),
    );
    expect(audio.pcm[0]).toBe(-1);
    expect(audio.pcm[1]).toBe(0);
    expect(audio.pcm[2]).toBeCloseTo(127 / 128, 6);
  });

  it('sign-extends 24-bit samples', () => {
    const audio = decodeAudio(
      wav({ tag: PCM, channels: 1, rate: 44100, bits: 24 }, [
        0xff, 0xff, 0x7f,
        0x00, 0x00, 0x80,
        0x00, 0x00, 0x00,
      ]),
    );
    expect(audio.pcm[0]).toBeCloseTo(8388607 / 8388608, 6);
    expect(audio.pcm[1]).toBe(-1);
    expect(audio.pcm[2]).toBe(0);
    expect(audio.info.bitsPerSample).toBe(24);
  });

  it('decodes 32-bit float', () => {
    const bytes = new Uint8Array(8);
    const view = new DataView(bytes.buffer);
    view.setFloat32(0, 0.25, true);
    view.setFloat32(4, -2, true);
    const audio = decodeAudio(
      wav({ tag: FLOAT, channels: 1, rate: 48000, bits: 32 }, Array.from(bytes)),
    );
    expect(audio.info.format).toBe('float');
    expect(audio.pcm[0]).toBe(0.25);
    // Out-of-range float is clamped rather than passed through to the mixer.
    expect(audio.pcm[1]).toBe(-1);
  });

  it('reads a data chunk that declares size 0 as running to the end', () => {
    const audio = decodeAudio(
      wav({ tag: PCM, channels: 1, rate: 8000, bits: 16 }, [...le16(1000), ...le16(-1000)], 0),
    );
    expect(audio.pcm).toHaveLength(2);
    expect(audio.info.dataBytes).toBe(4);
  });
});

describe('WAVC container', () => {
  it('reads a 12-byte wrapper around a RIFF payload', () => {
    const riff = wav({ tag: PCM, channels: 1, rate: 22050, bits: 16 }, [...le16(1234)]);
    const audio = decodeAudio(wavc(Array.from(riff), false));
    expect(audio.info.container).toBe('wavc');
    expect(audio.pcm[0]).toBeCloseTo(1234 / 32768, 6);
  });

  it('reads a 28-byte wrapper around a RIFF payload', () => {
    const riff = wav({ tag: PCM, channels: 1, rate: 22050, bits: 16 }, [...le16(-1234)]);
    const audio = decodeAudio(wavc(Array.from(riff), true));
    expect(audio.info.container).toBe('wavc');
    expect(audio.info.sampleRate).toBe(22050);
  });

  it('decodes Interplay ACM inside the 28-byte wrapper, trusting the ACM channel count', () => {
    const audio = decodeAudio(wavc(Array.from(syntheticAcm()), true));
    expect(audio.info.container).toBe('wavc');
    expect(audio.info.format).toBe('interplay-acm');
    expect(audio.channels).toBe(2);
    expect(audio.sampleRate).toBe(22050);
    expect(audio.info.samples).toBe(16);
    expect(audio.info.durationMs).toBe(1);
    expect(Array.from(audio.pcm).map((value) => Math.round(value * 32768))).toEqual(
      SYNTHETIC_ACM_PCM,
    );
  });

  it('decodes a bare Interplay ACM stream', () => {
    const audio = decodeAudio(syntheticAcm());
    expect(audio.info.container).toBe('acm');
    expect(audio.info.format).toBe('interplay-acm');
    expect(audio.channels).toBe(2);
    expect(audio.info.samples).toBe(16);
    expect(Array.from(audio.pcm).map((value) => Math.round(value * 32768))).toEqual(
      SYNTHETIC_ACM_PCM,
    );
  });

  it('round-trips a complete WAVC wrapper through the same decode', () => {
    const wrapped = syntheticWavc();
    const bare = syntheticAcm();
    expect(Array.from(decodeAudio(wrapped).pcm)).toEqual(Array.from(decodeAudio(bare).pcm));
  });

  it('describes ACM without decoding it, for a viewer that must name the file', () => {
    const info = inspectAudio(Uint8Array.from(acmStream(44100, 2, 22050)));
    expect(info.container).toBe('acm');
    expect(info.codec).toBe('interplay-acm');
    expect(info.channels).toBe(2);
    expect(info.samples).toBe(22050);
    expect(info.durationMs).toBe(1000);
  });
});

describe('IMA ADPCM', () => {
  const imaFmt = (channels: number, blockAlign: number, samplesPerBlock: number): FmtSpec => ({
    tag: IMA_ADPCM,
    channels,
    rate: 22050,
    bits: 4,
    blockAlign,
    extra: [...le16(2), ...le16(samplesPerBlock)],
  });

  it('decodes a mono block, emitting the predictor as the first sample', () => {
    const block = [
      ...le16(1000),
      0,
      0,
      0x00,
      0x00,
      0x00,
      0x00,
    ];
    const audio = decodeAudio(wav(imaFmt(1, 8, 9), block));
    expect(audio.info.format).toBe('ima-adpcm');
    expect(audio.info.samples).toBe(9);
    expect(audio.pcm[0]).toBeCloseTo(1000 / 32768, 6);
    // Every nibble is 0 and the step index is already 0, so nothing moves.
    for (const value of audio.pcm) expect(value).toBeCloseTo(1000 / 32768, 6);
  });

  it('interleaves channels per frame and keeps the last frame of a block', () => {
    const block = [
      ...le16(100),
      0,
      0,
      ...le16(-100),
      0,
      0,
      ...new Array(8).fill(0),
    ];
    const audio = decodeAudio(wav(imaFmt(2, 16, 9), block));
    expect(audio.channels).toBe(2);
    expect(audio.info.samples).toBe(9);
    expect(audio.pcm).toHaveLength(18);
    expect(audio.pcm[0]).toBeCloseTo(100 / 32768, 6);
    expect(audio.pcm[1]).toBeCloseTo(-100 / 32768, 6);
    // Frame 9 exists and carries both channels.
    expect(audio.pcm[16]).toBeCloseTo(100 / 32768, 6);
    expect(audio.pcm[17]).toBeCloseTo(-100 / 32768, 6);
  });

  it('applies the step table to a positive nibble', () => {
    // Step index 0 is 7: diff = 7>>3 = 0, +7>>2 = 1 for bit 1 → 1.
    const block = [...le16(0), 0, 0, 0x01, 0, 0, 0];
    const audio = decodeAudio(wav(imaFmt(1, 8, 9), block));
    expect(audio.pcm[0]).toBe(0);
    expect(audio.pcm[1]).toBeCloseTo(1 / 32768, 6);
  });
});

describe('Microsoft ADPCM', () => {
  const msFmt = (channels: number, blockAlign: number, samplesPerBlock: number): FmtSpec => ({
    tag: MS_ADPCM,
    channels,
    rate: 22050,
    bits: 4,
    blockAlign,
    extra: [...le16(2), ...le16(samplesPerBlock), ...le16(0)],
  });

  it('emits sample 2 before sample 1 and then decodes nibbles', () => {
    const block = [0, ...le16(16), ...le16(1000), ...le16(900), 0x00, 0x00, 0x00, 0x00];
    const audio = decodeAudio(wav(msFmt(1, 11, 10), block));
    expect(audio.info.format).toBe('ms-adpcm');
    expect(audio.info.samples).toBe(10);
    expect(audio.pcm[0]).toBeCloseTo(900 / 32768, 6);
    expect(audio.pcm[1]).toBeCloseTo(1000 / 32768, 6);
    // Predictor 0 has coefficients (256, 0), so sample1 carries forward unchanged.
    expect(audio.pcm[2]).toBeCloseTo(1000 / 32768, 6);
  });

  it('takes the left channel from the high nibble and the right from the low', () => {
    const block = [
      0,
      0,
      ...le16(16),
      ...le16(16),
      ...le16(1000),
      ...le16(2000),
      ...le16(900),
      ...le16(1800),
      0x00,
      0x00,
      0x00,
      0x00,
    ];
    const audio = decodeAudio(wav(msFmt(2, 18, 6), block));
    expect(audio.info.samples).toBe(6);
    expect(audio.pcm).toHaveLength(12);
    expect(audio.pcm[0]).toBeCloseTo(900 / 32768, 6);
    expect(audio.pcm[1]).toBeCloseTo(1800 / 32768, 6);
    expect(audio.pcm[2]).toBeCloseTo(1000 / 32768, 6);
    expect(audio.pcm[3]).toBeCloseTo(2000 / 32768, 6);
    expect(audio.pcm[10]).toBeCloseTo(1000 / 32768, 6);
    expect(audio.pcm[11]).toBeCloseTo(2000 / 32768, 6);
  });
});

describe('errors', () => {
  it('names a truncated fmt chunk and its size', () => {
    const bytes = wav({ tag: PCM, channels: 1, rate: 8000, bits: 16 }, [1, 2]);
    // Rewrite the fmt chunk size to 10 so the 16-byte base no longer fits.
    const at = 12 + 4;
    bytes[at] = 10;
    bytes[at + 1] = 0;
    bytes[at + 2] = 0;
    bytes[at + 3] = 0;
    expect(() => decodeAudio(bytes)).toThrow(/'fmt ' chunk at 0xC is 10 bytes; need at least 16/);
  });

  it('rejects an unsupported codec by tag and name', () => {
    expect(() =>
      decodeAudio(wav({ tag: 0x0055, channels: 1, rate: 44100, bits: 0 }, [0, 0, 0, 0])),
    ).toThrow(/0x0055 \(MPEG Layer 3\)/);
  });

  it('rejects a file with no RIFF', () => {
    expect(() => decodeAudio(Uint8Array.from(ascii('not a wav at all')))).toThrow(/RIFF/);
  });

  it('rejects a truncated file before reading chunks', () => {
    expect(() => decodeAudio(Uint8Array.from(ascii('RIFF')))).toThrow(
      /file is 4 bytes; a WAV needs at least a 12-byte RIFF header/,
    );
  });
});

describe('encodeWav16', () => {
  it('round-trips through decodeAudio', () => {
    const pcm = Float32Array.from([-0.5, 0, 0.25, 1, -1]);
    const bytes = encodeWav16(pcm, 22050, 1);
    const audio = decodeAudio(bytes);
    expect(audio.info.format).toBe('pcm');
    expect(audio.info.samples).toBe(5);
    for (let index = 0; index < pcm.length; index += 1) {
      expect(audio.pcm[index]).toBeCloseTo(pcm[index] ?? 0, 3);
    }
  });

  it('round-trips integer PCM exactly through the 2^15 scale', () => {
    const pcm = Float32Array.from([-32768 / 32768, -5 / 32768, 0, 4 / 32768, 32767 / 32768]);
    const audio = decodeAudio(encodeWav16(pcm, 22050, 1));
    expect(Array.from(audio.pcm).map((value) => Math.round(value * 32768))).toEqual([
      -32768, -5, 0, 4, 32767,
    ]);
  });

  it('rejects a sample count that is not a whole frame', () => {
    expect(() => encodeWav16(Float32Array.from([0, 0, 0]), 22050, 2)).toThrow(
      /not a whole number of 2-channel frames/,
    );
  });
});

describe('toAudioBuffer', () => {
  it('deinterleaves stereo into channels', () => {
    const channels: Float32Array[] = [];
    const fake = {
      createBuffer: (_channels: number, frames: number, rate: number) => {
        const buffer = {
          sampleRate: rate,
          length: frames,
          numberOfChannels: _channels,
          copyToChannel: (data: Float32Array, channel: number) => {
            channels[channel] = data;
          },
        };
        return buffer;
      },
    } as unknown as AudioContext;
    const audio = decodeAudio(
      wav({ tag: PCM, channels: 2, rate: 8000, bits: 16 }, [...le16(16384), ...le16(-16384)]),
    );
    toAudioBuffer(fake, audio);
    expect(channels[0]?.[0]).toBeCloseTo(0.5, 6);
    expect(channels[1]?.[0]).toBeCloseTo(-0.5, 6);
  });
});
