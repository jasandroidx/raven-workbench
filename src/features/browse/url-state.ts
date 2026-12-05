import {
  EMPTY_FILTERS,
  type Filters,
  type Kind,
  type Sort,
} from '@/catalog/protocol';

const KINDS: Kind[] = ['creature', 'item', 'weapon', 'spell', 'animation'];

const FILTER_PARAMS: { param: string; key: keyof Filters; numeric?: boolean }[] = [
  { param: 'class', key: 'classes' },
  { param: 'race', key: 'races' },
  { param: 'alignment', key: 'alignments' },
  { param: 'itemType', key: 'itemTypes', numeric: true },
  { param: 'enchant', key: 'enchants', numeric: true },
  { param: 'spellType', key: 'spellTypes', numeric: true },
  { param: 'school', key: 'schools', numeric: true },
  { param: 'spellLevel', key: 'spellLevels', numeric: true },
];

export type BrowseUrlState = {
  kind: Kind;
  text: string;
  sort: Sort;
  filters: Filters;
  selected: string | null;
};

export function readUrl(search: string): Partial<BrowseUrlState> {
  const params = new URLSearchParams(search);
  const out: Partial<BrowseUrlState> = {};

  const kind = params.get('kind');
  if (kind && KINDS.includes(kind as Kind)) out.kind = kind as Kind;

  const text = params.get('q');
  if (text) out.text = text;

  const sortKey = params.get('sort');
  const sortDir = params.get('dir');
  if (sortKey) out.sort = { key: sortKey, dir: sortDir === 'desc' ? 'desc' : 'asc' };

  const filters: Filters = { ...EMPTY_FILTERS };
  for (const { param, key, numeric } of FILTER_PARAMS) {
    const values = params.getAll(param);
    if (values.length === 0) continue;
    if (numeric) {
      (filters[key] as number[]) = values.map(Number).filter((value) => Number.isFinite(value));
    } else {
      (filters[key] as string[]) = values.filter(Boolean);
    }
  }
  const named = params.get('named');
  if (named === 'named' || named === 'unnamed') filters.named = named;
  out.filters = filters;

  const selected = params.get('sel');
  if (selected) out.selected = selected;

  return out;
}

export function writeUrl(state: BrowseUrlState): string {
  const params = new URLSearchParams();
  if (state.kind !== 'creature') params.set('kind', state.kind);
  if (state.text) params.set('q', state.text);
  if (state.sort.key !== 'name' || state.sort.dir !== 'asc') {
    params.set('sort', state.sort.key);
    params.set('dir', state.sort.dir);
  }
  for (const { param, key } of FILTER_PARAMS) {
    const values = state.filters[key];
    if (Array.isArray(values)) for (const value of values) params.append(param, String(value));
  }
  if (state.filters.named !== 'any') params.set('named', state.filters.named);
  if (state.selected) params.set('sel', state.selected);
  const query = params.toString();
  return query ? `?${query}` : '';
}
