/**
 * Turning files into editable documents, and documents back into files.
 *
 * The same `SpriteDoc` covers a decoded BAM and a set of PNG frames, so the editor, the
 * player and every exporter have one shape to work with. Nothing here guesses at a source:
 * a BAM's cycles are its own, a PNG set's single sequence is its file order, and a source
 * without an anchor keeps `null` rather than a made-up centre.
 */
import {
  decodeBamAsync,
  encodeBam,
  frameRgba,
  indexFromRgba,
  paletteFromColors,
  type Bam,
  type BamPaletteEntry,
} from '@/formats/bam';
import { encodeGif, gifPaletteFromRgba } from '@/lib/gif';
import { sheetLayout, type SheetLayout } from '@/lib/sheet';
import type { DocFrame, DocSequence, SpriteDoc } from './types';

const DEFAULT_DELAY_MS = 100;

export function newId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${random}`;
}

export function cloneRgba(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const copy = new Uint8ClampedArray(rgba.length);
  copy.set(rgba);
  return copy;
}

export type BamDocMeta = {
  label: string;
  fileName: string;
  origin: 'bam' | 'demo';
  bytes: number;
  cycleLabels?: string[] | null;
};

export function docFromBam(bam: Bam, meta: BamDocMeta): SpriteDoc {
  const frames: DocFrame[] = bam.frames.map((frame, index) => ({
    width: frame.width,
    height: frame.height,
    rgba: frameRgba(bam, index),
    centerX: frame.centerX,
    centerY: frame.centerY,
    delayMs: DEFAULT_DELAY_MS,
  }));

  const sequences: DocSequence[] =
    bam.cycles.length > 0
      ? bam.cycles.map((cycle, index) => ({
          label: meta.cycleLabels?.[index] ?? `Sequence ${index + 1}`,
          frames: [...cycle.frames],
        }))
      : [{ label: 'All frames', frames: frames.map((_, index) => index) }];

  return {
    id: newId('sprite'),
    label: meta.label,
    fileName: meta.fileName,
    origin: meta.origin,
    frames,
    sequences,
    // Swatches are the colours the art actually uses, most frequent first. The BAM's other
    // palette slots are filler and would make a picker full of colours no frame contains.
    palette: coloursOf(frames),
    warnings: [...bam.warnings],
    transparentIndex: bam.transparentIndex,
    // A v2 frame was composited from PVRZ pages and has no palette of its own; the export
    // then quantises the document's colours instead of pretending a table came with it.
    bamPalette: bam.version === 'V1' ? bam.palette : null,
    bytes: meta.bytes,
  };
}

/** Decode one BAM file (BAM v1 or BAMC) into a document. */
export async function docFromBamFile(fileName: string, bytes: Uint8Array): Promise<SpriteDoc> {
  const bam = await decodeBamAsync(bytes);
  const stem = fileName.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') ?? fileName;
  return docFromBam(bam, {
    label: stem.toUpperCase(),
    fileName,
    origin: 'bam',
    bytes: bytes.length,
  });
}

type PngEntry = { fileName: string; file: File };
type PngGroup = { stem: string; folder: string; frames: { number: number; entry: PngEntry }[] };

/**
 * PNG frames become sets the same way the folder library groups them: `<stem>_f<N>.png`
 * in one folder is one animation. A lone PNG (an item or spell icon) is a one-frame doc,
 * which the editor can still paint on.
 */
export async function docsFromPngFiles(entries: PngEntry[]): Promise<SpriteDoc[]> {
  const groups = new Map<string, PngGroup>();
  const alone: PngEntry[] = [];

  for (const entry of entries) {
    const path = entry.fileName.replace(/\\/g, '/');
    const base = path.split('/').pop() ?? path;
    const folder = path.slice(0, path.length - base.length).replace(/\/$/, '');
    const match = /^(.*)_f(\d+)\.png$/i.exec(base);
    if (!match) {
      alone.push(entry);
      continue;
    }
    const stem = match[1]!;
    const key = `${folder.toLowerCase()}|${stem.toUpperCase()}`;
    const group = groups.get(key) ?? { stem: stem.toUpperCase(), folder, frames: [] };
    group.frames.push({ number: Number(match[2]), entry });
    groups.set(key, group);
  }

  const docs: SpriteDoc[] = [];
  for (const group of groups.values()) {
    group.frames.sort((left, right) => left.number - right.number);
    const frames: DocFrame[] = [];
    for (const item of group.frames) {
      const frame = await decodePng(item.entry.file);
      if (frame) frames.push(frame);
    }
    if (frames.length === 0) continue;
    docs.push(makePngDoc(group.stem, frames, group.folder ? `${group.folder}/${group.stem}` : group.stem));
  }

  for (const entry of alone) {
    const frame = await decodePng(entry.file);
    if (!frame) continue;
    const base = (entry.fileName.split(/[\\/]/).pop() ?? entry.fileName).replace(/\.png$/i, '');
    docs.push(makePngDoc(base.toUpperCase(), [frame], entry.fileName));
  }

  return docs;
}

function makePngDoc(label: string, frames: DocFrame[], fileName: string): SpriteDoc {
  const bytes = frames.reduce((sum, frame) => sum + frame.rgba.length, 0);
  return {
    id: newId('sprite'),
    label,
    fileName,
    origin: 'png',
    frames,
    sequences: [{ label: 'All frames', frames: frames.map((_, index) => index) }],
    palette: coloursOf(frames),
    warnings: frames.length === 1 ? ['One frame: no animation, only a still sprite.'] : [],
    transparentIndex: 0,
    bamPalette: null,
    bytes,
  };
}

async function decodePng(file: File): Promise<DocFrame | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      bitmap.close();
      return null;
    }
    context.clearRect(0, 0, bitmap.width, bitmap.height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const data = context.getImageData(0, 0, canvas.width, canvas.height);
    return {
      width: canvas.width,
      height: canvas.height,
      rgba: new Uint8ClampedArray(data.data),
      centerX: null,
      centerY: null,
      delayMs: DEFAULT_DELAY_MS,
    };
  } catch {
    return null;
  }
}

/** Up to 48 most common opaque colours, for the paint swatches. */
export function coloursOf(frames: DocFrame[], limit = 48): string[] {
  const counts = new Map<number, number>();
  for (const frame of frames) {
    for (let at = 0; at < frame.rgba.length; at += 4) {
      if ((frame.rgba[at + 3] ?? 0) < 128) continue;
      const packed = ((frame.rgba[at]! << 16) | (frame.rgba[at + 1]! << 8) | frame.rgba[at + 2]!) >>> 0;
      counts.set(packed, (counts.get(packed) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([packed]) => `#${packed.toString(16).padStart(6, '0')}`);
}

export function framesOf(doc: SpriteDoc, sequenceIndex: number): DocFrame[] {
  const sequence = doc.sequences[sequenceIndex] ?? doc.sequences[0];
  if (!sequence) return [];
  return sequence.frames.map((index) => doc.frames[index]).filter((frame): frame is DocFrame => Boolean(frame));
}

export function sequenceOf(doc: SpriteDoc, sequenceIndex: number): DocSequence {
  return doc.sequences[sequenceIndex] ?? doc.sequences[0] ?? { label: 'All frames', frames: [] };
}

// ---------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------

function concatForPalette(doc: SpriteDoc): Uint8ClampedArray {
  // Cap the sample: the palette only needs a spread of colours, not every pixel of a
  // 300-frame set, and the median cut is happy with a few hundred thousand samples.
  const cap = 400_000;
  const pixels = Math.min(
    cap,
    doc.frames.reduce((sum, frame) => sum + frame.width * frame.height, 0),
  );
  const out = new Uint8ClampedArray(pixels * 4);
  let written = 0;
  for (const frame of doc.frames) {
    const stride = Math.max(1, Math.ceil((frame.width * frame.height) / Math.max(1, cap / doc.frames.length)));
    for (let pixel = 0; pixel < frame.width * frame.height; pixel += stride) {
      if (written + 4 > out.length) break;
      out.set(frame.rgba.subarray(pixel * 4, pixel * 4 + 4), written);
      written += 4;
    }
    if (written + 4 > out.length) break;
  }
  return out.subarray(0, written);
}

/**
 * The palette a BAM export writes. A decoded BAM keeps its own table, but a colour painted in
 * the editor may not exist in it: mapping to the nearest entry turns a chosen green into brown.
 * So unused slots are filled with the new colours (a decoded table usually has plenty), and
 * only when every slot is in use does an edit fall back to the nearest colour rather than
 * repainting existing pixels. PNG-derived documents get a fresh quantised table instead.
 */
export function exportPalette(doc: SpriteDoc): { palette: BamPaletteEntry[]; transparentIndex: number } {
  if (doc.bamPalette) {
    return { palette: withEditedColours(doc, doc.bamPalette), transparentIndex: doc.transparentIndex };
  }
  const table = gifPaletteFromRgba(concatForPalette(doc));
  const colours: string[] = [];
  for (let index = 0; index < 256; index += 1) {
    const r = table[index * 3] ?? 0;
    const g = table[index * 3 + 1] ?? 0;
    const b = table[index * 3 + 2] ?? 0;
    if (r + g + b === 0) continue;
    colours.push(`#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`);
  }
  return { palette: paletteFromColors(colours, 0), transparentIndex: 0 };
}

/** Distinct opaque colours in the document, with how many pixels use each. */
function colourCounts(doc: SpriteDoc): Map<number, number> {
  const counts = new Map<number, number>();
  for (const frame of doc.frames) {
    const rgba = frame.rgba;
    for (let at = 0; at < rgba.length; at += 4) {
      if ((rgba[at + 3] ?? 0) < 128) continue;
      const key = ((rgba[at]! << 16) | (rgba[at + 1]! << 8) | rgba[at + 2]!) >>> 0;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

function withEditedColours(doc: SpriteDoc, source: BamPaletteEntry[]): BamPaletteEntry[] {
  const palette = Array.from({ length: 256 }, (_, index) => ({ ...(source[index] ?? { r: 0, g: 0, b: 0, a: 0 }) }));
  const transparent = doc.transparentIndex;
  const counts = colourCounts(doc);
  const usage = new Uint32Array(256);
  const missing: { key: number; count: number }[] = [];

  for (const [key, count] of counts) {
    const red = (key >> 16) & 0xff;
    const green = (key >> 8) & 0xff;
    const blue = key & 0xff;
    let found = -1;
    for (let index = 0; index < palette.length; index += 1) {
      if (index === transparent) continue;
      const entry = palette[index]!;
      if (entry.r === red && entry.g === green && entry.b === blue) {
        found = index;
        break;
      }
    }
    if (found >= 0) usage[found]! += count;
    else missing.push({ key, count });
  }

  for (const { key, count } of missing) {
    let slot = -1;
    for (let index = 0; index < palette.length; index += 1) {
      if (index !== transparent && usage[index] === 0) {
        slot = index;
        break;
      }
    }
    if (slot < 0) {
      // Every slot is spoken for. An exact match is impossible without repainting existing
      // pixels, so the new colour stays an approximation by nearest entry (see indexFromRgba).
      continue;
    }
    palette[slot] = { r: (key >> 16) & 0xff, g: (key >> 8) & 0xff, b: key & 0xff, a: 0 };
    usage[slot] = count;
  }
  return palette;
}

/** An edited document as a real `BAM V1` file, including its sequences as cycles. */
export function bamBytesFromDoc(doc: SpriteDoc): Uint8Array {
  const { palette, transparentIndex } = exportPalette(doc);
  const frames = doc.frames.map((frame) => ({
    width: frame.width,
    height: frame.height,
    centerX: frame.centerX ?? 0,
    centerY: frame.centerY ?? 0,
    indexed: indexFromRgba(frame.rgba, palette, transparentIndex),
    compressed: true,
  }));
  const cycles = doc.sequences.map((sequence) => sequence.frames).filter((framesInCycle) => framesInCycle.length > 0);
  return encodeBam({ frames, cycles, palette, transparentIndex });
}

export function gifBytesFromDoc(doc: SpriteDoc, sequenceIndex: number, fps: number): Uint8Array {
  const frames = framesOf(doc, sequenceIndex);
  if (frames.length === 0) throw new Error('this sequence has no frames to export');
  // The fps control is the rate the export panel advertises, so it is the rate every frame
  // gets: a source delay is a preview hint, not a promise about this sequence's timing.
  const delayMs = Math.max(10, Math.round(1000 / Math.max(1, fps)));
  return encodeGif(
    frames.map((frame) => ({
      rgba: frame.rgba,
      width: frame.width,
      height: frame.height,
      delayMs,
    })),
    { loop: true },
  );
}

export function sheetLayoutFor(doc: SpriteDoc, sequenceIndex: number): { layout: SheetLayout; frames: DocFrame[] } {
  const frames = framesOf(doc, sequenceIndex);
  if (frames.length === 0) throw new Error('this sequence has no frames to export');
  return {
    layout: sheetLayout(
      frames.map((frame) => ({ width: frame.width, height: frame.height })),
      { maxWidth: 2048, padding: 0 },
    ),
    frames,
  };
}

/** The JSON that travels beside a sheet PNG, so its packer is never re-derived. */
export function sheetManifest(doc: SpriteDoc, sequenceIndex: number, layout: SheetLayout, fps: number): string {
  const sequence = sequenceOf(doc, sequenceIndex);
  return `${JSON.stringify(
    {
      schema: 1,
      label: doc.label,
      source: doc.fileName,
      sequence: sequence.label,
      animation: { fps, loop: true },
      sheet: {
        width: layout.width,
        height: layout.height,
        columns: layout.columns,
        rows: layout.rows,
        cellWidth: layout.cellWidth,
        cellHeight: layout.cellHeight,
      },
      frames: layout.cells.map((cell, index) => {
        const frame = doc.frames[sequence.frames[cell.index]!];
        return {
          index,
          x: cell.x,
          y: cell.y,
          w: cell.w,
          h: cell.h,
          frameX: cell.frameX,
          frameY: cell.frameY,
          frameW: cell.frameW,
          frameH: cell.frameH,
          centerX: frame?.centerX ?? null,
          centerY: frame?.centerY ?? null,
          delayMs: Math.max(10, Math.round(1000 / Math.max(1, fps))),
        };
      }),
    },
    null,
    2,
  )}\n`;
}
