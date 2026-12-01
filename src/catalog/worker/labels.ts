/**
 * Display labels for IDS values. Labels are materialized at import so no component
 * re-implements this, and anything unmapped shows the raw value instead of a guess.
 * Maps are the verified subset from DESIGN.md §0; the rest falls back explicitly.
 */

/** ITEMTYPE.IDS labels verified for this extraction. */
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
  35: 'Wand',
  37: 'Broken',
};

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

export function hasItemTypeLabel(code: number | null): boolean {
  return code !== null && ITEM_TYPES[code] !== undefined;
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
