/**
 * Infinity Engine and RIFF audio, decoded to interleaved Float32 PCM.
 *
 * Scope, exactly:
 *
 * - RIFF/WAVE (`RIFF....WAVE`) with PCM 8/16/24/32-bit integer, IEEE 32-bit float,
 *   IMA/DVI ADPCM (format tag 0x0011) and Microsoft ADPCM (format tag 0x0002).
 * - `WAVC` containers in both layouts that exist in the wild: the classic 28-byte
 *   Interplay wrapper (signature, version, sizes, header size, channels, bits, rate)
 *   around an Interplay ACM stream, and the 12-byte wrapper some conversion tools emit
 *   around a normal RIFF file. The payload is detected from its own magic, not assumed.
 * - `data` chunk sizes of 0 or 0xFFFFFFFF are read as "to end of file", because a
 *   handful of tools write those instead of a real length.
 *
 * What this does **not** do, and does not pretend to do:
 *
 * - **Interplay ACM** (the payload of a real game `WAVC`, magic 0x01032897), decoded by
 *   `./acm.ts` from the format's own algorithm (libacm/FFmpeg behaviour, clean-room). The
 *   ACM header's channels, rate and sample count are authoritative; a WAVC wrapper's
 *   channel field is not always right, so the wrapped stream is parsed rather than trusted.
 * - MP3/OGG-in-WAV (`format tag 0x0055/0x674f…`), 64-bit float, and big-endian `RIFX`.
 *   Each is rejected by tag with a message naming the tag.
 *
 * Every error names the structure and the byte offset/size: "invalid wav" is not a
 * debuggable error on a 3,000-file extraction.
 */
import { decodeAcmFloat, inspectAcm } from './acm';

export class AudioFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AudioFormatError';
  }
}

export type AudioFormat =
  | 'pcm'
  | 'float'
  | 'ima-adpcm'
  | 'ms-adpcm'
  | 'interplay-acm'
  | 'unknown';

export type WavInfo = {
  container: 'wav' | 'wavc' | 'acm';
  format: AudioFormat;
  formatTag: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  blockAlign: number;
  /** Per-channel sample count after decoding. */
  samples: number;
  durationMs: number;
  /** Bytes of the encoded data chunk. */
  dataBytes: number;
  /** True when samples had to be synthesized by a compressed codec. */
  compressed: boolean;
};

export type DecodedAudio = {
  info: WavInfo;
  sampleRate: number;
  channels: number;
  pcm: Float32Array;
};

/** Container facts that can be read without decoding any audio. */
export type AudioDescription = {
  container: 'wav' | 'wavc' | 'acm';
  codec: 'pcm' | 'float' | 'ima-adpcm' | 'ms-adpcm' | 'interplay-acm' | 'unknown';
  formatTag: number | null;
  channels: number | null;
  sampleRate: number | null;
  bitsPerSample: number | null;
  /** Decoded (or declared) per-channel sample count, when known. */
  samples: number | null;
  durationMs: number | null;
  dataBytes: number | null;
};

const WAVC_SIGNATURE = 'WAVC';
const RIFF_SIGNATURE = 'RIFF';
const WAVE_SIGNATURE = 'WAVE';
const ACM_SIGNATURE = 0x01032897; // bytes 97 28 03 01, read as a little-endian u32
const WAVC_CLASSIC_HEADER = 0x1c; // 28 bytes
const WAVC_SHORT_HEADER = 12;

const FORMAT_PCM = 0x0001;
const FORMAT_MS_ADPCM = 0x0002;
const FORMAT_FLOAT = 0x0003;
const FORMAT_IMA_ADPCM = 0x0011;

const MS_ADAPTATION = [
  230, 230, 230, 230, 307, 409, 512, 614, 768, 614, 512, 409, 307, 230, 230, 230,
];

/** Built-in MS ADPCM predictor coefficients; a fmt chunk may carry its own. */
const MS_COEFFICIENTS: readonly (readonly [number, number])[] = [
  [256, 0],
  [512, -256],
  [0, 0],
  [192, 64],
  [240, 0],
  [460, -208],
  [392, -232],
];

/** The 89-entry IMA/DVI step table, verbatim from the format's definition. */
const IMA_STEPS = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
  73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449,
  494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272,
  2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493,
  10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

const IMA_INDEX_ADJUST = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];

type WavPayload = {
  container: 'wav' | 'wavc';
  /** Absolute offset of the `RIFF` signature inside the input. */
  riffOffset: number;
  /** WAVC header fields, when the input had one, for messages and inspection. */
  wavc: {
    version: string;
    uncompressed: number;
    compressed: number;
    channels: number;
    bitsPerSample: number;
    sampleRate: number;
    headerSize: number;
  } | null;
};

type Chunk = { id: string; offset: number; size: number; dataOffset: number };

type WavFmt = {
  formatTag: number;
  channels: number;
  sampleRate: number;
  blockAlign: number;
  bitsPerSample: number;
  /** Per-block sample count from a compressed fmt extension, when present. */
  samplesPerBlock: number | null;
  coefficients: readonly (readonly [number, number])[];
  /** Absolute offset of the fmt chunk, for error messages. */
  offset: number;
};

/** Decode a WAV/WAVC file. Throws `AudioFormatError` when it cannot be decoded. */
export function decodeAudio(bytes: Uint8Array | ArrayBuffer): DecodedAudio {
  const data = toBytes(bytes);
  if (inspectAcm(data)) return decodeAcmAudio(data);
  const payload = locatePayload(data);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const riff = payload.riffOffset;
  if (riff + 12 > data.length) {
    throw new AudioFormatError(
      `RIFF header is truncated: needs 12 bytes at offset 0x${hex(riff)}, file is ${data.length} bytes`,
    );
  }
  if (signatureAt(data, riff) !== RIFF_SIGNATURE) {
    throw new AudioFormatError(
      `expected RIFF at offset 0x${hex(riff)}, found ${JSON.stringify(signatureAt(data, riff))}`,
    );
  }
  if (signatureAt(data, riff + 8) !== WAVE_SIGNATURE) {
    throw new AudioFormatError(
      `expected WAVE at offset 0x${hex(riff + 8)}, found ${JSON.stringify(signatureAt(data, riff + 8))}`,
    );
  }

  const chunks = readChunks(view, data, riff + 12);
  const fmtChunk = chunks.find((chunk) => chunk.id === 'fmt ');
  if (!fmtChunk) {
    throw new AudioFormatError(
      `RIFF file at 0x${hex(riff)} has no 'fmt ' chunk; found ${describeChunkIds(chunks)}`,
    );
  }
  // Read the format before demanding data: a truncated `fmt ` is a more useful error
  // than "no data chunk", which is what a broken size field otherwise produces.
  const fmt = readFmt(view, fmtChunk);
  const dataChunk = chunks.find((chunk) => chunk.id === 'data');
  if (!dataChunk) {
    throw new AudioFormatError(
      `RIFF file at 0x${hex(riff)} has no 'data' chunk; found ${describeChunkIds(chunks)}`,
    );
  }
  const dataBytes = dataChunk.size;
  if (dataBytes === 0) {
    throw new AudioFormatError(
      `'data' chunk at 0x${hex(dataChunk.dataOffset)} is empty; there is nothing to play`,
    );
  }

  const container = payload.container;
  switch (fmt.formatTag) {
    case FORMAT_PCM:
    case FORMAT_FLOAT:
      return decodeLinear(view, fmt, dataChunk, dataBytes, container);
    case FORMAT_IMA_ADPCM:
      return decodeIma(view, fmt, dataBytes, dataChunk.dataOffset, container);
    case FORMAT_MS_ADPCM:
      return decodeMs(view, fmt, dataBytes, dataChunk.dataOffset, container);
    default:
      throw new AudioFormatError(
        `format tag 0x${hex4(fmt.formatTag)} (${formatName(fmt.formatTag)}) at fmt chunk 0x${hex(
          fmt.offset,
        )} is not a codec this decoder reads; supported: PCM 0x0001, MS ADPCM 0x0002, ` +
          `IEEE float 0x0003, IMA ADPCM 0x0011`,
      );
  }
}

/** Decode a WAVC-wrapped or bare Interplay ACM stream into the common audio shape. */
function decodeAcmAudio(data: Uint8Array): DecodedAudio {
  const description = inspectAcm(data);
  if (!description) throw new AudioFormatError('not an Interplay ACM stream');
  const { channels, sampleRate, samples, frames, truncated } = decodeAcmFloat(data);
  if (frames === 0) {
    throw new AudioFormatError(
      `Interplay ACM header at 0x0 declares ${description.totalValues} sample values, ` +
        `but the bitstream ended before a single one decoded`,
    );
  }
  const info: WavInfo = {
    container: description.wrapped ? 'wavc' : 'acm',
    format: 'interplay-acm',
    formatTag: ACM_SIGNATURE,
    channels,
    sampleRate,
    bitsPerSample: 16,
    blockAlign: channels * 2,
    samples: frames,
    durationMs: Math.round((frames / sampleRate) * 1000),
    dataBytes: Math.max(0, data.length - description.headerBytes - 14),
    compressed: true,
  };
  if (truncated) info.samples = frames;
  return { info, sampleRate, channels, pcm: samples };
}

/**
 * Read container/header facts without decoding. This never throws on a codec it cannot
 * play: an Interplay ACM voice still reports its own channels, rate and duration.
 */
export function inspectAudio(bytes: Uint8Array | ArrayBuffer): AudioDescription {
  const data = toBytes(bytes);
  if (data.length >= 4 && u32(data, 0) === ACM_SIGNATURE) {
    return acmDescription(data, 0);
  }
  if (data.length >= 4 && signatureAt(data, 0) === WAVC_SIGNATURE) {
    const wavc = readWavc(data);
    const acmAt = findAcm(data, wavc);
    if (acmAt !== null) {
      const acm = acmDescription(data, acmAt);
      return {
        ...acm,
        container: 'wavc',
        channels: acm.channels ?? (wavc.channels || null),
        sampleRate: acm.sampleRate ?? (wavc.sampleRate || null),
        bitsPerSample: wavc.bitsPerSample || null,
      };
    }
    const riffAt = findRiff(data, wavc);
    if (riffAt !== null) {
      return { ...inspectRiff(data, riffAt), container: 'wavc' };
    }
    return {
      container: 'wavc',
      codec: 'unknown',
      formatTag: null,
      channels: wavc.channels || null,
      sampleRate: wavc.sampleRate || null,
      bitsPerSample: wavc.bitsPerSample || null,
      samples: null,
      durationMs: null,
      dataBytes: wavc.compressed || null,
    };
  }
  if (data.length >= 12 && signatureAt(data, 0) === RIFF_SIGNATURE) {
    return inspectRiff(data, 0);
  }
  return {
    container: 'wav',
    codec: 'unknown',
    formatTag: null,
    channels: null,
    sampleRate: null,
    bitsPerSample: null,
    samples: null,
    durationMs: null,
    dataBytes: null,
  };
}

/** 16-bit PCM WAV writer; useful for exporting a decoded or edited clip. */
export function encodeWav16(pcm: Float32Array, sampleRate: number, channels: number): Uint8Array {
  if (!Number.isInteger(channels) || channels < 1 || channels > 8) {
    throw new AudioFormatError(`channels must be an integer 1..8, got ${channels}`);
  }
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new AudioFormatError(`sampleRate must be positive, got ${sampleRate}`);
  }
  if (pcm.length % channels !== 0) {
    throw new AudioFormatError(
      `${pcm.length} samples is not a whole number of ${channels}-channel frames`,
    );
  }
  const dataBytes = pcm.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  writeAscii(out, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(out, 8, 'WAVE');
  writeAscii(out, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, FORMAT_PCM, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(out, 36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i += 1) {
    // Scale by 2^15 so integer PCM round-trips exactly (a decoded sample of n/32768
    // comes back as n); 1.0 saturates to 32767 rather than wrapping.
    const value = clamp(pcm[i] ?? 0, -1, 1);
    view.setInt16(44 + i * 2, clamp(Math.round(value * 32768), -32768, 32767), true);
  }
  return out;
}

/** Copy decoded PCM into an AudioBuffer, deinterleaving one channel at a time. */
export function toAudioBuffer(context: AudioContext, audio: DecodedAudio): AudioBuffer {
  const { channels, sampleRate, pcm } = audio;
  const frames = Math.floor(pcm.length / channels);
  if (frames <= 0) {
    throw new AudioFormatError('decoded audio has no frames to play');
  }
  const buffer = context.createBuffer(channels, frames, sampleRate);
  for (let channel = 0; channel < channels; channel += 1) {
    const target = new Float32Array(frames);
    for (let frame = 0; frame < frames; frame += 1) {
      target[frame] = pcm[frame * channels + channel] ?? 0;
    }
    buffer.copyToChannel(target, channel);
  }
  return buffer;
}

// ---------------------------------------------------------------------------
// Container detection
// ---------------------------------------------------------------------------

function locatePayload(data: Uint8Array): WavPayload {
  if (data.length >= 4 && signatureAt(data, 0) === WAVC_SIGNATURE) {
    const wavc = readWavc(data);
    const riffAt = findRiff(data, wavc);
    if (riffAt !== null) {
      return { container: 'wavc', riffOffset: riffAt, wavc };
    }
    throw new AudioFormatError(
      `WAVC header at 0x0 (version ${JSON.stringify(wavc.version)}, ` +
        `${wavc.channels} channel(s), ${wavc.sampleRate} Hz) has neither an ACM stream nor a ` +
        `RIFF payload; looked at 0x${hex(WAVC_SHORT_HEADER)} and 0x${hex(wavc.headerSize)}`,
    );
  }

  if (data.length >= 4 && signatureAt(data, 0) === 'RIFX') {
    throw new AudioFormatError(
      'this is a big-endian RIFX file; only little-endian RIFF/WAVE is supported',
    );
  }
  if (data.length < 12) {
    throw new AudioFormatError(
      `file is ${data.length} bytes; a WAV needs at least a 12-byte RIFF header`,
    );
  }
  return { container: 'wav', riffOffset: 0, wavc: null };
}

function readWavc(data: Uint8Array) {
  if (data.length < 12) {
    throw new AudioFormatError(
      `WAVC header is truncated: ${data.length} bytes, need at least 12`,
    );
  }
  const version = asciiAt(data, 4, 4);
  const uncompressed = u32(data, 8);
  // The 28-byte header adds sizes, a pointer, and the original format fields.
  const hasClassic = data.length >= WAVC_CLASSIC_HEADER;
  const headerSize = hasClassic ? u32(data, 16) : 0;
  return {
    version,
    uncompressed,
    compressed: hasClassic ? u32(data, 12) : 0,
    channels: hasClassic ? u16(data, 20) : 0,
    bitsPerSample: hasClassic ? u16(data, 22) : 0,
    sampleRate: hasClassic ? u16(data, 24) : 0,
    headerSize: headerSize >= 12 && headerSize <= data.length ? headerSize : WAVC_CLASSIC_HEADER,
  };
}

function findAcm(data: Uint8Array, wavc: ReturnType<typeof readWavc>): number | null {
  for (const offset of [WAVC_CLASSIC_HEADER, WAVC_SHORT_HEADER, wavc.headerSize]) {
    if (offset + 14 <= data.length && u32(data, offset) === ACM_SIGNATURE) return offset;
  }
  return null;
}

function findRiff(data: Uint8Array, wavc: ReturnType<typeof readWavc>): number | null {
  for (const offset of [WAVC_SHORT_HEADER, WAVC_CLASSIC_HEADER, wavc.headerSize, 0]) {
    if (offset + 12 <= data.length && signatureAt(data, offset) === RIFF_SIGNATURE) return offset;
  }
  return null;
}

function readAcm(data: Uint8Array, offset: number) {
  if (offset + 14 > data.length) {
    throw new AudioFormatError(
      `ACM header is truncated: needs 14 bytes at 0x${hex(offset)}, file is ${data.length} bytes`,
    );
  }
  const samples = u32(data, offset + 4);
  const channels = u16(data, offset + 8);
  const sampleRate = u16(data, offset + 10);
  const attributes = u16(data, offset + 12);
  return { samples, channels, sampleRate, levels: attributes & 0xf, rows: attributes >> 4 };
}

function acmDescription(data: Uint8Array, offset: number): AudioDescription {
  const acm = readAcm(data, offset);
  const channels = acm.channels > 0 ? acm.channels : 1;
  return {
    container: 'acm',
    codec: 'interplay-acm',
    formatTag: null,
    channels,
    sampleRate: acm.sampleRate || null,
    bitsPerSample: 16,
    samples: Math.floor(acm.samples / channels),
    durationMs:
      acm.sampleRate > 0 ? Math.round((acm.samples / (channels * acm.sampleRate)) * 1000) : null,
    dataBytes: data.length - offset - 14,
  };
}

function inspectRiff(data: Uint8Array, riff: number): AudioDescription {
  const base: AudioDescription = {
    container: 'wav',
    codec: 'unknown',
    formatTag: null,
    channels: null,
    sampleRate: null,
    bitsPerSample: null,
    samples: null,
    durationMs: null,
    dataBytes: null,
  };
  if (signatureAt(data, riff) !== RIFF_SIGNATURE || signatureAt(data, riff + 8) !== WAVE_SIGNATURE) {
    return base;
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let chunks: Chunk[];
  try {
    chunks = readChunks(view, data, riff + 12);
  } catch {
    return base;
  }
  const fmtChunk = chunks.find((chunk) => chunk.id === 'fmt ');
  const dataChunk = chunks.find((chunk) => chunk.id === 'data');
  if (!fmtChunk) return base;
  let fmt: WavFmt;
  try {
    fmt = readFmt(view, fmtChunk);
  } catch {
    return base;
  }
  const codec: AudioDescription['codec'] =
    fmt.formatTag === FORMAT_PCM
      ? 'pcm'
      : fmt.formatTag === FORMAT_FLOAT
        ? 'float'
        : fmt.formatTag === FORMAT_IMA_ADPCM
          ? 'ima-adpcm'
          : fmt.formatTag === FORMAT_MS_ADPCM
            ? 'ms-adpcm'
            : 'unknown';
  const dataBytes = dataChunk?.size ?? null;
  let samples: number | null = null;
  if (dataBytes !== null) {
    if (codec === 'pcm' || codec === 'float') {
      const perSample = fmt.bitsPerSample / 8;
      if (perSample > 0) {
        samples = Math.floor(dataBytes / (perSample * fmt.channels));
      }
    } else if (codec === 'ima-adpcm' || codec === 'ms-adpcm') {
      const perBlock = fmt.samplesPerBlock ?? samplesPerBlockFor(fmt, codec);
      samples = Math.ceil(dataBytes / fmt.blockAlign) * perBlock;
    }
  }
  return {
    container: 'wav',
    codec,
    formatTag: fmt.formatTag,
    channels: fmt.channels,
    sampleRate: fmt.sampleRate,
    bitsPerSample: fmt.bitsPerSample,
    samples,
    durationMs:
      samples !== null && fmt.sampleRate > 0
        ? Math.round((samples / fmt.sampleRate) * 1000)
        : null,
    dataBytes,
  };
}

function samplesPerBlockFor(fmt: WavFmt, codec: 'ima-adpcm' | 'ms-adpcm'): number {
  if (codec === 'ima-adpcm') {
    return 1 + Math.floor(((fmt.blockAlign - 4 * fmt.channels) * 2) / fmt.channels);
  }
  return 2 + Math.floor(((fmt.blockAlign - 7 * fmt.channels) * 2) / fmt.channels);
}

// ---------------------------------------------------------------------------
// RIFF chunks
// ---------------------------------------------------------------------------

function readChunks(view: DataView, data: Uint8Array, start: number): Chunk[] {
  const chunks: Chunk[] = [];
  const end = view.byteLength;
  let at = start;
  while (at + 8 <= end) {
    const id = signatureAt(data, at);
    if (!/^[\x20-\x7e]{4}$/.test(id)) break;
    const declared = view.getUint32(at + 4, true);
    const dataOffset = at + 8;
    const available = end - dataOffset;
    // 0 and all-ones are the two spellings of "runs to the end of the file".
    const size = declared === 0 || declared === 0xffffffff ? available : Math.min(declared, available);
    chunks.push({ id, offset: at, size, dataOffset });
    // Chunks are word-aligned; a file that ends on an odd byte simply has no pad.
    const next = dataOffset + size + (size % 2);
    if (next <= at) break;
    at = next;
    if (declared === 0xffffffff) break;
  }
  return chunks;
}

function readFmt(view: DataView, chunk: Chunk): WavFmt {
  if (chunk.size < 16) {
    throw new AudioFormatError(
      `'fmt ' chunk at 0x${hex(chunk.offset)} is ${chunk.size} bytes; need at least 16`,
    );
  }
  const formatTag = view.getUint16(chunk.dataOffset, true);
  const channels = view.getUint16(chunk.dataOffset + 2, true);
  const sampleRate = view.getUint32(chunk.dataOffset + 4, true);
  const blockAlign = view.getUint16(chunk.dataOffset + 12, true);
  const bitsPerSample = view.getUint16(chunk.dataOffset + 14, true);
  if (channels < 1 || channels > 8) {
    throw new AudioFormatError(
      `'fmt ' at 0x${hex(chunk.offset)} declares ${channels} channels; 1..8 is supported`,
    );
  }
  if (sampleRate === 0) {
    throw new AudioFormatError(`'fmt ' at 0x${hex(chunk.offset)} declares a 0 Hz sample rate`);
  }
  if (blockAlign === 0) {
    throw new AudioFormatError(`'fmt ' at 0x${hex(chunk.offset)} declares a 0 block alignment`);
  }

  let samplesPerBlock: number | null = null;
  let coefficients = MS_COEFFICIENTS;
  if (formatTag === FORMAT_IMA_ADPCM || formatTag === FORMAT_MS_ADPCM) {
    if (chunk.size >= 20) {
      const declared = view.getUint16(chunk.dataOffset + 18, true);
      if (declared > 0) samplesPerBlock = declared;
    }
    if (formatTag === FORMAT_MS_ADPCM && chunk.size >= 22) {
      const count = view.getUint16(chunk.dataOffset + 20, true);
      const pairs: [number, number][] = [];
      for (let index = 0; index < count; index += 1) {
        const at = chunk.dataOffset + 22 + index * 4;
        if (at + 4 > chunk.dataOffset + chunk.size) break;
        pairs.push([view.getInt16(at, true), view.getInt16(at + 2, true)]);
      }
      if (pairs.length > 0) coefficients = pairs;
    }
  }

  // A 4-bit codec packs one byte into two samples per channel; a 2 in bitsPerSample is
  // legal but many writers put 0. Only the block alignment matters for reading.
  if ((formatTag === FORMAT_IMA_ADPCM || formatTag === FORMAT_MS_ADPCM) && blockAlign < 4 * channels) {
    throw new AudioFormatError(
      `'fmt ' at 0x${hex(chunk.offset)} declares blockAlign ${blockAlign} for ${channels} ` +
        `channel(s); an ADPCM block needs at least ${4 * channels} header bytes`,
    );
  }
  return {
    formatTag,
    channels,
    sampleRate,
    blockAlign,
    bitsPerSample,
    samplesPerBlock,
    coefficients,
    offset: chunk.offset,
  };
}

// ---------------------------------------------------------------------------
// Linear PCM
// ---------------------------------------------------------------------------

function decodeLinear(
  view: DataView,
  fmt: WavFmt,
  chunk: Chunk,
  dataBytes: number,
  container: 'wav' | 'wavc',
): DecodedAudio {
  const isFloat = fmt.formatTag === FORMAT_FLOAT;
  if (isFloat && fmt.bitsPerSample !== 32) {
    throw new AudioFormatError(
      `IEEE float with ${fmt.bitsPerSample}-bit samples is not supported at fmt chunk ` +
        `0x${hex(fmt.offset)}; only 32-bit float is`,
    );
  }
  if (!isFloat && ![8, 16, 24, 32].includes(fmt.bitsPerSample)) {
    throw new AudioFormatError(
      `PCM with ${fmt.bitsPerSample}-bit samples at fmt chunk 0x${hex(fmt.offset)} is not ` +
        `supported; 8, 16, 24 and 32 are`,
    );
  }

  const bytesPerSample = fmt.bitsPerSample / 8;
  const frameBytes = bytesPerSample * fmt.channels;
  const frames = Math.floor(dataBytes / frameBytes);
  if (frames === 0) {
    throw new AudioFormatError(
      `'data' chunk at 0x${hex(chunk.dataOffset)} holds ${dataBytes} bytes, fewer than one ` +
        `${frameBytes}-byte frame`,
    );
  }
  const samples = frames * fmt.channels;
  const pcm = new Float32Array(samples);
  const start = chunk.dataOffset;
  const scale = isFloat ? 1 : fmt.bitsPerSample === 8 ? 1 / 128 : 1 / 32768;

  for (let index = 0; index < samples; index += 1) {
    const at = start + index * bytesPerSample;
    let value: number;
    if (isFloat) {
      value = view.getFloat32(at, true);
    } else if (fmt.bitsPerSample === 8) {
      value = view.getUint8(at) - 128;
    } else if (fmt.bitsPerSample === 16) {
      value = view.getInt16(at, true);
    } else if (fmt.bitsPerSample === 24) {
      const raw = view.getUint8(at) | (view.getUint8(at + 1) << 8) | (view.getUint8(at + 2) << 16);
      value = raw & 0x800000 ? raw - 0x1000000 : raw;
      pcm[index] = clamp(value / 8388608, -1, 1);
      continue;
    } else {
      value = view.getInt32(at, true);
      pcm[index] = clamp(value / 2147483648, -1, 1);
      continue;
    }
    pcm[index] = clamp(value * scale, -1, 1);
  }

  return {
    info: {
      container,
      format: isFloat ? 'float' : 'pcm',
      formatTag: fmt.formatTag,
      channels: fmt.channels,
      sampleRate: fmt.sampleRate,
      bitsPerSample: fmt.bitsPerSample,
      blockAlign: fmt.blockAlign,
      samples: frames,
      durationMs: Math.round((frames / fmt.sampleRate) * 1000),
      dataBytes,
      compressed: false,
    },
    sampleRate: fmt.sampleRate,
    channels: fmt.channels,
    pcm,
  };
}

// ---------------------------------------------------------------------------
// IMA / DVI ADPCM
// ---------------------------------------------------------------------------

function decodeIma(
  view: DataView,
  fmt: WavFmt,
  dataBytes: number,
  dataStart: number,
  container: 'wav' | 'wavc',
): DecodedAudio {
  const channels = fmt.channels;
  const blockAlign = fmt.blockAlign;
  const headerBytes = 4 * channels;
  const groupBytes = 4 * channels;
  if (blockAlign <= headerBytes) {
    throw new AudioFormatError(
      `IMA ADPCM blockAlign ${blockAlign} leaves no nibble data after the ${headerBytes}-byte ` +
        `per-channel header (fmt chunk 0x${hex(fmt.offset)})`,
    );
  }
  const perBlock =
    fmt.samplesPerBlock ??
    1 + Math.floor(((blockAlign - headerBytes) * 2) / channels);
  if (perBlock < 2) {
    throw new AudioFormatError(
      `IMA ADPCM block at 0x${hex(dataStart)} yields ${perBlock} sample(s) per block`,
    );
  }

  const blocks = Math.ceil(dataBytes / blockAlign);
  const capacity = blocks * perBlock * channels;
  const pcm = new Float32Array(capacity);
  let written = 0;

  for (let block = 0; block < blocks; block += 1) {
    const blockStart = dataStart + block * blockAlign;
    const blockEnd = Math.min(blockStart + blockAlign, dataStart + dataBytes);
    const available = blockEnd - blockStart;
    if (available < headerBytes) break;

    const predictors = new Int32Array(channels);
    const indexes = new Int32Array(channels);
    for (let channel = 0; channel < channels; channel += 1) {
      predictors[channel] = view.getInt16(blockStart + channel * 4, true);
      indexes[channel] = clamp(view.getUint8(blockStart + channel * 4 + 2), 0, 88);
      pcm[written] = clamp(predictors[channel] / 32768, -1, 1);
      written += 1;
    }

    // One 4-byte group per channel holds 8 nibbles (low before high in each byte), so a
    // group yields 8 frames; every frame carries one sample from each channel.
    let produced = 1;
    let at = blockStart + headerBytes;
    const limit = blockEnd;
    while (produced < perBlock && at + groupBytes <= limit) {
      for (let nibbleIndex = 0; nibbleIndex < 8 && produced < perBlock; nibbleIndex += 1) {
        for (let channel = 0; channel < channels; channel += 1) {
          const packed = view.getUint8(at + channel * 4 + (nibbleIndex >> 1));
          const nibble = nibbleIndex % 2 === 0 ? packed & 0x0f : (packed >> 4) & 0x0f;
          const next = imaStep(predictors[channel], indexes[channel], nibble);
          predictors[channel] = next.sample;
          indexes[channel] = next.index;
          if (written < pcm.length) {
            pcm[written] = clamp(next.sample / 32768, -1, 1);
            written += 1;
          }
        }
        produced += 1;
      }
      at += groupBytes;
    }
  }

  if (written === 0) {
    throw new AudioFormatError(
      `IMA ADPCM at 0x${hex(dataStart)} produced no samples from ${dataBytes} bytes ` +
        `(blockAlign ${blockAlign})`,
    );
  }
  const samples = Math.floor(written / channels);
  return {
    info: {
      container,
      format: 'ima-adpcm',
      formatTag: fmt.formatTag,
      channels,
      sampleRate: fmt.sampleRate,
      bitsPerSample: fmt.bitsPerSample || 4,
      blockAlign,
      samples,
      durationMs: Math.round((samples / fmt.sampleRate) * 1000),
      dataBytes,
      compressed: true,
    },
    sampleRate: fmt.sampleRate,
    channels,
    pcm: pcm.subarray(0, samples * channels),
  };
}

function imaStep(predictor: number, index: number, nibble: number): { sample: number; index: number } {
  const step = IMA_STEPS[index] ?? 7;
  let diff = step >> 3;
  if (nibble & 1) diff += step >> 2;
  if (nibble & 2) diff += step >> 1;
  if (nibble & 4) diff += step;
  if (nibble & 8) diff = -diff;
  const sample = clamp(predictor + diff, -32768, 32767);
  const nextIndex = clamp(index + (IMA_INDEX_ADJUST[nibble] ?? 0), 0, 88);
  return { sample, index: nextIndex };
}

// ---------------------------------------------------------------------------
// Microsoft ADPCM
// ---------------------------------------------------------------------------

function decodeMs(
  view: DataView,
  fmt: WavFmt,
  dataBytes: number,
  dataStart: number,
  container: 'wav' | 'wavc',
): DecodedAudio {
  const channels = fmt.channels;
  if (channels > 2) {
    throw new AudioFormatError(
      `MS ADPCM with ${channels} channels is not supported; mono and stereo are`,
    );
  }
  const blockAlign = fmt.blockAlign;
  const headerBytes = 7 * channels;
  if (blockAlign <= headerBytes) {
    throw new AudioFormatError(
      `MS ADPCM blockAlign ${blockAlign} leaves no nibble data after the ${headerBytes}-byte ` +
        `per-channel header (fmt chunk 0x${hex(fmt.offset)})`,
    );
  }
  const perBlock =
    fmt.samplesPerBlock ?? 2 + Math.floor(((blockAlign - headerBytes) * 2) / channels);
  if (perBlock < 2) {
    throw new AudioFormatError(
      `MS ADPCM block at 0x${hex(dataStart)} yields ${perBlock} sample(s) per block`,
    );
  }

  const blocks = Math.ceil(dataBytes / blockAlign);
  const capacity = blocks * perBlock * channels;
  const pcm = new Float32Array(capacity);
  let written = 0;

  for (let block = 0; block < blocks; block += 1) {
    const blockStart = dataStart + block * blockAlign;
    const blockEnd = Math.min(blockStart + blockAlign, dataStart + dataBytes);
    const available = blockEnd - blockStart;
    if (available < headerBytes) break;

    const predictors = new Int32Array(channels);
    const deltas = new Int32Array(channels);
    const sample1 = new Int32Array(channels);
    const sample2 = new Int32Array(channels);
    for (let channel = 0; channel < channels; channel += 1) {
      predictors[channel] = view.getUint8(blockStart + channel);
    }
    for (let channel = 0; channel < channels; channel += 1) {
      deltas[channel] = Math.max(16, view.getInt16(blockStart + channels + channel * 2, true));
    }
    for (let channel = 0; channel < channels; channel += 1) {
      sample1[channel] = view.getInt16(blockStart + channels * 3 + channel * 2, true);
    }
    for (let channel = 0; channel < channels; channel += 1) {
      sample2[channel] = view.getInt16(blockStart + channels * 5 + channel * 2, true);
    }

    // The preamble's two samples are already PCM, sample 2 first.
    for (let channel = 0; channel < channels; channel += 1) {
      pcm[written++] = clamp(sample2[channel] / 32768, -1, 1);
    }
    for (let channel = 0; channel < channels; channel += 1) {
      pcm[written++] = clamp(sample1[channel] / 32768, -1, 1);
    }

    // Mono packs two successive frames in one byte (high nibble first). Stereo packs one
    // frame per byte: the high nibble is the left channel, the low nibble the right.
    let produced = 2;
    for (let at = blockStart + headerBytes; at < blockEnd && produced < perBlock; at += 1) {
      const packed = view.getUint8(at);
      const slots = channels === 1 ? [packed >> 4, packed & 0x0f] : [packed];
      for (let slot = 0; slot < slots.length && produced < perBlock; slot += 1) {
        const code = slots[slot];
        const channelsThisFrame = channels === 1 ? 1 : 2;
        for (let channel = 0; channel < channelsThisFrame; channel += 1) {
          const nibble = channels === 1 ? code : channel === 0 ? packed >> 4 : packed & 0x0f;
          const [coeff1, coeff2] = fmt.coefficients[predictors[channel]] ?? MS_COEFFICIENTS[0];
          const predicted = (sample1[channel] * coeff1 + sample2[channel] * coeff2) >> 8;
          const signed = nibble >= 8 ? nibble - 16 : nibble;
          const sample = clamp(predicted + signed * deltas[channel], -32768, 32767);
          sample2[channel] = sample1[channel];
          sample1[channel] = sample;
          deltas[channel] = Math.max(16, (MS_ADAPTATION[nibble] * deltas[channel]) >> 8);
          if (written < pcm.length) {
            pcm[written++] = clamp(sample / 32768, -1, 1);
          }
        }
        produced += 1;
      }
    }
  }

  if (written === 0) {
    throw new AudioFormatError(
      `MS ADPCM at 0x${hex(dataStart)} produced no samples from ${dataBytes} bytes ` +
        `(blockAlign ${blockAlign})`,
    );
  }
  const samples = Math.floor(written / channels);
  return {
    info: {
      container,
      format: 'ms-adpcm',
      formatTag: fmt.formatTag,
      channels,
      sampleRate: fmt.sampleRate,
      bitsPerSample: fmt.bitsPerSample || 4,
      blockAlign,
      samples,
      durationMs: Math.round((samples / fmt.sampleRate) * 1000),
      dataBytes,
      compressed: true,
    },
    sampleRate: fmt.sampleRate,
    channels,
    pcm: pcm.subarray(0, samples * channels),
  };
}

// ---------------------------------------------------------------------------
// Bytes
// ---------------------------------------------------------------------------

function toBytes(bytes: Uint8Array | ArrayBuffer): Uint8Array {
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  throw new AudioFormatError(`expected a Uint8Array or ArrayBuffer, got ${typeof bytes}`);
}

function u16(data: Uint8Array, offset: number): number {
  return data[offset] | ((data[offset + 1] ?? 0) << 8);
}

function u32(data: Uint8Array, offset: number): number {
  return (
    (data[offset] ?? 0) |
    ((data[offset + 1] ?? 0) << 8) |
    ((data[offset + 2] ?? 0) << 16) |
    ((data[offset + 3] ?? 0) << 24)
  ) >>> 0;
}

function signatureAt(data: Uint8Array, offset: number): string {
  return asciiAt(data, offset, 4);
}

function asciiAt(data: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let index = 0; index < length; index += 1) {
    out += String.fromCharCode(data[offset + index] ?? 0);
  }
  return out;
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    target[offset + index] = text.charCodeAt(index);
  }
}

function formatName(tag: number): string {
  switch (tag) {
    case FORMAT_PCM:
      return 'PCM';
    case FORMAT_MS_ADPCM:
      return 'MS ADPCM';
    case FORMAT_FLOAT:
      return 'IEEE float';
    case FORMAT_IMA_ADPCM:
      return 'IMA ADPCM';
    case 0x0055:
      return 'MPEG Layer 3';
    case 0x00ff:
      return 'A-law';
    case 0x0006:
      return 'A-law';
    case 0x0007:
      return 'mu-law';
    default:
      return 'unknown';
  }
}

function describeChunkIds(chunks: Chunk[]): string {
  if (chunks.length === 0) return 'no chunks at all';
  return chunks.map((chunk) => `'${chunk.id}'`).join(', ');
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function hex(value: number): string {
  return value.toString(16).toUpperCase();
}

function hex4(value: number): string {
  return value.toString(16).toUpperCase().padStart(4, '0');
}
