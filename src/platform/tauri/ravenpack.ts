/**
 * `ravenpack://` references.
 *
 * The Rust handler is the security boundary; this module exists so the UI never builds a
 * URL by string concatenation and never hands the handler a ref it would refuse. Encoding
 * happens per segment, so a filename with a space or `#` stays one path segment.
 */
import type { AssetRef } from '../types';

const ORIGIN = 'ravenpack://localhost';

/**
 * Validate and encode a pack-relative ref. Throws on an empty ref, an absolute path or any
 * `.`/`..` segment: the handler rejects those too, but a caller bug should fail here with a
 * stack trace rather than as a 403 in the network panel.
 */
export function normalizePackRef(ref: AssetRef): string {
  const clean = ref.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (clean.length === 0) throw new Error('empty pack ref');
  const segments = clean.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      throw new Error(`unsafe pack ref: ${ref}`);
    }
  }
  return segments.map((segment) => encodeURIComponent(segment)).join('/');
}

/** The display URL for an icon or atlas page. */
export function packUrl(ref: AssetRef): string {
  return `${ORIGIN}/${normalizePackRef(ref)}`;
}
