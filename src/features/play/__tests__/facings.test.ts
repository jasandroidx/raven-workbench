import { describe, expect, it } from 'vitest';
import {
  bamSequences,
  facingAt,
  findCardSpl,
  groupCreatureSets,
  isCastBam,
  preferredCastSound,
  stepFacing,
} from '../facings';

describe('groupCreatureSets', () => {
  it('groups nine stems into one sequence with real facings only', () => {
    const sets = [
      { stem: 'MDR21100', frames: 108 },
      { stem: 'MDR21101', frames: 108 },
      { stem: 'MDR21102', frames: 1 },
      { stem: 'MDR21200', frames: 36 },
      { stem: 'NOTANANIM', frames: 4 },
    ];
    const groups = groupCreatureSets(sets);
    expect(groups.map((group) => group.key)).toEqual(['MDR2:11', 'MDR2:12']);
    expect(groups[0]?.facings.map((facing) => facing.direction)).toEqual([0, 1]);
    expect(groups[0]?.facings[0]?.stem).toBe('MDR21100');
    expect(groups[1]?.facings).toHaveLength(1);
  });

  it('keeps the fuller variant when a facing repeats', () => {
    const groups = groupCreatureSets([
      { stem: 'MDR24110', frames: 36 },
      { stem: 'MDR24100', frames: 108 },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.facings[0]).toMatchObject({ direction: 0, variant: 0, slots: 108 });
  });

  it('parses a family whose name ends in a digit', () => {
    const [group] = groupCreatureSets([{ stem: 'MDR29118', frames: 117 }]);
    expect(group).toMatchObject({ family: 'MDR2', sequence: '91' });
    expect(group?.facings[0]).toMatchObject({ direction: 8, variant: 1 });
  });
});

describe('bamSequences', () => {
  it('splits a multiple of nine into sequences of nine facings', () => {
    const cycles = Array.from({ length: 18 }, (_, index) => ({ frames: [index] }));
    const sequences = bamSequences(cycles);
    expect(sequences).toHaveLength(2);
    expect(sequences[0]?.facings.map((facing) => facing.direction)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(sequences[1]?.facings[0]?.frameIndices).toEqual([9]);
  });

  it('does not force a five-cycle file into nine facings', () => {
    const sequences = bamSequences([{ frames: [0, 1] }, { frames: [2] }, { frames: [] }]);
    expect(sequences).toHaveLength(2);
    expect(sequences[0]?.facings).toHaveLength(1);
    expect(sequences[1]?.label).toBe('Cycle 2');
  });

  it('returns nothing for a file with no cycles', () => {
    expect(bamSequences([])).toEqual([]);
  });
});

describe('facing helpers', () => {
  const facings = [{ direction: 0 }, { direction: 2 }, { direction: 5 }];

  it('falls back to the first real facing', () => {
    expect(facingAt(facings, 7)).toEqual({ direction: 0 });
  });

  it('steps through only the facings that exist and wraps', () => {
    expect(stepFacing(facings, 5, 1)).toBe(0);
    expect(stepFacing(facings, 0, -1)).toBe(5);
    expect(stepFacing(facings, 2, 1)).toBe(5);
  });
});

describe('card attachments', () => {
  const bams = [{ name: 'WQLH4A1.BAM' }, { name: 'WQLH4CA.BAM' }, { name: 'WQNH4CA.BAM' }];
  const wavs = [
    { name: 'AM0201c7.wav' },
    { name: 'AM1201a1.wav' },
    { name: 'Am0201c1.wav' },
  ];
  const spls = [{ name: 'SPWI308.spl' }, { name: 'KELDORN.spl' }];

  it('finds a spell file by resref', () => {
    expect(findCardSpl('spwi308', spls)).toEqual({ name: 'SPWI308.spl' });
    expect(findCardSpl('missing', spls)).toBeNull();
  });

  it('recognises a cast strip and picks a cast clip without claiming it is the spell’s own', () => {
    expect(bams.some((entry) => isCastBam(entry.name))).toBe(true);
    expect(isCastBam('0202A.bam')).toBe(false);
    expect(preferredCastSound(wavs)?.name).toBe('Am0201c1.wav');
    expect(preferredCastSound([{ name: 'AM1201a1.wav' }])).toBeNull();
  });
});
