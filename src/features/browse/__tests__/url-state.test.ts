import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, type Filters } from '@/catalog/protocol';
import { readUrl, writeUrl } from '../url-state';

const filters = (patch: Partial<Filters> = {}): Filters => ({ ...EMPTY_FILTERS, ...patch });

describe('browse URL state', () => {
  it('round-trips kind, text, sort, filters and selection', () => {
    const state = {
      kind: 'item' as const,
      text: 'B1-10',
      sort: { key: 'price', dir: 'desc' as const },
      filters: filters({ itemTypes: [2, 5], enchants: [3], named: 'named' as const }),
      selected: 'B1-10',
    };
    const parsed = readUrl(writeUrl(state));
    expect(parsed.kind).toBe('item');
    expect(parsed.text).toBe('B1-10');
    expect(parsed.sort).toEqual({ key: 'price', dir: 'desc' });
    expect(parsed.filters?.itemTypes).toEqual([2, 5]);
    expect(parsed.filters?.enchants).toEqual([3]);
    expect(parsed.filters?.named).toBe('named');
    expect(parsed.selected).toBe('B1-10');
  });

  it('keeps repeated parameters for a multi-select facet', () => {
    const query = writeUrl({
      kind: 'creature',
      text: '',
      sort: { key: 'name', dir: 'asc' },
      filters: filters({ classes: ['MAGE', 'FIGHTER'] }),
      selected: null,
    });
    expect(query).toContain('class=MAGE');
    expect(query).toContain('class=FIGHTER');
  });

  it('drops unknown values instead of trusting them', () => {
    const parsed = readUrl('?kind=dad&sort=evil&dir=sideways&named=maybe&itemType=nope');
    expect(parsed.kind).toBeUndefined();
    expect(parsed.sort).toEqual({ key: 'evil', dir: 'asc' });
    expect(parsed.filters?.named).toBe('any');
    expect(parsed.filters?.itemTypes).toEqual([]);
  });

  it('omits defaults from the URL', () => {
    expect(
      writeUrl({
        kind: 'creature',
        text: '',
        sort: { key: 'name', dir: 'asc' },
        filters: filters(),
        selected: null,
      }),
    ).toBe('');
  });
});
