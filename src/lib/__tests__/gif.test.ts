import { describe, expect, it } from 'vitest';
import { encodeGif, gifPaletteFromRgba, type GifFrame } from '../gif';

/**
 * A deliberately independent GIF reader for the tests: it parses the stream and decodes
 * LZW back to palette indices, so a bug shared by encoder and helper cannot hide here.
 */
type DecodedFrame = {
  delayCentiseconds: number;
  transparentIndex: number | null;
  /** Packed 0xRRGGBB, or null for a transparent pixel. */
  pixels: (number | null)[];
};

type DecodedGif = {
  width: number;
  height: number;
  loop: number | null;
  frames: DecodedFrame[];
};

function decodeGif(bytes: Uint8Array): DecodedGif {
  const text = (at: number, length: number) =>
    String.fromCharCode(...bytes.subarray(at, at + length));
  if (text(0, 6) !== 'GIF89a') throw new Error('missing GIF89a header');
  const u16 = (at: number) => bytes[at] | (bytes[at + 1] << 8);

  const width = u16(6);
  const height = u16(8);
  const packed = bytes[10];
  const tableBytes = 1 << ((packed & 0x07) + 1);
  const palette: number[] = [];
  let at = 13;
  for (let index = 0; index < tableBytes; index += 1) {
    palette.push((bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2]);
    at += 3;
  }

  const frames: DecodedFrame[] = [];
  let loop: number | null = null;
  let delay = 0;
  let transparentIndex: number | null = null;

  while (at < bytes.length) {
    const marker = bytes[at];
    at += 1;
    if (marker === 0x3b) break;

    if (marker === 0x21) {
      const label = bytes[at];
      at += 1;
      if (label === 0xf9) {
        const length = bytes[at];
        const flags = bytes[at + 1];
        delay = u16(at + 2);
        transparentIndex = flags & 0x01 ? bytes[at + 4] : null;
        // length byte + payload + the zero terminator block
        at += length + 2;
      } else if (label === 0xff) {
        const length = bytes[at];
        const name = text(at + 1, length);
        at += length + 1;
        const blocks = readBlocks(bytes, at);
        at = blocks.end;
        if (name.startsWith('NETSCAPE') && blocks.data[0] === 0x01) {
          loop = blocks.data[1] | (blocks.data[2] << 8);
        }
      } else {
        at = readBlocks(bytes, at).end;
      }
      continue;
    }

    if (marker === 0x2c) {
      const left = u16(at);
      const top = u16(at + 2);
      const frameWidth = u16(at + 4);
      const frameHeight = u16(at + 6);
      const imagePacked = bytes[at + 8];
      at += 9;
      if (imagePacked & 0x80) {
        // Local table: skip it; the encoder never writes one.
        at += 3 * (1 << ((imagePacked & 0x07) + 1));
      }
      const minCodeSize = bytes[at];
      at += 1;
      const blocks = readBlocks(bytes, at);
      at = blocks.end;
      const indices = lzwDecode(blocks.data, minCodeSize, frameWidth * frameHeight);
      const pixels: (number | null)[] = new Array(width * height).fill(null);
      for (let y = 0; y < frameHeight; y += 1) {
        for (let x = 0; x < frameWidth; x += 1) {
          const value = indices[y * frameWidth + x];
          pixels[(y + top) * width + (x + left)] =
            transparentIndex !== null && value === transparentIndex
              ? null
              : (palette[value] ?? null);
        }
      }
      frames.push({ delayCentiseconds: delay, transparentIndex, pixels });
      continue;
    }

    throw new Error(`unexpected block 0x${marker.toString(16)} at ${at - 1}`);
  }

  return { width, height, loop, frames };
}

function readBlocks(bytes: Uint8Array, start: number): { data: Uint8Array; end: number } {
  const chunks: number[] = [];
  let at = start;
  while (true) {
    const size = bytes[at];
    at += 1;
    if (size === 0) break;
    for (let index = 0; index < size; index += 1) chunks.push(bytes[at + index]);
    at += size;
  }
  return { data: Uint8Array.from(chunks), end: at };
}

function lzwDecode(data: Uint8Array, minCodeSize: number, pixelCount: number): number[] {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let table: number[][] = [];
  const reset = () => {
    table = [];
    for (let index = 0; index < clearCode; index += 1) table.push([index]);
    table.push([]); // clear code has no expansion
    table.push([]); // end code
  };
  reset();

  let bit = 0;
  const read = (size: number): number => {
    let code = 0;
    for (let index = 0; index < size; index += 1) {
      const byte = data[bit >> 3];
      const value = (byte >> (bit & 7)) & 1;
      code |= value << index;
      bit += 1;
    }
    return code;
  };

  let codeSize = minCodeSize + 1;
  let previous: number[] | null = null;
  const out: number[] = [];

  while (out.length < pixelCount) {
    const code = read(codeSize);
    if (code === clearCode) {
      reset();
      codeSize = minCodeSize + 1;
      previous = null;
      continue;
    }
    if (code === endCode) break;

    let entry: number[];
    if (code < table.length) {
      entry = table[code];
    } else if (previous) {
      entry = [...previous, previous[0]];
    } else {
      throw new Error('first code after clear is not in the table');
    }
    for (const value of entry) out.push(value);
    if (previous) {
      table.push([...previous, entry[0]]);
      if (table.length === 1 << codeSize && codeSize < 12) codeSize += 1;
    }
    previous = entry;
  }

  if (out.length < pixelCount) throw new Error(`LZW ended after ${out.length} pixels`);
  return out.slice(0, pixelCount);
}

function frame(rgba: number[], width: number, height: number, delayMs = 100): GifFrame {
  return { rgba: Uint8ClampedArray.from(rgba), width, height, delayMs };
}

function solid(width: number, height: number, rgba: [number, number, number, number]): GifFrame {
  const data: number[] = [];
  for (let index = 0; index < width * height; index += 1) data.push(...rgba);
  return frame(data, width, height);
}

describe('encodeGif', () => {
  it('round-trips a single opaque pixel', () => {
    const decoded = decodeGif(encodeGif([solid(1, 1, [255, 0, 0, 255])]));
    expect(decoded.width).toBe(1);
    expect(decoded.height).toBe(1);
    expect(decoded.frames).toHaveLength(1);
    expect(decoded.frames[0].pixels).toEqual([0xff0000]);
    expect(decoded.frames[0].delayCentiseconds).toBe(10);
    expect(decoded.loop).toBe(0);
  });

  it('round-trips a two-colour checkerboard exactly', () => {
    const rgba: number[] = [];
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        rgba.push(...((x + y) % 2 === 0 ? [200, 40, 20, 255] : [10, 80, 200, 255]));
      }
    }
    const decoded = decodeGif(encodeGif([frame(rgba, 4, 4)]));
    const expected: number[] = [];
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) expected.push((x + y) % 2 === 0 ? 0xc82814 : 0x0a50c8);
    }
    expect(decoded.frames[0].pixels).toEqual(expected);
  });

  it('writes three frames with their own delays, a loop block and a transparent column', () => {
    const frames: GifFrame[] = [];
    for (let index = 0; index < 3; index += 1) {
      const rgba: number[] = [];
      for (let y = 0; y < 2; y += 1) {
        for (let x = 0; x < 4; x += 1) {
          if (x === 3) rgba.push(0, 0, 0, 0);
          else rgba.push(20 + index * 40, 60, 90, 255);
        }
      }
      frames.push(frame(rgba, 4, 2, [80, 40, 120][index]));
    }

    const decoded = decodeGif(encodeGif(frames, { transparentIndex: 5 }));
    expect(decoded.frames).toHaveLength(3);
    expect(decoded.frames.map((item) => item.delayCentiseconds)).toEqual([8, 4, 12]);
    expect(decoded.frames.every((item) => item.transparentIndex === 5)).toBe(true);
    expect(decoded.loop).toBe(0);

    for (const [index, decodedFrame] of decoded.frames.entries()) {
      for (let y = 0; y < 2; y += 1) {
        for (let x = 0; x < 4; x += 1) {
          const pixel = decodedFrame.pixels[y * 4 + x];
          if (x === 3) expect(pixel).toBeNull();
          else expect(pixel).toBe(((20 + index * 40) << 16) | (60 << 8) | 90);
        }
      }
    }
  });

  it('centres a smaller frame in the largest canvas', () => {
    const small = frame([255, 255, 255, 255], 1, 1, 100);
    const large = solid(3, 3, [0, 0, 0, 255]);
    const decoded = decodeGif(encodeGif([large, small]));
    expect(decoded.width).toBe(3);
    expect(decoded.height).toBe(3);
    // The small frame lands at index (1, 1); the padding around it is transparent, not the
    // previous frame showing through (disposal method 2 clears the canvas).
    expect(decoded.frames[1].pixels[4]).toBe(0xffffff);
    expect(decoded.frames[1].pixels[0]).toBeNull();
  });

  it('encodes more than 256 colours without losing the frame structure', () => {
    const rgba: number[] = [];
    for (let index = 0; index < 300; index += 1) {
      rgba.push(index & 0xff, (index * 3) & 0xff, (index * 7) & 0xff, 255);
    }
    const decoded = decodeGif(encodeGif([frame(rgba, 300, 1)]));
    expect(decoded.frames).toHaveLength(1);
    expect(decoded.frames[0].pixels).toHaveLength(300);
    // Nearest-colour quantisation, not an exact match, but the colour stays in the family.
    for (let index = 0; index < 300; index += 1) {
      const pixel = decoded.frames[0].pixels[index];
      expect(pixel).not.toBeNull();
      const red = ((pixel as number) >> 16) & 0xff;
      expect(Math.abs(red - (index & 0xff))).toBeLessThanOrEqual(24);
    }
  });

  it('omits the loop extension when loop is false and keeps a minimum delay', () => {
    const decoded = decodeGif(encodeGif([solid(2, 2, [1, 2, 3, 255])], { loop: false }));
    expect(decoded.loop).toBeNull();
    expect(decoded.frames[0].delayCentiseconds).toBe(10);
  });

  it('rejects empty input, empty sizes and a mismatched buffer', () => {
    expect(() => encodeGif([])).toThrow(/at least one frame/);
    expect(() => encodeGif([frame([], 0, 4)])).toThrow(/empty/);
    expect(() => encodeGif([frame([1, 2, 3, 4], 2, 2)])).toThrow(/RGBA bytes/);
    expect(() => encodeGif([solid(1, 1, [1, 2, 3, 255])], { transparentIndex: 300 })).toThrow(
      /transparentIndex/,
    );
  });
});

describe('gifPaletteFromRgba', () => {
  it('returns a 768-byte table holding the image colours', () => {
    const table = gifPaletteFromRgba(
      Uint8ClampedArray.from([12, 34, 56, 255, 200, 150, 100, 255, 0, 0, 0, 0]),
    );
    expect(table).toHaveLength(768);
    const entries = new Set<string>();
    for (let index = 0; index < 256; index += 1) {
      entries.add(`${table[index * 3]},${table[index * 3 + 1]},${table[index * 3 + 2]}`);
    }
    expect(entries.has('12,34,56')).toBe(true);
    expect(entries.has('200,150,100')).toBe(true);
    expect(entries.has('0,0,0')).toBe(true);
  });
});
