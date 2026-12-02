import { describe, expect, it } from 'vitest';
import {
  autoCandidate,
  bestCandidate,
  completeCandidates,
  discover,
  filesUnder,
  headerCells,
  pickLabel,
  readDescriptors,
  roleOfHeader,
  rolePaths,
  scanPick,
  type FileDescriptor,
} from '../discover';

const HEADER = {
  creature: 'file,name,hp,ac,ac_nat,thac0,attacks,class,race,alignment,kit',
  item: 'file,name,type,min_level,price,stack,weight,enchant,damage',
  spell: 'file,name,type,school,level,cast_time,range,effects',
  animation: 'resref,source_file,frames,cycles',
  icon: 'png,resref,kind,source,name,frames,size',
  map: 'spell_resref,bam_resref',
};

/** A complete pack rooted at `root`, plus its icons, one frame set and the spell map. */
function completePick(root: string): FileDescriptor[] {
  const prefix = root ? `${root}/` : '';
  return [
    { path: `${prefix}creatures.csv`, header: HEADER.creature },
    { path: `${prefix}items.csv`, header: HEADER.item },
    { path: `${prefix}spells.csv`, header: HEADER.spell },
    { path: `${prefix}manifest-cd2.csv`, header: HEADER.animation },
    { path: `${prefix}icons/manifest.csv`, header: HEADER.icon },
    { path: `${prefix}icons/items/CBOW01.png` },
    { path: `${prefix}icons/items/CBOW01_f0.png` },
    { path: `${prefix}art/creatures/ankheg/ANKHEG_f0.png` },
    { path: `${prefix}art/creatures/ankheg/ANKHEG_f1.png` },
    { path: `${prefix}parsed/spell_animations.csv`, header: HEADER.map },
  ];
}

describe('pack discovery', () => {
  it('finds a pack whose CSVs sit at the pick root', () => {
    const [candidate] = discover(completePick(''));
    expect(candidate.root).toBe('');
    expect(candidate.complete).toBe(true);
    expect(candidate.missing).toEqual([]);
    expect(candidate.roles.creature).toBe('creatures.csv');
    expect(candidate.icons).toBe('icons/manifest.csv');
    expect(candidate.spellMap).toBe('parsed/spell_animations.csv');
    expect(candidate.frames).toBe(2);
  });

  it('finds a pack one folder down, which is the case the picker gets wrong', () => {
    const candidates = discover(completePick('Downloads/baldur'));
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      root: 'Downloads/baldur',
      label: 'baldur',
      complete: true,
      icons: 'Downloads/baldur/icons/manifest.csv',
      spellMap: 'Downloads/baldur/parsed/spell_animations.csv',
    });
    expect(candidates[0].roles.spell).toBe('Downloads/baldur/spells.csv');
  });

  it('picks the pack out of a wider folder that also holds unrelated files', () => {
    const files: FileDescriptor[] = [
      ...completePick('baldur'),
      { path: 'notes.md' },
      { path: 'screenshot.png' },
      { path: 'other/README.csv', header: 'title,body' },
    ];
    const candidates = discover(files);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].root).toBe('baldur');
    expect(candidates[0].complete).toBe(true);
  });

  it('reports the roles a partial folder is missing, in order', () => {
    const files: FileDescriptor[] = [
      { path: 'half/creatures.csv', header: HEADER.creature },
      { path: 'half/items.csv', header: HEADER.item },
    ];
    const [candidate] = discover(files);
    expect(candidate.complete).toBe(false);
    expect(candidate.missing).toEqual(['spell', 'animation']);
    expect(bestCandidate([candidate])).toBe(candidate);
    expect(completeCandidates([candidate])).toEqual([]);
  });

  it('refuses a folder where two files claim the same role', () => {
    const files: FileDescriptor[] = [
      { path: 'dup/creatures.csv', header: HEADER.creature },
      { path: 'dup/creatures-copy.csv', header: HEADER.creature },
      { path: 'dup/items.csv', header: HEADER.item },
      { path: 'dup/spells.csv', header: HEADER.spell },
      { path: 'dup/animations.csv', header: HEADER.animation },
    ];
    const [candidate] = discover(files);
    expect(candidate.conflicts).toEqual([
      { role: 'creature', files: ['dup/creatures.csv', 'dup/creatures-copy.csv'] },
    ]);
    expect(candidate.complete).toBe(false);
  });

  it('ranks a complete pack above a fuller-looking partial one', () => {
    const files: FileDescriptor[] = [
      { path: 'partial/creatures.csv', header: HEADER.creature },
      { path: 'partial/items.csv', header: HEADER.item },
      { path: 'partial/spells.csv', header: HEADER.spell },
      { path: 'partial/art/x/SPRITE_f0.png' },
      { path: 'partial/art/x/SPRITE_f1.png' },
      { path: 'partial/art/x/SPRITE_f2.png' },
      ...completePick('pack'),
    ];
    const candidates = discover(files);
    expect(candidates[0].root).toBe('pack');
    expect(candidates[1].root).toBe('partial');
  });

  it('keeps two complete packs instead of silently choosing one', () => {
    const files = [...completePick('a'), ...completePick('b')];
    const complete = completeCandidates(discover(files));
    expect(complete.map((candidate) => candidate.root)).toEqual(['a', 'b']);
  });

  it('auto-applies one complete folder only when no pack is open', () => {
    const one = discover(completePick('baldur'));
    expect(autoCandidate(one, false)?.root).toBe('baldur');
    expect(autoCandidate(one, true)).toBeNull();
    expect(autoCandidate(discover([{ path: 'half/creatures.csv', header: HEADER.creature }]), false)).toBeNull();
    expect(autoCandidate(discover([...completePick('a'), ...completePick('b')]), false)).toBeNull();
  });

  it('does not count plate art as animation frames', () => {
    const [candidate] = discover(completePick('baldur'));
    expect(candidate.frames).toBe(2);
    expect(candidate.frameFolders).toEqual([
      { path: 'baldur/art/creatures/ankheg', frames: 2 },
    ]);
  });

  it('imports only the role files and the icon manifest for a candidate', () => {
    const [candidate] = discover(completePick('baldur'));
    expect(rolePaths(candidate)).toEqual([
      'baldur/creatures.csv',
      'baldur/items.csv',
      'baldur/spells.csv',
      'baldur/manifest-cd2.csv',
      'baldur/icons/manifest.csv',
    ]);
  });

  it('keeps the whole subtree for the asset library', () => {
    const files = completePick('baldur');
    const under = filesUnder(files, 'baldur');
    expect(under).toHaveLength(files.length);
    expect(filesUnder([...files, { path: 'other/x.png' }], 'baldur')).toHaveLength(files.length);
  });

  it('names the pick from the first relative path', () => {
    expect(pickLabel(completePick('Downloads/baldur'))).toBe('Downloads');
    expect(pickLabel(completePick(''))).toBe('');
  });

  describe('headers', () => {
    it('reads a BOM, uppercase columns and quoted cells like the importer does', () => {
      const cells = headerCells('\uFEFFFILE,"Name",HP,,');
      expect(cells).toEqual(['file', 'name', 'hp']);
      expect(roleOfHeader('\uFEFFFILE,Name,HP,AC,AC_NAT,THAC0,ATTACKS,CLASS,RACE,ALIGNMENT,KIT')).toBe(
        'creature',
      );
    });

    it('does not assign a role to a header that is missing a required column', () => {
      expect(roleOfHeader('file,name,hp,ac,ac_nat,thac0,attacks,class,race')).toBeNull();
      expect(roleOfHeader('title,body')).toBeNull();
    });

    it('recognises a renamed map file by its two resref columns', () => {
      expect(roleOfHeader('SPELL_RESREF,bam_resref')).toBeNull();
      expect(discover([{ path: 'x/links.txt', header: 'SPELL_RESREF,BAM_RESREF' }])).toEqual([]);
    });
  });

  it('reports what a pick held when no folder in it is a pack', () => {
    const scan = scanPick([
      { path: 'frames/icons/creatures/ANKHEG_f0.png' },
      { path: 'frames/icons/items/CBOW01.png' },
      { path: 'frames/parsed/spell_animations.csv', header: HEADER.map },
      { path: 'frames/notes.txt', header: 'title,body' },
    ]);
    expect(scan).toEqual({
      files: 4,
      readable: 2,
      pngs: 2,
      frames: 1,
      map: 'frames/parsed/spell_animations.csv',
      icons: null,
    });
  });

  it('finds an icon manifest in the scan even when no role CSV exists', () => {
    const scan = scanPick([{ path: 'x/icons/manifest.csv', header: HEADER.icon }]);
    expect(scan.icons).toBe('x/icons/manifest.csv');
  });

  describe('reading a pick', () => {
    it('reads headers from CSVs and never opens a PNG', async () => {
      const files = [
        new File([`${HEADER.creature}\nA.cre,A,1,10,10,20,1,FIGHTER,HUMAN,NEUTRAL,0`], 'creatures.csv'),
        new File([`${HEADER.item}\nA.itm,A,0,0,0,1,0,0,x`], 'items.csv'),
        new File([new Uint8Array(64)], 'icon.png', { type: 'image/png' }),
      ];
      const descriptors = await readDescriptors(files);
      expect(descriptors.map((file) => file.path)).toEqual([
        'creatures.csv',
        'items.csv',
        'icon.png',
      ]);
      expect(roleOfHeader(descriptors[0].header ?? '')).toBe('creature');
      expect(roleOfHeader(descriptors[1].header ?? '')).toBe('item');
      expect(descriptors[2].header).toBeNull();
      const [candidate] = discover(descriptors);
      expect(candidate.missing).toEqual(['spell', 'animation']);
    });
  });
});
