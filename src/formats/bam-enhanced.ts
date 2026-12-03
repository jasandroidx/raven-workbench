/**
 * Enhanced BAM decoder with RLE and BAMC support.
 *
 * This module provides enhanced decoding capabilities for BAM V1 files,
 * including RLE decompression, palette extraction, frame lookup table parsing,
 * and BAMC (zlib-compressed BAM) support.
 *
 * Spec: IESDP BAM V1 Format (docs/IESDP-RESEARCH-UPDATE.md)
 */

import { inflateZlib } from './zlib';

// BAM signatures and version strings
export const BAM_SIGNATURE = 'BAM ';
export const BAMC_SIGNATURE = 'BAMC';
export const VERSION_1 = 'V1  ';

// Header offsets
const HEADER_SIZE = 0x18;
const FRAME_ENTRY_SIZE = 12;
const CYCLE_ENTRY_SIZE = 4;
const PALETTE_ENTRIES = 256;
const PALETTE_ENTRY_SIZE = 3; // RGB only (no alpha in enhanced version)
const PALETTE_SIZE = PALETTE_ENTRIES * PALETTE_ENTRY_SIZE;

// Frame data offset mask and compression flag
const DATA_OFFSET_MASK = 0x7fff_ffff;
const COMPRESSED_FLAG = 0x8000_0000;

// Transparency color: RGB(0,255,0) green
const TRANSPARENCY_RGB = { r: 0, g: 255, b: 0 };

// Maximum BAM dimensions
const MAX_WIDTH = 256;
const MAX_HEIGHT = 256;
const MAX_PIXELS = MAX_WIDTH * MAX_HEIGHT;

/**
 * Enhanced BAM decoder result structure
 */
export interface BamEnhanced {
  signature: string;        // 'BAM '
  version: string;          // 'V1 '
  frameCount: number;       // from header offset 0x0008
  cycleCount: number;       // from header offset 0x000a
  compressedColorIndex: number; // from header offset 0x000b
  frameEntriesOffset: number;   // from header offset 0x000c
  paletteOffset: number;        // from header offset 0x0010
  frameLookupTableOffset: number; // from header offset 0x0014
  frames: BamFrame[];
  cycles: BamCycle[];
  palette: Uint8Array | null;   // 256 colors × 3 bytes (RGB)
}

/**
 * Single BAM frame with decoded data
 */
export interface BamFrame {
  width: number;           // from frame entry offset 0x0000
  height: number;          // from frame entry offset 0x0002
  centerX: number;         // from frame entry offset 0x0004 (signed)
  centerY: number;         // from frame entry offset 0x0006 (signed)
  dataOffset: number;      // from frame entry offset 0x0008 (bits 0-30)
  isCompressed: boolean;   // from frame entry offset 0x0008 (bit 31)
  data: Uint8Array;        // raw or decompressed frame data
}

/**
 * BAM animation cycle
 */
export interface BamCycle {
  frameIndices: number[];  // indices into frame lookup table
}

/**
 * Error class for BAM decoding errors
 */
export class BamEnhancedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BamEnhancedError';
  }
}

/**
 * Helper function to validate buffer bounds
 */
function need(data: Uint8Array, offset: number, size: number, what: string): void {
  if (offset < 0 || size < 0 || offset + size > data.length) {
    throw new BamEnhancedError(
      `${what} lies outside the file: needs ${size} bytes at 0x${offset.toString(16).toUpperCase()}, file is ${data.length} bytes`
    );
  }
}

/**
 * Read a 16-bit unsigned integer (little-endian)
 */
function readU16(data: Uint8Array, at: number): number {
  return data[at] | (data[at + 1] << 8);
}

/**
 * Read a 32-bit unsigned integer (little-endian)
 */
function readU32(data: Uint8Array, at: number): number {
  return (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;
}

/**
 * Read a 16-bit signed integer (little-endian)
 */
function readI16(data: Uint8Array, at: number): number {
  const value = readU16(data, at);
  return value >= 0x8000 ? value - 0x10000 : value;
}

/**
 * Read ASCII string from buffer
 */
function ascii(data: Uint8Array, at: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(data[at + i] ?? 0);
  }
  return out;
}

/**
 * Decode a BAM V1 file with enhanced features
 */
export function decodeBamEnhanced(bytes: Uint8Array): BamEnhanced | null {
  try {
    // Check minimum size for header
    if (bytes.length < HEADER_SIZE) {
      return null;
    }

    // Check signature and version
    const signature = ascii(bytes, 0, 4);
    const version = ascii(bytes, 4, 4);

    if (signature !== BAM_SIGNATURE || version !== VERSION_1) {
      return null;
    }

    // Read header fields
    const frameCount = readU16(bytes, 8);
    const cycleCount = bytes[10] ?? 0;
    const compressedColorIndex = bytes[11] ?? 0;
    const frameEntriesOffset = readU32(bytes, 0x0c);
    const paletteOffset = readU32(bytes, 0x10);
    const frameLookupTableOffset = readU32(bytes, 0x14);

    // Validate frame count
    if (frameCount === 0) {
      throw new BamEnhancedError('BAM declares 0 frames; there is nothing to decode.');
    }

    // Validate offsets
    need(bytes, frameEntriesOffset, frameCount * FRAME_ENTRY_SIZE, 'frame table');
    need(bytes, paletteOffset, PALETTE_SIZE, 'palette');
    need(bytes, frameLookupTableOffset, 0, 'frame lookup table');

    // Read palette
    const palette = readPalette(bytes, paletteOffset);

    // Read frames
    const frames = readFrames(bytes, frameEntriesOffset, frameCount);

    // Read cycles and lookup table
    const { cycles } = readCyclesAndLookup(
      bytes,
      frameEntriesOffset + frameCount * FRAME_ENTRY_SIZE,
      cycleCount,
      frameLookupTableOffset,
      frameCount
    );

    return {
      signature,
      version,
      frameCount,
      cycleCount,
      compressedColorIndex,
      frameEntriesOffset,
      paletteOffset,
      frameLookupTableOffset,
      frames,
      cycles,
      palette,
    };
  } catch (error) {
    if (error instanceof BamEnhancedError) {
      throw error;
    }
    throw new BamEnhancedError(`Failed to decode BAM: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Read the 256-color palette from BAM file
 */
function readPalette(data: Uint8Array, offset: number): Uint8Array {
  const palette = new Uint8Array(PALETTE_SIZE);
  for (let i = 0; i < PALETTE_ENTRIES; i += 1) {
    const at = offset + i * PALETTE_ENTRY_SIZE;
    palette[i * 3] = data[at] ?? 0;     // R
    palette[i * 3 + 1] = data[at + 1] ?? 0; // G
    palette[i * 3 + 2] = data[at + 2] ?? 0; // B
  }
  return palette;
}

/**
 * Read and decode all frames from BAM file
 */
function readFrames(data: Uint8Array, tableOffset: number, frameCount: number): BamFrame[] {
  const frames: BamFrame[] = [];

  for (let index = 0; index < frameCount; index += 1) {
    const at = tableOffset + index * FRAME_ENTRY_SIZE;
    need(data, at, FRAME_ENTRY_SIZE, `frame entry ${index}`);

    const width = readU16(data, at);
    const height = readU16(data, at + 2);
    const centerX = readI16(data, at + 4);
    const centerY = readI16(data, at + 6);
    const raw = readU32(data, at + 8);

    // Validate dimensions
    if (width === 0 || height === 0) {
      throw new BamEnhancedError(`frame ${index} declares an empty ${width}x${height} canvas.`);
    }
    if (width > MAX_WIDTH || height > MAX_HEIGHT) {
      throw new BamEnhancedError(
        `frame ${index} exceeds maximum dimensions: ${width}x${height} (max ${MAX_WIDTH}x${MAX_HEIGHT})`
      );
    }

    const pixels = width * height;
    if (pixels > MAX_PIXELS) {
      throw new BamEnhancedError(
        `frame ${index} declares ${width}x${height} = ${pixels} pixels, above the ${MAX_PIXELS} sanity limit.`
      );
    }

    // Extract compression flag and data offset
    const isCompressed = (raw & COMPRESSED_FLAG) !== 0;
    const dataOffset = raw & DATA_OFFSET_MASK;

    let frameData: Uint8Array;

    if (isCompressed) {
      // RLE compressed frame
      need(data, dataOffset, 1, `frame ${index} data`);
      frameData = decompressRleToIndices(data, dataOffset, width, height);
    } else {
      // Uncompressed frame
      need(data, dataOffset, pixels, `frame ${index} pixels`);
      frameData = data.slice(dataOffset, dataOffset + pixels);
    }

    frames.push({
      width,
      height,
      centerX,
      centerY,
      dataOffset,
      isCompressed,
      data: frameData,
    });
  }

  return frames;
}

/**
 * Read cycles and frame lookup table
 */
function readCyclesAndLookup(
  data: Uint8Array,
  tableOffset: number,
  cycleCount: number,
  lookupOffset: number,
  frameCount: number
): { cycles: BamCycle[]; lookup: number[] } {
  if (cycleCount === 0) {
    // No cycles, read lookup table directly
    return {
      cycles: [],
      lookup: readLookupTable(data, lookupOffset, 0),
    };
  }

  need(data, tableOffset, cycleCount * CYCLE_ENTRY_SIZE, 'cycle table');

  // Determine how many lookup entries we need
  const available = Math.floor((data.length - lookupOffset) / 2);
  const spans: { count: number; first: number }[] = [];
  let needed = 0;

  for (let index = 0; index < cycleCount; index += 1) {
    const at = tableOffset + index * CYCLE_ENTRY_SIZE;
    const count = readU16(data, at);
    const first = readU16(data, at + 2);

    if (count === 0) {
      throw new BamEnhancedError(`cycle ${index} contains no frames.`);
    }
    if (first + count > available) {
      throw new BamEnhancedError(
        `cycle ${index} points at lookup entries ${first}..${first + count - 1}, but only ${available} fit between offset 0x${lookupOffset.toString(16).toUpperCase()} and the end of the file.`
      );
    }

    spans.push({ count, first });
    needed = Math.max(needed, first + count);
  }

  // Read the lookup table
  const lookup = readLookupTable(data, lookupOffset, needed);

  // Build cycles
  const cycles: BamCycle[] = spans.map((span, index) => {
    const frameIndices = lookup.slice(span.first, span.first + span.count);

    // Validate frame indices
    for (const entry of frameIndices) {
      if (entry >= frameCount) {
        throw new BamEnhancedError(
          `cycle ${index} uses frame ${entry}, but the file has ${frameCount} frames.`
        );
      }
    }

    return { frameIndices };
  });

  return { cycles, lookup };
}

/**
 * Read frame lookup table (array of 16-bit frame indices)
 */
function readLookupTable(data: Uint8Array, offset: number, length: number): number[] {
  if (length === 0) {
    return [];
  }

  need(data, offset, length * 2, 'frame lookup table');

  const lookup: number[] = [];
  for (let index = 0; index < length; index += 1) {
    lookup.push(readU16(data, offset + index * 2));
  }

  return lookup;
}

/**
 * Decompress RLE-encoded frame data into ImageData
 *
 * RLE format: count byte followed by palette index byte, repeated until count=0
 * Transparency: RGB(0,255,0) becomes alpha=0
 */
export function decompressRLE(
  data: Uint8Array,
  offset: number,
  width: number,
  height: number,
  palette: Uint8Array
): ImageData {
  const pixelCount = width * height;
  const imageData = new ImageData(width, height);
  const pixels = imageData.data;

  let written = 0;
  let at = offset;

  while (written < pixelCount) {
    if (at >= data.length) {
      throw new BamEnhancedError(
        `RLE data ended after ${written} of ${pixelCount} pixels.`
      );
    }

    const count = data[at] ?? 0;
    at += 1;

    if (count === 0) {
      // End of RLE stream
      break;
    }

    if (at >= data.length) {
      throw new BamEnhancedError(
        `RLE count at 0x${(at - 1).toString(16).toUpperCase()} has no palette index.`
      );
    }

    const paletteIndex = data[at] ?? 0;
    at += 1;

    // Fill pixels
    for (let i = 0; i < count && written < pixelCount; i += 1) {
      const pixelPos = written * 4;

      // Check for transparency color (RGB(0,255,0))
      if (paletteIndex < palette.length / 3) {
        const r = palette[paletteIndex * 3];
        const g = palette[paletteIndex * 3 + 1];
        const b = palette[paletteIndex * 3 + 2];

        if (r === TRANSPARENCY_RGB.r && g === TRANSPARENCY_RGB.g && b === TRANSPARENCY_RGB.b) {
          // Transparent pixel
          pixels[pixelPos] = 0;
          pixels[pixelPos + 1] = 0;
          pixels[pixelPos + 2] = 0;
          pixels[pixelPos + 3] = 0;
        } else {
          // Opaque pixel with palette color
          pixels[pixelPos] = r;
          pixels[pixelPos + 1] = g;
          pixels[pixelPos + 2] = b;
          pixels[pixelPos + 3] = 255;
        }
      } else {
        // Invalid palette index, treat as transparent
        pixels[pixelPos] = 0;
        pixels[pixelPos + 1] = 0;
        pixels[pixelPos + 2] = 0;
        pixels[pixelPos + 3] = 0;
      }

      written += 1;
    }
  }

  // Fill remaining pixels with transparent black if RLE ended early
  while (written < pixelCount) {
    const pixelPos = written * 4;
    pixels[pixelPos] = 0;
    pixels[pixelPos + 1] = 0;
    pixels[pixelPos + 2] = 0;
    pixels[pixelPos + 3] = 0;
    written += 1;
  }

  return imageData;
}

/**
 * Decompress RLE-encoded frame data into raw palette indices
 * (used internally by decodeBamEnhanced)
 */
function decompressRleToIndices(
  data: Uint8Array,
  offset: number,
  width: number,
  height: number
): Uint8Array {
  const pixelCount = width * height;
  const indices = new Uint8Array(pixelCount);

  let written = 0;
  let at = offset;

  while (written < pixelCount) {
    if (at >= data.length) {
      throw new BamEnhancedError(
        `RLE data ended after ${written} of ${pixelCount} pixels.`
      );
    }

    const count = data[at] ?? 0;
    at += 1;

    if (count === 0) {
      // End of RLE stream
      break;
    }

    if (at >= data.length) {
      throw new BamEnhancedError(
        `RLE count at 0x${(at - 1).toString(16).toUpperCase()} has no palette index.`
      );
    }

    const paletteIndex = data[at] ?? 0;
    at += 1;

    // Fill indices
    for (let i = 0; i < count && written < pixelCount; i += 1) {
      indices[written] = paletteIndex;
      written += 1;
    }
  }

  // Fill remaining with 0 if RLE ended early
  while (written < pixelCount) {
    indices[written] = 0;
    written += 1;
  }

  return indices;
}

/**
 * Parse BAMC (zlib-compressed BAM) file
 *
 * BAMC format:
 * - 4 bytes: 'BAMC' signature
 * - 4 bytes: 'V1  ' version
 * - 4 bytes: uncompressed size (little-endian)
 * - Remaining: zlib-compressed BAM data
 *
 * TODO: Implement proper BAMC decompression with error handling.
 * Currently returns null on any failure. In production, this should:
 * - Provide better error messages for corrupted BAMC files
 * - Handle edge cases in zlib decompression
 * - Validate the decompressed BAM structure more thoroughly
 */
export async function parseBamc(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    // Check minimum size for BAMC header
    if (bytes.length < 12) {
      return null;
    }

    // Check signature and version
    const signature = ascii(bytes, 0, 4);
    const version = ascii(bytes, 4, 4);

    if (signature !== BAMC_SIGNATURE || version !== VERSION_1) {
      return null;
    }

    // Decompress zlib payload
    const compressedData = bytes.slice(12);

    let decompressed: Uint8Array;
    try {
      decompressed = await inflateZlib(compressedData);
    } catch (error) {
      // Return null on decompression failure (don't throw)
      return null;
    }

    // Handle the BAM signature in the decompressed data
    // The decompressed data may or may not include the 'BAM ' signature
    let bamData: Uint8Array;

    if (decompressed.length >= 4 && ascii(decompressed, 0, 4) === BAM_SIGNATURE) {
      // Already has BAM signature
      bamData = decompressed;
    } else if (decompressed.length >= 4 && ascii(decompressed, 0, 4) === VERSION_1) {
      // Has version but no signature, prepend signature
      const signatureBytes = new TextEncoder().encode(BAM_SIGNATURE);
      bamData = concatUint8Arrays(signatureBytes, decompressed);
    } else {
      // Prepend both signature and version
      const signatureBytes = new TextEncoder().encode(BAM_SIGNATURE);
      const versionBytes = new TextEncoder().encode(VERSION_1);
      bamData = concatUint8Arrays(concatUint8Arrays(signatureBytes, versionBytes), decompressed);
    }

    // Verify the result looks like a BAM file
    if (bamData.length < HEADER_SIZE || ascii(bamData, 0, 4) !== BAM_SIGNATURE) {
      return null;
    }

    return bamData;
  } catch (error) {
    // Return null on any unexpected error
    return null;
  }
}

/**
 * Extract palette from decoded BAM file
 */
export function extractPalette(bam: BamEnhanced): Uint8Array | null {
  if (!bam || !bam.palette) {
    return null;
  }
  return bam.palette;
}

/**
 * Get frame lookup table from decoded BAM file
 */
export function getFrameLookupTable(bam: BamEnhanced): number[] | null {
  if (!bam || bam.frames.length === 0) {
    return null;
  }

  // If cycles exist, the lookup table is implied by the cycles
  if (bam.cycles.length > 0) {
    const lookup: number[] = [];
    for (const cycle of bam.cycles) {
      lookup.push(...cycle.frameIndices);
    }
    return lookup.length > 0 ? lookup : null;
  }

  // Otherwise, we need to read the lookup table from the raw data
  // This is a simplified version - in practice, the lookup table would be
  // read during decoding
  return null;
}

/**
 * Helper function to concatenate Uint8Arrays
 */
function concatUint8Arrays(...arrays: Uint8Array[]): Uint8Array {
  let totalLength = 0;
  for (const arr of arrays) {
    totalLength += arr.length;
  }

  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }

  return result;
}
