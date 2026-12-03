import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { bestCandidate, discover, scanPick, type PickDiscovery } from '@/catalog/discover';
import { EmptyPack } from '../EmptyPack';

const base = {
  onChooseFolder: () => {},
  onChooseFiles: () => {},
  onUseCandidate: () => {},
  importing: false,
  progress: null,
  error: null,
  discovery: null,
  detected: null,
  hasPack: false,
  onDismiss: null,
  onRetry: null,
} as const;

const HEADERS = {
  creature: 'file,name,hp,ac,ac_nat,thac0,attacks,class,race,alignment,kit',
  item: 'file,name,type,min_level,price,stack,weight,enchant,damage',
  spell: 'file,name,type,school,level,cast_time,range,effects',
  animation: 'resref,source_file,frames,cycles',
};

function completePick(root: string): PickDiscovery {
  const prefix = root ? `${root}/` : '';
  const candidates = discover([
    { path: `${prefix}creatures.csv`, header: HEADERS.creature },
    { path: `${prefix}items.csv`, header: HEADERS.item },
    { path: `${prefix}spells.csv`, header: HEADERS.spell },
    { path: `${prefix}manifest-cd2.csv`, header: HEADERS.animation },
  ]);
  return { pick: 'Downloads', candidates, best: bestCandidate(candidates), scan: scanPick([]) };
}

describe('EmptyPack', () => {
  it('offers a plain four-CSV pick when the folder picker cannot select a folder', () => {
    const html = renderToStaticMarkup(<EmptyPack {...base} />);
    expect(html).toContain('Select the four CSVs');
    expect(html).toContain('creatures.csv');
  });

  it('keeps the found folder on screen when the import failed, with a retry', () => {
    const html = renderToStaticMarkup(
      <EmptyPack
        {...base}
        error="The catalog worker failed."
        detected={{ root: 'Downloads/baldur', label: 'baldur', icons: true }}
        onRetry={() => {}}
      />,
    );
    expect(html).toContain('The import failed');
    expect(html).toContain('Downloads/baldur');
    expect(html).toContain('Try again');
    expect(html).toContain('The catalog worker failed.');
    expect(html).not.toContain('Choose your data folder');
  });

  it('calls a complete folder a pack, and offers it instead of replacing the loaded one', () => {
    const html = renderToStaticMarkup(
      <EmptyPack
        {...base}
        hasPack
        discovery={completePick('Downloads/baldur')}
        onDismiss={() => {}}
      />,
    );
    expect(html).toContain('Pack not replaced');
    expect(html).toContain('Found your pack');
    expect(html).toContain('Use this folder');
    expect(html).toContain('Keep the loaded pack');
    expect(html).not.toContain('Found part of a pack');
  });

  it('describes a two-pack pick as two packs, not as one candidate', () => {
    const candidates = [
      ...completePick('Downloads/alpha').candidates,
      ...completePick('Downloads/beta').candidates,
    ];
    const html = renderToStaticMarkup(
      <EmptyPack
        {...base}
        hasPack
        discovery={{
          pick: 'Downloads',
          candidates,
          best: bestCandidate(candidates),
          scan: scanPick([]),
        }}
        onDismiss={() => {}}
      />,
    );
    expect(html).toContain('Found 2 packs');
    expect(html).toContain('holds 2 complete packs');
    expect(html).toContain('Use this folder');
    expect(html).not.toContain('2 of the 4');
  });

  it('names what a zero-candidate pick did hold, including the map', () => {
    const scan = scanPick([
      { path: 'frames/icons/creatures/ANKHEG_f0.png' },
      { path: 'frames/parsed/spell_animations.csv', header: 'spell_resref,bam_resref' },
    ]);
    const html = renderToStaticMarkup(
      <EmptyPack
        {...base}
        discovery={{ pick: 'frames', candidates: [], best: null, scan }}
      />,
    );
    expect(html).toContain('No record file here');
    expect(html).toContain('spell→animation map at frames/parsed/spell_animations.csv');
    expect(html).toContain('1 PNG · 1 frame');
    expect(html).toContain('missing');
  });

  it('shows the progress bar as a progressbar while importing', () => {
    const html = renderToStaticMarkup(
      <EmptyPack
        {...base}
        importing
        progress={{ phase: 'inserting', done: 40, total: 100 }}
        detected={{ root: 'Downloads/baldur', label: 'baldur', icons: false }}
      />,
    );
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('Reading baldur');
    expect(html).toContain('no icon manifest in this folder');
  });
});
