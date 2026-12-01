import { useEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { Kind, Row, Sort } from '@/catalog/protocol';
import { cn } from '@/lib/utils';
import { displayName, isUnnamed, toText } from './format';
import type { Column } from './columns';

type Props = {
  kind: Kind;
  rows: Row[];
  total: number;
  columns: Column[];
  sort: Sort;
  onSort: (key: string) => void;
  selected: string | null;
  onSelect: (resref: string) => void;
  loading: boolean;
  emptyHint: string;
};

const ROW_HEIGHT = 38;

export function ResultTable({
  kind,
  rows,
  total,
  columns,
  sort,
  onSort,
  selected,
  onSelect,
  loading,
  emptyHint,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  const template = columns.map((column) => `${column.width}px`).join(' ');
  const minWidth = columns.reduce((sum, column) => sum + column.width, 0);

  const move = (delta: number) => {
    if (rows.length === 0) return;
    const current = rows.findIndex((row) => toText(row.resref) === selected);
    const next = Math.max(0, Math.min(rows.length - 1, (current < 0 ? -1 : current) + delta));
    const row = rows[next];
    if (!row) return;
    onSelect(toText(row.resref) ?? '');
    virtualizer.scrollToIndex(next, { align: 'auto' });
  };

  const jump = (index: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, index));
    const row = rows[next];
    if (!row) return;
    onSelect(toText(row.resref) ?? '');
    virtualizer.scrollToIndex(next, { align: 'auto' });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (!selected) return;
      const index = rows.findIndex((row) => toText(row.resref) === selected);
      if (index < 0) return;
      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault();
          move(1);
          break;
        case 'ArrowUp':
          event.preventDefault();
          move(-1);
          break;
        case 'Home':
          event.preventDefault();
          jump(0);
          break;
        case 'End':
          event.preventDefault();
          jump(rows.length - 1);
          break;
        case 'PageDown':
          event.preventDefault();
          jump(index + 10);
          break;
        case 'PageUp':
          event.preventDefault();
          jump(index - 10);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {loading && (
        <div className="absolute inset-x-0 top-0 z-20 h-0.5 bg-brass/70" aria-hidden />
      )}
      <div
        ref={scrollRef}
        role="grid"
        aria-rowcount={total}
        aria-colcount={columns.length}
        aria-label={`${kind} results`}
        aria-busy={loading}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto focus-visible:outline-none"
      >
        <div style={{ minWidth }}>
          <div
            role="row"
            className="sticky top-0 z-10 grid h-8 items-center border-b border-line bg-cabinet px-2"
            style={{ gridTemplateColumns: template }}
          >
            {columns.map((column) => (
              <div
                key={column.key}
                role="columnheader"
                aria-sort={
                  column.sortKey && sort.key === column.sortKey
                    ? sort.dir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                }
                className={cn(
                  'flex items-center gap-1 px-2 text-[11px] text-muted',
                  column.align === 'right' && 'justify-end',
                  column.className,
                )}
              >
                {column.sortKey ? (
                  <button
                    type="button"
                    onClick={() => onSort(column.sortKey as string)}
                    className="flex items-center gap-1 hover:text-bone"
                  >
                    {column.label}
                    {sort.key === column.sortKey &&
                      (sort.dir === 'asc' ? <ChevronUp size={11} /> : <ChevronDown size={11} />)}
                  </button>
                ) : (
                  column.label
                )}
              </div>
            ))}
          </div>

          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              if (!row) return null;
              const resref = toText(row.resref) ?? '';
              const active = resref === selected;
              return (
                <div
                  key={resref || item.key}
                  role="row"
                  aria-rowindex={item.index + 2}
                  aria-selected={active}
                  tabIndex={-1}
                  onClick={() => onSelect(resref)}
                  className={cn(
                    'absolute left-0 top-0 grid w-full cursor-default items-center border-b border-line/60 px-2 text-[12px]',
                    active ? 'bg-raised text-bone' : 'text-bone/90 hover:bg-raised/60',
                  )}
                  style={{
                    height: item.size,
                    transform: `translateY(${item.start}px)`,
                    gridTemplateColumns: template,
                    boxShadow: active ? 'inset 2px 0 0 var(--brass)' : undefined,
                  }}
                >
                  {columns.map((column) => (
                    <div
                      key={column.key}
                      className={cn(
                        'truncate px-2',
                        column.align === 'right' && 'text-right font-mono tabular-nums',
                        column.className,
                      )}
                      title={column.format(row)}
                    >
                      {column.nameColumn ? (
                        <div className="flex min-w-0 flex-col leading-tight">
                          <span
                            className={cn(
                              'truncate text-[13px]',
                              isUnnamed(row) ? 'italic text-muted' : 'text-bone',
                            )}
                          >
                            {displayName(row)}
                          </span>
                          <span className="truncate font-mono text-[10px] text-muted">{resref}</span>
                        </div>
                      ) : (
                        column.format(row)
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {!loading && rows.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="pointer-events-auto w-[300px] border border-line bg-cabinet p-4 text-center">
            <p className="text-[12px] text-bone">{emptyHint}</p>
          </div>
        </div>
      )}
    </div>
  );
}
