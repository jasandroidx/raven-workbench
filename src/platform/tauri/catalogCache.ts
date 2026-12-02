/**
 * The catalog database cache: one SQLite image per pack digest and extractor version,
 * under the app-data dir. The shell writes it temp-file + rename and never serves a
 * half-written file; this module only moves bytes.
 */
import { invoke } from '@tauri-apps/api/core';

export type CachedWrite = { path: string; bytes: number };

/**
 * The cached image, or null on a miss. The command answers with a raw `ArrayBuffer`; an
 * absent cache is an empty buffer because a real SQLite image is never empty.
 */
export async function readCachedCatalog(
  packId: string,
  extractorVersion: string,
): Promise<ArrayBuffer | null> {
  const bytes = await invoke<ArrayBuffer>('load_catalog_cache', { packId, extractorVersion });
  return bytes.byteLength > 0 ? bytes : null;
}

/**
 * Write the image. The bytes are the whole request body (`Uint8Array` is a raw IPC
 * payload), and the two keys ride in headers so a multi-megabyte catalog is not
 * JSON-encoded twice.
 */
export async function writeCachedCatalog(
  packId: string,
  extractorVersion: string,
  bytes: Uint8Array,
): Promise<CachedWrite> {
  return invoke<CachedWrite>('save_catalog_cache', bytes, {
    headers: { 'x-pack-id': packId, 'x-extractor-version': extractorVersion },
  });
}
