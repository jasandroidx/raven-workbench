/** The schema from PHASE-1 §4, written once. Nothing mutates the database after import. */
export const SCHEMA_VERSION = 2;

export const DDL = `
CREATE TABLE source_pack (
  id               TEXT PRIMARY KEY,
  game             TEXT NOT NULL,
  label            TEXT NOT NULL,
  extractor_version TEXT,
  schema_version   INTEGER NOT NULL,
  input_digest     TEXT NOT NULL,
  imported_at      TEXT NOT NULL
);

CREATE TABLE import_file (
  pack_id      TEXT NOT NULL REFERENCES source_pack(id),
  role         TEXT NOT NULL,
  file_name    TEXT NOT NULL,
  sha256       TEXT NOT NULL,
  rows_read    INTEGER NOT NULL,
  rows_imported INTEGER NOT NULL,
  rows_rejected INTEGER NOT NULL,
  header_size  INTEGER NOT NULL DEFAULT 0,
  header       TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (pack_id, role)
);

CREATE TABLE resource (
  id          INTEGER PRIMARY KEY,
  pack_id     TEXT NOT NULL REFERENCES source_pack(id),
  kind        TEXT NOT NULL CHECK (kind IN ('creature','item','spell','animation')),
  resref      TEXT NOT NULL COLLATE NOCASE,
  name        TEXT,
  search_text TEXT NOT NULL DEFAULT '',
  UNIQUE (pack_id, kind, resref)
);

CREATE TABLE creature (
  id INTEGER PRIMARY KEY REFERENCES resource(id),
  xp INTEGER, gold INTEGER,
  hp INTEGER, ac INTEGER, ac_nat INTEGER,
  thac0 INTEGER, thac0_raw INTEGER,
  attacks INTEGER, attacks_raw INTEGER,
  save_death INTEGER, save_wand INTEGER, save_poly INTEGER,
  save_breath INTEGER, save_spell INTEGER,
  res_fire INTEGER, res_cold INTEGER, res_elec INTEGER, res_acid INTEGER, res_magic INTEGER,
  res_slash INTEGER, res_crush INTEGER, res_pierce INTEGER, res_missile INTEGER,
  level1 INTEGER, level2 INTEGER, level3 INTEGER,
  str INTEGER, dex INTEGER, con INTEGER, int_ INTEGER, wis INTEGER, cha INTEGER,
  morale INTEGER,
  ea TEXT, general TEXT, race TEXT, class TEXT, specific TEXT, gender TEXT,
  alignment TEXT, class_label TEXT, race_label TEXT, alignment_label TEXT,
  kit TEXT, deathvar TEXT, dialog TEXT, script TEXT,
  has_name INTEGER NOT NULL,
  raw_json TEXT NOT NULL
);

CREATE TABLE item (
  id INTEGER PRIMARY KEY REFERENCES resource(id),
  type_code INTEGER, type_label TEXT,
  price INTEGER, stack INTEGER, weight INTEGER, enchant INTEGER,
  damage TEXT,
  damage_dice TEXT,
  damage_type INTEGER, damage_thac0 INTEGER, damage_speed INTEGER,
  damage_range INTEGER, damage_attacks INTEGER,
  min_level INTEGER,
  has_name INTEGER NOT NULL,
  raw_json TEXT NOT NULL
);

CREATE TABLE spell (
  id INTEGER PRIMARY KEY REFERENCES resource(id),
  spell_type INTEGER, type_label TEXT,
  school INTEGER, school_label TEXT,
  spell_level INTEGER, cast_time INTEGER, cast_range INTEGER,
  effect_count INTEGER NOT NULL,
  effects_json TEXT NOT NULL,
  has_name INTEGER NOT NULL,
  raw_json TEXT NOT NULL
);

CREATE TABLE animation (
  id INTEGER PRIMARY KEY REFERENCES resource(id),
  frames INTEGER NOT NULL,
  cycles INTEGER NOT NULL,
  source_label TEXT,
  extension_label TEXT,
  signature TEXT,
  signature_checked_at TEXT
);

-- Icon manifest rows. Keyed by the file the icon draws (the manifest's source column,
-- e.g. SW1H01.itm), not by resref (the BAM, e.g. ISW1H01): the two agree on only 21 of
-- the 1,990 items, while the source joins 1,112.
CREATE TABLE icon (
  pack_id       TEXT NOT NULL REFERENCES source_pack(id),
  source_resref TEXT NOT NULL COLLATE NOCASE,
  bam_resref    TEXT NOT NULL,
  kind          TEXT NOT NULL,
  png_path      TEXT NOT NULL,
  frame_index   INTEGER NOT NULL,
  frames        INTEGER NOT NULL,
  width         INTEGER,
  height        INTEGER
);

CREATE TABLE import_summary (
  pack_id TEXT PRIMARY KEY REFERENCES source_pack(id),
  json TEXT NOT NULL
);

CREATE VIRTUAL TABLE resource_fts USING fts5(
  name, resref, search_text,
  content='resource', content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE resource_tri USING fts5(
  resref, name,
  content='resource', content_rowid='id',
  tokenize='trigram'
);

CREATE INDEX resource_kind_name ON resource(kind, name, resref);
CREATE INDEX creature_class ON creature(class);
CREATE INDEX creature_race ON creature(race);
CREATE INDEX creature_hp ON creature(hp);
CREATE INDEX item_type ON item(type_code);
CREATE INDEX item_enchant ON item(enchant);
CREATE INDEX spell_school ON spell(school, spell_level);
CREATE INDEX animation_frames ON animation(frames);
CREATE INDEX icon_source ON icon(kind, source_resref, frame_index);
`;
