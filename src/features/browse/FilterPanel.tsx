import type { FacetBucket, Filters, Kind } from '@/catalog/protocol';
import { cn } from '@/lib/utils';

type Props = {
  kind: Kind;
  facets: Record<string, FacetBucket[]>;
  filters: Filters;
  onToggle: (key: keyof Filters, value: string | number) => void;
  onNamed: (value: Filters['named']) => void;
  onClear: () => void;
};

const TITLES: Record<string, string> = {
  classes: 'Class',
  races: 'Race',
  alignments: 'Alignment',
  itemTypes: 'Type',
  enchants: 'Enchant',
  spellTypes: 'Type',
  schools: 'School',
  spellLevels: 'Level',
  named: 'Name',
};

const ORDER = [
  'classes',
  'races',
  'alignments',
  'itemTypes',
  'spellTypes',
  'schools',
  'spellLevels',
  'enchants',
  'named',
];

export function FilterPanel({ kind, facets, filters, onToggle, onNamed, onClear }: Props) {
  const groups = ORDER.filter((key) => (facets[key]?.length ?? 0) > 0);
  const active =
    groups.some((key) => key !== 'named' && (filters[key as keyof Filters] as unknown[])?.length) ||
    filters.named !== 'any';

  return (
    <div className="border-t border-line p-3">
      <div className="flex items-center justify-between px-2 pb-1.5">
        <p className="text-[11px] uppercase tracking-[0.12em] text-muted">Filters</p>
        {active && (
          <button
            type="button"
            onClick={onClear}
            className="text-[10px] text-muted underline-offset-2 hover:text-bone hover:underline"
          >
            Clear
          </button>
        )}
      </div>

      {groups.length === 0 && (
        <p className="px-2 py-1 text-[11px] leading-snug text-muted">
          {kind === 'animation'
            ? 'Filters for animations arrive with the bench.'
            : 'Run a query to load facet counts.'}
        </p>
      )}

      <div className="space-y-3">
        {groups.map((key) => (
          <fieldset key={key}>
            <legend className="px-2 pb-1 text-[11px] text-muted">{TITLES[key] ?? key}</legend>
            <div className="space-y-px">
              {facets[key].map((bucket) => {
                const selected =
                  key === 'named'
                    ? filters.named === bucket.value
                    : ((filters[key as keyof Filters] as (string | number)[]) ?? []).includes(
                        bucket.value,
                      );
                return (
                  <label
                    key={String(bucket.value)}
                    className={cn(
                      'flex h-[30px] cursor-pointer items-center gap-2 rounded-sm px-2 text-[12px] hover:bg-raised/60',
                      selected ? 'text-bone' : 'text-muted',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() =>
                        key === 'named'
                          ? onNamed(
                              bucket.value === 'named' && filters.named === 'named'
                                ? 'any'
                                : (bucket.value as Filters['named']),
                            )
                          : onToggle(key as keyof Filters, bucket.value)
                      }
                      className="h-3.5 w-3.5 appearance-none rounded-[2px] border border-line-strong bg-cabinet checked:border-brass checked:bg-brass focus-visible:outline focus-visible:outline-1 focus-visible:outline-brass"
                    />
                    <span className="flex-1 truncate">{bucket.label || String(bucket.value)}</span>
                    <span className="font-mono text-[10px] tabular-nums text-muted">
                      {bucket.count.toLocaleString('en-US')}
                    </span>
                  </label>
                );
              })}
            </div>
            {facets[key].length >= 9 && (
              <p className="px-2 pt-1 text-[10px] text-muted/70">top 9 by count</p>
            )}
          </fieldset>
        ))}
      </div>
    </div>
  );
}
