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
