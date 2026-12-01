/**
 * Pure normalization rules. Every rule here is tied to a row in the real extraction:
 * the signed bytes, the 255 sentinel, hyphenated resrefs, the packed damage string and
 * the effect blocks. Nothing here touches a database.
 */

/** Signed int8 read as unsigned: 253 → −3, 231 → −25. Values 101–127 are NOT artifacts. */
export function signedByte(value: number | null): number | null {
  if (value === null) return null;
  return value > 127 ? value - 256 : value;
}

/** Empty means absent, never zero. */
export function optionalInt(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function optionalText(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const text = raw.trim();
  return text ? text : null;
}

/** `AATAQAH.cre` → `AATAQAH`, `B1-10.itm` → `B1-10`. Hyphens are load-bearing. */
export function normalizeResref(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? raw;
  const withoutExtension = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
  return withoutExtension.trim().toUpperCase();
}

/** 54 item resrefs use a hyphen; a stricter class silently drops them. */
export const RESREF_PATTERN = /^[A-Z0-9_-]{1,8}$/;

export type DamageParts = {
  dice: string;
  type: number;
  thac0: number;
  speed: number;
  range: number;
  attacks: number;
};

const DAMAGE_PATTERN =
  /^\s*(\d+d\d+(?:[+-]\d+)?)\s+type([+-]?\d+)\s+thac0([+-]\d+)\s+spd([+-]?\d+)\s+rng([+-]?\d+)\s+atk([+-]?\d+)\s*$/i;

/** `5d4+0 type2 thac0+0 spd0 rng5 atk2` → six fields; null when the string is absent. */
export function parseDamage(raw: string | null | undefined): DamageParts | null {
  if (!raw) return null;
  const match = DAMAGE_PATTERN.exec(raw);
  if (!match) return null;
  return {
    dice: match[1],
    type: Number(match[2]),
    thac0: Number(match[3]),
    speed: Number(match[4]),
    range: Number(match[5]),
    attacks: Number(match[6]),
  };
}

export type EffectBlock = { opcode: number; p1: number; p2: number; dur: number };

const EFFECT_PATTERN =
  /(\d+)\s*\(\s*p1\s*=\s*(-?\d+)\s*,\s*p2\s*=\s*(-?\d+)\s*,\s*dur\s*=\s*(-?\d+)\s*\)/g;

/** `12(p1=5,p2=4194304,dur=0); 189(...)` → blocks; a spell with none returns []. */
export function parseEffects(raw: string | null | undefined): EffectBlock[] {
  if (!raw) return [];
  const blocks: EffectBlock[] = [];
  for (const match of raw.matchAll(EFFECT_PATTERN)) {
    blocks.push({
      opcode: Number(match[1]),
      p1: Number(match[2]),
      p2: Number(match[3]),
      dur: Number(match[4]),
    });
  }
  return blocks;
}

/** attacks = 255 is an invalid sentinel; the raw byte is kept separately. */
export const ATTACKS_SENTINEL = 255;

export function hasName(name: string | null): boolean {
  return name !== null && name.length > 0;
}

export function stripExtension(file: string): string {
  return file.includes('.') ? file.slice(0, file.lastIndexOf('.')) : file;
}

export function extensionOf(file: string): string {
  const base = file.split(/[\\/]/).pop() ?? file;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}
