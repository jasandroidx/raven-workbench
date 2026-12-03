/**
 * Clean-room Infinity Engine CRE V1.0 creature file parser.
 *
 * Written from the IESDP CRE file format specification:
 * https://iesdp-rst.readthedocs.io/en/latest/ie_formats/cre.html
 *
 * Parses the full CRE structure: header, known spells, memorized spells, effects, items,
 * and item slots. Provides helper functions to extract readable statistics and animation info.
 */

/** CRE file signature */
const CRE_SIGNATURE = 'CRE ';
/** CRE file version */
const CRE_VERSION = 'V1.0';

// Header offsets (from IESDP)
const OFFSET_SIGNATURE = 0x0000;
const OFFSET_VERSION = 0x0004;
const OFFSET_LONG_NAME = 0x0008;
const OFFSET_SHORT_NAME = 0x000c;
const OFFSET_FLAGS = 0x0010;
const OFFSET_XP = 0x0014;
const OFFSET_POWER_LEVEL = 0x0018;
const OFFSET_GOLD = 0x001c;
const OFFSET_STATUS_FLAGS = 0x0020;
const OFFSET_CURRENT_HP = 0x0024;
const OFFSET_MAX_HP = 0x0026;
const OFFSET_ANIMATION_ID = 0x0028;
const OFFSET_METAL_COLOR = 0x002c;
const OFFSET_MINOR_COLOR = 0x002d;
const OFFSET_MAJOR_COLOR = 0x002e;
const OFFSET_SKIN_COLOR = 0x002f;
const OFFSET_LEATHER_COLOR = 0x0030;
const OFFSET_ARMOR_COLOR = 0x0031;

// Extended header fields (THAC0, AC, hit dice, etc.)
const OFFSET_THAC0 = 0x0032;
const OFFSET_ARMOR_CLASS = 0x0034;
const OFFSET_HIT_DICE = 0x0036;
const OFFSET_HIT_DICE_MOD = 0x0038;
const OFFSET_ATTACKS = 0x003a;
const OFFSET_DAMAGE_DICE = 0x003c;
const OFFSET_DAMAGE_MOD = 0x003e;
const OFFSET_SAVE_DEATH = 0x0040;
const OFFSET_SAVE_WAND = 0x0041;
const OFFSET_SAVE_POLY = 0x0042;
const OFFSET_SAVE_PETR = 0x0043;
const OFFSET_SAVE_BREATH = 0x0044;
const OFFSET_SAVE_SPELL = 0x0045;
const OFFSET_STAT_STRENGTH = 0x0046;
const OFFSET_STAT_DEXTERITY = 0x0047;
const OFFSET_STAT_CONSTITUTION = 0x0048;
const OFFSET_STAT_INTELLIGENCE = 0x0049;
const OFFSET_STAT_WISDOM = 0x004a;
const OFFSET_STAT_CHARISMA = 0x004b;

// Known spells section
const OFFSET_KNOWN_SPELLS_COUNT = 0x004c;
const KNOWN_SPELL_SIZE = 2;

// Memorized spells section
const OFFSET_MEMORIZED_SPELLS_COUNT = 0x004e;
const MEMORIZED_SPELL_SIZE = 6;

// Effects section
const OFFSET_EFFECTS_COUNT = 0x0050;
const EFFECT_SIZE = 12;

// Items section
const OFFSET_ITEMS_COUNT = 0x0052;
const ITEM_SIZE = 13;

// Item slots section
const OFFSET_ITEM_SLOTS_COUNT = 0x0054;
const ITEM_SLOT_SIZE = 14; // slotType (2) + hasItem (1) + resref (8) + identified (1) + quantity (1) + padding (1)

// Minimum header size (includes core fields and pointers to sections)
const MIN_HEADER_SIZE = 0x0056;

export class CreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreError';
  }
}

/**
 * CRE file header with core fields
 */
export interface CreHeader {
  signature: string;
  version: string;
  longName: number; // strref offset
  shortName: number; // strref offset
  flags: number;
  xp: number;
  powerLevel: number;
  gold: number;
  statusFlags: number;
  currentHp: number;
  maxHp: number;
  animationId: number;
  metalColor: number;
  minorColor: number;
  majorColor: number;
  skinColor: number;
  leatherColor: number;
  armorColor: number;
  // Extended fields
  thac0: number;
  armorClass: number;
  hitDice: number;
  hitDiceMod: number;
  attacks: number;
  damageDice: number;
  damageMod: number;
  saveDeath: number;
  saveWand: number;
  savePolymorph: number;
  savePetrification: number;
  saveBreath: number;
  saveSpell: number;
  strength: number;
  dexterity: number;
  constitution: number;
  intelligence: number;
  wisdom: number;
  charisma: number;
}

/**
 * A memorized spell entry
 */
export interface MemorizedSpell {
  spellResref: string;
  level: number;
  sphere?: number;
  metamagic?: number;
}

/**
 * A spell effect
 */
export interface Effect {
  type: number;
  parameters: number[];
}

/**
 * An item in the creature's inventory
 */
export interface CreItem {
  resref: string;
  identified: boolean;
  quantity: number;
  name?: string; // Optional name field
}

/**
 * An item slot (equipment slot)
 */
export interface ItemSlot {
  slotType: number;
  item?: CreItem;
}

/**
 * Complete parsed CRE file
 */
export interface CreFile {
  header: CreHeader;
  knownSpells: number[];
  memorizedSpells: MemorizedSpell[];
  effects: Effect[];
  items: CreItem[];
  itemSlots: ItemSlot[];
}

/**
 * Creature statistics for display
 */
export interface CreatureStats {
  name: string;
  shortName: string;
  level: number;
  hp: string;
  thac0: number;
  armorClass: number;
  hitDice: string;
  attacks: number;
  damage: string;
  saves: SaveInfo;
  stats: StatInfo;
  flags: number;
  xp: number;
  gold: number;
  animationId: number;
  colors: ColorInfo;
}

/**
 * Saving throw information
 */
export interface SaveInfo {
  death: number;
  wand: number;
  polymorph: number;
  petrification: number;
  breath: number;
  spell: number;
}

/**
 * Ability scores
 */
export interface StatInfo {
  strength: number;
  dexterity: number;
  constitution: number;
  intelligence: number;
  wisdom: number;
  charisma: number;
}

/**
 * Color information
 */
export interface ColorInfo {
  metal: number;
  minor: number;
  major: number;
  skin: number;
  leather: number;
  armor: number;
}

/**
 * Animation classification information
 */
export interface AnimationInfo {
  animationId: number;
  animationType: string;
  description: string;
}

// Helper functions for reading binary data

function readU8(data: Uint8Array, offset: number): number {
  return data[offset] ?? 0;
}

function readU16(data: Uint8Array, offset: number): number {
  return (data[offset] ?? 0) | ((data[offset + 1] ?? 0) << 8);
}

function readU32(data: Uint8Array, offset: number): number {
  return (
    ((data[offset] ?? 0) | ((data[offset + 1] ?? 0) << 8) | ((data[offset + 2] ?? 0) << 16) | ((data[offset + 3] ?? 0) << 24)) >>> 0
  );
}

function readResref(data: Uint8Array, offset: number, maxLength: number = 8): string {
  let text = '';
  for (let i = 0; i < maxLength; i++) {
    const code = data[offset + i] ?? 0;
    if (code === 0) break;
    text += String.fromCharCode(code);
  }
  return text.trimEnd();
}

function validateOffset(data: Uint8Array, offset: number, size: number, fieldName: string): void {
  if (offset < 0 || size < 0 || offset + size > data.length) {
    throw new CreError(
      `${fieldName} lies outside the file: needs ${size} bytes at offset 0x${offset.toString(16).toUpperCase()}, file is ${data.length} bytes`
    );
  }
}

/**
 * Classify animation type based on animation ID
 * From IESDP documentation
 */
function classifyAnimation(animationId: number): { type: string; description: string } {
  // Animation type ranges from IESDP
  if (animationId >= 0x0000 && animationId <= 0x00FF) {
    return {
      type: 'Humanoid',
      description: `Basic humanoid animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x1000 && animationId <= 0x1FFF) {
    if (animationId >= 0x1200 && animationId <= 0x12FF) {
      return {
        type: 'Dragon',
        description: `Dragon animation with advanced split-part scheme (ID: 0x${animationId.toString(16).toUpperCase()})`,
      };
    }
    if (animationId >= 0x1300 && animationId <= 0x13FF) {
      return {
        type: 'Big Creature',
        description: `Large creature animation (simplified split-part, e.g., Demogorgon) (ID: 0x${animationId.toString(16).toUpperCase()})`,
      };
    }
    if (animationId >= 0x1400 && animationId <= 0x1FFF) {
      return {
        type: 'Dragon/Huge Creature',
        description: `Large dragon or huge creature animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
      };
    }
    return {
      type: 'Large Creature',
      description: `Large creature animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x2000 && animationId <= 0x2FFF) {
    return {
      type: 'Undead',
      description: `Undead creature animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x3000 && animationId <= 0x3FFF) {
    return {
      type: 'Elemental',
      description: `Elemental creature animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x4000 && animationId <= 0x4FFF) {
    return {
      type: 'Aberration',
      description: `Aberrant creature animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x5000 && animationId <= 0x5FFF) {
    return {
      type: 'Fungus',
      description: `Fungal creature animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x6000 && animationId <= 0x6FFF) {
    return {
      type: 'Magical Beast',
      description: `Magical beast animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x7000 && animationId <= 0x7FFF) {
    return {
      type: 'Monster (BG2)',
      description: `BG2 monster animation with enhanced features (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x8000 && animationId <= 0x8FFF) {
    return {
      type: 'Dragon (Alternate)',
      description: `Alternate dragon animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  if (animationId >= 0x9000 && animationId <= 0x9FFF) {
    return {
      type: 'Custom/Special',
      description: `Custom or special animation (ID: 0x${animationId.toString(16).toUpperCase()})`,
    };
  }
  return {
    type: 'Unknown',
    description: `Unknown animation type (ID: 0x${animationId.toString(16).toUpperCase()})`,
  };
}

/**
 * Parse a CRE V1.0 file from binary data
 *
 * @param bytes - The binary data of the CRE file
 * @returns A CreFile object if valid, null otherwise
 */
export function parseCre(bytes: Uint8Array): CreFile | null {
  try {
    // Validate minimum size
    if (bytes.length < MIN_HEADER_SIZE) {
      return null;
    }

    // Validate signature
    const signature = bytes.slice(OFFSET_SIGNATURE, OFFSET_SIGNATURE + 4).reduce(
      (acc, byte) => acc + String.fromCharCode(byte),
      ''
    );
    if (signature !== CRE_SIGNATURE) {
      return null;
    }

    // Validate version
    const version = bytes.slice(OFFSET_VERSION, OFFSET_VERSION + 4).reduce(
      (acc, byte) => acc + String.fromCharCode(byte),
      ''
    );
    if (version !== CRE_VERSION) {
      return null;
    }

    // Parse header
    const header: CreHeader = {
      signature,
      version,
      longName: readU32(bytes, OFFSET_LONG_NAME),
      shortName: readU32(bytes, OFFSET_SHORT_NAME),
      flags: readU32(bytes, OFFSET_FLAGS),
      xp: readU32(bytes, OFFSET_XP),
      powerLevel: readU32(bytes, OFFSET_POWER_LEVEL),
      gold: readU32(bytes, OFFSET_GOLD),
      statusFlags: readU32(bytes, OFFSET_STATUS_FLAGS),
      currentHp: readU16(bytes, OFFSET_CURRENT_HP),
      maxHp: readU16(bytes, OFFSET_MAX_HP),
      animationId: readU32(bytes, OFFSET_ANIMATION_ID),
      metalColor: readU8(bytes, OFFSET_METAL_COLOR),
      minorColor: readU8(bytes, OFFSET_MINOR_COLOR),
      majorColor: readU8(bytes, OFFSET_MAJOR_COLOR),
      skinColor: readU8(bytes, OFFSET_SKIN_COLOR),
      leatherColor: readU8(bytes, OFFSET_LEATHER_COLOR),
      armorColor: readU8(bytes, OFFSET_ARMOR_COLOR),
      thac0: readU16(bytes, OFFSET_THAC0),
      armorClass: readU16(bytes, OFFSET_ARMOR_CLASS),
      hitDice: readU16(bytes, OFFSET_HIT_DICE),
      hitDiceMod: readU16(bytes, OFFSET_HIT_DICE_MOD),
      attacks: readU16(bytes, OFFSET_ATTACKS),
      damageDice: readU16(bytes, OFFSET_DAMAGE_DICE),
      damageMod: readU16(bytes, OFFSET_DAMAGE_MOD),
      saveDeath: readU8(bytes, OFFSET_SAVE_DEATH),
      saveWand: readU8(bytes, OFFSET_SAVE_WAND),
      savePolymorph: readU8(bytes, OFFSET_SAVE_POLY),
      savePetrification: readU8(bytes, OFFSET_SAVE_PETR),
      saveBreath: readU8(bytes, OFFSET_SAVE_BREATH),
      saveSpell: readU8(bytes, OFFSET_SAVE_SPELL),
      strength: readU8(bytes, OFFSET_STAT_STRENGTH),
      dexterity: readU8(bytes, OFFSET_STAT_DEXTERITY),
      constitution: readU8(bytes, OFFSET_STAT_CONSTITUTION),
      intelligence: readU8(bytes, OFFSET_STAT_INTELLIGENCE),
      wisdom: readU8(bytes, OFFSET_STAT_WISDOM),
      charisma: readU8(bytes, OFFSET_STAT_CHARISMA),
    };

    // Read all section counts from fixed header offsets
    const knownSpellsCount = readU16(bytes, OFFSET_KNOWN_SPELLS_COUNT);
    const memorizedSpellsCount = readU16(bytes, OFFSET_MEMORIZED_SPELLS_COUNT);
    const effectsCount = readU16(bytes, OFFSET_EFFECTS_COUNT);
    const itemsCount = readU16(bytes, OFFSET_ITEMS_COUNT);
    const itemSlotsCount = readU16(bytes, OFFSET_ITEM_SLOTS_COUNT);

    // Sections are stored sequentially after the header (starting at 0x0056)
    let currentOffset = MIN_HEADER_SIZE;

    // Parse known spells
    validateOffset(bytes, currentOffset, knownSpellsCount * KNOWN_SPELL_SIZE, 'known spells');
    const knownSpells: number[] = [];
    for (let i = 0; i < knownSpellsCount; i++) {
      const offset = currentOffset + i * KNOWN_SPELL_SIZE;
      knownSpells.push(readU16(bytes, offset));
    }
    currentOffset += knownSpellsCount * KNOWN_SPELL_SIZE;

    // Parse memorized spells
    validateOffset(bytes, currentOffset, memorizedSpellsCount * MEMORIZED_SPELL_SIZE, 'memorized spells');
    const memorizedSpells: MemorizedSpell[] = [];
    for (let i = 0; i < memorizedSpellsCount; i++) {
      const offset = currentOffset + i * MEMORIZED_SPELL_SIZE;
      const spellResref = readResref(bytes, offset, 4);
      const level = readU8(bytes, offset + 4);
      const sphere = readU8(bytes, offset + 5);
      memorizedSpells.push({ spellResref, level, sphere });
    }
    currentOffset += memorizedSpellsCount * MEMORIZED_SPELL_SIZE;

    // Parse effects
    validateOffset(bytes, currentOffset, effectsCount * EFFECT_SIZE, 'effects');
    const effects: Effect[] = [];
    for (let i = 0; i < effectsCount; i++) {
      const offset = currentOffset + i * EFFECT_SIZE;
      const type = readU16(bytes, offset);
      const param1 = readU16(bytes, offset + 2);
      const param2 = readU16(bytes, offset + 4);
      const param3 = readU16(bytes, offset + 6);
      const param4 = readU16(bytes, offset + 8);
      const param5 = readU16(bytes, offset + 10);
      effects.push({
        type,
        parameters: [param1, param2, param3, param4, param5],
      });
    }
    currentOffset += effectsCount * EFFECT_SIZE;

    // Parse items
    validateOffset(bytes, currentOffset, itemsCount * ITEM_SIZE, 'items');
    const items: CreItem[] = [];
    for (let i = 0; i < itemsCount; i++) {
      const offset = currentOffset + i * ITEM_SIZE;
      const resref = readResref(bytes, offset, 8);
      const identified = readU8(bytes, offset + 8) !== 0;
      const quantity = readU8(bytes, offset + 9);
      const nameLen = readU8(bytes, offset + 10);
      let name: string | undefined;
      if (nameLen > 0 && offset + 11 + nameLen <= bytes.length) {
        name = bytes.slice(offset + 11, offset + 11 + nameLen).reduce(
          (acc, byte) => acc + String.fromCharCode(byte),
          ''
        );
      }
      items.push({ resref, identified, quantity, name });
    }
    currentOffset += itemsCount * ITEM_SIZE;

    // Parse item slots
    validateOffset(bytes, currentOffset, itemSlotsCount * ITEM_SLOT_SIZE, 'item slots');
    const itemSlots: ItemSlot[] = [];
    for (let i = 0; i < itemSlotsCount; i++) {
      const offset = currentOffset + i * ITEM_SLOT_SIZE;
      const slotType = readU16(bytes, offset);
      const hasItem = readU8(bytes, offset + 2) !== 0;
      let item: CreItem | undefined;
      if (hasItem) {
        const itemResref = readResref(bytes, offset + 3, 8);
        const identified = readU8(bytes, offset + 11) !== 0;
        const quantity = readU8(bytes, offset + 12);
        item = { resref: itemResref, identified, quantity };
      }
      itemSlots.push({ slotType, item });
    }

    return {
      header,
      knownSpells,
      memorizedSpells,
      effects,
      items,
      itemSlots,
    };
  } catch (error) {
    if (error instanceof CreError) {
      throw error;
    }
    return null;
  }
}

/**
 * Extract readable statistics from a CRE file
 *
 * @param cre - The parsed CRE file
 * @returns CreatureStats object, or null if cre is null
 */
export function getCreatureStats(cre: CreFile | null): CreatureStats | null {
  if (!cre) {
    return null;
  }

  const header = cre.header;

  // Format HP as "current / max"
  const hp = `${header.currentHp} / ${header.maxHp}`;

  // Format hit dice as "NdN+M"
  const hitDiceStr = header.hitDice > 0
    ? `${header.hitDice}d8${header.hitDiceMod > 0 ? `+${header.hitDiceMod}` : ''}`
    : '—';

  // Format damage as "NdN+M"
  const damageStr = header.damageDice > 0
    ? `1d${header.damageDice}${header.damageMod > 0 ? `+${header.damageMod}` : ''}`
    : '—';

  // Placeholder values for strrefs (since TLK files aren't available)
  const longName = header.longName > 0
    ? `[strref:${header.longName}]`
    : '[unnamed]';
  const shortName = header.shortName > 0
    ? `[strref:${header.shortName}]`
    : '[unnamed]';

  // Level is inferred from XP or can be set directly (use power level as approximation)
  const level = Math.max(1, Math.floor(header.powerLevel / 1000) + 1);

  return {
    name: longName,
    shortName,
    level,
    hp,
    thac0: header.thac0,
    armorClass: header.armorClass,
    hitDice: hitDiceStr,
    attacks: header.attacks,
    damage: damageStr,
    saves: {
      death: header.saveDeath,
      wand: header.saveWand,
      polymorph: header.savePolymorph,
      petrification: header.savePetrification,
      breath: header.saveBreath,
      spell: header.saveSpell,
    },
    stats: {
      strength: header.strength,
      dexterity: header.dexterity,
      constitution: header.constitution,
      intelligence: header.intelligence,
      wisdom: header.wisdom,
      charisma: header.charisma,
    },
    flags: header.flags,
    xp: header.xp,
    gold: header.gold,
    animationId: header.animationId,
    colors: {
      metal: header.metalColor,
      minor: header.minorColor,
      major: header.majorColor,
      skin: header.skinColor,
      leather: header.leatherColor,
      armor: header.armorColor,
    },
  };
}

/**
 * Extract animation information from a CRE file
 *
 * @param cre - The parsed CRE file
 * @returns AnimationInfo object, or null if cre is null
 */
export function getAnimationInfo(cre: CreFile | null): AnimationInfo | null {
  if (!cre) {
    return null;
  }

  const animationId = cre.header.animationId;
  const classification = classifyAnimation(animationId);

  return {
    animationId,
    animationType: classification.type,
    description: classification.description,
  };
}

/**
 * Validate a CRE file without fully parsing it
 *
 * @param bytes - The binary data
 * @returns true if the file appears to be a valid CRE
 */
export function isValidCre(bytes: Uint8Array): boolean {
  if (bytes.length < 8) {
    return false;
  }

  const signature = bytes.slice(OFFSET_SIGNATURE, OFFSET_SIGNATURE + 4).reduce(
    (acc, byte) => acc + String.fromCharCode(byte),
    ''
  );
  const version = bytes.slice(OFFSET_VERSION, OFFSET_VERSION + 4).reduce(
    (acc, byte) => acc + String.fromCharCode(byte),
    ''
  );

  return signature === CRE_SIGNATURE && version === CRE_VERSION;
}
