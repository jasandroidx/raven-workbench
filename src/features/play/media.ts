/**
 * The card's pixels as things a canvas can draw.
 *
 * PNG frames keep their server URLs and are decoded by the browser's own image decoder; BAM
 * frames are decoded by `src/formats/bam.ts` and turned into an ImageBitmap. Both become the
 * same `PlayFrame`, so one stage draws either kind at the same scale.
 */
import type { Bam } from '@/formats/bam';
import { frameRgba } from '@/formats/bam';
import type { CardWav } from '@/features/forge/card';
import { fetchCardFile } from '@/features/forge/card';
import { fetchRetryingUnknown } from '@/lib/unstableRetry';
import type { DecodedAudio } from '@/formats/wav';
import { decodeAudio } from '@/formats/wav';

export type CardFrameRef = { index: number; name: string; url: string };

export type PlayFrame = {
  key: string;
  image: CanvasImageSource;
  width: number;
  height: number;
};

/** One set's filled frames, by frame number. Empty placeholders are not served. */
export async function fetchCardSetFrames(
  stem: string,
  fetcher: typeof fetch = fetch,
): Promise<CardFrameRef[]> {
  const response = await fetchRetryingUnknown(
    fetcher,
    `/api/frames?set=${encodeURIComponent(stem)}&filled=1`,
  );
  if (!response.ok) {
    throw new Error(`the server answered ${response.status} for ${stem}`);
  }
  const body = (await response.json()) as { frames?: unknown };
  return Array.isArray(body.frames)
    ? (body.frames as CardFrameRef[]).filter(
        (frame) => frame && typeof frame.url === 'string' && typeof frame.index === 'number',
      )
    : [];
}

const images = new Map<string, Promise<HTMLImageElement>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  let pending = images.get(url);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`the browser could not decode ${url}`));
    image.src = url;
  });
  images.set(url, pending);
  // A failed URL is not cached: a later read of the same card may succeed.
  pending.catch(() => images.delete(url));
  return pending;
}

export async function loadPngFrames(refs: CardFrameRef[]): Promise<PlayFrame[]> {
  const ordered = [...refs].sort((left, right) => left.index - right.index);
  const imagesByFrame = await Promise.all(ordered.map((ref) => loadImage(ref.url)));
  return imagesByFrame.map((image, position) => ({
    key: ordered[position]?.name ?? String(position),
    image,
    width: image.naturalWidth,
    height: image.naturalHeight,
  }));
}

const bitmaps = new WeakMap<Bam, Map<number, Promise<ImageBitmap>>>();

async function bamBitmap(bam: Bam, index: number): Promise<ImageBitmap> {
  let cache = bitmaps.get(bam);
  if (!cache) {
    cache = new Map();
    bitmaps.set(bam, cache);
  }
  let pending = cache.get(index);
  if (!pending) {
    const frame = bam.frames[index];
    if (!frame) throw new Error(`frame ${index} does not exist`);
    const data = new ImageData(frame.width, frame.height);
    data.data.set(frameRgba(bam, index));
    pending = createImageBitmap(data);
    cache.set(index, pending);
    pending.catch(() => cache?.delete(index));
  }
  return pending;
}

function canvasFrame(bam: Bam, index: number): PlayFrame {
  const frame = bam.frames[index];
  if (!frame) throw new Error(`frame ${index} does not exist`);
  const rgba = frameRgba(bam, index);
  const data = new ImageData(frame.width, frame.height);
  data.data.set(rgba);
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  canvas.getContext('2d')?.putImageData(data, 0, 0);
  return { key: String(index), image: canvas, width: frame.width, height: frame.height };
}

/** Decode the named BAM frames, in the order the cycle gives them. */
export async function loadBamFrames(bam: Bam, indices: number[]): Promise<PlayFrame[]> {
  const out: PlayFrame[] = [];
  for (const index of indices) {
    if (!bam.frames[index]) continue;
    if (typeof createImageBitmap === 'function') {
      const frame = bam.frames[index];
      if (!frame) continue;
      const bitmap = await bamBitmap(bam, index);
      out.push({ key: String(index), image: bitmap, width: frame.width, height: frame.height });
    } else {
      out.push(canvasFrame(bam, index));
    }
  }
  return out;
}

export type SoundBytes = { audio: DecodedAudio; bytes: Uint8Array };

/** Fetch and decode one clip. Playback buffers are made on the user's play gesture. */
export async function loadCardSound(entry: CardWav): Promise<SoundBytes> {
  const file = await fetchCardFile(entry);
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { audio: decodeAudio(bytes), bytes };
}

/** Peak pairs for a waveform, from decoded samples. */
export function soundPeaks(audio: DecodedAudio, buckets: number): { mins: Float32Array; maxs: Float32Array } {
  const count = Math.max(1, Math.floor(buckets));
  const { pcm, channels } = audio;
  const frames = Math.floor(pcm.length / channels);
  const stride = Math.max(1, Math.floor(frames / count));
  const mins = new Float32Array(count);
  const maxs = new Float32Array(count);
  for (let bucket = 0; bucket < count; bucket += 1) {
    let min = 1;
    let max = -1;
    const start = bucket * stride;
    const end = Math.min(frames, start + stride);
    for (let frame = start; frame < end; frame += 1) {
      for (let channel = 0; channel < channels; channel += 1) {
        const value = pcm[frame * channels + channel] ?? 0;
        if (value < min) min = value;
        if (value > max) max = value;
      }
    }
    mins[bucket] = min === 1 ? 0 : min;
    maxs[bucket] = max === -1 ? 0 : max;
  }
  return { mins, maxs };
}
