/**
 * The desktop launch policy: restore the remembered pack's catalog cache before any query,
 * or import that pack once and write the cache.
 *
 * The cache is advisory. A missing manifest, an unreadable cache, a stale schema or a
 * mismatched image all fall through to a real import; only the pack itself failing to load
 * is an error. An image is bound to the manifest digest it was keyed by, so a cache written
 * under the wrong key is refused rather than shown as another pack's rows.
 */
import type { CatalogClient } from '@/catalog/client';
import type { ImportSummary } from '@/catalog/protocol';
import { basename, pathOfFile } from '@/catalog/discover';
import { manifestIdentity, parsePackManifest, type PackIdentity } from '@/platform/tauri/manifest';
import { isTauriRuntime } from '@/platform/tauri/runtime';

/** An image is only valid for the manifest it was imported from. */
export function cacheBelongsTo(
  summary: Pick<ImportSummary, 'pack'>,
  packId: string,
): boolean {
  return summary.pack.manifestId === packId;
}

export type BootOptions = {
  /** Called only when the launch actually has to import, never on a cache hit. */
  onImportStart: () => void;
  onImportEnd: () => void;
  /** False once a pick has superseded the launch work; nothing from boot may then win. */
  isCurrent: () => boolean;
};

export async function restoreDesktopCatalog(
  client: CatalogClient,
  options: BootOptions,
): Promise<ImportSummary | null> {
  if (!isTauriRuntime()) return null;
  const [
    { readCachedCatalog, writeCachedCatalog },
    { loadPackFileBytes, packStatus, readPackManifest },
  ] = await Promise.all([
    import('@/platform/tauri/catalogCache'),
    import('@/platform/tauri/source'),
  ]);
  const status = await packStatus();
  if (!status.root || !status.validation?.ok) return null;

  // No manifest means no cache key; the pack can still be imported for this session.
  let manifest: PackIdentity | null = null;
  try {
    manifest = manifestIdentity(await readPackManifest());
  } catch {
    manifest = null;
  }

  if (manifest) {
    let cached: ArrayBuffer | null = null;
    try {
      cached = await readCachedCatalog(manifest.packId, manifest.extractorVersion);
    } catch {
      cached = null;
    }
    if (cached) {
      try {
        // The worker refuses an image whose summary names another pack before swapping it
        // in, so a mismatch here is a stale-cache rejection, never a wrong catalog.
        const restored = await client.restoreDatabase(cached, manifest.packId);
        return options.isCurrent() ? restored : null;
      } catch {
        // Stale schema, truncated file, or no summary: import below rewrites it.
      }
    }
  }

  if (!options.isCurrent()) return null;
  options.onImportStart();
  try {
    const files = await loadPackFileBytes();
    const payload = files.map((file) => ({
      name: file.name,
      bytes: new Uint8Array(file.bytes).buffer as ArrayBuffer,
    }));
    const summary = await client.import(
      payload,
      manifest?.extractorVersion ?? null,
      manifest?.packId ?? null,
    );
    if (manifest && options.isCurrent()) {
      await writeCache(client, manifest, writeCachedCatalog);
    }
    return summary;
  } finally {
    options.onImportEnd();
  }
}

/** Cache a pack that was picked through the browser input, when it shipped a manifest. */
export async function cacheCatalog(
  client: CatalogClient,
  manifest: PackIdentity,
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { writeCachedCatalog } = await import('@/platform/tauri/catalogCache');
    await writeCache(client, manifest, writeCachedCatalog);
  } catch {
    // The shell chunk did not load; the catalog is still usable this session.
  }
}

/** Export the loaded catalog and hand it to the shell. Never turns into a load error. */
async function writeCache(
  client: CatalogClient,
  manifest: PackIdentity,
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

/**
 * The pick's own manifest, when the pick carried one. With a chosen candidate (`importPaths`)
 * only a manifest beside that candidate's role files counts, so a parent folder holding two
 * packs can never cache one under the other's key.
 */
export async function readPickManifest(
  files: File[],
  importPaths?: string[],
): Promise<PackIdentity | null> {
  const file = pickManifestFile(files, importPaths);
  if (!file) return null;
  try {
    return manifestIdentity(parsePackManifest(await file.text()));
  } catch {
    return null;
  }
}

function pickManifestFile(files: File[], importPaths?: string[]): File | null {
  if (importPaths && importPaths.length > 0) {
    const roots = new Set(importPaths.map(parentOf));
    if (roots.size !== 1) return null;
    const root = [...roots][0];
    const wanted = root ? `${root}/manifest.json` : 'manifest.json';
    return files.find((file) => pathOfFile(file) === wanted) ?? null;
  }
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

function parentOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}
