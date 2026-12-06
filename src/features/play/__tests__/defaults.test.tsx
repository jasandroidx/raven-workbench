import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CardBam, CardSpl, CardWav } from '@/features/forge/card';
import { isCastBam } from '../facings';
import { BamTab } from '../BamTab';
import { SoundTab } from '../SoundTab';
import { SpellTab } from '../SpellTab';

function bam(name: string): CardBam {
  return {
    name,
    path: `/card/extracted/${name}`,
    url: `/api/file?path=${name}`,
    bytes: 1024,
    version: 'BAMC',
    frames: 9,
    cycles: 1,
    group: 'extracted',
  };
}

function wav(name: string): CardWav {
  return {
    name,
    path: `/card/sounds/${name}`,
    url: `/api/file?path=${name}`,
    bytes: 512,
    format: 'acm',
  };
}

function spl(name: string): CardSpl {
  return { name, path: `/card/spl/${name}`, url: `/api/file?path=${name}`, bytes: 256 };
}

const BAMS = [bam('0202A.bam'), bam('CDMB1CA.bam'), bam('SWORD1.bam')];
const WAVS = [wav('0202A.wavc'), wav('C1.wavc')];
const SPLS = [spl('SPWI101.spl')];

describe('isCastBam', () => {
  it('accepts only CA strips, whatever the case', () => {
    expect(isCastBam('CDMB1CA.bam')).toBe(true);
    expect(isCastBam('wqlh4ca.BAM')).toBe(true);
    expect(isCastBam('0202A.bam')).toBe(false);
    expect(isCastBam('SWORD1.bam')).toBe(false);
  });
});

describe('Play tabs open with nothing selected', () => {
  it('BAMs asks for a pick instead of playing the first strip', () => {
    const html = renderToStaticMarkup(<BamTab bams={BAMS} />);
    expect(html).toContain('Pick a BAM');
    expect(html).toContain('nothing plays until you do');
    // 0202A.bam is listed, but no row may be pressed on open.
    expect(html).not.toContain('aria-pressed="true"');
  });

  it('Spells offers only CA strips and starts with no cast stage', () => {
    const html = renderToStaticMarkup(
      <SpellTab spls={SPLS} bams={BAMS} wavs={WAVS} names={new Map()} />,
    );
    expect(html).toContain('Pick a cast strip');
    expect(html).toContain('CDMB1CA.bam');
    expect(html).not.toContain('0202A.bam');
    expect(html).not.toContain('SWORD1.bam');
  });

  it('Sounds asks for a clip and windows a long list', () => {
    const many = Array.from({ length: 400 }, (_, index) => wav(`clip${index}.wavc`));
    const html = renderToStaticMarkup(<SoundTab wavs={many} />);
    expect(html).toContain('Pick a clip');
    expect(html).toContain('Showing 300 of 400 matches');
    expect(html).toContain('Show 100 more');
    expect(html).not.toContain('clip399.wavc');
  });
});
