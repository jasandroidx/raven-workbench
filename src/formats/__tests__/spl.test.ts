import { describe, expect, it } from 'vitest';
import {
  decodeSpl,
  encodeSpl,
  inspectSpl,
  SPL_EXTENDED_HEADER_SIZE,
  SPL_FEATURE_BLOCK_SIZE,
  SPL_HEADER_SIZE,
  SplError,
  splCastingLabel,
  splSchoolLabel,
  splSecondaryLabel,
  splTypeLabel,
  type SplFields,
} from '@/formats/spl';

const FIELDS: SplFields = {
  type: 2,
  exclusion: 0x1020_3040,
  castingGraphics: 15,
  school: 6,
  secondaryType: 3,
  level: 7,
  icon: 'SPRICON',
  completionSound: 'SNDCHM01',
};

/** The byte ranges `encodeSpl` is allowed to touch. */
const DOCUMENTED: [number, number][] = [
  [0x10, 8], // completion sound
  [0x1c, 2], // type
  [0x1e, 4], // exclusion flags
  [0x22, 2], // casting graphics
  [0x25, 1], // school
  [0x27, 1], // secondary type
  [0x34, 4], // level
  [0x3a, 8], // spellbook icon
];

function isDocumented(offset: number): boolean {
  return DOCUMENTED.some(([start, size]) => offset >= start && offset < start + size);
}

/**
 * A synthetic SPL v1 built from the documented layout: 114-byte header, one 40-byte extended
 * header, one 48-byte feature block. Every byte starts as a position pattern, so a test can
 * prove which bytes the encoder touched.
 */
function fixture(
  options: {
    fields?: Partial<SplFields>;
    extendedCount?: number;
    castingCount?: number;
    /** Header only, with no extended header and no feature block. */
    headerOnly?: boolean;
    /** Force a byte offset for the casting feature blocks. */
    castingOffset?: number;
  } = {},
): Uint8Array {
  const headerOnly = options.headerOnly ?? false;
  const extendedCount = headerOnly ? 0 : options.extendedCount ?? 1;
  const castingCount = headerOnly ? 0 : options.castingCount ?? 1;
  const extendedOffset = headerOnly ? 0 : SPL_HEADER_SIZE;
  const featureOffset = headerOnly ? 0 : SPL_HEADER_SIZE + SPL_EXTENDED_HEADER_SIZE;
  const length = headerOnly
    ? SPL_HEADER_SIZE
    : SPL_HEADER_SIZE + SPL_EXTENDED_HEADER_SIZE + SPL_FEATURE_BLOCK_SIZE;

  const out = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) out[index] = index & 0xff;

  out.set(new TextEncoder().encode('SPL '), 0);
  out.set(new TextEncoder().encode('V1  '), 4);
  const view = new DataView(out.buffer);
  view.setUint32(0x64, extendedOffset, true);
  view.setUint16(0x68, extendedCount, true);
  view.setUint32(0x6a, featureOffset, true);
  view.setUint16(0x6e, options.castingOffset ?? featureOffset, true);
  view.setUint16(0x70, castingCount, true);

  const fields = { ...FIELDS, ...options.fields };
  writeResref(out, 0x10, fields.completionSound);
  view.setUint16(0x1c, fields.type, true);
  view.setUint32(0x1e, fields.exclusion, true);
  view.setUint16(0x22, fields.castingGraphics, true);
  out[0x25] = fields.school;
  out[0x27] = fields.secondaryType;
  view.setUint32(0x34, fields.level, true);
  writeResref(out, 0x3a, fields.icon);

  if (!headerOnly) {
    out.fill(0xa0, SPL_HEADER_SIZE, SPL_HEADER_SIZE + SPL_EXTENDED_HEADER_SIZE);
    out.fill(0xb0, featureOffset, featureOffset + SPL_FEATURE_BLOCK_SIZE);
  }
  return out;
}

function writeResref(out: Uint8Array, at: number, value: string): void {
  out.fill(0, at, at + 8);
  for (let index = 0; index < value.length; index += 1) out[at + index] = value.charCodeAt(index);
}

function expectOutsideDocumented(actual: Uint8Array, original: Uint8Array): void {
  expect(actual.length).toBe(original.length);
  for (let offset = 0; offset < original.length; offset += 1) {
    if (isDocumented(offset)) continue;
    expect(`${offset.toString(16)}:${actual[offset]}`).toBe(`${offset.toString(16)}:${original[offset]}`);
  }
}

describe('SPL v1 constants', () => {
  it('uses the documented header, extended header and feature block sizes', () => {
    expect(SPL_HEADER_SIZE).toBe(114);
    expect(SPL_EXTENDED_HEADER_SIZE).toBe(40);
    expect(SPL_FEATURE_BLOCK_SIZE).toBe(48);
  });
});

describe('decodeSpl / inspectSpl', () => {
  it('reads every documented header field from a real-layout file', () => {
    const spell = decodeSpl(fixture());
    expect(spell.fields).toEqual(FIELDS);
    expect(spell.bytes.length).toBe(0x72 + 40 + 48);
    expect(spell.warnings).toEqual([]);
  });

  it('identifies a SPL by signature and version, and a non-SPL without decoding it', () => {
    const bytes = fixture();
    expect(inspectSpl(bytes)).toMatchObject({ kind: 'spl', signature: 'SPL ', version: 'V1  ', bytes: bytes.length });
    const bam = new Uint8Array([66, 65, 77, 32, 86, 49, 32, 32, 1, 0, 1, 0]);
    expect(inspectSpl(bam)).toMatchObject({ kind: 'not-spl', signature: 'BAM ' });
  });

  it('keeps resrefs to the first NUL and trims trailing space', () => {
    const bytes = fixture({ fields: { icon: 'ABC', completionSound: 'XYZ' } });
    const spell = decodeSpl(bytes);
    expect(spell.fields.icon).toBe('ABC');
    expect(spell.fields.completionSound).toBe('XYZ');
  });

  it('warns about a header-only spell and an extended-header range past the end', () => {
    expect(decodeSpl(fixture({ headerOnly: true })).warnings.join(' ')).toMatch(/header only/);
    const overrun = decodeSpl(fixture({ extendedCount: 5 }));
    expect(overrun.warnings.join(' ')).toMatch(/need \d+ bytes, file is \d+/);
    const casting = decodeSpl(fixture({ castingCount: 2 }));
    expect(casting.warnings.join(' ')).toMatch(/casting feature block/);
  });
});

describe('encodeSpl', () => {
  it('patches only the documented fields and leaves extended headers untouched', () => {
    const original = fixture();
    const changed: SplFields = {
      type: 5,
      exclusion: 0xdead_beef,
      castingGraphics: 12,
      school: 1,
      secondaryType: 9,
      level: 3,
      icon: 'NEWICON1',
      completionSound: 'NEWSND01',
    };
    const out = encodeSpl(original, changed);
    const reread = decodeSpl(out);
    expect(reread.fields).toEqual(changed);
    expectOutsideDocumented(out, original);
    // The extended header and feature block are still the fixture's fill bytes.
    expect(out.subarray(0x72, 0x72 + 40).every((byte) => byte === 0xa0)).toBe(true);
    expect(out.subarray(0x9a, 0x9a + 48).every((byte) => byte === 0xb0)).toBe(true);
  });

  it('round-trips byte-for-byte when the fields are unchanged', () => {
    const original = fixture();
    const out = encodeSpl(decodeSpl(original).bytes, decodeSpl(original).fields);
    expect(Array.from(out)).toEqual(Array.from(original));
  });

  it('leaves unused resref padding alone so a level edit changes only the level', () => {
    const bytes = fixture();
    // Real files (e.g. BG2's SPCL221) leave bytes after the first NUL in an unused resref
    // slot. The decoded field is empty, but the slot is not zero and must survive an export.
    bytes.set([0, 0, 0, 0x68, 0x86, 0x40, 0, 5], 0x10);
    bytes.set([0, 0, 0, 0x68, 0x86, 0x40, 0, 5], 0x3a);
    const decoded = decodeSpl(bytes);
    expect(decoded.fields.completionSound).toBe('');
    expect(decoded.fields.icon).toBe('');

    const untouched = encodeSpl(bytes, decoded.fields);
    expect(Array.from(untouched)).toEqual(Array.from(bytes));

    const edited = encodeSpl(bytes, { ...decoded.fields, level: 4 });
    const changed: number[] = [];
    for (let at = 0; at < bytes.length; at += 1) if (bytes[at] !== edited[at]) changed.push(at);
    expect(changed).toEqual([0x34]);
  });

  it('round-trips an out-of-range level but refuses to set one', () => {
    const bytes = fixture({ fields: { level: 12 } });
    const decoded = decodeSpl(bytes);
    expect(decoded.fields.level).toBe(12);
    expect(Array.from(encodeSpl(bytes, decoded.fields))).toEqual(Array.from(bytes));
    expect(() => encodeSpl(bytes, { ...decoded.fields, level: 10 })).toThrow(SplError);
    expect(decodeSpl(encodeSpl(bytes, { ...decoded.fields, level: 9 })).fields.level).toBe(9);
  });

  it('does not mutate the buffer it was given', () => {
    const original = fixture();
    const snapshot = Array.from(original);
    encodeSpl(original, { ...FIELDS, level: 1, icon: 'OTHER' });
    expect(Array.from(original)).toEqual(snapshot);
  });

  it('refuses a level above 9, a 9-character resref and a non-ASCII resref', () => {
    const bytes = fixture();
    expect(() => encodeSpl(bytes, { ...FIELDS, level: 10 })).toThrow(SplError);
    expect(() => encodeSpl(bytes, { ...FIELDS, level: 10 })).toThrow(/spell level must be an integer 0\.\.9/);
    expect(() => encodeSpl(bytes, { ...FIELDS, icon: 'NINECHARS' })).toThrow(/at most 8/);
    expect(() => encodeSpl(bytes, { ...FIELDS, completionSound: 'SNDÉ' })).toThrow(/non-ASCII/);
  });
});

describe('refusals', () => {
  it('names the signature it found', () => {
    const bytes = fixture();
    bytes.set(new TextEncoder().encode('ITM '), 0);
    expect(() => decodeSpl(bytes)).toThrow(SplError);
    expect(() => decodeSpl(bytes)).toThrow(/signature 'ITM '/);
  });

  it('refuses a version other than v1 by name', () => {
    const bytes = fixture();
    bytes.set(new TextEncoder().encode('V2.0'), 4);
    expect(() => decodeSpl(bytes)).toThrow(/version 'V2\.0'/);
    expect(() => encodeSpl(bytes, FIELDS)).toThrow(/only 'SPL ' v1/);
  });

  it('refuses a truncated header and says how many bytes it needed', () => {
    const bytes = fixture().subarray(0, 0x52);
    expect(() => decodeSpl(bytes)).toThrow(/needs 114 bytes/);
  });
});

describe('labels', () => {
  it('names the verified type, school and casting values and falls back explicitly', () => {
    expect(splTypeLabel(1)).toBe('Wizard');
    expect(splTypeLabel(5)).toBe('Bard song');
    expect(splTypeLabel(12)).toBe('Type 12');
    expect(splSchoolLabel(6)).toBe('Invocation');
    expect(splSchoolLabel(9)).toBe('Generalist');
    expect(splSchoolLabel(14)).toBe('School 14');
    expect(splCastingLabel(0)).toBe('No animation');
    expect(splCastingLabel(15)).toBe('Invocation glow');
    expect(splCastingLabel(22)).toBe('White → red sparks');
    expect(splCastingLabel(99)).toBe('Casting 99');
    expect(splSecondaryLabel(0)).toBe('None');
    expect(splSecondaryLabel(4)).toBe('Secondary 4');
  });
});

// ---------------------------------------------------------------------------------------
// Task 2: SPL File Parser with Opcode Extraction tests
// ---------------------------------------------------------------------------------------

import {
  parseSpl,
  getOpcodes,
  getSpellHeaderInfo,
} from '@/formats/spl';

describe('parseSpl - Task 2 interfaces', () => {
  it('returns null for invalid signature', () => {
    const invalidBytes = Uint8Array.from([0x00, 0x00, 0x00, 0x00]); // Wrong signature
    expect(parseSpl(invalidBytes)).toBeNull();
  });

  it('returns null for invalid version', () => {
    const bytes = new Uint8Array(114);
    bytes.set(new TextEncoder().encode('SPL '), 0);
    bytes.set(new TextEncoder().encode('V2.0'), 4);
    expect(parseSpl(bytes)).toBeNull();
  });

  it('returns null for file too small', () => {
    const smallBytes = Uint8Array.from([0x53, 0x50, 0x4c, 0x20]); // 'SPL ' but only 4 bytes
    expect(parseSpl(smallBytes)).toBeNull();
  });

  it('parses a minimal SPL header correctly', () => {
    // Create a minimal SPL with just the 114-byte header
    const bytes = createMinimalSplFile();
    const spl = parseSpl(bytes);

    expect(spl).not.toBeNull();
    expect(spl!.header.signature).toBe('SPL ');
    expect(spl!.header.version).toBe('V1  ');
    expect(spl!.header.spellLevel).toBe(1);
    expect(spl!.header.primaryType).toBe(1); // Evocation
    expect(spl!.header.completionSound).toBe('SNDCHM01');
    expect(spl!.header.spellbookIcon).toBe('SPRICON');
    expect(spl!.featureBlocks).toHaveLength(0);
    expect(spl!.extendedHeaders).toHaveLength(0);
  });

  it('parses feature blocks from a complete SPL file', () => {
    const spl = createSplWithFeatureBlocks();
    const parsed = parseSpl(spl.bytes);

    expect(parsed).not.toBeNull();
    expect(parsed!.featureBlocks).toHaveLength(2);

    // Check first feature block
    const fb1 = parsed!.featureBlocks[0];
    expect(fb1.opcode).toBe(67); // Summon creature
    expect(fb1.parameters.length).toBeGreaterThan(0);

    // Check second feature block
    const fb2 = parsed!.featureBlocks[1];
    expect(fb2.opcode).toBe(127); // Summon from 2DA
  });

  it('parses extended headers', () => {
    const spl = createSplWithExtendedHeaders();
    const parsed = parseSpl(spl.bytes);

    expect(parsed).not.toBeNull();
    expect(parsed!.extendedHeaders).toHaveLength(1);
    expect(parsed!.extendedHeaders[0].data.length).toBe(40); // SPL_EXTENDED_HEADER_SIZE
  });

  it('extracts opcodes correctly', () => {
    const spl = createSplWithFeatureBlocks();
    const parsed = parseSpl(spl.bytes);
    const opcodes = getOpcodes(parsed!);

    expect(opcodes).toEqual([67, 127]);
  });

  it('extracts opcodes from both regular and casting feature blocks', () => {
    const spl = createSplWithCastingFeatureBlocks();
    const parsed = parseSpl(spl.bytes);
    const opcodes = getOpcodes(parsed!);

    // Should include opcodes from both feature block table and casting feature blocks
    expect(opcodes.length).toBeGreaterThanOrEqual(2);
    expect(opcodes).toContain(67); // From feature block table
    expect(opcodes).toContain(218); // From casting feature blocks (stoneskin)
  });

  it('returns empty array for opcodes when no feature blocks', () => {
    const spl = createMinimalSplFile();
    const parsed = parseSpl(spl);
    const opcodes = getOpcodes(parsed!);

    expect(opcodes).toEqual([]);
  });

  it('spell header info extracts readable fields', () => {
    const spl = createSplWithFeatureBlocks();
    const parsed = parseSpl(spl.bytes);
    const info = getSpellHeaderInfo(parsed!);

    expect(info).not.toBeNull();
    expect(info!.level).toBe(1);
    expect(info!.school).toBe('Abjuration'); // Primary type 1
    expect(info!.spellTypeLabel).toBe('Wizard'); // Type 1
    expect(info!.castingGraphics).toBe('No animation'); // Casting graphics 0
    expect(info!.spellbookIcon).toBe('SPRICON');
    expect(info!.name).toMatch(/\[strref:\d+\]/); // Placeholder for unresolved strref
    expect(info!.description).toMatch(/\[strref:\d+\]/); // Placeholder for unresolved strref
  });

  it('spell header info handles unresolved strrefs gracefully', () => {
    const spl = createSplWithFeatureBlocks();
    const parsed = parseSpl(spl.bytes);
    const info = getSpellHeaderInfo(parsed!);

    expect(info).not.toBeNull();
    // Strrefs that can't be resolved should use placeholder values
    expect(info!.name).not.toBe('');
    expect(info!.description).not.toBe('');
  });

  it('spell header info returns null for null input', () => {
    // @ts-expect-error - Testing null input behavior
    const info = getSpellHeaderInfo(null);
    expect(info).toBeNull();
  });

  it('getOpcodes returns empty array for null input', () => {
    // @ts-expect-error - Testing null input behavior
    const opcodes = getOpcodes(null);
    expect(opcodes).toEqual([]);
  });

  it('handles SPL with many feature blocks', () => {
    const spl = createSplWithManyFeatureBlocks(10);
    const parsed = parseSpl(spl.bytes);

    expect(parsed).not.toBeNull();
    expect(parsed!.featureBlocks.length).toBe(10);

    const opcodes = getOpcodes(parsed!);
    expect(opcodes.length).toBe(10);
  });

  it('validates SPL structure via inspectSpl', () => {
    const spl = createMinimalSplFile();
    const inspected = inspectSpl(spl);

    expect(inspected.kind).toBe('spl');
    expect(inspected.signature).toBe('SPL ');
    expect(inspected.version).toBe('V1  ');

    // Non-SPL file
    const notSpl = new Uint8Array([0x00, 0x00, 0x00, 0x00]);
    const inspectedNotSpl = inspectSpl(notSpl);
    expect(inspectedNotSpl.kind).toBe('not-spl');
  });
});

// Helper functions to create test SPL files

function createMinimalSplFile(): Uint8Array {
  const bytes = new Uint8Array(SPL_HEADER_SIZE);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = i & 0xff;
  }

  // Set signature and version
  bytes.set(new TextEncoder().encode('SPL '), 0);
  bytes.set(new TextEncoder().encode('V1  '), 4);

  // Set some known values
  const view = new DataView(bytes.buffer);
  view.setUint32(0x64, 0, true); // extended header offset = 0 (none)
  view.setUint16(0x68, 0, true); // extended header count = 0
  view.setUint32(0x6a, 0, true); // feature block table offset = 0 (none)
  view.setUint16(0x6e, 0, true); // casting feature block offset = 0
  view.setUint16(0x70, 0, true); // casting feature block count = 0

  // Set spell level to 1
  view.setUint32(0x34, 1, true);

  // Set primary type to 1 (Evocation)
  bytes[0x25] = 1;

  // Set spell type to 1 (Wizard)
  view.setUint16(0x1c, 1, true);

  // Set casting graphics to 0 (No animation)
  view.setUint16(0x22, 0, true);

  // Set resrefs
  writeResref(bytes, 0x10, 'SNDCHM01');
  writeResref(bytes, 0x3a, 'SPRICON');

  // Set strrefs (will be placeholders since we can't resolve them)
  view.setUint32(0x0008, 100, true); // spell name strref
  view.setUint32(0x0050, 200, true); // description strref
  view.setUint32(0x0054, 0xFFFFFFFF, true); // identified description (none)

  // Set flags
  view.setUint32(0x18, 0, true);

  // Set exclusion flags
  view.setUint32(0x1e, 0, true);

  return bytes;
}

function createSplWithFeatureBlocks(): { bytes: Uint8Array; featureBlockOffsets: number[] } {
  const headerSize = SPL_HEADER_SIZE;
  const fbSize = SPL_FEATURE_BLOCK_SIZE;
  const numFBs = 2;

  const bytes = new Uint8Array(headerSize + numFBs * fbSize);
  // Initialize with zeros instead of pattern to avoid interference
  bytes.fill(0);

  // Set signature and version
  bytes.set(new TextEncoder().encode('SPL '), 0);
  bytes.set(new TextEncoder().encode('V1  '), 4);

  const view = new DataView(bytes.buffer);

  // Set extended headers to none
  view.setUint32(0x64, 0, true);
  view.setUint16(0x68, 0, true);

  // Set feature block table offset (right after header)
  const fbTableOffset = headerSize;
  view.setUint32(0x6a, fbTableOffset, true);

  // Set casting feature blocks to none
  view.setUint16(0x6e, 0, true);
  view.setUint16(0x70, 0, true);

  // Set basic header fields
  view.setUint32(0x34, 1, true); // level 1
  bytes[0x25] = 1; // primary type (Abjuration)
  view.setUint16(0x1c, 1, true); // spell type (Wizard)
  view.setUint16(0x22, 0, true); // casting graphics

  // Write resrefs
  writeResref(bytes, 0x10, 'SNDCHM01');
  writeResref(bytes, 0x3a, 'SPRICON');

  // Set strrefs (will be placeholders since we can't resolve them)
  view.setUint32(0x0008, 100, true); // spell name strref
  view.setUint32(0x0050, 200, true); // description strref
  view.setUint32(0x0054, 0xFFFFFFFF, true); // identified description (none)

  // Write feature blocks
  // Feature block 1: opcode 67 (Summon creature)
  const fb1Offset = fbTableOffset;
  bytes[fb1Offset] = 67; // opcode
  bytes[fb1Offset + 1] = 0; // record type
  view.setUint16(fb1Offset + 2, 100, true); // parameter 1
  view.setUint16(fb1Offset + 4, 200, true); // parameter 2
  view.setUint16(fb1Offset + 6, 0, true); // parameter 3

  // Feature block 2: opcode 127 (Summon from 2DA)
  const fb2Offset = fbTableOffset + fbSize;
  bytes[fb2Offset] = 127; // opcode
  bytes[fb2Offset + 1] = 0; // record type
  view.setUint16(fb2Offset + 2, 50, true); // parameter 1
  view.setUint16(fb2Offset + 4, 150, true); // parameter 2
  view.setUint16(fb2Offset + 6, 0, true); // parameter 3

  return { bytes, featureBlockOffsets: [fb1Offset, fb2Offset] };
}

function createSplWithExtendedHeaders(): { bytes: Uint8Array } {
  const headerSize = SPL_HEADER_SIZE;
  const extHeaderSize = SPL_EXTENDED_HEADER_SIZE;
  const numExtHeaders = 1;

  const bytes = new Uint8Array(headerSize + numExtHeaders * extHeaderSize);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = i & 0xff;
  }

  // Set signature and version
  bytes.set(new TextEncoder().encode('SPL '), 0);
  bytes.set(new TextEncoder().encode('V1  '), 4);

  const view = new DataView(bytes.buffer);

  // Set extended header offset and count
  const extOffset = headerSize;
  view.setUint32(0x64, extOffset, true);
  view.setUint16(0x68, numExtHeaders, true);

  // Set feature blocks to none
  view.setUint32(0x6a, 0, true);
  view.setUint16(0x6e, 0, true);
  view.setUint16(0x70, 0, true);

  // Set basic header fields
  view.setUint32(0x34, 1, true);
  bytes[0x25] = 1;

  // Extended header will be filled with pattern bytes from the loop above

  return { bytes };
}

function createSplWithCastingFeatureBlocks(): { bytes: Uint8Array } {
  const headerSize = SPL_HEADER_SIZE;
  const fbSize = SPL_FEATURE_BLOCK_SIZE;
  const numRegularFBs = 1;
  const numCastingFBs = 1;

  const bytes = new Uint8Array(headerSize + numRegularFBs * fbSize + numCastingFBs * fbSize);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = i & 0xff;
  }

  // Set signature and version
  bytes.set(new TextEncoder().encode('SPL '), 0);
  bytes.set(new TextEncoder().encode('V1  '), 4);

  const view = new DataView(bytes.buffer);

  // Set extended headers to none
  view.setUint32(0x64, 0, true);
  view.setUint16(0x68, 0, true);

  // Set feature block table offset
  const fbTableOffset = headerSize;
  view.setUint32(0x6a, fbTableOffset, true);

  // Set casting feature block offset (as index into feature table = 1)
  // Note: 0x6e stores an index, not a byte offset
  view.setUint16(0x6e, 1, true); // index 1 into feature table
  view.setUint16(0x70, numCastingFBs, true); // 1 casting feature block

  // Set basic header fields
  view.setUint32(0x34, 1, true);
  bytes[0x25] = 1;

  // Regular feature block: opcode 67 (Summon creature)
  bytes[fbTableOffset] = 67; // opcode
  bytes[fbTableOffset + 1] = 0; // record type

  // Casting feature block: opcode 218 (Stoneskin)
  const castingFBOffset = fbTableOffset + fbSize;
  bytes[castingFBOffset] = 218; // opcode
  bytes[castingFBOffset + 1] = 0; // record type

  return { bytes };
}

function createSplWithManyFeatureBlocks(count: number): { bytes: Uint8Array } {
  const headerSize = SPL_HEADER_SIZE;
  const fbSize = SPL_FEATURE_BLOCK_SIZE;

  const bytes = new Uint8Array(headerSize + count * fbSize);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = i & 0xff;
  }

  // Set signature and version
  bytes.set(new TextEncoder().encode('SPL '), 0);
  bytes.set(new TextEncoder().encode('V1  '), 4);

  const view = new DataView(bytes.buffer);

  // Set extended headers to none
  view.setUint32(0x64, 0, true);
  view.setUint16(0x68, 0, true);

  // Set feature block table offset
  const fbTableOffset = headerSize;
  view.setUint32(0x6a, fbTableOffset, true);

  // Set casting feature blocks to none
  view.setUint16(0x6e, 0, true);
  view.setUint16(0x70, 0, true);

  // Set basic header fields
  view.setUint32(0x34, 1, true);
  bytes[0x25] = 1;

  // Create feature blocks with sequential opcodes
  for (let i = 0; i < count; i++) {
    const fbOffset = fbTableOffset + i * fbSize;
    bytes[fbOffset] = 100 + i; // opcode (starting from 100)
    bytes[fbOffset + 1] = 0; // record type
  }

  return { bytes };
}

