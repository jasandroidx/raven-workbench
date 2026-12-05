/** The summary the Data notes panel renders. It has no prose counts of its own. */
import type { ImportSummary, Kind } from '../protocol';
import { WEAPON_TYPES } from './labels';
import type { ParsedPack, Role } from './parse';
import type { SqlDb } from './sqlite';

export type SummaryInput = {
  db: SqlDb;
  packId: string;
  game: string;
  label: string;
  schemaVersion: number;
  inputDigest: string;
  importedAt: string;
  extractorVersion: string | null;
  manifestId: string | null;
  files: {
    role: Role;
    fileName: string;
    sha256: string;
    rowsRead: number;
    rowsImported: number;
    rowsRejected: number;
    headerSize: number;
    header: string;
  }[];
  pack: ParsedPack;
  timings: { parseMs: number; insertMs: number; indexMs: number; totalMs: number };
};

const KINDS: Kind[] = ['creature', 'item', 'spell', 'animation'];

export function buildSummary(input: SummaryInput): ImportSummary {
  const { db, pack } = input;
  const records = pack.files.flatMap((file) => file.rows);

  const counts = {} as Record<Kind, number>;
  for (const kind of KINDS) {
    counts[kind] = number(db.value('SELECT COUNT(*) AS n FROM resource WHERE kind = ?', [kind]));
  }
  // Weapons are stored as items and split by ITEMTYPE code at query time, so the two rail
  // counts are computed on the same partition the lanes use.
  const weaponPlaceholders = WEAPON_TYPES.map(() => '?').join(', ');
  counts.weapon = number(
    db.value(
      `SELECT COUNT(*) AS n FROM resource r JOIN item t ON t.id = r.id
         WHERE t.type_code IN (${weaponPlaceholders})`,
      WEAPON_TYPES,
    ),
  );
  counts.item = number(
    db.value(
      `SELECT COUNT(*) AS n FROM resource r JOIN item t ON t.id = r.id
         WHERE (t.type_code IS NULL OR t.type_code NOT IN (${weaponPlaceholders}))`,
      WEAPON_TYPES,
    ),
  );

  // Joined on the manifest's source file, which is the only column that meets the item
  // resrefs: `resref` is the BAM name and matches 21 rows, `source` matches 1,112.
  const icons = {
    rows: number(db.value('SELECT COUNT(*) AS n FROM icon')),
    inventorySources: number(
      db.value("SELECT COUNT(DISTINCT source_resref) AS n FROM icon WHERE kind = 'item-inventory'"),
    ),
    itemsCovered: number(
      db.value(
        `SELECT COUNT(*) AS n FROM resource r WHERE r.kind = 'item'
           AND EXISTS (SELECT 1 FROM icon i
                       WHERE i.kind = 'item-inventory' AND i.source_resref = r.resref)`,
      ),
    ),
    // Spell icons are single-frame manifest rows joined on the .spl the icon draws.
    spellsCovered: number(
      db.value(
        `SELECT COUNT(*) AS n FROM resource r WHERE r.kind = 'spell'
           AND EXISTS (SELECT 1 FROM icon i
                       WHERE i.kind = 'spell' AND i.source_resref = r.resref)`,
      ),
    ),
  };

  const unnamed = {} as ImportSummary['unnamed'];
  const duplicateNames = {} as ImportSummary['duplicateNames'];
  for (const kind of ['creature', 'item', 'spell'] as const) {
    unnamed[kind] = number(
      db.value('SELECT COUNT(*) AS n FROM resource WHERE kind = ? AND name IS NULL', [kind]),
    );
    const rows = number(
      db.value(
        `SELECT COUNT(*) AS n FROM resource
         WHERE kind = ? AND name IS NOT NULL
           AND name IN (SELECT name FROM resource WHERE kind = ? AND name IS NOT NULL
                        GROUP BY name HAVING COUNT(*) > 1)`,
        [kind, kind],
      ),
    );
    const distinct = number(
      db.value('SELECT COUNT(DISTINCT name) AS n FROM resource WHERE kind = ? AND name IS NOT NULL', [
        kind,
      ]),
    );
    duplicateNames[kind] = { rows, distinct };
  }

  let signedThac0Rows = 0;
  let signedResistanceRows = 0;
  let sentinelAttacksRows = 0;
  let acVsNatDifferingRows = 0;
  let minLevelAllZero = true;
  let itemsWithoutDamage = 0;
  let spellsWithoutEffects = 0;
  let animationsWithoutSignature = 0;
  let itemsWithoutTypeLabel = 0;
  let frames = 0;
  let cycles = 0;

  for (const record of records) {
    switch (record.kind) {
      case 'creature':
        if (record.thac0Raw !== null && record.thac0Raw > 127) signedThac0Rows += 1;
        for (const value of record.resistances) {
          // The raw byte is not stored per resistance; a normalized value below zero is
          // exactly the population that needed the rule.
          if (value !== null && value < 0) {
            signedResistanceRows += 1;
            break;
          }
        }
        if (record.attacksRaw === 255) sentinelAttacksRows += 1;
        if (record.ac !== null && record.acNat !== null && record.ac !== record.acNat) {
          acVsNatDifferingRows += 1;
        }
        break;
      case 'item':
        if (record.minLevel !== null && record.minLevel !== 0) minLevelAllZero = false;
        if (!record.damage) itemsWithoutDamage += 1;
        if (record.typeCode !== null && /^Type \d+$/.test(record.typeLabel ?? '')) {
          itemsWithoutTypeLabel += 1;
        }
        break;
      case 'spell':
        if (record.effects.length === 0) spellsWithoutEffects += 1;
        break;
      case 'animation':
        animationsWithoutSignature += 1;
        frames += record.frames;
        cycles += record.cycles;
        break;
      case 'icon':
        break;
    }
  }

  return {
    pack: {
      id: input.packId,
      game: input.game,
      label: input.label,
      schemaVersion: input.schemaVersion,
      inputDigest: input.inputDigest,
      importedAt: input.importedAt,
      extractorVersion: input.extractorVersion,
      manifestId: input.manifestId,
    },
    files: input.files,
    counts,
    unnamed,
    duplicateNames,
    normalization: {
      signedThac0Rows,
      signedResistanceRows,
      sentinelAttacksRows,
      acVsNatDifferingRows,
    },
    animationTotals: { frames, cycles },
    icons,
    gaps: {
      minLevelAllZero,
      itemsWithoutDamage,
      spellsWithoutEffects,
      animationsWithoutSignature,
      itemsWithoutTypeLabel,
    },
    timings: input.timings,
    rejected: pack.rejected.slice(0, 20).map((row) => ({
      role: row.role,
      line: row.line,
      reason: row.reason,
    })),
  };
}

function number(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0);
}
