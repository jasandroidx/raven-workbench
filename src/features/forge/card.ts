/**
 * The card library: game files served by the published workbench itself, so the build on the
 * tailnet opens the real install instead of asking for a folder pick.
 *
 * The server lists what it can see (decoded BAM headers, WAV containers) and streams single
 * files; this module only turns those answers into the `File` objects the Forge already
 * knows how to decode. Everything is optional: a dev server without the API answers 404 and
 * the Forge simply shows no Card button.
 */

import { fetchRetryingUnknown } from '@/lib/unstableRetry';

export type CardBam = {
  name: string;
  path: string;
  url: string;
  bytes: number;
  version: string;
  frames: number;
  cycles: number;
  group: string;
};

export type CardWav = {
  name: string;
  path: string;
  url: string;
  bytes: number;
  /** `acm` (Interplay), `riff` (PCM/ADPCM inside a RIFF WAVE) or `other`. */
  format: string;
};

export type CardSpl = {
  name: string;
  path: string;
  url: string;
  bytes: number;
};

export type CardPack = {
  label: string;
  files: Record<string, string>;
};

export type CardLibrary = {
  game: string;
  pack: CardPack | null;
  bams: CardBam[];
  wavs: CardWav[];
  spls: CardSpl[];
};

/** One creature-animation folder: `<stem>_f0.png`, `<stem>_f1.png`, … */
export type CardFrameSet = {
  stem: string;
  frames: number;
  /** The `icons/creatures*` folder the winning copy came from. */
  dir: string;
  /** First frame as a servable URL; null when the server has no preview for the set. */
  thumb?: string | null;
};

/** One frame of a set, as the server lists it. */
export type CardFrame = {
  index: number;
  name: string;
  url: string;
};

type Fetcher = typeof fetch;

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Run up to `limit` promises at a time, keeping the results in input order. */
async function mapLimit<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      out[index] = await run(items[index] as T);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * The card's creature-animation sets. The list is metadata only (stem, frame count, folder);
 * a set's PNGs are fetched on demand because one set can be hundreds of files.
 */
export async function fetchCardFrameSets(fetcher: Fetcher = fetch): Promise<CardFrameSet[] | null> {
  try {
    const response = await fetchRetryingUnknown(fetcher, '/api/frames', {
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { sets?: unknown };
    return asArray<CardFrameSet>(body?.sets).filter(
      (entry) => entry && typeof entry.stem === 'string' && typeof entry.frames === 'number',
    );
  } catch {
    return null;
  }
}

/** One set's PNGs, named `<stem>_f<frame>.png` so the Forge's folder grouping decodes them. */
export async function fetchCardFrameFiles(
  set: CardFrameSet,
  fetcher: Fetcher = fetch,
): Promise<File[]> {
  const response = await fetchRetryingUnknown(
    fetcher,
    `/api/frames?set=${encodeURIComponent(set.stem)}&filled=1`,
  );
  if (!response.ok) {
    throw new Error(`the server answered ${response.status} for ${set.stem}`);
  }
  const body = (await response.json()) as { frames?: unknown };
  const frames = asArray<CardFrame>(body?.frames).filter(
    (frame) => frame && typeof frame.url === 'string' && typeof frame.index === 'number',
  );
  if (frames.length === 0) throw new Error(`the server listed no filled frames for ${set.stem}`);
  // A 531-frame set took ~17 s with an unbounded Promise.all; eight at a time keeps the
  // worst set responsive without serialising every fetch.
  return mapLimit(frames, 8, async (frame) => {
    const frameResponse = await fetcher(frame.url);
    if (!frameResponse.ok) {
      throw new Error(`the server answered ${frameResponse.status} for ${set.stem} frame ${frame.index}`);
    }
    const blob = await frameResponse.blob();
    return new File([blob], `${set.stem}_f${frame.index}.png`, { type: 'image/png' });
  });
}

/**
 * The server's index, or null when this build has no card behind it. A missing index is a
 * normal state (dev server, a checkout with no game), not an error worth showing.
 */
export async function fetchCardLibrary(fetcher: Fetcher = fetch): Promise<CardLibrary | null> {
  let response: Response;
  try {
    response = await fetchRetryingUnknown(fetcher, '/api/library', {
      headers: { accept: 'application/json' },
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  const data = body as Record<string, unknown>;
  if (data.available !== true) return null;
  return {
    game: typeof data.game === 'string' && data.game ? data.game : 'game',
    pack:
      data.pack && typeof data.pack === 'object'
        ? (data.pack as CardPack)
        : null,
    bams: asArray<CardBam>(data.bams).filter(
      (entry) => entry && typeof entry.name === 'string' && typeof entry.url === 'string',
    ),
    wavs: asArray<CardWav>(data.wavs).filter(
      (entry) => entry && typeof entry.name === 'string' && typeof entry.url === 'string',
    ),
    spls: asArray<CardSpl>(data.spls).filter(
      (entry) => entry && typeof entry.name === 'string' && typeof entry.url === 'string',
    ),
  };
}

/** One listed file as a `File`, so the existing byte sniffing and decoders run unchanged. */
export async function fetchCardFile(
  entry: { name: string; url: string },
  fetcher: Fetcher = fetch,
): Promise<File> {
  const response = await fetcher(entry.url);
  if (!response.ok) {
    throw new Error(`the server answered ${response.status} for ${entry.name}`);
  }
  const blob = await response.blob();
  const type = /\.(wav|wavc|ogg|mp3|flac)$/i.test(entry.name) ? 'audio/wav' : 'application/octet-stream';
  return new File([blob], entry.name, { type });
}

/** `1234` → `1.2 kB`; sizes here are per-file, never gigabytes. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
