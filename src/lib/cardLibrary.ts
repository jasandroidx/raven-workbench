/**
 * The pack that ships with the published build.
 *
 * The workbench normally asks for a folder. On the tailnet build the bundle is served
 * beside the BG2 extraction on the card, so the server can describe that pack instead:
 * `/api/library` names the five record files and `/api/file?path=` streams one. Those
 * responses are turned back into `File` objects with a `webkitRelativePath`, which is
 * exactly what the folder picker hands the importer — so the existing discovery, header
 * sniffing and import path run unchanged, just without a folder dialog.
 *
 * Nothing here is game-specific: with no `/api/library` (the dev server, a bare
 * `vite preview`) every call resolves to null and Browse keeps its picker.
 */

import { fetchRetryingUnknown } from '@/lib/unstableRetry';

const LIBRARY_URL = '/api/library';

export type CardRole = 'creature' | 'item' | 'spell' | 'animation' | 'icons';

export type CardLibrary = {
  pack: {
    label: string;
    files: Partial<Record<CardRole, string>>;
  } | null;
};

export type CardPack = {
  label: string;
  files: File[];
  /** Server path of the `icons/` folder the manifest's `png` paths are relative to. */
  iconRoot: string;
};

/** The `path` a `/api/file` URL carries, or null when this is not one. */
export function pathFromFileUrl(url: string): string | null {
  try {
    const parsed = new URL(url, 'http://card.invalid');
    if (parsed.pathname !== '/api/file') return null;
    const path = parsed.searchParams.get('path');
    return path ? path.replace(/\\/g, '/') : null;
  } catch {
    return null;
  }
}

export function fileUrlForPath(path: string): string {
  return `/api/file?path=${encodeURIComponent(path.replace(/\\/g, '/'))}`;
}

/**
 * A manifest `png` path is relative to `icons/` (`spells/ENCHAXEC.png`), but a manifest
 * written by another extract can carry the folder itself. Both land on the same file.
 */
export function cardIconUrl(iconRoot: string, pngPath: string): string {
  const clean = pngPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const relative = clean.toLowerCase().startsWith('icons/') ? clean.slice('icons/'.length) : clean;
  const root = iconRoot.replace(/\/+$/, '');
  return fileUrlForPath(root ? `${root}/${relative}` : relative);
}

function basename(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop() ?? path;
}

function dirname(path: string): string {
  const clean = path.replace(/\\/g, '/').replace(/\/+$/, '');
  const cut = clean.lastIndexOf('/');
  return cut > 0 ? clean.slice(0, cut) : '';
}

/** What the server advertises, or null when it advertises nothing. */
export async function fetchCardLibrary(fetchImpl: typeof fetch = fetch): Promise<CardLibrary | null> {
  let response: Response;
  try {
    response = await fetchRetryingUnknown(fetchImpl, LIBRARY_URL, {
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
    // Vite's dev server answers unknown paths with index.html; that is "no card pack".
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  const record = body as { pack?: { label?: unknown; files?: unknown } | null };
  if (!record.pack || typeof record.pack !== 'object') return null;
  const raw = record.pack.files;
  if (!raw || typeof raw !== 'object') return null;
  const files: Partial<Record<CardRole, string>> = {};
  for (const role of ['creature', 'item', 'spell', 'animation', 'icons'] as const) {
    const value = (raw as Record<string, unknown>)[role];
    if (typeof value === 'string' && value.length > 0) files[role] = value;
  }
  if (!files.creature || !files.item || !files.spell || !files.icons) return null;
  return {
    pack: {
      label: typeof record.pack.label === 'string' && record.pack.label ? record.pack.label : 'card-pack',
      files,
    },
  };
}

/** Fetch one record file and give it the shape a folder pick would have given it. */
async function fileFromCard(url: string, relativePath: string): Promise<File> {
  const response = await fetch(url, { headers: { accept: 'text/csv, text/plain, */*' } });
  if (!response.ok) throw new Error(`${relativePath}: HTTP ${response.status}`);
  const text = await response.text();
  const file = new File([text], basename(relativePath), { type: 'text/csv' });
  Object.defineProperty(file, 'webkitRelativePath', {
    value: relativePath,
    configurable: true,
  });
  return file;
}

/**
 * Read every advertised record file. All-or-nothing: a pack missing its creature or item
 * rows is not a pack, and half an import is worse than falling back to the picker.
 */
export async function loadPackFromCard(library?: CardLibrary | null): Promise<CardPack | null> {
  const info = library ?? (await fetchCardLibrary());
  const pack = info?.pack;
  if (!pack) return null;
  const label = pack.label;
  const files: File[] = [];
  for (const role of ['creature', 'item', 'spell', 'animation', 'icons'] as const) {
    const url = pack.files[role];
    if (!url) continue;
    const path = pathFromFileUrl(url);
    if (!path) return null;
    const relative = role === 'icons' ? `${label}/icons/${basename(path)}` : `${label}/${basename(path)}`;
    try {
      files.push(await fileFromCard(url, relative));
    } catch {
      return null;
    }
  }
  if (!pack.files.creature || !pack.files.item || !pack.files.spell) return null;
  const manifest = pack.files.icons ? pathFromFileUrl(pack.files.icons) : null;
  return { label, files, iconRoot: manifest ? dirname(manifest) : '' };
}

/** One read per page load: StrictMode and a mode switch must not import twice. */
let cached: Promise<CardPack | null> | null = null;

export function loadPackFromCardOnce(): Promise<CardPack | null> {
  cached ??= loadPackFromCard();
  return cached;
}

export function resetCardPackCache(): void {
  cached = null;
}
