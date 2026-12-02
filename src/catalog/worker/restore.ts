/**
 * Reopen a cached catalog and recover the summary it was imported with.
 *
 * A cache hit is only a hit when the database describes a pack this build can query: the
 * summary lives in the same database, and its schema version has to match the running
 * build. Anything else is a stale cache, not a corrupt catalog, so the caller falls back
 * to a real import.
 */
import type { ImportSummary } from '../protocol';
import { CatalogError } from './errors';
import { SCHEMA_VERSION } from './schema';
import { openDatabaseFromBytes, type SqlDb } from './sqlite';

export type RestoredCatalog = { db: SqlDb; summary: ImportSummary };

export async function restorePack(
  bytes: Uint8Array,
  /** The manifest id the caller asked for; a mismatch is refused before any swap. */
  expectManifestId: string | null = null,
): Promise<RestoredCatalog> {
  const db = await openDatabaseFromBytes(bytes);
  try {
    let row: { schema_version: number; json: string } | undefined;
    try {
      row = db.select<{ schema_version: number; json: string }>(
        `SELECT s.schema_version AS schema_version, i.json AS json
           FROM import_summary i JOIN source_pack s ON s.id = i.pack_id
          LIMIT 1`,
      )[0];
    } catch (error) {
      // A cache from before the summary tables existed has no such table; that is a stale
      // cache, not a broken database, and the caller imports instead.
      throw new CatalogError(
        'stale-cache',
        'The cached catalog has no import summary.',
        String(error),
      );
    }
    if (!row) {
      throw new CatalogError(
        'stale-cache',
        'The cached catalog has no import summary.',
        'nothing to restore; import the pack again',
      );
    }
    const schema = Number(row.schema_version);
    if (schema !== SCHEMA_VERSION) {
      throw new CatalogError(
        'stale-cache',
        `The cached catalog was built for schema ${schema}, not ${SCHEMA_VERSION}.`,
        'import the pack again',
      );
    }
    let summary: ImportSummary;
    try {
      summary = JSON.parse(String(row.json)) as ImportSummary;
    } catch (error) {
      throw new CatalogError(
        'stale-cache',
        'The cached catalog summary is unreadable.',
        String(error),
      );
    }
    if (!summary?.pack?.id) {
      throw new CatalogError('stale-cache', 'The cached catalog summary has no pack.');
    }
    if (expectManifestId && summary.pack.manifestId !== expectManifestId) {
      throw new CatalogError(
        'stale-cache',
        'The cached catalog belongs to another pack.',
        `expected ${expectManifestId}, image names ${summary.pack.manifestId ?? 'none'}`,
      );
    }
    return { db, summary };
  } catch (error) {
    db.close();
    throw error;
  }
}
