/**
 * One transaction, fixed SQL, prepared statements. The database is built once per import
 * and never mutated afterwards, so there is no partial-update path to get wrong.
 */
import type { ImportFile, ImportSummary } from '../protocol';
import { sha256Hex, packDigest } from './hash';
import { parsePack, type AnyRecord, type IconRecord, type ParsedPack } from './parse';
import { DDL, SCHEMA_VERSION } from './schema';
import { buildSummary } from './summary';
import { runInTransaction, type SqlDb } from './sqlite';

export type ProgressPhase = 'parsing' | 'hashing' | 'inserting' | 'indexing';

export type ImportProgress = (phase: ProgressPhase, done: number, total: number) => void;

const RESOURCE_INSERT = `INSERT INTO resource (id, pack_id, kind, resref, name, search_text)
VALUES (?, ?, ?, ?, ?, ?)`;

const CREATURE_INSERT = `INSERT INTO creature (
  id, xp, gold, hp, ac, ac_nat, thac0, thac0_raw, attacks, attacks_raw,
  save_death, save_wand, save_poly, save_breath, save_spell,
  res_fire, res_cold, res_elec, res_acid, res_magic,
  res_slash, res_crush, res_pierce, res_missile,
  level1, level2, level3, str, dex, con, int_, wis, cha, morale,
  ea, general, race, class, specific, gender, alignment,
  class_label, race_label, alignment_label,
  kit, deathvar, dialog, script, has_name, raw_json
) VALUES (${placeholders(50)})`;

const ITEM_INSERT = `INSERT INTO item (
  id, type_code, type_label, price, stack, weight, enchant,
  damage, damage_dice, damage_type, damage_thac0, damage_speed,
  damage_range, damage_attacks, min_level, has_name, raw_json
) VALUES (${placeholders(17)})`;

const SPELL_INSERT = `INSERT INTO spell (
  id, spell_type, type_label, school, school_label,
  spell_level, cast_time, cast_range, effect_count, effects_json, has_name, raw_json
) VALUES (${placeholders(12)})`;

const ANIMATION_INSERT = `INSERT INTO animation (
  id, frames, cycles, source_label, extension_label, signature, signature_checked_at
) VALUES (${placeholders(7)})`;

const ICON_INSERT = `INSERT INTO icon (
  pack_id, source_resref, bam_resref, kind, png_path, frame_index, frames, width, height
) VALUES (${placeholders(9)})`;

const FILE_INSERT = `INSERT INTO import_file (
  pack_id, role, file_name, sha256, rows_read, rows_imported, rows_rejected, header_size, header
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const PACK_INSERT = `INSERT INTO source_pack (
  id, game, label, extractor_version, schema_version, input_digest, imported_at
) VALUES (?, ?, ?, ?, ?, ?, ?)`;

export type ImportResult = { db: SqlDb; summary: ImportSummary };

export async function importPack(
  db: SqlDb,
  files: ImportFile[],
  onProgress: ImportProgress,
  /** The pack manifest's extractorVersion, when the caller read one. */
  extractorVersion: string | null = null,
  /** The manifest's stable packId, so a restored image can prove which pack it holds. */
  manifestId: string | null = null,
): Promise<ImportSummary> {
  const started = performance.now();

  db.exec(DDL);

  const parseStart = performance.now();
  const decoded = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      text: new TextDecoder('utf-8').decode(file.bytes),
    })),
  );
  const parsed = parsePack(decoded, {
    onProgress: (done, total) => onProgress('parsing', done, total),
  });
  const parseMs = performance.now() - parseStart;

  onProgress('hashing', 0, files.length);
  let hashed = 0;
  const hashes = await Promise.all(
    files.map(async (file) => {
      const sha256 = await sha256Hex(file.bytes);
      hashed += 1;
      onProgress('hashing', hashed, files.length);
      return { name: file.name, sha256 };
    }),
  );
  const shaByName = new Map(hashes.map((entry) => [entry.name, entry.sha256]));
  const digest = await packDigest(hashes);

  const identity = packIdentity(parsed, files);
  const importedAt = new Date().toISOString();

  const insertStart = performance.now();
  let nextId = 1;
  const totalRows = parsed.files.reduce((sum, file) => sum + file.rows.length, 0);

  runInTransaction(db, () => {
    const packStatement = db.prepare(PACK_INSERT);
    packStatement.bind([
      identity.id,
      identity.game,
      identity.label,
      extractorVersion,
      SCHEMA_VERSION,
      digest,
      importedAt,
    ]);
    packStatement.step();
    packStatement.finalize();

    const fileStatement = db.prepare(FILE_INSERT);
    for (const file of parsed.files) {
      const baseName = file.fileName.split(/[\\/]/).pop() ?? file.fileName;
      fileStatement.bind([
        identity.id,
        file.role,
        baseName,
        shaByName.get(file.fileName) ?? '',
        file.rowsRead,
        file.rows.length,
        file.rejected.length,
        file.header.length,
        file.header.join(','),
      ]);
      fileStatement.step();
      fileStatement.reset();
    }
    fileStatement.finalize();

    onProgress('inserting', 0, totalRows);
    let inserted = 0;
    for (const file of parsed.files) {
      for (const record of file.rows) {
        if (record.kind === 'icon') {
          insertIcon(db, identity.id, record);
        } else {
          insertRecord(db, identity.id, nextId, record);
          nextId += 1;
        }
        inserted += 1;
        // 20 updates for a 4,000-row pack: enough to move, few enough not to flood
        // the main thread while the transaction is open.
        if (inserted % 200 === 0) onProgress('inserting', inserted, totalRows);
      }
    }
    onProgress('inserting', totalRows, totalRows);
  });
  const insertMs = performance.now() - insertStart;

  // Both indexes are built here, inside the measured import. Building the trigram index
  // lazily was measured at ~240 ms on the first substring search — a stall the user sees,
  // to save time on an import that already fits its budget. The lazy retry below stays as
  // a safety net for a database built without this step.
  const indexStart = performance.now();
  // Both index builds are one SQL statement each; there is no row counter to report.
  onProgress('indexing', 0, 0);
  db.exec(`INSERT INTO resource_fts(resource_fts) VALUES('rebuild')`);
  db.exec(`INSERT INTO resource_tri(resource_tri) VALUES('rebuild')`);
  const indexMs = performance.now() - indexStart;

  const summary = buildSummary({
    db,
    packId: identity.id,
    game: identity.game,
    label: identity.label,
    schemaVersion: SCHEMA_VERSION,
    inputDigest: digest,
    importedAt,
    extractorVersion,
    manifestId,
    files: parsed.files.map((file) => ({
      role: file.role,
      fileName: file.fileName,
      sha256: shaByName.get(file.fileName) ?? '',
      rowsRead: file.rowsRead,
      rowsImported: file.rows.length,
      rowsRejected: file.rejected.length,
      headerSize: file.header.length,
      header: file.header.join(','),
    })),
    pack: parsed,
    timings: {
      parseMs: round(parseMs),
      insertMs: round(insertMs),
      indexMs: round(indexMs),
      totalMs: round(performance.now() - started),
    },
  });

  const summaryStatement = db.prepare(
    'INSERT INTO import_summary (pack_id, json) VALUES (?, ?)',
  );
  summaryStatement.bind([identity.id, JSON.stringify(summary)]);
  summaryStatement.step();
  summaryStatement.finalize();

  onProgress('indexing', 1, 1);
  return summary;
}

type ResourceRecord = Exclude<AnyRecord, IconRecord>;

function insertIcon(db: SqlDb, packId: string, record: IconRecord): void {
  const statement = db.prepare(ICON_INSERT);
  statement.bind([
    packId,
    record.sourceResref,
    record.resref,
    record.iconKind,
    record.pngPath,
    record.frameIndex,
    record.frames,
    record.width,
    record.height,
  ]);
  statement.step();
  statement.finalize();
}

function insertRecord(db: SqlDb, packId: string, id: number, record: ResourceRecord): void {
  const resource = db.prepare(RESOURCE_INSERT);
  const searchText = buildSearchText(record);
  resource.bind([id, packId, record.kind, record.resref, record.name, searchText]);
  resource.step();
  resource.finalize();

  switch (record.kind) {
    case 'creature': {
      const statement = db.prepare(CREATURE_INSERT);
      statement.bind([
        id,
        record.xp,
        record.gold,
        record.hp,
        record.ac,
        record.acNat,
        record.thac0,
        record.thac0Raw,
        record.attacks,
        record.attacksRaw,
        ...record.saves,
        ...record.resistances,
        ...record.levels,
        ...record.attributes,
        record.morale,
        record.ea,
        record.general,
        record.race,
        record.class,
        record.specific,
        record.gender,
        record.alignment,
        record.classLabel,
        record.raceLabel,
        record.alignmentLabel,
        record.kit,
        record.deathvar,
        record.dialog,
        record.script,
        record.hasName,
        JSON.stringify(record.raw),
      ]);
      statement.step();
      statement.finalize();
      break;
    }
    case 'item': {
      const parts = record.damageParts;
      const statement = db.prepare(ITEM_INSERT);
      statement.bind([
        id,
        record.typeCode,
        record.typeLabel,
        record.price,
        record.stack,
        record.weight,
        record.enchant,
        record.damage,
        parts?.dice ?? null,
        parts?.type ?? null,
        parts?.thac0 ?? null,
        parts?.speed ?? null,
        parts?.range ?? null,
        parts?.attacks ?? null,
        record.minLevel,
        record.hasName,
        JSON.stringify(record.raw),
      ]);
      statement.step();
      statement.finalize();
      break;
    }
    case 'spell': {
      const statement = db.prepare(SPELL_INSERT);
      statement.bind([
        id,
        record.spellType,
        record.typeLabel,
        record.school,
        record.schoolLabel,
        record.spellLevel,
        record.castTime,
        record.castRange,
        record.effects.length,
        JSON.stringify(record.effects),
        record.hasName,
        JSON.stringify(record.raw),
      ]);
      statement.step();
      statement.finalize();
      break;
    }
    case 'animation': {
      const statement = db.prepare(ANIMATION_INSERT);
      statement.bind([
        id,
        record.frames,
        record.cycles,
        record.sourceLabel,
        record.extensionLabel,
        null,
        null,
      ]);
      statement.step();
      statement.finalize();
      break;
    }
  }
}

function buildSearchText(record: ResourceRecord): string {
  switch (record.kind) {
    case 'creature':
      return [record.name, record.classLabel, record.raceLabel, record.alignmentLabel]
        .filter(Boolean)
        .join(' ');
    case 'item':
      return [record.name, record.typeLabel].filter(Boolean).join(' ');
    case 'spell':
      return [record.name, record.typeLabel, record.schoolLabel].filter(Boolean).join(' ');
    case 'animation':
      return '';
  }
}

/** BG2 is recognised by the THAC0 column, not by a filename or a row count. */
export function packIdentity(
  parsed: ParsedPack,
  files: ImportFile[],
): { id: string; game: string; label: string } {
  const creature = parsed.files.find((file) => file.role === 'creature');
  const hasThac0 = creature?.header.some((column) => column.toLowerCase() === 'thac0') ?? false;
  if (hasThac0) {
    return { id: 'bg2-full', game: 'bg2', label: 'BG2 · full extraction' };
  }
  const folder = files[0]?.name.split('/')[0] ?? 'pack';
  const slug = folder.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pack';
  return { id: slug, game: 'unknown', label: folder };
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

