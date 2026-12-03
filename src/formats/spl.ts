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
