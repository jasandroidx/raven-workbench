/**
 * Path security for `ravenpack://`.
 *
 * Every case below is one the Rust protocol handler must also refuse or accept. The string
 * cases are cheap; the last test is the one that matters, because only a real filesystem
 * shows a symlink pointing out of the pack.
 */
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PackPathError, normalizePackRef, resolvePackPath } from './packRef';

const REFUSED: { ref: string; code: string; why: string }[] = [
  { ref: '', code: 'empty', why: 'empty ref' },
  { ref: '   ', code: 'empty', why: 'whitespace-only ref' },
  { ref: '..', code: 'traversal', why: 'bare parent' },
  { ref: '../x', code: 'traversal', why: 'parent escape' },
  { ref: '/etc/passwd', code: 'absolute', why: 'absolute path' },
  { ref: 'icons/../../x', code: 'traversal', why: 'nested parent escape' },
  { ref: 'icons\\..\\..\\x', code: 'backslash', why: 'backslash escape' },
  { ref: 'C:\\Windows\\win.ini', code: 'backslash', why: 'drive-letter path' },
  { ref: 'icons/items/\u0000.png', code: 'control', why: 'NUL truncation' },
];

const ACCEPTED: { ref: string; normalized: string }[] = [
  { ref: 'icons/items/x.png', normalized: 'icons/items/x.png' },
  { ref: 'atlases/a.webp', normalized: 'atlases/a.webp' },
  { ref: './icons/items/x.png', normalized: 'icons/items/x.png' },
  { ref: 'icons//items/x.png', normalized: 'icons/items/x.png' },
  { ref: 'art/animations.json', normalized: 'art/animations.json' },
];

describe('pack-relative refs', () => {
  it.each(REFUSED)('refuses $why', ({ ref, code }) => {
    let caught: unknown = null;
    try {
      normalizePackRef(ref);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PackPathError);
    expect((caught as PackPathError).code).toBe(code);
  });

  it.each(ACCEPTED)('accepts $ref', ({ ref, normalized }) => {
    expect(normalizePackRef(ref)).toBe(normalized);
  });

  it('keeps an accepted ref inside the root on disk', async () => {
    const root = await mkdtemp(join(tmpdir(), 'raven-pack-ref-'));
    try {
      await writeFile(join(root, 'inside.png'), 'x');
      const resolved = await resolvePackPath(root, 'inside.png');
      expect(resolved).toBe(join(await realpath(root), 'inside.png'));
      // A missing file still resolves to a path inside the root; it is a 404, not an escape.
      expect(await resolvePackPath(root, 'icons/items/missing.png')).toBe(
        join(await realpath(root), 'icons/items/missing.png'),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('refuses a symlink that points out of the root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'raven-pack-ref-'));
    const outside = await mkdtemp(join(tmpdir(), 'raven-outside-'));
    try {
      await writeFile(join(outside, 'secret.txt'), 'not yours');
      await symlink(outside, join(root, 'escape'));

      await expect(resolvePackPath(root, 'escape/secret.txt')).rejects.toMatchObject({
        code: 'escapes-root',
      });
      await expect(resolvePackPath(root, 'escape')).rejects.toMatchObject({
        code: 'escapes-root',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('refuses a symlink that points inside the root only when it leaves again', async () => {
    const root = await mkdtemp(join(tmpdir(), 'raven-pack-ref-'));
    try {
      await writeFile(join(root, 'real.png'), 'x');
      await symlink(join(root, 'real.png'), join(root, 'alias.png'));
      expect(await resolvePackPath(root, 'alias.png')).toBe(
        join(await realpath(root), 'alias.png'),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
