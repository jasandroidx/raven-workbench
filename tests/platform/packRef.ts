/**
 * A reference resolver for pack-relative references, used only by the tests.
 *
 * The real resolver is the Rust `ravenpack://` protocol handler in `src-tauri/`, which this
 * lane does not own. `tests/platform/packRef.test.ts` pins the cases that handler must
 * reject; when it lands, its `cargo test` must cover the same table, including the symlink
 * escape that a string check alone cannot catch.
 *
 * Rules, all of which are refusals rather than repairs:
 * - an empty or whitespace-only ref;
 * - an absolute ref (`/etc/passwd`, `C:\…`);
 * - any backslash, so a Windows-style escape cannot slip past a forward-slash check;
 * - any `..` segment, before the path is joined;
 * - control characters, including NUL;
 * - a joined path that leaves the root, including through a symlink on disk.
 *
 * `.` segments and repeated slashes are collapsed, not refused: they cannot leave the root.
 */
import { realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';

export type PackPathCode =
  | 'empty'
  | 'absolute'
  | 'backslash'
  | 'traversal'
  | 'control'
  | 'escapes-root';

export class PackPathError extends Error {
  readonly code: PackPathCode;

  constructor(code: PackPathCode, ref: string) {
    super(`refused pack ref (${code}): ${JSON.stringify(ref)}`);
    this.name = 'PackPathError';
    this.code = code;
  }
}

// Control characters, C0 and DEL.
const CONTROL = /[\u0000-\u001f\u007f]/;

/** The string half: no filesystem, no root. */
export function normalizePackRef(ref: string): string {
  if (typeof ref !== 'string' || ref.trim() === '') throw new PackPathError('empty', String(ref));
  if (CONTROL.test(ref)) throw new PackPathError('control', ref);
  if (ref.includes('\\')) throw new PackPathError('backslash', ref);
  if (ref.startsWith('/')) throw new PackPathError('absolute', ref);

  const segments = ref.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.some((segment) => segment === '..')) throw new PackPathError('traversal', ref);
  if (segments.length === 0) throw new PackPathError('empty', ref);

  return segments.join('/');
}

/**
 * The filesystem half: resolve under a real root and refuse anything that lands outside it.
 * `root` must exist; the ref itself may not (an absent file is a 404, not a traversal).
 */
export async function resolvePackPath(root: string, ref: string): Promise<string> {
  const normalized = normalizePackRef(ref);
  const absoluteRoot = await realpath(root);
  const target = join(absoluteRoot, normalized);

  const joined = relative(absoluteRoot, target);
  if (joined === '' || joined.startsWith('..') || isAbsolute(joined)) {
    throw new PackPathError('traversal', ref);
  }

  let resolved = target;
  try {
    resolved = await realpath(target);
  } catch {
    // Not there yet: the joined path above is the answer, and it is already inside the root.
    return target;
  }

  const after = relative(absoluteRoot, resolved);
  if (after.startsWith('..') || isAbsolute(after)) throw new PackPathError('escapes-root', ref);
  return target;
}
