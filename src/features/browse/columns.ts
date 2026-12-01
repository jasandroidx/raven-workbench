import type { Kind, Row } from '@/catalog/protocol';
import { displayName, intCell, isUnnamed, textCell, toNumber } from './format';

export type Column = {
  key: string;
  label: string;
  width: number;
  align?: 'left' | 'right';
  /** A key from the SQL sort allowlist; omitted headers are not sortable. */
  sortKey?: string;
  /** Tailwind classes that hide the column below the wide layout. */
  className?: string;
  format: (row: Row) => string;
  /** The name column renders two lines (name + resref) instead of one value. */
  nameColumn?: boolean;
};

const nameColumn: Column = {
  key: 'name',
  label: 'Name',
  width: 230,
  sortKey: 'name',
  format: displayName,
  nameColumn: true,
};

const creatureColumns: Column[] = [
  nameColumn,
  { key: 'class_label', label: 'Class', width: 132, format: (row) => textCell(row.class_label) },
  {
    key: 'race_label',
    label: 'Race',
    width: 118,
    className: 'max-[1439px]:hidden',
    format: (row) => textCell(row.race_label),
  },
  { key: 'level1', label: 'Lvl', width: 56, align: 'right', sortKey: 'level', format: (row) => intCell(row.level1) },
  { key: 'hp', label: 'HP', width: 60, align: 'right', sortKey: 'hp', format: (row) => intCell(row.hp) },
  { key: 'ac', label: 'AC', width: 56, align: 'right', sortKey: 'ac', format: (row) => intCell(row.ac) },
  {
    key: 'thac0',
    label: 'THAC0',
    width: 68,
    align: 'right',
    sortKey: 'thac0',
    format: (row) => intCell(row.thac0),
  },
  {
    key: 'attacks',
    label: 'Atk',
    width: 56,
    align: 'right',
    sortKey: 'attacks',
    format: (row) => intCell(row.attacks),
  },
  {
    key: 'xp',
    label: 'XP',
    width: 84,
    align: 'right',
    sortKey: 'xp',
    className: 'max-[1439px]:hidden',
    format: (row) => intCell(row.xp),
  },
];

const itemColumns: Column[] = [
  nameColumn,
  { key: 'type_label', label: 'Type', width: 138, format: (row) => textCell(row.type_label) },
  {
    key: 'enchant',
    label: 'Ench',
    width: 56,
    align: 'right',
    sortKey: 'enchant',
    format: (row) => {
      const value = toNumber(row.enchant);
      return value === null ? '—' : `+${value}`;
    },
  },
  {
    key: 'damage_dice',
    label: 'Damage',
    width: 96,
    format: (row) => textCell(row.damage_dice),
  },
  {
    key: 'weight',
    label: 'Weight',
    width: 70,
    align: 'right',
    sortKey: 'weight',
    format: (row) => intCell(row.weight),
  },
  {
    key: 'price',
    label: 'Price',
    width: 84,
    align: 'right',
    sortKey: 'price',
    format: (row) => intCell(row.price),
  },
];

const spellColumns: Column[] = [
  nameColumn,
  { key: 'type_label', label: 'Type', width: 90, sortKey: 'type', format: (row) => textCell(row.type_label) },
  {
    key: 'school_label',
    label: 'School',
    width: 132,
    sortKey: 'school',
    format: (row) => textCell(row.school_label),
  },
  {
    key: 'spell_level',
    label: 'Lvl',
    width: 56,
    align: 'right',
    sortKey: 'level',
    format: (row) => intCell(row.spell_level),
  },
  {
    key: 'cast_time',
    label: 'Cast',
    width: 64,
    align: 'right',
    sortKey: 'cast',
    format: (row) => intCell(row.cast_time),
  },
  {
    key: 'cast_range',
    label: 'Range',
    width: 68,
    align: 'right',
    format: (row) => intCell(row.cast_range),
  },
  {
    key: 'effect_count',
    label: 'Effects',
    width: 76,
    align: 'right',
    sortKey: 'effects',
    format: (row) => intCell(row.effect_count),
  },
];

const animationColumns: Column[] = [
  {
    key: 'resref',
    label: 'Resref',
    width: 150,
    sortKey: 'resref',
    format: (row) => textCell(row.resref),
  },
  {
    key: 'frames',
    label: 'Frames',
    width: 84,
    align: 'right',
    sortKey: 'frames',
    format: (row) => intCell(row.frames),
  },
  {
    key: 'cycles',
    label: 'Cycles',
    width: 78,
    align: 'right',
    sortKey: 'cycles',
    format: (row) => intCell(row.cycles),
  },
  {
    key: 'source_label',
    label: 'Source',
    width: 150,
    sortKey: 'source',
    format: (row) => textCell(row.source_label),
  },
  {
    key: 'note',
    label: 'Note',
    width: 220,
    format: () => 'Manifest row — signature unverified',
  },
];

export const COLUMNS: Record<Kind, Column[]> = {
  creature: creatureColumns,
  item: itemColumns,
  spell: spellColumns,
  animation: animationColumns,
};

export function rowKey(row: Row): string {
  return textCell(row.resref);
}

export function rowLabel(row: Row): string {
  const name = displayName(row);
  const resref = textCell(row.resref);
  return isUnnamed(row) ? `${resref} (unnamed)` : `${name} — ${resref}`;
}
