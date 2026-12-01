import type { Kind } from '@/catalog/protocol';

type Recordish = Record<string, unknown>;

const DASH = '—';

export function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function toText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return null;
}

/** Missing is never a blank cell. */
export function intCell(value: unknown): string {
  const number = toNumber(value);
  if (number === null) return DASH;
  return number.toLocaleString('en-US');
}

export function signedCell(value: unknown): string {
  const number = toNumber(value);
  if (number === null) return DASH;
  return number > 0 ? `+${number}` : String(number);
}

export function textCell(value: unknown): string {
  const text = toText(value);
  return text && text.length > 0 ? text : DASH;
}

export function displayName(row: Recordish): string {
  const name = toText(row.name);
  return name && name.length > 0 ? name : 'Unnamed';
}

export function isUnnamed(row: Recordish): boolean {
  const name = toText(row.name);
  return !name || name.length === 0;
}

export const KIND_LABEL: Record<Kind, string> = {
  creature: 'Creature',
  item: 'Item',
  spell: 'Spell',
  animation: 'Animation',
};

export const KIND_PLURAL: Record<Kind, string> = {
  creature: 'creatures',
  item: 'items',
  spell: 'spells',
  animation: 'animations',
};

export const KIND_EXTENSION: Record<Kind, string> = {
  creature: 'CRE',
  item: 'ITM',
  spell: 'SPL',
  animation: 'BAM',
};

export function resrefFile(kind: Kind, resref: string): string {
  return `${resref}.${KIND_EXTENSION[kind]}`;
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

export function shortCount(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(count);
}

export function formatMs(ms: number | null): string {
  if (ms === null) return DASH;
  return ms < 10 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`;
}

export function digestShort(digest: string | null | undefined): string {
  if (!digest) return 'not computed';
  return `${digest.slice(0, 12)}…${digest.slice(-6)}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** -100..100 → a bar width; a surviving 125 prints 125 but fills the bar. */
export function resistanceFill(value: number | null): number {
  if (value === null) return 0;
  return Math.min(100, Math.abs(value));
}
