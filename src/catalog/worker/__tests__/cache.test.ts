/**
 * The cache round trip, on the synthetic fixture pack: import once, export the database,
 * reopen it from the bytes, and compare what the restarted worker would answer. If this
 * passes, a launch that restores the image skips the parser entirely.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cacheBelongsTo } from '@/features/browse/catalogBoot';
import { importPack } from '../import';
import { restorePack } from '../restore';
import { openDatabase } from '../sqlite';

const PACK = join(process.cwd(), 'src-tauri/fixtures/pack');
const MANIFEST = 'd55bf9a2350070dc5606fca34c1f3acbd66b938c259ace4b4b3c86463eb3a70f';
const ROLES = ['creatures.csv', 'items.csv', 'spells.csv', 'animations.csv', 'icons/manifest.csv'];

function fixture(name: string) {
  const buffer = readFileSync(join(PACK, name));
  return {
    name,
    bytes: buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer,
  };
}

async function importedFixture() {
  const db = await openDatabase();
  const summary = await importPack(
    db,
    ROLES.map(fixture),
    () => undefined,
    '0.0.0-fixture',
    MANIFEST,
  );
  return { db, summary };
}

describe('catalog cache round trip', () => {
  it('restores the exported image with the summary it was imported with', async () => {
    const { db, summary } = await importedFixture();
    expect(summary.counts).toEqual({ creature: 1, item: 1, spell: 1, animation: 1 });
    expect(summary.pack.extractorVersion).toBe('0.0.0-fixture');
    expect(summary.pack.manifestId).toBe(MANIFEST);

    const image = db.exportBytes();
    db.close();
    expect(image.byteLength).toBeGreaterThan(0);

    const restored = await restorePack(image);
    expect(restored.summary.counts).toEqual(summary.counts);
    expect(restored.summary.pack.id).toBe(summary.pack.id);
    expect(restored.summary.pack.inputDigest).toBe(summary.pack.inputDigest);
    expect(restored.summary.pack.extractorVersion).toBe('0.0.0-fixture');
    expect(restored.summary.icons).toEqual(summary.icons);
    // The image names the manifest it came from, so a cache restored under another key is
    // refused by the launch path instead of showing the wrong pack's rows.
    expect(cacheBelongsTo(restored.summary, MANIFEST)).toBe(true);
    expect(cacheBelongsTo(restored.summary, 'another-pack')).toBe(false);
    // The worker refuses the image before swapping it in when the caller names another pack.
    await expect(restorePack(image, 'another-pack')).rejects.toMatchObject({
      code: 'stale-cache',
    });

    // The rows and the full-text index survive the round trip, not just the summary.
    expect(restored.db.value('SELECT COUNT(*) FROM resource')).toBe(4);
    expect(String(restored.db.value("SELECT name FROM resource WHERE resref = 'ANKHEG'"))).toBe(
      'Ankheg',
    );
    expect(
      Number(
        restored.db.value(
          "SELECT COUNT(*) FROM resource_fts WHERE resource_fts MATCH 'ankheg'",
        ),
      ),
    ).toBeGreaterThan(0);
    expect(
      restored.db.value('SELECT COUNT(*) FROM import_summary'),
    ).toBe(1);

    restored.db.close();
  });

  it('treats a database with no imported pack as a stale cache', async () => {
    const empty = await openDatabase();
    // A bare :memory: image does not even reopen; a real database without the summary is
    // the interesting stale case a future schema change would produce.
    empty.exec('CREATE TABLE placeholder (x INTEGER)');
    const image = empty.exportBytes();
    empty.close();

    await expect(restorePack(image)).rejects.toMatchObject({
      code: 'stale-cache',
    });
  });

  it('rejects bytes that are not a SQLite image', async () => {
    await expect(restorePack(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
  });
});
