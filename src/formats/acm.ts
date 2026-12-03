/**
 * Interplay ACM (`.acm`, and the `WAVC` wrapper the Infinity Engine shops as `.wav`).
 *
 * A clean-room TypeScript port of the algorithm documented by Marko Kreen's libacm
 * (ISC licence) and its FFmpeg port: a 14-byte header, 16-bit sample values split across
 * sub-bands, per-column bit-packed fillers, an integer "juggle" transform and a delay
 * line that carries state between blocks. No C is vendored; the tables and loop bounds
 * here are re-derived from the format description.
 *
 * The WAVC wrapper is 28 bytes (`WAVC`, `V1.0`, sizes, 28, channels, bits, rate, unused)
 * followed by a normal ACM stream. The wrapper's channel field is unreliable — the ACM
 * header is what decodes — so the header below always reads the payload's own values.
 */

const ACM_ID = 0x032897;
const WAVC_HEADER_BYTES = 28;
const MAX_HEADER_VALUES = 1 << 30;
const MIDBUF_ENTRIES = 0x10000;
const MIDBUF_OFFSET = 0x8000;

export class AcmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AcmError';
  }
}

export type AcmDescription = {
  /** 1 or 2: ACM stores at most stereo. */
  channels: number;
  sampleRate: number;
  /** Interleaved sample values, not frames. */
  totalValues: number;
  frames: number;
  /** Sub-band level: columns = 2 ** level. */
  level: number;
  rows: number;
  /** True when the bytes began with the 28-byte WAVC wrapper. */
  wrapped: boolean;
  headerBytes: number;
};

function u16(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}

function u24(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16);
}

/** True when the bytes carry an ACM stream, wrapped or not. */
export function looksLikeAcm(bytes: Uint8Array): boolean {
  if (u24(bytes, 0) === ACM_ID) return true;
  return (
    bytes.length > WAVC_HEADER_BYTES &&
    bytes[0] === 0x57 &&
    bytes[1] === 0x41 &&
    bytes[2] === 0x56 &&
    bytes[3] === 0x43 &&
    u24(bytes, WAVC_HEADER_BYTES) === ACM_ID
  );
}

/** Parse the ACM header (behind a WAVC wrapper when present). Null when it is not ACM. */
export function inspectAcm(bytes: Uint8Array): AcmDescription | null {
  if (!looksLikeAcm(bytes)) return null;
  const wrapped = u24(bytes, 0) !== ACM_ID;
  const headerBytes = wrapped ? WAVC_HEADER_BYTES : 0;
  if (bytes.length < headerBytes + 14) return null;
  if (u24(bytes, headerBytes) !== ACM_ID) return null;
  if (bytes[headerBytes + 3] !== 1) return null;
  const totalValues = u16(bytes, headerBytes + 4) + u16(bytes, headerBytes + 6) * 0x10000;
  const channels = u16(bytes, headerBytes + 8);
  const sampleRate = u16(bytes, headerBytes + 10);
  const attributes = u16(bytes, headerBytes + 12);
  const level = attributes & 0x0f;
  const rows = attributes >> 4;
  if (totalValues <= 0 || totalValues > MAX_HEADER_VALUES) return null;
  if (channels < 1 || channels > 2) return null;
  if (sampleRate < 4096) return null;
  if (level > 12 || rows === 0) return null;
  return {
    channels,
    sampleRate,
    totalValues,
    frames: Math.floor(totalValues / channels),
    level,
    rows,
    wrapped,
    headerBytes,
  };
}

/**
 * The bit reader ACM uses: bytes are consumed little-endian into a queue, and a code is
 * taken from the low bits. Reading past the end reports EOF instead of throwing, because
 * a truncated final block is common and the caller keeps the samples it already has.
 */
class BitReader {
  private readonly data: Uint8Array;
  private at: number;
  private buffer = 0;
  private available = 0;
  /** ffmpeg pads the last packet with zeros; a final short block decodes as silence. */
  private zeroPadding = 64;
  exhausted = false;

  constructor(data: Uint8Array, at: number) {
    this.data = data;
    this.at = at;
  }

  read(bits: number): number {
    while (this.available < bits) {
      if (this.at >= this.data.length) {
        if (this.zeroPadding > 0) {
          this.zeroPadding -= 1;
          this.available += 8;
          continue;
        }
        this.exhausted = true;
        return -1;
      }
      this.buffer += (this.data[this.at] ?? 0) * 2 ** this.available;
      this.available += 8;
      this.at += 1;
    }
    const divisor = 2 ** bits;
    const value = this.buffer % divisor;
    this.buffer = Math.floor(this.buffer / divisor);
    this.available -= bits;
    return value;
  }
}

const MAP_1BIT = [-1, 1];
const MAP_2BIT_NEAR = [-2, -1, 1, 2];
const MAP_2BIT_FAR = [-3, -2, 2, 3];
const MAP_3BIT = [-4, -3, -2, -1, 1, 2, 3, 4];

type Filler = (state: DecoderState, ind: number, col: number) => boolean;

class DecoderState {
  readonly cols: number;
  readonly rows: number;
  readonly level: number;
  readonly block: Int32Array;
  readonly midbuf: Int32Array;
  readonly wrap: Int32Array;
  readonly reader: BitReader;

  constructor(description: AcmDescription, reader: BitReader) {
    this.cols = 1 << description.level;
    this.rows = description.rows;
    this.level = description.level;
    this.block = new Int32Array(this.rows * this.cols);
    this.midbuf = new Int32Array(MIDBUF_ENTRIES);
    this.wrap = new Int32Array(Math.max(2, 2 * this.cols - 2));
    this.reader = reader;
  }

  /** set_pos: block[row * cols + col] = midbuf[index]. */
  set(row: number, col: number, index: number): void {
    this.block[(row << this.level) + col] = this.midbuf[MIDBUF_OFFSET + index] ?? 0;
  }
}

const zero: Filler = (state, _ind, col) => {
  for (let row = 0; row < state.rows; row += 1) state.set(row, col, 0);
  return true;
};

const bad: Filler = () => false;

const linear: Filler = (state, ind, col) => {
  const middle = 1 << (ind - 1);
  for (let row = 0; row < state.rows; row += 1) {
    const bits = state.reader.read(ind);
    if (bits < 0) return false;
    state.set(row, col, bits - middle);
  }
  return true;
};

const k13: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    let b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      row += 1;
      if (row >= state.rows) break;
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(1);
    if (b < 0) return false;
    state.set(row, col, MAP_1BIT[b] ?? 0);
  }
  return true;
};

const k12: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    let b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(1);
    if (b < 0) return false;
    state.set(row, col, MAP_1BIT[b] ?? 0);
  }
  return true;
};

const k24: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    let b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      row += 1;
      if (row >= state.rows) break;
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(2);
    if (b < 0) return false;
    state.set(row, col, MAP_2BIT_NEAR[b] ?? 0);
  }
  return true;
};

const k23: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    const b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      continue;
    }
    const rest = reader.read(2);
    if (rest < 0) return false;
    state.set(row, col, MAP_2BIT_NEAR[rest] ?? 0);
  }
  return true;
};

const k35: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    let b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      row += 1;
      if (row >= state.rows) break;
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      const sign = reader.read(1);
      if (sign < 0) return false;
      state.set(row, col, MAP_1BIT[sign] ?? 0);
      continue;
    }
    const far = reader.read(2);
    if (far < 0) return false;
    state.set(row, col, MAP_2BIT_FAR[far] ?? 0);
  }
  return true;
};

const k34: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    let b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      const sign = reader.read(1);
      if (sign < 0) return false;
      state.set(row, col, MAP_1BIT[sign] ?? 0);
      continue;
    }
    const far = reader.read(2);
    if (far < 0) return false;
    state.set(row, col, MAP_2BIT_FAR[far] ?? 0);
  }
  return true;
};

const k45: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    let b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      row += 1;
      if (row >= state.rows) break;
      state.set(row, col, 0);
      continue;
    }
    b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      continue;
    }
    const code = reader.read(3);
    if (code < 0) return false;
    state.set(row, col, MAP_3BIT[code] ?? 0);
  }
  return true;
};

const k44: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    const b = reader.read(1);
    if (b < 0) return false;
    if (b === 0) {
      state.set(row, col, 0);
      continue;
    }
    const code = reader.read(3);
    if (code < 0) return false;
    state.set(row, col, MAP_3BIT[code] ?? 0);
  }
  return true;
};

const t15: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    const code = reader.read(5);
    if (code < 0 || code >= 27) return false;
    const n1 = (code % 3) - 1;
    const rest = Math.floor(code / 3);
    const n2 = (rest % 3) - 1;
    const n3 = Math.floor(rest / 3) - 1;
    state.set(row, col, n1);
    row += 1;
    if (row >= state.rows) break;
    state.set(row, col, n2);
    row += 1;
    if (row >= state.rows) break;
    state.set(row, col, n3);
  }
  return true;
};

const t27: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    const code = reader.read(7);
    if (code < 0 || code >= 125) return false;
    const n1 = (code % 5) - 2;
    const rest = Math.floor(code / 5);
    const n2 = (rest % 5) - 2;
    const n3 = Math.floor(rest / 5) - 2;
    state.set(row, col, n1);
    row += 1;
    if (row >= state.rows) break;
    state.set(row, col, n2);
    row += 1;
    if (row >= state.rows) break;
    state.set(row, col, n3);
  }
  return true;
};

const t37: Filler = (state, _ind, col) => {
  const reader = state.reader;
  for (let row = 0; row < state.rows; row += 1) {
    const code = reader.read(7);
    if (code < 0 || code >= 121) return false;
    const n1 = (code % 11) - 5;
    const n2 = Math.floor(code / 11) - 5;
    state.set(row, col, n1);
    row += 1;
    if (row >= state.rows) break;
    state.set(row, col, n2);
  }
  return true;
};

const FILLERS: Filler[] = [
  zero, bad, bad, linear, linear, linear, linear, linear,
  linear, linear, linear, linear, linear, linear, linear, linear,
  linear, k13, k12, t15, k24, k23, t27, k35,
  k34, bad, k45, k44, bad, t37, bad, bad,
];

function juggle(wrap: Int32Array, wrapAt: number, block: Int32Array, blockAt: number, subLen: number, subCount: number): void {
  let wrapIndex = wrapAt;
  let blockStart = blockAt;
  for (let i = 0; i < subLen; i += 1) {
    let p = blockStart;
    let r0 = wrap[wrapIndex] ?? 0;
    let r1 = wrap[wrapIndex + 1] ?? 0;
    for (let j = 0; j < Math.floor(subCount / 2); j += 1) {
      const r2 = block[p] ?? 0;
      block[p] = (r1 * 2 + (r0 + r2)) | 0;
      p += subLen;
      const r3 = block[p] ?? 0;
      block[p] = (r2 * 2 - (r1 + r3)) | 0;
      p += subLen;
      r0 = r2;
      r1 = r3;
    }
    wrap[wrapIndex] = r0;
    wrap[wrapIndex + 1] = r1;
    wrapIndex += 2;
    blockStart += 1;
  }
}

function juggleBlock(state: DecoderState): void {
  if (state.level === 0) return;
  const stepSubcount = state.level > 9 ? 1 : (2048 >> state.level) - 2;
  let todo = state.rows;
  let blockAt = 0;
  for (;;) {
    let wrapAt = 0;
    let subCount = Math.min(stepSubcount, todo);
    let subLen = Math.floor(state.cols / 2);
    subCount *= 2;
    juggle(state.wrap, wrapAt, state.block, blockAt, subLen, subCount);
    wrapAt += subLen * 2;
    for (let i = 0; i < subCount; i += 1) {
      const at = blockAt + i * subLen;
      state.block[at] = (state.block[at] ?? 0) + 1;
    }
    while (subLen > 1) {
      subLen = Math.floor(subLen / 2);
      subCount *= 2;
      juggle(state.wrap, wrapAt, state.block, blockAt, subLen, subCount);
      wrapAt += subLen * 2;
    }
    if (todo <= stepSubcount) break;
    todo -= stepSubcount;
    blockAt += stepSubcount << state.level;
  }
}

/** Decode one block. False means the stream ended or a filler code was corrupt. */
function decodeBlock(state: DecoderState): boolean {
  const reader = state.reader;
  const pwr = reader.read(4);
  if (pwr < 0) return false;
  const val = reader.read(16);
  if (val < 0) return false;

  const count = 1 << pwr;
  let x = 0;
  for (let i = 0; i < count; i += 1) {
    state.midbuf[MIDBUF_OFFSET + i] = x;
    x += val;
  }
  x = -val;
  for (let i = 1; i <= count; i += 1) {
    state.midbuf[MIDBUF_OFFSET - i] = x;
    x -= val;
  }

  for (let col = 0; col < state.cols; col += 1) {
    const ind = reader.read(5);
    if (ind < 0) return false;
    const filler = FILLERS[ind];
    if (!filler || !filler(state, ind, col)) return false;
  }
  juggleBlock(state);
  return true;
}

export type AcmPcm = {
  description: AcmDescription;
  /** Signed 16-bit, interleaved. Length is description.totalValues unless truncated. */
  pcm: Int16Array;
  truncated: boolean;
};

/** Decode an ACM stream (raw or WAVC-wrapped) to signed 16-bit PCM. */
export function decodeAcm(bytes: Uint8Array): AcmPcm {
  const description = inspectAcm(bytes);
  if (!description) throw new AcmError('not an Interplay ACM stream');
  const reader = new BitReader(bytes, description.headerBytes + 14);
  const state = new DecoderState(description, reader);
  const pcm = new Int16Array(description.totalValues);
  const blockLength = state.block.length;
  let written = 0;

  while (written < pcm.length) {
    if (!decodeBlock(state)) break;
    const take = Math.min(blockLength, pcm.length - written);
    const shift = description.level;
    for (let i = 0; i < take; i += 1) {
      pcm[written + i] = ((state.block[i] ?? 0) >> shift) & 0xffff;
    }
    written += take;
  }

  const complete = written === pcm.length;
  return {
    description,
    pcm: complete ? pcm : pcm.subarray(0, written),
    truncated: !complete,
  };
}

/** Decoded ACM as normalised float samples, the shape the audio engine wants. */
export function decodeAcmFloat(bytes: Uint8Array): {
  channels: number;
  sampleRate: number;
  samples: Float32Array;
  frames: number;
  truncated: boolean;
} {
  const { description, pcm, truncated } = decodeAcm(bytes);
  const samples = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    const value = pcm[i] ?? 0;
    samples[i] = (value >= 0x8000 ? value - 0x10000 : value) / 0x8000;
  }
  return {
    channels: description.channels,
    sampleRate: description.sampleRate,
    samples,
    frames: Math.floor(pcm.length / description.channels),
    truncated,
  };
}
