import { describe, expect, it } from 'vitest';
import { CatalogError } from '../errors';
import { parsePack, type IconRecord } from '../parse';
import {
  ANIMATION_CSV,
  CREATURE_CSV,
  ITEM_CSV,
  SPELL_CSV,
  packFiles,
} from './fixtures';

describe('parsePack', () => {
  it('identifies files by header even when the filenames are wrong', () => {
    const pack = parsePack(packFiles());
    const roles = pack.files.map((file) => file.role).sort();
    expect(roles).toEqual(['animation', 'creature', 'icon', 'item', 'spell']);
    expect(pack.rejected).toHaveLength(0);
  });

  it('counts rows per role', () => {
    const pack = parsePack(packFiles());
    const counts = Object.fromEntries(pack.files.map((file) => [file.role, file.rows.length]));
    expect(counts).toEqual({ creature: 3, item: 2, spell: 2, animation: 2, icon: 3 });
  });

  it('normalizes at parse time and keeps the raw byte beside it', () => {
    const pack = parsePack(packFiles());
    const creatures = pack.files.find((file) => file.role === 'creature');
    if (!creatures) throw new Error('no creature file');
    const dragon = creatures.rows.find((row) => row.resref === 'DRAGBLAC');
    if (!dragon || dragon.kind !== 'creature') throw new Error('no dragon');

    expect(dragon.thac0).toBe(-3);
    expect(dragon.thac0Raw).toBe(253);
    expect(dragon.resistances[0]).toBe(-25);
    expect(dragon.ac).toBe(-5);
    expect(dragon.acNat).toBe(0);
  });

  it('turns the 255 sentinel into null and keeps the raw value', () => {
    const pack = parsePack(packFiles());
    const creatures = pack.files.find((file) => file.role === 'creature');
    const base = creatures?.rows.find((row) => row.resref === 'CHARBASE');
    if (!base || base.kind !== 'creature') throw new Error('no charbase');
    expect(base.attacks).toBeNull();
    expect(base.attacksRaw).toBe(255);
    expect(base.hasName).toBe(0);
  });

  it('keeps an over-cap 125 as a positive value', () => {
    const pack = parsePack(packFiles());
    const creatures = pack.files.find((file) => file.role === 'creature');
    const base = creatures?.rows.find((row) => row.resref === 'CHARBASE');
    if (!base || base.kind !== 'creature') throw new Error('no charbase');
    expect(base.resistances[0]).toBe(125);
  });

  it('keeps hyphenated item resrefs', () => {
    const pack = parsePack(packFiles());
    const items = pack.files.find((file) => file.role === 'item');
    expect(items?.rows.map((row) => row.resref)).toContain('B1-10');
  });

  it('parses damage and effects into columns', () => {
    const pack = parsePack(packFiles());
    const item = pack.files
      .find((file) => file.role === 'item')
      ?.rows.find((row) => row.resref === 'B1-10');
    if (!item || item.kind !== 'item') throw new Error('no item');
    expect(item.damageParts?.dice).toBe('1d8+2');
    expect(item.damageParts?.range).toBe(0);

    const spell = pack.files
      .find((file) => file.role === 'spell')
      ?.rows.find((row) => row.resref === 'SPELL01');
    if (!spell || spell.kind !== 'spell') throw new Error('no spell');
    expect(spell.effects).toHaveLength(2);
    expect(spell.effects[0].opcode).toBe(12);
  });

  it('refuses an incomplete pack and names what is missing', () => {
    const files = packFiles().filter((file) => file.text !== SPELL_CSV);
    try {
      parsePack(files);
      throw new Error('expected a refusal');
    } catch (error) {
      expect(error).toBeInstanceOf(CatalogError);
      expect((error as CatalogError).code).toBe('incomplete-pack');
      expect((error as CatalogError).message).toContain('spell');
    }
  });

  it('refuses a folder with no recognised header', () => {
    try {
      parsePack([{ name: 'notes.csv', text: 'foo,bar\n1,2' }]);
      throw new Error('expected a refusal');
    } catch (error) {
      expect((error as CatalogError).code).toBe('not-a-pack');
    }
  });

  it('refuses two files claiming one role', () => {
    const files = [...packFiles(), { name: 'creatures-copy.csv', text: CREATURE_CSV }];
    try {
      parsePack(files);
      throw new Error('expected a refusal');
    } catch (error) {
      expect((error as CatalogError).code).toBe('ambiguous-role');
    }
  });

  it('fails the import when more than 1% of a role is rejected', () => {
    const itemHeader = ITEM_CSV.split('\n')[0];
    const bad = [itemHeader, 'TOOLONGNAME.itm,Bad,2,0,1,1,1,0,', 'B1-10.itm,Good,2,0,1,1,1,0,1d4 type1 thac0+0 spd1 rng0 atk1'].join(
      '\n',
    );
    const files = packFiles().map((file) => (file.text === ITEM_CSV ? { ...file, text: bad } : file));
    try {
      parsePack(files);
      throw new Error('expected a refusal');
    } catch (error) {
      expect((error as CatalogError).code).toBe('row-rejected');
    }
  });

  it('ingests icon rows under the file they draw, not under the manifest resref', () => {
    const pack = parsePack(packFiles());
    const iconFile = pack.files.find((file) => file.role === 'icon');
    expect(iconFile?.rowsRead).toBe(3);
    expect(iconFile?.rows).toHaveLength(3);

    const ring = iconFile?.rows.filter(
      (row): row is IconRecord => row.kind === 'icon' && row.sourceResref === 'RING01',
    );
    if (!ring || ring.length !== 2) throw new Error('no ring frames');
    // `resref` is the BAM; `sourceResref` is the .itm the icon belongs to.
    expect(ring.map((row) => row.resref)).toEqual(['IRING01', 'IRING01']);
    expect(ring.map((row) => row.frameIndex)).toEqual([0, 1]);
    expect(ring[1].width).toBe(28);
    expect(ring[1].height).toBe(28);
  });

  it('reads the animation manifest without inventing a name', () => {
    const pack = parsePack(packFiles());
    const animation = pack.files.find((file) => file.role === 'animation');
    const row = animation?.rows[0];
    if (!row || row.kind !== 'animation') throw new Error('no animation');
    expect(row.name).toBeNull();
    expect(row.frames).toBe(945);
    expect(row.cycles).toBe(54);
    expect(row.extensionLabel).toBe('.tis');
  });
});

describe('fixture sanity', () => {
  it('uses the real 44-column creature header', () => {
    expect(CREATURE_CSV.split('\n')[0].split(',')).toHaveLength(44);
    expect(ANIMATION_CSV.split('\n')[0]).toBe('resref,source_file,frames,cycles');
  });
});
