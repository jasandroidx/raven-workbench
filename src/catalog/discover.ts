/**
 * Finding the pack inside a folder the user picked.
 *
 * A player does not know that the folder has to be the one with `creatures.csv` in it, and
 * the extraction's own layout changed at least once. So the picker is not asked to be
 * right: it is handed whatever the user grabbed, and this module finds the folder that
 * holds the four record roles, the icon manifest, the frame sets and the spell map.
 *
 * Roles are decided by the header columns (the same contracts the worker imports with),
 * never by a filename. Everything here is pure over `{path, header}` descriptors so the
 * same answers can be produced from a browser pick or handed in from a native scan.
 */
import { CONTRACTS, type Role } from './worker/parse';

export type RoleKey = Exclude<Role, 'icon'>;

/** The order the UI shows them in, and the order `parse.ts` requires. */
export const ROLE_ORDER: RoleKey[] = ['creature', 'item', 'spell', 'animation'];

export const ROLE_LABEL: Record<RoleKey, string> = {
  creature: 'Creatures',
  item: 'Items',
  spell: 'Spells',
  animation: 'Animations',
};

/** The columns a role needs, for telling the user what a folder is missing. */
export const REQUIRED_COLUMNS: Record<RoleKey, string[]> = Object.fromEntries(
  CONTRACTS.filter((contract) => contract.role !== 'icon').map((contract) => [
    contract.role,
    contract.required,
  ]),
) as Record<RoleKey, string[]>;

export type FileDescriptor = {
  /** Path relative to the pick root, with forward slashes. */
  path: string;
  /** The file's first line, or null/absent when it was not read or cannot be. */
  header?: string | null;
};

export type RoleConflict = { role: RoleKey; files: string[] };

export type FrameFolder = { path: string; frames: number };

/** What a pick held when no folder in it is a pack: the evidence the card explains. */
export type PickScan = {
  files: number;
  /** Files whose first line was read; the rest were images or too large. */
  readable: number;
  pngs: number;
  frames: number;
  /** A CSV whose header links spells to BAMs, if the pick had one. */
  map: string | null;
  /** `icons/manifest.csv`, if the pick had one anywhere. */
  icons: string | null;
};

/** Everything one pick turned up, for the card that has to explain it. */
export type PickDiscovery = {
  pick: string;
  candidates: PackCandidate[];
  best: PackCandidate | null;
  scan: PickScan;
};

export type PackCandidate = {
  /** Folder holding the record CSVs, relative to the pick root ('' for the root). */
  root: string;
  /** Last segment of `root`; '' when the root is the pick itself. */
  label: string;
  /** Role → the file that carries it, relative to the pick root. */
  roles: Partial<Record<RoleKey, string>>;
  /** More than one file in this folder claims the same role; the worker would refuse it. */
  conflicts: RoleConflict[];
  /** `icons/manifest.csv` for this root. */
  icons: string | null;
  /** A CSV whose header links spells to BAMs. */
  spellMap: string | null;
  /** `<BAM>_f<N>.png` files under the root, excluding the plate folders. */
  frames: number;
  frameFolders: FrameFolder[];
  missing: RoleKey[];
  /** All four roles, exactly one file each. */
  complete: boolean;
  score: number;
};

const PLATE_FOLDERS = new Set(['items', 'spells']);
const FRAME_NAME = /^(.*)_f(\d+)\.png$/i;
const TEXT_NAME = /\.(csv|tsv|txt)$/i;
const HAS_EXTENSION = /\.[a-z0-9]{1,8}$/i;
/** How many files' headers one pick will open; the card says so when it is hit. */
export const READ_LIMIT = 800;
const MAX_HEADER_BYTES = 2 * 1024 * 1024;

/**
 * Read just the first line of the files that could be a CSV. PNGs and large binaries are
 * never opened; a folder pick of thousands of frames costs only the paths.
 */
export async function readDescriptors(files: File[]): Promise<FileDescriptor[]> {
  const headers = new Map<string, string | null>();
  const readable = files.filter(
    (file) =>
      (TEXT_NAME.test(file.name) || !HAS_EXTENSION.test(file.name)) &&
      file.size <= MAX_HEADER_BYTES,
  );
  // A folder can hold hundreds of stray .txt notes; the CSVs are what matters, so read
  // those first and let the cap fall on the notes, not on a renamed role file.
  readable.sort((left, right) => Number(isCsv(right)) - Number(isCsv(left)));
  let reads = 0;
  for (const file of readable) {
    if (reads >= READ_LIMIT) break;
    reads += 1;
    const path = pathOfFile(file);
    let header: string | null = null;
    try {
      header = firstLine(await file.slice(0, 1024).text());
    } catch {
      header = null;
    }
    headers.set(path, header);
  }
  return files.map((file) => {
    const path = pathOfFile(file);
    return { path, header: headers.get(path) ?? null };
  });
}

/**
 * The pick's own folder name, e.g. `baldur` for `baldur/creatures.csv`. Empty when the
 * input handed over bare filenames (a single-file pick), which has no folder to name.
 */
export function pickLabel(files: { path: string }[]): string {
  const first = files[0]?.path ?? '';
  const cut = first.indexOf('/');
  return cut < 0 ? '' : first.slice(0, cut);
}

/** The pick's folder name from browser `File`s, whose relative path starts with it. */
export function pickLabelOfFiles(
  files: { name?: string; webkitRelativePath?: string }[],
): string {
  const first = files[0];
  const path = (first?.webkitRelativePath || first?.name || '').replace(/\\/g, '/');
  const cut = path.indexOf('/');
  return cut < 0 ? '' : path.slice(0, cut);
}

/** One folder that could be the pack, best first. */
export function discover(files: FileDescriptor[]): PackCandidate[] {
  const roleFiles = new Map<string, { role: RoleKey; path: string }[]>();
  const iconRoots = new Map<string, string>();
  const spellMaps: string[] = [];

  for (const file of files) {
    const header = file.header;
    if (!header) continue;
    if (isSpellMapHeader(header)) spellMaps.push(file.path);
    const role = roleOfHeader(header);
    if (!role) continue;
    if (role === 'icon') {
      const root = iconRootOf(file.path);
      if (root !== null) iconRoots.set(root, file.path);
      continue;
    }
    const root = dirOf(file.path);
    const list = roleFiles.get(root);
    if (list) list.push({ role, path: file.path });
    else roleFiles.set(root, [{ role, path: file.path }]);
  }

  const candidates: PackCandidate[] = [];
  for (const [root, entries] of roleFiles) {
    candidates.push(buildCandidate(root, entries, files, iconRoots, spellMaps));
  }
  candidates.sort(compareCandidates);
  return candidates;
}

/** The pick's own evidence, used when no folder in it is a pack. */
export function scanPick(files: FileDescriptor[]): PickScan {
  let readable = 0;
  let pngs = 0;
  let frames = 0;
  let map: string | null = null;
  let icons: string | null = null;
  for (const file of files) {
    if (file.header) {
      readable += 1;
      if (!map && isSpellMapHeader(file.header)) map = file.path;
      if (!icons && roleOfHeader(file.header) === 'icon') icons = file.path;
    }
    if (!/\.png$/i.test(file.path)) continue;
    pngs += 1;
    if (FRAME_NAME.test(basename(file.path)) && !isPlatePath(file.path, '')) frames += 1;
  }
  return { files: files.length, readable, pngs, frames, map, icons };
}

/** The best candidate: a complete pack first, otherwise the fullest partial one. */
export function bestCandidate(candidates: PackCandidate[]): PackCandidate | null {
  return candidates.find((candidate) => candidate.complete) ?? candidates[0] ?? null;
}

export function completeCandidates(candidates: PackCandidate[]): PackCandidate[] {
  return candidates.filter((candidate) => candidate.complete);
}

/**
 * The one case a picker may import without asking: exactly one complete folder in the pick
 * and no pack already loaded. More than one is the user's choice, and replacing a loaded
 * pack is always the user's choice.
 */
export function autoCandidate(
  candidates: PackCandidate[],
  hasPack: boolean,
): PackCandidate | null {
  if (hasPack) return null;
  const complete = completeCandidates(candidates);
  return complete.length === 1 ? complete[0] : null;
}

/** The files the worker should import for this candidate: the four roles + icon manifest. */
export function rolePaths(candidate: PackCandidate): string[] {
  const paths = ROLE_ORDER.map((role) => candidate.roles[role]).filter(
    (path): path is string => Boolean(path),
  );
  if (candidate.icons) paths.push(candidate.icons);
  return paths;
}

/** Every picked file inside a candidate root, for the asset library (frames and icons). */
export function filesUnder<T extends { path: string }>(files: T[], root: string): T[] {
  if (!root) return files;
  return files.filter((file) => file.path === root || file.path.startsWith(`${root}/`));
}

/** The same filter over browser `File`s, which carry their folder in `webkitRelativePath`. */
export function filesInRoot(files: File[], root: string): File[] {
  if (!root) return files;
  return files.filter((file) => {
    const path = pathOfFile(file);
    return path === root || path.startsWith(`${root}/`);
  });
}

/** Split a header line the way the importer does: BOM off, quotes honoured, lowercased. */
export function headerCells(line: string): string[] {
  const text = line.replace(/^\uFEFF/, '');
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      cells.push(cell.trim().toLowerCase());
      cell = '';
    } else if (char === '\r') {
      // A stray CR inside the line is whitespace, not a column.
    } else {
      cell += char;
    }
  }
  cells.push(cell.trim().toLowerCase());
  // Trailing empty columns from a spread sheet export are not columns.
  while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

export function roleOfHeader(line: string): Role | null {
  const cells = new Set(headerCells(line));
  for (const contract of CONTRACTS) {
    if (contract.required.every((column) => cells.has(column))) return contract.role;
  }
  return null;
}

export function isSpellMapHeader(line: string): boolean {
  const cells = new Set(headerCells(line));
  return cells.has('spell_resref') && cells.has('bam_resref');
}

function buildCandidate(
  root: string,
  entries: { role: RoleKey; path: string }[],
  files: FileDescriptor[],
  iconRoots: Map<string, string>,
  spellMaps: string[],
): PackCandidate {
  const roles: Partial<Record<RoleKey, string>> = {};
  const conflicts: RoleConflict[] = [];
  for (const role of ROLE_ORDER) {
    const matches = entries.filter((entry) => entry.role === role).map((entry) => entry.path);
    if (matches.length === 1) roles[role] = matches[0];
    else if (matches.length > 1) conflicts.push({ role, files: matches });
  }

  const iconManifest = iconRoots.get(root) ?? null;
  const scoped = filesUnder(files, root);
  let frames = 0;
  const folders = new Map<string, number>();
  for (const file of scoped) {
    if (!/\.png$/i.test(file.path)) continue;
    const name = basename(file.path);
    if (!FRAME_NAME.test(name)) continue;
    if (isPlatePath(file.path, root)) continue;
    frames += 1;
    const folder = dirOf(file.path);
    folders.set(folder, (folders.get(folder) ?? 0) + 1);
  }

  const spellMap =
    spellMaps
      .filter((path) => isUnder(path, root))
      .sort((left, right) => left.length - right.length)[0] ?? null;

  const missing = ROLE_ORDER.filter((role) => !roles[role]);
  const complete = missing.length === 0 && conflicts.length === 0;
  const founded = ROLE_ORDER.length - missing.length;
  const score =
    founded * 100 +
    (iconManifest ? 25 : 0) +
    (spellMap ? 10 : 0) +
    Math.min(frames, 9) +
    (root === '' ? 2 : 0);

  return {
    root,
    label: root === '' ? '' : (root.split('/').pop() ?? root),
    roles,
    conflicts,
    icons: iconManifest,
    spellMap,
    frames,
    frameFolders: [...folders]
      .map(([path, count]) => ({ path, frames: count }))
      .sort((left, right) => right.frames - left.frames || left.path.localeCompare(right.path)),
    missing,
    complete,
    score,
  };
}

function compareCandidates(left: PackCandidate, right: PackCandidate): number {
  if (left.complete !== right.complete) return left.complete ? -1 : 1;
  if (left.score !== right.score) return right.score - left.score;
  if (left.root.length !== right.root.length) return left.root.length - right.root.length;
  return left.root.localeCompare(right.root);
}

/** `icons/items` and `icons/spells` are plate art, not animation frames. */
function isPlatePath(path: string, root: string): boolean {
  const relative = root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  return relative
    .split('/')
    .slice(0, -1)
    .some((segment) => PLATE_FOLDERS.has(segment.toLowerCase()));
}

function iconRootOf(path: string): string | null {
  const segments = dirOf(path).split('/');
  if (segments[segments.length - 1]?.toLowerCase() !== 'icons') return null;
  return segments.slice(0, -1).join('/');
}

function isUnder(path: string, root: string): boolean {
  if (!root) return true;
  return path === root || path.startsWith(`${root}/`);
}

function dirOf(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut < 0 ? '' : path.slice(0, cut);
}

export function basename(path: string): string {
  return path.split('/').pop() ?? path;
}

/** A browser `File`'s path inside the pick; the relative path when the pick has a folder. */
export function pathOfFile(file: File): string {
  const relative = file.webkitRelativePath;
  return (relative && relative.length > 0 ? relative : file.name).replace(/\\/g, '/');
}

function firstLine(text: string): string {
  const cut = text.search(/\r?\n/);
  return (cut < 0 ? text : text.slice(0, cut)).replace(/\r$/, '');
}

function isCsv(file: File): boolean {
  return /\.csv$/i.test(file.name);
}
