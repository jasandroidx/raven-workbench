import { useCallback, useEffect, useRef, useState } from 'react';
import { CatalogClient, type RecordResponse } from '@/catalog/client';
import {
  buildLibrary,
  emptyLibrary,
  findSpellAnimationMap,
  libraryCounts,
  mergeLibraries,
  withMap,
  type AssetLibrary,
} from '@/catalog/assets';
import { basename, pathOfFile } from '@/catalog/discover';
import { installPerf } from '@/catalog/perf';
import { isTauriRuntime } from '@/platform/tauri/runtime';
import type {
  ImportSummary,
  Kind,
  QueryRequest,
  QueryResponse,
} from '@/catalog/protocol';

export type ImportProgressState = {
  phase: 'parsing' | 'hashing' | 'inserting' | 'indexing';
  done: number;
  total: number;
};

/** Progress before the worker sees the folder: walking files, then indexing paths. */
export type AssetProgressState = {
  phase: 'scanning' | 'indexing';
  done: number;
  total: number;
};

/** What one frames/map pick actually contributed; the Bench shows it as a receipt. */
export type AssetPickCounts = {
  sets: number;
  frames: number;
  /** PNG files in the pick. Not the icon lookup's key count, which is larger. */
  images: number;
  map: { spells: number } | null;
};

/** A receipt plus the folder it came from, for the Bench's strip. */
export type AssetPick = AssetPickCounts & { label: string };

export type CatalogHandle = {
  summary: ImportSummary | null;
  importing: boolean;
  progress: ImportProgressState | null;
  /** Set while a picked frame/assets folder is being walked and indexed. */
  assetProgress: AssetProgressState | null;
  importError: string | null;
  /**
   * Import a pack. `importPaths` narrows what the worker reads to the files that carry a
   * role, plus the icon manifest; `files` still feeds the asset library, so icons and
   * frames keep working. Discovery supplies both, and with no paths this behaves as before.
   */
  loadFiles: (files: File[], importPaths?: string[]) => Promise<boolean>;
  /**
   * Index a second folder for frames and the spell→animation map, without re-importing.
   * The card can be mounted after the CSVs, or hold the frames while the CSVs stay put.
   */
  loadAssetFiles: (files: File[]) => Promise<AssetPickCounts | null>;
  /** Drop a previous import's error, so a new pick does not inherit it. */
  clearImportError: () => void;
  query: (request: Omit<QueryRequest, 'queryId'>) => Promise<QueryResponse | null>;
  loadRecord: (kind: Kind, resref: string) => Promise<RecordResponse | null>;
  /**
   * The picked file behind a manifest PNG path, or null when the folder did not include
   * it. These are the browser's File handles: bytes are read only when the plate draws
   * one, and nothing is copied into the database or the repository.
   */
  readIcon: (pngPath: string) => File | null;
  /** Frame sets, icon paths and the spell map found in the folders picked so far. */
  library: AssetLibrary | null;
};

export function useCatalog(): CatalogHandle {
  const clientRef = useRef<CatalogClient | null>(null);
  const recordSequence = useRef(0);
  /**
   * A launch gate: the shell may restore a cached catalog (or import the restored pack)
   * after the first render, and a query sent before that would answer "not imported".
   * Queries wait here; the promise resolves once boot has had its turn.
   */
  const ready = useRef<Promise<void> | null>(null);
  const resolveReady = useRef<() => void>(() => {});
  const bootGeneration = useRef(0);
  if (ready.current === null) {
    ready.current = new Promise<void>((resolve) => {
      resolveReady.current = resolve;
    });
  }
  const libraryRef = useRef<AssetLibrary | null>(null);
  const packLibrary = useRef<AssetLibrary | null>(null);
  /** Frames/map picked separately from the CSVs; survives a pack reload. */
  const extraLibrary = useRef<AssetLibrary | null>(null);

  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [library, setLibrary] = useState<AssetLibrary | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<ImportProgressState | null>(null);
  const [assetProgress, setAssetProgress] = useState<AssetProgressState | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    const client = new CatalogClient();
    clientRef.current = client;
    client.onProgress = (next) => setProgress(next);
    client.onError = (error) => setImportError(error.message);
    installPerf(client);
    const generation = ++bootGeneration.current;
    let cancelled = false;
    void (async () => {
      try {
        const restored = await restoreDesktopCatalog(client);
        if (!cancelled && restored) setSummary(restored);
      } catch (error) {
        if (!cancelled) setImportError(error instanceof Error ? error.message : String(error));
      } finally {
        // StrictMode runs this effect twice; only the live run may open the gate.
        if (generation === bootGeneration.current) resolveReady.current();
      }
    })();
    return () => {
      cancelled = true;
      clientRef.current = null;
      client.destroy();
    };
  }, []);

  const loadFiles = useCallback(async (files: File[], importPaths?: string[]): Promise<boolean> => {
    const client = clientRef.current;
    if (!client) return false;
    // A pack folder holds thousands of PNGs; only text manifests are candidates.
    // If nothing looks like a CSV, keep every file so a renamed extract still imports
    // and the header contract, not the extension, decides the role.
    const csvOnly = files.filter((file) => /\.csv$/i.test(file.name) || /\.csv$/i.test(file.webkitRelativePath));
    const fallback = csvOnly.length > 0 ? csvOnly : files;
    // Discovery names the exact files that carry a role. Handing the worker only those
    // keeps a stray export.csv in the same folder from being read as a pack candidate.
    const wanted = importPaths && importPaths.length > 0 ? new Set(importPaths) : null;
    const matched = wanted ? files.filter((file) => wanted.has(pathOfFile(file))) : fallback;
    const candidates = matched.length > 0 ? matched : fallback;
    if (candidates.length === 0) return false;
    setImportError(null);
    setAssetProgress({ phase: 'scanning', done: 0, total: files.length });
    try {
      await nextPaint();
      const texts = await readMapCandidates(files, (done, total) =>
        setAssetProgress({ phase: 'scanning', done, total }),
      );
      setAssetProgress({ phase: 'indexing', done: 0, total: files.length });
      await nextPaint();
      const built = withMap(buildLibrary(assetInputs(files)), findSpellAnimationMap(texts));
      packLibrary.current = built;
      // Re-importing the CSVs must not throw away the card folder picked for its frames.
      const merged = mergeLibraries(built, extraLibrary.current ?? emptyLibrary());
      libraryRef.current = merged;
      setLibrary(merged);
      setAssetProgress(null);
      setImporting(true);
      setProgress(null);
      const payload = await Promise.all(
        candidates.map(async (file) => ({
          name: pathOfFile(file),
          bytes: await file.arrayBuffer(),
        })),
      );
      const manifest = await readPickManifest(files);
      const next = await client.import(payload, manifest?.extractorVersion ?? null);
      setSummary(next);
      // A desktop import is the expensive part; cache its database so a restart restores.
      if (manifest) void cacheCatalog(client, manifest);
      return true;
    } catch (error) {
      // The worker builds the replacement beside the loaded catalog and only swaps on
      // success, so a failed re-pick leaves the previous summary true and queryable.
      setImportError(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      setAssetProgress(null);
      setImporting(false);
      setProgress(null);
    }
  }, []);

  const loadAssetFiles = useCallback(async (files: File[]): Promise<AssetPickCounts | null> => {
    if (files.length === 0) return null;
    setImportError(null);
    setAssetProgress({ phase: 'scanning', done: 0, total: files.length });
    try {
      await nextPaint();
      const texts = await readMapCandidates(files, (done, total) =>
        setAssetProgress({ phase: 'scanning', done, total }),
      );
      setAssetProgress({ phase: 'indexing', done: 0, total: files.length });
      await nextPaint();
      const extra = withMap(buildLibrary(assetInputs(files)), findSpellAnimationMap(texts));
      // A second pick adds to the first: icons/ and parsed/ can be separate folders, in
      // either order, and neither replaces the other.
      const extras = mergeLibraries(extraLibrary.current ?? emptyLibrary(), extra);
      extraLibrary.current = extras;
      const merged = mergeLibraries(packLibrary.current ?? emptyLibrary(), extras);
      libraryRef.current = merged;
      setLibrary(merged);
      // Count the pick, not the merge: the receipt says what this folder added.
      const counts = libraryCounts(extra);
      return {
        sets: counts.sets,
        frames: counts.frames,
        images: counts.images,
        map: extra.map ? { spells: extra.map.links.size } : null,
      };
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      setAssetProgress(null);
    }
  }, []);

  const clearImportError = useCallback(() => setImportError(null), []);

  const query = useCallback(async (request: Omit<QueryRequest, 'queryId'>) => {
    await ready.current;
    const client = clientRef.current;
    if (!client) return null;
    // Different views (Browse facets, the bench catalog) query concurrently; a view's
    // own effect guard discards its stale result. Dropping here made a query started by
    // another view resolve to null, which left the bench loading forever.
    return client.query(request);
  }, []);

  /**
   * A failed read rejects: returning null here would make "no row is selected" and "the
   * row could not be read" indistinguishable in the inspector.
   */
  const loadRecord = useCallback(async (kind: Kind, resref: string) => {
    await ready.current;
    const client = clientRef.current;
    if (!client) return null;
    const sequence = ++recordSequence.current;
    const record = await client.record(kind, resref);
    if (sequence !== recordSequence.current) return null;
    return record;
  }, []);

  const readIcon = useCallback((pngPath: string) => {
    return libraryRef.current?.icons.get(iconPathKey(pngPath)) ?? null;
  }, []);

  return {
    summary,
    library,
    importing,
    progress,
    assetProgress,
    importError,
    loadFiles,
    loadAssetFiles,
    clearImportError,
    query,
    loadRecord,
    readIcon,
  };
}

function iconPathKey(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase();
}

function assetInputs(files: File[]): { path: string; file: File }[] {
  return files.map((file) => ({ path: pathOfFile(file), file }));
}

type PickManifest = { packId: string; extractorVersion: string };

/**
 * The desktop launch path. The shell remembers a validated pack; if its cache is there,
 * restore it before any query runs. Otherwise import that pack once and write the cache,
 * so the next launch is a restore. A browser has no shell state and returns immediately.
 */
async function restoreDesktopCatalog(client: CatalogClient): Promise<ImportSummary | null> {
  if (!isTauriRuntime()) return null;
  const [{ readCachedCatalog, writeCachedCatalog }, { loadPackFileBytes, packStatus, readPackManifest }] =
    await Promise.all([
      import('@/platform/tauri/catalogCache'),
      import('@/platform/tauri/source'),
    ]);
  const status = await packStatus();
  if (!status.root || !status.validation?.ok) return null;
  const manifest = await readPackManifest();
  const version = manifest.extractorVersion?.trim() || 'unknown';
  const cached = await readCachedCatalog(manifest.packId, version);
  if (cached) {
    try {
      return await client.restoreDatabase(cached);
    } catch {
      // A stale schema or a truncated image is a miss: the import below rewrites it.
    }
  }
  const files = await loadPackFileBytes();
  const payload = files.map((file) => ({
    name: file.name,
    bytes: new Uint8Array(file.bytes).buffer as ArrayBuffer,
  }));
  const summary = await client.import(payload, manifest.extractorVersion ?? null);
  await writeCache(
    client,
    { packId: manifest.packId, extractorVersion: version },
    writeCachedCatalog,
  );
  return summary;
}

/** Export the loaded catalog and hand it to the shell. Never turns into a load error. */
async function writeCache(
  client: CatalogClient,
  manifest: PickManifest,
  write: (packId: string, version: string, bytes: Uint8Array) => Promise<unknown>,
): Promise<void> {
  const version = manifest.extractorVersion.trim() || 'unknown';
  try {
    const bytes = await client.exportDatabase();
    await write(manifest.packId, version, bytes);
  } catch {
    // Best effort: a failed cache write only costs the next launch a re-import.
  }
}

/** Cache a pack that was picked through the browser input, when it shipped a manifest. */
async function cacheCatalog(client: CatalogClient, manifest: PickManifest): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { writeCachedCatalog } = await import('@/platform/tauri/catalogCache');
    await writeCache(client, manifest, writeCachedCatalog);
  } catch {
    // The shell chunk did not load; the catalog is still usable this session.
  }
}

/**
 * The pack's identity, if the pick carried `manifest.json`. Its `packId` is the digest the
 * cache is keyed by; the import's own id is a display label (`bg2-full`).
 */
async function readPickManifest(files: File[]): Promise<PickManifest | null> {
  const file = pickManifestFile(files);
  if (!file) return null;
  try {
    const parsed = JSON.parse(await file.text()) as {
      packId?: unknown;
      extractorVersion?: unknown;
    };
    if (typeof parsed.packId !== 'string' || parsed.packId.trim() === '') return null;
    return {
      packId: parsed.packId,
      extractorVersion:
        typeof parsed.extractorVersion === 'string' ? parsed.extractorVersion : '',
    };
  } catch {
    return null;
  }
}

/** The shallowest manifest.json in the pick; a nested art manifest cannot shadow it. */
function pickManifestFile(files: File[]): File | null {
  let best: File | null = null;
  let bestDepth = Number.POSITIVE_INFINITY;
  for (const file of files) {
    if (basename(pathOfFile(file)).toLowerCase() !== 'manifest.json') continue;
    const depth = pathOfFile(file).split('/').length;
    if (depth < bestDepth) {
      best = file;
      bestDepth = depth;
    }
  }
  return best;
}

/**
 * The map is a CSV, but not every CSV is the map: read the first 512 bytes and only the
 * file whose header carries both resref columns is read in full. PNGs are skipped by
 * type because there are thousands and they cannot be the map; among the remaining files
 * the header decides, so a renamed .txt map still works. A 1 MB creatures.csv is never
 * decoded twice.
 */
async function readMapCandidates(
  files: File[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ path: string; text: string }[]> {
  const out: { path: string; text: string }[] = [];
  let last = 0;
  let done = 0;
  for (const file of files) {
    done += 1;
    const now = performance.now();
    if (onProgress && (done === files.length || now - last > 80)) {
      last = now;
      onProgress(done, files.length);
    }
    if (/\.png$/i.test(file.name)) continue;
    if (file.size > 8 * 1024 * 1024) continue;
    const head = await file.slice(0, 512).text();
    if (!/spell_resref/i.test(head) || !/bam_resref/i.test(head)) continue;
    out.push({ path: file.webkitRelativePath || file.name, text: await file.text() });
  }
  return out;
}

/** Let React paint the progress bar before a synchronous index pass. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
