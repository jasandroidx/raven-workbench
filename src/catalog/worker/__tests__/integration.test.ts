/**
 * Runs the real import against the owner's extraction when it exists on this machine,
 * and skips otherwise. Licensed data is read, never copied into the repository.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importPack } from '../import';
import { openDatabase } from '../sqlite';

const PACK_DIR = process.env.RAVEN_PACK ?? join(homedir(), 'Downloads', 'baldur');
const NAMES = ['creatures.csv', 'items.csv', 'spells.csv', 'manifest-cd2.csv'];
const available = NAMES.every((name) => existsSync(join(PACK_DIR, name)));

describe.skipIf(!available)('real extraction', () => {
  it(
    'imports every row and keeps the trap values honest',
    async () => {
      const db = await openDatabase();
      const files = NAMES.map((name) => {
        const buffer = readFileSync(join(PACK_DIR, name));
        const bytes = buffer.buffer.slice(
          buffer.byteOffset,
          buffer.byteOffset + buffer.byteLength,
        ) as ArrayBuffer;
        return { name: join(PACK_DIR, name), bytes };
      });

      const summary = await importPack(db, files, () => undefined);

      expect(summary.counts).toEqual({
        creature: 3195,
        item: 1990,
        spell: 981,
        animation: 827,
      });
      expect(summary.rejected).toHaveLength(0);
      expect(summary.animationTotals).toEqual({ frames: 308319, cycles: 42119 });
      expect(summary.pack.game).toBe('bg2');
      expect(summary.pack.inputDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(summary.gaps.minLevelAllZero).toBe(true);
      expect(summary.gaps.itemsWithoutDamage).toBe(737);
      expect(summary.gaps.spellsWithoutEffects).toBe(16);
      expect(summary.normalization.sentinelAttacksRows).toBe(1);
      expect(summary.normalization.signedThac0Rows).toBeGreaterThan(0);

      expect(db.value("SELECT thac0 FROM creature WHERE id = (SELECT id FROM resource WHERE resref = 'DRAGBLAC')"))
        .toBe(-3);
      expect(db.value("SELECT res_fire FROM creature WHERE id = (SELECT id FROM resource WHERE resref = 'ELEKUO01')"))
        .toBe(-25);
      expect(db.value("SELECT res_fire FROM creature WHERE id = (SELECT id FROM resource WHERE resref = 'EFREETSU')"))
        .toBe(125);
      expect(db.value("SELECT attacks FROM creature WHERE id = (SELECT id FROM resource WHERE resref = 'CHARBASE')"))
        .toBeNull();

      expect(
        db.value(
          "SELECT COUNT(*) FROM resource WHERE kind = 'item' AND resref IN ('B1-10', 'B1-10M2')",
        ),
      ).toBe(2);

      const dragon = db.select(
        "SELECT r.resref FROM resource r JOIN creature c ON c.id = r.id WHERE r.kind = 'creature' AND r.name = 'Dragon' ORDER BY r.resref",
      );
      expect(dragon.map((row) => row.resref)).toEqual(['HDRAGRED', 'HDRAGSIL']);

      expect(db.value("SELECT COUNT(*) FROM resource WHERE kind = 'creature' AND name IS NULL")).toBe(32);

      const hits = db.value(
        "SELECT COUNT(*) FROM resource WHERE id IN (SELECT rowid FROM resource_fts WHERE resource_fts MATCH '\"drag\"*')",
      );
      expect(Number(hits)).toBeGreaterThan(0);

      db.close();
    },
    120_000,
  );
});
