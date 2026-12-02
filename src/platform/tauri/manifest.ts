import type { PackManifest } from '../types';

/** The two values the catalog cache is keyed by. */
export type PackIdentity = { packId: string; extractorVersion: string };

/**
 * Parse a pack manifest and require the one field the cache depends on. A manifest with
 * no stable id is not usable as a cache key, so the caller falls back to an uncached
 * import rather than inventing one.
 */
export function parsePackManifest(text: string): PackManifest {
  const parsed = JSON.parse(text) as Partial<PackManifest> | null;
  if (!parsed || typeof parsed.packId !== 'string' || parsed.packId.trim() === '') {
    throw new Error('manifest.json has no packId');
  }
  return parsed as PackManifest;
}

/** A missing extractorVersion is the literal key `unknown`, never an empty segment. */
export function manifestIdentity(manifest: PackManifest): PackIdentity {
  return {
    packId: manifest.packId,
    extractorVersion: (manifest.extractorVersion ?? '').trim() || 'unknown',
  };
}
