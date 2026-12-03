import { describe, expect, it } from 'vitest';
import {
  parseCre,
  getCreatureStats,
  getAnimationInfo,
  isValidCre,
} from '@/formats/cre';

/**
 * Create a minimal valid CRE V1.0 file for testing
 */
function createMinimalCreFile(options: {
  animationId?: number;
  maxHp?: number;
  currentHp?: number;
  thac0?: number;
  armorClass?: number;
  hitDice?: number;
  hitDiceMod?: number;
  attacks?: number;
  damageDice?: number;
  damageMod?: number;
  xp?: number;
  gold?: number;
  flags?: number;
  knownSpells?: number[];
  memorizedSpells?: { resref: string; level: number }[];
  effects?: { type: number; params: number[] }[];
  items?: { resref: string; identified: boolean; quantity: number; name?: string }[];
  itemSlots?: { slotType: number; item?: { resref: string; identified: boolean; quantity: number } }[];
} = {}): Uint8Array {
  const {
    animationId = 0x1200,
    maxHp = 50,
    currentHp = 25,
    thac0 = 10,
    armorClass = 15,
    hitDice = 10,
    hitDiceMod = 10,
    attacks = 3,
    damageDice = 6,
    damageMod = 3,
    xp = 1000,
    gold = 500,
    flags = 0,
    knownSpells = [],
    memorizedSpells = [],
    effects = [],
    items = [],
    itemSlots = [],
  } = options;

  // Calculate section data sizes
  const knownSpellsSize = knownSpells.length * 2;
  const memorizedSpellsSize = memorizedSpells.length * 6;
  const effectsSize = effects.length * 12;
  const itemsSize = items.length * 13;
  const itemSlotsSize = itemSlots.length * 14;

  // Total data size: header + all section data
  const dataSize = 0x56 + knownSpellsSize + memorizedSpellsSize + effectsSize + itemsSize + itemSlotsSize;

  const bytes = new Uint8Array(dataSize);

  // Fill with zeros first
  bytes.fill(0);

  // Set signature and version
  bytes.set([0x43, 0x52, 0x45, 0x20], 0); // 'CRE '
  bytes.set([0x56, 0x31, 0x2e, 0x30], 4); // 'V1.0'

  // Set header fields
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(0x08, 1, true); // longName strref (dummy value)
  view.setUint32(0x0c, 2, true); // shortName strref (dummy value)
  view.setUint32(0x10, flags, true); // flags
  view.setUint32(0x14, xp, true); // XP
  view.setUint32(0x18, xp, true); // power level
  view.setUint32(0x1c, gold, true); // gold
  view.setUint32(0x20, 0, true); // status flags
  view.setUint16(0x24, currentHp, true); // current HP
  view.setUint16(0x26, maxHp, true); // max HP
  view.setUint32(0x28, animationId, true); // animation ID
  bytes[0x2c] = 0; // metal color
  bytes[0x2d] = 1; // minor color
  bytes[0x2e] = 2; // major color
  bytes[0x2f] = 3; // skin color
  bytes[0x30] = 4; // leather color
  bytes[0x31] = 5; // armor color

  // Extended stats
  view.setUint16(0x32, thac0, true);
  view.setUint16(0x34, armorClass, true);
  view.setUint16(0x36, hitDice, true);
  view.setUint16(0x38, hitDiceMod, true);
  view.setUint16(0x3a, attacks, true);
  view.setUint16(0x3c, damageDice, true);
  view.setUint16(0x3e, damageMod, true);
  bytes[0x40] = 10; // save death
  bytes[0x41] = 10; // save wand
  bytes[0x42] = 10; // save polymorph
  bytes[0x43] = 10; // save petrification
  bytes[0x44] = 10; // save breath
  bytes[0x45] = 10; // save spell
  bytes[0x46] = 18; // strength
  bytes[0x47] = 14; // dexterity
  bytes[0x48] = 16; // constitution
  bytes[0x49] = 12; // intelligence
  bytes[0x4a] = 10; // wisdom
  bytes[0x4b] = 8; // charisma

  // Write count fields at fixed header offsets (0x004c - 0x0054)
  view.setUint16(0x004c, knownSpells.length, true);
  view.setUint16(0x004e, memorizedSpells.length, true);
  view.setUint16(0x0050, effects.length, true);
  view.setUint16(0x0052, items.length, true);
  view.setUint16(0x0054, itemSlots.length, true);

  // Write section data sequentially after header (starting at 0x0056)
  let currentOffset = 0x0056;

  // Known spells data
  for (let i = 0; i < knownSpells.length; i++) {
    view.setUint16(currentOffset + i * 2, knownSpells[i], true);
  }
  currentOffset += knownSpellsSize;

  // Memorized spells data
  for (let i = 0; i < memorizedSpells.length; i++) {
    const offset = currentOffset + i * 6;
    const spell = memorizedSpells[i];
    const resrefBytes = new TextEncoder().encode(spell.resref.padEnd(4, '\0').substring(0, 4));
    bytes.set(resrefBytes, offset);
    bytes[offset + 4] = spell.level;
    bytes[offset + 5] = 0; // sphere
  }
  currentOffset += memorizedSpellsSize;

  // Effects data
  for (let i = 0; i < effects.length; i++) {
    const offset = currentOffset + i * 12;
    const effect = effects[i];
    view.setUint16(offset, effect.type, true);
    view.setUint16(offset + 2, effect.params[0] || 0, true);
    view.setUint16(offset + 4, effect.params[1] || 0, true);
    view.setUint16(offset + 6, effect.params[2] || 0, true);
    view.setUint16(offset + 8, effect.params[3] || 0, true);
    view.setUint16(offset + 10, effect.params[4] || 0, true);
  }
  currentOffset += effectsSize;

  // Items data
  for (let i = 0; i < items.length; i++) {
    const offset = currentOffset + i * 13;
    const item = items[i];
    const resrefBytes = new TextEncoder().encode(item.resref.padEnd(8, '\0').substring(0, 8));
    bytes.set(resrefBytes, offset);
    bytes[offset + 8] = item.identified ? 1 : 0;
    bytes[offset + 9] = item.quantity;
    if (item.name) {
      const nameBytes = new TextEncoder().encode(item.name);
      bytes[offset + 10] = nameBytes.length;
      bytes.set(nameBytes, offset + 11);
    }
  }
  currentOffset += itemsSize;

  // Item slots data
  for (let i = 0; i < itemSlots.length; i++) {
    const offset = currentOffset + i * 14;
    const slot = itemSlots[i];
    view.setUint16(offset, slot.slotType, true);
    bytes[offset + 2] = slot.item ? 1 : 0; // has item flag
    if (slot.item) {
      const resrefBytes = new TextEncoder().encode(slot.item.resref.padEnd(8, '\0').substring(0, 8));
      bytes.set(resrefBytes, offset + 3);
      bytes[offset + 11] = slot.item.identified ? 1 : 0;
      bytes[offset + 12] = slot.item.quantity;
    }
  }

  return bytes;
}

describe('CRE Parser', () => {
  describe('parseCre', () => {
    it('returns null for empty array', () => {
      expect(parseCre(new Uint8Array(0))).toBeNull();
    });

    it('returns null for invalid signature', () => {
      const invalidBytes = Uint8Array.from([0x00, 0x00, 0x00, 0x00, 0x56, 0x31, 0x2e, 0x30]);
      expect(parseCre(invalidBytes)).toBeNull();
    });

    it('returns null for invalid version', () => {
      const invalidBytes = Uint8Array.from([
        0x43, 0x52, 0x45, 0x20, // 'CRE '
        0x56, 0x32, 0x2e, 0x30, // 'V2.0'
      ]);
      expect(parseCre(invalidBytes)).toBeNull();
    });

    it('parses a minimal CRE file correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        maxHp: 50,
        currentHp: 25,
      });
      const cre = parseCre(creBytes);
      expect(cre).not.toBeNull();

      if (cre) {
        expect(cre.header.signature).toBe('CRE ');
        expect(cre.header.version).toBe('V1.0');
        expect(cre.header.animationId).toBe(0x1200);
        expect(cre.header.maxHp).toBe(50);
        expect(cre.header.currentHp).toBe(25);
      }
    });

    it('parses header fields correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        maxHp: 50,
        currentHp: 25,
        thac0: 10,
        armorClass: 15,
        hitDice: 10,
        hitDiceMod: 10,
        attacks: 3,
        damageDice: 6,
        damageMod: 3,
        xp: 1000,
        gold: 500,
        flags: 0x00000001,
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.header.xp).toBe(1000);
        expect(cre.header.gold).toBe(500);
        expect(cre.header.flags).toBe(0x00000001);
        expect(cre.header.thac0).toBe(10);
        expect(cre.header.armorClass).toBe(15);
        expect(cre.header.hitDice).toBe(10);
        expect(cre.header.hitDiceMod).toBe(10);
        expect(cre.header.attacks).toBe(3);
        expect(cre.header.damageDice).toBe(6);
        expect(cre.header.damageMod).toBe(3);
        expect(cre.header.strength).toBe(18);
        expect(cre.header.dexterity).toBe(14);
        expect(cre.header.constitution).toBe(16);
        expect(cre.header.intelligence).toBe(12);
        expect(cre.header.wisdom).toBe(10);
        expect(cre.header.charisma).toBe(8);
      }
    });

    it('parses color fields correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.header.metalColor).toBe(0);
        expect(cre.header.minorColor).toBe(1);
        expect(cre.header.majorColor).toBe(2);
        expect(cre.header.skinColor).toBe(3);
        expect(cre.header.leatherColor).toBe(4);
        expect(cre.header.armorColor).toBe(5);
      }
    });

    it('parses known spells correctly', () => {
      const knownSpells = [1, 2, 3, 4, 5];
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        knownSpells,
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.knownSpells).toHaveLength(knownSpells.length);
        expect(cre.knownSpells).toEqual(knownSpells);
      }
    });

    it('parses empty known spells correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        knownSpells: [],
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.knownSpells).toHaveLength(0);
      }
    });

    it('parses memorized spells correctly', () => {
      const memorizedSpells = [
        { resref: 'FIRB', level: 1 },
        { resref: 'ICER', level: 3 },
      ];
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        memorizedSpells,
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.memorizedSpells).toHaveLength(2);
        expect(cre.memorizedSpells[0].spellResref).toBe('FIRB');
        expect(cre.memorizedSpells[0].level).toBe(1);
        expect(cre.memorizedSpells[1].spellResref).toBe('ICER');
        expect(cre.memorizedSpells[1].level).toBe(3);
      }
    });

    it('parses effects correctly', () => {
      const effects = [
        { type: 67, params: [100, 0, 0, 0, 0] },
        { type: 69, params: [0, 50, 0, 0, 0] },
      ];
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        effects,
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.effects).toHaveLength(2);
        expect(cre.effects[0].type).toBe(67);
        expect(cre.effects[0].parameters).toEqual([100, 0, 0, 0, 0]);
        expect(cre.effects[1].type).toBe(69);
        expect(cre.effects[1].parameters).toEqual([0, 50, 0, 0, 0]);
      }
    });

    it('parses items correctly', () => {
      const items = [
        { resref: 'GOLD01', identified: true, quantity: 100 },
        { resref: 'POTION', identified: false, quantity: 1 },
      ];
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        items,
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.items).toHaveLength(2);
        expect(cre.items[0].resref).toBe('GOLD01');
        expect(cre.items[0].identified).toBe(true);
        expect(cre.items[0].quantity).toBe(100);
        expect(cre.items[1].resref).toBe('POTION');
        expect(cre.items[1].identified).toBe(false);
        expect(cre.items[1].quantity).toBe(1);
      }
    });

    it('parses item slots correctly', () => {
      const itemSlots = [
        { slotType: 0, item: { resref: 'SWORD', identified: true, quantity: 1 } },
        { slotType: 1, item: undefined },
        { slotType: 2, item: { resref: 'SHIELD', identified: true, quantity: 1 } },
      ];
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        itemSlots,
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.itemSlots).toHaveLength(3);
        expect(cre.itemSlots[0].slotType).toBe(0);
        expect(cre.itemSlots[0].item).not.toBeUndefined();
        expect(cre.itemSlots[0].item!.resref).toBe('SWORD');
        expect(cre.itemSlots[1].slotType).toBe(1);
        expect(cre.itemSlots[1].item).toBeUndefined();
        expect(cre.itemSlots[2].slotType).toBe(2);
        expect(cre.itemSlots[2].item).not.toBeUndefined();
        expect(cre.itemSlots[2].item!.resref).toBe('SHIELD');
      }
    });

    it('handles complex CRE with all sections', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        maxHp: 100,
        currentHp: 75,
        thac0: 8,
        armorClass: 20,
        hitDice: 12,
        hitDiceMod: 12,
        attacks: 4,
        damageDice: 8,
        damageMod: 5,
        xp: 5000,
        gold: 1000,
        flags: 0x00000003,
        knownSpells: [1, 2, 3],
        memorizedSpells: [
          { resref: 'FIRBALL', level: 1 },
          { resref: 'ICEROCK', level: 3 },
        ],
        effects: [
          { type: 67, params: [100, 0, 0, 0, 0] },
          { type: 69, params: [0, 50, 0, 0, 0] },
          { type: 70, params: [25, 0, 0, 0, 0] },
        ],
        items: [
          { resref: 'GOLD01', identified: true, quantity: 100 },
        ],
        itemSlots: [
          { slotType: 0, item: { resref: 'SWORD', identified: true, quantity: 1 } },
          { slotType: 1, item: undefined },
          { slotType: 2, item: { resref: 'SHIELD', identified: true, quantity: 1 } },
        ],
      });
      const cre = parseCre(creBytes);

      expect(cre).not.toBeNull();
      if (cre) {
        expect(cre.header).toBeDefined();
        expect(cre.header.signature).toBe('CRE ');
        expect(cre.header.version).toBe('V1.0');
        expect(cre.knownSpells).toHaveLength(3);
        expect(cre.memorizedSpells).toHaveLength(2);
        expect(cre.effects).toHaveLength(3);
        expect(cre.items).toHaveLength(1);
        expect(cre.itemSlots).toHaveLength(3);
      }
    });
  });

  describe('getCreatureStats', () => {
    it('returns null for null input', () => {
      expect(getCreatureStats(null)).toBeNull();
    });

    it('extracts readable fields from valid CRE', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        maxHp: 50,
        currentHp: 25,
        thac0: 10,
        armorClass: 15,
        hitDice: 10,
        hitDiceMod: 10,
        attacks: 3,
        damageDice: 6,
        damageMod: 3,
        xp: 1000,
        gold: 500,
      });
      const cre = parseCre(creBytes);
      const stats = getCreatureStats(cre!);

      expect(stats).not.toBeNull();
      if (stats) {
        expect(stats.name).toBe('[strref:1]');
        expect(stats.shortName).toBe('[strref:2]');
        expect(stats.hp).toBe('25 / 50');
        expect(stats.thac0).toBe(10);
        expect(stats.armorClass).toBe(15);
        expect(stats.hitDice).toBe('10d8+10');
        expect(stats.attacks).toBe(3);
        expect(stats.damage).toBe('1d6+3');
        expect(stats.xp).toBe(1000);
        expect(stats.gold).toBe(500);
        expect(stats.animationId).toBe(0x1200);
        expect(stats.colors.metal).toBe(0);
        expect(stats.colors.minor).toBe(1);
        expect(stats.colors.major).toBe(2);
        expect(stats.colors.skin).toBe(3);
        expect(stats.colors.leather).toBe(4);
        expect(stats.colors.armor).toBe(5);
      }
    });

    it('uses placeholder for zero strref', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        maxHp: 50,
        currentHp: 25,
      });
      // Override strrefs to 0
      creBytes[0x08] = 0;
      creBytes[0x09] = 0;
      creBytes[0x0a] = 0;
      creBytes[0x0b] = 0;
      creBytes[0x0c] = 0;
      creBytes[0x0d] = 0;
      creBytes[0x0e] = 0;
      creBytes[0x0f] = 0;

      const cre = parseCre(creBytes);
      const stats = getCreatureStats(cre!);

      expect(stats).not.toBeNull();
      if (stats) {
        expect(stats.name).toBe('[unnamed]');
        expect(stats.shortName).toBe('[unnamed]');
      }
    });

    it('formats hit dice correctly for zero values', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        maxHp: 50,
        currentHp: 25,
        hitDice: 0,
        hitDiceMod: 0,
        damageDice: 0,
        damageMod: 0,
      });
      const cre = parseCre(creBytes);
      const stats = getCreatureStats(cre!);

      expect(stats).not.toBeNull();
      if (stats) {
        expect(stats.hitDice).toBe('—');
        expect(stats.damage).toBe('—');
      }
    });

    it('extracts save throws correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        maxHp: 50,
        currentHp: 25,
      });
      const cre = parseCre(creBytes);
      const stats = getCreatureStats(cre!);

      expect(stats).not.toBeNull();
      if (stats) {
        expect(stats.saves.death).toBe(10);
        expect(stats.saves.wand).toBe(10);
        expect(stats.saves.polymorph).toBe(10);
        expect(stats.saves.petrification).toBe(10);
        expect(stats.saves.breath).toBe(10);
        expect(stats.saves.spell).toBe(10);
      }
    });

    it('extracts ability scores correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
        maxHp: 50,
        currentHp: 25,
      });
      const cre = parseCre(creBytes);
      const stats = getCreatureStats(cre!);

      expect(stats).not.toBeNull();
      if (stats) {
        expect(stats.stats.strength).toBe(18);
        expect(stats.stats.dexterity).toBe(14);
        expect(stats.stats.constitution).toBe(16);
        expect(stats.stats.intelligence).toBe(12);
        expect(stats.stats.wisdom).toBe(10);
        expect(stats.stats.charisma).toBe(8);
      }
    });
  });

  describe('getAnimationInfo', () => {
    it('returns null for null input', () => {
      expect(getAnimationInfo(null)).toBeNull();
    });

    it('classifies dragon animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x1200);
        expect(info.animationType).toBe('Dragon');
        expect(info.description.toLowerCase()).toContain('dragon');
        expect(info.description).toContain('split-part');
        expect(info.description).toContain('0x1200');
      }
    });

    it('classifies humanoid animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x0001,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x0001);
        expect(info.animationType).toBe('Humanoid');
        expect(info.description).toContain('humanoid');
        expect(info.description).toContain('0x1');
      }
    });

    it('classifies undead animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x2000,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x2000);
        expect(info.animationType).toBe('Undead');
        expect(info.description.toLowerCase()).toContain('undead');
      }
    });

    it('classifies elemental animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x3000,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x3000);
        expect(info.animationType).toBe('Elemental');
      }
    });

    it('classifies aberration animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x4000,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x4000);
        expect(info.animationType).toBe('Aberration');
      }
    });

    it('classifies fungus animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x5000,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x5000);
        expect(info.animationType).toBe('Fungus');
      }
    });

    it('classifies magical beast animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x6000,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x6000);
        expect(info.animationType).toBe('Magical Beast');
      }
    });

    it('classifies BG2 monster animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x7000,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x7000);
        expect(info.animationType).toBe("Monster (BG2)");
        expect(info.description).toContain('enhanced features');
      }
    });

    it('classifies big creature animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1300,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0x1300);
        expect(info.animationType).toBe('Big Creature');
        expect(info.description).toContain('Demogorgon');
      }
    });

    it('classifies unknown animation correctly', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0xA000,
      });
      const cre = parseCre(creBytes);
      const info = getAnimationInfo(cre!);

      expect(info).not.toBeNull();
      if (info) {
        expect(info.animationId).toBe(0xA000);
        expect(info.animationType).toBe('Unknown');
        expect(info.description).toContain('Unknown');
      }
    });
  });

  describe('isValidCre', () => {
    it('returns true for valid CRE', () => {
      const creBytes = createMinimalCreFile({
        animationId: 0x1200,
      });
      expect(isValidCre(creBytes)).toBe(true);
    });

    it('returns false for invalid signature', () => {
      const invalidBytes = Uint8Array.from([0x00, 0x00, 0x00, 0x00]);
      expect(isValidCre(invalidBytes)).toBe(false);
    });

    it('returns false for invalid version', () => {
      const invalidBytes = Uint8Array.from([
        0x43, 0x52, 0x45, 0x20, // 'CRE '
        0x56, 0x32, 0x2e, 0x30, // 'V2.0'
      ]);
      expect(isValidCre(invalidBytes)).toBe(false);
    });

    it('returns false for too short data', () => {
      const shortBytes = Uint8Array.from([0x43, 0x52, 0x45, 0x20]);
      expect(isValidCre(shortBytes)).toBe(false);
    });
  });

});
