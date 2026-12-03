/**
 * Display labels for IDS values. Labels are materialized at import so no component
 * re-implements this, and anything unmapped shows the raw value instead of a guess.
 * Maps are the verified subset from DESIGN.md §0; the rest falls back explicitly.
 */

/**
 * ITEMTYPE.IDS labels, 0–37. The full list matches the BG(2)EE `itemcat.ids` published by
 * IESDP; the earlier map stopped at 12 and left every weapon as "Type N".
 */
const ITEM_TYPES: Record<number, string> = {
  0: 'Miscellaneous',
  1: 'Amulet',
  2: 'Armor',
  3: 'Belt',
  4: 'Boots',
  5: 'Arrows',
  6: 'Bracers',
  7: 'Helm',
  8: 'Keys',
  9: 'Potion',
  10: 'Ring',
  11: 'Scroll',
  12: 'Shield',
  13: 'Food',
  14: 'Bullets',
  15: 'Bow',
  16: 'Dagger',
  17: 'Mace',
  18: 'Sling',
  19: 'Small sword',
  20: 'Large sword',
  21: 'Hammer',
  22: 'Morning star',
  23: 'Flail',
  24: 'Dart',
  25: 'Axe',
  26: 'Quarterstaff',
  27: 'Crossbow',
  28: 'Hand to hand',
  29: 'Spear',
  30: 'Polearm',
  31: 'Bolts',
  32: 'Cloak',
  33: 'Coin',
  34: 'Gem',
  35: 'Wand',
  36: 'Broken item 1',
  37: 'Broken item 2',
};

/**
 * The item-type codes that are wielded weapons: bows, daggers, maces, slings, swords,
 * hammers, morning stars, flails, darts, axes, staves, crossbows, fists, spears, polearms.
 * Ammunition (5 arrows, 14 bullets, 31 bolts) is deliberately not a weapon.
 */
export const WEAPON_TYPES: number[] = [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];

/** MSCHOOL.2DA row order, verified. */
const SCHOOLS: Record<number, string> = {
  0: 'None',
  1: 'Abjuration',
  2: 'Conjuration',
  3: 'Divination',
  4: 'Enchantment',
  5: 'Illusion',
  6: 'Invocation',
  7: 'Necromancy',
  8: 'Alteration',
  9: 'Generalist',
};

/** Spell type, matching the README's counts. */
const SPELL_TYPES: Record<number, string> = {
  0: 'Special',
  1: 'Wizard',
  2: 'Priest',
  3: 'Psionic',
  4: 'Innate',
};

/** Alignments are IDS tokens with underscores; the nine plus the sentinel. */
const ALIGNMENTS: Record<string, string> = {
  LAWFUL_GOOD: 'Lawful good',
  LAWFUL_NEUTRAL: 'Lawful neutral',
  LAWFUL_EVIL: 'Lawful evil',
  NEUTRAL_GOOD: 'Neutral good',
  TRUE_NEUTRAL: 'True neutral',
  NEUTRAL: 'Neutral',
  NEUTRAL_EVIL: 'Neutral evil',
  CHAOTIC_GOOD: 'Chaotic good',
  CHAOTIC_NEUTRAL: 'Chaotic neutral',
  CHAOTIC_EVIL: 'Chaotic evil',
  NONE: 'None',
  ANY: 'Any',
};

/** Tokens that are not names and would read wrong under a generic split. */
const TOKEN_OVERRIDES: Record<string, string> = {
  NO_CLASS: 'No class',
  NO_RACE: 'No race',
  NONE: 'None',
  ANY: 'Any',
  INNATE: 'Innate',
  TANARI: 'Tanari',
};

export function itemTypeLabel(code: number | null): string | null {
  if (code === null) return null;
  return ITEM_TYPES[code] ?? `Type ${code}`;
}

export function schoolLabel(code: number | null): string | null {
  if (code === null) return null;
  return SCHOOLS[code] ?? `School ${code}`;
}

export function spellTypeLabel(code: number | null): string | null {
  if (code === null) return null;
  return SPELL_TYPES[code] ?? `Type ${code}`;
}

export function alignmentLabel(token: string | null): string | null {
  if (!token) return null;
  return ALIGNMENTS[token] ?? formatIdsToken(token);
}

/**
 * Fallback for class and race tokens: an override, then `FIGHTER_MAGE` → `Fighter / Mage`,
 * then sentence case. Deterministic and honest — Data notes says these are derived.
 */
export function formatIdsToken(token: string | null): string | null {
  if (!token) return null;
  const upper = token.trim().toUpperCase();
  if (!upper) return null;
  const override = TOKEN_OVERRIDES[upper];
  if (override) return override;
  const parts = upper.split('_').filter(Boolean);
  if (parts.length === 0) return upper;
  if (parts.length === 1) return sentenceCase(parts[0]);
  return parts.map(sentenceCase).join(' / ');
}

export function classLabel(token: string | null): string | null {
  return formatIdsToken(token);
}

export function raceLabel(token: string | null): string | null {
  return formatIdsToken(token);
}

function sentenceCase(word: string): string {
  return word.charAt(0) + word.slice(1).toLowerCase();
}
