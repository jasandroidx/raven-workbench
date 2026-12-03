/**
 * Clean-room Infinity Engine SPL v1 decoding and in-place patching.
 *
 * Written from the IESDP `file_formats/ie_formats/spl_v1.htm`: a **114-byte (0x72) header**,
 * then extended headers (40 bytes each) that describe the spell's scaling bands, then feature
 * blocks (48 bytes each) that describe its effects. Spells are the one resource this workbench
 * edits as bytes as well as text, so the decoder exposes the header fields a maker actually
 * changes and leaves every other byte alone.
 *
 * What this module does and does not do:
 *
 * - It reads and writes only the documented header fields (`SplFields`). Extended headers,
 *   feature blocks and every unidentified byte are copied verbatim, so a save can never silently
 *   drop a spell's effects. That also means this is not an effects editor: it does not parse
 *   feature blocks.
 * - `encodeSpl` is a patch, not a rebuild: offsets and counts are untouched, so the result keeps
 *   the source file's layout exactly. A caller that wants to change the effect list must edit
 *   the extended headers itself; nothing here pretends it can.
 * - Version 'V1  ' only. IWD2's 'V2.0' is a different header (130 bytes) and is refused by name.
 */
import { schoolLabel, spellTypeLabel } from '@/catalog/worker/labels';

/** SPL v1's main header. IESDP: "Header: Size=114 Bytes". */
export const SPL_HEADER_SIZE = 0x72;
/** One extended header ("ability") entry. IESDP: "Ext. Header: Size= 40 Bytes". */
export const SPL_EXTENDED_HEADER_SIZE = 0x28;
/** One feature block ("effect") entry. IESDP: "Feature Block: Size=48 Bytes". */
export const SPL_FEATURE_BLOCK_SIZE = 0x30;

const SIGNATURE = 'SPL ';
const VERSION_1 = 'V1  ';

const COMPLETION_SOUND_OFFSET = 0x10;
const TYPE_OFFSET = 0x1c;
const EXCLUSION_OFFSET = 0x1e;
const CASTING_GRAPHICS_OFFSET = 0x22;
const SCHOOL_OFFSET = 0x25;
const SECONDARY_TYPE_OFFSET = 0x27;
const LEVEL_OFFSET = 0x34;
const ICON_OFFSET = 0x3a;
const EXTENDED_OFFSET_OFFSET = 0x64;
const EXTENDED_COUNT_OFFSET = 0x68;
const FEATURE_TABLE_OFFSET = 0x6a;
const CASTING_FEATURE_OFFSET = 0x6e;
const CASTING_FEATURE_COUNT_OFFSET = 0x70;

const RESREF_LENGTH = 8;
const MAX_LEVEL = 9;

export class SplError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SplError';
  }
}

export type SplFields = {
  /** 0 special, 1 wizard, 2 priest, 3 psionic, 4 innate, 5 bard song. */
  type: number;
  /** Bitfield of excluded priest alignments and specialist schools. */
  exclusion: number;
  /** 0 none, 8–16 school glows, 17–34 sparkle fountains. */
  castingGraphics: number;
  /** Index into `mschool.2da` (BG2) or `school.2da` (IWD). */
  school: number;
  /** Index into `msectype.2da`. */
  secondaryType: number;
  /** 0–9; the header stores a dword. */
  level: number;
  /** Spellbook icon BAM resref, up to 8 characters. */
  icon: string;
  /** Completion sound resref, up to 8 characters. */
  completionSound: string;
};

export type SplSpell = {
  fields: SplFields;
  /** A copy of the source file, so encoding patches these exact bytes. */
  bytes: Uint8Array;
  warnings: string[];
};

export type SplKind = 'spl' | 'not-spl';

function need(data: Uint8Array, offset: number, size: number, what: string): void {
  if (offset < 0 || size < 0 || offset + size > data.length) {
    throw new SplError(
      `${what} lies outside the file: needs ${size} bytes at 0x${offset.toString(16).toUpperCase()}, file is ${data.length} bytes`,
    );
  }
}

function ascii(data: Uint8Array, at: number, length: number): string {
  let out = '';
  for (let index = 0; index < length; index += 1) out += String.fromCharCode(data[at + index] ?? 0);
  return out;
}

function readU8(data: Uint8Array, at: number): number {
  return data[at] ?? 0;
}

function readU16(data: Uint8Array, at: number): number {
  return (data[at] ?? 0) | ((data[at + 1] ?? 0) << 8);
}

function readU32(data: Uint8Array, at: number): number {
  return (
    ((data[at] ?? 0) | ((data[at + 1] ?? 0) << 8) | ((data[at + 2] ?? 0) << 16) | ((data[at + 3] ?? 0) << 24)) >>> 0
  );
}

function readResref(data: Uint8Array, at: number): string {
  let text = '';
  for (let index = 0; index < RESREF_LENGTH; index += 1) {
    const code = data[at + index] ?? 0;
    if (code === 0) break;
    text += String.fromCharCode(code);
  }
  return text.trimEnd();
}

function writeResref(out: Uint8Array, at: number, value: string, field: string): void {
  const text = value.trim();
  if (text.length > RESREF_LENGTH) {
    throw new SplError(
      `${field} '${text}' is ${text.length} characters; a resref holds at most ${RESREF_LENGTH}`,
    );
  }
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code > 0x7e) {
      throw new SplError(`${field} '${text}' has a non-printable or non-ASCII character at position ${index}`);
    }
  }
  out.fill(0, at, at + RESREF_LENGTH);
  for (let index = 0; index < text.length; index += 1) out[at + index] = text.charCodeAt(index);
}

/** Identify a file by its own header, without decoding anything. */
export function inspectSpl(bytes: Uint8Array): { kind: SplKind; signature: string; version: string; bytes: number } {
  const signature = bytes.length >= 4 ? ascii(bytes, 0, 4) : '';
  const version = bytes.length >= 8 ? ascii(bytes, 4, 4) : '';
  return {
    kind: signature === SIGNATURE && version === VERSION_1 ? 'spl' : 'not-spl',
    signature,
    version,
    bytes: bytes.length,
  };
}

export function decodeSpl(bytes: Uint8Array): SplSpell {
  const sniff = inspectSpl(bytes);
  if (sniff.signature !== SIGNATURE) {
    throw new SplError(
      `This is not a SPL: signature '${sniff.signature}', ${bytes.length} bytes. Expecting 'SPL ' and version 'V1  '.`,
    );
  }
  if (sniff.version !== VERSION_1) {
    throw new SplError(
      `SPL version '${sniff.version}' is not supported: this decoder reads v1 ('V1  '). IWD2's 'V2.0' is a 130-byte header, a different layout.`,
    );
  }
  need(bytes, 0, SPL_HEADER_SIZE, 'SPL v1 header');

  const extendedOffset = readU32(bytes, EXTENDED_OFFSET_OFFSET);
  const extendedCount = readU16(bytes, EXTENDED_COUNT_OFFSET);
  const featureTableOffset = readU32(bytes, FEATURE_TABLE_OFFSET);
  const castingOffset = readU16(bytes, CASTING_FEATURE_OFFSET);
  const castingCount = readU16(bytes, CASTING_FEATURE_COUNT_OFFSET);

  const warnings: string[] = [];
  if (extendedCount === 0) {
    if (bytes.length === SPL_HEADER_SIZE) {
      warnings.push('header only: the spell declares no extended headers, so it has no effects to cast');
    }
  } else {
    if (extendedOffset < SPL_HEADER_SIZE) {
      warnings.push(
        `extended headers start at 0x${extendedOffset.toString(16).toUpperCase()}, inside the ${SPL_HEADER_SIZE}-byte header`,
      );
    }
    const end = extendedOffset + extendedCount * SPL_EXTENDED_HEADER_SIZE;
    if (end > bytes.length) {
      warnings.push(
        `${extendedCount} extended header(s) from 0x${extendedOffset.toString(16).toUpperCase()} need ${end} bytes, file is ${bytes.length}`,
      );
    }
  }
  if (featureTableOffset > bytes.length) {
    warnings.push(
      `feature block table offset 0x${featureTableOffset.toString(16).toUpperCase()} is past the end of the ${bytes.length}-byte file`,
    );
  }
  // 0x6E is documented as the casting feature block *offset*, but it is only a word and
  // modders report it as an index into the feature table. The readings agree only when it is
  // a byte offset at or after that table, so only then is a range checked; the codec never
  // rewrites the field either way.
  if (castingCount > 0 && castingOffset >= featureTableOffset) {
    const end = castingOffset + castingCount * SPL_FEATURE_BLOCK_SIZE;
    if (end > bytes.length) {
      warnings.push(
        `${castingCount} casting feature block(s) from 0x${castingOffset.toString(16).toUpperCase()} need ${end} bytes, file is ${bytes.length}`,
      );
    }
  }

  return {
    fields: {
      type: readU16(bytes, TYPE_OFFSET),
      exclusion: readU32(bytes, EXCLUSION_OFFSET),
      castingGraphics: readU16(bytes, CASTING_GRAPHICS_OFFSET),
      school: readU8(bytes, SCHOOL_OFFSET),
      secondaryType: readU8(bytes, SECONDARY_TYPE_OFFSET),
      level: readU32(bytes, LEVEL_OFFSET),
      icon: readResref(bytes, ICON_OFFSET),
      completionSound: readResref(bytes, COMPLETION_SOUND_OFFSET),
    },
    bytes: new Uint8Array(bytes),
    warnings,
  };
}

function requireInteger(value: number, min: number, max: number, field: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new SplError(`${field} must be an integer ${min}..${max}, got ${String(value)}`);
  }
  return value;
}

/**
 * Copy the source file and patch only the documented header fields that differ. Unknown bytes,
 * unused resref padding, extended headers, feature blocks and every offset/count stay exactly
 * as they were; the export of an unedited spell is byte-identical to its source.
 */
export function encodeSpl(bytes: Uint8Array, fields: SplFields): Uint8Array {
  const sniff = inspectSpl(bytes);
  if (sniff.signature !== SIGNATURE || sniff.version !== VERSION_1) {
    throw new SplError(
      `cannot write a SPL from signature '${sniff.signature}' version '${sniff.version}': only 'SPL ' v1 ('V1  ') is written`,
    );
  }
  need(bytes, 0, SPL_HEADER_SIZE, 'SPL v1 header');

  const type = requireInteger(fields.type, 0, 0xffff, 'spell type');
  const exclusion = requireInteger(fields.exclusion, 0, 0xffff_ffff, 'exclusion flags');
  const castingGraphics = requireInteger(fields.castingGraphics, 0, 0xffff, 'casting graphics');
  const school = requireInteger(fields.school, 0, 0xff, 'school');
  const secondaryType = requireInteger(fields.secondaryType, 0, 0xff, 'secondary type');
  const level = requireInteger(fields.level, 0, 0xffff_ffff, 'spell level');
  // The UI edits 0–9, but a file that came with a larger level must still round-trip and
  // accept edits to other fields; only a *change* to the level has to be a playable value.
  if (level !== readU32(bytes, LEVEL_OFFSET)) {
    requireInteger(level, 0, MAX_LEVEL, 'spell level');
  }

  const out = new Uint8Array(bytes);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  // Write a field only when its decoded value changed. Real files leave bytes after a resref's
  // first NUL, and those are not part of the resref: an edit to the level must not normalise
  // an unused icon slot as a side effect.
  if (fields.completionSound.trim() !== readResref(bytes, COMPLETION_SOUND_OFFSET)) {
    writeResref(out, COMPLETION_SOUND_OFFSET, fields.completionSound, 'completion sound');
  }
  if (type !== readU16(bytes, TYPE_OFFSET)) view.setUint16(TYPE_OFFSET, type, true);
  if (exclusion !== readU32(bytes, EXCLUSION_OFFSET)) view.setUint32(EXCLUSION_OFFSET, exclusion, true);
  if (castingGraphics !== readU16(bytes, CASTING_GRAPHICS_OFFSET)) {
    view.setUint16(CASTING_GRAPHICS_OFFSET, castingGraphics, true);
  }
  if (school !== readU8(bytes, SCHOOL_OFFSET)) out[SCHOOL_OFFSET] = school;
  if (secondaryType !== readU8(bytes, SECONDARY_TYPE_OFFSET)) out[SECONDARY_TYPE_OFFSET] = secondaryType;
  if (level !== readU32(bytes, LEVEL_OFFSET)) view.setUint32(LEVEL_OFFSET, level, true);
  if (fields.icon.trim() !== readResref(bytes, ICON_OFFSET)) {
    writeResref(out, ICON_OFFSET, fields.icon, 'spellbook icon');
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------

export function splTypeLabel(value: number): string {
  // IESDP lists 5 (bard song) separately from the catalog's verified 0–4 map.
  if (value === 5) return 'Bard song';
  return spellTypeLabel(value) ?? `Type ${value}`;
}

export function splSchoolLabel(value: number): string {
  return schoolLabel(value) ?? `School ${value}`;
}

/**
 * Casting graphics, from IESDP's SPL v1 table. The nine school values are BG2's engine-side
 * numbering and do not follow `mschool.2da`'s order, so they are written out rather than
 * derived. IESDP leaves 8 unlabelled; the engine uses it for the non-specialist glow.
 */
const CASTING_LABELS: Record<number, string> = {
  0: 'No animation',
  8: 'General glow',
  9: 'Necromancy glow',
  10: 'Alteration glow',
  11: 'Enchantment glow',
  12: 'Abjuration glow',
  13: 'Illusion glow',
  14: 'Conjuration glow',
  15: 'Invocation glow',
  16: 'Divination glow',
  17: 'White sparks',
  18: 'Black sparks',
  19: 'White sparks',
  20: 'White sparks',
  21: 'White sparks',
  22: 'White → red sparks',
  23: 'White → purple/red sparks',
  24: 'White → red sparks',
  26: 'White sparks',
  32: 'White sparks',
  34: 'White sparks',
  56461: 'No animation',
  65535: 'No animation',
};

export function splCastingLabel(value: number): string {
  return CASTING_LABELS[value] ?? `Casting ${value}`;
}

/** `msectype.2da` order is not verified here, so only the sentinel is named. */
const SECONDARY_LABELS: Record<number, string> = {
  0: 'None',
};

export function splSecondaryLabel(value: number): string {
  return SECONDARY_LABELS[value] ?? `Secondary ${value}`;
}

// ---------------------------------------------------------------------------------------
// Extended parse interfaces (Task 2: SPL File Parser with Opcode Extraction)
// ---------------------------------------------------------------------------------------

/**
 * Complete SPL file structure with parsed header, feature blocks, and extended headers.
 * This provides a more complete view than SplSpell for tools that need to inspect
 * feature blocks and opcodes.
 */
export interface SplFile {
  header: SplHeader;
  featureBlocks: FeatureBlock[];
  extendedHeaders: ExtendedHeader[];
}

/**
 * Full SPL V1 header with all fields from IESDP specification.
 * Header size: 114 bytes (0x72).
 */
export interface SplHeader {
  signature: string;            // 'SPL ' (4 bytes)
  version: string;              // 'V1  ' (4 bytes)
  spellNameUnid: number;        // offset 0x0008 - strref (4 bytes)
  completionSound: string;      // offset 0x0010 - resref (8 bytes)
  flags: number;                // offset 0x0018 (4 bytes)
  spellType: number;            // offset 0x001c (2 bytes)
  exclusionFlags: number;       // offset 0x001e (4 bytes)
  castingGraphics: number;      // offset 0x0022 (2 bytes) - index into casting graphics table
  primaryType: number;          // offset 0x0025 (1 byte) - School
  secondaryType: number;        // offset 0x0027 (1 byte)
  spellLevel: number;           // offset 0x0034 (4 bytes)
  spellbookIcon: string;        // offset 0x003a - resref (8 bytes)
  descriptionUnid: number;      // offset 0x0050 - strref (4 bytes)
  descriptionId: number;        // offset 0x0054 - strref (4 bytes)
  extendedHeaderOffset: number; // offset 0x0064 (4 bytes)
  extendedHeaderCount: number;  // offset 0x0068 (2 bytes)
  featureBlockTableOffset: number; // offset 0x006a (4 bytes)
  castingFeatureBlockOffset: number; // offset 0x006e (2 bytes)
  castingFeatureBlockCount: number;  // offset 0x0070 (2 bytes)
}

/**
 * A single feature block (48 bytes each).
 * Feature blocks contain opcodes that define spell effects.
 */
export interface FeatureBlock {
  opcode: number;              // First byte of feature block (opcode number)
  parameters: number[];        // Remaining bytes as parameters
  resource?: string;           // If opcode references a resource (best-effort extraction)
}

/**
 * Extended header (40 bytes each).
 * Extended headers describe the spell's scaling bands and other metadata.
 */
export interface ExtendedHeader {
  // Extended header fields (40 bytes each)
  data: Uint8Array;
}

/**
 * Readable spell header information for display purposes.
 * Resolves strrefs and provides human-readable labels where possible.
 */
export interface SpellHeaderInfo {
  name: string;                // Resolved from strref (or placeholder)
  level: number;
  school: string;              // Primary type name (resolved label)
  castingTime: number;         // From header (if available - placeholder for now)
  range: number;               // From header (if available - placeholder for now)
  target: string;              // Target type description (placeholder)
  castingGraphics: string;     // Label for casting animation
  spellbookIcon: string;       // BAM resref for spellbook icon
  description: string;         // Resolved from strref (or placeholder)
  flags: number;
  spellType: number;
  spellTypeLabel: string;      // Human-readable spell type
  primaryTypeLabel: string;    // Human-readable school name
  secondaryTypeLabel: string;  // Human-readable secondary type
}

/**
 * Parse an SPL file from bytes.
 * Returns null for invalid files (wrong signature, version, or too small).
 *
 * @param bytes - The SPL file bytes
 * @returns SplFile with parsed header, feature blocks, and extended headers, or null if invalid
 */
export function parseSpl(bytes: Uint8Array): SplFile | null {
  // Validate minimum size for header
  if (bytes.length < SPL_HEADER_SIZE) {
    return null;
  }

  // Validate signature
  const signature = ascii(bytes, 0, 4);
  if (signature !== SIGNATURE) {
    return null;
  }

  // Validate version
  const version = ascii(bytes, 4, 4);
  if (version !== VERSION_1) {
    return null;
  }

  // Parse header fields
  const header: SplHeader = {
    signature,
    version,
    spellNameUnid: readU32(bytes, 0x0008),
    completionSound: readResref(bytes, 0x0010),
    flags: readU32(bytes, 0x0018),
    spellType: readU16(bytes, 0x001c),
    exclusionFlags: readU32(bytes, 0x001e),
    castingGraphics: readU16(bytes, 0x0022),
    primaryType: readU8(bytes, 0x0025),
    secondaryType: readU8(bytes, 0x0027),
    spellLevel: readU32(bytes, 0x0034),
    spellbookIcon: readResref(bytes, 0x003a),
    descriptionUnid: readU32(bytes, 0x0050),
    descriptionId: readU32(bytes, 0x0054),
    extendedHeaderOffset: readU32(bytes, 0x0064),
    extendedHeaderCount: readU16(bytes, 0x0068),
    featureBlockTableOffset: readU32(bytes, 0x006a),
    castingFeatureBlockOffset: readU16(bytes, 0x006e),
    castingFeatureBlockCount: readU16(bytes, 0x0070),
  };

  // Parse extended headers
  const extendedHeaders: ExtendedHeader[] = [];
  if (header.extendedHeaderCount > 0 && header.extendedHeaderOffset >= SPL_HEADER_SIZE) {
    const extStart = header.extendedHeaderOffset;
    const extSize = SPL_EXTENDED_HEADER_SIZE;

    for (let i = 0; i < header.extendedHeaderCount; i++) {
      const offset = extStart + i * extSize;
      if (offset + extSize <= bytes.length) {
        extendedHeaders.push({
          data: bytes.slice(offset, offset + extSize),
        });
      } else {
        // Partial extended header - include what we can
        const remaining = bytes.length - offset;
        if (remaining > 0) {
          extendedHeaders.push({
            data: bytes.slice(offset, bytes.length),
          });
        }
        break;
      }
    }
  }

  // Parse feature blocks
  const featureBlocks: FeatureBlock[] = [];

  // Parse feature block table
  if (header.featureBlockTableOffset > 0 && header.featureBlockTableOffset < bytes.length) {
    const fbStart = header.featureBlockTableOffset;
    const fbSize = SPL_FEATURE_BLOCK_SIZE;
    const availableBytes = bytes.length - fbStart;
    const blockCount = Math.min(
      Math.floor(availableBytes / fbSize),
      1000 // Reasonable limit to prevent infinite loops on corrupt files
    );

    for (let i = 0; i < blockCount; i++) {
      const offset = fbStart + i * fbSize;
      if (offset + fbSize <= bytes.length) {
        featureBlocks.push(parseFeatureBlock(bytes, offset));
      } else {
        break;
      }
    }
  }

  // Parse casting feature blocks
  if (header.castingFeatureBlockCount > 0 && header.castingFeatureBlockOffset > 0) {
    const castingStart = header.castingFeatureBlockOffset;
    const fbSize = SPL_FEATURE_BLOCK_SIZE;

    // Casting feature blocks can be at a byte offset or an index into the feature table
    // We'll try both interpretations
    let castingOffset = castingStart;

    // If castingOffset looks like an index (small number), treat it as index into feature table
    if (castingOffset < 100 && header.featureBlockTableOffset > 0) {
      // Treat as index into feature table
      const tableStart = header.featureBlockTableOffset;
      castingOffset = tableStart + castingOffset * fbSize;
    }

    const availableBytes = bytes.length - castingOffset;
    const blockCount = Math.min(
      Math.floor(availableBytes / fbSize),
      header.castingFeatureBlockCount
    );

    for (let i = 0; i < blockCount; i++) {
      const offset = castingOffset + i * fbSize;
      if (offset + fbSize <= bytes.length) {
        featureBlocks.push(parseFeatureBlock(bytes, offset));
      } else {
        break;
      }
    }
  }

  return {
    header,
    featureBlocks,
    extendedHeaders,
  };
}

/**
 * Parse a single feature block at the given offset.
 *
 * @param bytes - The SPL file bytes
 * @param offset - Byte offset to the feature block
 * @returns FeatureBlock with opcode and parameters
 */
function parseFeatureBlock(bytes: Uint8Array, offset: number): FeatureBlock {
  const opcode = bytes[offset] ?? 0;

  // Extract parameters (remaining bytes after opcode and record type)
  // Feature block structure:
  // - Byte 0: Opcode
  // - Byte 1: Record type
  // - Bytes 2-3: Parameter 1 (uint16)
  // - Bytes 4-5: Parameter 2 (uint16)
  // - Bytes 6-7: Parameter 3 (uint16)
  // - ... remaining bytes

  const parameters: number[] = [];

  // Add record type
  const recordType = bytes[offset + 1] ?? 0;
  parameters.push(recordType);

  // Add uint16 parameters (2 bytes each)
  const paramCount = (SPL_FEATURE_BLOCK_SIZE - 2) / 2;
  for (let i = 0; i < paramCount; i++) {
    const paramOffset = offset + 2 + (i * 2);
    if (paramOffset + 1 < bytes.length) {
      const param = readU16(bytes, paramOffset);
      parameters.push(param);
    }
  }

  // Try to extract resource reference if opcode suggests it
  // Some opcodes reference resources by index; we extract the potential resref
  // This is best-effort and may not always be accurate
  let resource: string | undefined;

  // Check if any parameter looks like a resref index
  // This is heuristic - real resource resolution requires game data
  if (parameters.length >= 2) {
    // Some opcodes store resource indices in specific parameter positions
    // We'll flag parameters that could be resource indices
    const potentialResrefIndex = parameters[1]; // Often the second parameter
    if (potentialResrefIndex > 0 && potentialResrefIndex < 10000) {
      // This is a placeholder - actual resolution needs game data
      resource = `[resource:${potentialResrefIndex}]`;
    }
  }

  return {
    opcode,
    parameters,
    resource,
  };
}

/**
 * Extract all opcode numbers from an SPL file's feature blocks.
 *
 * @param spl - The parsed SplFile
 * @returns Array of opcode numbers from all feature blocks
 */
export function getOpcodes(spl: SplFile): number[] {
  if (!spl) {
    return [];
  }

  return spl.featureBlocks.map(fb => fb.opcode);
}

/**
 * Extract readable spell header information.
 * Resolves strrefs to placeholder values (actual string resolution requires game data).
 *
 * @param spl - The parsed SplFile
 * @returns SpellHeaderInfo with readable fields, or null if spl is null
 */
export function getSpellHeaderInfo(spl: SplFile): SpellHeaderInfo | null {
  if (!spl) {
    return null;
  }

  const header = spl.header;

  // Resolve spell name (strref - placeholder without game data)
  const name = resolveStrrefPlaceholder(header.spellNameUnid);

  // Resolve description (strref - placeholder without game data)
  const description = resolveStrrefPlaceholder(header.descriptionUnid);

  // Get school label
  const school = splSchoolLabel(header.primaryType);

  // Get spell type label
  const spellTypeLabel = splTypeLabel(header.spellType);

  // Get secondary type label
  const secondaryTypeLabel = splSecondaryLabel(header.secondaryType);

  // Get casting graphics label
  const castingGraphics = splCastingLabel(header.castingGraphics);

  return {
    name,
    level: header.spellLevel,
    school,
    castingTime: 0, // Placeholder - not in SPL header
    range: 0,       // Placeholder - not in SPL header
    target: 'Unknown', // Placeholder - target type not directly in header
    castingGraphics,
    spellbookIcon: header.spellbookIcon || 'NONE',
    description,
    flags: header.flags,
    spellType: header.spellType,
    spellTypeLabel,
    primaryTypeLabel: school,
    secondaryTypeLabel,
  };
}

/**
 * Create a placeholder string for an unresolved strref.
 * Without access to the game's string tables, we cannot resolve strrefs to actual text.
 *
 * @param strref - The strref value
 * @returns A placeholder string indicating the strref value
 */
function resolveStrrefPlaceholder(strref: number): string {
  // strref of -1 (0xFFFFFFFF) or 0 typically means "no string"
  if (strref === 0xFFFFFFFF || strref === 0) {
    return '[unnamed]';
  }

  // Return a placeholder with the strref value
  return `[strref:${strref}]`;
}
