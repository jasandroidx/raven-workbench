/**
 * One predicate builder for rows, counts and facets. Every user value is a bind;
 * the only strings concatenated are fixed column names from these tables.
 */
import { DEFAULT_SORT, type Filters, type Kind, type Sort } from '../protocol';
import { WEAPON_TYPES } from './labels';
import { analyzeQuery, likePattern, prefixPattern } from './search';

export { DEFAULT_SORT };

export type Predicate = { where: string; binds: (string | number)[] };

export type FacetKey = keyof Filters;

export const KIND_TABLE: Record<Kind, string> = {
  creature: 'creature',
  item: 'item',
  // Both lanes read the item table; kindPartition() keeps their rows disjoint.
  weapon: 'item',
  spell: 'spell',
  animation: 'animation',
};

/**
 * Only the columns the ledger draws. The inspector asks for one record at a time, so the
 * list path never ships raw_json, effects or the other 30 creature fields through
 * structured clone — that payload, not SQL, was the slow part of a 3,195-row query.
 */
const ITEM_LIST = `r.id, r.resref, r.name, t.type_code, t.type_label,
    t.price, t.stack, t.weight, t.enchant, t.damage_dice`;

export const LIST_SELECT: Record<Kind, string> = {
  creature: `r.id, r.resref, r.name,
    t.class_label, t.race_label, t.alignment_label,
    t.hp, t.ac, t.thac0, t.attacks, t.xp, t.level1`,
  item: ITEM_LIST,
  weapon: ITEM_LIST,
  spell: `r.id, r.resref, r.name, t.spell_type, t.type_label,
    t.school, t.school_label, t.spell_level, t.cast_time, t.cast_range, t.effect_count`,
  animation: `r.id, r.resref, t.frames, t.cycles, t.source_label, t.extension_label`,
};

/**
 * The fields the inspector draws, fetched only when a row is selected. Nothing else is
 * selected: an unused column here is payload through structured clone for no reader.
 */
const ITEM_RECORD = `r.id, r.resref, r.name, t.type_code, t.type_label,
    t.price, t.stack, t.weight, t.enchant,
    t.damage_dice, t.damage_type, t.damage_thac0, t.damage_speed,
    t.damage_range, t.damage_attacks`;

export const RECORD_SELECT: Record<Kind, string> = {
  creature: `r.id, r.resref, r.name,
    t.class_label, t.race_label, t.alignment_label,
    t.hp, t.ac, t.ac_nat, t.thac0, t.attacks, t.attacks_raw, t.xp, t.gold,
    t.str, t.dex, t.con, t.int_, t.wis, t.cha, t.morale,
    t.save_death, t.save_wand, t.save_poly, t.save_breath, t.save_spell,
    t.res_fire, t.res_cold, t.res_elec, t.res_acid, t.res_magic,
    t.res_slash, t.res_crush, t.res_pierce, t.res_missile,
    t.ea, t.general, t.specific, t.gender, t.kit, t.deathvar, t.dialog, t.script`,
  item: ITEM_RECORD,
  weapon: ITEM_RECORD,
  spell: `r.id, r.resref, r.name, t.spell_type, t.type_label,
    t.school, t.school_label, t.spell_level, t.cast_time, t.cast_range,
    t.effect_count, t.effects_json`,
  animation: `r.id, r.resref, t.frames, t.cycles, t.source_label, t.extension_label`,
};

const NAME_SORT = 'COALESCE(r.name, r.resref) COLLATE NOCASE';

/** Only these sort keys reach SQL; anything else falls back to the default. */
const ITEM_SORT: Record<string, string> = {
  name: NAME_SORT,
  resref: 'r.resref',
  type: 't.type_code',
  enchant: 't.enchant',
  weight: 't.weight',
  price: 't.price',
};

export const SORT_KEYS: Record<Kind, Record<string, string>> = {
  creature: {
    name: NAME_SORT,
    resref: 'r.resref',
    hp: 't.hp',
    ac: 't.ac',
    thac0: 't.thac0',
    xp: 't.xp',
    level: 't.level1',
    attacks: 't.attacks',
  },
  item: ITEM_SORT,
  weapon: ITEM_SORT,
  spell: {
    name: NAME_SORT,
    resref: 'r.resref',
    type: 't.spell_type',
    school: 't.school',
    level: 't.spell_level',
    cast: 't.cast_time',
    effects: 't.effect_count',
  },
  animation: {
    resref: 'r.resref',
    frames: 't.frames',
    cycles: 't.cycles',
    source: 't.source_label',
  },
};

export function resolveSort(kind: Kind, sort: Sort): { expr: string; dir: 'ASC' | 'DESC' } {
  const allowed = SORT_KEYS[kind];
  const key = sort?.key in allowed ? sort.key : DEFAULT_SORT[kind].key;
  return { expr: allowed[key], dir: sort?.dir === 'desc' ? 'DESC' : 'ASC' };
}

export function orderBy(kind: Kind, sort: Sort): string {
  const { expr, dir } = resolveSort(kind, sort);
  const nullsLast = expr === NAME_SORT ? '' : `${expr} IS NULL, `;
  return `ORDER BY ${nullsLast}${expr} ${dir}, r.resref ASC`;
}

const FILTER_COLUMNS: Partial<Record<FacetKey, { column: string; numeric?: boolean }>> = {
  classes: { column: 't.class' },
  races: { column: 't.race' },
  alignments: { column: 't.alignment' },
  itemTypes: { column: 't.type_code', numeric: true },
  enchants: { column: 't.enchant', numeric: true },
  spellTypes: { column: 't.spell_type', numeric: true },
  schools: { column: 't.school', numeric: true },
  spellLevels: { column: 't.spell_level', numeric: true },
};

/**
 * The lane split. Weapons are the item rows whose ITEMTYPE code is a wielded weapon
 * (ammunition is deliberately not one — see WEAPON_TYPES), and the items lane is everything
 * else. Applied to every count, page and facet, so the two lanes can never overlap or leave
 * a row in neither.
 */
export function kindPartition(kind: Kind): Predicate {
  if (kind !== 'item' && kind !== 'weapon') return { where: '1 = 1', binds: [] };
  const placeholders = WEAPON_TYPES.map(() => '?').join(', ');
  if (kind === 'weapon') {
    return { where: `t.type_code IN (${placeholders})`, binds: [...WEAPON_TYPES] };
  }
  // A row with no type code is not a weapon, so it stays with the items.
  return {
    where: `(t.type_code IS NULL OR t.type_code NOT IN (${placeholders}))`,
    binds: [...WEAPON_TYPES],
  };
}

/** `a AND b`, binds in the order the placeholders appear. */
export function combine(a: Predicate, b: Predicate): Predicate {
  return { where: `${a.where} AND ${b.where}`, binds: [...a.binds, ...b.binds] };
}

export function buildPredicate(
  text: string,
  filters: Filters,
  omit?: FacetKey,
): Predicate {
  const clauses: string[] = ['1 = 1'];
  const binds: (string | number)[] = [];

  const analyzed = analyzeQuery(text);
  if (analyzed.resrefLike) {
    // Unambiguous resref: a prefix match on the indexed column beats an FTS phrase,
    // and never drops a name match because a name would not carry these characters.
    clauses.push(`r.resref LIKE ? ESCAPE '\\'`);
    binds.push(prefixPattern(analyzed.resrefLike));
  } else if (analyzed.ftsMatch) {
    clauses.push('r.id IN (SELECT rowid FROM resource_fts WHERE resource_fts MATCH ?)');
    binds.push(analyzed.ftsMatch);
  }
  for (const token of analyzed.shortTokens) {
    clauses.push(`(r.name LIKE ? ESCAPE '\\' OR r.resref LIKE ? ESCAPE '\\')`);
    const pattern = likePattern(token);
    binds.push(pattern, pattern);
  }

  for (const [key, spec] of Object.entries(FILTER_COLUMNS) as [
    FacetKey,
    { column: string; numeric?: boolean },
  ][]) {
    if (key === omit) continue;
    const values = filters[key];
    if (!Array.isArray(values) || values.length === 0) continue;
    const placeholders = values.map(() => '?').join(', ');
    clauses.push(`${spec.column} IN (${placeholders})`);
    for (const value of values) binds.push(value);
  }

  if (omit !== 'named' && filters.named !== 'any') {
    clauses.push('t.has_name = ?');
    binds.push(filters.named === 'named' ? 1 : 0);
  }

  return { where: clauses.join(' AND '), binds };
}

export type FacetSpec = { key: FacetKey; value: string; label: string };

export function facetSpecs(kind: Kind): FacetSpec[] {
  switch (kind) {
    case 'creature':
      return [
        { key: 'classes', value: 't.class', label: 't.class_label' },
        { key: 'races', value: 't.race', label: 't.race_label' },
        { key: 'alignments', value: 't.alignment', label: 't.alignment_label' },
      ];
    case 'item':
    case 'weapon':
      return [
        { key: 'itemTypes', value: 't.type_code', label: 't.type_label' },
        {
          key: 'enchants',
          value: 't.enchant',
          label: `CASE WHEN t.enchant IS NULL THEN '—' ELSE '+' || t.enchant END`,
        },
      ];
    case 'spell':
      return [
        { key: 'schools', value: 't.school', label: 't.school_label' },
        { key: 'spellLevels', value: 't.spell_level', label: 't.spell_level' },
        { key: 'spellTypes', value: 't.spell_type', label: 't.type_label' },
      ];
    case 'animation':
      return [];
  }
}

export function facetSql(kind: Kind, spec: FacetSpec, where: string): string {
  return `SELECT ${spec.value} AS value, ${spec.label} AS label, COUNT(*) AS count
    FROM resource r JOIN ${KIND_TABLE[kind]} t ON t.id = r.id
    WHERE ${where}
    GROUP BY ${spec.value}, ${spec.label}
    ORDER BY count DESC, value ASC
    LIMIT 9`;
}

export function namedFacetSql(kind: Kind, where: string): string {
  return `SELECT CASE WHEN t.has_name = 1 THEN 'named' ELSE 'unnamed' END AS value,
      CASE WHEN t.has_name = 1 THEN 'Has name' ELSE 'Missing name' END AS label,
      COUNT(*) AS count
    FROM resource r JOIN ${KIND_TABLE[kind]} t ON t.id = r.id
    WHERE ${where}
    GROUP BY t.has_name
    ORDER BY value ASC`;
}

export function countSql(kind: Kind, where: string): string {
  return `SELECT COUNT(*) AS n FROM resource r JOIN ${KIND_TABLE[kind]} t ON t.id = r.id WHERE ${where}`;
}

export function rowsSql(kind: Kind, where: string, sort: Sort): string {
  return `SELECT ${LIST_SELECT[kind]}
    FROM resource r JOIN ${KIND_TABLE[kind]} t ON t.id = r.id
    WHERE ${where}
    ${orderBy(kind, sort)}
    LIMIT ? OFFSET ?`;
}

export function recordSql(kind: Kind, extraWhere = '1 = 1'): string {
  return `SELECT ${RECORD_SELECT[kind]}
    FROM resource r JOIN ${KIND_TABLE[kind]} t ON t.id = r.id
    WHERE r.kind = ? AND r.resref = ? COLLATE NOCASE AND ${extraWhere}
    LIMIT 1`;
}

/** Every manifest frame of one kind for a source file, in frame order. */
export function iconSql(): string {
  return `SELECT png_path, bam_resref, frame_index, frames, width, height
    FROM icon
    WHERE kind = ? AND source_resref = ? COLLATE NOCASE
    ORDER BY frame_index ASC`;
}

export function nameCountSql(): string {
  return `SELECT COUNT(*) AS n FROM resource
    WHERE kind = ? AND name IS NOT NULL
      AND name = (SELECT name FROM resource WHERE kind = ? AND resref = ? COLLATE NOCASE)`;
}
