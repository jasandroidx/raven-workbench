/**
 * A dependency-free animated GIF89a encoder.
 *
 * Why hand-write it: the workbench exports a paused animation as a single shareable
 * file, and the build has no image-library dependency. Only the pieces a GIF needs are
 * here: a global colour table, one LZW-compressed image per frame, and the two
 * extensions (graphic control for delay/transparency, NETSCAPE2.0 for looping).
 *
 * Determinism: the palette is built from the frames' own colours with a median cut whose
 * split order, channel choice and tie-breaks are all fixed, so identical input produces
 * identical bytes. No dithering: pixel art must not be speckled, and a quantiser that
 * varies per run cannot be tested byte-for-byte.
 *
 * Frames smaller than the canvas are centred in it on a transparent field. The canvas is
 * the largest width and height across the frames; every image descriptor covers the whole
 * canvas, so a small frame needs no offset arithmetic of its own.
 */

export type GifFrame = {
  /** Row-major RGBA, `width * height * 4` bytes. */
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Shown for this long, rounded to GIF's centisecond unit (minimum 2cs). */
  delayMs: number;
};

export type GifOptions = {
  /** `true` (the default) writes the NETSCAPE2.0 extension with loop count 0 (forever). */
  loop?: boolean;
  /** Palette slot reserved for pixels with alpha < 8. Default 0. */
  transparentIndex?: number;
  /** Colour used for padding palette entries and the transparent slot. */
  background?: [number, number, number];
};

const TRANSPARENT_ALPHA = 8;
const MAX_COLOURS = 256;
/** One slot is always reserved for transparency. */
const MAX_OPAQUE_COLOURS = MAX_COLOURS - 1;
/** Above this many distinct colours the histogram is merged to 5 bits per channel. */
const MAX_EXACT_COLOURS = 32_768;
const MAX_LZW_CODE = 4096;

type Histogram = {
  /** Packed 0xRRGGBB, parallel to `counts`. */
  colours: number[];
  counts: number[];
};

type Box = {
  /** Indices into the histogram's parallel arrays. */
  indices: number[];
  count: number;
};

type ColourPlan = {
  table: Uint8Array;
  entries: number;
  transparentIndex: number;
  /** Nearest palette slot for a packed RGB value, memoised. */
  resolve: (packed: number) => number;
};

export function encodeGif(frames: GifFrame[], options: GifOptions = {}): Uint8Array {
  if (frames.length === 0) throw new Error('encodeGif: at least one frame is required');
  const transparentIndex = options.transparentIndex ?? 0;
  if (!Number.isInteger(transparentIndex) || transparentIndex < 0 || transparentIndex > 255) {
    throw new Error(`encodeGif: transparentIndex must be an integer 0..255, got ${transparentIndex}`);
  }
  const background = options.background ?? [0, 0, 0];

  let width = 0;
  let height = 0;
  for (const [index, frame] of frames.entries()) {
    if (!Number.isInteger(frame.width) || !Number.isInteger(frame.height)) {
      throw new Error(`encodeGif: frame ${index} has a non-integer size`);
    }
    if (frame.width <= 0 || frame.height <= 0) {
      throw new Error(`encodeGif: frame ${index} is empty (${frame.width}x${frame.height})`);
    }
    if (frame.rgba.length !== frame.width * frame.height * 4) {
      throw new Error(
        `encodeGif: frame ${index} needs ${frame.width * frame.height * 4} RGBA bytes for ` +
          `${frame.width}x${frame.height}, got ${frame.rgba.length}`,
      );
    }
    width = Math.max(width, frame.width);
    height = Math.max(height, frame.height);
  }

  const plan = planColours(histogramOf(frames), transparentIndex, background);
  const tableBits = bitsFor(plan.entries);
  // A 2-colour image still needs a minimum LZW code size of 2, per the spec.
  const minCodeSize = Math.max(2, tableBits);

  const out: number[] = [];
  for (const character of 'GIF89a') out.push(character.charCodeAt(0));

  pushU16(out, width);
  pushU16(out, height);
  // Global colour table present, 8-bit colour resolution, not sorted, table size exponent.
  out.push(0x80 | 0x70 | (tableBits - 1));
  out.push(0); // background colour index
  out.push(0); // pixel aspect ratio: square
  for (const byte of plan.table) out.push(byte);

  if (options.loop !== false) {
    out.push(0x21, 0xff, 0x0b);
    for (const character of 'NETSCAPE2.0') out.push(character.charCodeAt(0));
    out.push(0x03, 0x01, 0x00, 0x00, 0x00);
  }

  for (const frame of frames) {
    const delay = Math.min(65_535, Math.max(2, Math.round(frame.delayMs / 10)));
    // Disposal method 2 (restore to background) clears the canvas between frames, so a
    // frame's padding never shows the previous frame through transparent pixels.
    out.push(0x21, 0xf9, 0x04, (2 << 2) | 0x01, delay & 0xff, (delay >> 8) & 0xff);
    out.push(plan.transparentIndex, 0x00);

    // One full-canvas image per frame: a centred small frame needs no offsets.
    out.push(0x2c);
    pushU16(out, 0);
    pushU16(out, 0);
    pushU16(out, width);
    pushU16(out, height);
    out.push(0x00); // no local colour table, not interlaced

    const indices = indexFrame(frame, width, height, plan);
    out.push(minCodeSize);
    const compressed = lzwEncode(indices, minCodeSize);
    for (let at = 0; at < compressed.length; at += 255) {
      const block = compressed.subarray(at, at + 255);
      out.push(block.length);
      for (const byte of block) out.push(byte);
    }
    out.push(0x00);
  }

  out.push(0x3b);
  return Uint8Array.from(out);
}

/**
 * The first 256 colours of an RGBA buffer as a 768-byte RGB table, padded with black.
 * Transparent pixels contribute no colour. Useful for showing an image's own palette.
 */
export function gifPaletteFromRgba(rgba: Uint8ClampedArray): Uint8Array {
  if (rgba.length % 4 !== 0) {
    throw new Error(`gifPaletteFromRgba: ${rgba.length} bytes is not a whole number of pixels`);
  }
  const histogram = histogramOf([{ rgba, width: rgba.length / 4, height: 1, delayMs: 0 }]);
  const colours = medianCut(histogram, MAX_COLOURS);
  const table = new Uint8Array(MAX_COLOURS * 3);
  for (let index = 0; index < colours.length; index += 1) {
    table[index * 3] = (colours[index] >> 16) & 0xff;
    table[index * 3 + 1] = (colours[index] >> 8) & 0xff;
    table[index * 3 + 2] = colours[index] & 0xff;
  }
  return table;
}

function indexFrame(
  frame: GifFrame,
  width: number,
  height: number,
  plan: ColourPlan,
): Uint8Array {
  const indices = new Uint8Array(width * height);
  indices.fill(plan.transparentIndex);
  const left = (width - frame.width) >> 1;
  const top = (height - frame.height) >> 1;
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const at = (y * frame.width + x) * 4;
      if (frame.rgba[at + 3] < TRANSPARENT_ALPHA) continue;
      const packed = (frame.rgba[at] << 16) | (frame.rgba[at + 1] << 8) | frame.rgba[at + 2];
      indices[(y + top) * width + (x + left)] = plan.resolve(packed);
    }
  }
  return indices;
}

function histogramOf(frames: GifFrame[]): Histogram {
  const counts = new Map<number, number>();
  for (const frame of frames) {
    const data = frame.rgba;
    for (let at = 0; at < data.length; at += 4) {
      if (data[at + 3] < TRANSPARENT_ALPHA) continue;
      const packed = (data[at] << 16) | (data[at + 1] << 8) | data[at + 2];
      counts.set(packed, (counts.get(packed) ?? 0) + 1);
    }
  }
  if (counts.size > MAX_EXACT_COLOURS) {
    // A photographic frame can hold millions of colours. Merging to 5 bits per channel is
    // deterministic and keeps the median cut bounded; pixel art never reaches this path.
    const merged = new Map<number, number>();
    for (const [packed, count] of counts) {
      const key = packed & 0xf8f8f8;
      merged.set(key, (merged.get(key) ?? 0) + count);
    }
    return { colours: [...merged.keys()], counts: [...merged.values()] };
  }
  return { colours: [...counts.keys()], counts: [...counts.values()] };
}

function medianCut(histogram: Histogram, maxColours: number): number[] {
  const { colours, counts } = histogram;
  if (colours.length === 0) return [];

  let total = 0;
  for (const count of counts) total += count;
  const boxes: Box[] = [{ indices: colours.map((_, index) => index), count: total }];

  while (boxes.length < maxColours) {
    let pick = -1;
    let pickedCount = 0;
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index];
      if (box.indices.length > 1 && box.count > pickedCount) {
        pickedCount = box.count;
        pick = index;
      }
    }
    if (pick < 0) break;

    const box = boxes[pick];
    const channel = widestChannel(box, histogram);
    const sorted = [...box.indices].sort((left, right) => {
      const a = channelValue(colours[left], channel);
      const b = channelValue(colours[right], channel);
      // A packed-colour tie-break keeps the order stable across runs.
      return a - b || colours[left] - colours[right];
    });

    let running = 0;
    let cut = sorted.length - 1;
    for (let index = 0; index < sorted.length - 1; index += 1) {
      running += counts[sorted[index]];
      if (running >= box.count / 2) {
        cut = index + 1;
        break;
      }
    }
    cut = Math.min(sorted.length - 1, Math.max(1, cut));

    const left: Box = { indices: sorted.slice(0, cut), count: 0 };
    const right: Box = { indices: sorted.slice(cut), count: 0 };
    for (const entry of sorted.slice(0, cut)) left.count += counts[entry];
    for (const entry of sorted.slice(cut)) right.count += counts[entry];
    boxes.splice(pick, 1, left, right);
  }

  return boxes.map((box) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let weight = 0;
    for (const entry of box.indices) {
      const count = counts[entry];
      r += ((colours[entry] >> 16) & 0xff) * count;
      g += ((colours[entry] >> 8) & 0xff) * count;
      b += (colours[entry] & 0xff) * count;
      weight += count;
    }
    if (weight === 0) return 0;
    return (
      (Math.round(r / weight) << 16) | (Math.round(g / weight) << 8) | Math.round(b / weight)
    );
  });
}

function widestChannel(box: Box, histogram: Histogram): 0 | 1 | 2 {
  const min = [255, 255, 255];
  const max = [0, 0, 0];
  for (const entry of box.indices) {
    const packed = histogram.colours[entry];
    for (const channel of [0, 1, 2] as const) {
      const value = channelValue(packed, channel);
      if (value < min[channel]) min[channel] = value;
      if (value > max[channel]) max[channel] = value;
    }
  }
  const spans = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  if (spans[0] >= spans[1] && spans[0] >= spans[2]) return 0;
  return spans[1] >= spans[2] ? 1 : 2;
}

function channelValue(packed: number, channel: 0 | 1 | 2): number {
  if (channel === 0) return (packed >> 16) & 0xff;
  if (channel === 1) return (packed >> 8) & 0xff;
  return packed & 0xff;
}

function planColours(
  histogram: Histogram,
  transparentIndex: number,
  background: [number, number, number],
): ColourPlan {
  const chosen = medianCut(histogram, MAX_OPAQUE_COLOURS);

  let entries = 2;
  while (entries <= transparentIndex || entries < chosen.length + 1) entries <<= 1;

  const table = new Uint8Array(entries * 3);
  for (let index = 0; index < entries; index += 1) {
    table[index * 3] = background[0];
    table[index * 3 + 1] = background[1];
    table[index * 3 + 2] = background[2];
  }

  const slots: number[] = [];
  let slot = 0;
  for (const packed of chosen) {
    if (slot === transparentIndex) slot += 1;
    slots.push(slot);
    table[slot * 3] = (packed >> 16) & 0xff;
    table[slot * 3 + 1] = (packed >> 8) & 0xff;
    table[slot * 3 + 2] = packed & 0xff;
    slot += 1;
  }

  const exact = new Map<number, number>();
  chosen.forEach((packed, index) => exact.set(packed, slots[index]));
  const candidates = chosen.map((packed, index) => ({
    slot: slots[index],
    r: (packed >> 16) & 0xff,
    g: (packed >> 8) & 0xff,
    b: packed & 0xff,
  }));
  const cache = new Map<number, number>();

  const resolve = (packed: number): number => {
    const known = exact.get(packed);
    if (known !== undefined) return known;
    const cached = cache.get(packed);
    if (cached !== undefined) return cached;
    if (candidates.length === 0) return transparentIndex;
    const r = (packed >> 16) & 0xff;
    const g = (packed >> 8) & 0xff;
    const b = packed & 0xff;
    let best = candidates[0];
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
      const dr = candidate.r - r;
      const dg = candidate.g - g;
      const db = candidate.b - b;
      const distance = dr * dr + dg * dg + db * db;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate;
      }
    }
    cache.set(packed, best.slot);
    return best.slot;
  };

  return { table, entries, transparentIndex, resolve };
}

/** Smallest power-of-two exponent whose table holds `entries` (already a power of two). */
function bitsFor(entries: number): number {
  let bits = 1;
  while (1 << bits < entries) bits += 1;
  return Math.min(8, bits);
}

class BitWriter {
  private readonly bytes: number[] = [];
  private current = 0;
  private bits = 0;

  /** Codes are packed least-significant-bit first, as GIF requires. */
  write(code: number, size: number): void {
    this.current |= code << this.bits;
    this.bits += size;
    while (this.bits >= 8) {
      this.bytes.push(this.current & 0xff);
      this.current >>>= 8;
      this.bits -= 8;
    }
  }

  finish(): Uint8Array {
    if (this.bits > 0) {
      this.bytes.push(this.current & 0xff);
      this.current = 0;
      this.bits = 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

/**
 * Variable-width LZW as the GIF spec defines it.
 *
 * The width grows one code *after* the encoder's table would overflow the decoder's, which
 * is the documented offset between the two sides: the encoder adds a table entry when it
 * emits a code, the decoder adds one when it reads the next. A full table (4096 codes)
 * emits a clear code and starts over rather than resizing forever.
 */
function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const writer = new BitWriter();
  let table = new Map<number, number>();
  let nextCode = endCode + 1;
  let codeSize = minCodeSize + 1;

  writer.write(clearCode, codeSize);
  if (indices.length === 0) {
    writer.write(endCode, codeSize);
    return writer.finish();
  }

  let prefix = indices[0];
  for (let at = 1; at < indices.length; at += 1) {
    const next = indices[at];
    const key = (prefix << 8) | next;
    const existing = table.get(key);
    if (existing !== undefined) {
      prefix = existing;
      continue;
    }

    writer.write(prefix, codeSize);
    if (nextCode >= MAX_LZW_CODE) {
      writer.write(clearCode, codeSize);
      table = new Map();
      nextCode = endCode + 1;
      codeSize = minCodeSize + 1;
    } else {
      if (nextCode >= 1 << codeSize && codeSize < 12) codeSize += 1;
      table.set(key, nextCode);
      nextCode += 1;
    }
    prefix = next;
  }

  writer.write(prefix, codeSize);
  writer.write(endCode, codeSize);
  return writer.finish();
}

function pushU16(out: number[], value: number): void {
  out.push(value & 0xff, (value >> 8) & 0xff);
}
