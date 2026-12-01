import { describe, expect, it } from 'vitest';
import {
  RESREF_PATTERN,
  normalizeResref,
  optionalInt,
  parseDamage,
  parseEffects,
  signedByte,
} from '../normalize';

describe('signed bytes', () => {
  it('reads values above 127 as negative', () => {
    expect(signedByte(253)).toBe(-3);
    expect(signedByte(231)).toBe(-25);
    expect(signedByte(206)).toBe(-50);
    expect(signedByte(128)).toBe(-128);
  });

  it('does not clamp a real over-cap positive', () => {
    expect(signedByte(125)).toBe(125);
    expect(signedByte(100)).toBe(100);
    expect(signedByte(0)).toBe(0);
  });

  it('passes null through', () => {
    expect(signedByte(null)).toBeNull();
  });
});

describe('optional integers', () => {
  it('keeps zero and turns empty into null', () => {
    expect(optionalInt('0')).toBe(0);
    expect(optionalInt('')).toBeNull();
    expect(optionalInt('   ')).toBeNull();
    expect(optionalInt(undefined)).toBeNull();
  });
});

describe('resrefs', () => {
  it('strips the extension and uppercases', () => {
    expect(normalizeResref('AATAQAH.cre')).toBe('AATAQAH');
    expect(normalizeResref('B1-10.itm')).toBe('B1-10');
    expect(normalizeResref('mdgu1sae')).toBe('MDGU1SAE');
  });

  it('keeps hyphens, which 54 item resrefs rely on', () => {
    expect(RESREF_PATTERN.test('B1-10')).toBe(true);
    expect(RESREF_PATTERN.test('B1-12M3')).toBe(true);
    expect(RESREF_PATTERN.test('TOOLONGNAME')).toBe(false);
    expect(RESREF_PATTERN.test('bad res')).toBe(false);
  });
});

describe('damage strings', () => {
  it('parses the packed string', () => {
    expect(parseDamage('5d4+0 type2 thac0+0 spd0 rng5 atk2')).toEqual({
      dice: '5d4+0',
      type: 2,
      thac0: 0,
      speed: 0,
      range: 5,
      attacks: 2,
    });
  });

  it('returns null when absent or malformed', () => {
    expect(parseDamage('')).toBeNull();
    expect(parseDamage(null)).toBeNull();
    expect(parseDamage('nonsense')).toBeNull();
  });
});

describe('effect blocks', () => {
  it('parses opcode, p1, p2 and duration', () => {
    const blocks = parseEffects('12(p1=5,p2=4194304,dur=0); 189(p1=1,p2=0,dur=12)');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({ opcode: 12, p1: 5, p2: 4194304, dur: 0 });
    expect(blocks[1]).toEqual({ opcode: 189, p1: 1, p2: 0, dur: 12 });
  });

  it('returns an empty list for a spell with no effects', () => {
    expect(parseEffects('')).toEqual([]);
  });
});
