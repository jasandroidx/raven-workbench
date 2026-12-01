/**
 * Header contracts and row parsing. Files are identified by the columns they carry,
 * never by their filename: the manifest extension already proved a label can lie.
 */
import Papa from 'papaparse';
import { CatalogError } from './errors';
import {
  alignmentLabel,
  classLabel,
  itemTypeLabel,
  raceLabel,
  schoolLabel,
  spellTypeLabel,
} from './labels';
import {
  ATTACKS_SENTINEL,
  RESREF_PATTERN,
  type DamageParts,
  type EffectBlock,
  extensionOf,
  normalizeResref,
  optionalInt,
  optionalText,
  parseDamage,
  parseEffects,
  signedByte,
  stripExtension,
} from './normalize';

export type Role = 'creature' | 'item' | 'spell' | 'animation' | 'icon';

type Contract = { role: Role; required: string[]; headerSize: number };

/** Required subset, in the plan's order. Extra columns are allowed and recorded. */
export const CONTRACTS: Contract[] = [
  {
    role: 'creature',
    headerSize: 44,
    required: [
      'file',
      'name',
      'hp',
      'ac',
      'ac_nat',
      'thac0',
      'attacks',
      'class',
      'race',
      'alignment',
      'kit',
    ],
  },
  {
    role: 'item',
    headerSize: 9,
    required: ['file', 'name', 'type', 'min_level', 'price', 'stack', 'weight', 'enchant', 'damage'],
  },
  {
    role: 'spell',
    headerSize: 8,
    required: ['file', 'name', 'type', 'school', 'level', 'cast_time', 'range', 'effects'],
  },
  { role: 'animation', headerSize: 4, required: ['resref', 'source_file', 'frames', 'cycles'] },
  {
    role: 'icon',
    headerSize: 7,
    required: ['png', 'resref', 'kind', 'source', 'name', 'frames', 'size'],
  },
];

export type RawRow = Record<string, string>;

export type CreatureRecord = {
  kind: 'creature';
  resref: string;
  name: string | null;
  xp: number | null;
  gold: number | null;
  hp: number | null;
  ac: number | null;
  acNat: number | null;
  thac0: number | null;
  thac0Raw: number | null;
  attacks: number | null;
  attacksRaw: number | null;
  saves: [number | null, number | null, number | null, number | null, number | null];
  resistances: [
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
  ];
  levels: [number | null, number | null, number | null];
  attributes: [number | null, number | null, number | null, number | null, number | null, number | null];
  morale: number | null;
  ea: string | null;
  general: string | null;
  race: string | null;
  raceLabel: string | null;
  class: string | null;
  classLabel: string | null;
  specific: string | null;
  gender: string | null;
  alignment: string | null;
  alignmentLabel: string | null;
  kit: string | null;
  deathvar: string | null;
  dialog: string | null;
  script: string | null;
  hasName: number;
  raw: RawRow;
};

export type ItemRecord = {
  kind: 'item';
  resref: string;
  name: string | null;
  typeCode: number | null;
  typeLabel: string | null;
  price: number | null;
  stack: number | null;
  weight: number | null;
  enchant: number | null;
  damage: string | null;
  damageParts: DamageParts | null;
  minLevel: number | null;
  hasName: number;
  raw: RawRow;
};

export type SpellRecord = {
  kind: 'spell';
  resref: string;
  name: string | null;
  spellType: number | null;
  typeLabel: string | null;
  school: number | null;
  schoolLabel: string | null;
  spellLevel: number | null;
  castTime: number | null;
  castRange: number | null;
  effects: EffectBlock[];
  hasName: number;
  raw: RawRow;
};

export type AnimationRecord = {
  kind: 'animation';
  resref: string;
  name: null;
  frames: number;
  cycles: number;
  sourceLabel: string | null;
  extensionLabel: string | null;
  raw: RawRow;
};

/**
 * An icon-manifest row. Not a browsable resource: it attaches to the item or spell file
 * it draws. `sourceResref` is the manifest's `source` column (the .itm/.spl); `resref`
 * is the BAM the frames were decoded from, and the two are not interchangeable.
 */
export type IconRecord = {
  kind: 'icon';
  resref: string;
  sourceResref: string;
  iconKind: string;
  pngPath: string;
  frameIndex: number;
  frames: number;
  width: number | null;
  height: number | null;
};

export type AnyRecord =
  | CreatureRecord
  | ItemRecord
  | SpellRecord
  | AnimationRecord
  | IconRecord;

export type ParsedFile = {
  role: Role;
  fileName: string;
  header: string[];
  rowsRead: number;
  rows: AnyRecord[];
  rejected: { role: Role; line: number; reason: string }[];
};

export type ParsedPack = {
  files: ParsedFile[];
  rejected: { role: Role; line: number; reason: string }[];
};

export function identifyRole(headers: string[]): Role | null {
  const set = new Set(headers.map((h) => h.trim().toLowerCase()).filter(Boolean));
  const matches = CONTRACTS.filter((contract) =>
    contract.required.every((column) => set.has(column)),
  );
  if (matches.length > 1) {
    throw new CatalogError(
      'ambiguous-file',
      `A file matches more than one data contract (${matches.map((m) => m.role).join(', ')}).`,
      `header: ${headers.join(',')}`,
    );
  }
  return matches[0]?.role ?? null;
}

type ParseOptions = {
  onProgress?: (done: number, total: number) => void;
};

export function parsePack(
  files: { name: string; text: string }[],
  options: ParseOptions = {},
): ParsedPack {
  const parsed: ParsedFile[] = [];
  const seenRoles = new Map<Role, string>();
  let unmatched: { name: string; header: string[] } | null = null;
  let done = 0;

  for (const file of files) {
    done += 1;
    options.onProgress?.(done, files.length);

    const result = Papa.parse<RawRow>(file.text, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (header) => header.trim(),
    });
    const header = (result.meta.fields ?? []).map((field) => field.trim());
    if (header.length === 0) continue;

    let role: Role | null;
    try {
      role = identifyRole(header);
    } catch (error) {
      if (error instanceof CatalogError) throw error;
      throw error;
    }
    if (!role) {
      unmatched ??= { name: file.name, header };
      continue;
    }

    const previous = seenRoles.get(role);
    if (previous) {
      throw new CatalogError(
        'ambiguous-role',
        `Two files claim the ${role} role: "${previous}" and "${file.name}".`,
        'Keep one file per role in the pack folder.',
      );
    }
    seenRoles.set(role, file.name);

    const rows = result.data.filter((row) => Object.keys(row).length > 0);
    parsed.push(buildFile(role, file.name, header, rows));
  }

  const required: Role[] = ['creature', 'item', 'spell', 'animation'];
  const missing = required.filter((role) => !seenRoles.has(role));
  if (missing.length > 0) {
    if (parsed.length === 0) {
      const header = unmatched?.header ?? [];
      throw new CatalogError(
        'not-a-pack',
        'That folder does not contain the four data files this browser needs.',
        header.length
          ? `first CSV header: ${header.slice(0, 12).join(',')}${header.length > 12 ? '…' : ''}`
          : 'No CSV with a recognised header was found.',
      );
    }
    throw new CatalogError(
      'incomplete-pack',
      `This pack is missing: ${missing.join(', ')}.`,
      `found roles: ${[...seenRoles.keys()].join(', ')}`,
    );
  }

  const rejected = parsed.flatMap((file) => file.rejected);
  for (const file of parsed) {
    if (file.role === 'icon') continue;
    const allowed = Math.floor(file.rowsRead * 0.01);
    if (file.rejected.length > allowed) {
      throw new CatalogError(
        'row-rejected',
        `${file.rejected.length} of ${file.rowsRead} ${file.role} rows could not be read; more than 1%.`,
        file.rejected
          .slice(0, 5)
          .map((r) => `line ${r.line}: ${r.reason}`)
          .join(' | '),
      );
    }
  }

  return { files: parsed, rejected };
}

function buildFile(role: Role, fileName: string, header: string[], rows: RawRow[]): ParsedFile {
  if (role === 'icon') return buildIconFile(fileName, header, rows);

  const out: AnyRecord[] = [];
  const rejected: ParsedFile['rejected'] = [];
  const seen = new Set<string>();

  rows.forEach((row, index) => {
    const line = index + 2;
    const rawResref = role === 'animation' ? row.resref : row.file;
    if (!rawResref) {
      rejected.push({ role, line, reason: 'missing resref' });
      return;
    }
    const resref = normalizeResref(rawResref);
    if (!RESREF_PATTERN.test(resref)) {
      rejected.push({ role, line, reason: `invalid resref "${rawResref}"` });
      return;
    }
    if (seen.has(resref)) {
      rejected.push({ role, line, reason: `duplicate resref ${resref}` });
      return;
    }
    seen.add(resref);

    try {
      out.push(buildRecord(role, resref, row));
    } catch (error) {
      rejected.push({
        role,
        line,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  });

  return { role, fileName, header, rowsRead: rows.length, rows: out, rejected };
}

/**
 * The frame index is the row's position within its (kind, source) set, not a guess from
 * the PNG's filename: the manifest lists f0 before f1 for every icon in this extraction.
 */
function buildIconFile(fileName: string, header: string[], rows: RawRow[]): ParsedFile {
  const out: IconRecord[] = [];
  const rejected: ParsedFile['rejected'] = [];
  const frameCounters = new Map<string, number>();

  rows.forEach((row, index) => {
    const line = index + 2;
    const source = optionalText(row.source);
    const pngPath = optionalText(row.png);
    if (!source || !pngPath) {
      rejected.push({ role: 'icon', line, reason: 'icon row without a source file or PNG' });
      return;
    }
    const sourceResref = normalizeResref(source);
    if (!RESREF_PATTERN.test(sourceResref)) {
      rejected.push({ role: 'icon', line, reason: `invalid source resref "${source}"` });
      return;
    }
    const iconKind = optionalText(row.kind) ?? 'unknown';
    const key = `${iconKind}|${sourceResref}`;
    const frameIndex = frameCounters.get(key) ?? 0;
    frameCounters.set(key, frameIndex + 1);

    const size = optionalText(row.size);
    const measured = size ? /^(\d+)\s*x\s*(\d+)$/i.exec(size) : null;
    out.push({
      kind: 'icon',
      resref: normalizeResref(optionalText(row.resref) ?? source),
      sourceResref,
      iconKind,
      pngPath,
      frameIndex,
      frames: optionalInt(row.frames) ?? 1,
      width: measured ? Number(measured[1]) : null,
      height: measured ? Number(measured[2]) : null,
    });
  });

  return { role: 'icon', fileName, header, rowsRead: rows.length, rows: out, rejected };
}

function str(row: RawRow, key: string): string | null {
  return optionalText(row[key]);
}

function int(row: RawRow, key: string): number | null {
  return optionalInt(row[key]);
}

function buildRecord(role: Role, resref: string, row: RawRow): AnyRecord {
  switch (role) {
    case 'creature':
      return buildCreature(resref, row);
    case 'item':
      return buildItem(resref, row);
    case 'spell':
      return buildSpell(resref, row);
    case 'animation':
      return buildAnimation(resref, row);
    case 'icon':
      throw new Error('icon rows are recorded, not ingested');
  }
}

function buildCreature(resref: string, row: RawRow): CreatureRecord {
  const name = str(row, 'name');
  const thac0Raw = int(row, 'thac0');
  const attacksRaw = int(row, 'attacks');
  const classValue = str(row, 'class');
  const raceValue = str(row, 'race');
  const alignmentValue = str(row, 'alignment');

  return {
    kind: 'creature',
    resref,
    name,
    xp: int(row, 'xp'),
    gold: int(row, 'gold'),
    hp: int(row, 'hp'),
    ac: int(row, 'ac'),
    acNat: int(row, 'ac_nat'),
    thac0: signedByte(thac0Raw),
    thac0Raw,
    attacks: attacksRaw === ATTACKS_SENTINEL ? null : attacksRaw,
    attacksRaw,
    saves: [
      int(row, 'save_death'),
      int(row, 'save_wand'),
      int(row, 'save_poly'),
      int(row, 'save_breath'),
      int(row, 'save_spell'),
    ],
    resistances: [
      signedByte(int(row, 'res_fire')),
      signedByte(int(row, 'res_cold')),
      signedByte(int(row, 'res_elec')),
      signedByte(int(row, 'res_acid')),
      signedByte(int(row, 'res_magic')),
      signedByte(int(row, 'res_slash')),
      signedByte(int(row, 'res_crush')),
      signedByte(int(row, 'res_pierce')),
      signedByte(int(row, 'res_missile')),
    ],
    levels: [int(row, 'level1'), int(row, 'level2'), int(row, 'level3')],
    attributes: [
      int(row, 'str'),
      int(row, 'dex'),
      int(row, 'con'),
      int(row, 'int'),
      int(row, 'wis'),
      int(row, 'cha'),
    ],
    morale: int(row, 'morale'),
    ea: str(row, 'ea'),
    general: str(row, 'general'),
    race: raceValue,
    raceLabel: raceLabel(raceValue),
    class: classValue,
    classLabel: classLabel(classValue),
    specific: str(row, 'specific'),
    gender: str(row, 'gender'),
    alignment: alignmentValue,
    alignmentLabel: alignmentLabel(alignmentValue),
    kit: str(row, 'kit'),
    deathvar: str(row, 'deathvar'),
    dialog: str(row, 'dialog'),
    script: str(row, 'script'),
    hasName: name ? 1 : 0,
    raw: row,
  };
}

function buildItem(resref: string, row: RawRow): ItemRecord {
  const name = str(row, 'name');
  const typeCode = int(row, 'type');
  const damage = str(row, 'damage');

  return {
    kind: 'item',
    resref,
    name,
    typeCode,
    typeLabel: itemTypeLabel(typeCode),
    price: int(row, 'price'),
    stack: int(row, 'stack'),
    weight: int(row, 'weight'),
    enchant: int(row, 'enchant'),
    damage,
    damageParts: parseDamage(damage),
    minLevel: int(row, 'min_level'),
    hasName: name ? 1 : 0,
    raw: row,
  };
}

function buildSpell(resref: string, row: RawRow): SpellRecord {
  const name = str(row, 'name');
  const spellType = int(row, 'type');
  const school = int(row, 'school');
  const effects = parseEffects(row.effects);

  return {
    kind: 'spell',
    resref,
    name,
    spellType,
    typeLabel: spellTypeLabel(spellType),
    school,
    schoolLabel: schoolLabel(school),
    spellLevel: int(row, 'level'),
    castTime: int(row, 'cast_time'),
    castRange: int(row, 'range'),
    effects,
    hasName: name ? 1 : 0,
    raw: row,
  };
}

function buildAnimation(resref: string, row: RawRow): AnimationRecord {
  const sourceLabel = str(row, 'source_file');
  const frames = int(row, 'frames');
  const cycles = int(row, 'cycles');
  if (frames === null || cycles === null) {
    throw new Error('animation row without frames or cycles');
  }
  return {
    kind: 'animation',
    resref,
    name: null,
    frames,
    cycles,
    sourceLabel,
    extensionLabel: sourceLabel ? extensionOf(sourceLabel) : null,
    raw: row,
  };
}

/** `creatures.csv` → `creatures`; kept only for error copy, never for identification. */
export function baseName(file: string): string {
  return stripExtension(file.split(/[\\/]/).pop() ?? file);
}
