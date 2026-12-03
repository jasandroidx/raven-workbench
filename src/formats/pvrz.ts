/**
 * Clean-room PVRZ decoding: the external texture pages a BAM v2's frames are cut from.
 *
 * Written from the IESDP (`file_formats/ie_formats/pvrz.htm`, which states a PVRZ is a
 * zlib-compressed PVR file) and Imagination's PVR File Format Specification for the v3
 * header and the pixel-format enum. Desktop BGEE/BG2EE pages are DXT1 (BC1) or DXT5 (BC3);
 * a page in any other format is refused by name, never guessed at.
 *
 * The decoder returns straight RGBA for one page. Compositing a page's rectangles into a
 * frame is the BAM decoder's job, because only it knows the frame geometry.
 */
import { inflateZlib } from './zlib';

/** `'PVR'` + 0x03 read little-endian, which is what the games write. */
const PVR3_VERSION = 0x0352_5650;
/** The same header written big-endian. */
const PVR3_VERSION_SWAPPED = 0x5056_5203;
const HEADER_SIZE = 0x34;
const MAX_PIXELS = 16 * 1024 * 1024;

const PIXEL_FORMAT_NAMES: Record<number, string> = {
  0: 'PVRTC 2bpp RGB',
  1: 'PVRTC 2bpp RGBA',
  2: 'PVRTC 4bpp RGB',
  3: 'PVRTC 4bpp RGBA',
  4: 'PVRTC-II 2bpp',
  5: 'PVRTC-II 4bpp',
  6: 'ETC1',
  7: 'DXT1 (BC1)',
  8: 'DXT2',
  9: 'DXT3 (BC2)',
  10: 'DXT4',
  11: 'DXT5 (BC3)',
  12: 'BC4',
  13: 'BC5',
  14: 'BC6',
  15: 'BC7',
  16: 'UYVY',
  17: 'YUY2',
  18: 'BW1bpp',
  19: 'R9G9B9E5 shared exponent',
  20: 'RGBG8888',
  21: 'GRGB8888',
};

export class PvrzError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PvrzError';
  }
}

export type PvrzImage = {
  width: number;
  height: number;
  /** The PVR v3 pixel-format enum: 7 for DXT1/BC1, 11 for DXT5/BC3. */
  pixelFormat: number;
  pixelFormatName: string;
  /** width * height straight-alpha RGBA. */
  rgba: Uint8ClampedArray;
};

function need(data: Uint8Array, offset: number, size: number, what: string): void {
  if (offset < 0 || size < 0 || offset + size > data.length) {
    throw new PvrzError(
      `${what} lies outside the file: needs ${size} bytes at 0x${offset.toString(16).toUpperCase()}, file is ${data.length} bytes`,
    );
  }
}

function readU16(data: Uint8Array, at: number): number {
  return (data[at] ?? 0) | ((data[at + 1] ?? 0) << 8);
}

function readU32(data: Uint8Array, at: number): number {
  return (
    ((data[at] ?? 0) | ((data[at + 1] ?? 0) << 8) | ((data[at + 2] ?? 0) << 16) | ((data[at + 3] ?? 0) << 24)) >>> 0
  );
}

export function pixelFormatName(value: number): string {
  return PIXEL_FORMAT_NAMES[value] ?? `pixel format ${value}`;
}

/** Inflate a `.pvrz` file and decode its one base-level page. */
export async function decodePvrz(bytes: Uint8Array): Promise<PvrzImage> {
  let pvr: Uint8Array;
  try {
    pvr = await inflateZlib(bytes);
  } catch (error) {
    throw new PvrzError(
      `the PVRZ payload is not a valid zlib stream: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return decodePvr(pvr);
}

/** Decode an already-inflated PVR v3 page. */
export function decodePvr(pvr: Uint8Array): PvrzImage {
  need(pvr, 0, HEADER_SIZE, 'PVR header');
  const version = readU32(pvr, 0);
  if (version === PVR3_VERSION_SWAPPED) {
    throw new PvrzError(
      'this PVR has a byte-swapped v3 header; the desktop games write the little-endian header this decoder reads',
    );
  }
  if (version !== PVR3_VERSION) {
    throw new PvrzError(
      `this is not a PVR v3 file: version 0x${version.toString(16).padStart(8, '0')}, expected 0x${PVR3_VERSION.toString(16)}`,
    );
  }

  const flags = readU32(pvr, 4);
  const pixelFormat = readU32(pvr, 8);
  const pixelFormatHigh = readU32(pvr, 12);
  if (pixelFormatHigh !== 0) {
    throw new PvrzError(
      'this PVR names its pixel format as a four-character code; only enumerated DXT1/DXT5 pages are read here',
    );
  }
  const name = pixelFormatName(pixelFormat);
  if (pixelFormat !== 7 && pixelFormat !== 11) {
    throw new PvrzError(
      `this page is ${name}; the desktop games store BGEE/BG2EE pages as DXT1 (BC1) or DXT5 (BC3)`,
    );
  }

  const height = readU32(pvr, 0x18);
  const width = readU32(pvr, 0x1c);
  const depth = readU32(pvr, 0x20);
  const surfaces = readU32(pvr, 0x24);
  const faces = readU32(pvr, 0x28);
  const metadata = readU32(pvr, 0x30);

  if (width === 0 || height === 0) {
    throw new PvrzError(`this page declares an empty ${width}x${height} texture`);
  }
  if (width * height > MAX_PIXELS) {
    throw new PvrzError(`this page declares ${width}x${height}, above the ${MAX_PIXELS}-pixel sanity limit`);
  }
  if (depth > 1 || surfaces > 1 || faces > 1) {
    throw new PvrzError(
      `this PVR holds ${surfaces} surface(s), ${faces} face(s), depth ${depth}; only a single 2D page is read here`,
    );
  }

  const blockBytes = pixelFormat === 7 ? 8 : 16;
  const blocksX = Math.ceil(width / 4);
  const blocksY = Math.ceil(height / 4);
  const dataOffset = HEADER_SIZE + metadata;
  need(pvr, dataOffset, blocksX * blocksY * blockBytes, `${name} pixel data`);

  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let by = 0; by < blocksY; by += 1) {
    for (let bx = 0; bx < blocksX; bx += 1) {
      const at = dataOffset + (by * blocksX + bx) * blockBytes;
      if (pixelFormat === 7) {
        decodeBc1Block(pvr, at, rgba, width, height, bx * 4, by * 4);
      } else {
        decodeBc3Block(pvr, at, rgba, width, height, bx * 4, by * 4);
      }
    }
  }

  // Flag bit 1 (0x02) means the colour channels were multiplied by alpha. Undo it so the
  // decoded page is straight RGBA like everything else in the workbench.
  if ((flags & 0x02) !== 0) unpremultiply(rgba);

  return { width, height, pixelFormat, pixelFormatName: name, rgba };
}

function unpremultiply(rgba: Uint8ClampedArray): void {
  for (let at = 0; at < rgba.length; at += 4) {
    const alpha = rgba[at + 3] ?? 0;
    if (alpha === 0 || alpha === 255) continue;
    for (let channel = 0; channel < 3; channel += 1) {
      rgba[at + channel] = Math.min(255, Math.round(((rgba[at + channel] ?? 0) * 255) / alpha));
    }
  }
}

/** Expand a 5:6:5 colour word to eight bits per channel. */
function expand565(value: number): [number, number, number] {
  const red = (value >> 11) & 0x1f;
  const green = (value >> 5) & 0x3f;
  const blue = value & 0x1f;
  return [(red << 3) | (red >> 2), (green << 2) | (green >> 4), (blue << 3) | (blue >> 2)];
}

type BlockColours = [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
];

/**
 * The four-entry colour table a DXT block uses. `c0 > c1` gives four opaque colours; a
 * smaller-or-equal pair gives three colours plus transparent black. BC3's colour block is
 * always the four-colour form regardless of the endpoint order.
 */
function colourTable(c0: number, c1: number, fourColourOnly: boolean): BlockColours {
  const [r0, g0, b0] = expand565(c0);
  const [r1, g1, b1] = expand565(c1);
  if (c0 > c1 || fourColourOnly) {
    return [
      [r0, g0, b0, 255],
      [r1, g1, b1, 255],
      [Math.round((2 * r0 + r1) / 3), Math.round((2 * g0 + g1) / 3), Math.round((2 * b0 + b1) / 3), 255],
      [Math.round((r0 + 2 * r1) / 3), Math.round((g0 + 2 * g1) / 3), Math.round((b0 + 2 * b1) / 3), 255],
    ];
  }
  return [
    [r0, g0, b0, 255],
    [r1, g1, b1, 255],
    [Math.round((r0 + r1) / 2), Math.round((g0 + g1) / 2), Math.round((b0 + b1) / 2), 255],
    [0, 0, 0, 0],
  ];
}

function writePixel(
  out: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  colour: [number, number, number, number],
): void {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const at = (y * width + x) * 4;
  out[at] = colour[0];
  out[at + 1] = colour[1];
  out[at + 2] = colour[2];
  out[at + 3] = colour[3];
}

function decodeBc1Block(
  src: Uint8Array,
  at: number,
  out: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
): void {
  const c0 = readU16(src, at);
  const c1 = readU16(src, at + 2);
  const table = colourTable(c0, c1, false);
  const bits = readU32(src, at + 4);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const index = (bits >>> (pixel * 2)) & 0x03;
    writePixel(out, width, height, x0 + (pixel % 4), y0 + Math.floor(pixel / 4), table[index]!);
  }
}

function decodeBc3Block(
  src: Uint8Array,
  at: number,
  out: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
): void {
  // Alpha: two endpoints then 16 three-bit indices packed LSB-first in six bytes.
  const a0 = src[at] ?? 0;
  const a1 = src[at + 1] ?? 0;
  const alpha = new Uint8Array(8);
  alpha[0] = a0;
  alpha[1] = a1;
  if (a0 > a1) {
    for (let index = 2; index < 8; index += 1) {
      alpha[index] = Math.round(((8 - index) * a0 + (index - 1) * a1) / 7);
    }
  } else {
    for (let index = 2; index < 6; index += 1) {
      alpha[index] = Math.round(((6 - index) * a0 + (index - 1) * a1) / 5);
    }
    alpha[6] = 0;
    alpha[7] = 255;
  }
  const alphaLow = readU32(src, at + 2);
  const alphaHigh = readU16(src, at + 6);

  const colourOffset = at + 8;
  const c0 = readU16(src, colourOffset);
  const c1 = readU16(src, colourOffset + 2);
  const table = colourTable(c0, c1, true);
  const bits = readU32(src, colourOffset + 4);

  for (let pixel = 0; pixel < 16; pixel += 1) {
    const shift = pixel * 3;
    const alphaIndex = shift < 32 ? (alphaLow >>> shift) & 0x07 : (alphaHigh >>> (shift - 32)) & 0x07;
    const base = table[(bits >>> (pixel * 2)) & 0x03]!;
    writePixel(
      out,
      width,
      height,
      x0 + (pixel % 4),
      y0 + Math.floor(pixel / 4),
      [base[0], base[1], base[2], alpha[alphaIndex] ?? 255],
    );
  }
}
