/**
 * Runs the real import against the owner's extraction when it exists on this machine,
 * and skips otherwise. Licensed data is read, never copied into the repository.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importPack } from '../import';
import { pickInventoryFrame } from '../iconFrame';
import { openDatabase } from '../sqlite';

const PACK_DIR = process.env.RAVEN_PACK ?? join(homedir(), 'Downloads', 'baldur');
const NAMES = [
  'creatures.csv',
  'items.csv',
  'spells.csv',
  'manifest-cd2.csv',
  join('icons', 'manifest.csv'),
];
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

      // Weapons are stored as items and split into their own lane at query time, so the two
      // counts add up to the 1,990 ITM rows the extraction holds.
      expect(summary.counts).toEqual({
        creature: 3195,
        item: 1553,
        weapon: 437,
        spell: 981,
        animation: 827,
      });
      expect(summary.rejected).toHaveLength(0);
      expect(summary.animationTotals).toEqual({ frames: 308319, cycles: 42119 });
      // Icons join on the manifest's source file: its `resref` is the BAM name and meets
      // only a handful of item resrefs, while `source` covers 1,112 of the 1,990 items.
      expect(summary.icons).toEqual({
        rows: 3792,
        inventorySources: 1112,
        itemsCovered: 1112,
        spellsCovered: 332,
      });
      expect(summary.files.find((file) => file.role === 'icon')?.rowsImported).toBe(3792);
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

      const swordFrames = db.select(
        `SELECT frame_index, width, height FROM icon
           WHERE kind = 'item-inventory' AND source_resref = 'SW1H01'
           ORDER BY frame_index ASC`,
      );
      expect(swordFrames.map((row) => row.width)).toEqual([52, 32]);
      expect(
        pickInventoryFrame(
          swordFrames.map((row) => ({
            frameIndex: Number(row.frame_index),
            width: Number(row.width),
            height: Number(row.height),
          })),
        )?.frameIndex,
      ).toBe(1);

      // Spell icons join on the `.spl` the manifest draws, and stay single-frame.
      const spellIcon = db.select(
        "SELECT frame_index, png_path FROM icon WHERE kind = 'spell' AND source_resref = 'KELDORN'",
      );
      expect(spellIcon).toHaveLength(1);
      expect(spellIcon[0].frame_index).toBe(0);
      expect(String(spellIcon[0].png_path)).toMatch(/^spells\/.*\.png$/);

      const hits = db.value(
        "SELECT COUNT(*) FROM resource WHERE id IN (SELECT rowid FROM resource_fts WHERE resource_fts MATCH '\"drag\"*')",
      );
      expect(Number(hits)).toBeGreaterThan(0);

      db.close();
    },
    120_000,
  );
});
