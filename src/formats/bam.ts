/**
 * Clean-room Infinity Engine BAM v1 / BAMC decoding and encoding, in the browser.
 *
 * Written from the IESDP (`file_formats/ie_formats/bam_v1.htm`) and the Python reference in
 * `tools/ravenpack/ravenpack/bam.py`, which is the pipeline's own decoder. Keeping a second
 * implementation in the app is deliberate: the studio reads `.bam` files the user picks at
 * runtime, so it cannot wait for a build-host render step.
 *
 * Covered: `BAM ` + `V1  ` (24-byte header, 12-byte frame entries, 4-byte cycle entries,
 * 256 x BGRA palette, u16 lookup table, RLE frames and the uncompressed-frame flag),
 * `BAMC` (a zlib stream behind a 12-byte header), and `BAM ` + `V2  ` (32-bit counts, frame
 * entries that name a run of data blocks, and frames composited from external PVRZ texture
 * pages — see `pvrz.ts`). Encoding writes a plain `BAM V1` with palette-indexed RLE frames,
 * so an edited sprite leaves the app as a game-readable file whichever version came in.
 */
import { decodePvrz, PvrzError, type PvrzImage } from './pvrz';
import { inflateZlib } from './zlib';

export const BAM_SIGNATURE = 'BAM ';
export const BAMC_SIGNATURE = 'BAMC';
export const VERSION_1 = 'V1  ';
export const VERSION_2 = 'V2  ';

const HEADER_SIZE = 0x18;
const FRAME_ENTRY_SIZE = 12;
const CYCLE_ENTRY_SIZE = 4;
const PALETTE_ENTRIES = 256;
const PALETTE_ENTRY_SIZE = 4;
const PALETTE_SIZE = PALETTE_ENTRIES * PALETTE_ENTRY_SIZE;
const DATA_OFFSET_MASK = 0x7fff_ffff;
const UNCOMPRESSED_FLAG = 0x8000_0000;

/** A corrupt width/height must not allocate gigabytes. */
const MAX_PIXELS = 64 * 1024 * 1024;

export class BamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BamError';
  }
}

export type BamPaletteEntry = { r: number; g: number; b: number; a: number };

/** One frame: logical size, anchor, and palette indices (not RGBA). */
export type BamFrame = {
  index: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  compressed: boolean;
  /** v1: width * height palette indices; null for a v2 frame, which has no palette. */
  indexed: Uint8Array | null;
  /** v2: width * height RGBA composited from PVRZ pages; null for a v1 frame. */
  rgba: Uint8ClampedArray | null;
};

/** One cycle: an ordered list of frame indices, addressed through the lookup table. */
export type BamCycle = {
  index: number;
  firstLookupIndex: number;
  frames: number[];
};

export type Bam = {
  version: 'V1' | 'V2';
  /** True when the file arrived as BAMC and was inflated first. */
  sourceCompressed: boolean;
  frameCount: number;
  cycleCount: number;
  /** The v1 RLE/transparency index; a v2 frame carries alpha per pixel, so this is 0. */
  transparentIndex: number;
  palette: BamPaletteEntry[];
  frames: BamFrame[];
  cycles: BamCycle[];
  lookup: number[];
  /** Non-fatal observations; a length field that disagrees is reported, not hidden. */
  warnings: string[];
};

export type BamKind = 'bam-v1' | 'bamc' | 'bam-v2' | 'not-bam';

export type SniffedBam = {
  kind: BamKind;
  signature: string;
  version: string;
  bytes: number;
  frameCount: number | null;
  cycleCount: number | null;
};

function need(data: Uint8Array, offset: number, size: number, what: string): void {
  if (offset < 0 || size < 0 || offset + size > data.length) {
    throw new BamError(
      `${what} lies outside the file: needs ${size} bytes at 0x${offset.toString(16).toUpperCase()}, file is ${data.length} bytes`,
    );
  }
}

function ascii(data: Uint8Array, at: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += String.fromCharCode(data[at + i] ?? 0);
  return out;
}

function readU16(data: Uint8Array, at: number): number {
  return data[at] | (data[at + 1] << 8);
}

function readU32(data: Uint8Array, at: number): number {
  return (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;
}

function readI16(data: Uint8Array, at: number): number {
  const value = readU16(data, at);
  return value >= 0x8000 ? value - 0x10000 : value;
}

/** Identify a file without decoding it, so a viewer can label what it will not draw. */
export function inspectBam(bytes: Uint8Array): SniffedBam {
  const signature = bytes.length >= 4 ? ascii(bytes, 0, 4) : '';
  const version = bytes.length >= 8 ? ascii(bytes, 4, 4) : '';
  const base = { signature, version, bytes: bytes.length };
  if (signature === BAMC_SIGNATURE) {
    return { ...base, kind: version === VERSION_1 ? 'bamc' : 'not-bam', frameCount: null, cycleCount: null };
  }
  if (signature !== BAM_SIGNATURE) return { ...base, kind: 'not-bam', frameCount: null, cycleCount: null };
  if (version === VERSION_2) {
    // v2 counts are dwords, not the v1 word/byte pair.
    return {
      ...base,
      kind: 'bam-v2',
      frameCount: bytes.length >= 12 ? readU32(bytes, 8) : null,
      cycleCount: bytes.length >= 16 ? readU32(bytes, 12) : null,
    };
  }
  if (version !== VERSION_1) return { ...base, kind: 'not-bam', frameCount: null, cycleCount: null };
  if (bytes.length < HEADER_SIZE) return { ...base, kind: 'not-bam', frameCount: null, cycleCount: null };
  return {
    ...base,
    kind: 'bam-v1',
    frameCount: readU16(bytes, 8),
    cycleCount: bytes[10] ?? 0,
  };
}

export type DecodeOptions = {
  /** Supplies zlib inflation for BAMC. Without it a BAMC file is refused by name. */
  inflate?: (payload: Uint8Array) => Uint8Array;
  /**
   * Supplies the raw `.pvrz` file for one page number. A BAM v2 names its pages; it does not
   * carry their pixels. Returning a promise lets a caller read the file from disk.
   */
  pvrzPage?: (page: number) => Uint8Array | Promise<Uint8Array>;
};

export function decodeBam(bytes: Uint8Array, options: DecodeOptions = {}): Bam {
  const sniff = inspectBam(bytes);
  if (sniff.kind === 'bam-v2') {
    throw new BamError(
      'BAM v2 frames are cut from external PVRZ texture pages, which have to be inflated: decode this file with decodeBamAsync and supply its .pvrz pages.',
    );
  }
  if (sniff.kind === 'not-bam') {
    throw new BamError(
      `This is not a BAM this decoder can read: signature '${sniff.signature}', version '${sniff.version}', ${bytes.length} bytes.`,
    );
  }
  if (sniff.kind === 'bamc') return decodeBamc(bytes, options);
  return decodeBamV1(bytes, false, []);
}

/**
 * Decode a BAM v1, BAMC or BAM v2 file. BAMC is inflated with the platform's zlib; a BAM v2
 * needs `pvrzPage` to hand over the texture pages its frames are cut from.
 */
export async function decodeBamAsync(bytes: Uint8Array, options: DecodeOptions = {}): Promise<Bam> {
  const kind = inspectBam(bytes).kind;
  if (kind === 'bam-v2') return decodeBamV2(bytes, options);
  if (kind !== 'bamc') return decodeBam(bytes, options);
  const inflated = await (options.inflate ? options.inflate(bytes.subarray(12)) : inflateZlib(bytes.subarray(12)));
  return decodeBamc(bytes, { inflate: () => inflated });
}

function decodeBamc(bytes: Uint8Array, options: DecodeOptions): Bam {
  need(bytes, 0, 12, 'BAMC header');
  const declared = readU32(bytes, 8);
  let payload: Uint8Array;
  try {
    const inflate = options.inflate;
    if (!inflate) {
      throw new BamError(
        'This is a BAMC (zlib) file. Decode it with decodeBamAsync so the platform can inflate it.',
      );
    }
    payload = inflate(bytes.subarray(12));
  } catch (error) {
    if (error instanceof BamError) throw error;
    throw new BamError(
      `BAMC payload is not a valid zlib stream: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  // The stream may or may not include the BAM's 8-byte signature; writers differ.
  let body: Uint8Array;
  if (ascii(payload, 0, 4) === BAM_SIGNATURE) body = payload;
  else if (payload.length >= 4 && ascii(payload, 0, 4) === VERSION_1) body = concat(signatureBytes(), payload);
  else body = concat(signatureBytes(), new TextEncoder().encode(VERSION_1), payload);

  const warnings: string[] = [];
  if (declared !== body.length && declared !== payload.length && declared !== body.length - 8) {
    warnings.push(
      `BAMC declares ${declared} uncompressed bytes; the zlib stream produced ${payload.length} (${body.length} as a BAM)`,
    );
  }
  return decodeBamV1(body, true, warnings);
}

function signatureBytes(): Uint8Array {
  return new TextEncoder().encode(BAM_SIGNATURE);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function decodeBamV1(data: Uint8Array, sourceCompressed: boolean, warnings: string[]): Bam {
  need(data, 0, HEADER_SIZE, 'BAM header');
  const frameCount = readU16(data, 8);
  const cycleCount = data[10] ?? 0;
  const transparentIndex = data[11] ?? 0;
  const frameTableOffset = readU32(data, 0x0c);
  const paletteOffset = readU32(data, 0x10);
  const lookupOffset = readU32(data, 0x14);

  if (frameCount === 0) throw new BamError('BAM declares 0 frames; there is nothing to render.');
  if (cycleCount === 0) warnings.push('BAM declares 0 cycles; frames are decodable but nothing plays.');

  need(data, frameTableOffset, frameCount * FRAME_ENTRY_SIZE, 'frame table');
  need(data, paletteOffset, PALETTE_SIZE, 'palette');
  need(data, lookupOffset, 0, 'frame lookup table');

  const palette = readPalette(data, paletteOffset);
  const frames = readFrames(data, frameTableOffset, frameCount, transparentIndex);
  const { cycles, lookup } = readCycles(data, frameTableOffset + frameCount * FRAME_ENTRY_SIZE, cycleCount, lookupOffset, frameCount);
  const finalLookup = cycles.length > 0 ? lookup : readLookup(data, lookupOffset, 0);

  return {
    version: 'V1',
    sourceCompressed,
    frameCount,
    cycleCount,
    transparentIndex,
    palette,
    frames,
    cycles,
    lookup: finalLookup,
    warnings,
  };
}

function readPalette(data: Uint8Array, offset: number): BamPaletteEntry[] {
  const entries: BamPaletteEntry[] = [];
  for (let index = 0; index < PALETTE_ENTRIES; index += 1) {
    const at = offset + index * PALETTE_ENTRY_SIZE;
    entries.push({ b: data[at] ?? 0, g: data[at + 1] ?? 0, r: data[at + 2] ?? 0, a: data[at + 3] ?? 0 });
  }
  return entries;
}

function readFrames(
  data: Uint8Array,
  tableOffset: number,
  frameCount: number,
  transparentIndex: number,
): BamFrame[] {
  const frames: BamFrame[] = [];
  for (let index = 0; index < frameCount; index += 1) {
    const at = tableOffset + index * FRAME_ENTRY_SIZE;
    need(data, at, FRAME_ENTRY_SIZE, `frame entry ${index}`);
    const width = readU16(data, at);
    const height = readU16(data, at + 2);
    const centerX = readI16(data, at + 4);
    const centerY = readI16(data, at + 6);
    const raw = readU32(data, at + 8);
    if (width === 0 || height === 0) {
      throw new BamError(`frame ${index} declares an empty ${width}x${height} canvas.`);
    }
    const pixels = width * height;
    if (pixels > MAX_PIXELS) {
      throw new BamError(
        `frame ${index} declares ${width}x${height} = ${pixels} pixels, above the ${MAX_PIXELS} sanity limit.`,
      );
    }
    const compressed = (raw & UNCOMPRESSED_FLAG) === 0;
    const dataOffset = raw & DATA_OFFSET_MASK;
    let indexed: Uint8Array;
    if (compressed) {
      need(data, dataOffset, 1, `frame ${index} data`);
      indexed = decodeRle(data, dataOffset, pixels, transparentIndex, index);
    } else {
      need(data, dataOffset, pixels, `frame ${index} pixels`);
      indexed = data.slice(dataOffset, dataOffset + pixels);
    }
    frames.push({ index, width, height, centerX, centerY, compressed, indexed, rgba: null });
  }
  return frames;
}

function readLookup(data: Uint8Array, offset: number, length: number): number[] {
  need(data, offset, length * 2, 'frame lookup table');
  const out: number[] = [];
  for (let index = 0; index < length; index += 1) out.push(readU16(data, offset + index * 2));
  return out;
}

function readCycles(
  data: Uint8Array,
  tableOffset: number,
  cycleCount: number,
  lookupOffset: number,
  frameCount: number,
): { cycles: BamCycle[]; lookup: number[] } {
  if (cycleCount === 0) return { cycles: [], lookup: [] };
  need(data, tableOffset, cycleCount * CYCLE_ENTRY_SIZE, 'cycle table');
  const available = Math.floor((data.length - lookupOffset) / 2);
  const spans: { count: number; first: number }[] = [];
  let needed = 0;
  for (let index = 0; index < cycleCount; index += 1) {
    const at = tableOffset + index * CYCLE_ENTRY_SIZE;
    const count = readU16(data, at);
    const first = readU16(data, at + 2);
    if (count === 0) throw new BamError(`cycle ${index} contains no frames.`);
    if (first + count > available) {
      throw new BamError(
        `cycle ${index} points at lookup entries ${first}..${first + count - 1}, but only ${available} fit between offset 0x${lookupOffset.toString(16).toUpperCase()} and the end of the file.`,
      );
    }
    spans.push({ count, first });
    needed = Math.max(needed, first + count);
  }
  const lookup = readLookup(data, lookupOffset, needed);
  const cycles: BamCycle[] = spans.map((span, index) => {
    const frames = lookup.slice(span.first, span.first + span.count);
    for (const entry of frames) {
      if (entry >= frameCount) {
        throw new BamError(`cycle ${index} uses frame ${entry}, but the file has ${frameCount} frames.`);
      }
    }
    return { index, firstLookupIndex: span.first, frames };
  });
  return { cycles, lookup };
}

function decodeRle(
  data: Uint8Array,
  offset: number,
  pixelCount: number,
  transparentIndex: number,
  frameIndex: number,
): Uint8Array {
  const out = new Uint8Array(pixelCount);
  let written = 0;
  let at = offset;
  while (written < pixelCount) {
    if (at >= data.length) {
      throw new BamError(`frame ${frameIndex}: RLE data ended after ${written} of ${pixelCount} pixels.`);
    }
    const value = data[at] ?? 0;
    at += 1;
    if (value !== transparentIndex) {
      out[written] = value;
      written += 1;
      continue;
    }
    if (at >= data.length) {
      throw new BamError(`frame ${frameIndex}: RLE transparent escape at 0x${(at - 1).toString(16).toUpperCase()} has no run length.`);
    }
    const run = (data[at] ?? 0) + 1;
    at += 1;
    if (written + run > pixelCount) {
      throw new BamError(
        `frame ${frameIndex}: transparent run of ${run} pixels overflows the ${pixelCount}-pixel frame (${written} already decoded).`,
      );
    }
    written += run; // `out` is already zero-filled with the transparent index.
  }
  return out;
}

/**
 * Palette-applied RGBA. The transparent index is alpha 0 and everything else alpha 255:
 * palette alpha is only meaningful for BGEE UI art, where 0x00 means opaque.
 */
export function frameRgba(bam: Bam, frameIndex: number): Uint8ClampedArray {
  const frame = bam.frames[frameIndex];
  if (!frame) throw new BamError(`frame ${frameIndex} does not exist; the file has ${bam.frames.length}.`);
  // A v2 frame was composited from PVRZ pages and is already RGBA. Copy it so an editor
  // cannot write back into the decoded file.
  if (frame.rgba) return new Uint8ClampedArray(frame.rgba);
  if (!frame.indexed) throw new BamError(`frame ${frameIndex} has neither palette indices nor RGBA pixels.`);
  const out = new Uint8ClampedArray(frame.width * frame.height * 4);
  const palette = bam.palette;
  for (let i = 0; i < frame.indexed.length; i += 1) {
    const value = frame.indexed[i] ?? 0;
    if (value === bam.transparentIndex) continue;
    const entry = palette[value];
    if (!entry) continue;
    const at = i * 4;
    out[at] = entry.r;
    out[at + 1] = entry.g;
    out[at + 2] = entry.b;
    out[at + 3] = 255;
  }
  return out;
}

export function imageDataFor(bam: Bam, frameIndex: number): ImageData {
  const frame = bam.frames[frameIndex];
  if (!frame) throw new BamError(`frame ${frameIndex} does not exist.`);
  const image = new ImageData(frame.width, frame.height);
  image.data.set(frameRgba(bam, frameIndex));
  return image;
}

export function paletteHex(entry: BamPaletteEntry): string {
  const hex = (value: number) => value.toString(16).padStart(2, '0');
  return `#${hex(entry.r)}${hex(entry.g)}${hex(entry.b)}`;
}

/** The palette's opaque colours, de-duplicated, for a paint swatch row. */
export function paletteColors(bam: Bam): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of bam.palette) {
    if (entry.r === 0 && entry.g === 0 && entry.b === 0) continue;
    const hex = paletteHex(entry);
    if (seen.has(hex)) continue;
    seen.add(hex);
    out.push(hex);
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// BAM v2 (EE): frames composited from PVRZ pages
// ---------------------------------------------------------------------------------------

const V2_HEADER_SIZE = 0x20;
const V2_FRAME_ENTRY_SIZE = 12;
const V2_CYCLE_ENTRY_SIZE = 4;
const V2_BLOCK_ENTRY_SIZE = 28;
const MAX_V2_FRAMES = 0xffff;

/** One rectangle a v2 frame takes from a PVRZ page, and where it lands on the frame. */
export type BamV2Block = {
  page: number;
  srcX: number;
  srcY: number;
  width: number;
  height: number;
  dstX: number;
  dstY: number;
};

/**
 * Decode `BAM ` + `V2  `: a 32-bit header, frame entries that name a run of data blocks, and
 * blocks that are rectangles of separately stored PVRZ pages. The pages arrive through
 * `pvrzPage`, because they are separate files on disk (`MOSxxxx.PVRZ`).
 */
async function decodeBamV2(data: Uint8Array, options: DecodeOptions): Promise<Bam> {
  need(data, 0, V2_HEADER_SIZE, 'BAM v2 header');
  const frameCount = readU32(data, 0x08);
  const cycleCount = readU32(data, 0x0c);
  const blockCount = readU32(data, 0x10);
  const frameOffset = readU32(data, 0x14);
  const cycleOffset = readU32(data, 0x18);
  const blockOffset = readU32(data, 0x1c);
  const warnings: string[] = [];

  if (frameCount === 0) throw new BamError('BAM v2 declares 0 frames; there is nothing to render.');
  if (frameCount > MAX_V2_FRAMES) {
    throw new BamError(`BAM v2 declares ${frameCount} frames, above the ${MAX_V2_FRAMES} this decoder allocates.`);
  }
  need(data, frameOffset, frameCount * V2_FRAME_ENTRY_SIZE, 'v2 frame table');
  need(data, blockOffset, blockCount * V2_BLOCK_ENTRY_SIZE, 'v2 data blocks');
  if (cycleCount > 0) {
    need(data, cycleOffset, cycleCount * V2_CYCLE_ENTRY_SIZE, 'v2 cycle table');
  } else {
    warnings.push('BAM declares 0 cycles; frames are decodable but nothing plays.');
  }

  const blocks: BamV2Block[] = [];
  for (let index = 0; index < blockCount; index += 1) {
    const at = blockOffset + index * V2_BLOCK_ENTRY_SIZE;
    blocks.push({
      page: readU32(data, at),
      srcX: readU32(data, at + 4),
      srcY: readU32(data, at + 8),
      width: readU32(data, at + 12),
      height: readU32(data, at + 16),
      dstX: readU32(data, at + 20),
      dstY: readU32(data, at + 24),
    });
  }

  const entries: { width: number; height: number; centerX: number; centerY: number; start: number; count: number }[] = [];
  for (let index = 0; index < frameCount; index += 1) {
    const at = frameOffset + index * V2_FRAME_ENTRY_SIZE;
    const width = readU16(data, at);
    const height = readU16(data, at + 2);
    const start = readU16(data, at + 8);
    const count = readU16(data, at + 10);
    if (width === 0 || height === 0) {
      throw new BamError(`frame ${index} declares an empty ${width}x${height} canvas.`);
    }
    if (width * height > MAX_PIXELS) {
      throw new BamError(
        `frame ${index} declares ${width}x${height} = ${width * height} pixels, above the ${MAX_PIXELS} sanity limit.`,
      );
    }
    if (start + count > blockCount) {
      throw new BamError(
        `frame ${index} takes data blocks ${start}..${start + count - 1}, but the file has ${blockCount}.`,
      );
    }
    entries.push({
      width,
      height,
      centerX: readI16(data, at + 4),
      centerY: readI16(data, at + 6),
      start,
      count,
    });
  }

  const pages = new Map<number, PvrzImage>();
  const needed: number[] = [];
  for (const block of blocks) {
    if (block.width === 0 || block.height === 0) continue;
    if (!needed.includes(block.page)) needed.push(block.page);
  }
  needed.sort((left, right) => left - right);
  if (needed.length > 0 && !options.pvrzPage) {
    throw new BamError(
      `this BAM v2's frames are cut from ${needed.length} PVRZ page(s) (${needed
        .map(pageFile)
        .join(', ')}), which the file does not contain: decode it with decodeBamAsync and supply those pages.`,
    );
  }
  for (const page of needed) {
    let image: PvrzImage;
    try {
      image = await decodePvrz(await options.pvrzPage!(page));
    } catch (error) {
      if (error instanceof PvrzError) {
        throw new BamError(`PVRZ page ${page} (${pageFile(page)}): ${error.message}`);
      }
      throw error;
    }
    pages.set(page, image);
  }

  const frames: BamFrame[] = entries.map((entry, index) => {
    const rgba = new Uint8ClampedArray(entry.width * entry.height * 4);
    for (const block of blocks.slice(entry.start, entry.start + entry.count)) {
      const page = pages.get(block.page);
      if (!page) continue;
      const copied = compositeBlock(rgba, entry.width, entry.height, page, block);
      if (copied === 0) {
        warnings.push(
          `frame ${index}: data block ${block.page}:${block.srcX},${block.srcY} ${block.width}x${block.height} lands outside the ${entry.width}x${entry.height} frame`,
        );
      }
    }
    return {
      index,
      width: entry.width,
      height: entry.height,
      centerX: entry.centerX,
      centerY: entry.centerY,
      compressed: false,
      indexed: null,
      rgba,
    };
  });

  const cycles: BamCycle[] = [];
  const lookup: number[] = [];
  for (let index = 0; index < cycleCount; index += 1) {
    const at = cycleOffset + index * V2_CYCLE_ENTRY_SIZE;
    const count = readU16(data, at);
    const start = readU16(data, at + 2);
    if (count === 0) throw new BamError(`cycle ${index} contains no frames.`);
    if (start + count > frameCount) {
      throw new BamError(
        `cycle ${index} uses frames ${start}..${start + count - 1}, but the file has ${frameCount}.`,
      );
    }
    const frameIndices: number[] = [];
    for (let entry = start; entry < start + count; entry += 1) frameIndices.push(entry);
    cycles.push({ index, firstLookupIndex: start, frames: frameIndices });
    lookup.push(...frameIndices);
  }

  return {
    version: 'V2',
    sourceCompressed: false,
    frameCount,
    cycleCount,
    transparentIndex: 0,
    palette: [],
    frames,
    cycles,
    lookup,
    warnings,
  };
}

/** The page's file name, as IESDP defines it: `MOSxxxx.PVRZ` with a zero-padded number. */
function pageFile(page: number): string {
  return `MOS${String(page).padStart(4, '0')}.PVRZ`;
}

/**
 * Copy one data block's rectangle from a page onto a frame, clipping at both edges. Returns
 * the number of pixels copied, so a block that lands entirely outside is reported.
 */
function compositeBlock(
  frame: Uint8ClampedArray,
  frameWidth: number,
  frameHeight: number,
  page: PvrzImage,
  block: BamV2Block,
): number {
  const width = Math.min(block.width, page.width - block.srcX, frameWidth - block.dstX);
  const height = Math.min(block.height, page.height - block.srcY, frameHeight - block.dstY);
  if (width <= 0 || height <= 0) return 0;
  for (let row = 0; row < height; row += 1) {
    const source = ((block.srcY + row) * page.width + block.srcX) * 4;
    const target = ((block.dstY + row) * frameWidth + block.dstX) * 4;
    frame.set(page.rgba.subarray(source, source + width * 4), target);
  }
  return width * height;
}

// ---------------------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------------------

export type BamSpecFrame = {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  /** width * height palette indices. */
  indexed: Uint8Array | Uint8ClampedArray;
  /** Defaults to true; RLE frames are smaller and are what the games ship. */
  compressed?: boolean;
};

export type BamSpec = {
  frames: BamSpecFrame[];
  /** Each cycle is a list of frame indices; a frame may appear in several cycles. */
  cycles: (number[] | { frames: number[] })[];
  palette: BamPaletteEntry[];
  transparentIndex: number;
};

/** Assemble a BAM v1 file from indexed frames. Offsets are computed, never hard-coded. */
export function encodeBam(spec: BamSpec): Uint8Array {
  const { frames, palette, transparentIndex } = spec;
  const cycles = spec.cycles.map((cycle) => (Array.isArray(cycle) ? cycle : cycle.frames));
  if (frames.length < 1 || frames.length > 0xffff) {
    throw new BamError(`a BAM v1 holds 1..65535 frames, got ${frames.length}.`);
  }
  if (cycles.length > 0xff) throw new BamError(`a BAM v1 holds at most 255 cycles, got ${cycles.length}.`);
  if (palette.length !== PALETTE_ENTRIES) {
    throw new BamError(`the palette must have ${PALETTE_ENTRIES} entries, got ${palette.length}.`);
  }
  if (!Number.isInteger(transparentIndex) || transparentIndex < 0 || transparentIndex > 0xff) {
    throw new BamError(`transparentIndex must be a byte, got ${transparentIndex}.`);
  }

  const lookup: number[] = [];
  const spans: { count: number; first: number }[] = [];
  for (const [index, cycle] of cycles.entries()) {
    if (cycle.length === 0) throw new BamError(`cycle ${index} is empty.`);
    const first = lookup.length;
    for (const frameIndex of cycle) {
      if (!Number.isInteger(frameIndex) || frameIndex < 0 || frameIndex >= frames.length) {
        throw new BamError(`cycle ${index} uses frame ${frameIndex}, only ${frames.length} exist.`);
      }
      lookup.push(frameIndex);
    }
    spans.push({ count: cycle.length, first });
  }

  const frameTableOffset = HEADER_SIZE;
  const cycleTableOffset = frameTableOffset + FRAME_ENTRY_SIZE * frames.length;
  const paletteOffset = cycleTableOffset + CYCLE_ENTRY_SIZE * cycles.length;
  const lookupOffset = paletteOffset + PALETTE_SIZE;
  const dataOffset = lookupOffset + 2 * lookup.length;

  const blobs: Uint8Array[] = [];
  const offsets: number[] = [];
  let cursor = dataOffset;
  for (const [index, frame] of frames.entries()) {
    if (!Number.isInteger(frame.width) || frame.width < 1 || frame.width > 0xffff) {
      throw new BamError(`frame ${index} width ${frame.width} does not fit a word.`);
    }
    if (!Number.isInteger(frame.height) || frame.height < 1 || frame.height > 0xffff) {
      throw new BamError(`frame ${index} height ${frame.height} does not fit a word.`);
    }
    if (frame.indexed.length !== frame.width * frame.height) {
      throw new BamError(
        `frame ${index} has ${frame.indexed.length} pixels for ${frame.width}x${frame.height}.`,
      );
    }
    const compressed = frame.compressed !== false;
    const blob = compressed ? encodeRle(frame.indexed, transparentIndex) : new Uint8Array(frame.indexed);
    offsets.push(cursor);
    blobs.push(blob);
    cursor += blob.length;
  }
  if (cursor > 0x7fff_ffff) throw new BamError('the encoded BAM exceeds the 31-bit data offset field.');

  const out = new Uint8Array(cursor);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode(BAM_SIGNATURE), 0);
  out.set(new TextEncoder().encode(VERSION_1), 4);
  view.setUint16(8, frames.length, true);
  out[10] = cycles.length & 0xff;
  out[11] = transparentIndex;
  view.setUint32(0x0c, frameTableOffset, true);
  view.setUint32(0x10, paletteOffset, true);
  view.setUint32(0x14, lookupOffset, true);

  for (const [index, frame] of frames.entries()) {
    const at = frameTableOffset + index * FRAME_ENTRY_SIZE;
    view.setUint16(at, frame.width, true);
    view.setUint16(at + 2, frame.height, true);
    view.setInt16(at + 4, frame.centerX, true);
    view.setInt16(at + 6, frame.centerY, true);
    const word = (offsets[index]! | (frame.compressed === false ? UNCOMPRESSED_FLAG : 0)) >>> 0;
    view.setUint32(at + 8, word, true);
  }

  for (const [index, span] of spans.entries()) {
    const at = cycleTableOffset + index * CYCLE_ENTRY_SIZE;
    view.setUint16(at, span.count, true);
    view.setUint16(at + 2, span.first, true);
  }

  for (const [index, entry] of palette.entries()) {
    const at = paletteOffset + index * PALETTE_ENTRY_SIZE;
    out[at] = entry.b;
    out[at + 1] = entry.g;
    out[at + 2] = entry.r;
    out[at + 3] = entry.a;
  }

  for (const [index, frameIndex] of lookup.entries()) {
    view.setUint16(lookupOffset + index * 2, frameIndex, true);
  }

  for (const [index, blob] of blobs.entries()) out.set(blob, offsets[index]!);
  return out;
}

function encodeRle(pixels: Uint8Array | Uint8ClampedArray, transparentIndex: number): Uint8Array {
  const out: number[] = [];
  let at = 0;
  while (at < pixels.length) {
    const value = pixels[at] ?? 0;
    if (value !== transparentIndex) {
      out.push(value);
      at += 1;
      continue;
    }
    let run = 1;
    while (at + run < pixels.length && pixels[at + run] === transparentIndex && run < 256) run += 1;
    out.push(transparentIndex, run - 1);
    at += run;
  }
  return Uint8Array.from(out);
}

/** A palette with 256 entries, the transparent index first, built from the given colours. */
export function paletteFromColors(colors: string[], transparentIndex = 0): BamPaletteEntry[] {
  const entries: BamPaletteEntry[] = Array.from({ length: PALETTE_ENTRIES }, () => ({ r: 0, g: 0, b: 0, a: 0 }));
  let slot = 0;
  const seen = new Set<number>();
  for (const color of colors) {
    const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
    if (!match) continue;
    const value = Number.parseInt(match[1]!, 16);
    if (seen.has(value)) continue;
    if (slot === transparentIndex) slot += 1;
    if (slot >= PALETTE_ENTRIES) break;
    seen.add(value);
    entries[slot] = {
      r: (value >> 16) & 0xff,
      g: (value >> 8) & 0xff,
      b: value & 0xff,
      a: 0,
    };
    slot += 1;
  }
  return entries;
}

/**
 * Map RGBA onto a palette. Fully transparent pixels become `transparentIndex`; everything
 * else takes the nearest palette entry by squared RGB distance, memoised per colour.
 */
export function indexFromRgba(
  rgba: Uint8ClampedArray,
  palette: BamPaletteEntry[],
  transparentIndex: number,
): Uint8Array {
  const memo = new Map<number, number>();
  const out = new Uint8Array(rgba.length / 4);
  for (let pixel = 0; pixel < out.length; pixel += 1) {
    const at = pixel * 4;
    if ((rgba[at + 3] ?? 0) < 128) {
      out[pixel] = transparentIndex;
      continue;
    }
    const key = ((rgba[at]! << 16) | (rgba[at + 1]! << 8) | rgba[at + 2]!) >>> 0;
    let best = memo.get(key);
    if (best === undefined) {
      let bestDistance = Number.POSITIVE_INFINITY;
      best = 0;
      for (let index = 0; index < palette.length; index += 1) {
        if (index === transparentIndex) continue;
        const entry = palette[index]!;
        const dr = entry.r - ((key >> 16) & 0xff);
        const dg = entry.g - ((key >> 8) & 0xff);
        const db = entry.b - (key & 0xff);
        const distance = dr * dr + dg * dg + db * db;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
          if (distance === 0) break;
        }
      }
      memo.set(key, best);
    }
    out[pixel] = best;
  }
  return out;
}
