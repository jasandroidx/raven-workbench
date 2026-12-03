/**
 * Tests for enhanced BAM decoder with RLE and BAMC support
 */

// Polyfill ImageData for Node.js test environment
if (typeof globalThis.ImageData === 'undefined') {
  globalThis.ImageData = class ImageData {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  };
}

import { describe, it, expect } from 'vitest';
import {
  decodeBamEnhanced,
  decompressRLE,
  parseBamc,
  extractPalette,
  getFrameLookupTable,
  BamEnhanced,
  BamEnhancedError,
  BAM_SIGNATURE,
  VERSION_1,
} from '../../src/formats/bam-enhanced';

// Helper to create a simple test palette
function createTestPalette(): Uint8Array {
  const palette = new Uint8Array(256 * 3);

  // Color at index 0: RGB(0,255,0) - transparency color
  palette[0] = 0;     // R
  palette[1] = 255;   // G
  palette[2] = 0;     // B

  // Color at index 1: RGB(255,0,0) - red
  palette[3] = 255;   // R
  palette[4] = 0;     // G
  palette[5] = 0;     // B

  // Color at index 2: RGB(0,0,255) - blue
  palette[6] = 0;     // R
  palette[7] = 0;     // G
  palette[8] = 255;   // B

  // Color at index 3: RGB(255,255,255) - white
  palette[9] = 255;   // R
  palette[10] = 255;  // G
  palette[11] = 255;  // B

  // Fill rest with black
  for (let i = 4; i < 256; i += 1) {
    palette[i * 3] = 0;
    palette[i * 3 + 1] = 0;
    palette[i * 3 + 2] = 0;
  }

  return palette;
}

// Helper functions for writing integers
function writeUint16(buffer: Uint8Array, offset: number, value: number): void {
  buffer[offset] = value & 0xff;
  buffer[offset + 1] = (value >> 8) & 0xff;
}

function writeInt16(buffer: Uint8Array, offset: number, value: number): void {
  const unsigned = value >>> 0;
  buffer[offset] = unsigned & 0xff;
  buffer[offset + 1] = (unsigned >> 8) & 0xff;
}

function writeUint32(buffer: Uint8Array, offset: number, value: number): void {
  buffer[offset] = value & 0xff;
  buffer[offset + 1] = (value >> 8) & 0xff;
  buffer[offset + 2] = (value >> 16) & 0xff;
  buffer[offset + 3] = (value >> 24) & 0xff;
}

// Helper to create a minimal valid BAM V1 file with uncompressed frames
function createMinimalBamV1(
  frameCount: number = 1,
  framesData: Array<{ width: number; height: number; pixels: Uint8Array }> = []
): Uint8Array {
  const headerSize = 0x18;
  const frameEntrySize = 12;
  const paletteSize = 256 * 3;

  // If no frames provided, create one 2x2 frame
  if (framesData.length === 0) {
    framesData = [{ width: 2, height: 2, pixels: new Uint8Array([1, 2, 3, 0]) }];
  }

  const actualFrameCount = framesData.length;

  // Calculate offsets
  const frameTableOffset = headerSize;
  const paletteOffset = frameTableOffset + actualFrameCount * frameEntrySize;
  const lookupOffset = paletteOffset + paletteSize;

  // Create frame data chunks
  const frameDataChunks: Uint8Array[] = [];
  const frameDataOffsets: number[] = [];

  let currentOffset = lookupOffset + 2 * actualFrameCount; // Lookup table takes 2 bytes per entry

  for (const frame of framesData) {
    frameDataOffsets.push(currentOffset);
    frameDataChunks.push(frame.pixels);
    currentOffset += frame.pixels.length;
  }

  // Build the BAM file
  const totalSize = currentOffset;
  const bam = new Uint8Array(totalSize);

  // Write header
  const encoder = new TextEncoder();
  encoder.encodeInto(BAM_SIGNATURE, bam.subarray(0, 4));
  encoder.encodeInto(VERSION_1, bam.subarray(4, 8));

  // Frame count (uint16, little-endian)
  writeUint16(bam, 8, actualFrameCount);

  // Cycle count (byte) - 0 for now
  bam[10] = 0;

  // Compressed color index (byte) - index 0 is transparency
  bam[11] = 0;

  // Frame table offset (uint32, little-endian)
  writeUint32(bam, 0x0c, frameTableOffset);

  // Palette offset (uint32, little-endian)
  writeUint32(bam, 0x10, paletteOffset);

  // Lookup table offset (uint32, little-endian)
  writeUint32(bam, 0x14, lookupOffset);

  // Write frame entries
  for (let i = 0; i < actualFrameCount; i += 1) {
    const at = frameTableOffset + i * frameEntrySize;
    const frame = framesData[i];

    // Width (uint16)
    writeUint16(bam, at, frame.width);
    // Height (uint16)
    writeUint16(bam, at + 2, frame.height);
    // Center X (int16)
    writeInt16(bam, at + 4, frame.width / 2);
    // Center Y (int16)
    writeInt16(bam, at + 6, frame.height / 2);

    // Data offset (no compression flag for uncompressed)
    writeUint32(bam, at + 8, frameDataOffsets[i]);
  }

  // Write palette (256 colors × 3 bytes)
  const palette = createTestPalette();
  bam.set(palette, paletteOffset);

  // Write lookup table (entries pointing to frames in order)
  for (let i = 0; i < actualFrameCount; i += 1) {
    writeUint16(bam, lookupOffset + i * 2, i);
  }

  // Write frame data
  for (let i = 0; i < actualFrameCount; i += 1) {
    bam.set(framesData[i].pixels, frameDataOffsets[i]);
  }

  return bam;
}

describe('Enhanced BAM Decoder', () => {
  describe('decodeBamEnhanced', () => {
    it('should decode a minimal valid BAM V1 file', () => {
      const bamBytes = createMinimalBamV1(1);
      const result = decodeBamEnhanced(bamBytes);

      expect(result).not.toBeNull();
      expect(result!.signature).toBe(BAM_SIGNATURE);
      expect(result!.version).toBe(VERSION_1);
      expect(result!.frameCount).toBe(1);
      expect(result!.cycleCount).toBe(0);
      expect(result!.frames.length).toBe(1);
      expect(result!.palette).not.toBeNull();
      expect(result!.palette!.length).toBe(256 * 3);
    });

    it('should return null for invalid signature', () => {
      const invalidBytes = new Uint8Array(24);
      expect(decodeBamEnhanced(invalidBytes)).toBeNull();
    });

    it('should return null for invalid version', () => {
      const bytes = new Uint8Array(24);
      const encoder = new TextEncoder();
      encoder.encodeInto(BAM_SIGNATURE, bytes.subarray(0, 4));
      encoder.encodeInto('V2  ', bytes.subarray(4, 8));
      expect(decodeBamEnhanced(bytes)).toBeNull();
    });

    it('should return null for too small file', () => {
      const smallBytes = new Uint8Array(10);
      expect(decodeBamEnhanced(smallBytes)).toBeNull();
    });

    it('should extract correct frame dimensions', () => {
      const framesData = [
        { width: 32, height: 32, pixels: new Uint8Array(32 * 32) },
      ];
      const bamBytes = createMinimalBamV1(1, framesData);
      const result = decodeBamEnhanced(bamBytes)!;

      expect(result.frames[0].width).toBe(32);
      expect(result.frames[0].height).toBe(32);
      expect(result.frames[0].centerX).toBe(16);
      expect(result.frames[0].centerY).toBe(16);
      expect(result.frames[0].isCompressed).toBe(false);
    });

    it('should extract palette correctly', () => {
      const bamBytes = createMinimalBamV1(1);
      const result = decodeBamEnhanced(bamBytes)!;
      const palette = extractPalette(result);

      expect(palette).not.toBeNull();
      expect(palette!.length).toBe(256 * 3);

      // Check transparency color at index 0
      expect(palette![0]).toBe(0);     // R
      expect(palette![1]).toBe(255);   // G
      expect(palette![2]).toBe(0);     // B
    });

    it('should decode multiple frames', () => {
      const framesData = [
        { width: 16, height: 16, pixels: new Uint8Array(16 * 16) },
        { width: 16, height: 16, pixels: new Uint8Array(16 * 16) },
      ];
      const bamBytes = createMinimalBamV1(2, framesData);
      const result = decodeBamEnhanced(bamBytes)!;

      expect(result.frameCount).toBe(2);
      expect(result.frames.length).toBe(2);
      expect(result.frames[0].width).toBe(16);
      expect(result.frames[1].width).toBe(16);
    });

    it('should handle frame pixel data correctly', () => {
      // Create a frame with known pixel values
      const pixels = new Uint8Array([1, 2, 3, 0]); // 2x2 frame
      const framesData = [{ width: 2, height: 2, pixels }];
      const bamBytes = createMinimalBamV1(1, framesData);
      const result = decodeBamEnhanced(bamBytes)!;

      // Check that the pixel data was preserved
      expect(result.frames[0].data.length).toBe(4);
      expect(result.frames[0].data[0]).toBe(1);
      expect(result.frames[0].data[1]).toBe(2);
      expect(result.frames[0].data[2]).toBe(3);
      expect(result.frames[0].data[3]).toBe(0);
    });
  });

  describe('decompressRLE', () => {
    it('should decompress simple RLE data', () => {
      // Create RLE data: 4 pixels of color index 1
      // Format: [count, index, count, index, ... , 0]
      const rleData = new Uint8Array([4, 1, 0]); // count=4, index=1, end=0
      const palette = createTestPalette();
      const result = decompressRLE(rleData, 0, 2, 2, palette);

      expect(result.width).toBe(2);
      expect(result.height).toBe(2);
      expect(result.data.length).toBe(2 * 2 * 4); // 4 pixels × 4 bytes (RGBA)

      // Check first pixel (should be red: RGB(255,0,0))
      expect(result.data[0]).toBe(255); // R
      expect(result.data[1]).toBe(0);   // G
      expect(result.data[2]).toBe(0);   // B
      expect(result.data[3]).toBe(255); // A
    });

    it('should handle transparency color correctly', () => {
      // Create RLE data with transparency (index 0 = RGB(0,255,0))
      const rleData = new Uint8Array([2, 0, 2, 1, 0]); // 2 transparent, 2 red, end
      const palette = createTestPalette();
      const result = decompressRLE(rleData, 0, 2, 2, palette);

      // First pixel should be transparent
      expect(result.data[3]).toBe(0); // A = 0

      // Third pixel should be opaque red
      expect(result.data[12]).toBe(255); // R
      expect(result.data[13]).toBe(0);   // G
      expect(result.data[14]).toBe(0);   // B
      expect(result.data[15]).toBe(255); // A
    });

    it('should decompress varied RLE sequences', () => {
      // RLE: 3 pixels of index 2 (blue), 1 pixel of index 3 (white), end
      const rleData = new Uint8Array([3, 2, 1, 3, 0]);
      const palette = createTestPalette();
      const result = decompressRLE(rleData, 0, 2, 2, palette);

      // First 3 pixels should be blue
      expect(result.data[2]).toBe(255); // B of first pixel
      expect(result.data[6]).toBe(255); // B of second pixel
      expect(result.data[10]).toBe(255); // B of third pixel

      // Fourth pixel should be white
      expect(result.data[12]).toBe(255); // R
      expect(result.data[13]).toBe(255); // G
      expect(result.data[14]).toBe(255); // B
    });

    it('should handle RLE data that ends early', () => {
      // Only 2 pixels defined, rest should be transparent
      const rleData = new Uint8Array([2, 1, 0]);
      const palette = createTestPalette();
      const result = decompressRLE(rleData, 0, 2, 2, palette);

      // First 2 pixels should be red
      expect(result.data[0]).toBe(255); // R
      expect(result.data[4]).toBe(255); // R

      // Remaining 2 pixels should be transparent
      expect(result.data[8 + 3]).toBe(0); // A of third pixel
      expect(result.data[12 + 3]).toBe(0); // A of fourth pixel
    });

    it('should handle empty RLE stream', () => {
      const rleData = new Uint8Array([0]); // Immediate end
      const palette = createTestPalette();
      const result = decompressRLE(rleData, 0, 2, 2, palette);

      // All pixels should be transparent
      for (let i = 0; i < 4; i += 1) {
        expect(result.data[i * 4 + 3]).toBe(0); // A = 0 for all pixels
      }
    });

    it('should decompress multiple RLE runs', () => {
      // Create RLE for a 4x4 frame (16 pixels)
      // Pattern: 4 red, 4 blue, 4 white, 4 transparent
      const rleData = new Uint8Array([
        4, 1,  // 4 red pixels
        4, 2,  // 4 blue pixels
        4, 3,  // 4 white pixels
        4, 0,  // 4 transparent pixels
        0,     // end
      ]);
      const palette = createTestPalette();
      const result = decompressRLE(rleData, 0, 4, 4, palette);

      expect(result.width).toBe(4);
      expect(result.height).toBe(4);
      expect(result.data.length).toBe(4 * 4 * 4);

      // Check first 4 pixels are red
      for (let i = 0; i < 4; i += 1) {
        expect(result.data[i * 4]).toBe(255); // R
        expect(result.data[i * 4 + 1]).toBe(0); // G
        expect(result.data[i * 4 + 2]).toBe(0); // B
        expect(result.data[i * 4 + 3]).toBe(255); // A
      }

      // Check next 4 pixels are blue
      for (let i = 4; i < 8; i += 1) {
        expect(result.data[i * 4]).toBe(0); // R
        expect(result.data[i * 4 + 1]).toBe(0); // G
        expect(result.data[i * 4 + 2]).toBe(255); // B
        expect(result.data[i * 4 + 3]).toBe(255); // A
      }
    });
  });

  describe('parseBamc', () => {
    it('should return null for invalid signature', async () => {
      const invalidBytes = new Uint8Array(20);
      const encoder = new TextEncoder();
      encoder.encodeInto('BAM ', invalidBytes.subarray(0, 4));
      const result = await parseBamc(invalidBytes);
      expect(result).toBeNull();
    });

    it('should return null for invalid version', async () => {
      const bytes = new Uint8Array(20);
      const encoder = new TextEncoder();
      encoder.encodeInto('BAMC', bytes.subarray(0, 4));
      encoder.encodeInto('V2  ', bytes.subarray(4, 8));
      const result = await parseBamc(bytes);
      expect(result).toBeNull();
    });

    it('should return null for too small file', async () => {
      const smallBytes = new Uint8Array(10);
      const result = await parseBamc(smallBytes);
      expect(result).toBeNull();
    });

    it('should return null when zlib decompression fails', async () => {
      // Create a valid BAMC header with invalid zlib data
      const bamcData = new Uint8Array(20);
      const encoder = new TextEncoder();
      encoder.encodeInto('BAMC', bamcData.subarray(0, 4));
      encoder.encodeInto('V1  ', bamcData.subarray(4, 8));
      writeUint32(bamcData, 8, 100); // Declared uncompressed size
      // Fill rest with invalid zlib data
      bamcData.fill(0xFF, 12);

      const result = await parseBamc(bamcData);
      // Should return null because decompression fails or produces invalid BAM
      expect(result).toBeNull();
    });
  });

  describe('extractPalette', () => {
    it('should extract palette from decoded BAM', () => {
      const bamBytes = createMinimalBamV1(1);
      const bam = decodeBamEnhanced(bamBytes);
      const palette = extractPalette(bam!);

      expect(palette).not.toBeNull();
      expect(palette!.length).toBe(256 * 3);
    });

    it('should return null for null BAM', () => {
      const palette = extractPalette(null);
      expect(palette).toBeNull();
    });

    it('should return null for BAM without palette', () => {
      const bam = {
        signature: 'BAM ',
        version: 'V1  ',
        frameCount: 1,
        cycleCount: 0,
        compressedColorIndex: 0,
        frameEntriesOffset: 0x18,
        paletteOffset: 0x3c,
        frameLookupTableOffset: 0x3c + 256 * 3,
        frames: [],
        cycles: [],
        palette: null as Uint8Array | null,
      } as BamEnhanced;

      const palette = extractPalette(bam);
      expect(palette).toBeNull();
    });
  });

  describe('getFrameLookupTable', () => {
    it('should return lookup table for BAM with cycles', () => {
      const bam = {
        signature: 'BAM ',
        version: 'V1  ',
        frameCount: 2,
        cycleCount: 1,
        compressedColorIndex: 0,
        frameEntriesOffset: 0x18,
        paletteOffset: 0x3c,
        frameLookupTableOffset: 0x3c + 256 * 3,
        frames: [
          { width: 16, height: 16, centerX: 8, centerY: 8, dataOffset: 0, isCompressed: false, data: new Uint8Array(256) },
          { width: 16, height: 16, centerX: 8, centerY: 8, dataOffset: 0, isCompressed: false, data: new Uint8Array(256) },
        ],
        cycles: [
          { frameIndices: [0, 1] },
        ],
        palette: createTestPalette(),
      } as BamEnhanced;

      const lookup = getFrameLookupTable(bam);
      expect(lookup).not.toBeNull();
      expect(lookup!.length).toBe(2);
      expect(lookup![0]).toBe(0);
      expect(lookup![1]).toBe(1);
    });

    it('should return null for BAM without cycles and no lookup table', () => {
      const bam = {
        signature: 'BAM ',
        version: 'V1  ',
        frameCount: 1,
        cycleCount: 0,
        compressedColorIndex: 0,
        frameEntriesOffset: 0x18,
        paletteOffset: 0x3c,
        frameLookupTableOffset: 0x3c + 256 * 3,
        frames: [],
        cycles: [],
        palette: createTestPalette(),
      } as BamEnhanced;

      const lookup = getFrameLookupTable(bam);
      // This should return null since we're not reading the actual lookup table
      expect(lookup).toBeNull();
    });

    it('should return null for null BAM', () => {
      const lookup = getFrameLookupTable(null);
      expect(lookup).toBeNull();
    });
  });

  describe('BamEnhancedError', () => {
    it('should create error with correct name', () => {
      const error = new BamEnhancedError('Test error');
      expect(error.name).toBe('BamEnhancedError');
      expect(error.message).toBe('Test error');
    });
  });
});
