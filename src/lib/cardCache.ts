/**
 * Shared cache for card library data.
 *
 * Both Browse and Play need the card library, but they were fetching it independently.
 * This module provides a single cached fetch that both can use.
 */

import { fetchCardLibrary as fetchForgeCardLibrary } from '@/features/forge/card';
import { fetchCardLibrary as fetchLibCardLibrary } from '@/lib/cardLibrary';
import type { CardLibrary as ForgeCardLibrary } from '@/features/forge/card';
import type { CardLibrary as LibCardLibrary } from '@/lib/cardLibrary';

export type CachedCardData = {
  forge: ForgeCardLibrary | null;
  lib: LibCardLibrary | null;
  fetchedAt: number;
};

let cache: CachedCardData | null = null;
let fetchPromise: Promise<CachedCardData> | null = null;

/**
 * Fetch the card library data, using cache if available.
 * Both the Forge card library (BAMs, WAVs, SPLs) and the lib card library (pack info)
 * are fetched and cached together.
 */
export async function getCardData(): Promise<CachedCardData> {
  if (cache) {
    return cache;
  }

  if (fetchPromise) {
    return fetchPromise;
  }

  fetchPromise = (async () => {
    try {
      const [forgeResult, libResult] = await Promise.all([
        fetchForgeCardLibrary(),
        fetchLibCardLibrary(),
      ]);

      const value = {
        forge: forgeResult,
        lib: libResult,
        fetchedAt: Date.now(),
      };

      // A null library is "not read yet", not "no card": the index may still be writing and
      // answering 503. Keeping it would make Try again replay the same empty answer forever.
      if (forgeResult && libResult) cache = value;

      return value;
    } catch (error) {
      // On failure, don't cache partial/null results — clear cache so next call retries
      cache = null;
      throw error;
    } finally {
      // A failed fetch must not be memoised: clearing this lets the next call retry instead of
      // replaying the same rejection for the life of the page.
      fetchPromise = null;
    }
  })();

  return fetchPromise;
}

/**
 * Clear the cache. Useful when the pack changes or on error.
 */
export function clearCardCache(): void {
  cache = null;
  fetchPromise = null;
}

/**
 * Check if card data is available in cache.
 * Requires both forge and lib to be non-null for valid cache.
 */
export function hasCardData(): boolean {
  return cache !== null && cache.forge !== null && cache.lib !== null;
}
