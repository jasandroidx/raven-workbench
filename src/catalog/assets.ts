/**
 * The asset side of the workbench: the PNG frames that sit in the folder you opened.
 *
 * Nothing here is imported into SQLite. The catalog worker indexes the CSV rows; this
 * module indexes file names only, so a 20,000-file folder costs a few string operations
 * rather than 20,000 reads. Bytes are touched when a frame is drawn, never before.
 *
 * Frame sets are named `<BAM>_f<N>.png` by the extraction pipeline. That naming is the
 * pipeline's contract, not a guess about the file's type: the type is PNG when the frame
 * decodes, and a frame that does not decode is reported, not drawn.
 */
import Papa from 'papaparse';

export type AssetInput = { path: string; file: File };

export type FrameFile = { number: number; file: File; path: string };

export type FrameSet = {
  /** Uppercased file stem, e.g. `SPFIRET` or `ISW1H01`. */
  stem: string;
  /** Folder the frames came from, with forward slashes. */
  folder: string;
  /** Ascending by frame number; duplicate numbers keep the first file seen. */
  frames: FrameFile[];
  bytes: number;
};

export type SpellAnimationLink = {
  spell: string;
  animation: string | null;
  bam: string;
  source: string | null;
};

export type SpellAnimationMap = {
  fileName: string;
  /** Data rows read from the CSV, before de-duplication. */
  rows: number;
  links: Map<string, SpellAnimationLink[]>;
};

export type AssetLibrary = {
  sets: Map<string, FrameSet>;
  /** Every picked path, lowercased, for honest counts that survive a merge. */
  paths: Set<string>;
  /** The manifest's `png` paths (and the tail after `icons/`), lowercased. */
  icons: Map<string, File>;
  map: SpellAnimationMap | null;
  /**
   * Server path of the icons folder when the pack came from the card rather than a pick.
   * Manifest icons then resolve to `/api/file` URLs instead of Files.
   */
  iconRoot?: string | null;
};

export function emptyLibrary(): AssetLibrary {
  return { sets: new Map(), paths: new Set(), icons: new Map(), map: null, iconRoot: null };
}

/** Frame files under an icon folder are plate art, not an animation. */
const ICON_FOLDERS = new Set(['items', 'spells']);
const FRAME_NAME = /^(.*)_f(\d+)\.png$/i;
const ICON_MARKER = 'icons/';

export function buildLibrary(inputs: AssetInput[]): AssetLibrary {
  const library = emptyLibrary();
  const groups = new Map<string, AssetInput[]>();

  for (const input of inputs) {
    const path = normalizePath(input.path);
    const lower = path.toLowerCase();
    library.paths.add(lower);
    keyIcon(library, lower, input.file);

    const file = basename(path);
    const match = FRAME_NAME.exec(file);
    if (!match) continue;
    const folder = path.slice(0, path.length - file.length).replace(/\/$/, '');
    // `icons/items` and `icons/spells` hold plate art. The folder can be the pick root
    // itself (paths start at `items/…`), so check every segment, not just the last.
    const segments = folder.toLowerCase().split('/');
    if (segments.some((segment) => ICON_FOLDERS.has(segment))) continue;
    const key = `${folder.toLowerCase()}|${match[1].toLowerCase()}`;
    const list = groups.get(key);
    if (list) list.push(input);
    else groups.set(key, [input]);
  }

  for (const group of groups.values()) {
    const set = toFrameSet(group);
    if (!set) continue;
    const existing = library.sets.get(set.stem);
    // A stem can appear in more than one folder. Prefer the fuller set, then the
    // lexicographically first folder, so the pick is deterministic across picks.
    if (
      !existing ||
      set.frames.length > existing.frames.length ||
      (set.frames.length === existing.frames.length && set.folder < existing.folder)
    ) {
      library.sets.set(set.stem, set);
    }
  }

  return library;
}

/**
 * The spell→animation CSV is recognised by its header, not its name: the extraction
 * has already renamed files once. Among the picked CSVs, a file without both columns is
 * not the map. The header is normalised case-insensitively because a spreadsheet export
 * can write `SPELL_RESREF`.
 */
export function findSpellAnimationMap(
  texts: { path: string; text: string }[],
): SpellAnimationMap | null {
  for (const file of texts) {
    const map = parseSpellAnimationMap(file.path, file.text);
    if (map) return map;
  }
  return null;
}

export function parseSpellAnimationMap(path: string, text: string): SpellAnimationMap | null {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.replace(/^\uFEFF/, '').trim().toLowerCase(),
  });
  const fields = new Set((result.meta.fields ?? []).map((field) => field.trim().toLowerCase()));
  if (!fields.has('spell_resref') || !fields.has('bam_resref')) return null;

  const links = new Map<string, SpellAnimationLink[]>();
  const seen = new Set<string>();
  for (const row of result.data) {
    const spell = normalizeStem(row.spell_resref);
    const bam = normalizeStem(row.bam_resref);
    if (!spell || !bam) continue;
    const link: SpellAnimationLink = {
      spell,
      animation: normalizeStem(row.animation_resref) || null,
      bam,
      source: textOrNull(row.source_type),
    };
    const key = `${spell}|${link.source ?? ''}|${link.animation ?? ''}|${bam}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const list = links.get(spell);
    if (list) list.push(link);
    else links.set(spell, [link]);
  }

  return { fileName: basename(normalizePath(path)), rows: result.data.length, links };
}

export function withMap(library: AssetLibrary, map: SpellAnimationMap | null): AssetLibrary {
  return { ...library, map };
}

/** Stamp the server icons folder onto a library built from fetched record files. */
export function withIconRoot(library: AssetLibrary, iconRoot: string | null): AssetLibrary {
  return { ...library, iconRoot };
}

/** Pack folder first, then a separately picked frame folder; the later pick wins a key. */
export function mergeLibraries(base: AssetLibrary, extra: AssetLibrary): AssetLibrary {
  return {
    sets: new Map([...base.sets, ...extra.sets]),
    paths: new Set([...base.paths, ...extra.paths]),
    icons: new Map([...base.icons, ...extra.icons]),
    map: extra.map ?? base.map,
    iconRoot: base.iconRoot ?? extra.iconRoot ?? null,
  };
}

/** The frame sets a spell's mapped BAMs actually have in this folder. */
export function spellSets(
  library: AssetLibrary | null,
  spellResref: string,
): { link: SpellAnimationLink; set: FrameSet }[] {
  const spell = spellResref.toUpperCase();
  const links = library?.map?.links.get(spell) ?? [];
  const out: { link: SpellAnimationLink; set: FrameSet }[] = [];
  for (const link of links) {
    const set = library?.sets.get(link.bam);
    if (set) out.push({ link, set });
  }
  return out;
}

export function spellLinks(library: AssetLibrary | null, spellResref: string): SpellAnimationLink[] {
  return library?.map?.links.get(spellResref.toUpperCase()) ?? [];
}

/** A creature's own sprite set: the extraction names it after the .cre resref. */
export function creatureSet(library: AssetLibrary | null, resref: string): FrameSet | null {
  return library?.sets.get(resref.toUpperCase()) ?? null;
}

export function frameSpan(set: FrameSet): { first: number; last: number; gaps: number } {
  const first = set.frames[0]?.number ?? 0;
  const last = set.frames[set.frames.length - 1]?.number ?? 0;
  const gaps = Math.max(0, last - first + 1 - set.frames.length);
  return { first, last, gaps };
}

export function libraryCounts(library: AssetLibrary | null): {
  files: number;
  images: number;
  sets: number;
  frames: number;
  mapRows: number;
  mapSpells: number;
} {
  if (!library) {
    return { files: 0, images: 0, sets: 0, frames: 0, mapRows: 0, mapSpells: 0 };
  }
  let images = 0;
  for (const path of library.paths) if (path.endsWith('.png')) images += 1;
  let frames = 0;
  for (const set of library.sets.values()) frames += set.frames.length;
  return {
    files: library.paths.size,
    images,
    sets: library.sets.size,
    frames,
    mapRows: library.map?.rows ?? 0,
    mapSpells: library.map?.links.size ?? 0,
  };
}

/** The library's icons are keyed by full path and by the path relative to `icons/`. */
function keyIcon(library: AssetLibrary, lowerPath: string, file: File): void {
  library.icons.set(lowerPath, file);
  const marker = lowerPath.lastIndexOf(ICON_MARKER);
  if (marker >= 0) library.icons.set(lowerPath.slice(marker + ICON_MARKER.length), file);
  // Also key from the first plate folder, so a pick rooted at icons/, bg2/ or a renamed
  // copy of it resolves the manifest's own relative `items/…` path.
  const segments = lowerPath.split('/');
  const plate = segments.findIndex((segment) => ICON_FOLDERS.has(segment));
  if (plate >= 0) library.icons.set(segments.slice(plate).join('/'), file);
}

function toFrameSet(inputs: AssetInput[]): FrameSet | null {
  const sorted = [...inputs].sort((left, right) => {
    const a = frameNumber(left.path) ?? 0;
    const b = frameNumber(right.path) ?? 0;
    return a - b;
  });
  const seen = new Set<number>();
  const frames: FrameFile[] = [];
  let bytes = 0;
  let folder = '';
  let stem = '';
  for (const input of sorted) {
    const path = normalizePath(input.path);
    const file = basename(path);
    const match = FRAME_NAME.exec(file);
    if (!match) continue;
    const number = Number(match[2]);
    if (seen.has(number)) continue;
    seen.add(number);
    stem ||= match[1].toUpperCase();
    folder ||= path.slice(0, path.length - file.length).replace(/\/$/, '');
    frames.push({ number, file: input.file, path });
    bytes += input.file.size;
  }
  if (frames.length === 0 || !stem) return null;
  return { stem, folder, frames, bytes };
}

function frameNumber(path: string): number | null {
  const match = FRAME_NAME.exec(basename(path));
  return match ? Number(match[2]) : null;
}

function normalizeStem(raw: string | undefined): string {
  const base = (raw ?? '').trim().replace(/\\/g, '/').split('/').pop() ?? '';
  return (base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base).toUpperCase();
}

function textOrNull(raw: string | undefined): string | null {
  const text = (raw ?? '').trim();
  return text.length > 0 ? text : null;
}

export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/');
}

function basename(path: string): string {
  return path.split('/').pop() ?? path;
}
