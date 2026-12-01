/** Small CSVs with the extraction's real headers. No game data is stored here. */

export const CREATURE_HEADER = [
  'file',
  'name',
  'xp',
  'gold',
  'hp',
  'ac',
  'ac_nat',
  'thac0',
  'attacks',
  'save_death',
  'save_wand',
  'save_poly',
  'save_breath',
  'save_spell',
  'res_fire',
  'res_cold',
  'res_elec',
  'res_acid',
  'res_magic',
  'res_slash',
  'res_crush',
  'res_pierce',
  'res_missile',
  'level1',
  'level2',
  'level3',
  'str',
  'dex',
  'con',
  'int',
  'wis',
  'cha',
  'morale',
  'ea',
  'general',
  'race',
  'class',
  'specific',
  'gender',
  'alignment',
  'kit',
  'deathvar',
  'dialog',
  'script',
];

type CreatureSeed = {
  file: string;
  name: string;
  hp: number;
  ac: number;
  acNat: number;
  thac0: number;
  attacks: number;
  fire: number;
  race?: string;
  className?: string;
  alignment?: string;
};

function creatureRow(seed: CreatureSeed): string {
  const fill = CREATURE_HEADER.map((column) => {
    switch (column) {
      case 'file':
        return seed.file;
      case 'name':
        return seed.name;
      case 'hp':
        return String(seed.hp);
      case 'ac':
        return String(seed.ac);
      case 'ac_nat':
        return String(seed.acNat);
      case 'thac0':
        return String(seed.thac0);
      case 'attacks':
        return String(seed.attacks);
      case 'res_fire':
        return String(seed.fire);
      case 'race':
        return seed.race ?? 'HUMAN';
      case 'class':
        return seed.className ?? 'FIGHTER';
      case 'alignment':
        return seed.alignment ?? 'LAWFUL_NEUTRAL';
      case 'level1':
        return '9';
      case 'str':
        return '18';
      case 'dex':
        return '16';
      case 'con':
        return '17';
      case 'int':
        return '10';
      case 'wis':
        return '12';
      case 'cha':
        return '9';
      default:
        return '0';
    }
  });
  return fill.join(',');
}

export const CREATURE_CSV = [
  CREATURE_HEADER.join(','),
  creatureRow({
    file: 'AATAQAH.cre',
    name: 'Aataqah',
    hp: 67,
    ac: -20,
    acNat: -20,
    thac0: 11,
    attacks: 1,
    fire: 100,
  }),
  creatureRow({
    file: 'DRAGBLAC.cre',
    name: 'Dragon',
    hp: 120,
    ac: -5,
    acNat: 0,
    thac0: 253,
    attacks: 3,
    fire: 231,
    race: 'DRAGON',
  }),
  creatureRow({
    file: 'CHARBASE.cre',
    name: '',
    hp: 10,
    ac: 10,
    acNat: 10,
    thac0: 20,
    attacks: 255,
    fire: 125,
  }),
].join('\n');

export const ITEM_CSV = [
  'file,name,type,min_level,price,stack,weight,enchant,damage',
  'B1-10.itm,Broken Blade,2,0,150,1,3,0,1d8+2 type3 thac0+0 spd7 rng0 atk1',
  'RING01.itm,Signet Ring,10,0,500,1,0,3,',
].join('\n');

export const SPELL_CSV = [
  'file,name,type,school,level,cast_time,range,effects',
  'SPELL01.spl,Magic Missile,1,6,1,1,40,"12(p1=5,p2=4194304,dur=0); 12(p1=5,p2=0,dur=6)"',
  'SPIN657.spl,,4,9,3,4,0,',
].join('\n');

export const ANIMATION_CSV = [
  'resref,source_file,frames,cycles',
  'MSNKG1,MSNKG1.tis,945,54',
  'MDGU1SAE,MDGU1SAE.tis,12,8',
].join('\n');

/** Frame rows are ordered f0 before f1, which is how the extractor writes the manifest. */
export const ICON_CSV = [
  'png,resref,kind,source,name,frames,size',
  'items/IRING01_f0.png,IRING01,item-inventory,RING01.itm,Signet Ring,2,30x30',
  'items/IRING01_f1.png,IRING01,item-inventory,RING01.itm,Signet Ring,2,28x28',
  'items/IB1-10_f0.png,B1-10,item-inventory,B1-10.itm,Broken Blade,1,32x24',
].join('\n');

export function packFiles() {
  return [
    { name: 'renamed-a.csv', text: CREATURE_CSV },
    { name: 'renamed-b.csv', text: ITEM_CSV },
    { name: 'renamed-c.csv', text: SPELL_CSV },
    { name: 'renamed-d.csv', text: ANIMATION_CSV },
    { name: 'renamed-e.csv', text: ICON_CSV },
  ];
}
