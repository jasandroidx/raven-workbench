import { describe, expect, it } from 'vitest';
import {
  buildLibrary,
  creatureSet,
  findSpellAnimationMap,
  frameSpan,
  libraryCounts,
  mergeLibraries,
  parseSpellAnimationMap,
  spellSets,
  type AssetInput,
} from '../assets';

function file(name: string, bytes = 4): File {
  return new File([new Uint8Array(bytes)], name);
}

function input(path: string, bytes = 4): AssetInput {
  return { path, file: file(path.split('/').pop() ?? path, bytes) };
}

describe('frame index', () => {
  it('groups <BAM>_fN.png by stem and sorts numerically, not lexically', () => {
    const library = buildLibrary([
      input('card/icons/creatures/SPFIRET_f10.png', 10),
      input('card/icons/creatures/SPFIRET_f2.png', 2),
      input('card/icons/creatures/SPFIRET_f0.png', 1),
      input('card/icons/creatures/SPLIGHTB_f0.png', 1),
    ]);
    const set = library.sets.get('SPFIRET');
    expect(set?.frames.map((frame) => frame.number)).toEqual([0, 2, 10]);
    expect(set?.bytes).toBe(13);
    expect(set?.folder).toBe('card/icons/creatures');
    expect(frameSpan(set!)).toEqual({ first: 0, last: 10, gaps: 8 });
    expect(libraryCounts(library)).toMatchObject({ sets: 2, frames: 4, images: 4 });
  });

  it('does not mistake plate art in the icon folders for an animation', () => {
    const library = buildLibrary([
      input('card/icons/items/ISW1H01_f0.png'),
      input('card/icons/items/ISW1H01_f1.png'),
      input('card/icons/spells/ENCHAXEC.png'),
      input('card/icons/creatures/MDR21100_f0.png'),
    ]);
    expect(library.sets.has('ISW1H01')).toBe(false);
    expect(library.sets.has('ENCHAXEC')).toBe(false);
    expect(library.sets.has('MDR21100')).toBe(true);
  });

  it('excludes items/ and spells/ when the pick root is icons itself', () => {
    const library = buildLibrary([
      input('items/ISW1H01_f0.png'),
      input('items/ISW1H01_f1.png'),
      input('spells/ENCHAXEC.png'),
      input('creatures/MDR21100_f0.png'),
    ]);
    expect(library.sets.has('ISW1H01')).toBe(false);
    expect(library.sets.has('ENCHAXEC')).toBe(false);
    expect(library.sets.get('MDR21100')?.folder).toBe('creatures');
  });

  it('prefers the folder with the fuller set when a stem appears twice', () => {
    const library = buildLibrary([
      input('a/icons/creatures/SPFIRET_f0.png'),
      input('b/icons/creatures/SPFIRET_f0.png'),
      input('b/icons/creatures/SPFIRET_f1.png'),
    ]);
    expect(library.sets.get('SPFIRET')?.folder).toBe('b/icons/creatures');
    expect(library.sets.get('SPFIRET')?.frames).toHaveLength(2);
  });

  it('keys icon paths both with and without the icons/ prefix', () => {
    const library = buildLibrary([input('baldur/icons/items/ISW1H01_f1.png')]);
    expect(library.icons.has('baldur/icons/items/isw1h01_f1.png')).toBe(true);
    expect(library.icons.has('items/isw1h01_f1.png')).toBe(true);
  });

  it('keys the manifest-relative items/ path for any pick root', () => {
    const bare = buildLibrary([input('icons/items/ISW1H01_f1.png')]);
    expect(bare.icons.has('items/isw1h01_f1.png')).toBe(true);
    const copied = buildLibrary([input('copied/items/ISW1H01_f1.png')]);
    expect(copied.icons.has('items/isw1h01_f1.png')).toBe(true);
  });

  it('merges a frame folder over the pack folder', () => {
    const pack = buildLibrary([input('pack/icons/creatures/OLD_f0.png')]);
    const card = buildLibrary([input('card/icons/creatures/NEW_f0.png')]);
    const merged = mergeLibraries(pack, card);
    expect([...merged.sets.keys()].sort()).toEqual(['NEW', 'OLD']);
    expect(libraryCounts(merged).frames).toBe(2);
  });
});

describe('spell animation map', () => {
  const HEADER =
    'spell_resref,spell_name,source_type,animation_resref,bam_resref,bam_file_exists,bam_png_frames';

  it('is recognised by its columns, not its file name', () => {
    const map = findSpellAnimationMap([
      { path: 'pack/creatures.csv', text: 'file,name,hp' },
      {
        path: 'renamed.csv',
        text: `${HEADER}\nSPWI303,Fireball,projectile,MAGICMIS,SPFIRET,1,1`,
      },
    ]);
    expect(map?.fileName).toBe('renamed.csv');
    expect(map?.links.get('SPWI303')).toEqual([
      { spell: 'SPWI303', animation: 'MAGICMIS', bam: 'SPFIRET', source: 'projectile' },
    ]);
  });

  it('keeps the .spl/.bam stem, not the path or extension', () => {
    const map = parseSpellAnimationMap(
      'x.csv',
      `${HEADER}\nSPWI112.SPL,Magic Missile,VVC,spmagmis.vvc,spmagmis.bam,1,1`,
    );
    expect(map?.links.get('SPWI112')?.[0]).toMatchObject({
      spell: 'SPWI112',
      animation: 'SPMAGMIS',
      bam: 'SPMAGMIS',
    });
  });

  it('de-duplicates rows and counts what it read', () => {
    const map = parseSpellAnimationMap(
      'x.csv',
      `${HEADER}\nSPWI303,Fireball,projectile,SPFIRET,SPFIRET,1,1\nSPWI303,Fireball,projectile,SPFIRET,SPFIRET,1,1`,
    );
    expect(map?.rows).toBe(2);
    expect(map?.links.get('SPWI303')).toHaveLength(1);
  });

  it('normalises mixed-case and BOM-prefixed headers', () => {
    const map = parseSpellAnimationMap(
      'SPELL_ANIMATIONS.CSV',
      `\uFEFF SPELL_RESREF , BAM_RESREF ,Animation_Resref,Source_Type\nSPWI303.SPL,SPFIRET.BAM,SPFIRET,projectile`,
    );
    expect(map?.links.get('SPWI303')).toEqual([
      { spell: 'SPWI303', animation: 'SPFIRET', bam: 'SPFIRET', source: 'projectile' },
    ]);
  });

  it('resolves a spell to the BAMs whose frames are actually in the folder', () => {
    const library = buildLibrary([
      input('card/icons/creatures/SPFIRET_f0.png'),
      input('card/icons/creatures/SPLIGHTB_f0.png'),
    ]);
    library.map = parseSpellAnimationMap(
      'map.csv',
      `${HEADER}\nSPWI303,Fireball,projectile,SPFIRET,SPFIRET,1,1\nSPWI303,Fireball,projectile,SPLIGHTB,SPLIGHTB,1,1\nSPWI112,Magic Missile,VVC,SPMAGMIS,SPMAGMIS,1,0`,
    );
    expect(spellSets(library, 'spwi303').map((entry) => entry.set.stem)).toEqual([
      'SPFIRET',
      'SPLIGHTB',
    ]);
    expect(spellSets(library, 'SPWI112')).toHaveLength(0);
  });

  it('resolves a creature only by its own resref', () => {
    const library = buildLibrary([input('card/icons/creatures/AATAQAH_f0.png')]);
    expect(creatureSet(library, 'aataqah')?.frames).toHaveLength(1);
    expect(creatureSet(library, 'MDR21100')).toBeNull();
  });
});
